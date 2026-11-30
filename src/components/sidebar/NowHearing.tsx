"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import GraphicEqRoundedIcon from "@mui/icons-material/GraphicEqRounded";
import { tokens } from "@/app/theme";
import { formatDuration, formatHz } from "@/dsp/units";
import { hexAlpha } from "@/lib/canvas";
import { useStore, useWorkspace } from "@/state/store";

function confidenceWord(c: number): string {
  if (c >= 0.85) return "Very likely";
  if (c >= 0.7) return "Likely";
  if (c >= 0.55) return "Possibly";
  return "Weak match";
}

/** What the room sounds like right now — live recognitions, like faces in a camera feed. */
export function NowHearing() {
  const tick = useStore((s) => s.tick);
  const running = useStore((s) => s.stream !== null);
  const selectProfile = useStore((s) => s.selectProfile);
  const ws = useWorkspace();
  const live = tick?.live ?? [];

  return (
    <Box>
      <Typography variant="overline" sx={{ color: "text.secondary", px: 0.5 }}>
        Now hearing
      </Typography>
      <Box sx={{ display: "flex", flexDirection: "column", gap: 1, mt: 0.5 }}>
        {live.length === 0 ? (
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1.25,
              p: 1.5,
              borderRadius: 2.5,
              border: `1px dashed ${tokens.borderStrong}`,
              color: "text.secondary",
            }}
          >
            {running ? (
              <CheckCircleRoundedIcon sx={{ color: tokens.live, fontSize: 20 }} />
            ) : (
              <GraphicEqRoundedIcon sx={{ fontSize: 20 }} />
            )}
            <Typography variant="body2">
              {!running
                ? "Not listening"
                : ws.baseline
                  ? "Quiet — the room matches its baseline"
                  : "Listening for anything that stands out"}
            </Typography>
          </Box>
        ) : null}
        {live.map((d) => {
          const p = d.profileId ? ws.profiles.find((x) => x.id === d.profileId) : undefined;
          const guess = d.guess ? ws.profiles.find((x) => x.id === d.guess?.profileId) : undefined;
          const color = p?.color ?? "#CBD5E1";
          const duration = Math.max(0, (tick?.time ?? d.t0) - d.t0);
          const title = p ? p.name : "Unidentified sound";
          const subtitle = p
            ? `${confidenceWord(d.confidence)} · ${Math.round(d.confidence * 100)}% match`
            : guess && d.guess && d.guess.score >= 0.55
              ? `Resembles ${guess.name} (${Math.round(d.guess.score * 100)}%)`
              : "Analysing — will become a new source if it lasts";
          return (
            <Box
              key={d.key}
              onClick={() => {
                if (p) selectProfile(p.id);
              }}
              sx={{
                position: "relative",
                p: 1.5,
                borderRadius: 2.5,
                cursor: p ? "pointer" : "default",
                background: `linear-gradient(135deg, ${hexAlpha(color.startsWith("#") ? color : "#CBD5E1", 0.22)}, ${hexAlpha(color.startsWith("#") ? color : "#CBD5E1", 0.05)})`,
                border: `1px solid ${hexAlpha(color, 0.45)}`,
                opacity: p?.muted ? 0.55 : 1,
                overflow: "hidden",
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <Box
                  sx={{
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    bgcolor: color,
                    boxShadow: `0 0 0 0 ${hexAlpha(color, 0.6)}`,
                    animation: "pulse 1.6s infinite",
                    "@keyframes pulse": {
                      "0%": { boxShadow: `0 0 0 0 ${hexAlpha(color, 0.6)}` },
                      "70%": { boxShadow: `0 0 0 8px ${hexAlpha(color, 0)}` },
                      "100%": { boxShadow: `0 0 0 0 ${hexAlpha(color, 0)}` },
                    },
                  }}
                />
                <Typography sx={{ fontWeight: 600, fontSize: 14, flex: 1 }} noWrap>
                  {title}
                </Typography>
                <Typography sx={{ fontFamily: tokens.mono, fontSize: 12, color: "text.secondary" }}>
                  {formatDuration(duration)}
                </Typography>
              </Box>
              <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 0.25 }}>
                {subtitle}
              </Typography>
              <Box
                sx={{
                  display: "flex",
                  gap: 1.5,
                  mt: 1,
                  fontFamily: tokens.mono,
                  fontSize: 11.5,
                  color: "text.primary",
                }}
              >
                <span>+{d.peakExcessDb.toFixed(0)} dB</span>
                {d.freqHi > 0 ? (
                  <span style={{ color: tokens.textDim }}>
                    {formatHz(d.freqLo)} – {formatHz(d.freqHi)}
                  </span>
                ) : null}
              </Box>
              {p && !p.named ? (
                <Button
                  size="small"
                  variant="outlined"
                  color="inherit"
                  sx={{ mt: 1, minHeight: 26 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    selectProfile(p.id);
                  }}
                >
                  Name this sound
                </Button>
              ) : null}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
