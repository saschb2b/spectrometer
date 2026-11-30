"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import FiberManualRecordRoundedIcon from "@mui/icons-material/FiberManualRecordRounded";
import PauseRoundedIcon from "@mui/icons-material/PauseRounded";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import StopRoundedIcon from "@mui/icons-material/StopRounded";
import TuneRoundedIcon from "@mui/icons-material/TuneRounded";
import VerifiedRoundedIcon from "@mui/icons-material/VerifiedRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import NightsStayRoundedIcon from "@mui/icons-material/NightsStayRounded";
import { tokens } from "@/app/theme";
import { formatDuration } from "@/dsp/units";
import { getEngineIfReady, useStore, useWorkspace } from "@/state/store";
import { Kbd } from "./Panel";

export function Logo() {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1.25 }}>
      <Box component="svg" viewBox="0 0 32 32" sx={{ width: 26, height: 26 }}>
        <rect width="32" height="32" rx="8" fill="#151C27" />
        <g strokeLinecap="round" strokeWidth="2.6">
          <path d="M7 18v-4" stroke="#5B3FD9" />
          <path d="M11.5 22V10" stroke="#8B7CFF" />
          <path d="M16 25V7" stroke="#F472B6" />
          <path d="M20.5 20v-8" stroke="#FB923C" />
          <path d="M25 17v-2" stroke="#F5B841" />
        </g>
      </Box>
      <Typography
        sx={{ fontWeight: 700, letterSpacing: 2.2, fontSize: 13, display: { xs: "none", sm: "block" } }}
      >
        SPECTROMETER
      </Typography>
    </Box>
  );
}

