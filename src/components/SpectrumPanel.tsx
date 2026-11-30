"use client";

import { useEffect, useRef } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { tokens } from "@/app/theme";
import { LOG_GRID_SIZE, gridFreqAt, gridIndexOf } from "@/dsp/logGrid";
import { formatHz, formatHzShort, freqToNote } from "@/dsp/units";
import { fitCanvas, hexAlpha, startLoop } from "@/lib/canvas";
import { footprintMask } from "@/lib/isolate";
import { hover, spectrumUnit } from "@/lib/format";
import { freqTicks, freqToPos, posToFreq } from "@/lib/scales";
import { getEngineIfReady, useStore } from "@/state/store";
import { Panel } from "./Panel";

const PAD = { l: 44, r: 12, t: 10, b: 20 };

/**
 * Live spectrum against the baseline: the area where the room is louder than at rest is filled,
 * tonal peaks are labelled. In review mode (paused or hovering the spectrogram) it shows the
 * spectrum at that moment.
 */
export function SpectrumPanel() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const peakHold = useRef<Float32Array | null>(null);
  const unit = useStore((s) => spectrumUnit(s.settings));
  const hasBaseline = useStore((s) => s.workspaces[s.activeKind].baseline !== null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const smooth = new Float32Array(LOG_GRID_SIZE).fill(-200);
    let pointer: { x: number; y: number } | null = null;
    let lastVersion = -1;
    let mask: Float32Array | null = null;
    let maskSig: readonly number[] | null = null;

    const draw = () => {
      const fit = fitCanvas(canvas);
      if (!fit) return;
      const { ctx, w, h } = fit;
      const s = useStore.getState();
      const engine = getEngineIfReady();
      const set = s.settings;
      const r = { x: PAD.l, y: PAD.t, w: w - PAD.l - PAD.r, h: h - PAD.t - PAD.b };
      const fMin = set.freqMin;
      const fMax = s.stream ? s.stream.sampleRate / 2 : 24000;
      const dbLo = set.dbMin;
      const dbHi = set.dbMax + 10;
      const xOf = (f: number) => r.x + freqToPos(f, set.freqScale, fMin, fMax) * r.w;
      const yOf = (db: number) => r.y + (1 - (db - dbLo) / (dbHi - dbLo)) * r.h;

      // Grid.
      ctx.font = `10px ${tokens.mono}`;
      ctx.textBaseline = "top";
      ctx.textAlign = "center";
      for (const f of freqTicks(set.freqScale, fMin, fMax)) {
        const x = xOf(f);
        ctx.fillStyle = "rgba(255,255,255,0.05)";
        ctx.fillRect(Math.round(x), r.y, 1, r.h);
        ctx.fillStyle = tokens.textDim;
        ctx.fillText(formatHzShort(f), x, r.y + r.h + 6);
      }
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      const step = dbHi - dbLo > 80 ? 20 : 10;
      for (let db = Math.ceil(dbLo / step) * step; db <= dbHi; db += step) {
        const y = yOf(db);
        ctx.fillStyle = "rgba(255,255,255,0.05)";
        ctx.fillRect(r.x, Math.round(y), r.w, 1);
        ctx.fillStyle = tokens.textDim;
        ctx.fillText(`${db}`, r.x - 6, y);
      }
      if (!engine || !s.stream || engine.history.count === 0) return;

      // Isolated source: tint its frequency footprint.
      const iso = s.isolateId
        ? s.workspaces[s.activeKind].profiles.find((p) => p.id === s.isolateId)
        : undefined;
      if (iso) {
        if (iso.signature !== maskSig) {
          maskSig = iso.signature;
          mask = footprintMask(iso.signature, fMax);
        }
        ctx.fillStyle = hexAlpha(iso.color, 0.13);
        const cols = Math.round(r.w / 2);
        for (let i = 0; i < cols; i++) {
          const f = posToFreq(i / cols, set.freqScale, fMin, fMax);
          const j = Math.max(0, Math.min(LOG_GRID_SIZE - 1, Math.round(gridIndexOf(f, fMax))));
          if (mask && mask[j] > 0.5) ctx.fillRect(r.x + (i / cols) * r.w, r.y, r.w / cols + 0.5, r.h);
        }
      }

      const hist = engine.history;
      const reviewing = !s.live || (hover.from === "spectrogram" && hover.time !== null);
      let row: Float32Array;
      if (reviewing) {
        const t = hover.from === "spectrogram" && hover.time !== null ? hover.time : s.viewEnd;
        row = hist.row(hist.indexAt(t));
      } else {
        if (hist.version !== lastVersion) {
          lastVersion = hist.version;
          const latest = hist.row(hist.latestIndex);
          for (let j = 0; j < LOG_GRID_SIZE; j++) {
            const v = latest[j];
            smooth[j] = smooth[j] < -199 ? v : smooth[j] + 0.35 * (v - smooth[j]);
          }
          let ph = peakHold.current;
          if (!ph) {
            ph = Float32Array.from(smooth);
            peakHold.current = ph;
          }
          for (let j = 0; j < LOG_GRID_SIZE; j++) ph[j] = Math.max(ph[j] - 0.04, smooth[j]);
        }
        row = smooth;
      }

      // Visible grid range on the x axis.
      const j0 = Math.max(0, Math.floor(gridIndexOf(fMin, fMax)));
      const pts = Math.max(64, Math.min(LOG_GRID_SIZE, Math.round(r.w)));
      const sample = (arr: Float32Array, i: number) => {
        const f = posToFreq(i / (pts - 1), set.freqScale, fMin, fMax);
        const j = Math.max(j0, Math.min(LOG_GRID_SIZE - 1, gridIndexOf(f, fMax)));
        const a = Math.floor(j);
        const b = Math.min(LOG_GRID_SIZE - 1, a + 1);
        return { x: r.x + (i / (pts - 1)) * r.w, v: arr[a] + (arr[b] - arr[a]) * (j - a) };
      };

      ctx.save();
      ctx.beginPath();
      ctx.rect(r.x, r.y, r.w, r.h);
      ctx.clip();

      const base = engine.displayBaseline;
      if (base) {
        // Excess fill between baseline and live.
        const grad = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
        grad.addColorStop(0, "rgba(255,92,138,0.55)");
        grad.addColorStop(0.6, "rgba(139,124,255,0.35)");
        grad.addColorStop(1, "rgba(139,124,255,0.1)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        for (let i = 0; i < pts; i++) {
          const p = sample(row, i);
          const b = sample(base, i);
          const y = yOf(Math.max(p.v, b.v));
          if (i === 0) ctx.moveTo(p.x, y);
          else ctx.lineTo(p.x, y);
        }
        for (let i = pts - 1; i >= 0; i--) {
          const b = sample(base, i);
          ctx.lineTo(b.x, yOf(b.v));
        }
        ctx.closePath();
        ctx.fill();
        // Baseline ghost trace.
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = "rgba(203,213,225,0.55)";
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        for (let i = 0; i < pts; i++) {
          const b = sample(base, i);
          if (i === 0) ctx.moveTo(b.x, yOf(b.v));
          else ctx.lineTo(b.x, yOf(b.v));
        }
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        const grad = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
        grad.addColorStop(0, "rgba(139,124,255,0.35)");
        grad.addColorStop(1, "rgba(139,124,255,0.0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(r.x, r.y + r.h);
        for (let i = 0; i < pts; i++) {
          const p = sample(row, i);
          ctx.lineTo(p.x, yOf(p.v));
        }
        ctx.lineTo(r.x + r.w, r.y + r.h);
        ctx.closePath();
        ctx.fill();
      }

      // Peak hold.
      const ph = peakHold.current;
      if (ph && !reviewing) {
        ctx.strokeStyle = "rgba(245,184,65,0.45)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 0; i < pts; i++) {
          const p = sample(ph, i);
          if (i === 0) ctx.moveTo(p.x, yOf(p.v));
          else ctx.lineTo(p.x, yOf(p.v));
        }
        ctx.stroke();
      }

      // Live trace.
      ctx.strokeStyle = "#E6EAF2";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < pts; i++) {
        const p = sample(row, i);
        if (i === 0) ctx.moveTo(p.x, yOf(p.v));
        else ctx.lineTo(p.x, yOf(p.v));
      }
      ctx.stroke();
      ctx.restore();

      // Tonal peaks.
      if (!reviewing) {
        const peaks = [...(s.tick?.tonal ?? [])].sort((a, b) => b.db - a.db).slice(0, 5);
        ctx.font = `600 10px ${tokens.mono}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        for (const p of peaks) {
          if (p.freq < fMin || p.freq > fMax) continue;
          const x = xOf(p.freq);
          const j = Math.round(gridIndexOf(p.freq, fMax));
          const y = yOf(Math.max(row[j] ?? p.db, p.db));
          ctx.fillStyle = tokens.warn;
          ctx.beginPath();
          ctx.moveTo(x, y - 3);
          ctx.lineTo(x - 4, y - 10);
          ctx.lineTo(x + 4, y - 10);
          ctx.closePath();
          ctx.fill();
          ctx.fillText(
            formatHzShort(p.freq < 1000 ? Math.round(p.freq * 10) / 10 : p.freq),
            x,
            Math.max(r.y + 10, y - 12),
          );
        }
      }

      // Crosshair: own pointer, or the spectrogram's frequency.
      let fx: number | null = null;
      if (pointer && pointer.x >= r.x && pointer.x <= r.x + r.w) {
        fx = posToFreq((pointer.x - r.x) / r.w, set.freqScale, fMin, fMax);
        hover.freq = fx;
        hover.from = "spectrum";
      } else if (hover.from === "spectrogram" && hover.freq !== null) fx = hover.freq;
      if (fx !== null) {
        const x = xOf(fx);
        const j = Math.max(0, Math.min(LOG_GRID_SIZE - 1, Math.round(gridIndexOf(fx, fMax))));
        ctx.fillStyle = "rgba(255,255,255,0.4)";
        ctx.fillRect(Math.round(x), r.y, 1, r.h);
        const v = row[j];
        ctx.beginPath();
        ctx.arc(x, yOf(v), 3.5, 0, Math.PI * 2);
        ctx.fillStyle = "#fff";
        ctx.fill();
        const note = freqToNote(gridFreqAt(j, fMax));
        const text = `${formatHz(fx)} ${note.name}  ${v.toFixed(1)}${base ? `  Δ ${(v - base[j]).toFixed(1)}` : ""}`;
        ctx.font = `11px ${tokens.mono}`;
        const tw = ctx.measureText(text).width + 14;
        const bx = Math.min(Math.max(r.x, x - tw / 2), r.x + r.w - tw);
        ctx.fillStyle = "rgba(14,19,27,0.92)";
        ctx.beginPath();
        ctx.roundRect(bx, r.y, tw, 18, 5);
        ctx.fill();
        ctx.fillStyle = "#E6EAF2";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(text, bx + 7, r.y + 9.5);
      }
    };
    const stop = startLoop(draw);
    const onMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointer = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    const onLeave = () => {
      pointer = null;
      if (hover.from === "spectrum") {
        hover.freq = null;
        hover.from = null;
      }
    };
    canvas.addEventListener("mousemove", onMove);
    canvas.addEventListener("mouseleave", onLeave);
    return () => {
      stop();
      canvas.removeEventListener("mousemove", onMove);
      canvas.removeEventListener("mouseleave", onLeave);
    };
  }, []);

  return (
    <Panel
      title={
        <Typography variant="subtitle2" sx={{ display: "flex", gap: 1, alignItems: "baseline" }}>
          Spectrum
          <Typography
            component="span"
            variant="caption"
            sx={{ color: "text.disabled", fontFamily: tokens.mono }}
          >
            {unit}
          </Typography>
        </Typography>
      }
      actions={
        <Box sx={{ display: "flex", gap: 1.5, alignItems: "center" }}>
          <Legend color="#E6EAF2" label="Live" />
          <Legend color="rgba(245,184,65,0.8)" label="Peak hold" />
          {hasBaseline ? <Legend color="rgba(203,213,225,0.7)" label="Baseline" dashed /> : null}
          {hasBaseline ? <Legend color="#FF5C8A" label="Above baseline" fill /> : null}
          <Button
            size="small"
            color="inherit"
            sx={{ color: "text.secondary", minHeight: 24, fontSize: 12 }}
            onClick={() => {
              peakHold.current = null;
            }}
          >
            Reset peaks
          </Button>
        </Box>
      }
    >
      <Box
        component="canvas"
        ref={canvasRef}
        sx={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
      />
    </Panel>
  );
}

function Legend({
  color,
  label,
  dashed,
  fill,
}: {
  color: string;
  label: string;
  dashed?: boolean;
  fill?: boolean;
}) {
  return (
    <Box sx={{ display: { xs: "none", md: "flex" }, alignItems: "center", gap: 0.75 }}>
      <Box
        sx={{
          width: 14,
          height: fill ? 8 : 0,
          borderTop: fill ? "none" : `2px ${dashed ? "dashed" : "solid"} ${color}`,
          bgcolor: fill ? color : "transparent",
          opacity: fill ? 0.6 : 1,
          borderRadius: fill ? 0.5 : 0,
        }}
      />
      <Typography variant="caption" sx={{ color: "text.secondary" }}>
        {label}
      </Typography>
    </Box>
  );
}
