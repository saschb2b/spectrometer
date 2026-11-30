import { BAND_CENTERS } from "@/dsp/bands";
import { encodeWav } from "@/dsp/wav";
import { describeSource, sourceStats, typicality } from "@/components/lab/summary";
import { eventClipInfo, eventTrack } from "@/lib/eventAudio";
import { topClasses } from "@/ml/autoLabel";
import { loadLabels, modelState } from "@/ml/classifier";
import { pendingClassifications, queueClassification } from "@/ml/queue";
import { useStore } from "@/state/store";
import type { SoundEvent, SoundProfile, Workspace } from "@/state/types";

/**
 * Agent bridge: lets a local coding agent read this session through the MCP server in `mcp/`.
 *
 * The page connects OUT to ws://127.0.0.1:47913 (nothing listens in the browser). The server sends
 * `{ id, method, params }`, the page answers `{ id, result }` or `{ id, error }`. Read-only except
 * `classify`, which only adds model labels. Off on the public site unless switched on in the settings.
 */
export const BRIDGE_PORT = 47913;
export const BRIDGE_URL = `ws://127.0.0.1:${String(BRIDGE_PORT)}`;

export type BridgeState = "off" | "waiting" | "connected";

type Params = Record<string, unknown>;
type Method = (params: Params) => unknown;

const r1 = (v: number) => Math.round(v * 10) / 10;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const iso = (ms: number) => new Date(ms).toISOString();

function workspace(): Workspace {
  const s = useStore.getState();
  return s.workspaces[s.activeKind];
}

async function labelsOrNull(): Promise<string[] | null> {
  try {
    return await loadLabels();
  } catch {
    return null;
  }
}

function sounds(top: readonly [number, number][] | undefined, labels: string[] | null) {
  if (!top || !labels) return undefined;
  return top.map(([i, p]) => ({ label: labels[i], p: r3(p) }));
}

function sourceRow(p: SoundProfile, ws: Workspace, labels: string[] | null) {
  const events = ws.events.filter((e) => e.profileId === p.id);
  return {
    id: p.id,
    name: p.name,
    named: p.named,
    autoNamed: p.autoNamed ?? false,
    kind: p.kind,
    category: p.category ?? null,
    muted: p.muted,
    occurrences: p.occurrences,
    totalSec: r1(p.totalSec),
    durationSec: p.durationSec !== undefined ? r1(p.durationSec) : null,
    peakExcessDb: r1(p.peakExcessDb),
    freqHz: [Math.round(p.freqLo), Math.round(p.freqHi)],
    tonalHz: p.tonal.map(r1),
    lastSeen: iso(p.lastSeen),
    summary: describeSource(p, sourceStats(events)),
    model: p.ml
      ? { clips: p.ml.n, soundsLike: sounds(labels ? topClasses(p.ml.meanProbs, labels, 5) : [], labels) }
      : null,
    clipsKept: events.filter((e) => e.snippetId).length,
  };
}

function eventRow(e: SoundEvent, ws: Workspace, labels: string[] | null) {
  const p = ws.profiles.find((q) => q.id === e.profileId);
  const t = p ? typicality(p, e) : null;
  return {
    id: e.id,
    source: p?.name ?? null,
    sourceId: e.profileId,
    start: iso(e.start),
    durationSec: r1((e.end - e.start) / 1000),
    peakExcessDb: r1(e.peakExcessDb),
    meanExcessDb: r1(e.meanExcessDb),
    freqHz: [Math.round(e.freqLo), Math.round(e.freqHi)],
    tonalHz: e.tonal.map(r1),
    via: e.via,
    confidence: r3(e.confidence),
    verified: e.verified ?? false,
    autoMoved: e.autoMoved ?? false,
    typicality: t === null ? null : r3(t),
    hasClip: Boolean(e.snippetId),
    model: e.ml ? { soundsLike: sounds(e.ml.top, labels), similarityToSource: e.ml.sim } : null,
  };
}

