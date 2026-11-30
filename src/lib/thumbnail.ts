import { type ColormapName, colormapLut } from "@/dsp/colormaps";
import { RealSpectrum, powerToDb } from "@/dsp/fft";
import { loadSnippet } from "@/state/snippets";

const cache = new Map<string, Promise<string | null>>();
const ROWS = 72;
const F_LO = 30;

/**
 * Small log-frequency spectrogram of an event's audio snippet (PNG data URL), for the Lab's
 * occurrence gallery. Contrast is normalised per thumbnail so quiet and loud events are both legible.
 */
export function snippetThumbnail(
  snippetId: string,
  colormap: ColormapName,
  cols = 160,
): Promise<string | null> {
  const key = `${snippetId}:${colormap}:${cols}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = render(snippetId, colormap, cols);
    cache.set(key, hit);
  }
  return hit;
}

async function render(snippetId: string, colormap: ColormapName, cols: number): Promise<string | null> {
  const snippet = await loadSnippet(snippetId);
  if (!snippet || typeof document === "undefined") return null;
  const { samples, sampleRate } = snippet;
  const n = 2048;
  if (samples.length < n) return null;
  const fft = new RealSpectrum(n);
  const power = new Float32Array(fft.bins);
  const frame = new Float32Array(n);
  const fHi = Math.min(16000, sampleRate / 2);
  const hop = Math.max(1, Math.floor((samples.length - n) / (cols - 1)));
  const binHz = sampleRate / n;
  const cells = new Float32Array(cols * ROWS);
  for (let c = 0; c < cols; c++) {
    const start = Math.min(samples.length - n, c * hop);
    frame.set(samples.subarray(start, start + n));
    fft.power(frame, 0, power);
    for (let r = 0; r < ROWS; r++) {
      const f0 = F_LO * Math.pow(fHi / F_LO, r / ROWS);
      const f1 = F_LO * Math.pow(fHi / F_LO, (r + 1) / ROWS);
      const k0 = Math.max(1, Math.floor(f0 / binHz));
      const k1 = Math.max(k0, Math.min(fft.bins - 1, Math.ceil(f1 / binHz)));
      let m = 0;
      for (let k = k0; k <= k1; k++) m = Math.max(m, power[k]);
      cells[(ROWS - 1 - r) * cols + c] = powerToDb(m);
    }
  }
  const sorted = Float32Array.from(cells).sort();
  const lo = sorted[Math.floor(sorted.length * 0.2)];
  const hi = Math.max(lo + 20, sorted[sorted.length - 1]);
  const lut = colormapLut(colormap);
  const canvas = document.createElement("canvas");
  canvas.width = cols;
  canvas.height = ROWS;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const img = ctx.createImageData(cols, ROWS);
  for (let i = 0; i < cells.length; i++) {
    const t = Math.max(0, Math.min(255, Math.round(((cells[i] - lo) / (hi - lo)) * 255)));
    img.data[i * 4] = lut[t * 4];
    img.data[i * 4 + 1] = lut[t * 4 + 1];
    img.data[i * 4 + 2] = lut[t * 4 + 2];
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}
