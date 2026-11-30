import { isolateAudio, levelForListening } from "@/dsp/isolateAudio";
import { loadSnippet } from "@/state/snippets";
import type { SoundEvent, SoundProfile, Workspace } from "@/state/types";
import { type PlayMode, type Track, player } from "./player";

const cache = new Map<string, Track>();

/** Clip length and where the event sits inside it (seconds), for the highlighted region. */
export async function eventClipInfo(
  event: SoundEvent,
): Promise<{ duration: number; mark: [number, number] | null } | null> {
  if (!event.snippetId) return null;
  const snippet = await loadSnippet(event.snippetId);
  if (!snippet) return null;
  const duration = snippet.samples.length / snippet.sampleRate;
  const a = Math.max(0, event.t0 - snippet.start);
  const b = Math.min(duration, event.t1 - snippet.start);
  return { duration, mark: b > a ? [a, b] : null };
}

/** Other sources detected while this event was happening (same session, overlapping in time). */
function overlappingSources(event: SoundEvent, ws: Workspace): SoundProfile[] {
  const ids = new Set(
    ws.events
      .filter(
        (e) =>
          e.id !== event.id &&
          e.profileId !== event.profileId &&
          e.sessionId === event.sessionId &&
          e.t0 < event.t1 &&
          e.t1 > event.t0,
      )
      .map((e) => e.profileId),
  );
  return ws.profiles.filter((p) => ids.has(p.id));
}

/**
 * The audio of an event, as recorded or isolated. `raw` is the unlevelled signal (for download);
 * `samples` is levelled for listening (event at ~−20 dBFS RMS, peaks ≤ −1 dBFS).
 */
export async function eventTrack(
  event: SoundEvent,
  profile: SoundProfile | undefined,
  ws: Workspace,
  mode: PlayMode,
): Promise<Track | null> {
  if (!event.snippetId) return null;
  const key = `${event.snippetId}:${mode}:${profile?.signature.join(",").length ?? 0}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const snippet = await loadSnippet(event.snippetId);
  if (!snippet) return null;
  const mark = (await eventClipInfo(event))?.mark ?? null;
  let raw = snippet.samples;
  if (mode === "isolated" && profile) {
    raw = isolateAudio(snippet.samples, snippet.sampleRate, {
      signature: profile.signature,
      tonal: profile.tonal,
      kind: profile.kind,
      baselineBandDb: ws.baseline?.bandDb ?? null,
      mark,
      others: overlappingSources(event, ws),
    });
  }
  const track: Track = {
    samples: levelForListening(raw, snippet.sampleRate, mark),
    sampleRate: snippet.sampleRate,
    raw,
  };
  cache.set(key, track);
  return track;
}

/** Play (or pause/seek) an event in the global player. */
export async function playEvent(
  event: SoundEvent,
  profile: SoundProfile | undefined,
  ws: Workspace,
  at?: number,
): Promise<void> {
  const mark = (await eventClipInfo(event))?.mark ?? null;
  const stamp = new Date(event.start).toISOString().slice(0, 19).replace(/[:T]/g, "-");
  await player.open(
    event.id,
    {
      label: profile?.name ?? "Sound",
      color: profile?.color ?? "#8A94A7",
      mark,
      fileName: `${(profile?.name ?? "sound").replace(/[^\w-]+/g, "_")}_${stamp}`,
    },
    (mode) => eventTrack(event, profile, ws, mode),
    at,
  );
}
