"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { tokens } from "@/app/theme";
import { formatDuration } from "@/dsp/units";
import { timeAgo } from "@/lib/format";
import { useNow } from "@/lib/useNow";
import { useStore, useWorkspace } from "@/state/store";
import type { SoundProfile } from "@/state/types";
import { SourceDot } from "../SourceDot";
import { FingerprintChart } from "./FingerprintChart";
import { LabSection } from "./LabSection";
import { SoundMap } from "./SoundMap";
import { mergeSuggestions, similarityWord, sourceStats } from "./summary";
import { undoable } from "./undo";

type SortKey = "name" | "count" | "time" | "peak" | "last";

/** Lab start page: what the room sounds like overall, what needs attention, and the sound map. */
export function Overview() {
  const ws = useWorkspace();
  const openInLab = useStore((s) => s.openInLab);
  const now = useNow(30_000);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<SortKey>("last");
  const suggestions = mergeSuggestions(ws.profiles, dismissed).slice(0, 4);
  const unnamed = ws.profiles.filter((p) => !p.named).length;
  const day = ws.events.filter((e) => e.end > now - 86_400_000).length;

  const rows = [...ws.profiles].sort((a, b) => {
    switch (sort) {
      case "name":
        return a.name.localeCompare(b.name);
      case "count":
        return b.occurrences - a.occurrences;
      case "time":
        return b.totalSec - a.totalSec;
      case "peak":
        return b.peakExcessDb - a.peakExcessDb;
      default:
        return b.lastSeen - a.lastSeen;
    }
  });

  if (ws.profiles.length === 0) {
    return (
      <Box sx={{ p: 4, maxWidth: 560 }}>
        <Typography variant="h2" sx={{ mb: 1 }}>
          The lab is empty
        </Typography>
        <Typography sx={{ color: "text.secondary", lineHeight: 1.6 }}>
          Sources appear here once the live view has detected something. Start listening, capture a baseline
          in a quiet moment and let it run — then come back to name, check and compare what it found.
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ p: { xs: 2, md: 3 }, display: "flex", flexDirection: "column", gap: 3, maxWidth: 1200 }}>
      <Box>
        <Typography variant="h2">Your room</Typography>
        <Typography sx={{ color: "text.secondary", mt: 0.5 }}>
          {ws.profiles.length} sources · {day} events in the last 24 h
          {unnamed > 0 ? ` · ${unnamed} waiting for a name` : ""}
          {suggestions.length > 0 ? ` · ${suggestions.length} possible duplicates` : ""}
        </Typography>
      </Box>

      {suggestions.length > 0 ? (
        <LabSection
          title="Same sound?"
          hint="These sources have very similar fingerprints. Merging keeps all their events."
        >
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: "1fr 1fr" }, gap: 1.5 }}>
            {suggestions.map((s) => (
              <Box key={s.key} sx={{ p: 1.5, border: `1px solid ${tokens.border}`, borderRadius: 2.5 }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1 }}>
                  <SourceDot color={s.a.color} />
                  <Typography sx={{ fontWeight: 600, fontSize: 13.5 }} noWrap>
                    {s.a.name}
                  </Typography>
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>
                    &amp;
                  </Typography>
                  <SourceDot color={s.b.color} />
                  <Typography sx={{ fontWeight: 600, fontSize: 13.5, flex: 1 }} noWrap>
                    {s.b.name}
                  </Typography>
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>
                    {similarityWord(s.score)}
                  </Typography>
                </Box>
                <FingerprintChart
                  height={90}
                  series={[
                    { label: s.a.name, values: s.a.signature, color: s.a.color },
                    { label: s.b.name, values: s.b.signature, color: s.b.color, dashed: true },
                  ]}
                />
                <Box sx={{ display: "flex", gap: 1, mt: 1, justifyContent: "flex-end" }}>
                  <Button
                    color="inherit"
                    onClick={() => {
                      setDismissed(new Set([...dismissed, s.key]));
                    }}
                  >
                    Different
                  </Button>
                  <Button
                    variant="outlined"
                    color="inherit"
                    onClick={() => {
                      openInLab(s.a.id);
                    }}
                  >
                    Compare
                  </Button>
                  <Button
                    variant="contained"
                    onClick={() => {
                      const [from, into] = s.a.occurrences > s.b.occurrences ? [s.b, s.a] : [s.a, s.b];
                      undoable(`Merged ${from.name} into ${into.name}`, () => {
                        useStore.getState().mergeProfile(from.id, into.id);
                      });
                    }}
                  >
                    Same — merge
                  </Button>
                </Box>
              </Box>
            ))}
          </Box>
        </LabSection>
      ) : null}

      <LabSection title="Sources">
        <Box sx={{ overflowX: "auto" }}>
          <Box component="table" sx={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <Box component="thead">
              <Box component="tr">
                {(
                  [
                    ["name", "Source"],
                    ["count", "Events"],
                    ["time", "Total time"],
                    ["peak", "Peak"],
                    ["last", "Last heard"],
                  ] as const
                ).map(([key, label]) => (
                  <Box
                    component="th"
                    key={key}
                    onClick={() => {
                      setSort(key);
                    }}
                    sx={{
                      textAlign: key === "name" ? "left" : "right",
                      fontWeight: 600,
                      fontSize: 11.5,
                      color: sort === key ? "text.primary" : "text.secondary",
                      py: 1,
                      px: 1,
                      cursor: "pointer",
                      borderBottom: `1px solid ${tokens.border}`,
                      whiteSpace: "nowrap",
                    }}
                  >
                    {label}
                    {sort === key ? " ↓" : ""}
                  </Box>
                ))}
              </Box>
            </Box>
            <Box component="tbody">
              {rows.map((p) => (
                <SourceRow key={p.id} p={p} now={now} />
              ))}
            </Box>
          </Box>
        </Box>
      </LabSection>

      <LabSection
        title="Sound map"
        hint="Each dot is one event, placed by its fingerprint. Tight clouds are consistent sources; a cloud in two parts may be two sounds."
      >
        <SoundMap />
      </LabSection>
    </Box>
  );
}

