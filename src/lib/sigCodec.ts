import { BAND_COUNT } from "@/dsp/bands";

/**
 * Compact storage for per-event signatures (excess dB per 1/12-octave band): one byte per band in
 * 0.5 dB steps (0…127.5 dB), base64 encoded — ~180 characters per event in localStorage.
 */
export function encodeSignature(signature: readonly number[]): string {
  const bytes = new Uint8Array(BAND_COUNT);
  for (let b = 0; b < BAND_COUNT; b++)
    bytes[b] = Math.max(0, Math.min(255, Math.round((signature[b] || 0) * 2)));
  let s = "";
  for (const v of bytes) s += String.fromCharCode(v);
  return btoa(s);
}

export function decodeSignature(encoded: string): number[] {
  const s = atob(encoded);
  const out = new Array<number>(BAND_COUNT).fill(0);
  for (let b = 0; b < Math.min(BAND_COUNT, s.length); b++) out[b] = s.charCodeAt(b) / 2;
  return out;
}
