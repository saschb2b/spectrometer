/**
 * Prints the detector's decisions over the synthetic demo apartment — the fastest way to see what a
 * change to src/dsp/ does. Run with `npm run trace` (optionally TRACE_SECONDS=300, TRACE_FFT=16384,
 * TRACE_NO_BASELINE=1).
 *
 * Expected shape (seed 7): Fridge, Technical room and Kettle each appear once as "new", and every
 * later cycle is "presence" (recognised live) on the same profile id.
 */
import { it } from "vitest";
import { DEMO_TIMELINE, DemoScene } from "../src/dsp/demoScene";
import { AnalysisPipeline } from "../src/dsp/pipeline";

it("detector trace", () => {
  const seconds = Number(process.env.TRACE_SECONDS ?? 240);
  const fftSize = Number(process.env.TRACE_FFT ?? 8192);
  const sr = 48000;
  const scene = new DemoScene(sr, 7);
  const pipe = new AnalysisPipeline({ sampleRate: sr, fftSize });
  // TRACE_NO_BASELINE=1: never capture one (adaptive noise floor), like a fresh browser.
  if (!process.env.TRACE_NO_BASELINE) pipe.startBaseline(5);
  const chunk = new Float32Array(2048);
  const names = new Map<string, string>();
  const lines: string[] = [];
  const started = performance.now();
  while (scene.time < seconds) {
    scene.render(chunk);
    pipe.push(chunk, (pf) => {
      for (const o of pf.outputs) {
        if (o.type === "new-profile") {
          names.set(o.profile.id, `#${names.size + 1}`);
          lines.push(
            `  NEW ${names.get(o.profile.id)} ${o.profile.kind ?? "sustained"} tonal=[${o.profile.tonal.join(", ")}]`,
          );
        } else if (o.type === "occurrence") {
          const x = o.occurrence;
          lines.push(
            `  ${x.t0.toFixed(1).padStart(6)}–${x.t1.toFixed(1).padEnd(6)} ${names.get(x.profileId) ?? x.profileId} ` +
              `${x.via.padEnd(8)} conf=${x.confidence.toFixed(2)} peak=+${x.peakExcessDb.toFixed(0)}dB ` +
              `${Math.round(x.freqLo)}–${Math.round(x.freqHi)}Hz tonal=[${x.tonal.join(", ")}]`,
          );
        }
      }
    });
  }
  const ms = performance.now() - started;
  const t = DEMO_TIMELINE;
  const cycles = (c: { start: number; on: number; period: number }, label: string) => {
    const out: string[] = [];
    for (let s = c.start; s < seconds; s += c.period) out.push(`${s}–${s + c.on}`);
    return `  ${label.padEnd(15)} ${out.join("  ")}`;
  };
  process.stdout.write(
    [
      `Ground truth (s):`,
      cycles(t.fridge, "fridge"),
      cycles(t.techRoom, "technical room"),
      cycles(t.kettle, "kettle"),
      `  knocks          ${t.knocks.join("  ")}`,
      `  thumps          ${t.thumps.join("  ")}`,
      `Detector output:`,
      ...lines,
      `${seconds}s of audio in ${ms.toFixed(0)} ms (${((seconds * 1000) / ms).toFixed(0)}× real time)`,
      "",
    ].join("\n"),
  );
}, 120_000);
