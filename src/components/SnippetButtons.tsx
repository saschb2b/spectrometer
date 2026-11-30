"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import FilterCenterFocusRoundedIcon from "@mui/icons-material/FilterCenterFocusRounded";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import StopRoundedIcon from "@mui/icons-material/StopRounded";
import { tokens } from "@/app/theme";
import { isolateAudio, normalize } from "@/dsp/isolateAudio";
import { togglePlayback, usePlaying } from "@/lib/player";
import { loadSnippet } from "@/state/snippets";
import { useWorkspace } from "@/state/store";
import type { SoundEvent } from "@/state/types";

/**
 * Play the audio kept for an event: as recorded, or isolated (only the source's frequency
 * footprint, the room's baseline noise gated out). Both are normalised so quiet rooms are audible.
 */
export function SnippetButtons({ event, size = "small" }: { event: SoundEvent; size?: "small" | "medium" }) {
  const ws = useWorkspace();
  const playing = usePlaying();
  const [busy, setBusy] = useState<"original" | "isolated" | null>(null);
  const [missing, setMissing] = useState(false);
  if (!event.snippetId || missing) return null;
  const snippetId = event.snippetId;

  const play = async (mode: "original" | "isolated") => {
    const key = `${event.id}:${mode}`;
    if (playing === key) {
      togglePlayback(key, new Float32Array(0), 48000);
      return;
    }
    setBusy(mode);
    try {
      const snippet = await loadSnippet(snippetId);
      if (!snippet) {
        setMissing(true);
        return;
      }
      let samples = snippet.samples;
      if (mode === "isolated") {
        const profile = ws.profiles.find((p) => p.id === event.profileId);
        if (profile) {
          samples = isolateAudio(samples, snippet.sampleRate, {
            signature: profile.signature,
            baselineBandDb: ws.baseline?.bandDb ?? null,
          });
        }
      }
      togglePlayback(key, normalize(samples).samples, snippet.sampleRate);
    } finally {
      setBusy(null);
    }
  };

  const btn = (mode: "original" | "isolated", label: string, icon: React.ReactNode) => {
    const active = playing === `${event.id}:${mode}`;
    return (
      <Tooltip title={active ? "Stop" : label}>
        <IconButton
          size={size}
          aria-label={label}
          onClick={(e) => {
            e.stopPropagation();
            void play(mode);
          }}
          sx={{
            width: 28,
            height: 28,
            color: active ? "text.primary" : "text.secondary",
            bgcolor: active ? tokens.surfaceHover : "transparent",
          }}
        >
          {busy === mode ? (
            <CircularProgress size={14} color="inherit" />
          ) : active ? (
            <StopRoundedIcon sx={{ fontSize: 18 }} />
          ) : (
            icon
          )}
        </IconButton>
      </Tooltip>
    );
  };

  return (
    <Box sx={{ display: "flex", gap: 0.25, flexShrink: 0 }}>
      {btn("original", "Play as recorded", <PlayArrowRoundedIcon sx={{ fontSize: 18 }} />)}
      {btn(
        "isolated",
        "Play isolated (only this source's frequencies)",
        <FilterCenterFocusRoundedIcon sx={{ fontSize: 16 }} />,
      )}
    </Box>
  );
}
