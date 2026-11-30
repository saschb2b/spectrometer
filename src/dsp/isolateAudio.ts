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
  /** The source's tonal components (Hz). Matching tones are kept, other strong tones suppressed. */
  tonal?: readonly number[];
  /** "short" sources use short windows (sharp attacks); continuous ones long windows (fine tones). */
  kind?: "sustained" | "short";
  /** Baseline band levels (uncalibrated dB) — the noise profile when the clip has no quiet part. */
  baselineBandDb?: readonly (number | null)[] | null;
  /** Where the event sits in the clip (s). The rest of the clip is used as the noise profile. */
  mark?: [number, number] | null;
  /** Gain estimator: OM-LSA (default) or the simple soft gate. Exposed for the bench. */
  method?: "omlsa" | "gate";
  /** Harmonic/percussive split (default off: it hurt knocks on the bench). Exposed for the bench. */
  hpss?: boolean;
  /** Other known sources that were sounding at the same time: their expected share is removed. */
  others?: readonly { signature: readonly number[]; tonal: readonly number[] }[];
}

/** How far sounds that are not the source are turned down (dB). Limited, not muted: fewer artifacts. */
const REDUCTION_DB = 24;
/** Outside the source's frequency footprint (dB). */
const FOOTPRINT_FLOOR_DB = 20;
/** A bin counts as signal when it is this far above the noise profile (dB) … */
const SENSITIVITY_DB = 6;
/** … with a soft transition this wide (dB). */
const KNEE_DB = 6;

const dbToGain = (db: number) => Math.pow(10, db / 20);

/** Exponential integral E1(x), x > 0 (Abramowitz & Stegun 5.1.53 / 5.1.56). */
function expint(x: number): number {
  if (x <= 0) return 30;
  if (x < 1) {
    return (
      -0.57721566 +
      x * (0.99999193 + x * (-0.24991055 + x * (0.05519968 + x * (-0.00976004 + x * 0.00107857)))) -
      Math.log(x)
    );
  }
  const num = x * x + 2.334733 * x + 0.250621;
  const den = x * x + 3.330657 * x + 1.681534;
  return (Math.exp(-x) / x) * (num / den);
}

/** Average gains over ±`octaves` around each bin (at least one bin), via prefix sums. */
function smoothAcrossFrequency(g: Float32Array, octaves: number): Float32Array {
  const bins = g.length;
  const prefix = new Float64Array(bins + 1);
  for (let k = 0; k < bins; k++) prefix[k + 1] = prefix[k] + g[k];
  const out = new Float32Array(bins);
  const ratio = Math.pow(2, octaves) - 1;
  for (let k = 0; k < bins; k++) {
    const w = Math.max(1, Math.round(k * ratio));
    const a = Math.max(0, k - w);
    const b = Math.min(bins, k + w + 1);
    out[k] = (prefix[b] - prefix[a]) / (b - a);
  }
  return out;
}

function median(values: Float32Array, len: number): number {
  const a = values.subarray(0, len).sort();
  return len % 2 ? a[len >> 1] : 0.5 * (a[(len >> 1) - 1] + a[len >> 1]);
}

/**
 * Re-synthesises a clip with only the source left:
 *
 * 1. Noise profile per frequency bin from the clip's own quiet part (before/after the event) —
 *    whatever was already sounding there, including other machines, is treated as noise. Falls back
 *    to the room baseline; without either, the gate stays open.
 * 2. Soft spectral gate against that profile (knee instead of a hard cut, limited reduction),
 *    smoothed across neighbouring frequencies and over time (fast attack, slower release) — this is
 *    what avoids the watery "musical noise" of naive spectral subtraction.
 * 3. Source footprint: frequencies the source does not use are turned down further (soft edges).
 * 4. Tones (continuous sources): long analysis windows resolve individual hum harmonics; tones that
 *    match the source are kept with narrow masks, other strong tones are suppressed even inside the
 *    footprint (e.g. 100 Hz mains hum next to a fridge's 98 Hz harmonic).
 * Short sources (knocks, words) use ~43 ms windows: short enough for attacks, long enough to avoid
 * the rough, "crunchy" sound of very short windows.
 */
