"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import FilterCenterFocusRoundedIcon from "@mui/icons-material/FilterCenterFocusRounded";
import VolumeOffRoundedIcon from "@mui/icons-material/VolumeOffRounded";
import { tokens } from "@/app/theme";
import { formatHz } from "@/dsp/units";
import { hexAlpha } from "@/lib/canvas";
import { timeAgo } from "@/lib/format";
import { useNow } from "@/lib/useNow";
import { useStore, useWorkspace } from "@/state/store";
import { SignatureBars } from "../SignatureBars";

/** Gallery of learned sources: one card per sound, unknown clusters first so they get named. */
export function SourcesList() {
  const ws = useWorkspace();
  const tick = useStore((s) => s.tick);
  const selectProfile = useStore((s) => s.selectProfile);
  const isolateId = useStore((s) => s.isolateId);
  const setIsolate = useStore((s) => s.setIsolate);
  const now = useNow();
  const active = new Set((tick?.live ?? []).map((d) => d.profileId));
  const profiles = [...ws.profiles].sort(
    (a, b) => Number(a.named) - Number(b.named) || b.lastSeen - a.lastSeen,
  );

  if (profiles.length === 0) {
    return (
      <Box sx={{ p: 2, color: "text.secondary" }}>
        <Typography variant="body2" sx={{ mb: 1 }}>
          No sources yet.
        </Typography>
        <Typography variant="caption" sx={{ display: "block", lineHeight: 1.6 }}>
          When something stands out from the baseline for a few seconds, it shows up here as an unidentified
          source. Give it a name, and every later occurrence is recognised and counted.
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1, p: 1.25 }}>
      {profiles.map((p) => (
        <Box
          key={p.id}
          onClick={() => {
            selectProfile(p.id);
          }}
          sx={{
            p: 1.25,
            borderRadius: 2.5,
            border: `1px solid ${active.has(p.id) ? hexAlpha(p.color, 0.6) : tokens.border}`,
            bgcolor: active.has(p.id) ? hexAlpha(p.color, 0.08) : "rgba(148,163,184,0.03)",
            cursor: "pointer",
            transition: "border-color 200ms, background-color 200ms",
            "&:hover": { borderColor: hexAlpha(p.color, 0.5) },
            opacity: p.muted ? 0.6 : 1,
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <Box sx={{ width: 10, height: 10, borderRadius: 1, bgcolor: p.color, flexShrink: 0 }} />
            <Typography
              sx={{ fontWeight: 600, fontSize: 13.5, flex: 1, fontStyle: p.named ? "normal" : "italic" }}
              noWrap
            >
              {p.name}
            </Typography>
            {p.muted ? <VolumeOffRoundedIcon sx={{ fontSize: 15, color: "text.disabled" }} /> : null}
            {active.has(p.id) ? (
              <Chip
                size="small"
                label="Active"
                sx={{ bgcolor: hexAlpha(p.color, 0.25), color: p.color, height: 18, fontSize: 10.5 }}
              />
            ) : null}
          </Box>
          <Box sx={{ my: 1 }}>
            <SignatureBars signature={p.signature} color={p.color} height={24} />
          </Box>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <Typography variant="caption" sx={{ color: "text.secondary", flex: 1 }} noWrap>
              {p.occurrences}× · {timeAgo(p.lastSeen, now)}
              {p.freqHi > 0 ? ` · ${formatHz(p.freqLo)}–${formatHz(p.freqHi)}` : ""}
            </Typography>
            <Tooltip title={isolateId === p.id ? "Show everything" : "Isolate in the spectrogram"}>
              <IconButton
                size="small"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsolate(isolateId === p.id ? null : p.id);
                }}
                sx={{
                  width: 26,
                  height: 26,
                  color: isolateId === p.id ? p.color : "text.secondary",
                  bgcolor: isolateId === p.id ? hexAlpha(p.color, 0.18) : "transparent",
                }}
              >
                <FilterCenterFocusRoundedIcon sx={{ fontSize: 17 }} />
              </IconButton>
            </Tooltip>
            {!p.named ? (
              <Button
                size="small"
                variant="contained"
                sx={{ minHeight: 24, py: 0, fontSize: 12 }}
                onClick={(e) => {
                  e.stopPropagation();
                  selectProfile(p.id);
                }}
              >
                Name it
              </Button>
            ) : null}
          </Box>
          {p.tonal.length > 0 ? (
            <Box sx={{ display: "flex", gap: 0.5, mt: 0.75, flexWrap: "wrap" }}>
              {p.tonal.slice(0, 4).map((f) => (
                <Chip
                  key={f}
                  size="small"
                  label={formatHz(f)}
                  sx={{
                    height: 18,
                    fontSize: 10.5,
                    fontFamily: tokens.mono,
                    bgcolor: "rgba(148,163,184,0.1)",
                  }}
                />
              ))}
            </Box>
          ) : null}
        </Box>
      ))}
    </Box>
  );
}
