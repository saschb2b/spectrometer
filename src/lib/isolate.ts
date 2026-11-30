import { BAND_COUNT, BAND_STEPS_MIN } from "@/dsp/bands";
import { SIG_MIN_DB } from "@/dsp/detector";
import { LOG_GRID_SIZE, gridFreqAt } from "@/dsp/logGrid";

/**
 * Turns a source signature (excess dB per 1/12-octave band) into a 0…1 weight per display-grid
 * cell, used to isolate a source visually. Only the bands that carry a substantial part of the
 * source's excess (relative to its strongest band) are kept, with soft edges.
 */
export function footprintMask(signature: readonly number[], fMax: number): Float32Array {
  const out = new Float32Array(LOG_GRID_SIZE);
  const max = Math.max(SIG_MIN_DB, ...signature);
  const lo = Math.max(SIG_MIN_DB, max * 0.22);
  const hi = Math.max(lo + 2, max * 0.45);
  const sig = (b: number) => (b >= 0 && b < BAND_COUNT ? signature[b] : 0);
  for (let j = 0; j < LOG_GRID_SIZE; j++) {
    const pos = 12 * Math.log2(gridFreqAt(j, fMax) / 1000) - BAND_STEPS_MIN;
    const b = Math.floor(pos);
    const fr = pos - b;
    const v = sig(b) * (1 - fr) + sig(b + 1) * fr;
    const x = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
    out[j] = x * x * (3 - 2 * x);
  }
  return out;
}