export function isolateAudio(samples: Float32Array, sampleRate: number, opts: IsolateOptions): Float32Array {
  const short = opts.kind === "short";
  const n = short ? (sampleRate > 60000 ? 4096 : 2048) : sampleRate > 60000 ? 65536 : 32768;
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
  const scale = 2 / (sumW * sumW);

  // --- STFT -------------------------------------------------------------------------------------
  const total = samples.length;
  const padded = new Float64Array(total + 2 * n);
  for (let i = 0; i < total; i++) padded[n + i] = samples[i];
  const starts: number[] = [];
  for (let s = 0; s + n <= padded.length; s += hop) starts.push(s);
  const frames = starts.length;
  const specRe: Float32Array[] = [];
  const specIm: Float32Array[] = [];
  const levelDb: Float32Array[] = [];
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (const start of starts) {
    for (let i = 0; i < n; i++) {
      re[i] = padded[start + i] * win[i];
      im[i] = 0;
    }
    fft.transform(re, im, false);
    const r = new Float32Array(bins);
    const m = new Float32Array(bins);
    const l = new Float32Array(bins);
    for (let k = 0; k < bins; k++) {
      r[k] = re[k];
      m[k] = im[k];
      l[k] = 10 * Math.log10((re[k] * re[k] + im[k] * im[k]) * scale + 1e-30);
    }
    specRe.push(r);
    specIm.push(m);
    levelDb.push(l);
  }

  // --- 1. Noise profile -------------------------------------------------------------------------
  const frameTime = (f: number) => (starts[f] - n) / sampleRate; // clip seconds at window start
  const winSec = n / sampleRate;
  const quiet: number[] = [];
  if (opts.mark) {
    const [a, b] = opts.mark;
    for (let f = 0; f < frames; f++) {
      const t0 = frameTime(f);
      const t1 = t0 + winSec;
      const inside = t0 >= -winSec * 0.25 && t1 <= total / sampleRate + winSec * 0.25;
      if (inside && (t1 <= a - 0.05 || t0 >= b + 0.15)) quiet.push(f);
    }
  }
  const noiseDb = new Float32Array(bins);
  const noiseSpread = new Float32Array(bins);
  if (quiet.length >= 2) {
    for (let k = 0; k < bins; k++) {
      let sum = 0;
      let sq = 0;
      for (const f of quiet) {
        sum += levelDb[f][k];
        sq += levelDb[f][k] * levelDb[f][k];
      }
      const mean = sum / quiet.length;
      noiseDb[k] = mean;
      noiseSpread[k] = Math.sqrt(Math.max(0, sq / quiet.length - mean * mean));
    }
  } else if (opts.baselineBandDb) {
    for (let k = 0; k < bins; k++) {
      const b = bandIndexForFreq(Math.max(k * binHz, 1));
      const base = opts.baselineBandDb[b];
      const [e0, e1] = bandEdges(b);
      noiseDb[k] =
        base != null && b < BAND_COUNT
          ? base + 10 * Math.log10((enbw * binHz) / Math.max(binHz, e1 - e0))
          : -200;
      noiseSpread[k] = 3;
    }
  } else {
    // No quiet part and no baseline: there is nothing to tell noise from a steady source, so the
    // gate stays open (a percentile guess would erase constant hums — the sounds people care about).
    noiseDb.fill(-300);
  }

  // --- 3. Footprint (soft, with a floor) ----------------------------------------------------------
  const sig = opts.signature;
  const sigMax = Math.max(3, ...sig);
  const lo = Math.max(3, sigMax * 0.12);
  const hi = Math.max(lo + 3, sigMax * 0.35);
  const fpFloor = dbToGain(-FOOTPRINT_FLOOR_DB);
  const footprint = new Float32Array(bins);
  for (let k = 0; k < bins; k++) {
    const b = bandIndexForFreq(Math.max(k * binHz, 1));
    const v = Math.max(sig[b] || 0, 0.7 * (sig[b - 1] || 0), 0.7 * (sig[b + 1] || 0));
    const x = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
    footprint[k] = fpFloor + (1 - fpFloor) * x * x * (3 - 2 * x);
  }

  // --- 3b. Explaining away: where another known source is expected to dominate, turn it down -----
  // Model-based: the learned band templates say where each source is expected to be loud.
  const others = opts.others ?? [];
  if (others.length > 0) {
    for (let k = 0; k < bins; k++) {
      const b = bandIndexForFreq(Math.max(k * binHz, 1));
      const t = Math.max(sig[b] || 0, 0.7 * (sig[b - 1] || 0), 0.7 * (sig[b + 1] || 0));
      let o = 0;
      for (const other of others) o = Math.max(o, other.signature[b] || 0);
      if (o <= 0) continue;
      // Only where the other source clearly dominates (> 6…14 dB above the target): shared bands
      // stay intact, otherwise the target's own components would be damaged too.
      const x = Math.min(1, Math.max(0, (o - t - 6) / 8));
      footprint[k] *= 1 - (1 - fpFloor) * x * x * (3 - 2 * x);
    }
  }

  const hopSec = hop / sampleRate;
  const method = opts.method ?? "omlsa";

  // --- 2a. OM-LSA (Ephraim & Malah's log-spectral amplitude estimator with decision-directed
  //         a-priori SNR, weighted by the presence probability — Cohen & Berdugo 2001) ----------------
  const lsaGains: Float32Array[] = [];
  if (method === "omlsa") {
    const gMin = dbToGain(-REDUCTION_DB);
    // Decision-directed smoothing with a time constant in seconds (0.98 at 8 ms hops ≈ 0.4 s).
    const alpha = Math.exp(-hopSec / 0.4);
    const qRatio = 0.3 / 0.7; // prior probability of absence / presence
    const xiMin = Math.pow(10, -25 / 10);
    // Mean of dB under-estimates the mean power of noise by ~2.5 dB (exponential distribution).
    const lambda = new Float64Array(bins);
    for (let k = 0; k < bins; k++) lambda[k] = Math.pow(10, (noiseDb[k] + 2.51) / 10) + 1e-30;
    const prevA2 = new Float64Array(bins); // |Â|² of the previous frame
    for (let f = 0; f < frames; f++) {
      const g = new Float32Array(bins);
      for (let k = 0; k < bins; k++) {
        const power = Math.pow(10, levelDb[f][k] / 10);
        // Both SNRs bounded the same way (±50 dB); the presence likelihood in the log domain.
        const gamma = Math.min(power / lambda[k], 1e5);
        const xi = Math.min(
          1e5,
          Math.max(
            xiMin,
            f === 0
              ? Math.max(gamma - 1, 0)
              : alpha * (prevA2[k] / lambda[k]) + (1 - alpha) * Math.max(gamma - 1, 0),
          ),
        );
        const v = (xi / (1 + xi)) * gamma;
        const gLsa = Math.min(1, (xi / (1 + xi)) * Math.exp(0.5 * expint(v)));
        const logLambda = v - Math.log(1 + xi);
        const pPresence = 1 / (1 + qRatio * Math.exp(-Math.max(-50, Math.min(50, logLambda))));
        const gain = Math.pow(gLsa, pPresence) * Math.pow(gMin, 1 - pPresence);
        g[k] = gain;
        prevA2[k] = gLsa * gLsa * power;
      }
      // Broadband short sounds (knocks, words): smooth across frequency against crunchy holes.
      // Hums: no — their energy sits in narrow harmonic peaks that smoothing would blur.
      lsaGains.push(short ? smoothAcrossFrequency(g, 1 / 24) : g);
    }
  }

  // --- 2b. Harmonic / percussive split (FitzGerald 2010, median filtering with a margin) -------
  // Continuous sources keep the "horizontal" (steady) part, short sources the "vertical" (transient)
  // part; whatever is clearly the other kind is turned down.
  const hpGains: Float32Array[] = [];
  if (opts.hpss ?? false) {
    const timeSec = short ? 0.2 : 1.6;
    const tHalf = Math.max(1, Math.round(timeSec / hopSec / 2));
    const fHz = short ? 700 : 40;
    const fHalf = Math.max(2, Math.round(fHz / binHz / 2));
    const buf = new Float32Array(Math.max(2 * tHalf + 1, 2 * fHalf + 1));
    const margin = 2; // separation factor β (FitzGerald 2014)
    const floorHp = dbToGain(-FOOTPRINT_FLOOR_DB);
    const harm: Float32Array[] = [];
    for (let f = 0; f < frames; f++) harm.push(new Float32Array(bins));
    for (let k = 0; k < bins; k++) {
      for (let f = 0; f < frames; f++) {
        let len = 0;
        for (let j = Math.max(0, f - tHalf); j <= Math.min(frames - 1, f + tHalf); j++)
          buf[len++] = levelDb[j][k];
        harm[f][k] = median(buf, len);
      }
    }
    for (let f = 0; f < frames; f++) {
      const l = levelDb[f];
      const g = new Float32Array(bins);
      for (let k = 0; k < bins; k++) {
        let len = 0;
        for (let j = Math.max(0, k - fHalf); j <= Math.min(bins - 1, k + fHalf); j++) buf[len++] = l[j];
        const perc = median(buf, len);
        // dB difference: > +6 dB (factor 2 in amplitude) means clearly the other kind.
        const other = short ? harm[f][k] - perc : perc - harm[f][k];
        const x = Math.min(1, Math.max(0, (other - 20 * Math.log10(margin)) / 6));
        g[k] = 1 - (1 - floorHp) * x;
      }
      hpGains.push(g);
    }
  }

  // --- 2. Soft gate, smoothed over frequency and time ------------------------------------------
  const red = dbToGain(-REDUCTION_DB);
  const gains: Float32Array[] = [];
  const prefix = new Float64Array(bins + 1);
  for (let f = 0; f < frames; f++) {
    const raw = new Float32Array(bins);
    for (let k = 0; k < bins; k++) {
      const thr = noiseDb[k] + SENSITIVITY_DB + 0.5 * noiseSpread[k];
      const x = Math.min(1, Math.max(0, (levelDb[f][k] - (thr - KNEE_DB)) / KNEE_DB));
      raw[k] = red + (1 - red) * x;
    }
    // Frequency smoothing: ±3 % of the frequency (at least one bin), via prefix sums.
    prefix[0] = 0;
    for (let k = 0; k < bins; k++) prefix[k + 1] = prefix[k] + raw[k];
    const g = new Float32Array(bins);
    for (let k = 0; k < bins; k++) {
      const w = Math.max(1, Math.round(k * 0.03));
      const a = Math.max(0, k - w);
      const b = Math.min(bins, k + w + 1);
      g[k] = (prefix[b] - prefix[a]) / (b - a);
    }
    gains.push(g);
  }
  const release = Math.exp(-hopSec / (short ? 0.04 : 0.12));
  const attack = Math.exp(-hopSec / 0.01);
  for (let f = 1; f < frames; f++) {
    const g = gains[f];
    const p = gains[f - 1];
    for (let k = 0; k < bins; k++) g[k] = Math.max(g[k], p[k] * release);
  }
  for (let f = frames - 2; f >= 0; f--) {
    const g = gains[f];
    const nx = gains[f + 1];
    for (let k = 0; k < bins; k++) g[k] = Math.max(g[k], nx[k] * attack);
  }

  // --- 4. Tones -----------------------------------------------------------------------------------
  const tonal = !short ? (opts.tonal ?? []) : [];
  const matchesSource = (freq: number) => tonal.some((t) => Math.abs(t - freq) <= t * 0.01 + 0.6);
  const otherTonal = others.flatMap((o) => o.tonal);
  const matchesOther = (freq: number) => otherTonal.some((t) => Math.abs(t - freq) <= t * 0.006 + 0.4);
  const tonalBoost = new Float32Array(bins);
  const tonalCut = new Float32Array(bins);
  const cut = dbToGain(-REDUCTION_DB - 6);

  // --- Apply & resynthesise ----------------------------------------------------------------------
  const out = new Float64Array(padded.length);
  const ola = sumW2 / hop;
  for (let f = 0; f < frames; f++) {
    const l = levelDb[f];
    const g = gains[f];
    tonalBoost.fill(0);
    tonalCut.fill(1);
    if (!short) {
      // Prominent narrow peaks: kept if they belong to the source, suppressed otherwise.
      for (let k = 3; k < bins - 3; k++) {
        const v = l[k];
        if (!(v > l[k - 1] && v >= l[k + 1] && v > l[k - 2] && v >= l[k + 2])) continue;
        if (v < noiseDb[k] + SENSITIVITY_DB + 6) continue;
        const span = Math.max(6, Math.round(k * 0.05));
        let floor = 0;
        let cnt = 0;
        for (let j = Math.max(0, k - span); j <= Math.min(bins - 1, k + span); j++) {
          if (Math.abs(j - k) <= 3) continue;
          floor += l[j];
          cnt++;
        }
        if (cnt === 0 || v - floor / cnt < 10) continue;
        const freq = k * binHz;
        const own = matchesSource(freq) && !matchesOther(freq);
        for (let j = Math.max(0, k - 3); j <= Math.min(bins - 1, k + 3); j++) {
          if (own) tonalBoost[j] = 1;
          else if (tonal.length > 0 || matchesOther(freq)) tonalCut[j] = Math.min(tonalCut[j], cut);
        }
      }
    }
    const r = specRe[f];
    const m = specIm[f];
    const base = method === "omlsa" ? lsaGains[f] : g;
    const hp = hpGains.length > 0 ? hpGains[f] : null;
    for (let i = 0; i < n; i++) {
      re[i] = 0;
      im[i] = 0;
    }
    for (let k = 0; k < bins; k++) {
      const gain = Math.max(tonalBoost[k], base[k] * footprint[k] * tonalCut[k] * (hp ? hp[k] : 1));
      re[k] = r[k] * gain;
      im[k] = m[k] * gain;
      if (k > 0 && k < n / 2) {
        re[n - k] = r[k] * gain;
        im[n - k] = -m[k] * gain;
      }
    }
    fft.transform(re, im, true);
    const start = starts[f];
    for (let i = 0; i < n; i++) out[start + i] += (re[i] / n) * win[i];
  }
  const result = new Float32Array(total);
  for (let i = 0; i < total; i++) result[i] = out[n + i] / ola;
  return result;
}

/**
 * Level a clip for listening: the event part to about −20 dBFS RMS, peaks limited to −1 dBFS.
 * Both versions (recorded / isolated) are levelled the same way so switching compares fairly.
 */
export function levelForListening(
  samples: Float32Array,
  sampleRate: number,
  mark: [number, number] | null,
): Float32Array {
  const a = mark ? Math.max(0, Math.floor(mark[0] * sampleRate)) : 0;
  const b = mark ? Math.min(samples.length, Math.ceil(mark[1] * sampleRate)) : samples.length;
  let sq = 0;
  let peak = 0;
  for (let i = a; i < b; i++) sq += samples[i] * samples[i];
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  const rms = Math.sqrt(sq / Math.max(1, b - a));
  if (rms < 1e-12 || peak < 1e-12) return samples;
  const gain = Math.min(Math.pow(10, -20 / 20) / rms, Math.pow(10, -1 / 20) / peak);
  return samples.map((v) => v * gain);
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
