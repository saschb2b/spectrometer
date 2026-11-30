"use client";

import { useEffect, useRef } from "react";
import Box from "@mui/material/Box";
import { tokens } from "@/app/theme";
import { fitCanvas, hexAlpha, startLoop } from "@/lib/canvas";
import { hover } from "@/lib/format";
import { getEngineIfReady, useStore } from "@/state/store";
import { GUTTER_LEFT, viewWindow } from "./spectrogram/view";

interface Bar {
  x0: number;
  x1: number;
  y: number;
  eventId: string | null;
}

const ROW_H = 14;

/**
 * Timeline swimlane under the spectrogram: one coloured bar per detection (stacked when they
 * overlap) over a faint weighted-level trace. Shares the spectrogram's time window.
 */
export function EventLane() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let bars: Bar[] = [];
    let pointerX: number | null = null;

    const draw = () => {
      const fit = fitCanvas(canvas);
      if (!fit) return;
      const { ctx, w, h } = fit;
      const s = useStore.getState();
      const engine = getEngineIfReady();
      const r = { x: GUTTER_LEFT, y: 4, w: w - GUTTER_LEFT - 46, h: h - 8 };
      ctx.font = `600 9px ${tokens.mono}`;
      ctx.fillStyle = tokens.textFaint;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillText("EVT", 8, r.y + 9);
      ctx.fillText(`L${s.settings.weighting}`, 8, r.y + r.h - 6);
      if (!engine || !s.stream) return;
      const hist = engine.history;
      const view = viewWindow(hist, s);
      const xOf = (t: number) => r.x + (1 - (view.end - t) / view.span) * r.w;

      // Level trace.
      const i0 = hist.indexAt(view.start);
      const n = Math.min(hist.count, Math.round(view.span / hist.rowSec));
      const endIdx = hist.indexAt(view.end);
      let lo = Infinity;
      let hi = -Infinity;
      for (let k = 0; k < n; k++) {
        const v = hist.level[(i0 + k) % hist.rows];
        if (Number.isFinite(v) && v > -199) {
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
      }
      if (Number.isFinite(lo)) {
        const pad = Math.max(3, (hi - lo) * 0.1);
        lo -= pad;
        hi += pad;
        ctx.beginPath();
        let started = false;
        const step = Math.max(1, Math.floor(n / r.w));
        for (let k = 0; k <= n; k += step) {
          const idx = (endIdx - n + 1 + k + hist.rows) % hist.rows;
          const t = hist.times[idx];
          const v = hist.level[idx];
          if (!Number.isFinite(t) || !Number.isFinite(v) || t < view.start) continue;
          const x = xOf(t);
          const y = r.y + r.h - ((v - lo) / (hi - lo)) * r.h;
          if (!started) {
            ctx.moveTo(x, r.y + r.h);
            ctx.lineTo(x, y);
            started = true;
          } else ctx.lineTo(x, y);
        }
        if (started) {
          ctx.lineTo(xOf(view.end), r.y + r.h);
          ctx.closePath();
          const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
          g.addColorStop(0, "rgba(139,124,255,0.28)");
          g.addColorStop(1, "rgba(139,124,255,0.02)");
          ctx.fillStyle = g;
          ctx.fill();
        }
      }

      // Event bars, greedily stacked.
      const ws = s.workspaces[s.activeKind];
      const byId = new Map(ws.profiles.map((p) => [p.id, p]));
      const items: {
        t0: number;
        t1: number;
        color: string;
        name: string;
        id: string | null;
        muted: boolean;
        live: boolean;
      }[] = [];
      for (const ev of ws.events) {
        if (ev.sessionId !== s.stream.sessionId || ev.t1 < view.start || ev.t0 > view.end) continue;
        const p = byId.get(ev.profileId);
        if (p)
          items.push({
            t0: ev.t0,
            t1: ev.t1,
            color: p.color,
            name: p.name,
            id: ev.id,
            muted: p.muted,
            live: false,
          });
      }
      for (const d of s.tick?.live ?? []) {
        const p = d.profileId ? byId.get(d.profileId) : undefined;
        items.push({
          t0: d.t0,
          t1: view.end,
          color: p?.color ?? "#CBD5E1",
          name: p?.name ?? "Unidentified",
          id: null,
          muted: p?.muted ?? false,
          live: true,
        });
      }
      items.sort((a, b) => a.t0 - b.t0);
      const rowsEnd: number[] = [];
      bars = [];
      for (const it of items) {
        let row = rowsEnd.findIndex((end) => end < it.t0 - 0.2);
        if (row < 0) {
          row = rowsEnd.length;
          rowsEnd.push(it.t1);
        } else rowsEnd[row] = it.t1;
        if (row > 2) continue;
        const x0 = Math.max(r.x, xOf(it.t0));
        const x1 = Math.min(r.x + r.w, xOf(it.t1));
        const y = r.y + row * (ROW_H + 3);
        ctx.globalAlpha = it.muted ? 0.4 : 1;
        ctx.fillStyle = hexAlpha(it.color, it.live ? 0.35 : 0.85);
        ctx.beginPath();
        ctx.roundRect(x0, y, Math.max(3, x1 - x0), ROW_H, 4);
        ctx.fill();
        if (it.live) {
          ctx.strokeStyle = it.color;
          ctx.setLineDash([3, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        if (x1 - x0 > 50) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(x0, y, x1 - x0 - 4, ROW_H);
          ctx.clip();
          ctx.font = `600 10.5px var(--font-sans), system-ui`;
          ctx.textAlign = "left";
          ctx.fillStyle = it.live ? "#fff" : "#0B0F15";
          ctx.fillText(it.name, x0 + 6, y + ROW_H / 2 + 0.5);
          ctx.restore();
        }
        ctx.globalAlpha = 1;
        bars.push({ x0, x1, y, eventId: it.id });
      }

      // Shared crosshair from the spectrogram.
      const t = hover.time;
      const x = t !== null && hover.from === "spectrogram" ? xOf(t) : pointerX;
      if (x !== null && x >= r.x && x <= r.x + r.w) {
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.fillRect(Math.round(x), 0, 1, h);
      }
    };
    const stop = startLoop(draw);
    const local = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    const onMove = (e: MouseEvent) => {
      pointerX = local(e).x;
      const { x, y } = local(e);
      canvas.style.cursor = bars.some(
        (b) => b.eventId && x >= b.x0 && x <= b.x1 && y >= b.y && y <= b.y + ROW_H,
      )
        ? "pointer"
        : "default";
    };
    const onLeave = () => {
      pointerX = null;
    };
    const onClick = (e: MouseEvent) => {
      const { x, y } = local(e);
      const hit = bars.find((b) => b.eventId && x >= b.x0 && x <= b.x1 && y >= b.y && y <= b.y + ROW_H);
      if (!hit?.eventId) return;
      const s = useStore.getState();
      const ev = s.workspaces[s.activeKind].events.find((x2) => x2.id === hit.eventId);
      if (ev) s.focusEvent(ev);
    };
    canvas.addEventListener("mousemove", onMove);
    canvas.addEventListener("mouseleave", onLeave);
    canvas.addEventListener("click", onClick);
    return () => {
      stop();
      canvas.removeEventListener("mousemove", onMove);
      canvas.removeEventListener("mouseleave", onLeave);
      canvas.removeEventListener("click", onClick);
    };
  }, []);

  return (
    <Box
      sx={{
        height: 62,
        flexShrink: 0,
        bgcolor: tokens.surface,
        border: `1px solid ${tokens.border}`,
        borderRadius: 3,
        overflow: "hidden",
      }}
    >
      <Box component="canvas" ref={canvasRef} sx={{ width: "100%", height: "100%", display: "block" }} />
    </Box>
  );
}
