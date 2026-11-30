"use client";

import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Slider from "@mui/material/Slider";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import { tokens } from "@/app/theme";
import { listInputs } from "@/audio/engine";
import { splOffset } from "@/dsp/calibration";
import { useStore, useWorkspace } from "@/state/store";
import type { Workspace } from "@/state/types";
import { CalibrationDrop } from "./CalibrationDrop";
import { bridgeEnabled, useBridgeState } from "@/agent/AgentBridge";
import { Kbd } from "./Panel";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
      <Typography variant="overline" sx={{ color: "text.secondary" }}>
        {title}
      </Typography>
      {children}
    </Box>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
        <Typography variant="body2" sx={{ flex: 1 }}>
          {label}
        </Typography>
        {children}
      </Box>
      {hint ? (
        <Typography variant="caption" sx={{ color: "text.disabled", display: "block", mt: 0.25 }}>
          {hint}
        </Typography>
      ) : null}
    </Box>
  );
}

const SHORTCUTS: [string, string][] = [
  ["Space", "Pause / back to live"],
  ["B", "Capture baseline"],
  ["R", "Start / stop recording"],
  ["D", "Δ baseline view"],
  ["F", "Detection boxes"],
  ["H", "Mains-hum guides"],
  ["1 – 4", "10 s / 30 s / 60 s / all"],
  ["S", "Settings"],
  ["Wheel / drag", "Scroll through time"],
  ["Ctrl + wheel", "Zoom time"],
];

