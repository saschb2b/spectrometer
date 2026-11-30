"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import FilterCenterFocusRoundedIcon from "@mui/icons-material/FilterCenterFocusRounded";
import VolumeOffRoundedIcon from "@mui/icons-material/VolumeOffRounded";
import { tokens } from "@/app/theme";
import { formatHz } from "@/dsp/units";
import { timeAgo } from "@/lib/format";
import { useNow } from "@/lib/useNow";
import { useStore, useWorkspace } from "@/state/store";
import type { SoundProfile } from "@/state/types";
import { SignatureBars } from "../SignatureBars";
import { SourceDot } from "../SourceDot";

/** Gallery of learned sources: unnamed ones first (they need attention), then by recency. */
export function SourcesList() {
  const ws = useWorkspace();
  const tick = useStore((s) => s.tick);
  const now = useNow();
  const active = new Set((tick?.live ?? []).map((d) => d.profileId));
  const unnamed = ws.profiles.filter((p) => !p.named).sort((a, b) => b.lastSeen - a.lastSeen);
  const named = ws.profiles.filter((p) => p.named).sort((a, b) => b.lastSeen - a.lastSeen);

  if (ws.profiles.length === 0) {
    return (
      <Box sx={{ p: 2, color: "text.secondary" }}>
        <Typography variant="body2" sx={{ mb: 1, color: "text.primary" }}>
          No sources yet
        </Typography>
        <Typography variant="caption" sx={{ display: "block", lineHeight: 1.6 }}>
          Anything that stands out from the baseline becomes a source: hums after a few seconds, knocks and
          thumps right away. Name a source once and every later occurrence is recognised.
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ px: 1.5, pb: 1.5 }}>
      {unnamed.length > 0 ? <Group title={`Needs a name · ${unnamed.length}`} /> : null}
      {unnamed.map((p) => (
        <SourceRow key={p.id} profile={p} active={active.has(p.id)} now={now} />
      ))}
      {named.length > 0 ? <Group title="Known" /> : null}
      {named.map((p) => (
        <SourceRow key={p.id} profile={p} active={active.has(p.id)} now={now} />
      ))}
    </Box>
  );
}

function Group({ title }: { title: string }) {
  return (
    <Typography variant="overline" sx={{ display: "block", color: "text.secondary", pt: 1.5, pb: 0.25 }}>
      {title}
    </Typography>
  );
}

function SourceRow({ profile: p, active, now }: { profile: SoundProfile; active: boolean; now: number }) {
  const selectProfile = useStore((s) => s.selectProfile);
  const isolateId = useStore((s) => s.isolateId);
  const setIsolate = useStore((s) => s.setIsolate);
  const isolated = isolateId === p.id;
  const meta = [
    `${p.occurrences}×`,
    active ? "now" : timeAgo(p.lastSeen, now),
    p.kind === "short" && p.durationSec ? `≈${p.durationSec.toFixed(1)} s` : null,
    p.freqHi > 0 ? `${formatHz(p.freqLo)}–${formatHz(p.freqHi)}` : null,
  ].filter(Boolean);

  return (
    <Box
      onClick={() => {
        selectProfile(p.id);
      }}
      sx={{
        py: 1.25,
        px: 1,
        mx: -1,
        borderRadius: 2,
        cursor: "pointer",
        opacity: p.muted ? 0.55 : 1,
        "&:hover": { bgcolor: tokens.surfaceHover },
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <SourceDot color={p.color} live={active} />
        <Typography sx={{ fontWeight: 600, fontSize: 13.5, flex: 1, minWidth: 0 }} noWrap>
          {p.name}
        </Typography>
        <Typography variant="caption" sx={{ color: "text.disabled" }}>
          {p.kind === "short" ? "Short" : "Continuous"}
        </Typography>
        {p.muted ? <VolumeOffRoundedIcon sx={{ fontSize: 15, color: "text.disabled" }} /> : null}
      </Box>
      <Box sx={{ my: 0.75, pl: 2 }}>
        <SignatureBars signature={p.signature} color={p.color} height={20} />
      </Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, pl: 2 }}>
        <Typography variant="caption" sx={{ color: "text.secondary", flex: 1, minWidth: 0 }} noWrap>
          {meta.join(" · ")}
        </Typography>
        <Tooltip title={isolated ? "Show everything" : "Isolate in the spectrogram"}>
          <IconButton
            aria-label="Isolate"
            onClick={(e) => {
              e.stopPropagation();
              setIsolate(isolated ? null : p.id);
            }}
            sx={{
              width: 26,
              height: 26,
              color: isolated ? "text.primary" : "text.secondary",
              bgcolor: isolated ? tokens.surfaceHover : "transparent",
            }}
          >
            <FilterCenterFocusRoundedIcon sx={{ fontSize: 16 }} />
          </IconButton>
        </Tooltip>
        {!p.named ? (
          <Button
            size="small"
            variant="outlined"
            color="inherit"
            sx={{ minHeight: 24, py: 0, px: 1.25, fontSize: 12 }}
            onClick={(e) => {
              e.stopPropagation();
              selectProfile(p.id);
            }}
          >
            Name
          </Button>
        ) : null}
      </Box>
      {p.tonal.length > 0 ? (
        <Typography
          sx={{ pl: 2, mt: 0.25, fontFamily: tokens.mono, fontSize: 11, color: "text.disabled" }}
          noWrap
        >
          Tonal{" "}
          {p.tonal
            .slice(0, 4)
            .map((f) => formatHz(f))
            .join(" · ")}
        </Typography>
      ) : null}
    </Box>
  );
}
