"use client";

import { useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import { tokens } from "@/app/theme";
import { fitCanvas } from "@/lib/canvas";
import { clockTime } from "@/lib/format";
import { useNow } from "@/lib/useNow";
import { useStore, useWorkspace } from "@/state/store";
import type { SoundEvent } from "@/state/types";

const RANGES = [1, 6, 12, 24];
const ROW_H = 16;
const LABEL_W = 92;

/**
 * Hours-long overview (e.g. the whole night): one row per source, a tick per event. Click an event
 * to select it in the activity list below.
 */
export function NightTimeline({ onPick }: { onPick: (e: SoundEvent) => void }) {
  const ws = useWorkspace();
  const highlight = useStore((s) => s.highlightEventId);
  const [hours, setHours] = useState(12);
  const now = useNow(30_000);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hitRef = useRef<{ x0: number; x1: number; y: number; ev: SoundEvent }[]>([]);
  const [hoverText, setHoverText] = useState<string | null>(null);

  const start = now - hours * 3600_000;
  const visible = ws.events.filter((e) => e.end >= start);
  const counts = new Map<string, number>();
  for (const e of visible) counts.set(e.profileId, (counts.get(e.profileId) ?? 0) + 1);
  const rows = ws.profiles
    .filter((p) => counts.has(p.id))
    .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0))
    .slice(0, 8);
  const height = Math.max(1, rows.length) * ROW_H + 22;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const fit = fitCanvas(canvas);
    if (!fit) return;
    const { ctx, w } = fit;
    const plotX = LABEL_W;
    const plotW = w - LABEL_W - 4;
    const xOf = (t: number) => plotX + ((t - start) / (now - start)) * plotW;
    // Hour grid.
    ctx.font = `10px ${tokens.mono}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const stepH = hours <= 1 ? 0.25 : hours <= 6 ? 1 : hours <= 12 ? 2 : 4;
    const step = stepH * 3600_000;
    for (let t = Math.ceil(start / step) * step; t <= now; t += step) {
      const x = xOf(t);
      ctx.fillStyle = tokens.border;
      ctx.fillRect(Math.round(x), 0, 1, rows.length * ROW_H);
      ctx.fillStyle = tokens.textFaint;
      const d = new Date(t);
      ctx.fillText(
        `${d.getHours().toString().padStart(2, "0")}:${d.getMinutes().toString().padStart(2, "0")}`,
        x,
        rows.length * ROW_H + 6,
      );
    }
    const hits: typeof hitRef.current = [];
    rows.forEach((p, i) => {
      const y = i * ROW_H;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.font = `500 11px var(--font-sans), system-ui`;
      ctx.fillStyle = tokens.textDim;
      let label = p.name;
      while (ctx.measureText(label).width > LABEL_W - 10 && label.length > 3) label = label.slice(0, -2);
      ctx.fillText(label === p.name ? label : `${label}…`, 0, y + ROW_H / 2);
      ctx.fillStyle = tokens.surfaceHover;
      ctx.fillRect(plotX, y + 3, plotW, ROW_H - 6);
      for (const e of visible) {
        if (e.profileId !== p.id) continue;
        const x0 = Math.max(plotX, xOf(e.start));
        const x1 = Math.max(x0 + 2, xOf(e.end));
        ctx.globalAlpha = p.muted ? 0.35 : 1;
        ctx.fillStyle = e.id === highlight ? tokens.text : tokens.textDim;
        ctx.fillRect(x0, y + 4, x1 - x0, ROW_H - 8);
        if (e.id === highlight) {
          ctx.strokeStyle = tokens.text;
          ctx.lineWidth = 1;
          ctx.strokeRect(x0 - 1.5, y + 2.5, x1 - x0 + 3, ROW_H - 5);
        }
        ctx.globalAlpha = 1;
        hits.push({ x0: x0 - 2, x1: x1 + 2, y, ev: e });
      }
    });
    hitRef.current = hits;
  });

  const locate = (ev: React.MouseEvent<HTMLCanvasElement>) => {
    const r = ev.currentTarget.getBoundingClientRect();
    const x = ev.clientX - r.left;
    const y = ev.clientY - r.top;
    return hitRef.current.find((h) => x >= h.x0 && x <= h.x1 && y >= h.y && y < h.y + ROW_H) ?? null;
  };

  return (
    <Box sx={{ px: 1.5, pt: 1.25, pb: 1, borderBottom: `1px solid ${tokens.border}` }}>
      <Box sx={{ display: "flex", alignItems: "center", mb: 1 }}>
        <Typography variant="overline" sx={{ color: "text.secondary", flex: 1 }}>
          {hoverText ?? `Last ${hours} h · ${visible.length} events`}
        </Typography>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={hours}
          onChange={(_, v: number | null) => {
            if (v) setHours(v);
          }}
        >
          {RANGES.map((h) => (
            <ToggleButton key={h} value={h} sx={{ px: 0.75, py: 0, fontSize: 11 }}>
              {h}h
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Box>
      {rows.length === 0 ? (
        <Typography variant="caption" sx={{ color: "text.disabled" }}>
          Nothing detected in this period.
        </Typography>
      ) : (
        <Box
          component="canvas"
          ref={canvasRef}
          onMouseMove={(e: React.MouseEvent<HTMLCanvasElement>) => {
            const hit = locate(e);
            const p = hit ? ws.profiles.find((x) => x.id === hit.ev.profileId) : undefined;
            setHoverText(hit && p ? `${p.name} · ${clockTime(hit.ev.start)}` : null);
            e.currentTarget.style.cursor = hit ? "pointer" : "default";
          }}
          onMouseLeave={() => {
            setHoverText(null);
          }}
          onClick={(e: React.MouseEvent<HTMLCanvasElement>) => {
            const hit = locate(e);
            if (hit) onPick(hit.ev);
          }}
          sx={{ width: "100%", height, display: "block" }}
        />
      )}
    </Box>
  );
}
