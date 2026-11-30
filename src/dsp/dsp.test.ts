import { describe, expect, it } from "vitest";
import { FrameAnalyzer } from "./analyzer";
import { BAND_CENTERS, bandIndexForFreq } from "./bands";
import { calibrationAt, parseCalibration, splOffset } from "./calibration";
import { RealSpectrum, powerToDb } from "./fft";
import { findTonalPeaks } from "./tonal";
import { freqToNote, weightingDb } from "./units";
import { encodeWav } from "./wav";

const SR = 48000;

function sine(freq: number, amp: number, n: number, sr = SR): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = amp * Math.sin((2 * Math.PI * freq * i) / sr);
  return out;
}

describe("RealSpectrum", () => {
  it("reports a sine at its mean-square level (dBFS RMS) in the right bin", () => {
    const n = 8192;
    const fft = new RealSpectrum(n);
    const binHz = SR / n;
    const f = 100 * binHz; // bin-centred
    const out = new Float32Array(fft.bins);
    fft.power(sine(f, 0.5, n), 0, out);
    let peak = 0;
    for (let k = 1; k < out.length; k++) if (out[k] > out[peak]) peak = k;
    expect(peak).toBe(100);
    // amplitude 0.5 → RMS 0.3536 → -9.03 dB
    expect(powerToDb(out[peak])).toBeCloseTo(20 * Math.log10(0.5 / Math.SQRT2), 1);
    expect(fft.enbw).toBeCloseTo(1.5, 3);
  });
});

describe("FrameAnalyzer bands", () => {
  it("puts a sine's total power into its 1/12-octave band", () => {
    const an = new FrameAnalyzer({ sampleRate: SR, fftSize: 8192, hop: 1024 });
    let last: Float32Array | null = null;
    an.push(sine(1000, 0.5, 16384), (f) => {
      last = Float32Array.from(f.bandDb);
    });
    expect(last).not.toBeNull();
    const b = bandIndexForFreq(1000);
    expect(BAND_CENTERS[b]).toBeCloseTo(1000, 3);
    // Neighbouring bands share some leakage; the centre band should hold nearly all of it.
    expect(last![b]).toBeGreaterThan(-9.03 - 1.5);
    expect(last![b]).toBeLessThan(-9.03 + 0.5);
  });
});

describe("tonal peaks", () => {
  it("finds hum harmonics with sub-bin accuracy", () => {
    const n = 16384;
    const fft = new RealSpectrum(n);
    const sig = sine(49.3, 0.1, n);
    const h2 = sine(98.6, 0.05, n);
    const noise = new Float32Array(n);
    let seed = 1;
    for (let i = 0; i < n; i++) {
      seed = (seed * 16807) % 2147483647;
      noise[i] = (seed / 2147483647 - 0.5) * 0.002;
      sig[i] += h2[i] + noise[i];
    }
    const p = new Float32Array(fft.bins);
    fft.power(sig, 0, p);
    const db = Float32Array.from(p, powerToDb);
    const peaks = findTonalPeaks(db, { binHz: SR / n });
    const freqs = peaks.map((x) => x.freq);
    expect(freqs.some((f) => Math.abs(f - 49.3) < 0.5)).toBe(true);
    expect(freqs.some((f) => Math.abs(f - 98.6) < 0.5)).toBe(true);
  });
});

describe("calibration", () => {
  const file = `"Sens Factor =-0.837dB, AGain =18dB, SERNO: 7012345"
10.054\t-0.6618
100.0\t0.10
1000\t0.0
20000\t-1.2
`;
  it("parses UMIK-1 files", () => {
    const cal = parseCalibration(file, "7012345.txt");
    expect(cal.serial).toBe("7012345");
    expect(cal.sensFactor).toBeCloseTo(-0.837);
    expect(cal.aGain).toBe(18);
    expect(cal.points).toHaveLength(4);
    expect(calibrationAt(cal.points, 1000)).toBeCloseTo(0);
    expect(calibrationAt(cal.points, 5)).toBeCloseTo(-0.6618);
    expect(calibrationAt(cal.points, 4472)).toBeCloseTo(-0.6, 1); // log-midpoint 1k–20k
    expect(splOffset(cal, 0)).toBeCloseTo(124.837);
  });
  it("rejects garbage", () => {
    expect(() => parseCalibration("hello", "x.txt")).toThrow();
  });
});

describe("units", () => {
  it("A-weighting is 0 dB at 1 kHz and strongly negative at 50 Hz", () => {
    expect(weightingDb(1000, "A")).toBeCloseTo(0, 1);
    expect(weightingDb(50, "A")).toBeCloseTo(-30.2, 0);
    expect(weightingDb(1000, "C")).toBeCloseTo(0, 1);
  });
  it("names notes", () => {
    expect(freqToNote(440)).toEqual({ name: "A4", cents: 0 });
    expect(freqToNote(50).name).toBe("G1");
  });
});

describe("wav", () => {
  it("writes a float WAV header", () => {
    const buf = encodeWav(new Float32Array(10), 48000);
    const v = new DataView(buf);
    expect(buf.byteLength).toBe(84);
    expect(v.getUint16(20, true)).toBe(3);
    expect(v.getUint32(24, true)).toBe(48000);
  });
});
