"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { tokens } from "@/app/theme";
import { formatDuration, formatHz } from "@/dsp/units";
import { timeAgo } from "@/lib/format";
import { useNow } from "@/lib/useNow";
import { PROFILE_COLORS, useStore, useWorkspace } from "@/state/store";
import { CATEGORY_LABELS, type SoundProfile, type SourceCategory } from "@/state/types";
import { SnippetButtons } from "../SnippetButtons";
import { SourceDot } from "../SourceDot";
import { Compare } from "./Compare";
import { FingerprintChart } from "./FingerprintChart";
import { LabSection } from "./LabSection";
import { OccurrenceGallery } from "./OccurrenceGallery";
import { describeSource, fingerprintSpread, sourceStats } from "./summary";
import { WeekHeatmap } from "./WeekHeatmap";

type TabKey = "overview" | "occurrences" | "compare";

export function SourceDetail({ profile }: { profile: SoundProfile }) {
  const [tab, setTab] = useState<TabKey>("overview");
  const ws = useWorkspace();
  const events = ws.events.filter((e) => e.profileId === profile.id);
  const unreviewed = events.filter((e) => !e.verified).length;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", minHeight: 0 }}>
      <Header profile={profile} />
      <Tabs
        value={tab}
        onChange={(_, v: TabKey) => {
          setTab(v);
        }}
        sx={{ px: { xs: 2, md: 3 }, borderBottom: `1px solid ${tokens.border}` }}
      >
        <Tab value="overview" label="Overview" />
        <Tab
          value="occurrences"
          label={`Occurrences · ${events.length}${unreviewed ? ` (${unreviewed} to review)` : ""}`}
        />
        <Tab value="compare" label="Compare" />
      </Tabs>
      <Box sx={{ p: { xs: 2, md: 3 }, maxWidth: 1200 }}>
        {tab === "overview" ? <OverviewTab profile={profile} /> : null}
        {tab === "occurrences" ? <OccurrenceGallery profile={profile} /> : null}
        {tab === "compare" ? <Compare key={profile.id} profile={profile} /> : null}
      </Box>
    </Box>
  );
}

