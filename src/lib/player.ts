import { useSyncExternalStore } from "react";
import { encodeWav } from "@/dsp/wav";

/**
 * One global audio player: a single clip plays at a time, every view (cards, rows, the docked
 * "now playing" bar) reflects the same state, and progress updates ~30× per second.
 */
export type PlayMode = "recorded" | "isolated";

export interface PlayerState {
  /** What is loaded (an event id or a clip id); null when idle. */
  id: string | null;
  label: string;
  color: string;
  mode: PlayMode;
  playing: boolean;
  /** Seconds into the clip. */
  time: number;
  duration: number;
  /** Event span inside the clip (seconds), for highlighting the event within its pre/post-roll. */
  mark: [number, number] | null;
  loading: boolean;
  /** False for plain recordings without a source (no isolated version). */
  canIsolate: boolean;
}

export interface Track {
  /** What is played (levelled for listening). */
  samples: Float32Array;
  sampleRate: number;
  /** The unlevelled signal, offered as download. Defaults to `samples`. */
  raw?: Float32Array;
}

/** Supplies the audio for an id in a given mode (lets the player switch modes in place). */
export type TrackLoader = (mode: PlayMode) => Promise<Track | null>;

const IDLE: PlayerState = {
  id: null,
  label: "",
  color: "#8A94A7",
  mode: "recorded",
  playing: false,
  time: 0,
  duration: 0,
  mark: null,
  loading: false,
  canIsolate: true,
};

let state: PlayerState = IDLE;
let preferredMode: PlayMode = "recorded";
let audio: HTMLAudioElement | null = null;
let url: string | null = null;
let loader: TrackLoader | null = null;
let current: Track | null = null;
let fileName = "sound";
let raf = 0;
const listeners = new Set<() => void>();

function set(patch: Partial<PlayerState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

function tick() {
  if (audio && !audio.paused) {
    set({ time: audio.currentTime });
    raf = requestAnimationFrame(tick);
  }
}

function release() {
  cancelAnimationFrame(raf);
  if (audio) {
    audio.pause();
    audio.onended = null;
  }
  if (url) URL.revokeObjectURL(url);
  audio = null;
  url = null;
}

async function load(mode: PlayMode, at: number, autoplay: boolean): Promise<void> {
  if (!loader) return;
  const id = state.id;
  set({ loading: true, mode });
  const track = await loader(mode);
  current = track;
  if (state.id !== id) return; // something else was started meanwhile
  if (!track) {
    set({ loading: false });
    return;
  }
  release();
  url = URL.createObjectURL(new Blob([encodeWav(track.samples, track.sampleRate)], { type: "audio/wav" }));
  const el = new Audio(url);
  audio = el;
  const duration = track.samples.length / track.sampleRate;
  el.currentTime = Math.min(at, Math.max(0, duration - 0.05));
  el.onended = () => {
    cancelAnimationFrame(raf);
    set({ playing: false, time: duration });
  };
  set({ duration, time: el.currentTime, loading: false });
  if (autoplay) {
    await el.play().catch(() => undefined);
    set({ playing: !el.paused });
    raf = requestAnimationFrame(tick);
  }
}

export const player = {
  /** Start playing `id` (or toggle pause if it is already loaded). `at` is a 0…1 position. */
  async open(
    id: string,
    meta: {
      label: string;
      color: string;
      mark?: [number, number] | null;
      canIsolate?: boolean;
      fileName?: string;
    },
    trackLoader: TrackLoader,
    at?: number,
  ): Promise<void> {
    if (state.id === id && at === undefined) {
      player.toggle();
      return;
    }
    if (state.id === id && at !== undefined) {
      player.seek(at);
      if (!state.playing) player.toggle();
      return;
    }
    release();
    loader = trackLoader;
    const canIsolate = meta.canIsolate ?? true;
    fileName = meta.fileName ?? meta.label.replace(/[^\w-]+/g, "_");
    const mode = canIsolate ? preferredMode : "recorded";
    state = {
      ...IDLE,
      id,
      label: meta.label,
      color: meta.color,
      mark: meta.mark ?? null,
      mode,
      canIsolate,
    };
    for (const l of listeners) l();
    await load(mode, 0, true);
    if (at !== undefined) player.seek(at);
  },
  toggle(): void {
    if (!audio) return;
    if (audio.paused) {
      if (audio.ended || audio.currentTime >= state.duration - 0.25) audio.currentTime = 0;
      void audio.play().then(() => {
        set({ playing: true });
        raf = requestAnimationFrame(tick);
      });
    } else {
      audio.pause();
      cancelAnimationFrame(raf);
      set({ playing: false, time: audio.currentTime });
    }
  },
  /** Jump to a 0…1 position. */
  seek(fraction: number): void {
    if (!audio || state.duration === 0) return;
    audio.currentTime = Math.max(0, Math.min(1, fraction)) * state.duration;
    set({ time: audio.currentTime });
  },
  /** Switch between the recording and the isolated version, keeping the position. */
  async setMode(mode: PlayMode): Promise<void> {
    preferredMode = mode;
    if (!state.id) {
      set({ mode });
      return;
    }
    if (mode === state.mode) return;
    await load(mode, state.time, state.playing);
  },
  /** Save what is loaded (current version, unlevelled) as a 32-bit float WAV. */
  download(): void {
    if (!current) return;
    const data = current.raw ?? current.samples;
    const href = URL.createObjectURL(new Blob([encodeWav(data, current.sampleRate)], { type: "audio/wav" }));
    const a = document.createElement("a");
    a.href = href;
    a.download = `${fileName}_${state.mode}.wav`;
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(href);
    }, 5000);
  },
  close(): void {
    release();
    loader = null;
    current = null;
    state = { ...IDLE, mode: preferredMode };
    for (const l of listeners) l();
  },
};

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function usePlayer(): PlayerState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => IDLE,
  );
}

export function formatClock(sec: number): string {
  const s = Math.max(0, sec);
  return `${Math.floor(s / 60)}:${Math.floor(s % 60)
    .toString()
    .padStart(2, "0")}`;
}
