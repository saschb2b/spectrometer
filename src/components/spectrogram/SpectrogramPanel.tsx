"use client";

import { useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import CropFreeRoundedIcon from "@mui/icons-material/CropFreeRounded";
import DifferenceRoundedIcon from "@mui/icons-material/DifferenceRounded";
import LinearScaleRoundedIcon from "@mui/icons-material/LinearScaleRounded";
import SkipNextRoundedIcon from "@mui/icons-material/SkipNextRounded";
import { tokens } from "@/app/theme";
import { COLORMAPS, type ColormapName, colormapCss } from "@/dsp/colormaps";
import { HISTORY_ROWS } from "@/audio/history";
import { LOG_GRID_SIZE, gridIndexOf } from "@/dsp/logGrid";
import { formatHz, formatHzShort, freqToNote } from "@/dsp/units";
import { fitCanvas, hexAlpha, startLoop } from "@/lib/canvas";
import { hover, spectrumUnit } from "@/lib/format";
import { footprintMask } from "@/lib/isolate";
import { freqTicks, freqToPos, posToFreq, scaleIndex } from "@/lib/scales";
import { getEngineIfReady, useStore } from "@/state/store";
import type { FreqScale, SoundProfile } from "@/state/types";
import { Kbd, Panel } from "../Panel";
import { SourceDot } from "../SourceDot";
import { DELTA_RANGE, SpectrogramGL } from "./SpectrogramGL";
import { GUTTER_BOTTOM, GUTTER_LEFT, viewWindow } from "./view";

interface HitBox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  profileId: string | null;
}

const SPANS = [10, 30, 60, 0];

