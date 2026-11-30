import type { SpectrogramHistory } from "@/audio/history";
import type { Store } from "@/state/store";

export const GUTTER_LEFT = 48;
export const GUTTER_BOTTOM = 22;

export interface ViewWindow {
  start: number;
  end: number;
  span: number;
  fMin: number;
  fMax: number;
}

/** The visible time/frequency window, shared by the spectrogram and the event lane. */
export function viewWindow(h: SpectrogramHistory, s: Store): ViewWindow {
  const span = s.settings.spanSec;
  const latest = h.latestTime;
  const end = s.live ? latest : Math.min(latest, Math.max(s.viewEnd, h.oldestTime + span * 0.25));
  const fMax = s.stream ? s.stream.sampleRate / 2 : 24000;
  return { start: end - span, end, span, fMin: s.settings.freqMin, fMax };
}
