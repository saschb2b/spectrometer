export type Weighting = "A" | "C" | "Z";

/** IEC 61672 A/C frequency weighting in dB (Z = flat). */
export function weightingDb(f: number, w: Weighting): number {
  if (w === "Z") return 0;
  if (f <= 0) return -200;
  const f2 = f * f;
  const c1 = 20.6 * 20.6;
  const c4 = 12194 * 12194;
  if (w === "C") {
    const rc = (c4 * f2) / ((f2 + c1) * (f2 + c4));
    return 20 * Math.log10(rc) + 0.06;
  }
  const ra =
    (c4 * f2 * f2) / ((f2 + c1) * Math.sqrt((f2 + 107.7 * 107.7) * (f2 + 737.9 * 737.9)) * (f2 + c4));
  return 20 * Math.log10(ra) + 2.0;
}

const NOTE_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];

/** Nearest equal-tempered note (A4 = 440 Hz) and deviation in cents. */
export function freqToNote(f: number): { name: string; cents: number } {
  if (!(f > 0)) return { name: "–", cents: 0 };
  const midi = 69 + 12 * Math.log2(f / 440);
  const n = Math.round(midi);
  return {
    name: `${NOTE_NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`,
    cents: Math.round((midi - n) * 100),
  };
}

export function formatHz(f: number): string {
  if (f >= 10000) return `${(f / 1000).toFixed(1)} kHz`;
  if (f >= 1000) return `${(f / 1000).toFixed(2)} kHz`;
  if (f >= 100) return `${f.toFixed(0)} Hz`;
  return `${f.toFixed(1)} Hz`;
}

export function formatHzShort(f: number): string {
  if (f >= 1000) return `${+(f / 1000).toFixed(1)}k`;
  return `${Math.round(f)}`;
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)} s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  if (m < 60) return `${m}m ${s.toString().padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${(m % 60).toString().padStart(2, "0")}m`;
}
