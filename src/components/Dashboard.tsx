"use client";

import { useEffect } from "react";
import Box from "@mui/material/Box";
import Snackbar from "@mui/material/Snackbar";
import { HISTORY_ROWS } from "@/audio/history";
import { gridIndexOf } from "@/dsp/logGrid";
import { getEngineIfReady, useStore } from "@/state/store";
import { NowPlayingBar } from "./audio/NowPlayingBar";
import { EventLane } from "./EventLane";
import { Lab } from "./lab/Lab";
import { LevelPanel } from "./LevelPanel";
import { SettingsDrawer } from "./SettingsDrawer";
import { SourceDialog } from "./SourceDialog";
import { SpectrogramPanel } from "./spectrogram/SpectrogramPanel";
import { SpectrumPanel } from "./SpectrumPanel";
import { StartOverlay } from "./StartOverlay";
import { Sidebar } from "./sidebar/Sidebar";
import { TopBar } from "./TopBar";
import { AgentBridge } from "@/agent/AgentBridge";

/** Keeps the colour range fitted to the room: noise floor at the bottom, recent peaks at the top. */
function useAutoRange() {
  useEffect(() => {
    const id = window.setInterval(() => {
      const s = useStore.getState();
      const engine = getEngineIfReady();
      if (!s.settings.autoRange || !s.stream || !engine || engine.history.count < 50) return;
      const h = engine.history;
      const fMax = s.stream.sampleRate / 2;
      const j0 = Math.max(0, Math.ceil(gridIndexOf(s.settings.freqMin, fMax)));
      const j1 = Math.min(h.cols - 1, Math.floor(gridIndexOf(Math.min(20000, fMax * 0.9), fMax)));
      const rows = Math.min(h.count, Math.round(30 / h.rowSec));
      const values: number[] = [];
      for (let k = 0; k < rows; k += 4) {
        const row = h.row((h.latestIndex - k + h.rows) % h.rows);
        for (let j = j0; j <= j1; j += 8) if (row[j] > -199) values.push(row[j]);
      }
      if (values.length < 200) return;
      values.sort((a, b) => a - b);
      const q = (p: number) => values[Math.floor(p * (values.length - 1))];
      const lo = Math.floor((q(0.3) - 4) / 5) * 5;
      const hi = Math.max(lo + 45, Math.ceil((q(0.999) + 6) / 5) * 5);
      if (Math.abs(lo - s.settings.dbMin) >= 5 || Math.abs(hi - s.settings.dbMax) >= 5) {
        s.setSettings({ dbMin: lo, dbMax: hi });
      }
    }, 2000);
    return () => {
      window.clearInterval(id);
    };
  }, []);
}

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
      const key = e.key.toLowerCase();
      if (key === "l") {
        s.setView(s.view === "lab" ? "live" : "lab");
        return;
      }
      // The Lab has its own keys (review); only global ones apply there.
      if (s.view === "lab" && !["b", "r", "s"].includes(key)) return;
      switch (key) {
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

/** `#lab` in the URL opens the Lab (shareable, survives reloads). */
function useViewFromHash() {
  useEffect(() => {
    const sync = () => {
      const want = window.location.hash === "#lab" ? "lab" : "live";
      if (useStore.getState().view !== want) useStore.getState().setView(want);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
    };
  }, []);
}

export function Dashboard() {
  const status = useStore((s) => s.status);
  const error = useStore((s) => s.error);
  const view = useStore((s) => s.view);
  const running = status === "running";
  useShortcuts();
  useAutoRange();
  useViewFromHash();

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
      <AgentBridge />
      <TopBar />
      {view === "lab" ? <Lab /> : null}
      <Box
        component="main"
        hidden={view === "lab"}
        sx={{
          flex: 1,
          minHeight: 0,
          display: "grid",
          gap: 1.25,
          p: 1.25,
          gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 360px" },
          gridTemplateRows: { xs: "auto auto", lg: "minmax(0, 1fr)" },
          overflow: { xs: "auto", lg: "hidden" },
          "&[hidden]": { display: "none" },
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
      <NowPlayingBar />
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
