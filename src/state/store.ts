"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import {
  type AudioEngine,
  type EngineTick,
  type SourceKind,
  type StreamInfo,
  getEngine,
} from "@/audio/engine";
import { DEFAULT_DETECTOR_SETTINGS, type DetectorOutput, type DetectorProfile } from "@/dsp/detector";
import { type WakeState, keepAwake, releaseAwake } from "@/lib/wakeLock";
import { deleteSnippets, saveSnippet } from "./snippets";
import type { Clip, Settings, SoundEvent, SoundProfile, View, Workspace } from "./types";
import { decodeSignature, encodeSignature } from "@/lib/sigCodec";
import { addToSource, betterSource, cosine, suggestName, topClasses } from "@/ml/autoLabel";
import type { Classification } from "@/ml/classifier";
import { queueClassification } from "@/ml/queue";

export const PROFILE_COLORS = [
  "#FF5C8A",
  "#F5B841",
  "#2DD4BF",
  "#A78BFA",
  "#60A5FA",
  "#FB923C",
  "#A3E635",
  "#F472B6",
  "#38BDF8",
  "#FACC15",
];

const MAX_EVENTS = 2000;
const SNIPPETS_PER_PROFILE = 12;
const SNIPPETS_TOTAL = 400;

export const DEFAULT_SETTINGS: Settings = {
  fftSize: 8192,
  colormap: "magma",
  freqScale: "log",
  freqMin: 20,
  spanSec: 30,
  dbMin: -110,
  dbMax: -20,
  deltaView: false,
  showBoxes: true,
  showGuides: false,
  guideHz: 50,
  weighting: "A",
  detector: DEFAULT_DETECTOR_SETTINGS,
  calibration: null,
  trimDb: 0,
  baselineSec: 10,
  deviceId: null,
  autoRange: true,
  autoClassify: true,
  autoName: true,
};

const emptyWorkspace = (): Workspace => ({ baseline: null, profiles: [], events: [], unknownCounter: 0 });

export type Status = "idle" | "starting" | "running" | "error";

interface State {
  settings: Settings;
  workspaces: Record<SourceKind, Workspace>;
  activeKind: SourceKind;
  status: Status;
  error: string | null;
  stream: StreamInfo | null;
  tick: EngineTick | null;
  /** Live view follows the newest data; otherwise the view is frozen at `viewEnd` (stream s). */
  live: boolean;
  viewEnd: number;
  clips: Clip[];
  settingsOpen: boolean;
  selectedProfileId: string | null;
  highlightEventId: string | null;
  /** Source whose frequency footprint is isolated in the spectrogram. */
  isolateId: string | null;
  /** Screen wake lock while listening (overnight monitoring). */
  wake: WakeState;
  view: View;
  /** Source open in the Lab (null = library overview). */
  labProfileId: string | null;
}

interface Actions {
  setSettings: (patch: Partial<Settings>) => void;
  start: (kind: SourceKind, deviceId?: string | null) => Promise<void>;
  stop: () => Promise<void>;
  captureBaseline: () => void;
  cancelBaseline: () => void;
  clearBaseline: () => void;
  toggleRecording: () => void;
  saveLastSeconds: (seconds: number) => void;
  deleteClip: (id: string) => void;
  updateProfile: (id: string, patch: Partial<SoundProfile>) => void;
  deleteProfile: (id: string) => void;
  mergeProfile: (fromId: string, intoId: string) => void;
  clearHistory: () => void;
  /** Forget every learned source and its events (keeps the baseline). */
  forgetSources: () => void;
  setView: (view: View) => void;
  openInLab: (profileId: string | null) => void;
  /** Reassign an event to another source, or to a new unnamed source (`null`). */
  moveEvent: (eventId: string, toProfileId: string | null) => void;
  removeEvent: (eventId: string) => void;
  verifyEvent: (eventId: string, verified: boolean) => void;
  applyClassification: (eventId: string, result: Classification, labels: readonly string[]) => void;
  /** Classify every kept clip that has not been classified yet. */
  classifyPending: () => void;
  goLive: () => void;
  freezeAt: (time: number) => void;
  focusEvent: (event: SoundEvent) => void;
  setSettingsOpen: (open: boolean) => void;
  selectProfile: (id: string | null) => void;
  setIsolate: (id: string | null) => void;
  importWorkspace: (ws: Workspace) => void;
}

