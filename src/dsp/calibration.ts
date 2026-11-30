/**
 * Measurement-microphone calibration files (miniDSP UMIK-1/UMIK-2 and the generic REW format).
 *
 *   "Sens Factor =-0.837dB, AGain =18dB, SERNO: 7012345"
 *   10.054  -0.6618
 *   ...
 *
 * Per-frequency values are the microphone's deviation from flat; like REW we SUBTRACT them from
 * measured levels. Absolute level: dB SPL = dBFS(RMS re 1.0) + 124 − SensFactor (+ user trim).
 * The 124 dB constant is the community-verified UMIK-1 reference; use the trim to match a
 * 94 dB calibrator or a reference meter.
 */
export interface CalibrationData {
  fileName: string;
  serial: string | null;
  sensFactor: number | null;
  aGain: number | null;
  /** [frequency Hz, deviation dB], ascending by frequency. */
  points: [number, number][];
}

export const UMIK_REFERENCE_DB = 124;

export function parseCalibration(text: string, fileName: string): CalibrationData {
  let serial: string | null = null;
  let sensFactor: number | null = null;
  let aGain: number | null = null;
  const points: [number, number][] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^"|"$/g, "");
    if (!line) continue;
    const sens = /Sens\s*Factor\s*=\s*([-+]?\d*\.?\d+)/i.exec(line);
    if (sens) sensFactor = Number(sens[1]);
    const gain = /AGain\s*=\s*([-+]?\d*\.?\d+)/i.exec(line);
    if (gain) aGain = Number(gain[1]);
    const ser = /SERNO:?\s*([\w-]+)/i.exec(line);
    if (ser) serial = ser[1];
    if (/^[-+]?\d/.test(line)) {
      const parts = line.split(/[\s,;]+/).map(Number);
      const [f, db] = parts;
      if (parts.length >= 2 && Number.isFinite(f) && Number.isFinite(db) && f > 0) points.push([f, db]);
    }
  }
  if (points.length < 3) throw new Error("No frequency/dB pairs found — is this a calibration file?");
  points.sort((a, b) => a[0] - b[0]);
  return { fileName, serial, sensFactor, aGain, points };
}

/** Deviation in dB at frequency f, interpolated on a log-frequency axis and clamped at the ends. */
export function calibrationAt(points: [number, number][], f: number): number {
  if (points.length === 0) return 0;
  const first = points[0];
  const last = points[points.length - 1];
  if (f <= first[0]) return first[1];
  if (f >= last[0]) return last[1];
  let lo = 0;
  let hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid][0] <= f) lo = mid;
    else hi = mid;
  }
  const [f0, d0] = points[lo];
  const [f1, d1] = points[hi];
  const t = Math.log(f / f0) / Math.log(f1 / f0);
  return d0 + (d1 - d0) * t;
}

/** Offset added to dBFS(RMS) to obtain dB SPL, or 0 if no absolute calibration is available. */
export function splOffset(cal: CalibrationData | null, trimDb: number): number {
  if (!cal) return 0;
  return UMIK_REFERENCE_DB - (cal.sensFactor ?? 0) + trimDb;
}