function Header({ profile: p }: { profile: SoundProfile }) {
  const { updateProfile, setIsolate, setView, deleteProfile } = useStore.getState();
  const [name, setName] = useState(p.named ? p.name : "");
  const commit = () => {
    const n = name.trim();
    if (n && n !== p.name) updateProfile(p.id, { name: n, named: true });
  };
  return (
    <Box sx={{ px: { xs: 2, md: 3 }, pt: 2.5, pb: 2, display: "flex", flexDirection: "column", gap: 1.5 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
        <SourceDot color={p.color} size={12} />
        <TextField
          key={p.id}
          variant="standard"
          placeholder={p.named ? undefined : `${p.name} — give it a name`}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
          slotProps={{ htmlInput: { "aria-label": "Source name", style: { fontSize: 22, fontWeight: 600 } } }}
          sx={{
            minWidth: 260,
            flex: 1,
            "& .MuiInput-underline:before": { borderBottomColor: "transparent" },
          }}
        />
        <TextField
          select
          size="small"
          label="Category"
          value={p.category ?? "other"}
          onChange={(e) => {
            updateProfile(p.id, { category: e.target.value as SourceCategory });
          }}
          sx={{ minWidth: 190 }}
        >
          {(Object.keys(CATEGORY_LABELS) as SourceCategory[]).map((c) => (
            <MenuItem key={c} value={c}>
              {CATEGORY_LABELS[c]}
            </MenuItem>
          ))}
        </TextField>
        <Box sx={{ display: "flex", gap: 0.5 }}>
          {PROFILE_COLORS.slice(0, 8).map((c) => (
            <Box
              key={c}
              role="button"
              aria-label={`Colour ${c}`}
              onClick={() => {
                updateProfile(p.id, { color: c });
              }}
              sx={{
                width: 14,
                height: 14,
                borderRadius: "50%",
                bgcolor: c,
                cursor: "pointer",
                outline: p.color === c ? `2px solid ${tokens.text}` : "none",
                outlineOffset: 2,
              }}
            />
          ))}
        </Box>
      </Box>
      <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
        <Tooltip title="Switch to the live view with only this source's frequencies visible">
          <Button
            variant="outlined"
            color="inherit"
            onClick={() => {
              setIsolate(p.id);
              setView("live");
            }}
          >
            Isolate in live view
          </Button>
        </Tooltip>
        <Button
          variant="outlined"
          color="inherit"
          onClick={() => {
            updateProfile(p.id, { muted: !p.muted });
          }}
        >
          {p.muted ? "Unmute" : "Mute"}
        </Button>
        <Button
          variant="outlined"
          color="inherit"
          onClick={() => {
            updateProfile(p.id, { learn: !p.learn });
          }}
        >
          {p.learn ? "Freeze fingerprint" : "Keep learning"}
        </Button>
        <Box sx={{ flex: 1 }} />
        <Button
          color="error"
          onClick={() => {
            if (window.confirm(`Forget ${p.name} and its ${p.occurrences} events? This cannot be undone.`)) {
              deleteProfile(p.id);
            }
          }}
        >
          Forget source
        </Button>
      </Box>
    </Box>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Box>
      <Typography sx={{ fontFamily: tokens.mono, fontSize: 18, fontWeight: 600 }}>{value}</Typography>
      <Typography variant="caption" sx={{ color: "text.secondary" }}>
        {label}
      </Typography>
    </Box>
  );
}

function OverviewTab({ profile: p }: { profile: SoundProfile }) {
  const ws = useWorkspace();
  const updateProfile = useStore((s) => s.updateProfile);
  const now = useNow(30_000);
  const events = ws.events.filter((e) => e.profileId === p.id);
  const stats = sourceStats(events);
  const spread = fingerprintSpread(events);
  const r = stats.rhythm;
  const sample = events.find((e) => e.snippetId);
  const [notes, setNotes] = useState(p.notes ?? "");

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
        <Typography sx={{ fontSize: 15, lineHeight: 1.6, flex: 1 }}>{describeSource(p, stats)}</Typography>
        {sample ? (
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              Listen
            </Typography>
            <SnippetButtons event={sample} size="medium" />
          </Box>
        ) : null}
      </Box>

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "repeat(2, 1fr)", md: "repeat(6, 1fr)" },
          gap: 2,
          py: 1.5,
          borderTop: `1px solid ${tokens.border}`,
          borderBottom: `1px solid ${tokens.border}`,
        }}
      >
        <Stat label="Events" value={String(r.count)} />
        <Stat
          label={p.kind === "short" ? "Typical length" : "Typical run"}
          value={r.medianDurationSec !== null ? formatDuration(r.medianDurationSec) : "—"}
        />
        <Stat
          label="Typical gap"
          value={r.medianIntervalSec !== null ? formatDuration(r.medianIntervalSec) : "—"}
        />
        <Stat
          label="On-time"
          value={r.dutyCycle !== null && p.kind !== "short" ? `${Math.round(r.dutyCycle * 100)} %` : "—"}
        />
        <Stat
          label="Typical excess"
          value={r.medianPeakDb !== null ? `+${Math.round(r.medianPeakDb)} dB` : "—"}
        />
        <Stat label="Last heard" value={r.lastSeen !== null ? timeAgo(r.lastSeen, now) : "—"} />
      </Box>

      <LabSection
        title="Fingerprint"
        hint={
          spread
            ? "How far above the quiet room each frequency band is. Line: learned fingerprint; band: spread of 80 % of its events — a wide band means mixed sounds."
            : "How far above the quiet room each frequency band is."
        }
      >
        <FingerprintChart
          tonal={p.tonal}
          series={[{ label: p.name, values: p.signature, color: p.color, lo: spread?.lo, hi: spread?.hi }]}
        />
        {p.tonal.length > 0 ? (
          <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 1 }}>
            Tonal components (dashed): {p.tonal.map((f) => formatHz(f)).join(" · ")}
          </Typography>
        ) : null}
      </LabSection>

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: "3fr 2fr" }, gap: 2 }}>
        <LabSection title="When it happens" hint="Events per weekday and hour, local time.">
          <WeekHeatmap matrix={stats.matrix} color={p.color} />
        </LabSection>
        <LabSection title="Notes" hint="Where it comes from, who you talked to, what you tried.">
          <TextField
            multiline
            minRows={5}
            fullWidth
            value={notes}
            placeholder="e.g. Compressor of the fridge in the kitchen; louder since the move."
            onChange={(e) => {
              setNotes(e.target.value);
            }}
            onBlur={() => {
              updateProfile(p.id, { notes });
            }}
          />
        </LabSection>
      </Box>
    </Box>
  );
}
