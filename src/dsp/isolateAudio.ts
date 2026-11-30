import { BAND_COUNT, bandEdges, bandIndexForFreq } from "./bands";

/** In-place complex radix-2 FFT (forward when `inverse` is false; inverse is unscaled). */
class ComplexFFT {
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly rev: Uint32Array;

  constructor(readonly n: number) {
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / n);
      this.sin[i] = Math.sin((2 * Math.PI * i) / n);
    }
    const bits = Math.log2(n);
    this.rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
  }

  transform(re: Float64Array, im: Float64Array, inverse: boolean): void {
    const n = this.n;
    for (let i = 0; i < n; i++) {
      const j = this.rev[i];
      if (j > i) {
        [re[i], re[j]] = [re[j], re[i]];
        [im[i], im[j]] = [im[j], im[i]];
      }
    }
    const sign = inverse ? 1 : -1;
    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1;
      const step = n / len;
      for (let i = 0; i < n; i += len) {
        for (let k = 0; k < half; k++) {
          const c = this.cos[k * step];
          const s = sign * this.sin[k * step];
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
  }
}

export interface IsolateOptions {
  /** Source signature: excess dB per 1/12-octave band. */
  signature: readonly number[];
  /** Baseline band levels (uncalibrated dB, mean of dB) for noise gating, if available. */
  baselineBandDb?: readonly (number | null)[] | null;
  /** Gain applied outside the source's footprint (linear). Default 0.03 (−30 dB). */
  floor?: number;
}

/**
 * Re-synthesises a recording with only the source's frequency footprint kept, and — when a
 * baseline is known — the room's normal noise gated out (Wiener-style spectral subtraction).
 * Short-time FFT with 75 % overlap, Hann analysis/synthesis windows.
 */
export function isolateAudio(samples: Float32Array, sampleRate: number, opts: IsolateOptions): Float32Array {
  const n = sampleRate > 60000 ? 8192 : 4096;
  const hop = n / 4;
  const fft = new ComplexFFT(n);
  const win = new Float64Array(n);
  let sumW = 0;
  let sumW2 = 0;
  for (let i = 0; i < n; i++) {
    win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
    sumW += win[i];
    sumW2 += win[i] * win[i];
  }
  const enbw = (n * sumW2) / (sumW * sumW);
  const binHz = sampleRate / n;
  const bins = n / 2 + 1;
  const floor = opts.floor ?? 0.03;

  // Footprint mask per bin, relative to the source's strongest band.
  const sig = opts.signature;
  const max = Math.max(3, ...sig);
  const lo = Math.max(3, max * 0.15);
  const hi = Math.max(lo + 2, max * 0.4);
  const mask = new Float64Array(bins);
  const noise = new Float64Array(bins);
  for (let k = 0; k < bins; k++) {
    const f = k * binHz;
    const b = bandIndexForFreq(Math.max(f, 1));
    const v = Math.max(sig[b] || 0, 0.6 * (sig[b - 1] || 0), 0.6 * (sig[b + 1] || 0));
    const x = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
    mask[k] = floor + (1 - floor) * x * x * (3 - 2 * x);
    const base = opts.baselineBandDb?.[b];
    if (base != null && b < BAND_COUNT) {
      const [e0, e1] = bandEdges(b);
      // Band power → expected noise power per FFT bin (same scaling as the analyzer).
      noise[k] = (Math.pow(10, base / 10) * enbw * binHz) / Math.max(binHz, e1 - e0);
    }
  }

  const total = samples.length;
  const padded = new Float64Array(total + 2 * n);
  for (let i = 0; i < total; i++) padded[n + i] = samples[i];
  const out = new Float64Array(padded.length);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const prevGain = new Float64Array(bins).fill(1);
  const scale = 2 / (sumW * sumW);
  const ola = sumW2 / hop; // overlap-add normalisation for Hann² at 75 % overlap
  for (let start = 0; start + n <= padded.length; start += hop) {
    for (let i = 0; i < n; i++) {
      re[i] = padded[start + i] * win[i];
      im[i] = 0;
    }
    fft.transform(re, im, false);
    for (let k = 0; k < bins; k++) {
      let g = mask[k];
      if (noise[k] > 0) {
        const p = (re[k] * re[k] + im[k] * im[k]) * scale;
        const gate = Math.max(0, 1 - (2 * noise[k]) / Math.max(p, 1e-30));
        g *= Math.max(0.05, Math.sqrt(gate));
      }
      // Light temporal smoothing against "musical noise".
      g = 0.6 * g + 0.4 * prevGain[k];
      prevGain[k] = g;
      re[k] *= g;
      im[k] *= g;
      if (k > 0 && k < n / 2) {
        re[n - k] *= g;
        im[n - k] *= g;
      }
    }
    fft.transform(re, im, true);
    for (let i = 0; i < n; i++) out[start + i] += (re[i] / n) * win[i];
  }
  const result = new Float32Array(total);
  for (let i = 0; i < total; i++) result[i] = out[n + i] / ola;
  return result;
}

/** Scale to a peak of `targetDb` dBFS so quiet room recordings are audible. Returns the gain in dB. */
export function normalize(samples: Float32Array, targetDb = -3): { samples: Float32Array; gainDb: number } {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  if (peak < 1e-9) return { samples, gainDb: 0 };
  const gain = Math.pow(10, targetDb / 20) / peak;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = samples[i] * gain;
  return { samples: out, gainDb: 20 * Math.log10(gain) };
}
