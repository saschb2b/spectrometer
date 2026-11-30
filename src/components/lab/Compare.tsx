"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { tokens } from "@/app/theme";
import { signatureSimilarity } from "@/dsp/detector";
import { formatHz } from "@/dsp/units";
import { useStore, useWorkspace } from "@/state/store";
import type { SoundProfile } from "@/state/types";
import { SnippetButtons } from "../SnippetButtons";
import { SourceDot } from "../SourceDot";
import { FingerprintChart } from "./FingerprintChart";
import { LabSection } from "./LabSection";
import { describeSource, similarityWord, sourceStats } from "./summary";
import { undoable } from "./undo";

/** Side-by-side comparison with another source, ending in a merge decision. */
export function Compare({ profile }: { profile: SoundProfile }) {
  const ws = useWorkspace();
  const candidates = ws.profiles
    .filter((p) => p.id !== profile.id)
    .map((p) => ({ p, s: signatureSimilarity(profile.signature, profile.tonal, p.signature, p.tonal) }))
    .sort((a, b) => b.s - a.s);
  const [otherId, setOtherId] = useState<string | null>(null);
  const other = candidates.find((c) => c.p.id === otherId) ?? candidates.at(0);

  if (!other) {
    return (
      <Typography variant="body2" sx={{ color: "text.secondary" }}>
        There is no other source to compare with yet.
      </Typography>
    );
  }
  const o = other.p;
  const shared = profile.tonal.filter((f) => o.tonal.some((g) => Math.abs(g - f) <= f * 0.012 + 0.5));

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
        <Typography variant="body2" sx={{ color: "text.secondary" }}>
          Compare with
        </Typography>
        <TextField
          select
          size="small"
          value={o.id}
          onChange={(e) => {
            setOtherId(e.target.value);
          }}
          sx={{ minWidth: 240 }}
        >
          {candidates.map(({ p, s }) => (
            <MenuItem key={p.id} value={p.id} sx={{ gap: 1 }}>
              <SourceDot color={p.color} />
              {p.name}
              <Typography
                component="span"
                variant="caption"
                sx={{ color: "text.secondary", ml: "auto", pl: 2 }}
              >
                {similarityWord(s)}
              </Typography>
            </MenuItem>
          ))}
        </TextField>
        <Typography sx={{ fontWeight: 600 }}>
          {similarityWord(other.s)}{" "}
          <Typography
            component="span"
            variant="caption"
            sx={{ color: "text.secondary", fontFamily: tokens.mono }}
          >
            {Math.round(other.s * 100)} %
          </Typography>
        </Typography>
      </Box>

      <LabSection title="Fingerprints" hint="Solid: this source. Dashed: the other one.">
        <FingerprintChart
          height={200}
          tonal={shared}
          series={[
            { label: profile.name, values: profile.signature, color: profile.color },
            { label: o.name, values: o.signature, color: o.color, dashed: true },
          ]}
        />
        <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 1 }}>
          {shared.length > 0
            ? `Shared tonal components: ${shared.map((f) => formatHz(f)).join(", ")}`
            : "No shared tonal components."}
          {profile.kind !== o.kind ? " · One is a short sound, the other continuous." : ""}
        </Typography>
      </LabSection>

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, gap: 1.5 }}>
        {[profile, o].map((p) => (
          <Side key={p.id} profile={p} />
        ))}
      </Box>

      <Box sx={{ display: "flex", gap: 1, justifyContent: "flex-end", flexWrap: "wrap" }}>
        <Button
          variant="outlined"
          color="inherit"
          disabled={profile.kind !== o.kind}
          onClick={() => {
            undoable(`Merged ${o.name} into ${profile.name}`, () => {
              useStore.getState().mergeProfile(o.id, profile.id);
            });
          }}
        >
          Merge {o.name} into {profile.name}
        </Button>
      </Box>
    </Box>
  );
}

function Side({ profile }: { profile: SoundProfile }) {
  const ws = useWorkspace();
  const events = ws.events.filter((e) => e.profileId === profile.id);
  const sample = events.find((e) => e.snippetId);
  return (
    <Box sx={{ p: 1.5, border: `1px solid ${tokens.border}`, borderRadius: 2.5 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <SourceDot color={profile.color} />
        <Typography sx={{ fontWeight: 600, flex: 1 }} noWrap>
          {profile.name}
        </Typography>
        {sample ? <SnippetButtons event={sample} /> : null}
      </Box>
      <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.75, lineHeight: 1.5 }}>
        {describeSource(profile, sourceStats(events))}
      </Typography>
    </Box>
  );
}
