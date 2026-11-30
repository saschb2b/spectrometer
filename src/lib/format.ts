import type { Settings } from "@/state/types";

export function levelUnit(settings: Pick<Settings, "calibration" | "weighting">, weighted = true): string {
  const base = settings.calibration ? "dB" : "dBFS";
  if (!weighted || settings.weighting === "Z") return settings.calibration ? "dB SPL" : "dBFS";
  return `${base}(${settings.weighting})`;
}

export function spectrumUnit(settings: Pick<Settings, "calibration">): string {
  return settings.calibration ? "dB SPL" : "dBFS";
}

export function timeAgo(ms: number, now: number): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 10) return "just now";
  if (s < 60) return `${s} s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function clockTime(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function signedDb(v: number, digits = 1): string {
  const text = Math.abs(v).toFixed(digits);
  if (Number(text) === 0) return `±${text}`;
  return `${v > 0 ? "+" : "−"}${text}`;
}

/** Shared pointer state between the spectrogram, event lane and spectrum (read in rAF loops). */
export const hover: { freq: number | null; time: number | null; from: "spectrogram" | "spectrum" | null } = {
  freq: null,
  time: null,
  from: null,
};
