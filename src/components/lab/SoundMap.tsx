"use client";

import { useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { tokens } from "@/app/theme";
import { project2d } from "@/dsp/pca";
import { fitCanvas } from "@/lib/canvas";
import { clockTime } from "@/lib/format";
import { decodeSignature } from "@/lib/sigCodec";
import { useStore, useWorkspace } from "@/state/store";
import { SourceDot } from "../SourceDot";

/**
 * Every event's fingerprint projected to 2D (principal components). Events of one source should
 * form a tight cloud; a cloud split in two suggests two sounds; overlapping clouds suggest a merge.
 */
export function SoundMap({ height = 280 }: { height?: number }) {
  const ws = useWorkspace();
  const openInLab = useStore((s) => s.openInLab);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointsRef = useRef<{ x: number; y: number; i: number }[]>([]);
  const [hoverText, setHoverText] = useState<string | null>(null);

  const events = ws.events.filter((e) => e.sig).slice(0, 1500);
  const byId = new Map(ws.profiles.map((p) => [p.id, p]));
  const projection = project2d(events.map((e) => decodeSignature(e.sig!)));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const fit = fitCanvas(canvas);
    if (!fit) return;
    const { ctx, w, h } = fit;
    const pts = projection.points;
    if (pts.length === 0) return;
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
    const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
    const pad = 16;
    const sx = (v: number) => pad + ((v - x0) / (x1 - x0 || 1)) * (w - 2 * pad);
    const sy = (v: number) => h - pad - ((v - y0) / (y1 - y0 || 1)) * (h - 2 * pad);
    ctx.strokeStyle = tokens.border;
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
    const placed: { x: number; y: number; i: number }[] = [];
    events.forEach((e, i) => {
      const p = byId.get(e.profileId);
      const x = sx(pts[i][0]);
      const y = sy(pts[i][1]);
      placed.push({ x, y, i });
      ctx.beginPath();
      ctx.arc(x, y, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = p?.color ?? tokens.textDim;
      ctx.globalAlpha = p?.muted ? 0.35 : 0.85;
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    pointsRef.current = placed;
  });

  const nearest = (ev: React.MouseEvent<HTMLCanvasElement>) => {
    const r = ev.currentTarget.getBoundingClientRect();
    const x = ev.clientX - r.left;
    const y = ev.clientY - r.top;
    let best: { d: number; i: number } | null = null;
    for (const p of pointsRef.current) {
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < 64 && (!best || d < best.d)) best = { d, i: p.i };
    }
    return best ? events[best.i] : null;
  };

  if (events.length < 3) {
    return (
      <Typography variant="body2" sx={{ color: "text.secondary" }}>
        The map appears once a few events have been detected.
      </Typography>
    );
  }

  return (
    <Box>
      <Box
        component="canvas"
        ref={canvasRef}
        onMouseMove={(e: React.MouseEvent<HTMLCanvasElement>) => {
          const ev = nearest(e);
          const p = ev ? byId.get(ev.profileId) : undefined;
          setHoverText(ev && p ? `${p.name} · ${clockTime(ev.start)}` : null);
          e.currentTarget.style.cursor = ev ? "pointer" : "default";
        }}
        onMouseLeave={() => {
          setHoverText(null);
        }}
        onClick={(e: React.MouseEvent<HTMLCanvasElement>) => {
          const ev = nearest(e);
          if (ev) openInLab(ev.profileId);
        }}
        sx={{ width: "100%", height, display: "block", borderRadius: 2 }}
      />
      <Box sx={{ display: "flex", flexWrap: "wrap", columnGap: 2, rowGap: 0.5, mt: 1 }}>
        {ws.profiles
          .filter((p) => events.some((e) => e.profileId === p.id))
          .map((p) => (
            <Box key={p.id} sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
              <SourceDot color={p.color} />
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                {p.name}
              </Typography>
            </Box>
          ))}
      </Box>
      <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 0.75 }}>
        {hoverText ??
          `${events.length} events by fingerprint · close dots sound alike · axes explain ${Math.round(projection.explained * 100)} % of the variation`}
      </Typography>
    </Box>
  );
}
