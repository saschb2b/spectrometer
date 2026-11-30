import { BAND_CENTERS, BAND_COUNT, bandIndexForFreq } from "./bands";
import { type TonalPeak, tonalMatch } from "./tonal";

/**
 * Sound-source detector ("face recognition for sounds").
 *
 * Every frame it compares smoothed 1/12-octave band levels against a reference (the captured
 * baseline, or an adaptive noise floor until one exists) to get the per-band *excess* in dB.
 *
 *  1. Known profiles are matched continuously with a template score (coverage of the profile's
 *     expected excess × spectral-shape correlation × tonal-peak agreement). Several profiles can
 *     be present at once.
 *  2. Excess not explained by a present profile is tracked as an *unknown* event. When it ends
 *     (and lasted long enough) its signature is compared with all profiles: a close match counts
 *     as another occurrence of that profile, otherwise a new unnamed cluster is created.
 *
 * Signatures are vectors of mean excess dB per band (values < SIG_MIN_DB zeroed) plus a list of
 * persistent tonal peak frequencies.
 */

export interface DetectorProfile {
  id: string;
  signature: number[];
  tonal: number[];
  /** Learn (slowly adapt the signature) from new occurrences. */
  learn: boolean;
}

export interface DetectorSettings {
  /** Minimum excess over reference for a band to count as active (dB). */
  thresholdDb: number;
  /** Shortest event that is kept (s). */
  minEventSec: number;
  /** Similarity needed to assign an unknown event to an existing profile (0…1). */
  matchThreshold: number;
}

export const DEFAULT_DETECTOR_SETTINGS: DetectorSettings = {
  thresholdDb: 6,
  minEventSec: 3,
  matchThreshold: 0.72,
};

export interface DetectorReference {
  bandDb: ArrayLike<number>;
  bandStdDb?: ArrayLike<number>;
}

export interface LiveDetection {
  key: string;
  profileId: string | null;
  t0: number;
  /** Time of the last frame that supported this detection. */
  tLast: number;
  confidence: number;
  peakExcessDb: number;
  freqLo: number;
  freqHi: number;
  tonal: number[];
  /** Best guess for unknown detections. */
  guess: { profileId: string; score: number } | null;
}

export interface Occurrence {
  profileId: string;
  t0: number;
  t1: number;
  confidence: number;
  peakExcessDb: number;
  meanExcessDb: number;
  freqLo: number;
  freqHi: number;
  tonal: number[];
  via: "presence" | "cluster" | "new";
  signature: number[];
}

export type DetectorOutput =
  | { type: "occurrence"; occurrence: Occurrence }
  | { type: "new-profile"; profile: DetectorProfile }
  | { type: "profile-learned"; id: string; signature: number[]; tonal: number[] };

export const SIG_MIN_DB = 3;
const SMOOTH_TAU = 0.35;
const WARMUP_SEC = 1.2;
const PRESENCE_TAU = 0.4;
const PRESENCE_ON = 0.55;
const PRESENCE_OFF = 0.35;
const PRESENCE_ON_SEC = 0.8;
const PRESENCE_OFF_SEC = 1.6;
const UNKNOWN_ON_SEC = 1.0;
const UNKNOWN_RELEASE_SEC = 2.0;
const LEARN_RATE = 0.12;
const EXPLAIN_MARGIN_DB = 8;

interface Accumulator {
  sum: Float64Array;
  frames: number;
  peak: number;
  tonalCounts: Map<number, { f: number; n: number }>;
  tonalUpdates: number;
}

function newAccumulator(): Accumulator {
  return {
    sum: new Float64Array(BAND_COUNT),
    frames: 0,
    peak: 0,
    tonalCounts: new Map(),
    tonalUpdates: 0,
  };
}

function addTonal(acc: Accumulator, peaks: readonly TonalPeak[]) {
  acc.tonalUpdates++;
  for (const p of peaks) {
    const key = Math.round(48 * Math.log2(p.freq / 1000));
    const e = acc.tonalCounts.get(key);
    if (e) {
      e.f += p.freq;
      e.n++;
    } else acc.tonalCounts.set(key, { f: p.freq, n: 1 });
  }
}

