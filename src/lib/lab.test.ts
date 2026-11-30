import { describe, expect, it } from "vitest";
import { BAND_COUNT } from "@/dsp/bands";
import { project2d } from "@/dsp/pca";
import { rhythm, weekHourMatrix } from "./patterns";
import { decodeSignature, encodeSignature } from "./sigCodec";

describe("signature codec", () => {
  it("round-trips at 0.5 dB resolution", () => {
    const sig = Array.from({ length: BAND_COUNT }, (_, i) => (i % 7 === 0 ? 12.3 + i / 10 : 0));
    const back = decodeSignature(encodeSignature(sig));
    sig.forEach((v, i) => expect(Math.abs(back[i] - v)).toBeLessThanOrEqual(0.25));
  });
});

describe("project2d", () => {
  it("separates two clusters", () => {
    const a = (k: number) => Array.from({ length: 10 }, (_, i) => (i < 5 ? 20 + k : k));
    const b = (k: number) => Array.from({ length: 10 }, (_, i) => (i >= 5 ? 20 + k : k));
    const { points, explained } = project2d([a(0), a(1), a(2), b(0), b(1), b(2)]);
    const xa = points.slice(0, 3).map((p) => p[0]);
    const xb = points.slice(3).map((p) => p[0]);
    expect(Math.max(...xa) < Math.min(...xb) || Math.max(...xb) < Math.min(...xa)).toBe(true);
    expect(explained).toBeGreaterThan(0.9);
  });
});

describe("patterns", () => {
  const t0 = new Date(2026, 10, 30, 3, 0, 0).getTime(); // a Monday, 03:00
  const events = [0, 1, 2, 3].map((i) => ({
    start: t0 + i * 52_000,
    end: t0 + i * 52_000 + 22_000,
    peakExcessDb: 50 + i,
  }));

  it("finds the cycle of a fridge", () => {
    const r = rhythm(events);
    expect(r.count).toBe(4);
    expect(r.medianIntervalSec).toBeCloseTo(52);
    expect(r.medianDurationSec).toBeCloseTo(22);
    expect(r.dutyCycle).toBeCloseTo(88 / 178, 2);
  });

  it("counts per weekday and hour", () => {
    const m = weekHourMatrix(events);
    expect(m[0][3]).toBe(4);
  });
});
