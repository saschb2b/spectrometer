import { signatureSimilarity } from "@/dsp/detector";
import { formatDuration, formatHz } from "@/dsp/units";
import { type Rhythm, rhythm, weekHourMatrix } from "@/lib/patterns";
import { decodeSignature } from "@/lib/sigCodec";
import { cosine } from "@/ml/autoLabel";
import type { SoundEvent, SoundProfile } from "@/state/types";

export interface SourceStats {
  rhythm: Rhythm;
  matrix: number[][];
  hours: number[];
  perDay: number | null;
  window: [number, number] | null;
}

export function sourceStats(events: readonly SoundEvent[]): SourceStats {
  const r = rhythm(events);
  const matrix = weekHourMatrix(events);
  const hours = new Array<number>(24).fill(0);
  for (const row of matrix) row.forEach((v, h) => (hours[h] += v));
  const spanDays = r.firstSeen !== null && r.lastSeen !== null ? (r.lastSeen - r.firstSeen) / 86_400_000 : 0;
  return {
    rhythm: r,
    matrix,
    hours,
    perDay: spanDays >= 1 ? r.count / spanDays : null,
    window: busiestWindow(hours),
  };
}

/** Smallest circular hour window holding ≥ 60 % of occurrences (null when spread over the day). */
export function busiestWindow(hours: readonly number[]): [number, number] | null {
  const total = hours.reduce((a, v) => a + v, 0);
  if (total < 3) return null;
  for (let len = 1; len <= 12; len++) {
    let best = -1;
    let bestStart = 0;
    for (let s = 0; s < 24; s++) {
      let sum = 0;
      for (let i = 0; i < len; i++) sum += hours[(s + i) % 24];
      if (sum > best) {
        best = sum;
        bestStart = s;
      }
    }
    if (best >= total * 0.6) return [bestStart, (bestStart + len) % 24];
  }
  return null;
}

const hh = (h: number) => `${h.toString().padStart(2, "0")}:00`;

/** One plain-language sentence: what it is, how loud, how often, when. */
export function describeSource(p: SoundProfile, s: SourceStats): string {
  const what =
    p.kind === "short"
      ? "Short sound"
      : p.tonal.length >= 2
        ? `Tonal hum at ${p.tonal
            .slice(0, 3)
            .map((f) => formatHz(f))
            .join(", ")}`
        : p.freqHi > 0
          ? `Broadband noise ${formatHz(p.freqLo)}–${formatHz(p.freqHi)}`
          : "Sound";
  const parts = [what];
  const r = s.rhythm;
  if (p.kind === "short" && r.medianDurationSec !== null)
    parts[0] += ` (≈${formatDuration(r.medianDurationSec)})`;
  if (r.medianPeakDb !== null) parts.push(`typically +${Math.round(r.medianPeakDb)} dB above the quiet room`);
  if (r.dutyCycle !== null && p.kind !== "short")
    parts.push(`on about ${Math.round(r.dutyCycle * 100)} % of the time`);
  else if (s.perDay !== null) parts.push(`about ${Math.round(s.perDay)}× per day`);
  else if (r.medianIntervalSec !== null) parts.push(`every ${formatDuration(r.medianIntervalSec)} or so`);
  if (s.window) parts.push(`mostly ${hh(s.window[0])}–${hh(s.window[1])}`);
  if (r.count < 3) parts.push("only a few occurrences so far");
  return `${parts.join(", ")}.`;
}

/**
 * Similarity of an event to its source (0…1) — "typical" vs "unusual". With a classified clip, the
 * lower of the band fingerprint and the sound model's similarity: unusual if either says so (the
 * model hears all hums as alike, the fingerprint tells them apart).
 */
export function typicality(p: SoundProfile, e: SoundEvent): number | null {
  const fp = e.sig ? signatureSimilarity(decodeSignature(e.sig), e.tonal, p.signature, p.tonal) : null;
  const heard = e.ml?.sim ?? null;
  if (fp === null) return heard;
  return heard === null ? fp : Math.min(fp, Math.max(0, heard));
}

export function similarityWord(s: number): string {
  if (s >= 0.85) return "Very similar";
  if (s >= 0.7) return "Similar";
  if (s >= 0.5) return "Somewhat similar";
  return "Different";
}

/** Pairs of same-kind sources that might be the same sound, most similar first. */
export function mergeSuggestions(
  profiles: readonly SoundProfile[],
  dismissed: ReadonlySet<string>,
  min = 0.72,
): { a: SoundProfile; b: SoundProfile; score: number; key: string }[] {
  const out: { a: SoundProfile; b: SoundProfile; score: number; key: string }[] = [];
  for (let i = 0; i < profiles.length; i++) {
    for (let j = i + 1; j < profiles.length; j++) {
      const a = profiles[i];
      const b = profiles[j];
      if (a.kind !== b.kind) continue;
      const key = [a.id, b.id].sort().join(":");
      if (dismissed.has(key)) continue;
      let score = signatureSimilarity(a.signature, a.tonal, b.signature, b.tonal);
      if (a.kind === "short" && a.durationSec && b.durationSec) {
        score *= Math.pow(
          Math.min(a.durationSec, b.durationSec) / Math.max(a.durationSec, b.durationSec),
          0.25,
        );
      }
      // Both known to the sound model: it can veto (a hum is not a knock) but not raise the score,
      // since it hears all hums as alike.
      if (a.ml && b.ml && a.ml.n >= 2 && b.ml.n >= 2) {
        score = Math.min(score, Math.max(0, cosine(a.ml.centroid, b.ml.centroid)));
      }
      if (score >= min) out.push({ a, b, score, key });
    }
  }
  return out.sort((x, y) => y.score - x.score);
}

/** Per-band median and min/max of a source's event fingerprints (for the spread band). */
export function fingerprintSpread(
  events: readonly SoundEvent[],
): { median: number[]; lo: number[]; hi: number[] } | null {
  const sigs = events.flatMap((e) => (e.sig ? [decodeSignature(e.sig)] : []));
  if (sigs.length < 2) return null;
  const dim = sigs[0].length;
  const median: number[] = [];
  const lo: number[] = [];
  const hi: number[] = [];
  for (let b = 0; b < dim; b++) {
    const col = sigs.map((s) => s[b]).sort((x, y) => x - y);
    median.push(col[col.length >> 1]);
    lo.push(col[Math.floor(col.length * 0.1)]);
    hi.push(col[Math.min(col.length - 1, Math.ceil(col.length * 0.9) - 1)]);
  }
  return { median, lo, hi };
}
