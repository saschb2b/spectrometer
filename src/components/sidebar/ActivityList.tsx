"use client";

import { useRef } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { tokens } from "@/app/theme";
import { formatDuration, formatHz } from "@/dsp/units";
import { clockTime } from "@/lib/format";
import { useStore, useWorkspace } from "@/state/store";
import type { SoundEvent } from "@/state/types";
import { PlayButton } from "../audio/PlayButton";
import { playEvent } from "@/lib/eventAudio";
import { NightTimeline } from "./NightTimeline";

const VIA: Record<SoundEvent["via"], string> = {
  presence: "recognised",
  cluster: "matched",
  new: "first time",
};

function hourKey(ms: number): string {
  const d = new Date(ms);
  return `${d.toDateString()} ${d.getHours()}`;
}

function hourLabel(ms: number): string {
  const d = new Date(ms);
  const h = d.getHours().toString().padStart(2, "0");
  const today = new Date().toDateString() === d.toDateString();
  return `${today ? "" : `${d.toLocaleDateString(undefined, { weekday: "short" })} `}${h}:00`;
}

/** Night overview + chronological log grouped by hour. Every event can be replayed. */
export function ActivityList() {
  const ws = useWorkspace();
  const focusEvent = useStore((s) => s.focusEvent);
  const highlight = useStore((s) => s.highlightEventId);
  const listRef = useRef<HTMLDivElement>(null);
  const byId = new Map(ws.profiles.map((p) => [p.id, p]));

  const pick = (e: SoundEvent) => {
    focusEvent(e);
    listRef.current
      ?.querySelector(`[data-event="${e.id}"]`)
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  if (ws.events.length === 0) {
    return (
      <Typography variant="body2" sx={{ p: 2, color: "text.secondary" }}>
        Detections will appear here as they happen, each with a few seconds of audio to listen to.
      </Typography>
    );
  }

  const groups: { key: string; label: string; events: SoundEvent[] }[] = [];
  for (const ev of ws.events.slice(0, 400)) {
    const key = hourKey(ev.start);
    const last = groups[groups.length - 1];
    if (groups.length > 0 && last.key === key) last.events.push(ev);
    else groups.push({ key, label: hourLabel(ev.start), events: [ev] });
  }

  return (
    <Box>
      <NightTimeline onPick={pick} />
      <Box ref={listRef} sx={{ px: 1.5, pb: 1.5 }}>
        {groups.map((g) => (
          <Box key={g.key}>
            <Typography
              variant="overline"
              sx={{ display: "flex", justifyContent: "space-between", color: "text.secondary", pt: 1.5 }}
            >
              <span>{g.label}</span>
              <span>{g.events.length}</span>
            </Typography>
            {g.events.map((ev) => {
              const p = byId.get(ev.profileId);
              if (!p) return null;
              return (
                <Box
                  key={ev.id}
                  data-event={ev.id}
                  onClick={() => {
                    focusEvent(ev);
                  }}
                  sx={{
                    display: "grid",
                    gridTemplateColumns: "1fr auto",
                    columnGap: 1.25,
                    alignItems: "center",
                    py: 0.75,
                    px: 1,
                    mx: -1,
                    borderRadius: 2,
                    cursor: "pointer",
                    bgcolor: highlight === ev.id ? tokens.surfaceHover : "transparent",
                    "&:hover": { bgcolor: tokens.surfaceHover },
                    opacity: p.muted ? 0.5 : 1,
                  }}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Box sx={{ display: "flex", gap: 1, alignItems: "baseline" }}>
                      <Typography sx={{ fontSize: 13, fontWeight: 600 }} noWrap>
                        {p.name}
                      </Typography>
                      <Typography variant="caption" sx={{ color: "text.disabled" }} noWrap>
                        {VIA[ev.via]}
                        {ev.via !== "new" ? ` ${Math.round(ev.confidence * 100)} %` : ""}
                      </Typography>
                    </Box>
                    <Typography
                      variant="caption"
                      sx={{ color: "text.secondary", fontFamily: tokens.mono, fontSize: 11 }}
                      noWrap
                    >
                      {clockTime(ev.start)} · {formatDuration(ev.t1 - ev.t0)} · +{ev.peakExcessDb.toFixed(0)}{" "}
                      dB
                      {ev.freqHi > 0 ? ` · ${formatHz(ev.freqLo)}–${formatHz(ev.freqHi)}` : ""}
                    </Typography>
                  </Box>
                  {ev.snippetId ? (
                    <PlayButton
                      id={ev.id}
                      label={`Play ${p.name}`}
                      onPlay={() => {
                        void playEvent(ev, p, ws);
                      }}
                    />
                  ) : (
                    <span />
                  )}
                </Box>
              );
            })}
          </Box>
        ))}
      </Box>
    </Box>
  );
}
