import { describe, expect, it } from "vitest";
import { mulberry32 } from "./demoScene";
import type { Occurrence } from "./detector";
import { AnalysisPipeline } from "./pipeline";

/**
 * Real-world regressions from a UMIK-1 in a very quiet room (−100 dBFS(A)):
 * infrasound drift after the baseline must not become an endless "unknown", and a new sound that
 * simply keeps going must still be learned.
 */
const SR = 48000;

function run(seconds: number, extra: (t: number, rand: () => number) => number) {
  const rand = mulberry32(3);
  const pipe = new AnalysisPipeline({ sampleRate: SR, fftSize: 8192 });
  pipe.startBaseline(10);
  const occurrences: Occurrence[] = [];
  let newProfiles = 0;
  const chunk = new Float32Array(1024);
  let n = 0;
  // Three cascaded one-pole lowpasses (≈ 8 Hz, −18 dB/oct): drift lives below ~30 Hz.
  let lp = 0;
  let lp2 = 0;
  let lp3 = 0;
  const a = 1 - Math.exp((-2 * Math.PI * 8) / SR);
  let liveAtEnd = 0;
  while (n < seconds * SR) {
    for (let i = 0; i < chunk.length; i++, n++) {
      const t = n / SR;
      const white = rand() * 2 - 1;
      lp += a * (white - lp);
      lp2 += a * (lp - lp2);
      lp3 += a * (lp2 - lp3);
      // Infrasound drift wanders slowly and is 20 dB stronger after the baseline was taken.
      const drift = (t < 12 ? 0.0003 : 0.003) * (1 + 0.8 * Math.sin(t * 0.21));
      chunk[i] = white * 0.00002 + lp3 * drift * 4 + extra(t, rand);
    }
    pipe.push(chunk, (pf) => {
      for (const o of pf.outputs) {
        if (o.type === "occurrence") occurrences.push(o.occurrence);
        if (o.type === "new-profile") newProfiles++;
      }
      liveAtEnd = pipe.detector.live.length;
    });
  }
  return { occurrences, newProfiles, liveAtEnd };
}

describe("quiet room", () => {
  it("ignores infrasound drift after the baseline", () => {
    const { occurrences, newProfiles, liveAtEnd } = run(70, () => 0);
    expect(newProfiles).toBe(0);
    expect(occurrences).toEqual([]);
    expect(liveAtEnd).toBe(0);
  }, 60_000);

  it("learns a sound that starts after the baseline and never stops", () => {
    const { occurrences, newProfiles } = run(80, (t) =>
      t > 20 ? 0.002 * Math.sin(2 * Math.PI * 180 * t) : 0,
    );
    expect(newProfiles).toBe(1);
    expect(occurrences.length).toBeGreaterThan(0);
    expect(occurrences[0].t0).toBeLessThan(23);
  }, 60_000);
});
