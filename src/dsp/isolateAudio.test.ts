import { describe, expect, it } from "vitest";
import { BAND_COUNT, bandIndexForFreq } from "./bands";
import { isolateAudio, levelForListening, normalize } from "./isolateAudio";
import { fridge, knocks, learnProfile, makeClip, score, techRoom, BENCH_SR } from "./isolationBench";

const SR = 48000;

function tone(f: number, amp: number, n: number): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = amp * Math.sin((2 * Math.PI * f * i) / SR);
  return out;
}

function rms(x: Float32Array, from = 0, to = x.length): number {
  let s = 0;
  for (let i = from; i < to; i++) s += x[i] * x[i];
  return Math.sqrt(s / (to - from));
}

/** Level of a frequency component via correlation with sine/cosine. */
function componentAmp(x: Float32Array, f: number): number {
  let a = 0;
  let b = 0;
  const from = 8192;
  const to = x.length - 8192;
  for (let i = from; i < to; i++) {
    a += x[i] * Math.sin((2 * Math.PI * f * i) / SR);
    b += x[i] * Math.cos((2 * Math.PI * f * i) / SR);
  }
  return (2 * Math.sqrt(a * a + b * b)) / (to - from);
}

describe("isolateAudio", () => {
  it("passes audio unchanged with an all-pass signature", () => {
    const x = tone(440, 0.3, SR);
    const y = isolateAudio(x, SR, { signature: new Array<number>(BAND_COUNT).fill(20) });
    expect(rms(y, 8192, SR - 8192) / rms(x, 8192, SR - 8192)).toBeCloseTo(1, 1);
  });

  it("keeps the source's band and suppresses the rest", () => {
    const n = SR * 2;
    const hum = tone(100, 0.2, n);
    const whistle = tone(3000, 0.2, n);
    const mix = hum.map((v, i) => v + whistle[i]);
    const signature = new Array<number>(BAND_COUNT).fill(0);
    signature[bandIndexForFreq(100)] = 40;
    const y = isolateAudio(mix, SR, { signature, tonal: [100] });
    expect(componentAmp(y, 100)).toBeGreaterThan(0.15);
    expect(componentAmp(y, 3000)).toBeLessThan(0.02);
  });

  it("normalizes quiet recordings", () => {
    const { samples, gainDb } = normalize(tone(200, 0.001, 4800));
    expect(Math.max(...samples)).toBeCloseTo(Math.pow(10, -3 / 20), 2);
    expect(gainDb).toBeCloseTo(57, 0);
  });

  it("levels the event, not the pre-roll", () => {
    const x = new Float32Array(SR * 2);
    for (let i = SR; i < 2 * SR; i++) x[i] = 0.001 * Math.sin((2 * Math.PI * 300 * i) / SR);
    const y = levelForListening(x, SR, [1, 2]);
    expect(rms(y, SR, 2 * SR)).toBeCloseTo(0.1, 2);
  });
});

/** Quality floor measured on the isolation bench (see `npm run bench:isolate`). */
describe("isolation quality", () => {
  const f = learnProfile(() => fridge(1));
  const k = learnProfile(() => knocks(3), 9, "short");
  const run = (clip: ReturnType<typeof makeClip>, p: typeof f, kind: "sustained" | "short") =>
    score(
      isolateAudio(clip.mix, BENCH_SR, {
        signature: p.profile.signature,
        tonal: p.profile.tonal,
        kind,
        baselineBandDb: p.baseline?.bandDb ?? null,
        mark: clip.mark,
      }),
      clip,
    );

  it("keeps a source that plays alone nearly untouched", () => {
    const clip = makeClip({ target: fridge(5), seconds: 8, pre: 1.5 });
    const r = run(clip, f, "sustained");
    expect(r.sdr).toBeGreaterThan(27); // better than the unprocessed clip (25.8 dB)
    expect(r.quiet).toBeLessThan(-12);
  }, 60_000);

  it("removes a machine that was already running before the event", () => {
    const clip = makeClip({
      target: fridge(5),
      interferer: techRoom(6),
      seconds: 8,
      pre: 1.5,
      interfererInPreRoll: true,
    });
    expect(run(clip, f, "sustained").sdr - score(clip.mix, clip).sdr).toBeGreaterThan(7);
  }, 60_000);

  it("pulls knocks out of a running fridge", () => {
    const clip = makeClip({
      target: knocks(7),
      interferer: fridge(8),
      seconds: 3,
      pre: 1.5,
      interfererInPreRoll: true,
    });
    expect(run(clip, k, "short").sdr - score(clip.mix, clip).sdr).toBeGreaterThan(11);
  }, 60_000);
});