export function SpectrogramPanel() {
  const settings = useStore((s) => s.settings);
  const setSettings = useStore((s) => s.setSettings);
  const live = useStore((s) => s.live);
  const goLive = useStore((s) => s.goLive);
  const hasBaseline = useStore((s) => s.workspaces[s.activeKind].baseline !== null);
  const running = useStore((s) => s.stream !== null);
  const isolated = useStore((s) =>
    s.isolateId ? s.workspaces[s.activeKind].profiles.find((p) => p.id === s.isolateId) : undefined,
  );
  const setIsolate = useStore((s) => s.setIsolate);
  const rowSec = useStore((s) => (s.stream ? s.stream.hop / s.stream.sampleRate : 0.0213));
  const maxSpan = Math.floor(HISTORY_ROWS * rowSec);

  const glCanvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const [glError, setGlError] = useState<string | null>(null);

  useEffect(() => {
    const canvas = glCanvas.current;
    const over = overlay.current;
    const plot = plotRef.current;
    if (!canvas || !over || !plot) return;
    let gl: SpectrogramGL | null = null;
    try {
      gl = SpectrogramGL.create(canvas);
    } catch (e) {
      console.error(e);
    }
    if (!gl) {
      queueMicrotask(() => {
        setGlError("WebGL2 is not available in this browser.");
      });
      return;
    }
    const renderer = gl;
    let lastBaseline: Float32Array | null | undefined;
    let lastMaskKey: readonly number[] | null = null;
    let lastMaskFMax = 0;
    let pointer: { x: number; y: number } | null = null;
    let drag: { x: number; end: number; moved: boolean } | null = null;
    let boxes: HitBox[] = [];
    let lastGen = -1;

    const plotRect = () => {
      const w = plot.clientWidth;
      const h = plot.clientHeight;
      return { x: GUTTER_LEFT, y: 0, w: Math.max(1, w - GUTTER_LEFT), h: Math.max(1, h - GUTTER_BOTTOM) };
    };

    const draw = () => {
      const s = useStore.getState();
      const engine = getEngineIfReady();
      const fit = fitCanvas(over);
      if (!fit) return;
      const { ctx, w: cw } = fit;
      const r = plotRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const set = s.settings;
      const scale: FreqScale = set.freqScale;

      if (!engine || !s.stream) {
        renderer.draw(
          emptyHistory,
          {
            endBackRows: 0,
            spanRows: 1,
            dbMin: 0,
            dbMax: 1,
            scale: 0,
            fMin: 20,
            fMax: 24000,
            gridFMax: 24000,
            delta: false,
          },
          Math.round(r.w * dpr),
          Math.round(r.h * dpr),
        );
        drawAxes(ctx, r, cw, { start: -set.spanSec, end: 0, fMin: set.freqMin, fMax: 24000 }, scale, false);
        return;
      }
      const h = engine.history;
      if (h.version < lastGen) renderer.invalidate();
      lastGen = h.version;
      renderer.sync(h);
      renderer.setColormap(set.colormap);
      if (engine.displayBaseline !== lastBaseline) {
        lastBaseline = engine.displayBaseline;
        renderer.setBaseline(lastBaseline);
      }
      const view = viewWindow(h, s);
      const isolated = s.isolateId
        ? s.workspaces[s.activeKind].profiles.find((p) => p.id === s.isolateId)
        : undefined;
      const maskKey = isolated?.signature ?? null;
      if (maskKey !== lastMaskKey || view.fMax !== lastMaskFMax) {
        lastMaskKey = maskKey;
        lastMaskFMax = view.fMax;
        renderer.setMask(maskKey ? footprintMask(maskKey, view.fMax) : null);
      }
      const delta = set.deltaView && engine.displayBaseline !== null;
      renderer.draw(
        h,
        {
          endBackRows: Math.max(0, (h.latestTime - view.end) / h.rowSec),
          spanRows: view.span / h.rowSec,
          dbMin: set.dbMin,
          dbMax: set.dbMax,
          scale: scaleIndex(scale),
          fMin: view.fMin,
          fMax: view.fMax,
          gridFMax: view.fMax,
          delta,
        },
        Math.round(r.w * dpr),
        Math.round(r.h * dpr),
      );

      const xOf = (t: number) => r.x + (1 - (view.end - t) / view.span) * r.w;
      const yOf = (f: number) => r.y + (1 - freqToPos(f, scale, view.fMin, view.fMax)) * r.h;

      drawAxes(ctx, r, cw, view, scale, true);

      // Harmonic guides (mains hum and its multiples).
      if (set.showGuides) {
        ctx.save();
        ctx.setLineDash([3, 5]);
        ctx.lineWidth = 1;
        ctx.font = `10px ${tokens.mono}`;
        for (let n = 1; n <= 40; n++) {
          const f = n * set.guideHz;
          if (f < view.fMin || f > view.fMax) continue;
          const y = yOf(f);
          if (y < r.y + 4) break;
          ctx.strokeStyle = n === 1 ? "rgba(96,165,250,0.75)" : "rgba(96,165,250,0.35)";
          ctx.beginPath();
          ctx.moveTo(r.x, y);
          ctx.lineTo(r.x + r.w, y);
          ctx.stroke();
          if (n <= 6 || n % 5 === 0) {
            ctx.fillStyle = "rgba(147,197,253,0.85)";
            ctx.fillText(`${n}×`, r.x + r.w - 26, y - 3);
          }
        }
        ctx.restore();
      }

      // Detection boxes — the "face recognition" layer.
      boxes = [];
      if (set.showBoxes) {
        const ws = s.workspaces[s.activeKind];
        const byId = new Map<string, SoundProfile>(ws.profiles.map((p) => [p.id, p]));
        ctx.save();
        ctx.beginPath();
        ctx.rect(r.x, r.y, r.w, r.h);
        ctx.clip();
        for (const ev of ws.events) {
          if (ev.sessionId !== s.stream.sessionId) continue;
          if (ev.t1 < view.start || ev.t0 > view.end) continue;
          const p = byId.get(ev.profileId);
          if (!p) continue;
          const b = box(ctx, xOf(ev.t0), xOf(ev.t1), yOf(ev.freqHi), yOf(ev.freqLo), p.color, r, {
            label: p.name,
            conf: ev.via === "new" ? null : ev.confidence,
            dim: p.muted,
            highlight: s.highlightEventId === ev.id,
          });
          boxes.push({ ...b, profileId: p.id });
        }
        for (const d of s.tick?.live ?? []) {
          const p = d.profileId ? byId.get(d.profileId) : undefined;
          if (d.freqHi <= 0) continue;
          const guess = d.guess && d.guess.score >= 0.6 ? byId.get(d.guess.profileId) : undefined;
          const label = p
            ? p.name
            : guess
              ? `Possibly ${guess.name}`
              : d.kind === "short"
                ? "Short sound"
                : "Unidentified";
          const b = box(
            ctx,
            xOf(d.t0),
            xOf(view.end),
            yOf(d.freqHi),
            yOf(d.freqLo),
            p?.color ?? "#FFFFFF",
            r,
            {
              label,
              conf: p ? d.confidence : guess ? (d.guess?.score ?? null) : null,
              dashed: !p,
              liveDot: true,
              dim: p?.muted ?? false,
            },
          );
          boxes.push({ ...b, profileId: p?.id ?? null });
        }
        ctx.restore();
      }

      // Crosshair + readout.
      if (pointer && !drag?.moved) {
        const { x, y } = pointer;
        if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
          const f = posToFreq(1 - (y - r.y) / r.h, scale, view.fMin, view.fMax);
          const t = view.end - (1 - (x - r.x) / r.w) * view.span;
          hover.freq = f;
          hover.time = t;
          hover.from = "spectrogram";
          const row = h.row(h.indexAt(t));
          const j = Math.max(0, Math.min(LOG_GRID_SIZE - 1, Math.round(gridIndexOf(f, view.fMax))));
          const db = row[j];
          const base = engine.displayBaseline?.[j];
          ctx.strokeStyle = "rgba(255,255,255,0.35)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(Math.round(x) + 0.5, r.y);
          ctx.lineTo(Math.round(x) + 0.5, r.y + r.h);
          ctx.moveTo(r.x, Math.round(y) + 0.5);
          ctx.lineTo(r.x + r.w, Math.round(y) + 0.5);
          ctx.stroke();
          const note = freqToNote(f);
          const unit = spectrumUnit(set);
          const lines = [
            `${formatHz(f)}  ${note.name} ${note.cents >= 0 ? "+" : "−"}${Math.abs(note.cents)}¢`,
            db > -199 ? `${db.toFixed(1)} ${unit}` : "—",
            base !== undefined && db > -199
              ? `${db - base >= 0 ? "+" : "−"}${Math.abs(db - base).toFixed(1)} dB vs baseline`
              : null,
            `${(t - view.end).toFixed(1)} s`,
          ].filter((l): l is string => l !== null);
          readout(ctx, x, y, r, lines);
        }
      }
    };

    const stop = startLoop(draw);

    const toLocal = (e: PointerEvent | WheelEvent | MouseEvent) => {
      const rect = over.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    const onMove = (e: PointerEvent) => {
      pointer = toLocal(e);
      if (drag) {
        const s = useStore.getState();
        const r = plotRect();
        const dx = pointer.x - drag.x;
        if (Math.abs(dx) > 3) drag.moved = true;
        if (drag.moved) s.freezeAt(drag.end - (dx / r.w) * s.settings.spanSec);
      }
    };
    const onDown = (e: PointerEvent) => {
      const engine = getEngineIfReady();
      if (!engine || !useStore.getState().stream) return;
      over.setPointerCapture(e.pointerId);
      const s = useStore.getState();
      drag = { x: toLocal(e).x, end: viewWindow(engine.history, s).end, moved: false };
    };
    const onUp = (e: PointerEvent) => {
      const wasDrag = drag?.moved;
      drag = null;
      if (wasDrag) return;
      const { x, y } = toLocal(e);
      const hit = [...boxes].reverse().find((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 - 18 && y <= b.y1);
      if (hit?.profileId) useStore.getState().selectProfile(hit.profileId);
    };
    const onLeave = () => {
      pointer = null;
      if (hover.from === "spectrogram") {
        hover.freq = null;
        hover.time = null;
        hover.from = null;
      }
    };
    const onWheel = (e: WheelEvent) => {
      const engine = getEngineIfReady();
      const s = useStore.getState();
      if (!engine || !s.stream) return;
      e.preventDefault();
      const view = viewWindow(engine.history, s);
      if (e.ctrlKey || e.metaKey) {
        const factor = Math.exp(e.deltaY * 0.002);
        const max = engine.history.rows * engine.history.rowSec;
        s.setSettings({ spanSec: Math.max(3, Math.min(max, view.span * factor)) });
      } else {
        const d = (e.deltaX !== 0 ? e.deltaX : e.deltaY) * (view.span / 900);
        const next = view.end + d;
        if (next >= engine.history.latestTime) s.goLive();
        else s.freezeAt(next);
      }
    };
    const onDbl = () => {
      useStore.getState().goLive();
    };
    over.addEventListener("pointermove", onMove);
    over.addEventListener("pointerdown", onDown);
    over.addEventListener("pointerup", onUp);
    over.addEventListener("pointerleave", onLeave);
    over.addEventListener("wheel", onWheel, { passive: false });
    over.addEventListener("dblclick", onDbl);
    return () => {
      stop();
      over.removeEventListener("pointermove", onMove);
      over.removeEventListener("pointerdown", onDown);
      over.removeEventListener("pointerup", onUp);
      over.removeEventListener("pointerleave", onLeave);
      over.removeEventListener("wheel", onWheel);
      over.removeEventListener("dblclick", onDbl);
      renderer.dispose();
    };
  }, []);

  const spanValue = SPANS.includes(settings.spanSec)
    ? settings.spanSec
    : settings.spanSec >= maxSpan - 1
      ? 0
      : null;

  return (
    <Panel
      sx={{ flex: 1 }}
      title={
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
          <Typography variant="subtitle2">Spectrogram</Typography>
          <Typography
            component="span"
            variant="caption"
            sx={{ color: "text.disabled", fontFamily: tokens.mono, whiteSpace: "nowrap" }}
          >
            {settings.deltaView && hasBaseline
              ? "Δ vs baseline"
              : `${settings.dbMin}…${settings.dbMax} ${spectrumUnit(settings)}`}
          </Typography>
          {isolated ? (
            <Chip
              size="small"
              icon={<SourceDot color={isolated.color} />}
              label={`Isolating ${isolated.name}`}
              onDelete={() => {
                setIsolate(null);
              }}
              sx={{ bgcolor: tokens.surfaceHover, "& .MuiChip-icon": { ml: 1 } }}
            />
          ) : null}
        </Box>
      }
      actions={
        <Box
          sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}
        >
          <ToggleButtonGroup
            size="small"
            exclusive
            value={spanValue}
            onChange={(_, v: number | null) => {
              if (v !== null) setSettings({ spanSec: v === 0 ? maxSpan : v });
            }}
          >
            {SPANS.map((s) => (
              <ToggleButton key={s} value={s}>
                {s === 0 ? "All" : `${s}s`}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          <ToggleButtonGroup
            size="small"
            exclusive
            value={settings.freqScale}
            onChange={(_, v: FreqScale | null) => {
              if (v) setSettings({ freqScale: v });
            }}
          >
            <ToggleButton value="log">Log</ToggleButton>
            <ToggleButton value="mel">Mel</ToggleButton>
            <ToggleButton value="linear">Lin</ToggleButton>
          </ToggleButtonGroup>
          <Tooltip
            title={
              <>
                Show the difference to the baseline: a quiet room turns black, new sounds glow
                <Kbd>D</Kbd>
              </>
            }
          >
            <span>
              <ToggleButton
                size="small"
                value="delta"
                selected={settings.deltaView && hasBaseline}
                disabled={!hasBaseline}
                onChange={() => {
                  setSettings({ deltaView: !settings.deltaView });
                }}
              >
                <DifferenceRoundedIcon sx={{ fontSize: 16, mr: 0.5 }} />Δ Baseline
              </ToggleButton>
            </span>
          </Tooltip>
          <Tooltip
            title={
              <>
                Detection boxes<Kbd>F</Kbd>
              </>
            }
          >
            <ToggleButton
              size="small"
              value="boxes"
              selected={settings.showBoxes}
              onChange={() => {
                setSettings({ showBoxes: !settings.showBoxes });
              }}
            >
              <CropFreeRoundedIcon sx={{ fontSize: 16 }} />
            </ToggleButton>
          </Tooltip>
          <Tooltip
            title={
              <>
                Mains-hum harmonic guides ({settings.guideHz} Hz)<Kbd>H</Kbd>
              </>
            }
          >
            <ToggleButton
              size="small"
              value="guides"
              selected={settings.showGuides}
              onChange={() => {
                setSettings({ showGuides: !settings.showGuides });
              }}
            >
              <LinearScaleRoundedIcon sx={{ fontSize: 16, transform: "rotate(90deg)" }} />
            </ToggleButton>
          </Tooltip>
          <Select
            size="small"
            value={settings.colormap}
            onChange={(e) => {
              setSettings({ colormap: e.target.value });
            }}
            sx={{
              height: 28,
              fontSize: 12,
              minWidth: 112,
              "& .MuiSelect-select": { py: 0.25, display: "flex", alignItems: "center", gap: 1 },
            }}
            renderValue={(v) => (
              <>
                <Swatch name={v} />
                {COLORMAPS.find((c) => c.id === v)?.label}
              </>
            )}
          >
            {COLORMAPS.map((c) => (
              <MenuItem key={c.id} value={c.id} sx={{ gap: 1, fontSize: 13 }}>
                <Swatch name={c.id} />
                {c.label}
              </MenuItem>
            ))}
          </Select>
        </Box>
      }
      bodySx={{ display: "flex" }}
    >
      <Box ref={plotRef} sx={{ position: "relative", flex: 1, minWidth: 0 }}>
        <Box
          component="canvas"
          ref={glCanvas}
          sx={{
            position: "absolute",
            left: GUTTER_LEFT,
            top: 0,
            right: 0,
            bottom: GUTTER_BOTTOM,
            width: `calc(100% - ${GUTTER_LEFT}px)`,
            height: `calc(100% - ${GUTTER_BOTTOM}px)`,
            display: "block",
          }}
        />
        <Box
          component="canvas"
          ref={overlay}
          sx={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            cursor: running ? "crosshair" : "default",
            touchAction: "none",
          }}
        />
        {glError ? (
          <Typography
            sx={{
              position: "absolute",
              inset: 0,
              display: "grid",
              placeItems: "center",
              color: "error.main",
            }}
          >
            {glError}
          </Typography>
        ) : null}
        {!live && running ? (
          <Button
            variant="contained"
            onClick={goLive}
            startIcon={<SkipNextRoundedIcon />}
            sx={{
              position: "absolute",
              bottom: GUTTER_BOTTOM + 12,
              left: "50%",
              transform: "translateX(-50%)",
              borderRadius: 99,
              boxShadow: "0 8px 30px rgba(0,0,0,0.5)",
            }}
          >
            Jump to live <Kbd>Space</Kbd>
          </Button>
        ) : null}
      </Box>
      <Colorbar
        delta={settings.deltaView && hasBaseline}
        min={settings.dbMin}
        max={settings.dbMax}
        name={settings.colormap}
      />
    </Panel>
  );
}

function Swatch({ name }: { name: ColormapName }) {
  return (
    <Box
      sx={{
        width: 22,
        height: 10,
        borderRadius: 0.5,
        background: colormapCss(name).replace("to top", "to right"),
        flexShrink: 0,
      }}
    />
  );
}

function Colorbar({
  delta,
  min,
  max,
  name,
}: {
  delta: boolean;
  min: number;
  max: number;
  name: ColormapName;
}) {
  const lo = delta ? DELTA_RANGE[0] : min;
  const hi = delta ? DELTA_RANGE[1] : max;
  const ticks = 5;
  return (
    <Box sx={{ width: 46, flexShrink: 0, display: "flex", pb: `${GUTTER_BOTTOM}px`, pr: 1 }}>
      <Box sx={{ width: 8, borderRadius: 1, background: colormapCss(name), mr: 0.75 }} />
      <Box sx={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
        {Array.from({ length: ticks }, (_, i) => hi - ((hi - lo) * i) / (ticks - 1)).map((v) => (
          <Typography
            key={v}
            sx={{ fontSize: 10, fontFamily: tokens.mono, color: "text.disabled", lineHeight: 1 }}
          >
            {delta && v > 0 ? "+" : ""}
            {Math.round(v)}
          </Typography>
        ))}
      </Box>
    </Box>
  );
}

const emptyHistory = {
  rows: 1,
  count: 0,
  latestIndex: 0,
} as unknown as Parameters<SpectrogramGL["draw"]>[0];

function drawAxes(
  ctx: CanvasRenderingContext2D,
  r: { x: number; y: number; w: number; h: number },
  _cw: number,
  view: { start: number; end: number; fMin: number; fMax: number },
  scale: FreqScale,
  grid: boolean,
) {
  ctx.font = `10px ${tokens.mono}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  for (const f of freqTicks(scale, view.fMin, view.fMax)) {
    const y = r.y + (1 - freqToPos(f, scale, view.fMin, view.fMax)) * r.h;
    if (y < r.y + 6 || y > r.y + r.h - 4) continue;
    ctx.fillStyle = "rgba(138,148,167,0.9)";
    ctx.fillText(formatHzShort(f), r.x - 8, y);
    if (grid) {
      ctx.fillStyle = "rgba(255,255,255,0.07)";
      ctx.fillRect(r.x, Math.round(y), r.w, 1);
    }
  }
  ctx.save();
  ctx.translate(11, r.y + r.h / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(91,101,119,1)";
  ctx.fillText("Hz", 0, 0);
  ctx.restore();

  const span = view.end - view.start;
  const step = span > 120 ? 30 : span > 50 ? 10 : span > 20 ? 5 : span > 8 ? 2 : 1;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const first = Math.ceil(view.start / step) * step;
  for (let t = first; t <= view.end + 1e-6; t += step) {
    const x = r.x + (1 - (view.end - t) / span) * r.w;
    if (x < r.x + 14 || x > r.x + r.w - 14) continue;
    ctx.fillStyle = "rgba(138,148,167,0.9)";
    const rel = t - view.end;
    ctx.fillText(`${Math.round(rel)}s`, x, r.y + r.h + 6);
    if (grid) {
      ctx.fillStyle = "rgba(255,255,255,0.05)";
      ctx.fillRect(Math.round(x), r.y, 1, r.h);
    }
  }
}

function box(
  ctx: CanvasRenderingContext2D,
  x0: number,
  x1: number,
  yTop: number,
  yBottom: number,
  color: string,
  bounds: { x: number; w: number },
  o: {
    label: string;
    conf: number | null;
    dashed?: boolean;
    liveDot?: boolean;
    dim?: boolean;
    highlight?: boolean;
  },
): { x0: number; x1: number; y0: number; y1: number } {
  const pad = 3;
  const bx0 = Math.min(x0, x1) - pad;
  const bx1 = Math.max(x0, x1) + pad;
  const by0 = yTop - pad;
  const by1 = yBottom + pad;
  const w = bx1 - bx0;
  const h = by1 - by0;
  const alpha = o.dim ? 0.35 : 1;
  ctx.save();
  ctx.globalAlpha = alpha;
  if (o.highlight) {
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.fillRect(bx0, by0, w, h);
  }
  ctx.strokeStyle = hexAlpha(color, 0.3);
  ctx.lineWidth = 1;
  if (o.dashed) ctx.setLineDash([4, 4]);
  ctx.strokeRect(bx0 + 0.5, by0 + 0.5, w - 1, h - 1);
  ctx.setLineDash([]);
  // Corner brackets.
  const c = Math.min(14, w / 3, h / 3);
  ctx.strokeStyle = color;
  ctx.lineWidth = o.highlight ? 2.5 : 1.5;
  ctx.beginPath();
  for (const [cx, cy, dx, dy] of [
    [bx0, by0, 1, 1],
    [bx1, by0, -1, 1],
    [bx0, by1, 1, -1],
    [bx1, by1, -1, -1],
  ] as const) {
    ctx.moveTo(cx + dx * c, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + dy * c);
  }
  ctx.stroke();
  // Label tag: neutral surface, the source colour only as its dot.
  ctx.font = `600 11px var(--font-sans), system-ui`;
  const conf = o.conf !== null ? `${Math.round(o.conf * 100)}%` : "";
  const nameW = ctx.measureText(o.label).width;
  ctx.font = `500 10.5px ${tokens.mono}`;
  const confW = conf ? ctx.measureText(conf).width + 6 : 0;
  const tw = nameW + confW + 24;
  const ty = Math.max(by0 - 20, 2);
  const lx = Math.max(bounds.x + 2, Math.min(bx0, bounds.x + bounds.w - tw - 2));
  ctx.fillStyle = "rgba(11,15,21,0.86)";
  roundRect(ctx, lx, ty, tw, 17, 4);
  ctx.fill();
  ctx.strokeStyle = "rgba(148,163,184,0.22)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(lx + 9, ty + 8.5, 3, 0, Math.PI * 2);
  ctx.fillStyle = o.dashed ? tokens.textDim : color;
  ctx.fill();
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = `600 11px var(--font-sans), system-ui`;
  ctx.fillStyle = tokens.text;
  ctx.fillText(o.label, lx + 17, ty + 9);
  if (conf) {
    ctx.font = `500 10.5px ${tokens.mono}`;
    ctx.fillStyle = tokens.textDim;
    ctx.fillText(conf, lx + 17 + nameW + 6, ty + 9);
  }
  ctx.restore();
  return { x0: bx0, x1: bx1, y0: by0, y1: by1 };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function readout(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: { x: number; y: number; w: number; h: number },
  lines: string[],
) {
  ctx.font = `11px ${tokens.mono}`;
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 16;
  const h = lines.length * 15 + 10;
  let bx = x + 14;
  let by = y + 14;
  if (bx + w > r.x + r.w) bx = x - w - 14;
  if (by + h > r.y + r.h) by = y - h - 14;
  ctx.fillStyle = "rgba(14,19,27,0.92)";
  ctx.strokeStyle = "rgba(148,163,184,0.25)";
  ctx.lineWidth = 1;
  roundRect(ctx, bx, by, w, h, 6);
  ctx.fill();
  ctx.stroke();
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  lines.forEach((l, i) => {
    ctx.fillStyle = i === 0 ? "#E6EAF2" : "#8A94A7";
    ctx.fillText(l, bx + 8, by + 6 + i * 15);
  });
}
