import type { FreqScale } from "@/state/types";

const mel = (f: number) => 2595 * Math.log10(1 + f / 700);
const melInv = (m: number) => 700 * (Math.pow(10, m / 2595) - 1);

/** Normalised position (0 = fMin, 1 = fMax) of frequency f on the given scale. */
export function freqToPos(f: number, scale: FreqScale, fMin: number, fMax: number): number {
  if (scale === "linear") return (f - fMin) / (fMax - fMin);
  if (scale === "mel") return (mel(f) - mel(fMin)) / (mel(fMax) - mel(fMin));
  return Math.log(Math.max(f, 1e-6) / fMin) / Math.log(fMax / fMin);
}

export function posToFreq(p: number, scale: FreqScale, fMin: number, fMax: number): number {
  if (scale === "linear") return fMin + p * (fMax - fMin);
  if (scale === "mel") return melInv(mel(fMin) + p * (mel(fMax) - mel(fMin)));
  return fMin * Math.pow(fMax / fMin, p);
}

/** Tick frequencies suited to the scale and range. */
export function freqTicks(scale: FreqScale, fMin: number, fMax: number): number[] {
  if (scale === "linear") {
    const step = fMax > 30000 ? 5000 : fMax > 12000 ? 2000 : 1000;
    const out: number[] = [];
    for (let f = Math.ceil(fMin / step) * step; f <= fMax; f += step) out.push(f);
    return out;
  }
  const base = [20, 31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000, 32000];
  return base.filter((f) => f >= fMin && f <= fMax);
}

export const GLSL_SCALES = /* glsl */ `
float melF(float f) { return 2595.0 * log(1.0 + f / 700.0) / log(10.0); }
float melInvF(float m) { return 700.0 * (pow(10.0, m / 2595.0) - 1.0); }
float posToFreq(float p, int scale, float fMin, float fMax) {
  if (scale == 1) return fMin + p * (fMax - fMin);
  if (scale == 2) return melInvF(melF(fMin) + p * (melF(fMax) - melF(fMin)));
  return fMin * pow(fMax / fMin, p);
}
`;

export function scaleIndex(scale: FreqScale): number {
  return scale === "linear" ? 1 : scale === "mel" ? 2 : 0;
}
