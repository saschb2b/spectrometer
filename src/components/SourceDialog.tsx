"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { tokens } from "@/app/theme";
import { formatDuration, formatHz } from "@/dsp/units";
import { clockTime } from "@/lib/format";
import { PROFILE_COLORS, useStore, useWorkspace } from "@/state/store";
import type { SoundProfile } from "@/state/types";
import { SignatureBars } from "./SignatureBars";
import { SnippetButtons } from "./SnippetButtons";
import { SourceDot } from "./SourceDot";

const SUGGESTIONS = [
  "Fridge",
  "Technical room",
  "Ventilation",
  "Heat pump",
  "Washing machine",
  "Traffic",
  "Neighbours",
];

export function SourceDialog() {
  const id = useStore((s) => s.selectedProfileId);
  const ws = useWorkspace();
  const profile = ws.profiles.find((p) => p.id === id);
  const selectProfile = useStore((s) => s.selectProfile);
  return (
    <Dialog
      open={profile !== undefined}
      onClose={() => {
        selectProfile(null);
      }}
      maxWidth="sm"
      fullWidth
    >
      {profile ? <SourceForm key={profile.id} profile={profile} /> : null}
    </Dialog>
  );
}

function SourceForm({ profile }: { profile: SoundProfile }) {
  const ws = useWorkspace();
  const { updateProfile, deleteProfile, mergeProfile, selectProfile, focusEvent, setIsolate } =
    useStore.getState();
  const [name, setName] = useState(profile.named ? profile.name : "");
  const events = ws.events.filter((e) => e.profileId === profile.id);
  const others = ws.profiles.filter((p) => p.id !== profile.id);
  const latest = events.find((e) => e.snippetId);

  const save = () => {
    const trimmed = name.trim();
    if (trimmed) updateProfile(profile.id, { name: trimmed, named: true });
    selectProfile(null);
  };

  return (
    <>
      <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 2.5, pt: 3 }}>
        <Box sx={{ display: "flex", gap: 1.5, alignItems: "center" }}>
          <SourceDot color={profile.color} size={12} />
          <Typography variant="h2" sx={{ flex: 1 }}>
            {profile.named ? profile.name : "Name this sound"}
          </Typography>
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            {profile.kind === "short"
              ? `Short sound${profile.durationSec ? ` · ≈${profile.durationSec.toFixed(1)} s` : ""}`
              : "Continuous sound"}
          </Typography>
        </Box>
        {latest ? (
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1,
              px: 1.5,
              py: 1,
              borderRadius: 2,
              border: `1px solid ${tokens.border}`,
            }}
          >
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="body2">Listen before you name it</Typography>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                Latest occurrence at {clockTime(latest.start)} · isolated keeps only this source&apos;s
                frequencies
              </Typography>
            </Box>
            <SnippetButtons event={latest} size="medium" />
          </Box>
        ) : null}
        <Box>
          <Typography variant="overline" sx={{ color: "text.secondary" }}>
            Fingerprint · excess over baseline, 20 Hz – 20 kHz
          </Typography>
          <Box
            sx={{
              p: 1.5,
              borderRadius: 2,
              bgcolor: "rgba(0,0,0,0.25)",
              border: `1px solid ${tokens.border}`,
            }}
          >
            <SignatureBars signature={profile.signature} color={profile.color} height={64} />
            <Box sx={{ display: "flex", justifyContent: "space-between", mt: 0.5 }}>
              {["20", "100", "1k", "10k", "20k"].map((t) => (
                <Typography key={t} sx={{ fontSize: 10, fontFamily: tokens.mono, color: "text.disabled" }}>
                  {t}
                </Typography>
              ))}
            </Box>
          </Box>
          {profile.tonal.length > 0 ? (
            <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap", mt: 1, alignItems: "center" }}>
              <Typography variant="caption" sx={{ color: "text.secondary", mr: 0.5 }}>
                Tonal components
              </Typography>
              {profile.tonal.map((f) => (
                <Chip key={f} size="small" label={formatHz(f)} sx={{ fontFamily: tokens.mono }} />
              ))}
            </Box>
          ) : null}
        </Box>

        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 1 }}>
          {[
            ["Occurrences", String(profile.occurrences)],
            ["Total time", formatDuration(profile.totalSec)],
            ["Peak excess", `+${profile.peakExcessDb.toFixed(0)} dB`],
          ].map(([k, v]) => (
            <Box key={k} sx={{ p: 1.25, borderRadius: 2, border: `1px solid ${tokens.border}` }}>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                {k}
              </Typography>
              <Typography sx={{ fontFamily: tokens.mono, fontWeight: 600 }}>{v}</Typography>
            </Box>
          ))}
        </Box>

        <TextField
          autoFocus
          label="Name"
          placeholder={profile.name}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
          }}
          size="small"
        />
        <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap", mt: -1.5 }}>
          {SUGGESTIONS.map((s) => (
            <Chip
              key={s}
              size="small"
              label={s}
              variant="outlined"
              onClick={() => {
                setName(s);
              }}
            />
          ))}
        </Box>

        <Box>
          <Typography variant="overline" sx={{ color: "text.secondary" }}>
            Colour
          </Typography>
          <Box sx={{ display: "flex", gap: 1 }}>
            {PROFILE_COLORS.map((c) => (
              <Box
                key={c}
                role="button"
                aria-label={`Colour ${c}`}
                onClick={() => {
                  updateProfile(profile.id, { color: c });
                }}
                sx={{
                  width: 22,
                  height: 22,
                  borderRadius: 1,
                  bgcolor: c,
                  cursor: "pointer",
                  outline: profile.color === c ? "2px solid #fff" : "none",
                  outlineOffset: 2,
                }}
              />
            ))}
          </Box>
        </Box>

        <Box sx={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
          <FormControlLabel
            control={
              <Switch
                checked={profile.muted}
                onChange={(_, v) => {
                  updateProfile(profile.id, { muted: v });
                }}
              />
            }
            label={<Typography variant="body2">Mute (known, not a disturbance)</Typography>}
          />
          <FormControlLabel
            control={
              <Switch
                checked={profile.learn}
                onChange={(_, v) => {
                  updateProfile(profile.id, { learn: v });
                }}
              />
            }
            label={<Typography variant="body2">Keep learning from new occurrences</Typography>}
          />
        </Box>

        {others.length > 0 ? (
          <TextField
            select
            size="small"
            label="Same sound as…"
            value=""
            helperText="Merges this source into another one, including its history."
            onChange={(e) => {
              mergeProfile(profile.id, e.target.value);
            }}
          >
            {others.map((o) => (
              <MenuItem key={o.id} value={o.id}>
                <Box sx={{ width: 10, height: 10, borderRadius: 0.5, bgcolor: o.color, mr: 1 }} />
                {o.name}
              </MenuItem>
            ))}
          </TextField>
        ) : null}

        {events.length > 0 ? (
          <Box>
            <Typography variant="overline" sx={{ color: "text.secondary" }}>
              Occurrences · listen as recorded or isolated
            </Typography>
            <Box sx={{ display: "flex", flexDirection: "column", maxHeight: 200, overflowY: "auto" }}>
              {events.slice(0, 20).map((e) => (
                <Box
                  key={e.id}
                  onClick={() => {
                    focusEvent(e);
                    selectProfile(null);
                  }}
                  sx={{
                    display: "grid",
                    gridTemplateColumns: "1fr auto",
                    alignItems: "center",
                    px: 1,
                    py: 0.25,
                    borderRadius: 1,
                    cursor: "pointer",
                    "&:hover": { bgcolor: tokens.surfaceHover },
                  }}
                >
                  <Box
                    sx={{
                      display: "flex",
                      gap: 2,
                      fontFamily: tokens.mono,
                      fontSize: 12,
                      color: "text.secondary",
                    }}
                  >
                    <span>{clockTime(e.start)}</span>
                    <span>{formatDuration(e.t1 - e.t0)}</span>
                    <span>+{e.peakExcessDb.toFixed(0)} dB</span>
                    <span>{e.via === "new" ? "first seen" : `${Math.round(e.confidence * 100)}%`}</span>
                  </Box>
                  <SnippetButtons event={e} />
                </Box>
              ))}
            </Box>
          </Box>
        ) : null}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button
          color="error"
          onClick={() => {
            deleteProfile(profile.id);
          }}
        >
          Forget this source
        </Button>
        <Box sx={{ flex: 1 }} />
        <Button
          color="inherit"
          onClick={() => {
            setIsolate(profile.id);
            selectProfile(null);
          }}
        >
          Isolate in spectrogram
        </Button>
        <Button
          color="inherit"
          onClick={() => {
            useStore.getState().openInLab(profile.id);
          }}
        >
          Open in Lab
        </Button>
        <Button
          color="inherit"
          onClick={() => {
            selectProfile(null);
          }}
        >
          Close
        </Button>
        <Button variant="contained" onClick={save} disabled={!name.trim()}>
          Save name
        </Button>
      </DialogActions>
    </>
  );
}