export function TopBar() {
  const status = useStore((s) => s.status);
  const stream = useStore((s) => s.stream);
  const live = useStore((s) => s.live);
  const tick = useStore((s) => s.tick);
  const calibration = useStore((s) => s.settings.calibration);
  const wake = useStore((s) => s.wake);
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const baselineSec = useStore((s) => s.settings.baselineSec);
  const { stop, goLive, freezeAt, captureBaseline, cancelBaseline, toggleRecording, setSettingsOpen } =
    useStore.getState();
  const ws = useWorkspace();
  const baselineProgress = tick?.baselineProgress ?? null;
  const recording = tick?.recordingSec ?? null;
  const running = status === "running" && stream !== null;

  const statusChip = !running
    ? { label: status === "starting" ? "CONNECTING" : "IDLE", color: tokens.textDim }
    : live
      ? { label: "LIVE", color: tokens.live }
      : { label: "REVIEW", color: tokens.warn };

  return (
    <Box
      component="header"
      sx={{
        display: "flex",
        alignItems: "center",
        gap: { xs: 1, sm: 2 },
        px: { xs: 1.25, sm: 2 },
        height: 56,
        borderBottom: `1px solid ${tokens.border}`,
        bgcolor: "rgba(8,11,16,0.85)",
        backdropFilter: "blur(10px)",
        flexShrink: 0,
      }}
    >
      <Logo />
      <ToggleButtonGroup
        size="small"
        exclusive
        value={view}
        onChange={(_, v: "live" | "lab" | null) => {
          if (v) setView(v);
        }}
        aria-label="View"
      >
        <ToggleButton value="live" sx={{ px: 1.5 }}>
          Live
        </ToggleButton>
        <Tooltip
          title={
            <>
              Organise and inspect sources<Kbd>L</Kbd>
            </>
          }
        >
          <ToggleButton value="lab" sx={{ px: 1.5 }}>
            Lab
          </ToggleButton>
        </Tooltip>
      </ToggleButtonGroup>
      <Box sx={{ width: "1px", height: 24, bgcolor: tokens.border }} />
      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <Box
          sx={{
            width: 8,
            height: 8,
            borderRadius: "50%",
            bgcolor: statusChip.color,
            boxShadow: running && live ? `0 0 10px ${tokens.live}` : "none",
          }}
        />
        <Typography sx={{ fontSize: 12, fontWeight: 700, letterSpacing: 1, color: statusChip.color }}>
          {statusChip.label}
        </Typography>
      </Box>
      {running ? (
        <Box sx={{ display: { xs: "none", md: "flex" }, alignItems: "center", gap: 1, minWidth: 0 }}>
          <Typography variant="body2" sx={{ color: "text.secondary" }} noWrap>
            {stream.deviceLabel}
          </Typography>
          <Typography
            variant="body2"
            sx={{ color: "text.disabled", fontFamily: tokens.mono, fontSize: 12 }}
            noWrap
          >
            {(stream.sampleRate / 1000).toFixed(1)} kHz · 0–{(stream.sampleRate / 2000).toFixed(1)} kHz · FFT{" "}
            {stream.fftSize} ({(stream.sampleRate / stream.fftSize).toFixed(2)} Hz)
          </Typography>
          {stream.processingWarnings.length > 0 ? (
            <Tooltip
              title={`The browser kept ${stream.processingWarnings.join(", ")} enabled. Measurements may be altered.`}
            >
              <WarningAmberRoundedIcon sx={{ color: tokens.warn, fontSize: 18 }} />
            </Tooltip>
          ) : null}
        </Box>
      ) : null}
      <Box sx={{ flex: 1 }} />
      {running ? (
        <Tooltip
          title={
            wake === "on"
              ? "Keeping the screen awake while listening. Keep this tab open and the computer plugged in overnight."
              : "The screen may go to sleep and stop listening. Disable sleep in your power settings for overnight monitoring."
          }
        >
          <NightsStayRoundedIcon
            sx={{
              fontSize: 18,
              color: wake === "on" ? "text.secondary" : tokens.warn,
              display: { xs: "none", sm: "block" },
            }}
          />
        </Tooltip>
      ) : null}
      <Tooltip
        title={
          calibration ? `Calibration ${calibration.fileName}` : "No calibration file loaded — levels in dBFS"
        }
      >
        <Chip
          size="small"
          icon={calibration ? <VerifiedRoundedIcon sx={{ fontSize: 15 }} /> : undefined}
          label={
            calibration
              ? `Calibrated${calibration.serial ? ` · ${calibration.serial}` : ""}`
              : "Uncalibrated · dBFS"
          }
          onClick={() => {
            setSettingsOpen(true);
          }}
          sx={{
            display: { xs: "none", lg: "flex" },
            bgcolor: tokens.surfaceHover,
            color: "text.secondary",
            "& .MuiChip-icon": { color: calibration ? tokens.live : "inherit" },
          }}
        />
      </Tooltip>
      {running ? (
        <>
          {baselineProgress !== null ? (
            <Button
              variant="outlined"
              color="inherit"
              onClick={cancelBaseline}
              sx={{ position: "relative", overflow: "hidden", minWidth: 170 }}
            >
              <Box
                sx={{
                  position: "absolute",
                  inset: 0,
                  width: `${baselineProgress * 100}%`,
                  bgcolor: "rgba(148,163,184,0.18)",
                  transition: "width 120ms linear",
                }}
              />
              <Box component="span" sx={{ position: "relative" }}>
                Capturing baseline… {Math.round(baselineProgress * 100)}%
              </Box>
            </Button>
          ) : (
            <Tooltip
              title={
                <>
                  Stay quiet: averages {baselineSec} s of the room at rest<Kbd>B</Kbd>
                </>
              }
            >
              <Button
                variant={ws.baseline ? "outlined" : "contained"}
                color={ws.baseline ? "inherit" : "primary"}
                onClick={captureBaseline}
              >
                <Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>
                  {ws.baseline ? "Recapture baseline" : "Capture baseline"}
                </Box>
                <Box component="span" sx={{ display: { xs: "inline", sm: "none" } }}>
                  Baseline
                </Box>
              </Button>
            </Tooltip>
          )}
          <Tooltip
            title={
              <>
                {recording !== null ? "Stop recording" : "Record a time frame"}
                <Kbd>R</Kbd>
              </>
            }
          >
            <Button
              variant="outlined"
              color={recording !== null ? "error" : "inherit"}
              onClick={toggleRecording}
              startIcon={
                <FiberManualRecordRoundedIcon
                  sx={{
                    color: tokens.danger,
                    animation: recording !== null ? "blink 1s steps(2) infinite" : "none",
                    "@keyframes blink": { "50%": { opacity: 0.2 } },
                  }}
                />
              }
              sx={{
                minWidth: { xs: 40, sm: 92 },
                "& .MuiButton-startIcon": { mr: { xs: 0, sm: 1 } },
                fontFamily: recording !== null ? tokens.mono : undefined,
              }}
            >
              {recording !== null ? (
                formatDuration(recording)
              ) : (
                <Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>
                  Record
                </Box>
              )}
            </Button>
          </Tooltip>
          <Tooltip
            title={
              <>
                {live ? "Pause (review)" : "Back to live"}
                <Kbd>Space</Kbd>
              </>
            }
          >
            <IconButton
              onClick={() => {
                const engine = getEngineIfReady();
                if (live) freezeAt(engine?.history.latestTime ?? 0);
                else goLive();
              }}
              sx={{ border: `1px solid ${tokens.borderStrong}` }}
            >
              {live ? <PauseRoundedIcon fontSize="small" /> : <PlayArrowRoundedIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
          <Tooltip title="Stop listening">
            <IconButton onClick={() => void stop()} sx={{ border: `1px solid ${tokens.borderStrong}` }}>
              <StopRoundedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </>
      ) : null}
      <Tooltip
        title={
          <>
            Settings<Kbd>S</Kbd>
          </>
        }
      >
        <IconButton
          onClick={() => {
            setSettingsOpen(true);
          }}
          sx={{ border: `1px solid ${tokens.borderStrong}` }}
        >
          <TuneRoundedIcon fontSize="small" />
        </IconButton>
      </Tooltip>
    </Box>
  );
}
