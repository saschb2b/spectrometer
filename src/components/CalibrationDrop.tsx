"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import UploadFileRoundedIcon from "@mui/icons-material/UploadFileRounded";
import VerifiedRoundedIcon from "@mui/icons-material/VerifiedRounded";
import { tokens } from "@/app/theme";
import { parseCalibration } from "@/dsp/calibration";
import { useStore } from "@/state/store";

/** Drag & drop (or pick) a UMIK-1/REW calibration .txt file. */
export function CalibrationDrop({ compact = false }: { compact?: boolean }) {
  const calibration = useStore((s) => s.settings.calibration);
  const setSettings = useStore((s) => s.setSettings);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  const load = async (file: File | undefined) => {
    if (!file) return;
    try {
      const cal = parseCalibration(await file.text(), file.name);
      setSettings({ calibration: cal });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Box
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => {
        setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void load(e.dataTransfer.files[0]);
      }}
      sx={{
        p: compact ? 1.25 : 1.75,
        borderRadius: 2.5,
        border: `1px dashed ${over ? tokens.accent : calibration ? "rgba(52,211,153,0.5)" : tokens.borderStrong}`,
        bgcolor: over ? "rgba(139,124,255,0.08)" : "transparent",
        display: "flex",
        alignItems: "center",
        gap: 1.5,
      }}
    >
      {calibration ? (
        <VerifiedRoundedIcon sx={{ color: tokens.live }} />
      ) : (
        <UploadFileRoundedIcon sx={{ color: "text.secondary" }} />
      )}
      <Box sx={{ flex: 1, minWidth: 0 }}>
        {calibration ? (
          <>
            <Typography sx={{ fontSize: 13, fontWeight: 600 }} noWrap>
              {calibration.fileName}
            </Typography>
            <Typography variant="caption" sx={{ color: "text.secondary", fontFamily: tokens.mono }}>
              {calibration.serial ? `SN ${calibration.serial} · ` : ""}
              {calibration.sensFactor !== null ? `Sens ${calibration.sensFactor} dB · ` : ""}
              {calibration.points.length} points
            </Typography>
          </>
        ) : (
          <>
            <Typography sx={{ fontSize: 13, fontWeight: 600 }}>Calibration file (optional)</Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              Drop your UMIK-1 / REW <code>.txt</code> here for dB SPL and a flat response.
            </Typography>
          </>
        )}
        {error ? (
          <Typography variant="caption" sx={{ color: "error.main", display: "block" }}>
            {error}
          </Typography>
        ) : null}
      </Box>
      {calibration ? (
        <Button
          color="inherit"
          sx={{ color: "text.secondary" }}
          onClick={() => {
            setSettings({ calibration: null });
          }}
        >
          Remove
        </Button>
      ) : (
        <Button component="label" variant="outlined" color="inherit">
          Choose…
          <input
            hidden
            type="file"
            accept=".txt,.cal,.frd,text/plain"
            onChange={(e) => {
              void load(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </Button>
      )}
    </Box>
  );
}