export type Store = State & Actions;

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export function toDetectorProfiles(profiles: SoundProfile[]): DetectorProfile[] {
  return profiles.map((p) => ({
    id: p.id,
    signature: p.signature,
    tonal: p.tonal,
    learn: p.learn,
    kind: p.kind,
    durationSec: p.durationSec,
  }));
}

/** Keep snippets only for the newest events per source; returns the events and ids to delete. */
function pruneSnippets(events: SoundEvent[]): { events: SoundEvent[]; drop: string[] } {
  const perProfile = new Map<string, number>();
  let total = 0;
  const drop: string[] = [];
  const next = events.map((e) => {
    if (!e.snippetId) return e;
    const n = (perProfile.get(e.profileId) ?? 0) + 1;
    perProfile.set(e.profileId, n);
    total++;
    if (n <= SNIPPETS_PER_PROFILE && total <= SNIPPETS_TOTAL) return e;
    drop.push(e.snippetId);
    return { ...e, snippetId: undefined };
  });
  return drop.length > 0 ? { events: next, drop } : { events, drop };
}

function snippetIds(events: SoundEvent[]): string[] {
  return events.flatMap((e) => (e.snippetId ? [e.snippetId] : []));
}

/** Workspaces saved before short-event support have no profile kind. */
function migrateWorkspace(ws: Workspace): Workspace {
  return {
    ...ws,
    profiles: ws.profiles.map((p) => ({
      ...p,
      kind: (p.kind as SoundProfile["kind"] | undefined) ?? "sustained",
    })),
  };
}

let engineRef: AudioEngine | null = null;

