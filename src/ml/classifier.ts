import { MODEL_SR, N_MELS, logMel, resample } from "./melFrontend";

/**
 * Local sound classifier: EfficientAT mn10 (AudioSet, 527 classes; MIT, F. Schmid) in ONNX Runtime
 * Web. Everything is served from this static site and runs in the browser; the model (~20 MB) is
 * fetched the first time it is needed and then comes from the browser cache.
 */
export interface Classification {
  /** Sigmoid probabilities per AudioSet class. */
  probs: Float32Array;
  /** How the sound "sounds" to the model, for grouping: see `soundVector`. */
  embedding: Float32Array;
}

interface Loaded {
  run: (data: Float32Array, frames: number) => Promise<Float32Array>;
  basis: Float32Array;
  labels: string[];
}

export type ModelState = "idle" | "loading" | "ready" | "failed";

const base = () => process.env.NEXT_PUBLIC_BASE_PATH ?? "";
let loading: Promise<Loaded> | null = null;
let state: ModelState = "idle";
const listeners = new Set<(s: ModelState) => void>();

function setState(s: ModelState) {
  state = s;
  for (const l of listeners) l(s);
}

export function modelState(): ModelState {
  return state;
}

export function onModelState(l: (s: ModelState) => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

async function get(url: string): Promise<Response> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${String(r.status)}`);
  return r;
}

let labelsPromise: Promise<string[]> | null = null;

/** The 527 AudioSet class names (small; does not load the model). */
export function loadLabels(): Promise<string[]> {
  labelsPromise ??= get(`${base()}/models/audioset-labels.json`)
    .then((r) => r.json() as Promise<string[]>)
    .catch((e: unknown) => {
      labelsPromise = null;
      throw e;
    });
  return labelsPromise;
}

async function load(): Promise<Loaded> {
  setState("loading");
  const ort = await import("onnxruntime-web/wasm");
  ort.env.wasm.wasmPaths = `${base()}/ort/`;
  // GitHub Pages cannot send the COOP/COEP headers threads need; one thread is plenty here.
  ort.env.wasm.numThreads = 1;
  const [model, basis, labels] = await Promise.all([
    get(`${base()}/models/efficientat-mn10.onnx`).then((r) => r.arrayBuffer()),
    get(`${base()}/models/mel-basis.bin`).then((r) => r.arrayBuffer()),
    loadLabels(),
  ]);
  const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ["wasm"] });
  return {
    basis: new Float32Array(basis),
    labels,
    run: async (data, frames) => {
      const out = await session.run({ mel: new ort.Tensor("float32", data, [1, 1, N_MELS, frames]) });
      return out.logits.data as Float32Array;
    },
  };
}

function model(): Promise<Loaded> {
  loading ??= load().then(
    (m) => {
      setState("ready");
      return m;
    },
    (e: unknown) => {
      loading = null;
      setState("failed");
      throw e;
    },
  );
  return loading;
}

/** AudioSet clips are 10 s; the network was trained on nothing else. */
export const MODEL_CLIP_SEC = 10;

/**
 * Resample to 32 kHz and repeat the clip up to 10 s. Shorter inputs push the network far outside its
 * training: below ~3 s it saturates (dozens of unrelated classes at 100 %, also in PyTorch), at
 * 10 s the same audio reads sensibly. Repeating beat zero-padding on real and synthetic clips
 * (whispering 47 % vs 13 %; `npm run classify:check`).
 */
export function toModelInput(samples: Float32Array, sampleRate: number): Float32Array {
  const wave = resample(samples, sampleRate, MODEL_SR);
  const target = MODEL_CLIP_SEC * MODEL_SR;
  if (wave.length >= target || wave.length === 0) return wave;
  const out = new Float32Array(target);
  for (let at = 0; at < target; at += wave.length) {
    out.set(wave.subarray(0, Math.min(wave.length, target - at)), at);
  }
  return out;
}

export async function classify(samples: Float32Array, sampleRate: number): Promise<Classification> {
  const m = await model();
  const { data, frames } = logMel(toModelInput(samples, sampleRate), m.basis);
  const logits = await m.run(data, frames);
  const probs = Float32Array.from(logits, (z) => 1 / (1 + Math.exp(-z)));
  return { probs, embedding: soundVector(logits) };
}

/**
 * The vector used to group sounds: class logits, centred and L2-normalised, so the cosine of two
 * vectors is their Pearson correlation. The network's own 960-d embedding is non-negative and
 * separates sounds poorly by cosine (≈ 0.9 between a hum and a knock); centred logits give ≈ 0.99
 * for the same sound, ≈ 0.8 for two different hums and ≈ 0.45 for a hum vs a knock
 * (`npm run classify:check`).
 */
export function soundVector(logits: ArrayLike<number>): Float32Array {
  let mean = 0;
  for (let i = 0; i < logits.length; i++) mean += logits[i];
  mean /= logits.length;
  const v = Float32Array.from({ length: logits.length }, (_, i) => logits[i] - mean);
  let norm = 0;
  for (const x of v) norm += x * x;
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= norm;
  return v;
}
