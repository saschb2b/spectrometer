import { type Baseline } from "@/dsp/baseline";
import { type CalibrationData, splOffset } from "@/dsp/calibration";
import { DemoScene } from "@/dsp/demoScene";
import type { DetectorOutput, DetectorProfile, DetectorSettings, LiveDetection } from "@/dsp/detector";
import { LOG_GRID_SIZE } from "@/dsp/logGrid";
import { AnalysisPipeline } from "@/dsp/pipeline";
import type { TonalPeak } from "@/dsp/tonal";
import type { Weighting } from "@/dsp/units";
import { SpectrogramHistory } from "./history";

export type SourceKind = "mic" | "demo";

export interface StreamInfo {
  kind: SourceKind;
  sessionId: string;
  deviceId: string | null;
  deviceLabel: string;
  sampleRate: number;
  fftSize: number;
  hop: number;
  /** Wall-clock ms at stream time 0. */
  startedAt: number;
  /** Browser audio processing that could not be disabled (should be empty for measurements). */
  processingWarnings: string[];
}

export interface EngineTick {
  time: number;
  /** Weighted levels in display units (dB SPL if calibrated, else dBFS). */
  level: Record<Weighting, number>;
  /** Broadband weighted level difference to the baseline, if one exists. */
  deltaDb: Record<Weighting, number> | null;
  live: LiveDetection[];
  tonal: { freq: number; db: number }[];
  baselineProgress: number | null;
  recordingSec: number | null;
}

export interface EngineHandlers {
  onTick?: (tick: EngineTick) => void;
  onOutputs?: (outputs: DetectorOutput[], stream: StreamInfo) => void;
  onBaseline?: (baseline: Baseline, stream: StreamInfo) => void;
  onEnded?: (reason: string) => void;
  /** Audio around a detected event, delivered once its post-roll has been recorded. */
  onSnippet?: (event: { sessionId: string; t0: number }, snippet: Snippet) => void;
}

export interface Snippet {
  sampleRate: number;
  samples: Float32Array;
  start: number;
}

interface PendingSnippet {
  sessionId: string;
  t0: number;
  from: number;
  to: number;
}

const SNIPPET_PRE_SEC = 1.5;
const SNIPPET_POST_SEC = 1;
const SNIPPET_MAX_SEC = 10;

export interface EngineConfig {
  fftSize: number;
  calibration: CalibrationData | null;
  trimDb: number;
  detector: DetectorSettings;
  weighting: Weighting;
}

const TAP_WORKLET = `
class SpectroTap extends AudioWorkletProcessor {
  constructor() { super(); this.size = 1024; this.buf = new Float32Array(this.size); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      for (let i = 0; i < ch.length; i++) {
        this.buf[this.n++] = ch[i];
        if (this.n === this.size) { this.port.postMessage(this.buf, [this.buf.buffer]); this.buf = new Float32Array(this.size); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor("spectro-tap", SpectroTap);
`;

const RAW_SECONDS = 60;
const MAX_RECORD_SECONDS = 15 * 60;
const TICK_MS = 120;

/**
 * Owns the audio graph (microphone or demo synthesiser), the analysis pipeline and the display
 * history. Framework-agnostic: React talks to it through the store (src/state/store.ts).
 */
export class AudioEngine {
  readonly history = new SpectrogramHistory();
  handlers: EngineHandlers = {};
  stream: StreamInfo | null = null;
  pipeline: AnalysisPipeline | null = null;
  /** Baseline on the display grid in display units (for the spectrum chart and Δ view). */
  displayBaseline: Float32Array | null = null;
  displayOffset = 0;

  private config: EngineConfig;
  private profiles: DetectorProfile[] = [];
  private baseline: Baseline | null = null;
  private ctx: AudioContext | null = null;
  private media: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  private demoTimer: number | null = null;
  private readonly displayRow = new Float32Array(LOG_GRID_SIZE);
  private raw = new Float32Array(1);
  private rawWrite = 0;
  private rawCount = 0;
  private ingested = 0;
  private pendingSnippets: PendingSnippet[] = [];
  private recording: Float32Array[] | null = null;
  private recordingSamples = 0;
  private lastTick = 0;
  private lastLevel: Record<Weighting, number> = { A: -200, C: -200, Z: -200 };

  constructor(config: EngineConfig) {
    this.config = config;
  }

  get running(): boolean {
    return this.stream !== null;
  }

