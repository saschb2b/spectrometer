import { LOG_GRID_SIZE } from "@/dsp/logGrid";

export const HISTORY_ROWS = 4096;

/**
 * Ring buffer of display-ready spectrogram rows (calibrated dB on the log grid), plus the stream
 * time and weighted level of every row. Renderers read it directly every animation frame.
 */
export class SpectrogramHistory {
  readonly rows = HISTORY_ROWS;
  readonly cols = LOG_GRID_SIZE;
  readonly data = new Float32Array(HISTORY_ROWS * LOG_GRID_SIZE).fill(-200);
  readonly times = new Float64Array(HISTORY_ROWS).fill(Number.NaN);
  readonly level = new Float32Array(HISTORY_ROWS).fill(Number.NaN);
  /** Index the next row will be written to. */
  write = 0;
  count = 0;
  /** Increments on every push; renderers compare it to detect new rows. */
  version = 0;
  /** Seconds per row. */
  rowSec = 0.02;

  reset(rowSec: number): void {
    this.data.fill(-200);
    this.times.fill(Number.NaN);
    this.level.fill(Number.NaN);
    this.write = 0;
    this.count = 0;
    this.rowSec = rowSec;
    this.version++;
  }

  push(row: Float32Array, time: number, level: number): void {
    this.data.set(row, this.write * this.cols);
    this.times[this.write] = time;
    this.level[this.write] = level;
    this.write = (this.write + 1) % this.rows;
    this.count = Math.min(this.rows, this.count + 1);
    this.version++;
  }

  get latestIndex(): number {
    return (this.write - 1 + this.rows) % this.rows;
  }

  get latestTime(): number {
    return this.count === 0 ? 0 : this.times[this.latestIndex];
  }

  get oldestTime(): number {
    if (this.count === 0) return 0;
    return this.times[(this.write - this.count + this.rows) % this.rows];
  }

  row(index: number): Float32Array {
    return this.data.subarray(index * this.cols, (index + 1) * this.cols);
  }

  /** Ring index of the row closest to stream time t (clamped to what is stored). */
  indexAt(t: number): number {
    if (this.count === 0) return 0;
    const back = Math.round((this.latestTime - t) / this.rowSec);
    const clamped = Math.max(0, Math.min(this.count - 1, back));
    return (this.latestIndex - clamped + this.rows) % this.rows;
  }
}