function SourceRow({ p, now }: { p: SoundProfile; now: number }) {
  const openInLab = useStore((s) => s.openInLab);
  const events = useWorkspace().events.filter((e) => e.profileId === p.id);
  const stats = sourceStats(events);
  const cell = { py: 1, px: 1, borderBottom: `1px solid ${tokens.border}`, textAlign: "right" as const };
  return (
    <Box
      component="tr"
      onClick={() => {
        openInLab(p.id);
      }}
      sx={{ cursor: "pointer", "&:hover": { bgcolor: tokens.surfaceHover } }}
    >
      <Box component="td" sx={{ ...cell, textAlign: "left" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <SourceDot color={p.color} />
          <Typography sx={{ fontWeight: 600, fontSize: 13 }} noWrap>
            {p.name}
          </Typography>
          <Typography variant="caption" sx={{ color: "text.disabled" }}>
            {p.kind === "short" ? "Short" : "Continuous"}
          </Typography>
        </Box>
      </Box>
      <Box component="td" sx={{ ...cell, fontFamily: tokens.mono }}>
        {p.occurrences}
      </Box>
      <Box component="td" sx={{ ...cell, fontFamily: tokens.mono }}>
        {formatDuration(p.totalSec)}
        {stats.rhythm.dutyCycle !== null && p.kind !== "short" ? (
          <Box component="span" sx={{ color: "text.secondary" }}>
            {" "}
            · {Math.round(stats.rhythm.dutyCycle * 100)} %
          </Box>
        ) : null}
      </Box>
      <Box component="td" sx={{ ...cell, fontFamily: tokens.mono }}>
        +{Math.round(p.peakExcessDb)} dB
      </Box>
      <Box component="td" sx={{ ...cell, color: "text.secondary" }}>
        {timeAgo(p.lastSeen, now)}
      </Box>
    </Box>
  );
}
