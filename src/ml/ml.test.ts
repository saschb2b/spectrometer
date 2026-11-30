import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { addToSource, betterSource, cosine, suggestName, topClasses } from "./autoLabel";
import { soundVector } from "./classifier";
import { categoryFor, friendlyName, isSourceLabel } from "./labels";
import { MODEL_SR, logMel, resample } from "./melFrontend";

const basis = new Float32Array(new Uint8Array(readFileSync("public/models/mel-basis.bin")).buffer);
const labels = JSON.parse(readFileSync("public/models/audioset-labels.json", "utf8")) as string[];

describe("mel frontend", () => {
  it("matches EfficientAT's PyTorch preprocessing", () => {
    const ref = JSON.parse(readFileSync("src/ml/fixtures/mel-reference.json", "utf8")) as {
      wave: number[];
      mel: number[][];
      frames: number;
    };
    const { data, frames } = logMel(Float32Array.from(ref.wave), basis);
    expect(frames).toBe(ref.frames);
    let maxDiff = 0;
    for (let m = 0; m < 128; m++) {
      for (let f = 0; f < frames; f++)
        maxDiff = Math.max(maxDiff, Math.abs(data[m * frames + f] - ref.mel[m][f]));
    }
    expect(maxDiff).toBeLessThan(2e-3);
  });

  it("resamples 48 → 32 kHz without aliasing", () => {
    const sr = 48000;
    const tone = (f: number) =>
      Float32Array.from({ length: sr }, (_, i) => Math.sin((2 * Math.PI * f * i) / sr));
    const amp = (x: Float32Array, f: number) => {
      let a = 0;
      let b = 0;
      for (let i = 2000; i < x.length - 2000; i++) {
        a += x[i] * Math.sin((2 * Math.PI * f * i) / MODEL_SR);
        b += x[i] * Math.cos((2 * Math.PI * f * i) / MODEL_SR);
      }
      return (2 * Math.sqrt(a * a + b * b)) / (x.length - 4000);
    };
    const kept = resample(tone(1000), sr, MODEL_SR);
    expect(kept.length).toBe(MODEL_SR);
    expect(amp(kept, 1000)).toBeGreaterThan(0.95);
    // 20 kHz cannot exist at 32 kHz; it must be filtered, not folded to 12 kHz.
    const folded = resample(tone(20000), sr, MODEL_SR);
    expect(amp(folded, 12000)).toBeLessThan(0.01);
  });
});

describe("labels", () => {
  it("knows which labels name a source and where they belong", () => {
    expect(isSourceLabel("Inside, small room")).toBe(false);
    expect(isSourceLabel("Mechanical fan")).toBe(true);
    expect(friendlyName("Walk, footsteps")).toBe("Footsteps");
    expect(categoryFor("Mechanical fan")).toBe("appliance");
    expect(categoryFor("Mains hum")).toBe("building");
    expect(categoryFor("Humming")).toBe("people");
    expect(categoryFor("Knock")).toBe("neighbours");
    expect(categoryFor("Traffic noise, roadway noise")).toBe("outside");
  });
});

describe("auto labelling", () => {
  const fan = labels.indexOf("Mechanical fan");
  const knock = labels.indexOf("Knock");
  const probs = (hot: number, p: number) => Float32Array.from(labels, (_, i) => (i === hot ? p : 0.01));
  const emb = (a: number) => Float32Array.from({ length: 8 }, (_, i) => (i === a ? 1 : 0));

  it("skips room labels when ranking", () => {
    const p = probs(labels.indexOf("Inside, small room"), 0.9);
    p[fan] = 0.4;
    expect(topClasses(p, labels, 1)[0][0]).toBe(fan);
  });

  it("names a source once the model is consistent", () => {
    let ml = addToSource(undefined, probs(fan, 0.4), emb(0));
    expect(suggestName(ml, labels)).toBeNull(); // one occurrence at 0.4: not sure enough yet
    ml = addToSource(ml, probs(fan, 0.5), emb(0));
    expect(suggestName(ml, labels)).toMatchObject({ name: "Fan", category: "appliance" });
  });

  it("compares sounds by the correlation of their logits", () => {
    const a = [-8, -6, 2, -7, 1];
    // Same shape, shifted and scaled (a louder or quieter take): identical for grouping.
    expect(cosine(soundVector(a), soundVector(a.map((v) => 2 * v - 3)))).toBeCloseTo(1, 6);
    // Different classes active: far apart, although all logits are negative-ish.
    expect(cosine(soundVector(a), soundVector([-8, 2, -6, 1, -7]))).toBeLessThan(0);
  });

  it("prefers a specific class over its umbrella class", () => {
    const p = probs(labels.indexOf("Speech"), 0.5);
    p[labels.indexOf("Whispering")] = 0.45;
    const ml = addToSource(addToSource(undefined, p, emb(0)), p, emb(0));
    expect(suggestName(ml, labels)?.name).toBe("Whispering");
  });

  it("moves an event only when it clearly sounds like another source", () => {
    const a = addToSource(addToSource(undefined, probs(fan, 0.5), emb(0)), probs(fan, 0.5), emb(0));
    const b = addToSource(addToSource(undefined, probs(knock, 0.5), emb(1)), probs(knock, 0.5), emb(1));
    const sources = [
      { id: "a", ml: a },
      { id: "b", ml: b },
    ];
    expect(betterSource(emb(1), "a", sources)?.id).toBe("b");
    expect(betterSource(emb(0), "a", sources)).toBeNull();
    const between = Float32Array.from({ length: 8 }, (_, i) => (i < 2 ? Math.SQRT1_2 : 0));
    expect(betterSource(between, "a", sources)).toBeNull();
    // Its own source has heard only one clip: too early to say it does not belong there.
    const young = [{ id: "c", ml: addToSource(undefined, probs(fan, 0.5), emb(0)) }, sources[1]];
    expect(betterSource(emb(1), "c", young)).toBeNull();
  });
});
