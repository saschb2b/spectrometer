import { mulberry32 } from "./demoScene";
import type { Occurrence } from "./detector";
import { AnalysisPipeline } from "./pipeline";

/**
 * Isolation test bench: builds clips from separately known parts (target, interferer, room) so the
 * quality of "play isolated" can be measured instead of judged by ear. Used by the tests and by
 * `npm run trace`-style experiments.
 */
export const BENCH_SR = 48000;

type Gen = (n: number) => Float32Array;

function biquadBandpass(f: number, q: number) {
  const w = (2 * Math.PI * f) / BENCH_SR;
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  const b0 = alpha / a0;
  const b2 = -alpha / a0;
  const a1 = (-2 * Math.cos(w)) / a0;
  const a2 = (1 - alpha) / a0;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  return (x: number) => {
    const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y;
  };
}

/** Fridge: 49 Hz compressor hum with harmonics plus fan noise around 600 Hz. */
export function fridge(seed = 1): Gen {
  const rand = mulberry32(seed);
  const bp1 = biquadBandpass(620, 1.4);
  const bp2 = biquadBandpass(620, 1.4);
  let t = 0;
  return (n) => {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++, t++) {
      const s = t / BENCH_SR;
      const f0 = 49.2 + 0.25 * Math.sin(s * 0.7);
      const ph = 2 * Math.PI * f0 * s;
      out[i] =
        0.016 * (Math.sin(ph) + 0.55 * Math.sin(2 * ph) + 0.35 * Math.sin(3 * ph) + 0.22 * Math.sin(4 * ph)) +
        0.012 * bp2(bp1(rand() * 2 - 1));
    }
    return out;
  };
}

/** Technical room: 100/200/300 Hz transformer hum, 1.18 kHz whine, low rumble. */
export function techRoom(seed = 2): Gen {
  const rand = mulberry32(seed);
  const rumble = biquadBandpass(45, 1.2);
  let t = 0;
  return (n) => {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++, t++) {
      const s = t / BENCH_SR;
      out[i] =
        0.01 *
          (Math.sin(2 * Math.PI * 100 * s) +
            0.45 * Math.sin(2 * Math.PI * 200 * s) +
            0.3 * Math.sin(2 * Math.PI * 300 * s)) +
        0.0012 * Math.sin(2 * Math.PI * 1180 * s) +
        0.03 * rumble(rand() * 2 - 1);
    }
    return out;
  };
}

/** Knock-knock: decaying resonances at 190/430/1100 Hz plus a click. */
export function knocks(seed = 3): Gen {
  const rand = mulberry32(seed);
  let t = 0;
  return (n) => {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++, t++) {
      const s = t / BENCH_SR;
      let v = 0;
      for (let k = 0; k < 3; k++) {
        const x = s - k * 0.28;
        if (x < 0 || x > 0.3) continue;
        const w = 2 * Math.PI * x;
        v +=
          0.05 *
          (Math.sin(w * 190) * Math.exp(-x / 0.045) +
            0.6 * Math.sin(w * 430) * Math.exp(-x / 0.03) +
            0.3 * Math.sin(w * 1100) * Math.exp(-x / 0.015) +
            0.4 * (rand() * 2 - 1) * Math.exp(-x / 0.008));
      }
      out[i] = v;
    }
    return out;
  };
}

/** Quiet room: pink-ish noise plus microphone self-noise. */
export function room(seed = 4): Gen {
  const rand = mulberry32(seed);
  const b = [0, 0, 0];
  return (n) => {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const w = rand() * 2 - 1;
      b[0] = 0.99765 * b[0] + w * 0.099046;
      b[1] = 0.963 * b[1] + w * 0.2965164;
      b[2] = 0.57 * b[2] + w * 1.0526913;
      out[i] = (b[0] + b[1] + b[2] + w * 0.1848) * 0.0004 + w * 0.00006;
    }
    return out;
  };
}

