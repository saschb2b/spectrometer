"use client";

import { useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import PauseRoundedIcon from "@mui/icons-material/PauseRounded";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import { tokens } from "@/app/theme";
import { eventClipInfo, playEvent } from "@/lib/eventAudio";
import { formatClock, player, usePlayer } from "@/lib/player";
import { snippetThumbnail } from "@/lib/thumbnail";
import { useStore, useWorkspace } from "@/state/store";
import type { SoundEvent, SoundProfile } from "@/state/types";
import { ModeSwitch } from "./ModeSwitch";

/**
 * The clip's spectrogram is the player: click anywhere to play from there, drag to scrub. A playhead
 * runs across while it plays; the detected event is highlighted inside its pre/post-roll.
 */
export function ClipPlayer({
  event,
  profile,
  height = 96,
  showMode = false,
}: {
  event: SoundEvent;
  profile: SoundProfile | undefined;
  height?: number;
  showMode?: boolean;
}) {
  const ws = useWorkspace();
  const colormap = useStore((s) => s.settings.colormap);
  const p = usePlayer();
  const active = p.id === event.id;
  const [thumb, setThumb] = useState<string | null>(null);
  const [info, setInfo] = useState<{ duration: number; mark: [number, number] | null } | null>(null);
  const dragging = useRef(false);

  useEffect(() => {
    if (!event.snippetId) return;
    let alive = true;
    void snippetThumbnail(event.snippetId, colormap, 240).then((url) => {
      if (alive) setThumb(url);
    });
    void eventClipInfo(event).then((i) => {
      if (alive) setInfo(i);
    });
    return () => {
      alive = false;
    };
  }, [event, colormap]);

  if (!event.snippetId) {
    return (
      <Box sx={{ height, display: "grid", placeItems: "center", bgcolor: "#05070A", borderRadius: 2 }}>
        <Typography variant="caption" sx={{ color: "text.disabled" }}>
          No audio kept for this event
        </Typography>
      </Box>
    );
  }

  const duration = active && p.duration > 0 ? p.duration : (info?.duration ?? 0);
  const progress = active && duration > 0 ? p.time / duration : 0;
  const mark = info?.mark ?? null;
  const pct = (sec: number) => `${duration > 0 ? (sec / duration) * 100 : 0}%`;

  const fractionAt = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  };

  return (
    <Box>
      <Box
        role="slider"
        aria-label={`Play ${profile?.name ?? "event"}`}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(active ? p.time : 0)}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            void playEvent(event, profile, ws);
          }
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          dragging.current = true;
          void playEvent(event, profile, ws, fractionAt(e));
        }}
        onPointerMove={(e) => {
          if (dragging.current && active) player.seek(fractionAt(e));
        }}
        onPointerUp={() => {
          dragging.current = false;
        }}
        onClick={(e) => {
          e.stopPropagation();
        }}
        sx={{
          position: "relative",
          height,
          borderRadius: 2,
          overflow: "hidden",
          cursor: "pointer",
          bgcolor: "#05070A",
          backgroundImage: thumb ? `url(${thumb})` : "none",
          backgroundSize: "100% 100%",
          outline: "none",
          "&:focus-visible": { boxShadow: `0 0 0 2px ${tokens.accent}` },
          "&:hover .clip-play": { opacity: 1 },
        }}
      >
        {/* Pre/post-roll dimmed, the event itself stays bright. */}
        {mark ? (
          <>
            <Box
              sx={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: 0,
                width: pct(mark[0]),
                bgcolor: "rgba(5,7,10,0.55)",
              }}
            />
            <Box
              sx={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: pct(mark[1]),
                right: 0,
                bgcolor: "rgba(5,7,10,0.55)",
              }}
            />
          </>
        ) : null}
        {/* Played part + playhead. */}
        {active ? (
          <>
            <Box
              sx={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: 0,
                width: `${progress * 100}%`,
                bgcolor: "rgba(255,255,255,0.08)",
                pointerEvents: "none",
              }}
            />
            <Box
              sx={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: `calc(${progress * 100}% - 1px)`,
                width: 2,
                bgcolor: tokens.text,
                boxShadow: "0 0 8px rgba(0,0,0,0.6)",
                pointerEvents: "none",
              }}
            />
          </>
        ) : null}
        <Box
          className="clip-play"
          sx={{
            position: "absolute",
            left: "50%",
            top: "50%",
            transform: "translate(-50%, -50%)",
            width: Math.min(48, height * 0.5),
            height: Math.min(48, height * 0.5),
            borderRadius: "50%",
            display: "grid",
            placeItems: "center",
            bgcolor: "rgba(11,15,21,0.78)",
            border: `1px solid rgba(255,255,255,0.18)`,
            color: tokens.text,
            opacity: active && p.playing ? 0 : 1,
            transition: "opacity 150ms",
            pointerEvents: "none",
          }}
        >
          {active && p.loading ? (
            <CircularProgress size={18} color="inherit" />
          ) : active && p.playing ? (
            <PauseRoundedIcon />
          ) : (
            <PlayArrowRoundedIcon />
          )}
        </Box>
        <Typography
          sx={{
            position: "absolute",
            right: 6,
            bottom: 4,
            px: 0.75,
            borderRadius: 1,
            bgcolor: "rgba(11,15,21,0.78)",
            fontFamily: tokens.mono,
            fontSize: 11,
            color: tokens.text,
            pointerEvents: "none",
          }}
        >
          {active ? `${formatClock(p.time)} / ${formatClock(duration)}` : formatClock(duration)}
        </Typography>
      </Box>
      {showMode ? (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, mt: 1 }}>
          <ModeSwitch />
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            {p.mode === "isolated"
              ? "Only this source's frequencies, room noise removed"
              : "Exactly as the microphone heard it"}
            {" · louder than in reality"}
          </Typography>
        </Box>
      ) : null}
    </Box>
  );
}