const methods: Record<string, Method> = {
  status: () => {
    const s = useStore.getState();
    const ws = workspace();
    const names = new Map(ws.profiles.map((p) => [p.id, p.name]));
    const tick = s.tick;
    return {
      workspace: s.activeKind,
      status: s.status,
      error: s.error,
      stream: s.stream
        ? {
            device: s.stream.deviceLabel,
            sampleRate: s.stream.sampleRate,
            fftSize: s.stream.fftSize,
            startedAt: iso(s.stream.startedAt),
            processingWarnings: s.stream.processingWarnings,
          }
        : null,
      units: s.settings.calibration ? "dB SPL (calibrated)" : "dBFS (uncalibrated)",
      baseline: ws.baseline
        ? {
            capturedAt: iso(ws.baseline.createdAt),
            durationSec: r1(ws.baseline.durationSec),
            // Calibration curve applied, no SPL offset (dBFS-like).
            levelDb: { A: r1(ws.baseline.levelDb.A), Z: r1(ws.baseline.levelDb.Z) },
          }
        : null,
      now: tick
        ? {
            streamTimeSec: r1(tick.time),
            level: { A: r1(tick.level.A), C: r1(tick.level.C), Z: r1(tick.level.Z) },
            overBaselineDb: tick.deltaDb ? { A: r1(tick.deltaDb.A), Z: r1(tick.deltaDb.Z) } : null,
            hearing: tick.live.map((d) => ({
              source: d.profileId ? (names.get(d.profileId) ?? d.profileId) : "unknown",
              sinceSec: r1(tick.time - d.t0),
              confidence: r3(d.confidence),
              peakExcessDb: r1(d.peakExcessDb),
              freqHz: [Math.round(d.freqLo), Math.round(d.freqHi)],
              tonalHz: d.tonal.map(r1),
            })),
            strongestTonesHz: tick.tonal.slice(0, 6).map((t) => ({ hz: r1(t.freq), db: r1(t.db) })),
          }
        : null,
      counts: {
        sources: ws.profiles.length,
        events: ws.events.length,
        clipsKept: ws.events.filter((e) => e.snippetId).length,
        classified: ws.events.filter((e) => e.ml).length,
      },
      model: { state: modelState(), pending: pendingClassifications() },
      settings: {
        detector: s.settings.detector,
        autoClassify: s.settings.autoClassify,
        autoName: s.settings.autoName,
        weighting: s.settings.weighting,
        fftSize: s.settings.fftSize,
      },
    };
  },

  sources: async () => {
    const ws = workspace();
    const labels = await labelsOrNull();
    return ws.profiles.map((p) => sourceRow(p, ws, labels));
  },

  source: async (params) => {
    const ws = workspace();
    const p = ws.profiles.find((q) => q.id === params.id || q.name === params.id);
    if (!p) throw new Error(`no source ${String(params.id)}`);
    const labels = await labelsOrNull();
    return {
      ...sourceRow(p, ws, labels),
      notes: p.notes ?? null,
      learn: p.learn,
      // Mean excess over the quiet room per 1/12-octave band (dB), only bands that carry the sound.
      fingerprint: p.signature.flatMap((db, i) => (db > 0 ? [{ hz: r1(BAND_CENTERS[i]), db: r1(db) }] : [])),
      events: ws.events
        .filter((e) => e.profileId === p.id)
        .sort((a, b) => b.start - a.start)
        .map((e) => eventRow(e, ws, labels)),
    };
  },

  events: async (params) => {
    const ws = workspace();
    const labels = await labelsOrNull();
    const since = typeof params.since === "string" ? Date.parse(params.since) : null;
    const limit = typeof params.limit === "number" ? params.limit : 200;
    const source = typeof params.source === "string" ? params.source : null;
    const sourceId = source ? ws.profiles.find((p) => p.id === source || p.name === source)?.id : null;
    return ws.events
      .filter((e) => (since === null || e.start >= since) && (!sourceId || e.profileId === sourceId))
      .sort((a, b) => b.start - a.start)
      .slice(0, limit)
      .map((e) => eventRow(e, ws, labels));
  },

  /** The event's clip as a 32-bit float WAV (base64), recorded or isolated, unlevelled. */
  clip: async (params) => {
    const ws = workspace();
    const e = ws.events.find((x) => x.id === params.id);
    if (!e) throw new Error(`no event ${String(params.id)}`);
    const p = ws.profiles.find((q) => q.id === e.profileId);
    const mode = params.isolated === true ? "isolated" : "recorded";
    const track = await eventTrack(e, p, ws, mode);
    const raw = track?.raw;
    if (!track || !raw) throw new Error("this event has no clip");
    const info = await eventClipInfo(e);
    const wav = new Uint8Array(encodeWav(raw, track.sampleRate));
    let bin = "";
    for (let i = 0; i < wav.length; i += 0x8000) bin += String.fromCharCode(...wav.subarray(i, i + 0x8000));
    return {
      eventId: e.id,
      source: p?.name ?? null,
      mode,
      sampleRate: track.sampleRate,
      durationSec: r1(raw.length / track.sampleRate),
      eventWithinClipSec: info?.mark?.map(r1) ?? null,
      start: iso(e.start),
      wavBase64: btoa(bin),
    };
  },

  /** Classify clips that have none yet (or the given ones), in any workspace, and wait for it. */
  classify: async (params) => {
    const ws = workspace();
    const ids = Array.isArray(params.ids)
      ? params.ids.filter((x): x is string => typeof x === "string")
      : ws.events.filter((e) => e.snippetId && !e.ml).map((e) => e.id);
    for (const id of ids) queueClassification(id);
    const deadline = Date.now() + 120_000;
    while (pendingClassifications() > 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 300));
    }
    const labels = await labelsOrNull();
    const after = workspace();
    return after.events.filter((e) => ids.includes(e.id)).map((e) => eventRow(e, after, labels));
  },
};

/** Connects while enabled and reconnects (1 → 5 s) when the server is not running. */
export function startBridge(onState: (s: BridgeState) => void): () => void {
  let ws: WebSocket | null = null;
  let stopped = false;
  let delay = 1000;
  let timer: number | undefined;

  const connect = () => {
    if (stopped) return;
    onState("waiting");
    const sock = new WebSocket(BRIDGE_URL);
    ws = sock;
    sock.onopen = () => {
      delay = 1000;
      onState("connected");
      const s = useStore.getState();
      sock.send(
        JSON.stringify({
          hello: { app: "spectrometer", url: location.href, workspace: s.activeKind, status: s.status },
        }),
      );
    };
    sock.onmessage = (msg) => {
      void handle(sock, String(msg.data));
    };
    sock.onclose = () => {
      ws = null;
      if (stopped) return;
      onState("waiting");
      timer = window.setTimeout(connect, delay);
      delay = Math.min(5000, delay * 2);
    };
  };

  connect();
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    ws?.close();
    onState("off");
  };
}

async function handle(sock: WebSocket, data: string) {
  let req: { id?: unknown; method?: unknown; params?: unknown };
  try {
    req = JSON.parse(data) as typeof req;
  } catch {
    return;
  }
  const method = typeof req.method === "string" ? methods[req.method] : undefined;
  const reply = (body: object) => {
    if (sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify({ id: req.id, ...body }));
  };
  if (!method) {
    reply({ error: `unknown method ${String(req.method)}` });
    return;
  }
  try {
    reply({ result: await method((req.params ?? {}) as Params) });
  } catch (e) {
    reply({ error: e instanceof Error ? e.message : String(e) });
  }
}
