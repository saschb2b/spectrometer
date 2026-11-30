/**
 * Runs the real sound classifier (ONNX, same preprocessing as the browser) on the bench sounds and on
 * an optional WAV exported by the app (`INPUT=clip.wav`, 32-bit float, 48 kHz). Prints the top
 * AudioSet labels and the similarity matrix used for grouping. `npm run classify:check`.
 *
 * The synthetic sounds are far from the model's training data (real YouTube audio), so their labels
 * are nonsense (knocks read as "Sawing"). That is why the demo apartment is never auto-labelled. The
 * similarities still show what grouping relies on: the same sound twice ≈ 1, different sounds lower.
 */
import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as ort from "onnxruntime-web/wasm";
import { it } from "vitest";
import { levelForListening } from "../src/dsp/isolateAudio";
import { BENCH_SR, fridge, knocks, room, techRoom } from "../src/dsp/isolationBench";
import { cosine, topClasses } from "../src/ml/autoLabel";
import { soundVector, toModelInput } from "../src/ml/classifier";
import { N_MELS, logMel } from "../src/ml/melFrontend";

it("classify check", async () => {
  ort.env.wasm.wasmPaths = `${pathToFileURL(resolve("node_modules/onnxruntime-web/dist")).href}/`;
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(
    new Uint8Array(readFileSync("public/models/efficientat-mn10.onnx")),
  );
  const basis = new Float32Array(new Uint8Array(readFileSync("public/models/mel-basis.bin")).buffer);
  const labels = JSON.parse(readFileSync("public/models/audioset-labels.json", "utf8")) as string[];

  const vectors: [string, Float32Array][] = [];
  const lines: string[] = [];
  const run = async (name: string, x: Float32Array, sr: number) => {
    const wave = toModelInput(levelForListening(x, sr, null), sr);
    const { data, frames } = logMel(wave, basis);
    const t0 = performance.now();
    const out = await session.run({ mel: new ort.Tensor("float32", data, [1, 1, N_MELS, frames]) });
    const ms = performance.now() - t0;
    const logits = out.logits.data as Float32Array;
    vectors.push([name, soundVector(logits)]);
    const probs = Float32Array.from(logits, (z) => 1 / (1 + Math.exp(-z)));
    const top = topClasses(probs, labels, 5)
      .map(([i, p]) => `${labels[i]} ${(p * 100).toFixed(0)}%`)
      .join(" · ");
    lines.push(
      `${name.slice(0, 26).padEnd(26)} ${top}   (${ms.toFixed(0)} ms, ${(x.length / sr).toFixed(1)} s)`,
    );
  };

  const mix = (a: Float32Array, b: Float32Array) => a.map((v, i) => v + (b[i] ?? 0));
  const long = BENCH_SR * 4;
  const short = BENCH_SR * 2;
  await run("fridge", mix(fridge(1)(long), room(2)(long)), BENCH_SR);
  await run("fridge, later", mix(fridge(5)(long), room(6)(long)), BENCH_SR);
  await run("technical room", mix(techRoom(3)(long), room(2)(long)), BENCH_SR);
  await run("knocks", mix(knocks(4)(short), room(2)(short)), BENCH_SR);
  await run("knocks, later", mix(knocks(7)(short), room(8)(short)), BENCH_SR);
  if (process.env.INPUT) {
    const buf = readFileSync(process.env.INPUT);
    const samples = new Float32Array(new Uint8Array(buf.subarray(44)).buffer);
    await run(basename(process.env.INPUT), samples, 48000);
  }

  lines.push("", "Similarity (grouping):");
  for (const [a, va] of vectors) {
    const row = vectors.map(([, vb]) => cosine(va, vb).toFixed(2).padStart(6)).join("");
    lines.push(`${a.slice(0, 26).padEnd(26)}${row}`);
  }
  process.stdout.write(`\n${lines.join("\n")}\n`);
}, 120_000);
