/** When and how often a source happens — derived from its events (wall-clock ms). */
export interface EventLike {
  start: number;
  end: number;
  peakExcessDb: number;
}

export interface Rhythm {
  count: number;
  medianDurationSec: number | null;
  /** Median time between the starts of consecutive occurrences. */
  medianIntervalSec: number | null;
  /** Share of time the source was audible over the observed span (0…1). */
  dutyCycle: number | null;
  medianPeakDb: number | null;
  firstSeen: number | null;
  lastSeen: number | null;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function rhythm(events: readonly EventLike[]): Rhythm {
  const sorted = [...events].sort((a, b) => a.start - b.start);
  const n = sorted.length;
  const intervals: number[] = [];
  for (let i = 1; i < n; i++) {
    const gap = (sorted[i].start - sorted[i - 1].start) / 1000;
    // Gaps longer than 6 h are separate sessions (the app was not listening), not a rhythm.
    if (gap > 0 && gap < 6 * 3600) intervals.push(gap);
  }
  const span = n > 1 ? (sorted[n - 1].end - sorted[0].start) / 1000 : 0;
  const active = sorted.reduce((acc, e) => acc + Math.max(0, e.end - e.start) / 1000, 0);
  return {
    count: n,
    medianDurationSec: median(sorted.map((e) => (e.end - e.start) / 1000)),
    medianIntervalSec: median(intervals),
    dutyCycle: span > 60 && intervals.length > 0 ? Math.min(1, active / span) : null,
    medianPeakDb: median(sorted.map((e) => e.peakExcessDb)),
    firstSeen: n > 0 ? sorted[0].start : null,
    lastSeen: n > 0 ? sorted[n - 1].end : null,
  };
}

/** Occurrence counts per weekday (0 = Monday) × hour (0–23), local time. */
export function weekHourMatrix(events: readonly EventLike[]): number[][] {
  const m = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  for (const e of events) {
    const d = new Date(e.start);
    m[(d.getDay() + 6) % 7][d.getHours()]++;
  }
  return m;
}
