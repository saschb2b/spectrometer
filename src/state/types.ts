import type { Baseline } from "@/dsp/baseline";
import type { CalibrationData } from "@/dsp/calibration";
import type { ColormapName } from "@/dsp/colormaps";
import type { DetectorSettings, ProfileKind } from "@/dsp/detector";
import type { Weighting } from "@/dsp/units";
import type { EventML, SourceML } from "@/ml/autoLabel";

export type FreqScale = "log" | "linear" | "mel";

export type View = "live" | "lab";

/** User-assigned grouping in the Lab library. */
export type SourceCategory = "appliance" | "building" | "neighbours" | "outside" | "people" | "other";

export const CATEGORY_LABELS: Record<SourceCategory, string> = {
  appliance: "Appliances",
  building: "Building & technical",
  neighbours: "Neighbours",
  outside: "Outside",
  people: "People & pets",
  other: "Other",
};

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
  category?: SourceCategory;
  /** Free-form notes from the user (where it comes from, what was tried, …). */
  notes?: string;
  /** What the sound classifier has learned about this source (see src/ml/autoLabel.ts). */
  ml?: SourceML;
  /** Name chosen by the classifier; cleared as soon as the user renames. */
  autoNamed?: boolean;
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
  /** The event's own fingerprint, compact (see src/lib/sigCodec.ts). */
  sig?: string;
  /** Set when the user confirmed (true) the assignment in the Lab. */
  verified?: boolean;
  /** Classifier output for this event. */
  ml?: EventML;
  /** Reassigned by the classifier (it clearly sounded like another source). */
  autoMoved?: boolean;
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
  /** Recognise sound types with the local classifier (downloads the model once). */
  autoClassify: boolean;
  /** Let the classifier name new sources. */
  autoName: boolean;
  /** Let a local agent read this session (MCP server in mcp/). Unset: on for localhost only. */
  agentBridge?: boolean;
}
