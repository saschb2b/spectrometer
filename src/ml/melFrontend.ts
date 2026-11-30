import { ComplexFFT } from "@/dsp/complexFft";

/**
 * Audio preprocessing for EfficientAT (MIT, F. Schmid): 32 kHz mono → pre-emphasis → STFT (n_fft
 * 1024, Hann 800, hop 320, centred with reflect padding) → power → 128 kaldi mel bands (0–15 kHz) →
 * log(x + 1e-5) → (x + 4.5) / 5. Mirrors `models/preprocess.py` (AugmentMelSTFT, eval mode); the
 * filter bank is the exported `mel-basis.bin`. Pure: runs in the browser and in tests.
 */
export const MODEL_SR = 32000;
export const N_MELS = 128;
const N_FFT = 1024;
const WIN = 800;
const HOP = 320;
export const N_BINS = N_FFT / 2 + 1;

/** Windowed-sinc resampler (Blackman window, cutoff at 0.95 × the lower Nyquist). */
export function resample(x: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return x;
  const ratio = to / from;
  const outLen = Math.floor(x.length * ratio);
  const out = new Float32Array(outLen);
  const cutoff = 0.95 * Math.min(1, ratio); // relative to the input Nyquist
  const half = 24;
  const width = half / cutoff;
  for (let i = 0; i < outLen; i++) {
    const center = i / ratio;
    const a = Math.max(0, Math.ceil(center - width));
    const b = Math.min(x.length - 1, Math.floor(center + width));
    let acc = 0;
    let norm = 0;
    for (let j = a; j <= b; j++) {
      const t = j - center;
      const u = t / width; // −1…1
      const w = 0.42 + 0.5 * Math.cos(Math.PI * u) + 0.08 * Math.cos(2 * Math.PI * u);
      const arg = Math.PI * cutoff * t;
      const sinc = arg === 0 ? 1 : Math.sin(arg) / arg;
      const k = w * sinc * cutoff;
      acc += x[j] * k;
      norm += k;
    }
    out[i] = norm !== 0 ? acc / norm : 0;
  }
  return out;
}

const hannSym = (() => {
  // torch.hann_window(800, periodic=False), centred inside n_fft (112 zeros each side).
  const w = new Float64Array(N_FFT);
  const off = (N_FFT - WIN) / 2;
  for (let i = 0; i < WIN; i++) w[off + i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1));
  return w;
})();

/** Log-mel spectrogram, shape [N_MELS][frames] flattened row-major (mel-major). */
export function logMel(
  wave32k: Float32Array,
  melBasis: Float32Array,
): { data: Float32Array; frames: number } {
  // Pre-emphasis as conv1d with kernel [-0.97, 1] (cross-correlation): y[t] = x[t+1] − 0.97·x[t].
  const n = wave32k.length - 1;
  if (n < 2) return { data: new Float32Array(0), frames: 0 };
  const y = new Float64Array(n);
  for (let t = 0; t < n; t++) y[t] = wave32k[t + 1] - 0.97 * wave32k[t];
  // centre=True: reflect-pad by n_fft/2 on both sides.
  const pad = N_FFT / 2;
  const padded = new Float64Array(n + 2 * pad);
  for (let i = 0; i < padded.length; i++) {
    let j = i - pad;
    if (j < 0) j = -j;
    if (j >= n) j = 2 * (n - 1) - j;
    padded[i] = y[Math.max(0, Math.min(n - 1, j))];
  }
  const frames = 1 + Math.floor((padded.length - N_FFT) / HOP);
  const fft = new ComplexFFT(N_FFT);
  const re = new Float64Array(N_FFT);
  const im = new Float64Array(N_FFT);
  const power = new Float64Array(N_BINS);
  const out = new Float32Array(N_MELS * frames);
  for (let f = 0; f < frames; f++) {
    const s = f * HOP;
    for (let i = 0; i < N_FFT; i++) {
      re[i] = padded[s + i] * hannSym[i];
      im[i] = 0;
    }
    fft.transform(re, im, false);
    for (let k = 0; k < N_BINS; k++) power[k] = re[k] * re[k] + im[k] * im[k];
    for (let m = 0; m < N_MELS; m++) {
      let acc = 0;
      const row = m * N_BINS;
      for (let k = 0; k < N_BINS; k++) acc += melBasis[row + k] * power[k];
      out[m * frames + f] = (Math.log(acc + 1e-5) + 4.5) / 5;
    }
  }
  return { data: out, frames };
}
