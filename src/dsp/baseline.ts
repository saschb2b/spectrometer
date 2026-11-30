import { BAND_COUNT } from "./bands";
import { LOG_GRID_SIZE, type LogGrid } from "./logGrid";
import { powerToDb } from "./fft";
import type { Frame } from "./analyzer";

/**
 * A baseline is the averaged spectrum of the room "at rest". All values are uncalibrated
 * dBFS (RMS); calibration and SPL offsets are applied at display time.
 */
export interface Baseline {
  createdAt: number;
  durationSec: number;
  sampleRate: number;
  fftSize: number;
  /** Mean band level (mean of dB) per 1/12-octave band (null = unavailable). */
  bandDb: (number | null)[];
  /** Standard deviation of band level over the capture (dB) — used for per-band thresholds. */
  bandStdDb: number[];
  /** Mean level on the display log grid. */
  gridDb: number[];
  /** Weighted broadband levels with the calibration curve applied (no SPL offset). */
  levelDb: { A: number; C: number; Z: number };
}

export class BaselineRecorder {
  readonly startedAt = Date.now();
  readonly target: number;
  private frames = 0;
  private elapsed = 0;
  private readonly binPower: Float64Array;
  private readonly bandSum = new Float64Array(BAND_COUNT);
  private readonly bandSumSq = new Float64Array(BAND_COUNT);
  private readonly levelPower = { A: 0, C: 0, Z: 0 };

  constructor(
    durationSec: number,
    private readonly sampleRate: number,
    private readonly fftSize: number,
  ) {
    this.target = durationSec;
    this.binPower = new Float64Array(fftSize / 2 + 1);
  }

  get progress(): number {
    return Math.min(1, this.elapsed / this.target);
  }

  get done(): boolean {
    return this.elapsed >= this.target;
  }

  add(frame: Frame, dt: number, levelPower: { A: number; C: number; Z: number }): void {
    this.frames++;
    this.elapsed += dt;
    for (let k = 0; k < frame.power.length; k++) this.binPower[k] += frame.power[k];
    for (let b = 0; b < BAND_COUNT; b++) {
      const v = frame.bandDb[b];
      if (Number.isNaN(v)) continue;
      this.bandSum[b] += v;
      this.bandSumSq[b] += v * v;
    }
    this.levelPower.A += levelPower.A;
    this.levelPower.C += levelPower.C;
    this.levelPower.Z += levelPower.Z;
  }

  finish(grid: LogGrid, available: Uint8Array): Baseline {
    const n = Math.max(1, this.frames);
    const binDb = new Float32Array(this.binPower.length);
    for (let k = 0; k < binDb.length; k++) binDb[k] = powerToDb(this.binPower[k] / n);
    const gridOut = new Float32Array(LOG_GRID_SIZE);
    grid.map(binDb, gridOut);
    const bandDb: (number | null)[] = [];
    const bandStdDb: number[] = [];
    for (let b = 0; b < BAND_COUNT; b++) {
      if (!available[b]) {
        bandDb.push(null);
        bandStdDb.push(0);
        continue;
      }
      // Mean of dB values, matching the detector's dB-domain smoothing.
      const mean = this.bandSum[b] / n;
      bandDb.push(round2(mean));
      bandStdDb.push(round2(Math.sqrt(Math.max(0, this.bandSumSq[b] / n - mean * mean))));
    }
    return {
      createdAt: Date.now(),
      durationSec: Math.round(this.elapsed * 10) / 10,
      sampleRate: this.sampleRate,
      fftSize: this.fftSize,
      bandDb,
      bandStdDb,
      gridDb: Array.from(gridOut, round2),
      levelDb: {
        A: round2(powerToDb(this.levelPower.A / n)),
        C: round2(powerToDb(this.levelPower.C / n)),
        Z: round2(powerToDb(this.levelPower.Z / n)),
      },
    };
  }
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/** Convert a stored baseline to the detector's reference format (NaN for unavailable bands). */
export function baselineReference(b: Baseline): { bandDb: Float64Array; bandStdDb: Float64Array } {
  return {
    bandDb: Float64Array.from(b.bandDb, (v) => v ?? Number.NaN),
    bandStdDb: Float64Array.from(b.bandStdDb),
  };
}
