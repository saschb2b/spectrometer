/**
 * Maps a linear FFT spectrum onto a fixed log-frequency grid used for display (spectrogram texture,
 * spectrum chart, display baseline). Where a grid cell spans several FFT bins it takes the maximum
 * (keeps tonal peaks crisp); where it is narrower than a bin it interpolates.
 */
export const LOG_GRID_SIZE = 2048;
export const DISPLAY_F_MIN = 10;

export function gridFreqAt(j: number, fMax: number): number {
  return DISPLAY_F_MIN * Math.pow(fMax / DISPLAY_F_MIN, j / (LOG_GRID_SIZE - 1));
}

/** Fractional grid index (0…LOG_GRID_SIZE-1) for frequency f. */
export function gridIndexOf(f: number, fMax: number): number {
  return (
    (Math.log(Math.max(f, DISPLAY_F_MIN) / DISPLAY_F_MIN) / Math.log(fMax / DISPLAY_F_MIN)) *
    (LOG_GRID_SIZE - 1)
  );
}

export class LogGrid {
  readonly size = LOG_GRID_SIZE;
  readonly fMax: number;
  private readonly lo: Int32Array;
  private readonly hi: Int32Array;
  private readonly frac: Float32Array;

  constructor(sampleRate: number, fftSize: number) {
    this.fMax = sampleRate / 2;
    const binHz = sampleRate / fftSize;
    const bins = fftSize / 2 + 1;
    this.lo = new Int32Array(this.size);
    this.hi = new Int32Array(this.size);
    this.frac = new Float32Array(this.size);
    for (let j = 0; j < this.size; j++) {
      const f0 = gridFreqAt(j - 0.5, this.fMax);
      const f1 = gridFreqAt(j + 0.5, this.fMax);
      const k0 = Math.ceil(f0 / binHz);
      const k1 = Math.floor(f1 / binHz);
      if (k1 >= k0) {
        this.lo[j] = Math.min(bins - 1, k0);
        this.hi[j] = Math.min(bins - 1, k1);
        this.frac[j] = -1;
      } else {
        const x = gridFreqAt(j, this.fMax) / binHz;
        const k = Math.min(bins - 2, Math.floor(x));
        this.lo[j] = k;
        this.hi[j] = k + 1;
        this.frac[j] = x - k;
      }
    }
  }

  /** Map a dB spectrum (per FFT bin) to the grid. */
  map(db: Float32Array, out: Float32Array): void {
    for (let j = 0; j < this.size; j++) {
      const fr = this.frac[j];
      if (fr < 0) {
        let m = -Infinity;
        for (let k = this.lo[j]; k <= this.hi[j]; k++) if (db[k] > m) m = db[k];
        out[j] = m;
      } else {
        out[j] = db[this.lo[j]] * (1 - fr) + db[this.hi[j]] * fr;
      }
    }
  }
}
