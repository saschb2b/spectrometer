import { FrameAnalyzer, defaultHop, type Frame } from "./analyzer";
import { type Baseline, BaselineRecorder, baselineReference } from "./baseline";
import { calibrationAt } from "./calibration";
import {
  DEFAULT_DETECTOR_SETTINGS,
  type DetectorOutput,
  type DetectorProfile,
  type DetectorSettings,
  SoundDetector,
} from "./detector";
import { powerToDb } from "./fft";
import { LOG_GRID_SIZE, LogGrid } from "./logGrid";
import { type TonalPeak, findTonalPeaks } from "./tonal";
import { type Weighting, weightingDb } from "./units";

export interface PipelineConfig {
  sampleRate: number;
  fftSize: number;
  hop?: number;
  calibrationPoints?: [number, number][] | null;
  detector?: DetectorSettings;
}

export interface PipelineFrame {
  frame: Frame;
  /** Uncalibrated dB on the display log grid. Shared buffer. */
  gridDb: Float32Array;
  /** Weighted levels (dBFS, calibration curve applied, no SPL offset). */
  level: Record<Weighting, number>;
  tonal: readonly TonalPeak[];
  tonalUpdated: boolean;
  outputs: DetectorOutput[];
  baselineProgress: number | null;
  baselineDone: Baseline | null;
}

const TONAL_EVERY = 4;
const TONAL_TAU = 0.75;

/** Everything between raw samples and detections. Pure TS: runs in the browser and in tests. */
export class AnalysisPipeline {
  readonly sampleRate: number;
  readonly fftSize: number;
  readonly hop: number;
  readonly analyzer: FrameAnalyzer;
  readonly grid: LogGrid;
  readonly detector: SoundDetector;
  /** Per-bin calibration correction (dB, to add) and per-grid-cell correction. */
  readonly binCorrection: Float32Array;
  readonly gridCorrection: Float32Array;
  private readonly weightGain: Record<Weighting, Float32Array>;
  private readonly tonalPower: Float32Array;
  private readonly tonalDb: Float32Array;
  private readonly gridDb = new Float32Array(LOG_GRID_SIZE);
  private tonal: readonly TonalPeak[] = [];
  private baseline: Baseline | null = null;
  private recorder: BaselineRecorder | null = null;
  private frames = 0;
  private lastTime = 0;

  constructor(config: PipelineConfig) {
    this.sampleRate = config.sampleRate;
    this.fftSize = config.fftSize;
    this.hop = config.hop ?? defaultHop(config.sampleRate, config.fftSize);
    this.analyzer = new FrameAnalyzer({ sampleRate: this.sampleRate, fftSize: this.fftSize, hop: this.hop });
    this.grid = new LogGrid(this.sampleRate, this.fftSize);
    this.detector = new SoundDetector(config.detector ?? DEFAULT_DETECTOR_SETTINGS);
    const bins = this.fftSize / 2 + 1;
    const binHz = this.analyzer.binHz;
    const cal = config.calibrationPoints ?? null;
    this.binCorrection = new Float32Array(bins);
    for (let k = 0; k < bins; k++)
      this.binCorrection[k] = cal ? -calibrationAt(cal, Math.max(k * binHz, 1)) : 0;
    this.gridCorrection = new Float32Array(LOG_GRID_SIZE);
    if (cal) {
      for (let j = 0; j < LOG_GRID_SIZE; j++) {
        const f = 10 * Math.pow(this.grid.fMax / 10, j / (LOG_GRID_SIZE - 1));
        this.gridCorrection[j] = -calibrationAt(cal, f);
      }
    }
    const enbw = this.analyzer.fft.enbw;
    const mk = (w: Weighting) => {
      const g = new Float32Array(bins);
      for (let k = 1; k < bins; k++) {
        g[k] = Math.pow(10, (weightingDb(k * binHz, w) + this.binCorrection[k]) / 10) / enbw;
      }
      return g;
    };
    this.weightGain = { A: mk("A"), C: mk("C"), Z: mk("Z") };
    this.tonalPower = new Float32Array(bins);
    this.tonalDb = new Float32Array(bins);
  }