function persistentTonal(acc: Accumulator, max = 6): number[] {
  if (acc.tonalUpdates === 0) return [];
  const min = Math.max(2, acc.tonalUpdates * 0.3);
  const picked: number[] = [];
  for (const e of [...acc.tonalCounts.values()].sort((a, b) => b.n - a.n)) {
    if (e.n < min || picked.length >= max) break;
    const f = Math.round((e.f / e.n) * 10) / 10;
    if (!picked.some((p) => Math.abs(p - f) <= p * 0.012)) picked.push(f);
  }
  return picked.sort((a, b) => a - b);
}

function finishSignature(acc: Accumulator): { signature: number[]; mean: number } {
  const signature = new Array<number>(BAND_COUNT).fill(0);
  let total = 0;
  let count = 0;
  for (let b = 0; b < BAND_COUNT; b++) {
    const v = acc.frames > 0 ? acc.sum[b] / acc.frames : 0;
    if (v >= SIG_MIN_DB) {
      signature[b] = Math.round(v * 10) / 10;
      total += v;
      count++;
    }
  }
  return { signature, mean: count > 0 ? total / count : 0 };
}

/** Frequency span of the bands holding at least a third of the signature's maximum excess. */
export function signatureRange(signature: readonly number[], minDb: number): [number, number] {
  const max = Math.max(0, ...signature);
  const min = Math.max(minDb, max / 3);
  let lo = -1;
  let hi = -1;
  for (let b = 0; b < BAND_COUNT; b++) {
    if (signature[b] >= min) {
      if (lo < 0) lo = b;
      hi = b;
    }
  }
  if (lo < 0) return [0, 0];
  return [BAND_CENTERS[lo] / Math.pow(2, 1 / 24), BAND_CENTERS[hi] * Math.pow(2, 1 / 24)];
}

/** Similarity (0…1) between two signatures, blending cosine similarity with tonal agreement. */
export function signatureSimilarity(
  a: readonly number[],
  aTonal: readonly number[],
  b: readonly number[],
  bTonal: readonly number[],
): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < BAND_COUNT; i++) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  const cos = na > 0 && nb > 0 ? dot / Math.sqrt(na * nb) : 0;
  if (aTonal.length > 0 && bTonal.length > 0) {
    const t = (tonalMatch(aTonal, bTonal) + tonalMatch(bTonal, aTonal)) / 2;
    return 0.65 * cos + 0.35 * t;
  }
  if (aTonal.length > 0 || bTonal.length > 0) return cos * 0.85;
  return cos;
}

interface PresenceState {
  score: number;
  on: boolean;
  onAccum: number;
  offAccum: number;
  t0: number;
  lastSupport: number;
  scoreSum: number;
  acc: Accumulator;
}

interface UnknownState {
  open: boolean;
  activeAccum: number;
  onset: number;
  t0: number;
  lastActive: number;
  acc: Accumulator;
  key: number;
  guess: { profileId: string; score: number } | null;
  guessAt: number;
  /** Bands where a present profile is strong, at some point during the event. */
  claimed: Uint8Array;
}

export class SoundDetector {
  settings: DetectorSettings;
  private profiles: DetectorProfile[] = [];
  private reference: DetectorReference | null = null;
  private readonly smoothed = new Float64Array(BAND_COUNT);
  private readonly floor = new Float64Array(BAND_COUNT);
  private readonly excess = new Float64Array(BAND_COUNT);
  private readonly explained = new Uint8Array(BAND_COUNT);
  /** Bands carrying a large share (≥ 25 % of max) of a present profile's energy. */
  private readonly strong = new Uint8Array(BAND_COUNT);
  private initialized = false;
  private startTime = 0;
  private lastTime = 0;
  private presence = new Map<string, PresenceState>();
  private unknown: UnknownState = this.resetUnknown(0);
  private lastTonal: readonly TonalPeak[] = [];
  private readonly newId: () => string;
  /** While true (e.g. during baseline capture) levels are tracked but nothing is detected. */
  hold = false;

  constructor(settings: DetectorSettings = DEFAULT_DETECTOR_SETTINGS, newId?: () => string) {
    this.settings = settings;
    let n = 0;
    this.newId = newId ?? (() => `p${Date.now().toString(36)}${(n++).toString(36)}`);
  }

