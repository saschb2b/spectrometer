import { BAND_COUNT, BandMapper } from "./bands";
import { RealSpectrum, powerToDb } from "./fft";

export interface Frame {
  index: number;
  /** Stream time in seconds at the end of the analysis window. */
  time: number;
  /** One-sided linear power per FFT bin (mean square, re 1.0). */
  power: Float32Array;
  /** Same in dB (dBFS RMS, uncalibrated). */
  db: Float32Array;
  /** 1/12-octave band levels in dB (uncalibrated). NaN where unavailable. */
  bandDb: Float32Array;
  /** Broadband RMS of the newest hop in dBFS. */
  rmsDb: number;
}

export interface AnalyzerConfig {
  sampleRate: number;
  fftSize: number;
  hop: number;
}

/** Picks a power-of-two hop close to ~21 ms so every sample rate gets a similar time resolution. */
export function defaultHop(sampleRate: number, fftSize: number): number {
  const target = sampleRate * 0.021;
  const hop = Math.pow(2, Math.round(Math.log2(target)));
  return Math.min(hop, fftSize);
}

/**
 * Turns an arbitrary-length stream of samples into overlapping FFT frames. Buffers are reused
 * between frames: consumers must copy what they keep.
 */
export class FrameAnalyzer {
  readonly config: AnalyzerConfig;
  readonly fft: RealSpectrum;
  readonly bands: BandMapper;
  readonly binHz: number;
  private readonly ring: Float32Array;
  private writePos = 0;
  private sinceFrame = 0;
  private hopSumSq = 0;
  private totalSamples = 0;
  private frameIndex = 0;
  private readonly frame: Frame;
  private readonly bandPower: Float32Array;

  constructor(config: AnalyzerConfig) {
    this.config = config;
    this.fft = new RealSpectrum(config.fftSize);
    this.bands = new BandMapper(config.sampleRate, config.fftSize, this.fft.enbw);
    this.binHz = config.sampleRate / config.fftSize;
    this.ring = new Float32Array(config.fftSize);
    this.bandPower = new Float32Array(BAND_COUNT);
    this.frame = {
      index: 0,
      time: 0,
      power: new Float32Array(this.fft.bins),
      db: new Float32Array(this.fft.bins),
      bandDb: new Float32Array(BAND_COUNT),
      rmsDb: -200,
    };
  }

  push(samples: Float32Array, onFrame: (frame: Frame) => void): void {
    const { fftSize, hop, sampleRate } = this.config;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      this.ring[this.writePos] = s;
      this.writePos = (this.writePos + 1) % fftSize;
      this.hopSumSq += s * s;
      this.sinceFrame++;
      this.totalSamples++;
      if (this.sinceFrame >= hop) {
        const f = this.frame;
        this.fft.power(this.ring, this.writePos, f.power);
        for (let k = 0; k < f.power.length; k++) f.db[k] = powerToDb(f.power[k]);
        this.bands.apply(f.power, this.bandPower);
        for (let b = 0; b < BAND_COUNT; b++) {
          const p = this.bandPower[b];
          f.bandDb[b] = Number.isNaN(p) ? Number.NaN : powerToDb(p);
        }
        f.rmsDb = powerToDb(this.hopSumSq / this.sinceFrame);
        f.index = this.frameIndex++;
        f.time = this.totalSamples / sampleRate;
        this.sinceFrame = 0;
        this.hopSumSq = 0;
        onFrame(f);
      }
    }
  }
}