export const useStore = create<Store>()(
  persist(
    (set, get) => {
      const patchWs = (fn: (w: Workspace) => Workspace) => {
        const kind = get().activeKind;
        set((s) => ({ workspaces: { ...s.workspaces, [kind]: fn(s.workspaces[kind]) } }));
      };

      const engine = (): AudioEngine => {
        if (engineRef) return engineRef;
        const s = get().settings;
        engineRef = getEngine({
          fftSize: s.fftSize,
          calibration: s.calibration,
          trimDb: s.trimDb,
          detector: s.detector,
          weighting: s.weighting,
        });
        engineRef.handlers = {
          onTick: (tick) => {
            set({ tick });
          },
          onOutputs: (outputs, stream) => {
            handleOutputs(outputs, stream);
          },
          onBaseline: (baseline) => {
            patchWs((w) => ({ ...w, baseline }));
          },
          onEnded: (reason) => {
            set({ status: "error", error: reason, stream: null, tick: null, live: true });
            void releaseAwake();
          },
          onSnippet: (key, snippet) => {
            const kind = get().activeKind;
            const ws = get().workspaces[kind];
            const ev = ws.events.find((e) => e.sessionId === key.sessionId && e.t0 === key.t0);
            if (!ev) return;
            if (ws.profiles.find((p) => p.id === ev.profileId)?.muted) return;
            void saveSnippet(ev.id, snippet, kind === "mic");
            // The demo's synthetic sounds are outside what the model knows; only real recordings get labels.
            if (kind === "mic" && get().settings.autoClassify) queueClassification(ev.id);
            patchWs((w) => {
              const withSnippet = w.events.map((e) => (e.id === ev.id ? { ...e, snippetId: ev.id } : e));
              const { events, drop } = pruneSnippets(withSnippet);
              void deleteSnippets(drop);
              return { ...w, events };
            });
          },
        };
        return engineRef;
      };

      const handleOutputs = (outputs: DetectorOutput[], stream: StreamInfo) => {
        patchWs((w) => {
          let profiles = w.profiles;
          let events = w.events;
          let counter = w.unknownCounter;
          for (const o of outputs) {
            if (o.type === "new-profile") {
              counter++;
              profiles = [
                ...profiles,
                {
                  id: o.profile.id,
                  name: `Unknown ${counter}`,
                  named: false,
                  color: PROFILE_COLORS[(profiles.length + 2) % PROFILE_COLORS.length],
                  signature: o.profile.signature,
                  tonal: o.profile.tonal,
                  learn: true,
                  kind: o.profile.kind ?? "sustained",
                  durationSec: o.profile.durationSec,
                  muted: false,
                  createdAt: Date.now(),
                  occurrences: 0,
                  totalSec: 0,
                  lastSeen: Date.now(),
                  peakExcessDb: 0,
                  freqLo: 0,
                  freqHi: 0,
                },
              ];
            } else if (o.type === "profile-learned") {
              profiles = profiles.map((p) =>
                p.id === o.id
                  ? {
                      ...p,
                      signature: o.signature,
                      tonal: o.tonal,
                      durationSec: o.durationSec ?? p.durationSec,
                    }
                  : p,
              );
            } else {
              const oc = o.occurrence;
              const ev: SoundEvent = {
                id: newId(),
                profileId: oc.profileId,
                sessionId: stream.sessionId,
                t0: oc.t0,
                t1: oc.t1,
                start: stream.startedAt + oc.t0 * 1000,
                end: stream.startedAt + oc.t1 * 1000,
                confidence: oc.confidence,
                peakExcessDb: oc.peakExcessDb,
                meanExcessDb: oc.meanExcessDb,
                freqLo: oc.freqLo,
                freqHi: oc.freqHi,
                tonal: oc.tonal,
                via: oc.via,
                sig: encodeSignature(oc.signature),
              };
              void deleteSnippets(snippetIds(events.slice(MAX_EVENTS - 1)));
              events = [ev, ...events].slice(0, MAX_EVENTS);
              profiles = profiles.map((p) =>
                p.id === oc.profileId
                  ? {
                      ...p,
                      occurrences: p.occurrences + 1,
                      totalSec: p.totalSec + (oc.t1 - oc.t0),
                      lastSeen: ev.end,
                      peakExcessDb: Math.max(p.peakExcessDb, oc.peakExcessDb),
                      freqLo: oc.freqLo,
                      freqHi: oc.freqHi,
                    }
                  : p,
              );
            }
          }
          return { ...w, profiles, events, unknownCounter: counter };
        });
      };

      return {
        settings: DEFAULT_SETTINGS,
        workspaces: { mic: emptyWorkspace(), demo: emptyWorkspace() },
        activeKind: "mic",
        status: "idle",
        error: null,
        stream: null,
        tick: null,
        live: true,
        viewEnd: 0,
        clips: [],
        settingsOpen: false,
        selectedProfileId: null,
        highlightEventId: null,
        isolateId: null,
        wake: "off",
        view: "live",
        labProfileId: null,

        setSettings: (patch) => {
          const settings = { ...get().settings, ...patch };
          set({ settings });
          engineRef?.configure({
            fftSize: settings.fftSize,
            calibration: settings.calibration,
            trimDb: settings.trimDb,
            detector: settings.detector,
            weighting: settings.weighting,
          });
        },

        start: async (kind, deviceId) => {
          const eng = engine();
          set({ status: "starting", error: null, activeKind: kind, live: true });
          if (kind === "demo") set((s) => ({ workspaces: { ...s.workspaces, demo: emptyWorkspace() } }));
          const w = get().workspaces[kind];
          eng.setProfiles(toDetectorProfiles(w.profiles));
          eng.setBaseline(w.baseline);
          try {
            const id = deviceId === undefined ? get().settings.deviceId : deviceId;
            const stream = kind === "demo" ? await eng.startDemo() : await eng.startMic(id);
            if (kind === "mic") set((s) => ({ settings: { ...s.settings, deviceId: id ?? null } }));
            set({ status: "running", stream });
            void keepAwake((wake) => {
              set({ wake });
            });
            // The demo starts with a few quiet seconds: use them as its baseline.
            if (kind === "demo") eng.startBaseline(5);
          } catch (err) {
            const message =
              err instanceof DOMException && err.name === "NotAllowedError"
                ? "Microphone access was blocked. Allow it in the browser's site settings and try again."
                : err instanceof DOMException && err.name === "NotFoundError"
                  ? "No microphone found. Connect your measurement mic and try again."
                  : err instanceof Error
                    ? err.message
                    : String(err);
            set({ status: "error", error: message, stream: null });
          }
        },

        stop: async () => {
          await engineRef?.stop();
          await releaseAwake();
          set({ status: "idle", stream: null, tick: null, live: true, wake: "off" });
        },

        captureBaseline: () => {
          engineRef?.startBaseline(get().settings.baselineSec);
        },
        cancelBaseline: () => {
          engineRef?.cancelBaseline();
        },
        clearBaseline: () => {
          patchWs((w) => ({ ...w, baseline: null }));
          engineRef?.setBaseline(null);
        },

        toggleRecording: () => {
          const eng = engineRef;
          const stream = get().stream;
          if (!eng || !stream) return;
          if (get().tick?.recordingSec == null) {
            eng.startRecording();
            return;
          }
          const rec = eng.stopRecording();
          if (!rec) return;
          const durationSec = rec.samples.length / rec.sampleRate;
          set((s) => ({
            clips: [
              {
                id: newId(),
                name: `Recording ${s.clips.length + 1}`,
                createdAt: Date.now(),
                durationSec,
                sampleRate: rec.sampleRate,
                samples: rec.samples,
                sessionId: stream.sessionId,
                t0: rec.endTime - durationSec,
                t1: rec.endTime,
              },
              ...s.clips,
            ],
          }));
        },

        saveLastSeconds: (seconds) => {
          const rec = engineRef?.lastSeconds(seconds);
          const stream = get().stream;
          if (!rec || !stream) return;
          const durationSec = rec.samples.length / rec.sampleRate;
          set((s) => ({
            clips: [
              {
                id: newId(),
                name: `Last ${Math.round(durationSec)} s`,
                createdAt: Date.now(),
                durationSec,
                sampleRate: rec.sampleRate,
                samples: rec.samples,
                sessionId: stream.sessionId,
                t0: rec.endTime - durationSec,
                t1: rec.endTime,
              },
              ...s.clips,
            ],
          }));
        },

        deleteClip: (id) => {
          set((s) => ({ clips: s.clips.filter((c) => c.id !== id) }));
        },

        updateProfile: (id, patch) => {
          // A name typed by the user always wins over the classifier's.
          const extra = patch.name !== undefined && patch.autoNamed === undefined ? { autoNamed: false } : {};
          patchWs((w) => ({
            ...w,
            profiles: w.profiles.map((p) => (p.id === id ? { ...p, ...patch, ...extra } : p)),
          }));
        },

        applyClassification: (eventId, result, labels) => {
          const settings = get().settings;
          patchWs((w) => {
            const ev = w.events.find((e) => e.id === eventId);
            if (!ev) return w;
            const current = w.profiles.find((p) => p.id === ev.profileId);
            if (!current) return w;
            const sameKind = w.profiles.filter((p) => p.kind === current.kind);
            const move = ev.verified ? null : betterSource(result.embedding, current.id, sameKind);
            const targetId = move ? move.id : current.id;
            const sim = move ? move.sim : current.ml ? cosine(result.embedding, current.ml.centroid) : null;
            const dur = (ev.end - ev.start) / 1000;
            const profiles = w.profiles.map((p) => {
              let q = p;
              if (move && p.id === current.id) {
                q = {
                  ...q,
                  occurrences: Math.max(0, q.occurrences - 1),
                  totalSec: Math.max(0, q.totalSec - dur),
                };
              }
              if (p.id === targetId) {
                q = { ...q, ml: addToSource(q.ml, result.probs, result.embedding) };
                if (move) {
                  q = {
                    ...q,
                    occurrences: q.occurrences + 1,
                    totalSec: q.totalSec + dur,
                    lastSeen: Math.max(q.lastSeen, ev.end),
                  };
                }
                const suggestion = settings.autoName && !q.named ? suggestName(q.ml, labels) : null;
                if (suggestion) {
                  q = {
                    ...q,
                    name: suggestion.name,
                    named: true,
                    autoNamed: true,
                    category: q.category ?? suggestion.category,
                  };
                }
              }
              return q;
            });
            const events = w.events.map((e) =>
              e.id === eventId
                ? {
                    ...e,
                    profileId: targetId,
                    ml: {
                      top: topClasses(result.probs, labels),
                      sim: sim === null ? null : Math.round(sim * 1000) / 1000,
                    },
                    autoMoved: move ? true : e.autoMoved,
                  }
                : e,
            );
            return { ...w, profiles, events };
          });
        },

        classifyPending: () => {
          if (get().activeKind !== "mic") return;
          const ws = get().workspaces.mic;
          for (const e of ws.events) if (e.snippetId && !e.ml) queueClassification(e.id);
        },

        deleteProfile: (id) => {
          void deleteSnippets(
            snippetIds(get().workspaces[get().activeKind].events.filter((e) => e.profileId === id)),
          );
          patchWs((w) => ({
            ...w,
            profiles: w.profiles.filter((p) => p.id !== id),
            events: w.events.filter((e) => e.profileId !== id),
          }));
          set((s) => ({
            selectedProfileId: null,
            isolateId: s.isolateId === id ? null : s.isolateId,
            labProfileId: s.labProfileId === id ? null : s.labProfileId,
          }));
        },

        mergeProfile: (fromId, intoId) => {
          patchWs((w) => {
            const from = w.profiles.find((p) => p.id === fromId);
            const into = w.profiles.find((p) => p.id === intoId);
            if (!from || !into) return w;
            const total = from.occurrences + into.occurrences || 1;
            const wf = from.occurrences / total;
            const merged: SoundProfile = {
              ...into,
              signature: into.signature.map((v, i) => {
                const m = v * (1 - wf) + (from.signature[i] ?? 0) * wf;
                return m >= 3 ? Math.round(m * 10) / 10 : 0;
              }),
              tonal: [...new Set([...into.tonal, ...from.tonal])].sort((a, b) => a - b).slice(0, 8),
              occurrences: into.occurrences + from.occurrences,
              totalSec: into.totalSec + from.totalSec,
              lastSeen: Math.max(into.lastSeen, from.lastSeen),
              peakExcessDb: Math.max(into.peakExcessDb, from.peakExcessDb),
            };
            return {
              ...w,
              profiles: w.profiles.filter((p) => p.id !== fromId).map((p) => (p.id === intoId ? merged : p)),
              events: w.events.map((e) => (e.profileId === fromId ? { ...e, profileId: intoId } : e)),
            };
          });
          set((s) => ({
            selectedProfileId: s.view === "live" ? intoId : null,
            labProfileId: s.labProfileId === fromId ? intoId : s.labProfileId,
          }));
        },

        clearHistory: () => {
          void deleteSnippets(snippetIds(get().workspaces[get().activeKind].events));
          patchWs((w) => ({
            ...w,
            events: [],
            profiles: w.profiles.map((p) => ({ ...p, occurrences: 0, totalSec: 0 })),
          }));
        },

        forgetSources: () => {
          void deleteSnippets(snippetIds(get().workspaces[get().activeKind].events));
          patchWs((w) => ({ ...w, profiles: [], events: [], unknownCounter: 0 }));
          set({ selectedProfileId: null, isolateId: null, highlightEventId: null });
        },

        setView: (view) => {
          set({ view });
          if (typeof window !== "undefined") {
            const hash = view === "lab" ? "#lab" : "";
            if (window.location.hash !== hash)
              history.replaceState(null, "", hash || window.location.pathname);
          }
        },
        openInLab: (profileId) => {
          set({ labProfileId: profileId, selectedProfileId: null });
          get().setView("lab");
        },
        moveEvent: (eventId, toProfileId) => {
          patchWs((w) => {
            const ev = w.events.find((e) => e.id === eventId);
            if (!ev || ev.profileId === toProfileId) return w;
            let profiles = w.profiles;
            let counter = w.unknownCounter;
            let target = toProfileId;
            const dur = (ev.end - ev.start) / 1000;
            if (target === null) {
              const from = profiles.find((p) => p.id === ev.profileId);
              counter++;
              target = newId();
              profiles = [
                ...profiles,
                {
                  id: target,
                  name: `Unknown ${counter}`,
                  named: false,
                  color: PROFILE_COLORS[(profiles.length + 2) % PROFILE_COLORS.length],
                  signature: ev.sig ? decodeSignature(ev.sig) : (from?.signature ?? []),
                  tonal: ev.tonal,
                  learn: true,
                  kind: from?.kind ?? "sustained",
                  durationSec: from?.kind === "short" ? dur : undefined,
                  muted: false,
                  createdAt: Date.now(),
                  occurrences: 0,
                  totalSec: 0,
                  lastSeen: ev.end,
                  peakExcessDb: 0,
                  freqLo: ev.freqLo,
                  freqHi: ev.freqHi,
                },
              ];
            }
            const to = target;
            profiles = profiles.map((p) => {
              if (p.id === ev.profileId) {
                return {
                  ...p,
                  occurrences: Math.max(0, p.occurrences - 1),
                  totalSec: Math.max(0, p.totalSec - dur),
                };
              }
              if (p.id === to) {
                return {
                  ...p,
                  occurrences: p.occurrences + 1,
                  totalSec: p.totalSec + dur,
                  lastSeen: Math.max(p.lastSeen, ev.end),
                  peakExcessDb: Math.max(p.peakExcessDb, ev.peakExcessDb),
                };
              }
              return p;
            });
            return {
              ...w,
              profiles,
              unknownCounter: counter,
              events: w.events.map((e) => (e.id === eventId ? { ...e, profileId: to, verified: true } : e)),
            };
          });
        },
        removeEvent: (eventId) => {
          patchWs((w) => {
            const ev = w.events.find((e) => e.id === eventId);
            if (!ev) return w;
            void deleteSnippets(ev.snippetId ? [ev.snippetId] : []);
            const dur = (ev.end - ev.start) / 1000;
            return {
              ...w,
              events: w.events.filter((e) => e.id !== eventId),
              profiles: w.profiles.map((p) =>
                p.id === ev.profileId
                  ? {
                      ...p,
                      occurrences: Math.max(0, p.occurrences - 1),
                      totalSec: Math.max(0, p.totalSec - dur),
                    }
                  : p,
              ),
            };
          });
        },
        verifyEvent: (eventId, verified) => {
          patchWs((w) => ({
            ...w,
            events: w.events.map((e) => (e.id === eventId ? { ...e, verified } : e)),
          }));
        },

        goLive: () => {
          set({ live: true, highlightEventId: null });
        },
        freezeAt: (time) => {
          set({ live: false, viewEnd: time });
        },
        focusEvent: (event) => {
          const s = get();
          const span = s.settings.spanSec;
          if (s.stream?.sessionId === event.sessionId) {
            const center = (event.t0 + event.t1) / 2;
            const end = Math.max(event.t1 + 2, center + span / 2);
            set({ live: false, viewEnd: end, highlightEventId: event.id });
          } else set({ highlightEventId: event.id });
        },
        setSettingsOpen: (open) => {
          set({ settingsOpen: open });
        },
        selectProfile: (id) => {
          set({ selectedProfileId: id });
        },
        setIsolate: (id) => {
          set({ isolateId: id });
        },
        importWorkspace: (imported) => {
          patchWs(() => migrateWorkspace(imported));
          engineRef?.setBaseline(imported.baseline);
        },
      };
    },
    {
      name: "spectrometer",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        settings: s.settings,
        workspaces: { mic: s.workspaces.mic, demo: emptyWorkspace() },
      }),
      merge: (persisted, current) => {
        const p = persisted as Partial<State> | undefined;
        return {
          ...current,
          settings: {
            ...current.settings,
            ...p?.settings,
            // Newer detector options get their defaults when older settings are loaded.
            detector: { ...current.settings.detector, ...p?.settings?.detector },
          },
          workspaces: {
            mic: migrateWorkspace(p?.workspaces?.mic ?? current.workspaces.mic),
            demo: emptyWorkspace(),
          },
        };
      },
    },
  ),
);

