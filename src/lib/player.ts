import { useSyncExternalStore } from "react";
import { encodeWav } from "@/dsp/wav";

/** One global audio player so only one snippet/clip plays at a time. */
let current: { key: string; audio: HTMLAudioElement; url: string } | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function stopPlayback(): void {
  if (!current) return;
  current.audio.pause();
  URL.revokeObjectURL(current.url);
  current = null;
  emit();
}

/** Play mono samples; calling again with the same key stops playback (toggle). */
export function togglePlayback(key: string, samples: Float32Array, sampleRate: number): void {
  const same = current?.key === key;
  stopPlayback();
  if (same) return;
  const url = URL.createObjectURL(new Blob([encodeWav(samples, sampleRate)], { type: "audio/wav" }));
  const audio = new Audio(url);
  current = { key, audio, url };
  audio.onended = () => {
    if (current?.audio === audio) stopPlayback();
  };
  void audio.play();
  emit();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Key of what is playing right now, or null. */
export function usePlaying(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => current?.key ?? null,
    () => null,
  );
}
