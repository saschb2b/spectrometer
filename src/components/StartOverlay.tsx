"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import MicRoundedIcon from "@mui/icons-material/MicRounded";
import HomeRoundedIcon from "@mui/icons-material/HomeRounded";
import { tokens } from "@/app/theme";
import { useStore } from "@/state/store";
import { CalibrationDrop } from "./CalibrationDrop";

const STEPS = [
  ["Connect", "Plug in your measurement mic (UMIK-1 is picked automatically)."],
  ["Baseline", "Capture 10 s of your room at rest — the reference for everything else."],
  ["Name", "Recurring sounds become sources. Name them once; they're recognised from then on."],
];

export function StartOverlay() {
  const status = useStore((s) => s.status);
  const error = useStore((s) => s.error);
  const start = useStore((s) => s.start);
  const hasData = useStore((s) => s.workspaces.mic.profiles.length > 0 || s.workspaces.mic.baseline !== null);

  return (
    <Box
      sx={{
        position: "absolute",
        inset: 0,
        zIndex: 5,
        display: "grid",
        placeItems: "center",
        p: 2,
        background: "radial-gradient(ellipse at 50% 40%, rgba(139,124,255,0.10), rgba(8,11,16,0.72) 70%)",
        backdropFilter: "blur(2px)",
      }}
    >
      <Box
        sx={{
          width: "min(560px, 100%)",
          p: { xs: 2.5, sm: 3.5 },
          borderRadius: 4,
          bgcolor: "rgba(19,26,36,0.92)",
          border: `1px solid ${tokens.borderStrong}`,
          boxShadow: "0 30px 80px rgba(0,0,0,0.55)",
          display: "flex",
          flexDirection: "column",
          gap: 2.25,
        }}
      >
        <Box>
          <Typography variant="h1" sx={{ mb: 0.75 }}>
            Hear what your room is doing.
          </Typography>
          <Typography sx={{ color: "text.secondary", fontSize: 14, lineHeight: 1.6 }}>
            A calibrated, live spectrometer that learns the sounds of your space — the fridge, the hum from
            the machine room below — and labels them every time they come back.
          </Typography>
        </Box>
        <Box sx={{ display: "flex", gap: 1.25, flexWrap: "wrap" }}>
          <Button
            size="large"
            variant="contained"
            startIcon={<MicRoundedIcon />}
            disabled={status === "starting"}
            onClick={() => void start("mic")}
            sx={{ flex: 1, minHeight: 44, fontSize: 14 }}
          >
            {status === "starting" ? "Connecting…" : hasData ? "Resume listening" : "Start microphone"}
          </Button>
          <Button
            size="large"
            variant="outlined"
            color="inherit"
            startIcon={<HomeRoundedIcon />}
            disabled={status === "starting"}
            onClick={() => void start("demo")}
            sx={{ flex: 1, minHeight: 44, fontSize: 14 }}
          >
            Try the demo apartment
          </Button>
        </Box>
        {error ? (
          <Typography sx={{ color: "error.main", fontSize: 13 }} role="alert">
            {error}
          </Typography>
        ) : null}
        <CalibrationDrop compact />
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(3, 1fr)" }, gap: 1.5 }}>
          {STEPS.map(([title, text], i) => (
            <Box key={title}>
              <Typography sx={{ fontSize: 12, fontWeight: 700, color: tokens.accent, mb: 0.25 }}>
                {i + 1}. {title}
              </Typography>
              <Typography
                variant="caption"
                sx={{ color: "text.secondary", lineHeight: 1.5, display: "block" }}
              >
                {text}
              </Typography>
            </Box>
          ))}
        </Box>
        <Typography variant="caption" sx={{ color: "text.disabled", lineHeight: 1.5 }}>
          Audio never leaves your browser. Echo cancellation, noise suppression and auto-gain are switched
          off. On Windows, set the mic to 48 kHz and disable &ldquo;audio enhancements&rdquo; in the sound
          settings.
        </Typography>
      </Box>
    </Box>
  );
}