export function SettingsDrawer() {
  const open = useStore((s) => s.settingsOpen);
  const settings = useStore((s) => s.settings);
  const stream = useStore((s) => s.stream);
  const ws = useWorkspace();
  const { setSettings, setSettingsOpen, start, clearBaseline, clearHistory, importWorkspace } =
    useStore.getState();
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    listInputs()
      .then((list) => {
        if (!cancelled) setInputs(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, stream]);

  const sr = stream?.sampleRate ?? 48000;
  const det = settings.detector;
  const bridge = useBridgeState();

  const exportData = () => {
    const blob = new Blob([JSON.stringify({ version: 1, workspace: ws }, null, 1)], {
      type: "application/json",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `spectrometer-sources-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };

  const importData = async (file: File | undefined) => {
    if (!file) return;
    const parsed = JSON.parse(await file.text()) as { workspace?: Workspace };
    if (parsed.workspace && Array.isArray(parsed.workspace.profiles)) importWorkspace(parsed.workspace);
  };

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={() => {
        setSettingsOpen(false);
      }}
      slotProps={{ paper: { sx: { width: { xs: "100%", sm: 420 } } } }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          px: 2.5,
          height: 56,
          borderBottom: `1px solid ${tokens.border}`,
        }}
      >
        <Typography variant="h3" sx={{ flex: 1 }}>
          Settings
        </Typography>
        <IconButton
          onClick={() => {
            setSettingsOpen(false);
          }}
        >
          <CloseRoundedIcon fontSize="small" />
        </IconButton>
      </Box>
      <Box sx={{ p: 2.5, display: "flex", flexDirection: "column", gap: 3, overflowY: "auto" }}>
        <Section title="Input">
          <TextField
            select
            size="small"
            label="Microphone"
            value={stream?.kind === "mic" ? (stream.deviceId ?? "") : (settings.deviceId ?? "")}
            onChange={(e) => {
              setSettings({ deviceId: e.target.value || null });
              if (stream?.kind === "mic") void start("mic", e.target.value || null);
            }}
            helperText={
              inputs.length === 0
                ? "Start the microphone once to grant access and list devices."
                : "Measurement mics (UMIK-1 etc.) are picked automatically."
            }
          >
            <MenuItem value="">Automatic</MenuItem>
            {inputs.map((d) => (
              <MenuItem key={d.deviceId} value={d.deviceId}>
                {d.label || "Microphone"}
              </MenuItem>
            ))}
          </TextField>
          {stream ? (
            <Typography variant="caption" sx={{ color: "text.secondary", fontFamily: tokens.mono }}>
              {stream.deviceLabel} · {sr} Hz · usable range 0 – {(sr / 2000).toFixed(1)} kHz
              {stream.processingWarnings.length > 0
                ? ` · ⚠ ${stream.processingWarnings.join(", ")} active`
                : ""}
            </Typography>
          ) : null}
        </Section>

        <Section title="Calibration">
          <CalibrationDrop />
          {settings.calibration ? (
            <Row
              label="Level trim"
              hint={`dB SPL = dBFS + ${splOffset(settings.calibration, settings.trimDb).toFixed(2)} (124 − Sens Factor + trim). Adjust against a 94 dB calibrator or reference meter.`}
            >
              <TextField
                size="small"
                type="number"
                value={settings.trimDb}
                onChange={(e) => {
                  setSettings({ trimDb: Number(e.target.value) || 0 });
                }}
                slotProps={{ htmlInput: { step: 0.1 } }}
                sx={{ width: 96 }}
              />
            </Row>
          ) : null}
        </Section>

        <Section title="Analysis">
          <Row
            label="FFT size"
            hint={`${(sr / settings.fftSize).toFixed(2)} Hz per bin · ${((settings.fftSize / sr) * 1000).toFixed(0)} ms window`}
          >
            <TextField
              select
              size="small"
              value={settings.fftSize}
              onChange={(e) => {
                setSettings({ fftSize: Number(e.target.value) });
              }}
              sx={{ width: 120 }}
            >
              {[2048, 4096, 8192, 16384, 32768].map((n) => (
                <MenuItem key={n} value={n}>
                  {n}
                </MenuItem>
              ))}
            </TextField>
          </Row>
          <Row label="Lowest displayed frequency">
            <ToggleButtonGroup
              size="small"
              exclusive
              value={settings.freqMin}
              onChange={(_, v: number | null) => {
                if (v) setSettings({ freqMin: v });
              }}
            >
              {[10, 20, 50].map((f) => (
                <ToggleButton key={f} value={f}>
                  {f} Hz
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </Row>
          <Box>
            <Typography variant="body2">
              Colour range{" "}
              <Typography
                component="span"
                variant="caption"
                sx={{ color: "text.secondary", fontFamily: tokens.mono }}
              >
                {settings.dbMin} … {settings.dbMax} dB
              </Typography>
            </Typography>
            <Slider
              value={[settings.dbMin, settings.dbMax]}
              min={settings.calibration ? -20 : -160}
              max={settings.calibration ? 140 : 0}
              onChange={(_, v) => {
                const [lo, hi] = v;
                setSettings({ dbMin: lo, dbMax: Math.max(lo + 10, hi), autoRange: false });
              }}
            />
          </Box>
          <Row
            label="Fit colour range automatically"
            hint="Follows the room's noise floor and the loudest recent sounds. Dragging the range turns it off."
          >
            <Switch
              checked={settings.autoRange}
              onChange={(_, v) => {
                setSettings({ autoRange: v });
              }}
            />
          </Row>
          <Row label="Mains frequency (guides)">
            <ToggleButtonGroup
              size="small"
              exclusive
              value={settings.guideHz}
              onChange={(_, v: 50 | 60 | null) => {
                if (v) setSettings({ guideHz: v });
              }}
            >
              <ToggleButton value={50}>50 Hz</ToggleButton>
              <ToggleButton value={60}>60 Hz</ToggleButton>
            </ToggleButtonGroup>
          </Row>
        </Section>

        <Section title="Detection">
          <Box>
            <Typography variant="body2">
              Sensitivity{" "}
              <Typography component="span" variant="caption" sx={{ color: "text.secondary" }}>
                — a band counts when it is {det.thresholdDb} dB above the baseline
              </Typography>
            </Typography>
            <Slider
              value={det.thresholdDb}
              min={3}
              max={18}
              step={0.5}
              marks={[{ value: 6, label: "" }]}
              onChange={(_, v) => {
                setSettings({ detector: { ...det, thresholdDb: v } });
              }}
            />
          </Box>
          <Box>
            <Typography variant="body2">
              Minimum duration{" "}
              <Typography component="span" variant="caption" sx={{ color: "text.secondary" }}>
                {det.minEventSec} s — shorter sounds are ignored
              </Typography>
            </Typography>
            <Slider
              value={det.minEventSec}
              min={1}
              max={20}
              step={0.5}
              onChange={(_, v) => {
                setSettings({ detector: { ...det, minEventSec: v } });
              }}
            />
          </Box>
          <Box>
            <Typography variant="body2">
              Match strictness{" "}
              <Typography component="span" variant="caption" sx={{ color: "text.secondary" }}>
                {Math.round(det.matchThreshold * 100)}% similarity to join an existing source
              </Typography>
            </Typography>
            <Slider
              value={det.matchThreshold}
              min={0.5}
              max={0.95}
              step={0.01}
              onChange={(_, v) => {
                setSettings({ detector: { ...det, matchThreshold: v } });
              }}
            />
          </Box>
          <Row
            label="Ignore below"
            hint="Infrasound drifts with weather, building movement and ventilation. It is not detected below this frequency."
          >
            <ToggleButtonGroup
              size="small"
              exclusive
              value={det.minFreqHz}
              onChange={(_, v: number | null) => {
                if (v) setSettings({ detector: { ...det, minFreqHz: v } });
              }}
            >
              {[20, 30, 45].map((f) => (
                <ToggleButton key={f} value={f}>
                  {f} Hz
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </Row>
          <Row
            label="Short events"
            hint="Knocks, thumps, doors: anything from a fraction of a second up to the minimum duration above."
          >
            <Switch
              checked={det.shortEvents}
              onChange={(_, v) => {
                setSettings({ detector: { ...det, shortEvents: v } });
              }}
            />
          </Row>
          {det.shortEvents ? (
            <Box>
              <Typography variant="body2">
                Shortest event{" "}
                <Typography component="span" variant="caption" sx={{ color: "text.secondary" }}>
                  {det.shortMinSec.toFixed(2)} s
                </Typography>
              </Typography>
              <Slider
                value={det.shortMinSec}
                min={0.05}
                max={1}
                step={0.05}
                onChange={(_, v) => {
                  setSettings({ detector: { ...det, shortMinSec: v } });
                }}
              />
            </Box>
          ) : null}
          <Row label="Baseline capture length">
            <ToggleButtonGroup
              size="small"
              exclusive
              value={settings.baselineSec}
              onChange={(_, v: number | null) => {
                if (v) setSettings({ baselineSec: v });
              }}
            >
              {[5, 10, 30, 60].map((s) => (
                <ToggleButton key={s} value={s}>
                  {s}s
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </Row>
        </Section>

        <Section title="Recognition">
          <Row
            label="Recognise sound types"
            hint="A small sound model (AudioSet, 527 sound types) listens to each recorded clip in this browser. It downloads once (20 MB); no audio leaves the device. Microphone recordings only."
          >
            <Switch
              checked={settings.autoClassify}
              onChange={(_, v) => {
                setSettings({ autoClassify: v });
              }}
            />
          </Row>
          <Row
            label="Name new sources automatically"
            hint="Gives an unnamed source a name once the model hears the same sound type in its clips. Names you type are never changed."
          >
            <Switch
              checked={settings.autoName}
              disabled={!settings.autoClassify}
              onChange={(_, v) => {
                setSettings({ autoName: v });
              }}
            />
          </Row>
        </Section>

        <Section title="Agent">
          <Row
            label="Let a local AI agent read this session"
            hint={`For Claude Code and other MCP clients on this computer (server: mcp/server.mjs). Sources, events, model labels and clips on request; nothing leaves this computer. ${
              bridge === "connected"
                ? "Connected."
                : bridge === "waiting"
                  ? "Waiting for the MCP server…"
                  : "Off."
            }`}
          >
            <Switch
              checked={bridgeEnabled(settings.agentBridge)}
              onChange={(_, v) => {
                setSettings({ agentBridge: v });
              }}
            />
          </Row>
        </Section>

        <Section title="Data">
          <Typography variant="caption" sx={{ color: "text.secondary", mt: -1 }}>
            Sources, events and the baseline are stored in this browser. Export them to back up or move to
            another machine.
          </Typography>
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
            <Button variant="outlined" color="inherit" onClick={exportData}>
              Export JSON
            </Button>
            <Button variant="outlined" color="inherit" component="label">
              Import JSON
              <input
                hidden
                type="file"
                accept="application/json,.json"
                onChange={(e) => {
                  void importData(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </Button>
            <Button color="warning" onClick={clearBaseline} disabled={!ws.baseline}>
              Clear baseline
            </Button>
            <Button color="warning" onClick={clearHistory} disabled={ws.events.length === 0}>
              Clear activity
            </Button>
            <Button
              color="error"
              disabled={ws.profiles.length === 0}
              onClick={() => {
                if (
                  window.confirm(
                    `Forget all ${ws.profiles.length} sources and their events? This cannot be undone.`,
                  )
                ) {
                  useStore.getState().forgetSources();
                }
              }}
            >
              Forget all sources
            </Button>
          </Box>
        </Section>

        <Divider />
        <Section title="Keyboard">
          <Box sx={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: 0.75, alignItems: "center" }}>
            {SHORTCUTS.map(([k, v]) => (
              <Box key={k} sx={{ display: "contents" }}>
                <Box>
                  <Kbd>{k}</Kbd>
                </Box>
                <Typography variant="body2" sx={{ color: "text.secondary" }}>
                  {v}
                </Typography>
              </Box>
            ))}
          </Box>
        </Section>
      </Box>
    </Drawer>
  );
}
