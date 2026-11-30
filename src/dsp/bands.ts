/**
 * Fixed 1/12-octave band grid used by the detector. It is independent of FFT size and sample rate
 * so learned source signatures stay comparable across settings. Bands above ~0.95·Nyquist (or
 * narrower than what the FFT can resolve at the bottom) are marked unavailable for a stream.
 */
export const BAND_STEPS_MIN = -72; // 1000·2^(-72/12) ≈ 15.6 Hz
export const BAND_STEPS_MAX = 60; // 1000·2^(60/12) = 32 kHz
export const BAND_COUNT = BAND_STEPS_MAX - BAND_STEPS_MIN + 1;

export const BAND_CENTERS: readonly number[] = Array.from(
  { length: BAND_COUNT },
  (_, i) => 1000 * Math.pow(2, (i + BAND_STEPS_MIN) / 12),
);

const HALF = Math.pow(2, 1 / 24);

export function bandEdges(b: number): [number, number] {
  const fc = BAND_CENTERS[b];
  return [fc / HALF, fc * HALF];
}

export function bandIndexForFreq(f: number): number {
  const i = Math.round(12 * Math.log2(f / 1000)) - BAND_STEPS_MIN;
  return Math.max(0, Math.min(BAND_COUNT - 1, i));
}

interface BandWeights {
  start: number;
  weights: Float32Array;
}

/** Sparse bin→band weights with fractional overlap so narrow low bands still receive energy. */
export class BandMapper {
  readonly available: Uint8Array;
  private readonly map: BandWeights[];
  private readonly enbw: number;

  constructor(sampleRate: number, fftSize: number, enbw: number) {
    const binHz = sampleRate / fftSize;
    const bins = fftSize / 2 + 1;
    const nyquist = sampleRate / 2;
    this.enbw = enbw;
    this.available = new Uint8Array(BAND_COUNT);
    this.map = [];
    for (let b = 0; b < BAND_COUNT; b++) {
      const [lo, hi] = bandEdges(b);
      const ok = hi < nyquist * 0.95 && BAND_CENTERS[b] >= 2 * binHz;
      this.available[b] = ok ? 1 : 0;
      if (!ok) {
        this.map.push({ start: 0, weights: new Float32Array(0) });
        continue;
      }
      const kStart = Math.max(0, Math.floor(lo / binHz - 0.5));
      const kEnd = Math.min(bins - 1, Math.ceil(hi / binHz + 0.5));
      const weights = new Float32Array(kEnd - kStart + 1);
      for (let k = kStart; k <= kEnd; k++) {
        const binLo = (k - 0.5) * binHz;
        const binHi = (k + 0.5) * binHz;
        const overlap = Math.max(0, Math.min(hi, binHi) - Math.max(lo, binLo));
        weights[k - kStart] = overlap / binHz;
      }
      this.map.push({ start: kStart, weights });
    }
  }

  /** Band powers (linear mean square) from a one-sided power spectrum. NaN for unavailable bands. */
  apply(power: Float32Array, out: Float32Array): void {
    for (let b = 0; b < BAND_COUNT; b++) {
      if (!this.available[b]) {
        out[b] = Number.NaN;
        continue;
      }
      const { start, weights } = this.map[b];
      let sum = 0;
      for (let i = 0; i < weights.length; i++) sum += power[start + i] * weights[i];
      out[b] = sum / this.enbw;
    }
  }
}
