"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { tokens } from "@/app/theme";
import { topClasses } from "@/ml/autoLabel";
import { useAudioSetLabels } from "@/ml/hooks";
import type { SoundProfile } from "@/state/types";
import { LabSection } from "./LabSection";

/** What the sound model hears in a source's clips: the top AudioSet classes with mean probability. */
export function SoundsLike({ profile: p }: { profile: SoundProfile }) {
  const labels = useAudioSetLabels();
  if (!p.ml || !labels) return null;
  const top = topClasses(p.ml.meanProbs, labels, 4);
  const clips = `${String(p.ml.n)} ${p.ml.n === 1 ? "clip" : "clips"}`;
  return (
    <LabSection
      title="Sounds like"
      hint={`A general sound model (AudioSet, 527 sound types) listened to ${clips} of this source.${
        p.autoNamed ? " The name was chosen from this. Type your own to replace it." : ""
      }`}
    >
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "minmax(120px, max-content) 1fr 48px",
          gap: 1,
          alignItems: "center",
        }}
      >
        {top.map(([i, prob]) => (
          <Row key={i} label={labels[i]} p={prob} />
        ))}
      </Box>
    </LabSection>
  );
}

function Row({ label, p }: { label: string; p: number }) {
  return (
    <>
      <Typography variant="body2" noWrap>
        {label}
      </Typography>
      <Box sx={{ height: 6, borderRadius: 3, bgcolor: tokens.border, overflow: "hidden" }}>
        <Box sx={{ width: `${String(Math.round(p * 100))}%`, height: "100%", bgcolor: tokens.textDim }} />
      </Box>
      <Typography
        sx={{ fontFamily: tokens.mono, fontSize: 12, textAlign: "right", fontVariantNumeric: "tabular-nums" }}
      >
        {Math.round(p * 100)} %
      </Typography>
    </>
  );
}