  get currentBaseline(): Baseline | null {
    return this.baseline;
  }

  setBaseline(b: Baseline | null): void {
    this.baseline = b;
    this.detector.setReference(b ? baselineReference(b) : null);
  }

  setProfiles(p: DetectorProfile[]): void {
    this.detector.setProfiles(p);
  }

  startBaseline(durationSec: number): void {
    this.recorder = new BaselineRecorder(durationSec, this.sampleRate, this.fftSize);
  }

  cancelBaseline(): void {
    this.recorder = null;
  }

  get baselineActive(): boolean {
    return this.recorder !== null;
  }

  /** Baseline value (uncalibrated dB) at a frequency, interpolated from the band grid. */
  private baselineAt = (f: number): number => {
    const b = this.baseline;
    if (!b) return -Infinity;
    const j = Math.round(this.grid_index(f));
    return b.gridDb[Math.max(0, Math.min(LOG_GRID_SIZE - 1, j))] ?? -Infinity;
  };

  private grid_index(f: number): number {
    return (Math.log(Math.max(f, 10) / 10) / Math.log(this.grid.fMax / 10)) * (LOG_GRID_SIZE - 1);
  }

  push(samples: Float32Array, onFrame: (pf: PipelineFrame) => void): void {
    this.analyzer.push(samples, (frame) => {
      const dt = this.frames === 0 ? this.hop / this.sampleRate : frame.time - this.lastTime;
      this.lastTime = frame.time;
      this.frames++;
      this.grid.map(frame.db, this.gridDb);

      const level = { A: 0, C: 0, Z: 0 };
      const { A, C, Z } = this.weightGain;
      for (let k = 1; k < frame.power.length; k++) {
        const p = frame.power[k];
        level.A += p * A[k];
        level.C += p * C[k];
        level.Z += p * Z[k];
      }

      const ta = 1 - Math.exp(-dt / TONAL_TAU);
      for (let k = 0; k < frame.power.length; k++) {
        this.tonalPower[k] += ta * (frame.power[k] - this.tonalPower[k]);
      }
      let tonalUpdated = false;
      if (this.frames % TONAL_EVERY === 0) {
        for (let k = 0; k < this.tonalDb.length; k++) this.tonalDb[k] = powerToDb(this.tonalPower[k]);
        this.tonal = findTonalPeaks(this.tonalDb, {
          binHz: this.analyzer.binHz,
          maxFreq: Math.min(20000, this.sampleRate * 0.45),
          reference: this.baseline ? this.baselineAt : undefined,
        });
        tonalUpdated = true;
      }

      // Ignore frames whose analysis window is not yet completely filled with signal.
      const settled = frame.time >= this.fftSize / this.sampleRate;
      let baselineProgress: number | null = null;
      let baselineDone: Baseline | null = null;
      if (this.recorder && settled) {
        this.recorder.add(frame, dt, level);
        baselineProgress = this.recorder.progress;
        if (this.recorder.done) {
          baselineDone = this.recorder.finish(this.grid, this.analyzer.bands.available);
          this.recorder = null;
          this.setBaseline(baselineDone);
        }
      }

      this.detector.hold = this.recorder !== null;
      const outputs = settled
        ? this.detector.process(frame.time, frame.bandDb, tonalUpdated ? this.tonal : null)
        : [];

      onFrame({
        frame,
        gridDb: this.gridDb,
        level: { A: powerToDb(level.A), C: powerToDb(level.C), Z: powerToDb(level.Z) },
        tonal: this.tonal,
        tonalUpdated,
        outputs,
        baselineProgress,
        baselineDone,
      });
    });
  }
}
