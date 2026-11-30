import { describe, expect, it } from "vitest";
import { DEMO_TIMELINE, DemoScene } from "./demoScene";
import type { DetectorProfile, Occurrence } from "./detector";
import { AnalysisPipeline } from "./pipeline";

/**
 * End-to-end: synthetic apartment → baseline → unknown clusters → recognition of recurrences.
 * Uses the same pipeline the browser runs.
 */
function runScene(seconds: number) {
  const sr = 48000;
  const scene = new DemoScene(sr, 7);
  const pipe = new AnalysisPipeline({ sampleRate: sr, fftSize: 8192 });
  const profiles: DetectorProfile[] = [];
  const occurrences: Occurrence[] = [];
  pipe.startBaseline(5);
  const chunk = new Float32Array(2048);
  while (scene.time < seconds) {
    scene.render(chunk);
    pipe.push(chunk, (pf) => {
      for (const o of pf.outputs) {
        if (o.type === "new-profile") profiles.push(o.profile);
        if (o.type === "occurrence") occurrences.push(o.occurrence);
        if (o.type === "profile-learned") {
          const p = profiles.find((x) => x.id === o.id);
          if (p) Object.assign(p, { signature: o.signature, tonal: o.tonal });
        }
      }
    });
  }
  return { pipe, profiles, occurrences };
}

const overlaps = (o: Occurrence, start: number, end: number) => o.t0 < end && o.t1 > start;

describe("SoundDetector on the demo apartment", () => {
  const { pipe, profiles, occurrences } = runScene(240);

  it("captures a baseline from the quiet start", () => {
    expect(pipe.currentBaseline).not.toBeNull();
    expect(pipe.currentBaseline!.durationSec).toBeGreaterThanOrEqual(5);
  });

  it("learns the fridge and recognises its second cycle", () => {
    const f = DEMO_TIMELINE.fridge;
    const first = occurrences.find((o) => overlaps(o, f.start, f.start + f.on));
    expect(first, "first fridge cycle detected").toBeDefined();
    expect(first!.via).toBe("new");
    expect(first!.tonal.some((t) => Math.abs(t - 49.2) < 1.5 || Math.abs(t - 98.4) < 2)).toBe(true);
    const second = occurrences.find(
      (o) => o.profileId === first!.profileId && overlaps(o, f.start + f.period, f.start + f.period + f.on),
    );
    expect(second, "second fridge cycle recognised").toBeDefined();
    expect(second!.via).toBe("presence");
    expect(second!.t0).toBeLessThan(f.start + f.period + 3);
  });

  it("keeps the technical room hum separate from the fridge", () => {
    const h = DEMO_TIMELINE.techRoom;
    const fridgeId = occurrences.find((o) => o.via === "new")!.profileId;
    const hum = occurrences.filter((o) => overlaps(o, h.start, h.start + h.on));
    expect(hum.length).toBeGreaterThan(0);
    expect(hum.some((o) => o.profileId !== fridgeId)).toBe(true);
    const humId = hum.find((o) => o.profileId !== fridgeId)!.profileId;
    const again = occurrences.filter((o) => overlaps(o, h.start + h.period, h.start + h.period + h.on));
    expect(again.some((o) => o.profileId === humId)).toBe(true);
  });

  it("isolates the kettle whistle even while the fridge runs", () => {
    const k = DEMO_TIMELINE.kettle;
    const first = occurrences.find((o) => overlaps(o, k.start, k.start + k.on) && o.freqLo > 1000);
    expect(first).toBeDefined();
    const again = occurrences.find(
      (o) => o.profileId === first!.profileId && overlaps(o, k.start + k.period, k.start + k.period + k.on),
    );
    expect(again, "second kettle recognised").toBeDefined();
  });

  it("recognises every later cycle of the fridge and the technical room", () => {
    for (const [cycle, label] of [
      [DEMO_TIMELINE.fridge, "fridge"],
      [DEMO_TIMELINE.techRoom, "technical room"],
    ] as const) {
      const first = occurrences.find(
        (o) => o.via === "new" && overlaps(o, cycle.start, cycle.start + cycle.on),
      );
      expect(first, `${label} learned`).toBeDefined();
      for (let start = cycle.start + cycle.period; start + cycle.on < 240; start += cycle.period) {
        const hit = occurrences.find(
          (o) => o.profileId === first!.profileId && overlaps(o, start, start + cycle.on),
        );
        expect(hit, `${label} cycle at ${start}s`).toBeDefined();
        expect(hit!.t0, `${label} cycle at ${start}s recognised promptly`).toBeLessThan(start + 3.5); // 3.5 s: at 163 s fridge, hum and kettle overlap
      }
    }
  });

  it("does not explode into many clusters", () => {
    expect(profiles).toHaveLength(3);
  });
});
