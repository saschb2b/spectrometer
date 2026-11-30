"use client";

import { useEffect } from "react";
import Box from "@mui/material/Box";
import Snackbar from "@mui/material/Snackbar";
import { HISTORY_ROWS } from "@/audio/history";
import { getEngineIfReady, useStore } from "@/state/store";
import { EventLane } from "./EventLane";
import { LevelPanel } from "./LevelPanel";
import { SettingsDrawer } from "./SettingsDrawer";
import { SourceDialog } from "./SourceDialog";
import { SpectrogramPanel } from "./spectrogram/SpectrogramPanel";
import { SpectrumPanel } from "./SpectrumPanel";
import { StartOverlay } from "./StartOverlay";
import { Sidebar } from "./sidebar/Sidebar";
import { TopBar } from "./TopBar";

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const s = useStore.getState();
      const engine = getEngineIfReady();
      const running = s.stream !== null && engine !== null;
      const rowSec = s.stream ? s.stream.hop / s.stream.sampleRate : 0.02;
      switch (e.key.toLowerCase()) {
        case " ":
          if (!running) return;
          e.preventDefault();
          if (s.live) s.freezeAt(engine.history.latestTime);
          else s.goLive();
          break;
        case "b":
          if (running) s.captureBaseline();
          break;
        case "r":
          if (running) s.toggleRecording();
          break;
        case "d":
          s.setSettings({ deltaView: !s.settings.deltaView });
          break;
        case "f":
          s.setSettings({ showBoxes: !s.settings.showBoxes });
          break;
        case "h":
          s.setSettings({ showGuides: !s.settings.showGuides });
          break;
        case "s":
          s.setSettingsOpen(!s.settingsOpen);
          break;
        case "1":
        case "2":
        case "3":
        case "4": {
          const spans = [10, 30, 60, Math.floor(HISTORY_ROWS * rowSec)];
          s.setSettings({ spanSec: spans[Number(e.key) - 1] });
          break;
        }
        default:
          return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, []);
}

export function Dashboard() {
  const status = useStore((s) => s.status);
  const error = useStore((s) => s.error);
  const running = status === "running";
  useShortcuts();

  return (
    <Box
      sx={{
        height: "100dvh",
        display: "flex",
        flexDirection: "column",
        bgcolor: "background.default",
        overflowX: "hidden",
        minHeight: 640,
      }}
    >
      <TopBar />
      <Box
        component="main"
        sx={{
          flex: 1,
          minHeight: 0,
          display: "grid",
          gap: 1.25,
          p: 1.25,
          gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 360px" },
          gridTemplateRows: { xs: "auto auto", lg: "minmax(0, 1fr)" },
          overflow: { xs: "auto", lg: "hidden" },
        }}
      >
        <Box
          sx={{
            position: "relative",
            display: "flex",
            flexDirection: "column",
            gap: 1.25,
            minHeight: { xs: 1150, lg: 0 },
          }}
        >
          <SpectrogramPanel />
          <EventLane />
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", md: "minmax(0,1fr) 260px" },
              gap: 1.25,
              height: { xs: "auto", md: 260 },
              gridAutoRows: { xs: "260px", md: "auto" },
              flexShrink: 0,
            }}
          >
            <SpectrumPanel />
            <LevelPanel />
          </Box>
          {!running ? <StartOverlay /> : null}
        </Box>
        <Sidebar />
      </Box>
      <SettingsDrawer />
      <SourceDialog />
      <Snackbar
        open={running && error !== null}
        message={error}
        autoHideDuration={6000}
        onClose={() => useStore.setState({ error: null })}
      />
    </Box>
  );
}