// Keep the detector's profile set in sync with the store (names/colors don't matter to it).
let lastProfiles: SoundProfile[] | null = null;
useStore.subscribe((s) => {
  const profiles = s.workspaces[s.activeKind].profiles;
  if (profiles === lastProfiles || !engineRef) return;
  lastProfiles = profiles;
  engineRef.setProfiles(toDetectorProfiles(profiles));
});

// Automation hook for e2e tests, screenshot scripts and coding agents (see AGENTS.md).
declare global {
  interface Window {
    spectrometer?: {
      store: typeof useStore;
      engine: () => AudioEngine | null;
      /** Runs the sound classifier on raw samples and returns the top labels (loads the model). */
      classify: (samples: Float32Array, sampleRate: number) => Promise<[string, number][]>;
      /** Queues one event's clip for classification, in any workspace (the demo is skipped otherwise). */
      classifyEvent: (eventId: string) => void;
    };
  }
}
if (typeof window !== "undefined") {
  window.spectrometer = {
    store: useStore,
    engine: () => engineRef,
    classify: async (samples, sampleRate) => {
      const m = await import("@/ml/classifier");
      const [r, labels] = await Promise.all([m.classify(samples, sampleRate), m.loadLabels()]);
      return topClasses(r.probs, labels, 5).map(([i, p]) => [labels[i], p]);
    },
    classifyEvent: queueClassification,
  };
}

export function useWorkspace(): Workspace {
  return useStore((s) => s.workspaces[s.activeKind]);
}

export function getEngineIfReady(): AudioEngine | null {
  return engineRef;
}
