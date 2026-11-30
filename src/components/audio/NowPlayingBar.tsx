"use client";

import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Slider from "@mui/material/Slider";
import Typography from "@mui/material/Typography";
import Tooltip from "@mui/material/Tooltip";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import DownloadRoundedIcon from "@mui/icons-material/DownloadRounded";
import { tokens } from "@/app/theme";
import { formatClock, player, usePlayer } from "@/lib/player";
import { ModeSwitch } from "./ModeSwitch";
import { PlayButton } from "./PlayButton";

/** Docked transport: always shows what is playing, where it is, and lets you scrub or switch version. */
export function NowPlayingBar() {
  const p = usePlayer();
  if (!p.id) return null;
  const id = p.id;
  return (
    <Box
      role="region"
      aria-label="Now playing"
      sx={{
        position: "fixed",
        left: "50%",
        bottom: 16,
        transform: "translateX(-50%)",
        width: "min(720px, calc(100vw - 32px))",
        zIndex: 1200,
        display: "flex",
        alignItems: "center",
        gap: 1.5,
        px: 1.5,
        py: 1,
        borderRadius: 3,
        bgcolor: tokens.surfaceRaised,
        border: `1px solid ${tokens.borderStrong}`,
        boxShadow: "0 16px 48px rgba(0,0,0,0.55)",
      }}
    >
      <PlayButton
        id={id}
        size={40}
        onPlay={() => {
          player.toggle();
        }}
      />
      <Box sx={{ minWidth: 0, width: 150, flexShrink: 0 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography sx={{ fontWeight: 600, fontSize: 13.5 }} noWrap>
            {p.label}
          </Typography>
        </Box>
        <Typography variant="caption" sx={{ color: "text.secondary", fontFamily: tokens.mono }}>
          {formatClock(p.time)} / {formatClock(p.duration)}
        </Typography>
      </Box>
      <Slider
        size="small"
        aria-label="Position"
        min={0}
        max={Math.max(0.01, p.duration)}
        step={0.01}
        value={Math.min(p.time, p.duration)}
        onChange={(_, v) => {
          player.seek(v / Math.max(0.01, p.duration));
        }}
        sx={{
          flex: 1,
          color: tokens.text,
          "& .MuiSlider-thumb": { width: 12, height: 12 },
          "& .MuiSlider-rail": { opacity: 0.25 },
        }}
      />
      <Box sx={{ display: { xs: "none", sm: "block" } }}>{p.canIsolate ? <ModeSwitch /> : null}</Box>
      <Tooltip title="Download this version as WAV (32-bit float, not levelled)">
        <span>
          <IconButton
            aria-label="Download WAV"
            disabled={p.loading}
            onClick={() => {
              player.download();
            }}
          >
            <DownloadRoundedIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
      <IconButton
        aria-label="Close player"
        onClick={() => {
          player.close();
        }}
      >
        <CloseRoundedIcon fontSize="small" />
      </IconButton>
    </Box>
  );
}