  setProfiles(profiles: DetectorProfile[]): void {
    this.profiles = profiles.map((p) => ({ ...p }));
    const ids = new Set(profiles.map((p) => p.id));
    for (const id of [...this.presence.keys()]) if (!ids.has(id)) this.presence.delete(id);
  }

  /** Use a captured baseline as the reference. `null` falls back to the adaptive noise floor. */
  setReference(ref: DetectorReference | null): void {
    this.reference = ref;
  }

  /** Current per-band excess over the reference (dB). Shared buffer. */
  get bandExcess(): Float64Array {
    return this.excess;
  }

  get live(): LiveDetection[] {
    const out: LiveDetection[] = [];
    for (const [id, st] of this.presence) {
      if (!st.on) continue;
      const fr = this.rangeOf(st.acc);
      out.push({
        key: `p:${id}:${st.t0.toFixed(2)}`,
        profileId: id,
        t0: st.t0,
        tLast: this.lastTime,
        confidence: st.score,
        peakExcessDb: st.acc.peak,
        freqLo: fr[0],
        freqHi: fr[1],
        tonal: persistentTonal(st.acc),
        guess: null,
      });
    }
    const u = this.unknown;
    if (u.open) {
      const fr = this.rangeOf(u.acc);
      out.push({
        key: `u:${u.key}`,
        profileId: null,
        t0: u.t0,
        tLast: u.lastActive,
        confidence: u.guess?.score ?? 0,
        peakExcessDb: u.acc.peak,
        freqLo: fr[0],
        freqHi: fr[1],
        tonal: persistentTonal(u.acc),
        guess: u.guess,
      });
    }
    return out;
  }

  /** Frequency span of the bands that carry the event's energy (mean excess ≥ ⅓ of the max). */
  private rangeOf(acc: Accumulator): [number, number] {
    if (acc.frames === 0) return [0, 0];
    let max = 0;
    for (let b = 0; b < BAND_COUNT; b++) max = Math.max(max, acc.sum[b] / acc.frames);
    const min = Math.max(this.settings.thresholdDb, max / 3);
    let lo = -1;
    let hi = -1;
    for (let b = 0; b < BAND_COUNT; b++) {
      if (acc.sum[b] / acc.frames >= min) {
        if (lo < 0) lo = b;
        hi = b;
      }
    }
    if (lo < 0) return [0, 0];
    return [BAND_CENTERS[lo] / Math.pow(2, 1 / 24), BAND_CENTERS[hi] * Math.pow(2, 1 / 24)];
  }

  private resetUnknown(t: number): UnknownState {
    return {
      open: false,
      activeAccum: 0,
      onset: t,
      t0: t,
      lastActive: t,
      acc: newAccumulator(),
      key: Math.round(t * 1000),
      guess: null,
      guessAt: 0,
      claimed: new Uint8Array(BAND_COUNT),
    };
  }

