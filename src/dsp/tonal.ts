export interface TonalPeak {
  freq: number;
  db: number;
  /** Height above the local spectral floor (dB). */
  prominence: number;
}

export interface TonalOptions {
  binHz: number;
  minFreq?: number;
  maxFreq?: number;
  minProminenceDb?: number;
  maxPeaks?: number;
  /** Optional reference level (dB) per bin; peaks must exceed it by `minAboveRefDb`. */
  reference?: (freq: number) => number;
  minAboveRefDb?: number;
}

/**
 * Finds narrowband (tonal) components — hums, whines, whistles — in a smoothed dB spectrum.
 * The local floor is the mean dB level in a ±1/3-octave window excluding the peak's own main lobe.
 */
export function findTonalPeaks(db: Float32Array, opts: TonalOptions): TonalPeak[] {
  const {
    binHz,
    minFreq = 20,
    maxFreq = Infinity,
    minProminenceDb = 10,
    maxPeaks = 16,
    reference,
    minAboveRefDb = 6,
  } = opts;
  const n = db.length;
  const prefix = new Float64Array(n + 1);
  for (let k = 0; k < n; k++) prefix[k + 1] = prefix[k] + db[k];
  const sum = (a: number, b: number) => prefix[Math.min(n, b)] - prefix[Math.max(0, a)];

  const kMin = Math.max(3, Math.ceil(minFreq / binHz));
  const kMax = Math.min(n - 4, Math.floor(maxFreq / binHz));
  const candidates: TonalPeak[] = [];
  for (let k = kMin; k <= kMax; k++) {
    const v = db[k];
    if (!(v > db[k - 1] && v >= db[k + 1] && v > db[k - 2] && v >= db[k + 2])) continue;
    const half = Math.max(8, Math.round((k * 0.26) / 2));
    const core = 3;
    const a = k - half;
    const b = k + half + 1;
    const count = Math.min(n, b) - Math.max(0, a) - (2 * core + 1);
    if (count <= 4) continue;
    const floor = (sum(a, b) - sum(k - core, k + core + 1)) / count;
    const prominence = v - floor;
    if (prominence < minProminenceDb) continue;
    // Parabolic interpolation for sub-bin frequency accuracy.
    const y0 = db[k - 1];
    const y2 = db[k + 1];
    const denom = y0 - 2 * v + y2;
    const delta = denom !== 0 ? (0.5 * (y0 - y2)) / denom : 0;
    const freq = (k + delta) * binHz;
    const peakDb = v - 0.25 * (y0 - y2) * delta;
    if (reference && peakDb - reference(freq) < minAboveRefDb) continue;
    candidates.push({ freq, db: peakDb, prominence });
  }
  candidates.sort((x, y) => y.prominence - x.prominence);
  return candidates.slice(0, maxPeaks).sort((x, y) => x.freq - y.freq);
}

/** Fraction of `expected` frequencies found in `observed` within a relative tolerance. */
export function tonalMatch(expected: readonly number[], observed: readonly number[], tol = 0.01): number {
  if (expected.length === 0) return 0;
  let hits = 0;
  for (const f of expected) {
    if (observed.some((o) => Math.abs(o - f) <= f * tol + 0.5)) hits++;
  }
  return hits / expected.length;
}
