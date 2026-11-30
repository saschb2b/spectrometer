"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { tokens } from "@/app/theme";
import { BAND_CENTERS } from "@/dsp/bands";

const F_LO = 20;
const F_HI = 20000;
const TICKS = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export interface FingerprintSeries {
  color: string;
  values: readonly number[];
  label: string;
  /** Spread band (10th–90th percentile across occurrences). */
  lo?: readonly number[];
  hi?: readonly number[];
  dashed?: boolean;
}

/** Excess over baseline per 1/12-octave band, log frequency axis. SVG, scales with its container. */
export function FingerprintChart({
  series,
  tonal = [],
  height = 180,
}: {
  series: FingerprintSeries[];
  tonal?: readonly number[];
  height?: number;
}) {
  const W = 1000;
  const H = height;
  const pad = { l: 36, r: 8, t: 10, b: 22 };
  const pw = W - pad.l - pad.r;
  const ph = H - pad.t - pad.b;
  const idx = BAND_CENTERS.map((f, i) => [f, i] as const).filter(([f]) => f >= F_LO && f <= F_HI);
  const max = Math.max(12, ...series.flatMap((s) => idx.map(([, i]) => (s.hi ?? s.values)[i] ?? 0)));
  const top = Math.ceil(max / 10) * 10;
  const x = (f: number) => pad.l + (Math.log(f / F_LO) / Math.log(F_HI / F_LO)) * pw;
  const y = (v: number) => pad.t + (1 - Math.max(0, v) / top) * ph;
  const line = (vals: readonly number[]) =>
    idx.map(([f, i], k) => `${k ? "L" : "M"}${x(f).toFixed(1)},${y(vals[i] ?? 0).toFixed(1)}`).join("");
  const area = (lo: readonly number[], hi: readonly number[]) =>
    `${idx.map(([f, i], k) => `${k ? "L" : "M"}${x(f).toFixed(1)},${y(hi[i] ?? 0).toFixed(1)}`).join("")}${[
      ...idx,
    ]
      .reverse()
      .map(([f, i]) => `L${x(f).toFixed(1)},${y(lo[i] ?? 0).toFixed(1)}`)
      .join("")}Z`;

  return (
    <Box sx={{ position: "relative" }}>
      <Box
        component="svg"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        sx={{ width: "100%", height, display: "block" }}
      >
        {[0, top / 2, top].map((v) => (
          <g key={v}>
            <line
              x1={pad.l}
              x2={W - pad.r}
              y1={y(v)}
              y2={y(v)}
              stroke={tokens.border}
              vectorEffect="non-scaling-stroke"
            />
          </g>
        ))}
        {TICKS.map((f) => (
          <line
            key={f}
            x1={x(f)}
            x2={x(f)}
            y1={pad.t}
            y2={pad.t + ph}
            stroke={tokens.border}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {tonal.map((f) => (
          <line
            key={`t${f}`}
            x1={x(f)}
            x2={x(f)}
            y1={pad.t}
            y2={pad.t + ph}
            stroke={tokens.textFaint}
            strokeDasharray="3 4"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {series.map((s) =>
          s.lo && s.hi ? (
            <path key={`${s.label}-band`} d={area(s.lo, s.hi)} fill={s.color} opacity={0.16} />
          ) : null,
        )}
        {series.map((s) => (
          <path
            key={s.label}
            d={line(s.values)}
            fill="none"
            stroke={s.color}
            strokeWidth={1.75}
            strokeDasharray={s.dashed ? "6 5" : undefined}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </Box>
      <Box sx={{ position: "relative", height: 16, mx: `${(pad.l / W) * 100}%` }}>
        {TICKS.map((f) => (
          <Typography
            key={f}
            sx={{
              position: "absolute",
              left: `${((Math.log(f / F_LO) / Math.log(F_HI / F_LO)) * 100).toFixed(2)}%`,
              transform: "translateX(-50%)",
              fontSize: 10,
              fontFamily: tokens.mono,
              color: "text.disabled",
            }}
          >
            {f >= 1000 ? `${f / 1000}k` : f}
          </Typography>
        ))}
      </Box>
      <Typography
        sx={{
          position: "absolute",
          top: 2,
          left: 0,
          fontSize: 10,
          fontFamily: tokens.mono,
          color: "text.disabled",
          pointerEvents: "none",
        }}
      >
        +{top} dB
      </Typography>
    </Box>
  );
}
