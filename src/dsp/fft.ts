/**
 * In-place iterative radix-2 complex FFT with precomputed twiddles and a Hann window.
 * Produces one-sided power spectra scaled so a sine of amplitude A reads A²/2 (its mean square)
 * in its peak bin, i.e. bins are in "dB re 1.0 RMS" (dBFS RMS) after 10·log10.
 */
export class RealSpectrum {
  readonly size: number;
  readonly bins: number;
  readonly window: Float32Array;
  /** Equivalent noise bandwidth of the window in bins (1.5 for Hann). */
  readonly enbw: number;
  private readonly re: Float64Array;
  private readonly im: Float64Array;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly rev: Uint32Array;
  private readonly scale: number;

  constructor(size: number) {
    if (size < 16 || (size & (size - 1)) !== 0)
      throw new Error(`FFT size must be a power of two, got ${size}`);
    this.size = size;
    this.bins = size / 2 + 1;
    this.re = new Float64Array(size);
    this.im = new Float64Array(size);
    this.cos = new Float64Array(size / 2);
    this.sin = new Float64Array(size / 2);
    for (let i = 0; i < size / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / size);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / size);
    }
    const bitsCount = Math.log2(size);
    this.rev = new Uint32Array(size);
    for (let i = 0; i < size; i++) {
      let r = 0;
      for (let b = 0; b < bitsCount; b++) r |= ((i >> b) & 1) << (bitsCount - 1 - b);
      this.rev[i] = r;
    }
    this.window = new Float32Array(size);
    let sum = 0;
    let sumSq = 0;
    for (let i = 0; i < size; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
      this.window[i] = w;
      sum += w;
      sumSq += w * w;
    }
    this.enbw = (size * sumSq) / (sum * sum);
    // |X|·2/sum(w) is the amplitude; mean square of a sine is amplitude²/2.
    this.scale = 2 / (sum * sum);
  }

  /**
   * Compute the power spectrum of the `size` samples held in the circular buffer `ring`, whose
   * oldest sample sits at index `start`. Writes `bins` linear power values into `out`.
   */
  power(ring: Float32Array, start: number, out: Float32Array): void {
    const { size, re, im, rev, window } = this;
    for (let i = 0; i < size; i++) {
      const j = rev[i];
      re[j] = ring[(start + i) % size] * window[i];
      im[j] = 0;
    }
    for (let len = 2; len <= size; len <<= 1) {
      const half = len >> 1;
      const step = size / len;
      for (let i = 0; i < size; i += len) {
        for (let k = 0; k < half; k++) {
          const c = this.cos[k * step];
          const s = this.sin[k * step];
          const a = i + k;
          const b = a + half;
          const tr = re[b] * c - im[b] * s;
          const ti = re[b] * s + im[b] * c;
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
    const scale = this.scale;
    for (let k = 0; k < this.bins; k++) {
      const p = (re[k] * re[k] + im[k] * im[k]) * scale;
      out[k] = k === 0 || k === size / 2 ? p / 2 : p;
    }
  }
}

export const DB_FLOOR = -200;

export function powerToDb(p: number): number {
  return p > 1e-20 ? 10 * Math.log10(p) : DB_FLOOR;
}

export function dbToPower(db: number): number {
  return Math.pow(10, db / 10);
}