  /**
   * Process one analysis frame.
   * @param time stream time (s)
   * @param bandDb band levels in dB (NaN = unavailable)
   * @param tonal tonal peaks found since the previous call, or null if not recomputed this frame
   */
  process(time: number, bandDb: ArrayLike<number>, tonal: readonly TonalPeak[] | null): DetectorOutput[] {
    const out: DetectorOutput[] = [];
    const dt = this.initialized ? Math.max(1e-4, time - this.lastTime) : 0;
    this.lastTime = time;
    if (tonal) this.lastTonal = tonal;

    // 1. Smooth band levels (dB domain: fast, symmetric release) and track the adaptive floor.
    const a = 1 - Math.exp(-dt / SMOOTH_TAU);
    const down = 1 - Math.exp(-dt / 1.5);
    const warm = time - this.startTime < WARMUP_SEC;
    for (let b = 0; b < BAND_COUNT; b++) {
      const raw = bandDb[b];
      if (Number.isNaN(raw)) {
        this.smoothed[b] = Number.NaN;
        continue;
      }
      const v = Math.max(-160, raw);
      if (!this.initialized || Number.isNaN(this.smoothed[b])) {
        this.smoothed[b] = v;
        this.floor[b] = v;
        continue;
      }
      this.smoothed[b] += a * (v - this.smoothed[b]);
      const ls = this.smoothed[b];
      if (warm) this.floor[b] = Math.min(this.floor[b] + (ls - this.floor[b]) * 0.2, ls + 3);
      else if (ls < this.floor[b]) this.floor[b] += (ls - this.floor[b]) * down;
      else this.floor[b] += Math.min(ls - this.floor[b], 0.5 * dt);
    }
    if (!this.initialized) {
      this.initialized = true;
      this.startTime = time;
      return out;
    }
    if (this.hold) {
      this.presence.clear();
      this.unknown = this.resetUnknown(time);
      return out;
    }

    // 2. Excess over reference.
    const ref = this.reference;
    const thr = this.settings.thresholdDb;
    for (let b = 0; b < BAND_COUNT; b++) {
      const s = this.smoothed[b];
      const r = ref ? ref.bandDb[b] : this.floor[b];
      if (Number.isNaN(s) || Number.isNaN(r)) {
        this.excess[b] = 0;
        continue;
      }
      this.excess[b] = s - r;
    }
    if (time - this.startTime < WARMUP_SEC) return out;

    const bandThr = (b: number) => {
      const sd = ref?.bandStdDb?.[b] ?? 0;
      return Math.max(thr, Math.min(2.5 * sd, thr + 6));
    };

    // 3. Known profiles: continuous template matching.
    this.explained.fill(0);
    this.strong.fill(0);
    const pa = 1 - Math.exp(-dt / PRESENCE_TAU);
    for (const prof of this.profiles) {
      let st = this.presence.get(prof.id);
      if (!st) {
        st = {
          score: 0,
          on: false,
          onAccum: 0,
          offAccum: 0,
          t0: time,
          lastSupport: time,
          scoreSum: 0,
          acc: newAccumulator(),
        };
        this.presence.set(prof.id, st);
      }
      const raw = this.presenceScore(prof);
      st.score += pa * (raw - st.score);
      if (!st.on) {
        st.onAccum = st.score >= PRESENCE_ON ? st.onAccum + dt : Math.max(0, st.onAccum - 2 * dt);
        if (st.onAccum >= PRESENCE_ON_SEC) {
          st.on = true;
          st.t0 = time - st.onAccum;
          st.offAccum = 0;
          st.scoreSum = 0;
          st.acc = newAccumulator();
          // An unknown event that began with this sound's onset was this sound all along.
          if (this.unknown.onset >= st.t0 - 2) this.unknown = this.resetUnknown(time);
        }
      }
      if (st.on) {
        // A band is explained by this profile only if it is not much louder than the profile expects.
        const strongMin = Math.max(SIG_MIN_DB, 0.25 * Math.max(...prof.signature));
        for (let b = 0; b < BAND_COUNT; b++) {
          const expect = Math.max(
            prof.signature[b],
            0.5 * (prof.signature[b - 1] ?? 0),
            0.5 * (prof.signature[b + 1] ?? 0),
          );
          if (expect >= SIG_MIN_DB && this.excess[b] <= expect + EXPLAIN_MARGIN_DB) this.explained[b] = 1;
          if (prof.signature[b] >= strongMin) this.strong[b] = 1;
        }
        this.accumulate(st.acc, (b) => prof.signature[b] >= SIG_MIN_DB && this.explained[b] === 1, bandThr);
        if (tonal)
          addTonal(
            st.acc,
            tonal.filter((p) => tonalMatch(prof.tonal, [p.freq]) > 0 || prof.tonal.length === 0),
          );
        st.scoreSum += st.score;
        if (st.score < PRESENCE_OFF) st.offAccum += dt;
        else {
          st.offAccum = 0;
          st.lastSupport = time;
        }
        if (st.offAccum >= PRESENCE_OFF_SEC) {
          st.on = false;
          st.onAccum = 0;
          const t1 = st.lastSupport;
          if (t1 - st.t0 >= Math.min(this.settings.minEventSec, 2)) {
            const { signature, mean } = finishSignature(st.acc);
            const tonalFound = persistentTonal(st.acc);
            const fr = this.rangeOf(st.acc);
            out.push({
              type: "occurrence",
              occurrence: {
                profileId: prof.id,
                t0: st.t0,
                t1,
                confidence: st.acc.frames > 0 ? Math.min(1, st.scoreSum / st.acc.frames) : st.score,
                peakExcessDb: st.acc.peak,
                meanExcessDb: mean,
                freqLo: fr[0],
                freqHi: fr[1],
                tonal: tonalFound,
                via: "presence",
                signature,
              },
            });
            if (prof.learn) out.push(this.learn(prof, signature, tonalFound));
          }
        }
      }
    }

    // 4. Unknown (unexplained) activity.
    const u = this.unknown;
    let activeCount = 0;
    let strongest = 0;
    for (let b = 0; b < BAND_COUNT; b++) {
      if (this.explained[b]) continue;
      const x = this.excess[b];
      const t = bandThr(b);
      if (x > t) {
        activeCount++;
        strongest = Math.max(strongest, x - t);
      }
    }
    const frameActive = activeCount >= 2 || strongest >= 6;
    if (!u.open) {
      if (frameActive) {
        if (u.activeAccum === 0) u.onset = time;
        u.activeAccum += dt;
      } else u.activeAccum = Math.max(0, u.activeAccum - 2 * dt);
      if (u.activeAccum >= UNKNOWN_ON_SEC) {
        const onset = u.onset;
        this.unknown = this.resetUnknown(onset);
        this.unknown.open = true;
        this.unknown.lastActive = time;
      }
    }
    const uu = this.unknown;
    if (uu.open) {
      if (frameActive) {
        uu.lastActive = time;
        this.accumulate(uu.acc, (b) => this.explained[b] === 0, bandThr);
        for (let b = 0; b < BAND_COUNT; b++) if (this.strong[b]) uu.claimed[b] = 1;
        if (tonal)
          addTonal(
            uu.acc,
            tonal.filter((p) => !this.isExplainedFreq(p.freq)),
          );
      }
      if (time - uu.guessAt > 0.5 && uu.acc.frames > 10) {
        uu.guessAt = time;
        const { signature } = finishSignature(uu.acc);
        uu.guess = this.bestMatch(signature, persistentTonal(uu.acc));
      }
      if (time - uu.lastActive >= UNKNOWN_RELEASE_SEC) {
        out.push(...this.closeUnknown(uu));
        this.unknown = this.resetUnknown(time);
      }
    }
    return out;
  }

