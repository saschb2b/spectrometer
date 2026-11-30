"use client";

import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import PauseRoundedIcon from "@mui/icons-material/PauseRounded";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import { tokens } from "@/app/theme";
import { usePlayer } from "@/lib/player";

/**
 * Round play/pause button with a progress ring — for compact rows (activity log, clips). The ring
 * fills while this item plays; the docked bar has the full controls.
 */
export function PlayButton({
  id,
  onPlay,
  size = 32,
  label = "Play",
}: {
  id: string;
  onPlay: () => void;
  size?: number;
  label?: string;
}) {
  const p = usePlayer();
  const active = p.id === id;
  const progress = active && p.duration > 0 ? p.time / p.duration : 0;
  const r = size / 2 - 1.5;
  const c = 2 * Math.PI * r;
  return (
    <ButtonBase
      aria-label={active && p.playing ? "Pause" : label}
      onClick={(e) => {
        e.stopPropagation();
        onPlay();
      }}
      sx={{
        position: "relative",
        width: size,
        height: size,
        borderRadius: "50%",
        flexShrink: 0,
        color: tokens.text,
        bgcolor: active ? "rgba(255,255,255,0.1)" : tokens.surfaceHover,
        "&:hover": { bgcolor: "rgba(255,255,255,0.12)" },
      }}
    >
      <Box component="svg" viewBox={`0 0 ${size} ${size}`} sx={{ position: "absolute", inset: 0 }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={tokens.border} strokeWidth={2} />
        {active ? (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={tokens.text}
            strokeWidth={2}
            strokeDasharray={c}
            strokeDashoffset={c * (1 - progress)}
            strokeLinecap="round"
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        ) : null}
      </Box>
      {active && p.playing ? (
        <PauseRoundedIcon sx={{ fontSize: size * 0.55 }} />
      ) : (
        <PlayArrowRoundedIcon sx={{ fontSize: size * 0.6 }} />
      )}
    </ButtonBase>
  );
}
