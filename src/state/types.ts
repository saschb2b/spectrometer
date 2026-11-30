import type { Baseline } from "@/dsp/baseline";
import type { CalibrationData } from "@/dsp/calibration";
import type { ColormapName } from "@/dsp/colormaps";
import type { DetectorSettings, ProfileKind } from "@/dsp/detector";
import type { Weighting } from "@/dsp/units";

export type FreqScale = "log" | "linear" | "mel";

export interface SoundProfile {
  id: string;
  name: string;
  /** False for auto-created clusters the user has not named yet ("Unknown 3"). */
  named: boolean;
  color: string;
  signature: number[];
  tonal: number[];
  learn: boolean;
  /** "short" = knocks, thumps, doors; "sustained" = hums and appliances. */
  kind: ProfileKind;
  /** Typical event length of a short source (s). */
  durationSec?: number;
  /** Still detected, but not highlighted or counted as a disturbance. */
  muted: boolean;
  createdAt: number;
  occurrences: number;
  totalSec: number;
  lastSeen: number;
  peakExcessDb: number;
  freqLo: number;
  freqHi: number;
}

export interface SoundEvent {
  id: string;
  profileId: string;
  sessionId: string;
  /** Stream time (s) within its session. */
  t0: number;
  t1: number;
  /** Wall clock (ms). */
  start: number;
  end: number;
  confidence: number;
  peakExcessDb: number;
  meanExcessDb: number;
  freqLo: number;
  freqHi: number;
  tonal: number[];
  via: "presence" | "cluster" | "new";
  /** Audio around the event (see src/state/snippets.ts), if it was kept. */
  snippetId?: string;
}

export interface Clip {
  id: string;
  name: string;
  createdAt: number;
  durationSec: number;
  sampleRate: number;
  samples: Float32Array;
  sessionId: string;
  t0: number;
  t1: number;
}

export interface Workspace {
  baseline: Baseline | null;
  profiles: SoundProfile[];
  events: SoundEvent[];
  unknownCounter: number;
}

export interface Settings {
  fftSize: number;
  colormap: ColormapName;
  freqScale: FreqScale;
  freqMin: number;
  spanSec: number;
  dbMin: number;
  dbMax: number;
  deltaView: boolean;
  showBoxes: boolean;
  showGuides: boolean;
  guideHz: 50 | 60;
  weighting: Weighting;
  detector: DetectorSettings;
  calibration: CalibrationData | null;
  trimDb: number;
  baselineSec: number;
  deviceId: string | null;
  /** Fit the colour range to the noise floor and loudest sounds automatically. */
  autoRange: boolean;
}