  private isExplainedFreq(f: number): boolean {
    const b = Math.round(12 * Math.log2(f / 1000)) + 72;
    return b >= 0 && b < BAND_COUNT && this.explained[b] === 1;
  }

  private accumulate(acc: Accumulator, include: (b: number) => boolean, bandThr: (b: number) => number) {
    acc.frames++;
    for (let b = 0; b < BAND_COUNT; b++) {
      if (!include(b)) continue;
      const x = Math.max(0, this.excess[b]);
      acc.sum[b] += x;
      if (x > bandThr(b) && x > acc.peak) acc.peak = x;
    }
  }

  private presenceScore(p: DetectorProfile): number {
    let wsum = 0;
    let cov = 0;
    let n = 0;
    let mx = 0;
    let ms = 0;
    for (let b = 0; b < BAND_COUNT; b++) {
      const s = p.signature[b];
      if (s >= SIG_MIN_DB) {
        const x = Math.max(0, this.excess[b]);
        cov += s * Math.min(1, x / s);
        wsum += s;
      }
    }
    if (wsum === 0) return 0;
    const coverage = cov / wsum;
    if (coverage < 0.2) return coverage;
    // Shape correlation over the footprint and its immediate neighbours. Bands that are much
    // louder than this profile expects belong to some other source and are left out, so an
    // overlapping sound does not make a present profile look absent.
    const idx: number[] = [];
    for (let b = 0; b < BAND_COUNT; b++) {
      const near =
        p.signature[b] >= SIG_MIN_DB ||
        (p.signature[b - 1] ?? 0) >= SIG_MIN_DB ||
        (p.signature[b + 1] ?? 0) >= SIG_MIN_DB ||
        (p.signature[b - 2] ?? 0) >= SIG_MIN_DB ||
        (p.signature[b + 2] ?? 0) >= SIG_MIN_DB;
      const expect = Math.max(p.signature[b], p.signature[b - 1] ?? 0, p.signature[b + 1] ?? 0);
      if (near && !Number.isNaN(this.smoothed[b]) && this.excess[b] <= expect + EXPLAIN_MARGIN_DB)
        idx.push(b);
    }
    for (const b of idx) {
      mx += Math.max(0, this.excess[b]);
      ms += p.signature[b];
      n++;
    }
    mx /= n;
    ms /= n;
    let sxy = 0;
    let sxx = 0;
    let syy = 0;
    for (const b of idx) {
      const dx = Math.max(0, this.excess[b]) - mx;
      const dy = p.signature[b] - ms;
      sxy += dx * dy;
      sxx += dx * dx;
      syy += dy * dy;
    }
    const corr = sxx > 0 && syy > 0 ? Math.max(0, sxy / Math.sqrt(sxx * syy)) : 0;
    let score = coverage * (0.3 + 0.7 * corr);
    if (p.tonal.length > 0) {
      const t = tonalMatch(
        p.tonal,
        this.lastTonal.map((x) => x.freq),
      );
      // Tonal components are the most specific part of a fingerprint: without them it is not this source.
      score *= p.tonal.length >= 2 ? 0.25 + 0.75 * t : 0.55 + 0.45 * t;
    }
    return score;
  }

