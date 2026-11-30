import type { SourceCategory } from "@/state/types";
import { categoryFor, friendlyName, isGenericLabel, isSourceLabel } from "./labels";

/**
 * What the classifier contributes to a source, kept small enough for localStorage:
 * running means of the class probabilities and of the (normalised) embedding.
 */
export interface SourceML {
  n: number;
  /** Mean probability per AudioSet class (rounded). */
  meanProbs: number[];
  /** Mean embedding (rounded; renormalise before use). */
  centroid: number[];
}

export interface EventML {
  /** Top classes [index, probability]. */
  top: [number, number][];
  /** Similarity of this event to its source's sound before it was added (cosine, 0…1). */
  sim: number | null;
}

export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na > 0 && nb > 0 ? dot / Math.sqrt(na * nb) : 0;
}

export function topClasses(probs: ArrayLike<number>, labels: readonly string[], k = 3): [number, number][] {
  const idx: number[] = [];
  for (let i = 0; i < probs.length; i++) if (isSourceLabel(labels[i])) idx.push(i);
  idx.sort((a, b) => probs[b] - probs[a]);
  return idx.slice(0, k).map((i) => [i, Math.round(probs[i] * 1000) / 1000]);
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export function addToSource(
  ml: SourceML | undefined,
  probs: ArrayLike<number>,
  embedding: ArrayLike<number>,
): SourceML {
  const n = (ml?.n ?? 0) + 1;
  const mean = (prev: number[] | undefined, x: ArrayLike<number>) =>
    Array.from({ length: x.length }, (_, i) => r3(((prev?.[i] ?? 0) * (n - 1) + x[i]) / n));
  return { n, meanProbs: mean(ml?.meanProbs, probs), centroid: mean(ml?.centroid, embedding) };
}

export interface NameSuggestion {
  name: string;
  label: string;
  confidence: number;
  category: SourceCategory;
}

/**
 * A name once the model is reasonably sure: the best "source" class with a mean probability of at
 * least 0.3 over ≥ 2 occurrences (or ≥ 0.5 after one).
 */
export function suggestName(ml: SourceML | undefined, labels: readonly string[]): NameSuggestion | null {
  if (!ml || ml.n === 0) return null;
  const ranked = topClasses(ml.meanProbs, labels, 8);
  const top = ranked.at(0);
  if (!top || top[1] < (ml.n >= 2 ? 0.3 : 0.5)) return null;
  // A specific class that is nearly as likely names the sound better than its umbrella class.
  const specific = isGenericLabel(labels[top[0]])
    ? ranked.find(([j, q]) => !isGenericLabel(labels[j]) && q >= 0.15 && q >= 0.4 * top[1])
    : undefined;
  const [i, p] = specific ?? top;
  return { name: friendlyName(labels[i]), label: labels[i], confidence: p, category: categoryFor(labels[i]) };
}

/**
 * Should this event move to another source? Only when the model clearly hears it as another
 * source's sound and not as its current one. Both must be known to the model (≥ 2 clips): a young
 * source has no reliable sound yet, and "not like its own" would be a guess.
 */
export function betterSource(
  embedding: ArrayLike<number>,
  currentId: string,
  candidates: readonly { id: string; ml?: SourceML }[],
): { id: string; sim: number; current: number } | null {
  let current: number | null = null;
  let best: { id: string; sim: number } | null = null;
  for (const c of candidates) {
    if (!c.ml || c.ml.n < 2) continue;
    const s = cosine(embedding, c.ml.centroid);
    if (c.id === currentId) current = s;
    else if (!best || s > best.sim) best = { id: c.id, sim: s };
  }
  if (!best || current === null) return null;
  return best.sim >= 0.8 && current < 0.6 && best.sim - current >= 0.2 ? { ...best, current } : null;
}
