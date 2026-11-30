/**
 * Principal component projection to 2D (power iteration with deflation). Used for the Lab's
 * "sound map": every event's fingerprint becomes a point; similar sounds land close together.
 * Deterministic: the start vector is fixed, and component signs are normalised.
 */
export interface Projection {
  points: [number, number][];
  /** Share of total variance explained by the two components (0…1). */
  explained: number;
}

export function project2d(vectors: readonly (readonly number[])[]): Projection {
  const n = vectors.length;
  if (n === 0) return { points: [], explained: 0 };
  const dim = vectors[0].length;
  const mean = new Float64Array(dim);
  for (const v of vectors) for (let i = 0; i < dim; i++) mean[i] += v[i] / n;
  const centered = vectors.map((v) => Float64Array.from(v, (x, i) => x - mean[i]));
  let total = 0;
  for (const c of centered) for (let i = 0; i < dim; i++) total += c[i] * c[i];

  const components: Float64Array[] = [];
  const variances: number[] = [];
  for (let k = 0; k < 2; k++) {
    let w = Float64Array.from({ length: dim }, (_, i) => Math.sin(i * 1.3 + k * 0.7 + 1));
    let lambda = 0;
    for (let it = 0; it < 60; it++) {
      // w ← Cᵀ C w (covariance times w, without forming the matrix)
      const next = new Float64Array(dim);
      for (const c of centered) {
        let dot = 0;
        for (let i = 0; i < dim; i++) dot += c[i] * w[i];
        for (let i = 0; i < dim; i++) next[i] += dot * c[i];
      }
      for (const prev of components) {
        let d = 0;
        for (let i = 0; i < dim; i++) d += next[i] * prev[i];
        for (let i = 0; i < dim; i++) next[i] -= d * prev[i];
      }
      let norm = 0;
      for (let i = 0; i < dim; i++) norm += next[i] * next[i];
      norm = Math.sqrt(norm);
      if (norm < 1e-12) break;
      lambda = norm;
      w = next.map((x) => x / norm);
    }
    // Sign convention: largest coefficient positive, so the map does not flip between renders.
    let maxIdx = 0;
    for (let i = 1; i < dim; i++) if (Math.abs(w[i]) > Math.abs(w[maxIdx])) maxIdx = i;
    if (w[maxIdx] < 0) w = w.map((x) => -x);
    components.push(w);
    variances.push(lambda);
  }
  const points = centered.map((c): [number, number] => {
    const p = components.map((w) => {
      let d = 0;
      for (let i = 0; i < dim; i++) d += c[i] * w[i];
      return d;
    });
    return [p[0] ?? 0, p[1] ?? 0];
  });
  return { points, explained: total > 0 ? Math.min(1, (variances[0] + variances[1]) / total) : 0 };
}
