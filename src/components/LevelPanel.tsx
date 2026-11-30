"use client";

import Box from "@mui/material/Box";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { tokens } from "@/app/theme";
import type { Weighting } from "@/dsp/units";
import { levelUnit, signedDb } from "@/lib/format";
import { useStore } from "@/state/store";
import { Panel } from "./Panel";

/** Broadband weighted level now, and how far it is above the baseline. */
export function LevelPanel() {
  const tick = useStore((s) => s.tick);
  const settings = useStore((s) => s.settings);
  const setSettings = useStore((s) => s.setSettings);
  const w = settings.weighting;
  const level = tick?.level[w];
  const delta = tick?.deltaDb?.[w] ?? null;
  const unit = levelUnit(settings);
  const calibrated = settings.calibration !== null;
  const meterMin = calibrated ? 10 : -100;
  const meterMax = calibrated ? 100 : -10;
  const frac = level !== undefined ? Math.max(0, Math.min(1, (level - meterMin) / (meterMax - meterMin))) : 0;
  const deltaColor =
    delta === null ? tokens.textDim : delta > 10 ? tokens.danger : delta > 3 ? tokens.warn : tokens.live;
  const verdict =
    delta === null
      ? null
      : delta > 10
        ? "Clearly louder"
        : delta > 3
          ? "Noticeably louder"
          : "Like the quiet room";

  return (
    <Panel
      title={
        <Tooltip
          title={
            calibrated
              ? "dB SPL from the calibration file (124 − Sens Factor + trim)"
              : "Uncalibrated: levels are relative to digital full scale (dBFS). Load a calibration file for dB SPL."
          }
        >
          <Typography variant="subtitle2">Level</Typography>
        </Tooltip>
      }
      actions={
        <ToggleButtonGroup
          size="small"
          exclusive
          value={w}
          onChange={(_, v: Weighting | null) => {
            if (v) setSettings({ weighting: v });
          }}
        >
          {(["A", "C", "Z"] as const).map((x) => (
            <ToggleButton key={x} value={x} sx={{ px: 1 }}>
              {x}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      }
      bodySx={{
        display: "flex",
        flexDirection: "column",
        px: 2,
        py: 1.5,
        gap: 1,
        overflow: "hidden",
        "& > *": { flexShrink: 0 },
      }}
    >
      <Box sx={{ display: "flex", alignItems: "baseline", gap: 1 }}>
        <Typography
          sx={{ fontSize: 40, fontWeight: 600, letterSpacing: -1.5, fontFamily: tokens.mono, lineHeight: 1 }}
        >
          {level !== undefined && level > -199 ? level.toFixed(1) : "––.–"}
        </Typography>
        <Typography sx={{ color: "text.secondary", fontSize: 13 }}>{unit}</Typography>
      </Box>
      <Box>
        <Box
          sx={{
            position: "relative",
            height: 6,
            borderRadius: 3,
            bgcolor: "rgba(148,163,184,0.12)",
            overflow: "hidden",
          }}
        >
          <Box
            sx={{
              position: "absolute",
              top: 0,
              bottom: 0,
              left: 0,
              width: `${frac * 100}%`,
              borderRadius: 3,
              background: "linear-gradient(90deg, #2DD4BF, #8B7CFF 60%, #FF5C8A)",
              transition: "width 120ms linear",
            }}
          />
        </Box>
        <Box sx={{ display: "flex", justifyContent: "space-between", mt: 0.5 }}>
          {[meterMin, meterMax].map((v) => (
            <Typography key={v} sx={{ fontSize: 10, color: "text.disabled", fontFamily: tokens.mono }}>
              {v}
            </Typography>
          ))}
        </Box>
      </Box>
      <Box
        sx={{
          mt: "auto",
          px: 1.5,
          py: 1,
          borderRadius: 2,
          bgcolor: "rgba(148,163,184,0.06)",
          border: `1px solid ${tokens.border}`,
        }}
      >
        <Typography variant="overline" sx={{ color: "text.secondary", display: "block", lineHeight: 1.4 }}>
          vs. baseline
        </Typography>
        {delta !== null ? (
          <Box sx={{ display: "flex", alignItems: "baseline", gap: 1 }}>
            <Typography sx={{ fontFamily: tokens.mono, fontSize: 22, fontWeight: 600, color: deltaColor }}>
              {signedDb(delta)}
              <Box component="span" sx={{ fontSize: 12, color: "text.secondary", ml: 0.5 }}>
                dB
              </Box>
            </Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }} noWrap>
              {verdict}
            </Typography>
          </Box>
        ) : (
          <Typography variant="caption" sx={{ color: "text.secondary", display: "block", lineHeight: 1.4 }}>
            Capture a baseline to compare against the quiet room.
          </Typography>
        )}
      </Box>
    </Panel>
  );
}