/** Learn a source the way the app does: baseline from the room, then let the detector meet it. */
export function learnProfile(make: () => Gen, roomSeed = 9, kind: "sustained" | "short" = "sustained") {
  const pipe = new AnalysisPipeline({ sampleRate: BENCH_SR, fftSize: 8192 });
  pipe.startBaseline(5);
  const r = room(roomSeed);
  const chunk = 2048;
  const target = make();
  const found: { profile: { signature: number[]; tonal: number[] } | null } = { profile: null };
  const occ: Occurrence[] = [];
  const total = BENCH_SR * (kind === "short" ? 12 : 30);
  for (let n = 0; n < total; n += chunk) {
    const s = r(chunk);
    const t = n / BENCH_SR;
    if (kind === "short" ? t >= 7 : t >= 7 && t < 25) {
      const x = target(chunk);
      for (let i = 0; i < chunk; i++) s[i] += x[i];
    }
    pipe.push(s, (pf) => {
      for (const o of pf.outputs) {
        if (o.type === "new-profile" && !found.profile) found.profile = o.profile;
        if (o.type === "occurrence") occ.push(o.occurrence);
      }
    });
  }
  if (!found.profile) throw new Error("bench: source was not learned");
  return { profile: found.profile, baseline: pipe.currentBaseline };
}

export interface BenchClip {
  mix: Float32Array;
  target: Float32Array;
  mark: [number, number];
}

/** A clip: `pre` s of room (+ interferer if `interfererInPreRoll`), then target + interferer. */
export function makeClip(opts: {
  target: Gen;
  interferer?: Gen;
  seconds: number;
  pre: number;
  interfererInPreRoll?: boolean;
  roomSeed?: number;
}): BenchClip {
  const n = Math.round(opts.seconds * BENCH_SR);
  const start = Math.round(opts.pre * BENCH_SR);
  const mix = room(opts.roomSeed ?? 11)(n);
  const target = new Float32Array(n);
  const t = opts.target(n - start);
  target.set(t, start);
  for (let i = 0; i < n; i++) mix[i] += target[i];
  if (opts.interferer) {
    const from = opts.interfererInPreRoll ? 0 : start;
    const x = opts.interferer(n - from);
    for (let i = 0; i < x.length; i++) mix[from + i] += x[i];
  }
  return { mix, target, mark: [opts.pre, opts.seconds] };
}

/**
 * Scores an isolated output against the true target:
 *  - sdr: signal-to-distortion ratio on the event (dB, higher is better; everything that is not the
 *    scaled target — leftover interference, noise and artifacts — counts as distortion)
 *  - quiet: output energy where the target is silent, relative to the input there (dB, lower is better)
 */
export function score(output: Float32Array, clip: BenchClip): { sdr: number; quiet: number } {
  const a = Math.round(clip.mark[0] * BENCH_SR) + 4096;
  const b = Math.min(output.length, Math.round(clip.mark[1] * BENCH_SR)) - 4096;
  let st = 0;
  let ss = 0;
  for (let i = a; i < b; i++) {
    st += output[i] * clip.target[i];
    ss += clip.target[i] * clip.target[i];
  }
  const alpha = st / Math.max(ss, 1e-20);
  let num = 0;
  let den = 0;
  for (let i = a; i < b; i++) {
    const s = alpha * clip.target[i];
    const e = output[i] - s;
    num += s * s;
    den += e * e;
  }
  const qEnd = Math.round(clip.mark[0] * BENCH_SR) - 2048;
  let qo = 0;
  let qi = 0;
  for (let i = 2048; i < qEnd; i++) {
    qo += output[i] * output[i];
    qi += clip.mix[i] * clip.mix[i];
  }
  return {
    sdr: 10 * Math.log10(num / Math.max(den, 1e-20)),
    quiet: qEnd > 4096 ? 10 * Math.log10(qo / Math.max(qi, 1e-20)) : 0,
  };
}
