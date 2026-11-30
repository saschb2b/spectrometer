/**
 * Prints isolation quality for the scenarios in src/dsp/isolationBench.ts (`npm run bench:isolate`).
 * SDR: how much of the output is the target (dB, higher is better). quiet: residual where the
 * target is silent (dB relative to the input, lower is better).
 */
import { it } from "vitest";
import { isolateAudio } from "../src/dsp/isolateAudio";
import { fridge, knocks, learnProfile, makeClip, score, techRoom, BENCH_SR } from "../src/dsp/isolationBench";

it("isolation bench", () => {
  const f = learnProfile(() => fridge(1));
  const k = learnProfile(() => knocks(3), 9, "short");
  const tech = learnProfile(() => techRoom(2));
  const scenarios: {
    name: string;
    clip: ReturnType<typeof makeClip>;
    p: ReturnType<typeof learnProfile>;
    kind: "sustained" | "short";
    others?: ReturnType<typeof learnProfile>[];
  }[] = [
    {
      name: "fridge alone",
      clip: makeClip({ target: fridge(5), seconds: 8, pre: 1.5 }),
      p: f,
      kind: "sustained",
    },
    {
      name: "fridge + technical room (running before)",
      clip: makeClip({
        target: fridge(5),
        interferer: techRoom(6),
        seconds: 8,
        pre: 1.5,
        interfererInPreRoll: true,
      }),
      p: f,
      kind: "sustained",
      others: [tech],
    },
    {
      name: "fridge + technical room (start together)",
      clip: makeClip({ target: fridge(5), interferer: techRoom(6), seconds: 8, pre: 1.5 }),
      p: f,
      kind: "sustained",
      others: [tech],
    },
    {
      name: "knocks alone",
      clip: makeClip({ target: knocks(7), seconds: 3, pre: 1.5 }),
      p: k,
      kind: "short",
    },
    {
      name: "knocks + fridge running",
      clip: makeClip({
        target: knocks(7),
        interferer: fridge(8),
        seconds: 3,
        pre: 1.5,
        interfererInPreRoll: true,
      }),
      p: k,
      kind: "short",
    },
  ];
  const lines: string[] = [];
  const variants = [
    { label: "gate", method: "gate" as const, hpss: false },
    { label: "gate+hpss", method: "gate" as const, hpss: true },
    { label: "omlsa", method: "omlsa" as const, hpss: false },
    { label: "omlsa+hpss", method: "omlsa" as const, hpss: true },
  ];
  lines.push(`${"".padEnd(42)} ${"raw".padStart(6)} ${variants.map((v) => v.label.padStart(12)).join("")}`);
  for (const s of scenarios) {
    const raw = score(s.clip.mix, s.clip);
    const cells = variants.map((v) => {
      const out = isolateAudio(s.clip.mix, BENCH_SR, {
        signature: s.p.profile.signature,
        tonal: s.p.profile.tonal,
        kind: s.kind,
        baselineBandDb: s.p.baseline?.bandDb ?? null,
        mark: s.clip.mark,
        others: s.others?.map((o) => o.profile),
        method: v.method,
        hpss: v.hpss,
      });
      const r = score(out, s.clip);
      return `${r.sdr.toFixed(1)}/${r.quiet.toFixed(0)}`.padStart(12);
    });
    lines.push(`${s.name.padEnd(42)} ${raw.sdr.toFixed(1).padStart(6)} ${cells.join("")}`);
  }
  lines.push("cells: SDR dB / quiet dB (higher SDR and lower quiet are better)");
  process.stdout.write(`\n${lines.join("\n")}\n`);
}, 120_000);
