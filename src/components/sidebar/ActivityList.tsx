"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { tokens } from "@/app/theme";
import { formatDuration, formatHz } from "@/dsp/units";
import { hexAlpha } from "@/lib/canvas";
import { timeAgo } from "@/lib/format";
import { useNow } from "@/lib/useNow";
import { useStore, useWorkspace } from "@/state/store";

const VIA: Record<string, string> = { presence: "recognised", cluster: "matched", new: "new source" };

/** Chronological log of detections. Clicking one jumps the spectrogram to it. */
export function ActivityList() {
  const ws = useWorkspace();
  const focusEvent = useStore((s) => s.focusEvent);
  const highlight = useStore((s) => s.highlightEventId);
  const sessionId = useStore((s) => s.stream?.sessionId);
  const now = useNow();
  const byId = new Map(ws.profiles.map((p) => [p.id, p]));

  if (ws.events.length === 0) {
    return (
      <Typography variant="body2" sx={{ p: 2, color: "text.secondary" }}>
        Detections will appear here as they happen.
      </Typography>
    );
  }

  return (
    <Box sx={{ display: "flex", flexDirection: "column", p: 1, gap: 0.5 }}>
      {ws.events.slice(0, 300).map((ev) => {
        const p = byId.get(ev.profileId);
        if (!p) return null;
        const inView = ev.sessionId === sessionId;
        return (
          <Box
            key={ev.id}
            onClick={() => {
              focusEvent(ev);
            }}
            sx={{
              display: "flex",
              gap: 1.25,
              alignItems: "flex-start",
              p: 1,
              borderRadius: 2,
              cursor: "pointer",
              bgcolor: highlight === ev.id ? hexAlpha(p.color, 0.12) : "transparent",
              "&:hover": { bgcolor: "rgba(148,163,184,0.06)" },
              opacity: p.muted ? 0.55 : 1,
            }}
          >
            <Box sx={{ width: 3, alignSelf: "stretch", borderRadius: 2, bgcolor: p.color, flexShrink: 0 }} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Box sx={{ display: "flex", gap: 1, alignItems: "baseline" }}>
                <Typography sx={{ fontSize: 13, fontWeight: 600 }} noWrap>
                  {p.name}
                </Typography>
                <Typography variant="caption" sx={{ color: "text.disabled" }} noWrap>
                  {VIA[ev.via]}
                  {ev.via !== "new" ? ` · ${Math.round(ev.confidence * 100)}%` : ""}
                </Typography>
                <Box sx={{ flex: 1 }} />
                <Typography variant="caption" sx={{ color: "text.secondary", whiteSpace: "nowrap" }}>
                  {timeAgo(ev.end, now)}
                </Typography>
              </Box>
              <Typography
                variant="caption"
                sx={{ color: "text.secondary", fontFamily: tokens.mono, fontSize: 11 }}
              >
                +{ev.peakExcessDb.toFixed(0)} dB · {formatDuration(ev.t1 - ev.t0)}
                {ev.freqHi > 0 ? ` · ${formatHz(ev.freqLo)}–${formatHz(ev.freqHi)}` : ""}
                {!inView ? " · earlier session" : ""}
              </Typography>
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}
