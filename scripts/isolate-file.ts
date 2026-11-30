/**
 * Isolate a WAV file outside the app — for real-world samples (e.g. a "recorded" download from the
 * player). Finds the sound and the quiet parts automatically, learns the sound's fingerprint from
 * them, writes `<name>_isolated-<method>.wav` next to OUTDIR, and prints objective numbers.
 *
 *   INPUT=path/to/clip.wav OUTDIR=some/dir npm run isolate:file
 *
 * Optional: KIND=short|sustained (default: by duration), METHOD=omlsa|gate (default omlsa).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { it } from "vitest";
import { FrameAnalyzer } from "../src/dsp/analyzer";
import { BAND_COUNT } from "../src/dsp/bands";
import { isolateAudio } from "../src/dsp/isolateAudio";
import { encodeWav } from "../src/dsp/wav";

function readWav(path: string): { samples: Float32Array; sampleRate: number } {
  const buf = readFileSync(path);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let pos = 12;
  let format = 1;
  let channels = 1;
  let sampleRate = 48000;
  let bits = 16;
  while (pos + 8 <= buf.length) {
    const id = buf.toString("ascii", pos, pos + 4);
    const size = view.getUint32(pos + 4, true);
    if (id === "fmt ") {
      format = view.getUint16(pos + 8, true);
      channels = view.getUint16(pos + 10, true);
      sampleRate = view.getUint32(pos + 12, true);
      bits = view.getUint16(pos + 22, true);
    } else if (id === "data") {
      const bytes = bits / 8;
      const n = Math.floor(size / bytes / channels);
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const o = pos + 8 + i * bytes * channels;
        out[i] =
          format === 3
            ? view.getFloat32(o, true)
            : bits === 16
              ? view.getInt16(o, true) / 32768
              : view.getInt32(o, true) / 2147483648;
      }
      return { samples: out, sampleRate };
    }
    pos += 8 + size + (size % 2);
  }
  throw new Error("no data chunk");
}

const db = (x: number) => 10 * Math.log10(x + 1e-30);

function rmsDb(x: Float32Array, a: number, b: number): number {
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return db(s / Math.max(1, b - a));
}

it.skipIf(!process.env.INPUT)(
  "isolate a file",
  () => {
    const input = process.env.INPUT!;
    const outDir = process.env.OUTDIR ?? ".";
    const method = (process.env.METHOD as "omlsa" | "gate" | undefined) ?? "omlsa";
    const { samples, sampleRate } = readWav(input);
    const dur = samples.length / sampleRate;

    // Find the sound: 50 ms frames, noise = 20th percentile, active = 6 dB above it.
    const hop = Math.round(sampleRate * 0.05);
    const frames: number[] = [];
    for (let i = 0; i + hop <= samples.length; i += hop) frames.push(rmsDb(samples, i, i + hop));
    const sorted = [...frames].sort((a, b) => a - b);
    const noise = sorted[Math.floor(sorted.length * 0.2)];
    const active = frames.map((v) => v > noise + 6);
    const first = active.indexOf(true);
    const last = active.lastIndexOf(true);
    if (first < 0) throw new Error("nothing above the noise floor");
    const mark: [number, number] = [
      Math.max(0, first * 0.05 - 0.15),
      Math.min(dur, (last + 1) * 0.05 + 0.15),
    ];
    const kind =
      (process.env.KIND as "short" | "sustained" | undefined) ??
      (mark[1] - mark[0] < 3 ? "short" : "sustained");

    // Fingerprint: band excess of the sound over the quiet parts.
    const an = new FrameAnalyzer({ sampleRate, fftSize: 8192, hop: 1024 });
    const sumIn = new Float64Array(BAND_COUNT);
    const sumOut = new Float64Array(BAND_COUNT);
    let nIn = 0;
    let nOut = 0;
    an.push(samples, (f) => {
      const t = f.time - 8192 / sampleRate / 2;
      const inside = t >= mark[0] && t <= mark[1];
      for (let b = 0; b < BAND_COUNT; b++) {
        const v = f.bandDb[b];
        if (Number.isNaN(v)) continue;
        if (inside) sumIn[b] += Math.pow(10, v / 10);
        else sumOut[b] += Math.pow(10, v / 10);
      }
      if (inside) nIn++;
      else nOut++;
    });
    const signature = Array.from({ length: BAND_COUNT }, (_, b) => {
      const e = db(sumIn[b] / Math.max(1, nIn)) - db(sumOut[b] / Math.max(1, nOut));
      return nIn > 0 && nOut > 0 && e >= 3 ? Math.round(e * 10) / 10 : 0;
    });

    const out = isolateAudio(samples, sampleRate, { signature, kind, mark, method });
    const name = basename(input).replace(/\.wav$/i, "");
    const path = join(outDir, `${name}_isolated-${method}.wav`);
    writeFileSync(path, Buffer.from(encodeWav(out, sampleRate)));

    const a = Math.round(mark[0] * sampleRate);
    const b = Math.round(mark[1] * sampleRate);
    const quietIn = rmsDb(samples, 0, a);
    const quietOut = rmsDb(out, 0, a);
    const tail = (x: Float32Array) => rmsDb(x, b, x.length);
    const lines = [
      `${basename(input)}: ${dur.toFixed(2)} s @ ${sampleRate} Hz, kind ${kind}, sound ${mark[0].toFixed(2)}–${mark[1].toFixed(2)} s`,
      `noise floor ${noise.toFixed(1)} dBFS (50 ms RMS) · sound ${rmsDb(samples, a, b).toFixed(1)} dBFS`,
      `before the sound: ${quietIn.toFixed(1)} → ${quietOut.toFixed(1)} dBFS (${(quietOut - quietIn).toFixed(1)} dB)`,
      `after the sound:  ${tail(samples).toFixed(1)} → ${tail(out).toFixed(1)} dBFS (${(tail(out) - tail(samples)).toFixed(1)} dB)`,
      `the sound itself: ${rmsDb(samples, a, b).toFixed(1)} → ${rmsDb(out, a, b).toFixed(1)} dBFS`,
      `wrote ${path}`,
    ];
    process.stdout.write(`\n${lines.join("\n")}\n`);
  },
  120_000,
);