  private bestMatch(signature: number[], tonal: number[]): { profileId: string; score: number } | null {
    let best: { profileId: string; score: number } | null = null;
    for (const p of this.profiles) {
      const s = signatureSimilarity(signature, tonal, p.signature, p.tonal);
      if (!best || s > best.score) best = { profileId: p.id, score: s };
    }
    return best;
  }

  private closeUnknown(u: UnknownState): DetectorOutput[] {
    const t1 = u.lastActive;
    if (t1 - u.t0 < this.settings.minEventSec || u.acc.frames === 0) return [];
    const { signature: raw } = finishSignature(u.acc);
    // Keep only what is this event's own: drop bands another source claimed meanwhile.
    const signature = raw.map((v, b) => (u.claimed[b] ? 0 : v));
    // Mostly made of sources that were already present → nothing new to report.
    const energy = (sig: number[]) => sig.reduce((acc, v) => acc + v * v, 0);
    if (energy(signature) < 0.35 * energy(raw)) return [];
    const kept = signature.filter((v) => v > 0);
    const mean = kept.length > 0 ? kept.reduce((a, v) => a + v, 0) / kept.length : 0;
    if (mean === 0) return [];
    const tonal = persistentTonal(u.acc).filter((f) => !u.claimed[bandIndexForFreq(f)]);
    const fr = signatureRange(signature, this.settings.thresholdDb);
    const best = this.bestMatch(signature, tonal);
    const base = {
      t0: u.t0,
      t1,
      peakExcessDb: u.acc.peak,
      meanExcessDb: mean,
      freqLo: fr[0],
      freqHi: fr[1],
      tonal,
      signature,
    };
    if (best && best.score >= this.settings.matchThreshold) {
      // Already reported through live presence? Then this is the same sound, not a new occurrence.
      const st = this.presence.get(best.profileId);
      if (st && (st.on || st.lastSupport >= u.t0)) return [];
      const prof = this.profiles.find((p) => p.id === best.profileId)!;
      const outs: DetectorOutput[] = [
        {
          type: "occurrence",
          occurrence: { ...base, profileId: best.profileId, confidence: best.score, via: "cluster" },
        },
      ];
      if (prof.learn) outs.push(this.learn(prof, signature, tonal));
      return outs;
    }
    const profile: DetectorProfile = { id: this.newId(), signature, tonal, learn: true };
    this.profiles.push(profile);
    return [
      { type: "new-profile", profile },
      { type: "occurrence", occurrence: { ...base, profileId: profile.id, confidence: 1, via: "new" } },
    ];
  }

  private learn(prof: DetectorProfile, signature: number[], tonal: number[]): DetectorOutput {
    const next = prof.signature.map((s, b) => {
      const v = s * (1 - LEARN_RATE) + signature[b] * LEARN_RATE;
      return v >= SIG_MIN_DB ? Math.round(v * 10) / 10 : 0;
    });
    const merged = [...prof.tonal];
    for (const f of tonal) if (!merged.some((m) => Math.abs(m - f) <= m * 0.012)) merged.push(f);
    const nextTonal = merged.sort((x, y) => x - y).slice(0, 8);
    prof.signature = next;
    prof.tonal = nextTonal;
    return { type: "profile-learned", id: prof.id, signature: next, tonal: nextTonal };
  }
}
