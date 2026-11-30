/**
 * Deterministic synthetic "apartment at night" used by demo mode (and the detector tests):
 * quiet pink room noise, a fridge compressor cycling on/off, a technical room transformer hum
 * bleeding through the floor, and an occasional kettle-like whistle.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const dbToAmp = (db: number) => Math.pow(10, db / 20);

class Biquad {
  private b0 = 0;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  constructor(sampleRate: number, type: "bandpass" | "lowpass", f: number, q: number) {
    const w = (2 * Math.PI * f) / sampleRate;
    const alpha = Math.sin(w) / (2 * q);
    const cos = Math.cos(w);
    const a0 = 1 + alpha;
    if (type === "bandpass") {
      this.b0 = alpha / a0;
      this.b1 = 0;
      this.b2 = -alpha / a0;
    } else {
      this.b0 = (1 - cos) / 2 / a0;
      this.b1 = (1 - cos) / a0;
      this.b2 = (1 - cos) / 2 / a0;
    }
    this.a1 = (-2 * cos) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  step(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

interface Cycle {
  start: number;
  on: number;
  period: number;
  ramp: number;
}

function envelope(t: number, c: Cycle): number {
  if (t < c.start) return 0;
  const p = (t - c.start) % c.period;
  if (p > c.on) return 0;
  return Math.min(1, p / c.ramp, (c.on - p) / c.ramp);
}

export const DEMO_TIMELINE = {
  fridge: { start: 7, on: 22, period: 52, ramp: 0.6 } satisfies Cycle,
  techRoom: { start: 33, on: 15, period: 41, ramp: 1.5 } satisfies Cycle,
  kettle: { start: 62, on: 7, period: 97, ramp: 0.4 } satisfies Cycle,
};

export class DemoScene {
  readonly sampleRate: number;
  private t = 0;
  private readonly rand: () => number;
  private pink = [0, 0, 0, 0, 0, 0, 0];
  private readonly fanFilter: Biquad;
  private readonly fanFilter2: Biquad;
  private readonly rumbleFilter: Biquad;
  private readonly roomLowpass: Biquad;
  private phases = new Float64Array(16);

  constructor(sampleRate: number, seed = 7) {
    this.sampleRate = sampleRate;
    this.rand = mulberry32(seed);
    this.fanFilter = new Biquad(sampleRate, "bandpass", 620, 1.4);
    this.fanFilter2 = new Biquad(sampleRate, "bandpass", 620, 1.4);
    this.rumbleFilter = new Biquad(sampleRate, "bandpass", 38, 1.2);
    this.roomLowpass = new Biquad(sampleRate, "lowpass", 6000, 0.7);
  }

  get time(): number {
    return this.t;
  }

  private white(): number {
    return this.rand() * 2 - 1;
  }

  /** Paul Kellet's pink noise filter. */
  private pinkNoise(): number {
    const w = this.white();
    const b = this.pink;
    b[0] = 0.99886 * b[0] + w * 0.0555179;
    b[1] = 0.99332 * b[1] + w * 0.0750759;
    b[2] = 0.969 * b[2] + w * 0.153852;
    b[3] = 0.8665 * b[3] + w * 0.3104856;
    b[4] = 0.55 * b[4] + w * 0.5329522;
    b[5] = -0.7616 * b[5] - w * 0.016898;
    const out = b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + w * 0.5362;
    b[6] = w * 0.115926;
    return out * 0.11;
  }

  private tone(slot: number, f: number): number {
    this.phases[slot] = (this.phases[slot] + (2 * Math.PI * f) / this.sampleRate) % (2 * Math.PI);
    return Math.sin(this.phases[slot]);
  }

  render(out: Float32Array): void {
    const dt = 1 / this.sampleRate;
    const room = dbToAmp(-63);
    const selfNoise = dbToAmp(-84); // microphone/preamp self-noise (white)
    const fridgeAmp = dbToAmp(-36);
    const fanAmp = dbToAmp(-38);
    const humAmp = dbToAmp(-40);
    const rumbleAmp = dbToAmp(-30);
    const whistleAmp = dbToAmp(-44);
    for (let i = 0; i < out.length; i++) {
      const t = this.t;
      let s = this.roomLowpass.step(this.pinkNoise()) * room + this.white() * selfNoise;

      const ef = envelope(t, DEMO_TIMELINE.fridge);
      const fanNoise = this.fanFilter2.step(this.fanFilter.step(this.white()));
      if (ef > 0) {
        const f0 = 49.2 + 0.25 * Math.sin(t * 0.7);
        s +=
          ef *
          fridgeAmp *
          (this.tone(0, f0) +
            0.55 * this.tone(1, 2 * f0) +
            0.35 * this.tone(2, 3 * f0) +
            0.22 * this.tone(3, 4 * f0) +
            0.12 * this.tone(4, 6 * f0));
        s += ef * fanAmp * fanNoise;
      }

      const eh = envelope(t, DEMO_TIMELINE.techRoom);
      const rumble = this.rumbleFilter.step(this.white());
      if (eh > 0) {
        s += eh * humAmp * (this.tone(5, 100) + 0.45 * this.tone(6, 200) + 0.3 * this.tone(7, 300));
        s += eh * humAmp * 0.12 * this.tone(8, 1180 + 6 * Math.sin(t * 3.1));
        s += eh * rumbleAmp * rumble;
      }

      const ek = envelope(t, DEMO_TIMELINE.kettle);
      if (ek > 0) {
        const fk = 2650 + 60 * Math.sin(t * 2 * Math.PI * 5.5) + 40 * ((t % 97) - 62);
        s += ek * whistleAmp * (this.tone(9, fk) + 0.3 * this.tone(10, 2 * fk));
      }

      out[i] = s;
      this.t += dt;
    }
  }
}