  configure(next: Partial<EngineConfig>): void {
    const prev = this.config;
    this.config = { ...prev, ...next };
    if (next.detector && this.pipeline) this.pipeline.detector.settings = this.config.detector;
    const rebuild =
      (next.fftSize !== undefined && next.fftSize !== prev.fftSize) ||
      (next.calibration !== undefined && next.calibration !== prev.calibration);
    if (rebuild && this.stream) this.buildPipeline(this.stream.sampleRate);
    else this.updateDisplayCalibration();
  }

  setProfiles(profiles: DetectorProfile[]): void {
    this.profiles = profiles;
    this.pipeline?.setProfiles(profiles);
  }

  setBaseline(baseline: Baseline | null): void {
    this.baseline = baseline;
    this.pipeline?.setBaseline(baseline);
    this.updateDisplayCalibration();
  }

  startBaseline(durationSec: number): void {
    this.pipeline?.startBaseline(durationSec);
  }

  cancelBaseline(): void {
    this.pipeline?.cancelBaseline();
  }

  // ── Sources ────────────────────────────────────────────────────────────────

  async startMic(deviceId: string | null): Promise<StreamInfo> {
    await this.stop();
    const constraints: MediaTrackConstraints = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 1 },
    };
    if (deviceId) constraints.deviceId = { exact: deviceId };
    let media = await navigator.mediaDevices.getUserMedia({ audio: constraints });

    // Prefer a measurement microphone automatically when the user has not picked one.
    if (!deviceId) {
      const inputs = await listInputs();
      const current = media.getAudioTracks()[0]?.getSettings().deviceId;
      const measurement = inputs.find((d) => /umik|measurement|earthworks|dayton|ecm8000/i.test(d.label));
      if (measurement && measurement.deviceId !== current) {
        media.getTracks().forEach((t) => {
          t.stop();
        });
        media = await navigator.mediaDevices.getUserMedia({
          audio: { ...constraints, deviceId: { exact: measurement.deviceId } },
        });
      }
    }

    const track = media.getAudioTracks()[0];
    const settings = track.getSettings();
    let ctx: AudioContext;
    try {
      ctx = new AudioContext(settings.sampleRate ? { sampleRate: settings.sampleRate } : {});
    } catch {
      ctx = new AudioContext();
    }
    const url = URL.createObjectURL(new Blob([TAP_WORKLET], { type: "text/javascript" }));
    try {
      await ctx.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const src = ctx.createMediaStreamSource(media);
    const node = new AudioWorkletNode(ctx, "spectro-tap", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: "explicit",
      channelInterpretation: "speakers",
    });
    const mute = ctx.createGain();
    mute.gain.value = 0;
    src.connect(node).connect(mute).connect(ctx.destination);
    node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      this.ingest(e.data);
    };
    await ctx.resume();

    const warnings: string[] = [];
    if (settings.echoCancellation) warnings.push("echo cancellation");
    if (settings.noiseSuppression) warnings.push("noise suppression");
    if (settings.autoGainControl) warnings.push("automatic gain control");

    track.addEventListener("ended", () => {
      void this.stop().then(() => this.handlers.onEnded?.("The microphone was disconnected."));
    });

    this.ctx = ctx;
    this.media = media;
    this.node = node;
    return this.begin({
      kind: "mic",
      deviceId: settings.deviceId ?? null,
      deviceLabel: track.label || "Microphone",
      sampleRate: ctx.sampleRate,
      processingWarnings: warnings,
    });
  }

  async startDemo(): Promise<StreamInfo> {
    await this.stop();
    const sampleRate = 48000;
    const scene = new DemoScene(sampleRate, Math.floor(Math.random() * 1e9));
    const info = this.begin({
      kind: "demo",
      deviceId: null,
      deviceLabel: "Demo apartment (synthetic)",
      sampleRate,
      processingWarnings: [],
    });
    const chunk = new Float32Array(1024);
    const t0 = performance.now();
    let produced = 0;
    this.demoTimer = window.setInterval(() => {
      let due = ((performance.now() - t0) / 1000) * sampleRate - produced;
      // After a long background pause skip ahead instead of computing minutes of audio at once.
      if (due > sampleRate * 3) {
        produced += due - sampleRate * 3;
        due = sampleRate * 3;
      }
      while (due >= chunk.length) {
        scene.render(chunk);
        this.ingest(chunk);
        produced += chunk.length;
        due -= chunk.length;
      }
    }, 25);
    return info;
  }

  async stop(): Promise<void> {
    if (this.demoTimer !== null) window.clearInterval(this.demoTimer);
    this.demoTimer = null;
    if (this.node) this.node.port.onmessage = null;
    this.node?.disconnect();
    this.node = null;
    this.media?.getTracks().forEach((t) => {
      t.stop();
    });
    this.media = null;
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== "closed") await ctx.close();
    this.stream = null;
    this.recording = null;
  }

  private begin(partial: Omit<StreamInfo, "sessionId" | "fftSize" | "hop" | "startedAt">): StreamInfo {
    this.buildPipeline(partial.sampleRate);
    const pipeline = this.pipeline!;
    this.stream = {
      ...partial,
      sessionId: Math.random().toString(36).slice(2, 10),
      fftSize: pipeline.fftSize,
      hop: pipeline.hop,
      startedAt: Date.now(),
    };
    this.raw = new Float32Array(partial.sampleRate * RAW_SECONDS);
    this.rawWrite = 0;
    this.rawCount = 0;
    this.ingested = 0;
    this.pendingSnippets = [];
    this.history.reset(pipeline.hop / partial.sampleRate);
    return this.stream;
  }

  private buildPipeline(sampleRate: number): void {
    const cfg = this.config;
    const pipeline = new AnalysisPipeline({
      sampleRate,
      fftSize: cfg.fftSize,
      calibrationPoints: cfg.calibration?.points ?? null,
      detector: cfg.detector,
    });
    pipeline.setProfiles(this.profiles);
    pipeline.setBaseline(this.baseline);
    this.pipeline = pipeline;
    if (this.stream) {
      this.stream = { ...this.stream, fftSize: pipeline.fftSize, hop: pipeline.hop };
      this.history.rowSec = pipeline.hop / sampleRate;
    }
    this.updateDisplayCalibration();
  }

  private updateDisplayCalibration(): void {
    this.displayOffset = splOffset(this.config.calibration, this.config.trimDb);
    const p = this.pipeline;
    if (!p || !this.baseline) {
      this.displayBaseline = null;
      return;
    }
    const out = new Float32Array(LOG_GRID_SIZE);
    for (let j = 0; j < LOG_GRID_SIZE; j++) {
      out[j] = this.baseline.gridDb[j] + p.gridCorrection[j] + this.displayOffset;
    }
    this.displayBaseline = out;
  }

  // ── Processing ─────────────────────────────────────────────────────────────

  private ingest(chunk: Float32Array): void {
    this.ingestChunk(chunk);
    this.flushSnippets();
  }

  private ingestChunk(chunk: Float32Array): void {
    const pipeline = this.pipeline;
    const stream = this.stream;
    if (!pipeline || !stream) return;
    // Raw ring for "save last N seconds".
    const raw = this.raw;
    for (let i = 0; i < chunk.length; i++) {
      raw[this.rawWrite] = chunk[i];
      this.rawWrite = (this.rawWrite + 1) % raw.length;
    }
    this.rawCount = Math.min(raw.length, this.rawCount + chunk.length);
    this.ingested += chunk.length;
    if (this.recording) {
      this.recording.push(Float32Array.from(chunk));
      this.recordingSamples += chunk.length;
      if (this.recordingSamples > MAX_RECORD_SECONDS * stream.sampleRate) this.recording.shift();
    }

    pipeline.push(chunk, (pf) => {
      const offset = this.displayOffset;
      const corr = pipeline.gridCorrection;
      for (let j = 0; j < LOG_GRID_SIZE; j++) this.displayRow[j] = pf.gridDb[j] + corr[j] + offset;
      const w = this.config.weighting;
      this.lastLevel = { A: pf.level.A + offset, C: pf.level.C + offset, Z: pf.level.Z + offset };
      this.history.push(this.displayRow, pf.frame.time, this.lastLevel[w]);

      if (pf.outputs.length > 0) {
        this.handlers.onOutputs?.(pf.outputs, stream);
        for (const o of pf.outputs) if (o.type === "occurrence") this.scheduleSnippet(stream, o.occurrence);
      }
      if (pf.baselineDone) {
        this.baseline = pf.baselineDone;
        this.updateDisplayCalibration();
        this.handlers.onBaseline?.(pf.baselineDone, stream);
      }

      const now = performance.now();
      if (now - this.lastTick >= TICK_MS || pf.baselineDone) {
        this.lastTick = now;
        this.emitTick(pf.frame.time, pf.tonal, pf.baselineProgress);
      }
    });
  }

  /** Short events: the whole event plus pre/post-roll. Long ones: their last ~9 s. */
  private scheduleSnippet(stream: StreamInfo, oc: { t0: number; t1: number }): void {
    const to = oc.t1 + SNIPPET_POST_SEC;
    const from = Math.max(oc.t0 - SNIPPET_PRE_SEC, to - SNIPPET_MAX_SEC);
    this.pendingSnippets.push({ sessionId: stream.sessionId, t0: oc.t0, from, to });
  }

  private flushSnippets(): void {
    const stream = this.stream;
    if (!stream || this.pendingSnippets.length === 0) return;
    const sr = stream.sampleRate;
    const now = this.ingested / sr;
    const ready = this.pendingSnippets.filter((p) => p.to <= now);
    if (ready.length === 0) return;
    this.pendingSnippets = this.pendingSnippets.filter((p) => p.to > now);
    const raw = this.raw;
    const oldest = this.ingested - this.rawCount;
    for (const p of ready) {
      const a = Math.max(oldest, Math.round(p.from * sr));
      const b = Math.min(this.ingested, Math.round(p.to * sr));
      if (b - a < sr * 0.1) continue;
      const samples = new Float32Array(b - a);
      for (let i = 0; i < samples.length; i++) samples[i] = raw[(a + i) % raw.length];
      this.handlers.onSnippet?.(
        { sessionId: p.sessionId, t0: p.t0 },
        { sampleRate: sr, samples, start: a / sr },
      );
    }
  }

  private emitTick(time: number, tonal: readonly TonalPeak[], baselineProgress: number | null): void {
    const p = this.pipeline;
    if (!p) return;
    const b = this.baseline;
    const level = this.lastLevel;
    const off = this.displayOffset;
    const binHz = p.analyzer.binHz;
    this.handlers.onTick?.({
      time,
      level,
      deltaDb: b
        ? { A: level.A - off - b.levelDb.A, C: level.C - off - b.levelDb.C, Z: level.Z - off - b.levelDb.Z }
        : null,
      live: p.detector.live,
      tonal: tonal.map((t) => ({
        freq: t.freq,
        db: t.db + (p.binCorrection[Math.round(t.freq / binHz)] ?? 0) + off,
      })),
      baselineProgress: p.baselineActive ? (baselineProgress ?? 0) : null,
      recordingSec: this.recording && this.stream ? this.recordingSamples / this.stream.sampleRate : null,
    });
  }

  // ── Recording ──────────────────────────────────────────────────────────────

  startRecording(): void {
    if (!this.stream) return;
    this.recording = [];
    this.recordingSamples = 0;
  }

  stopRecording(): { samples: Float32Array; sampleRate: number; endTime: number } | null {
    const rec = this.recording;
    const stream = this.stream;
    this.recording = null;
    if (!rec || !stream) return null;
    const total = rec.reduce((n, c) => n + c.length, 0);
    const samples = new Float32Array(total);
    let o = 0;
    for (const c of rec) {
      samples.set(c, o);
      o += c.length;
    }
    return { samples, sampleRate: stream.sampleRate, endTime: this.history.latestTime };
  }

  /** Copy of the last `seconds` of raw audio. */
  lastSeconds(seconds: number): { samples: Float32Array; sampleRate: number; endTime: number } | null {
    const stream = this.stream;
    if (!stream || this.rawCount === 0) return null;
    const n = Math.min(this.rawCount, Math.round(seconds * stream.sampleRate));
    const out = new Float32Array(n);
    const raw = this.raw;
    const start = (this.rawWrite - n + raw.length) % raw.length;
    for (let i = 0; i < n; i++) out[i] = raw[(start + i) % raw.length];
    return { samples: out, sampleRate: stream.sampleRate, endTime: this.history.latestTime };
  }
}

export async function listInputs(): Promise<MediaDeviceInfo[]> {
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter((d) => d.kind === "audioinput" && d.deviceId !== "");
}

let engine: AudioEngine | null = null;

export function getEngine(config?: EngineConfig): AudioEngine {
  if (!engine) {
    if (!config) throw new Error("Engine not initialised");
    engine = new AudioEngine(config);
  }
  return engine;
}

export function peekEngine(): AudioEngine | null {
  return engine;
}
