/**
 * Perceptually uniform colormaps as 256-entry RGBA lookup tables. Inferno/magma/viridis use the
 * polynomial fits by Matt Zucker; turbo uses Google's published polynomial approximation.
 */
export type ColormapName = "magma" | "inferno" | "viridis" | "turbo" | "mono";

export const COLORMAPS: { id: ColormapName; label: string }[] = [
  { id: "magma", label: "Magma" },
  { id: "inferno", label: "Inferno" },
  { id: "viridis", label: "Viridis" },
  { id: "turbo", label: "Turbo" },
  { id: "mono", label: "Graphite" },
];

type Vec3 = [number, number, number];
type Poly = [Vec3, Vec3, Vec3, Vec3, Vec3, Vec3, Vec3];

const POLYS: Record<"magma" | "inferno" | "viridis", Poly> = {
  inferno: [
    [0.0002189403691192265, 0.001651004631001012, -0.01948089843709184],
    [0.1065134194856116, 0.5639564367884091, 3.932712388889277],
    [11.60249308247187, -3.972853965665698, -15.9423941062914],
    [-41.70399613139459, 17.43639888205313, 44.35414519872813],
    [77.162935699427, -33.40235894210092, -81.80730925738993],
    [-71.31942824499214, 32.62606426397723, 73.20951985803202],
    [25.13112622477341, -12.24266895238567, -23.07032500287172],
  ],
  magma: [
    [-0.002136485053939582, -0.000749655052795221, -0.005386127855323933],
    [0.2516605407371642, 0.6775232436837668, 2.494026599312351],
    [8.353717279216625, -3.577719514958484, 0.3144679030132573],
    [-27.66873308576866, 14.26473078096533, -13.64921318813922],
    [52.17613981234068, -27.94360607168351, 12.94416944238394],
    [-50.76852536473588, 29.04658282127291, 4.23415299384598],
    [18.65570506591883, -11.48977351997711, -5.601961508734096],
  ],
  viridis: [
    [0.2777273272234177, 0.005407344544966578, 0.3340998053353061],
    [0.1050930431085774, 1.404613529898575, 1.384590162594685],
    [-0.3308618287255563, 0.214847559468213, 0.09509516302823659],
    [-4.634230498983486, -5.799100973351585, -19.33244095627987],
    [6.228269936347081, 14.17993336680509, 56.69055260068105],
    [4.776384997670288, -13.74514537774601, -65.35303263337234],
    [-5.435455855934631, 4.645852612178535, 26.3124352495832],
  ],
};

function evalPoly(p: Poly, t: number): Vec3 {
  const out: Vec3 = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    let v = p[6][c];
    for (let i = 5; i >= 0; i--) v = v * t + p[i][c];
    out[c] = v;
  }
  return out;
}

function turbo(x: number): Vec3 {
  const r = [0.13572138, 4.6153926, -42.66032258, 132.13108234, -152.94239396, 59.28637943];
  const g = [0.09140261, 2.19418839, 4.84296658, -14.18503333, 4.27729857, 2.82956604];
  const b = [0.1066733, 12.64194608, -60.58204836, 110.36276771, -89.90310912, 27.34824973];
  const powers = [1, x, x * x, x * x * x, x * x * x * x, x * x * x * x * x];
  const dot = (k: number[]) => k.reduce((s, v, i) => s + v * powers[i], 0);
  return [dot(r), dot(g), dot(b)];
}

const cache = new Map<ColormapName, Uint8Array>();

/** 256×4 RGBA bytes. Index 0 = quietest. */
export function colormapLut(name: ColormapName): Uint8Array {
  const hit = cache.get(name);
  if (hit) return hit;
  const lut = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let rgb: Vec3;
    if (name === "turbo") rgb = turbo(t);
    else if (name === "mono") {
      const v = 0.06 + 0.94 * Math.pow(t, 1.1);
      rgb = [v * 0.92, v * 0.96, v];
    } else rgb = evalPoly(POLYS[name], t);
    lut[i * 4] = Math.round(Math.min(1, Math.max(0, rgb[0])) * 255);
    lut[i * 4 + 1] = Math.round(Math.min(1, Math.max(0, rgb[1])) * 255);
    lut[i * 4 + 2] = Math.round(Math.min(1, Math.max(0, rgb[2])) * 255);
    lut[i * 4 + 3] = 255;
  }
  cache.set(name, lut);
  return lut;
}

export function colormapCss(name: ColormapName, stops = 12): string {
  const lut = colormapLut(name);
  const parts: string[] = [];
  for (let i = 0; i <= stops; i++) {
    const idx = Math.round((i / stops) * 255) * 4;
    parts.push(`rgb(${lut[idx]},${lut[idx + 1]},${lut[idx + 2]}) ${((i / stops) * 100).toFixed(1)}%`);
  }
  return `linear-gradient(to top, ${parts.join(", ")})`;
}
