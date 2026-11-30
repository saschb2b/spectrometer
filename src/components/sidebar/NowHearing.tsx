"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { tokens } from "@/app/theme";
import { formatDuration, formatHz } from "@/dsp/units";
import { useStore, useWorkspace } from "@/state/store";
import { SourceDot } from "../SourceDot";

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
      <Typography variant="overline" sx={{ color: "text.secondary" }}>
        Now hearing
      </Typography>
      {live.length === 0 ? (
        <Typography variant="body2" sx={{ color: "text.secondary", py: 1 }}>
          {!running
            ? "Not listening."
            : ws.baseline
              ? "Quiet — the room matches its baseline."
              : "Listening for anything that stands out."}
        </Typography>
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column", mt: 0.5 }}>
          {live.map((d) => {
            const p = d.profileId ? ws.profiles.find((x) => x.id === d.profileId) : undefined;
            const guess = d.guess ? ws.profiles.find((x) => x.id === d.guess?.profileId) : undefined;
            const duration = Math.max(0, (tick?.time ?? d.t0) - d.t0);
            const title = p ? p.name : d.kind === "short" ? "Short sound" : "Unidentified sound";
            const detail = p
              ? `${confidenceWord(d.confidence)} · ${Math.round(d.confidence * 100)} %`
              : guess && d.guess && d.guess.score >= 0.55
                ? `Resembles ${guess.name}`
                : d.kind === "short"
                  ? "Will be matched when it ends"
                  : "Analysing";
            return (
              <Box
                key={d.key}
                onClick={() => {
                  if (p) selectProfile(p.id);
                }}
                sx={{
                  display: "grid",
                  gridTemplateColumns: "auto 1fr auto",
                  columnGap: 1.25,
                  alignItems: "center",
                  py: 1,
                  borderTop: `1px solid ${tokens.border}`,
                  "&:first-of-type": { borderTop: "none" },
                  cursor: p ? "pointer" : "default",
                  opacity: p?.muted ? 0.5 : 1,
                }}
              >
                <SourceDot color={p?.color ?? tokens.textDim} live />
                <Typography sx={{ fontWeight: 600, fontSize: 13.5 }} noWrap>
                  {title}
                </Typography>
                <Typography sx={{ fontFamily: tokens.mono, fontSize: 12, color: "text.secondary" }}>
                  {formatDuration(duration)}
                </Typography>
                <span />
                <Typography variant="caption" sx={{ color: "text.secondary" }} noWrap>
                  {detail}
                  {d.freqHi > 0 ? ` · ${formatHz(d.freqLo)}–${formatHz(d.freqHi)}` : ""}
                </Typography>
                {p && !p.named ? (
                  <Button
                    size="small"
                    color="inherit"
                    sx={{ minHeight: 24, py: 0, color: "text.secondary" }}
                    onClick={(e) => {
                      e.stopPropagation();
                      selectProfile(p.id);
                    }}
                  >
                    Name
                  </Button>
                ) : (
                  <span />
                )}
              </Box>
            );
          })}
        </Box>
      )}
    </Box>
  );
}
