"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import { tokens } from "@/app/theme";
import { useStore, useWorkspace } from "@/state/store";
import { ActivityList } from "./ActivityList";
import { ClipsList } from "./ClipsList";
import { NowHearing } from "./NowHearing";
import { SourcesList } from "./SourcesList";
import { StatTiles } from "./StatTiles";

export function Sidebar() {
  const [tab, setTab] = useState<"sources" | "activity" | "clips">("sources");
  const ws = useWorkspace();
  const clips = useStore((s) => s.clips.length);
  const unnamed = ws.profiles.filter((p) => !p.named).length;

  return (
    <Box
      component="aside"
      sx={{
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        bgcolor: tokens.surface,
        border: `1px solid ${tokens.border}`,
        borderRadius: 3,
        overflow: "hidden",
      }}
    >
      <Box
        sx={{
          p: 1.5,
          display: "flex",
          flexDirection: "column",
          gap: 1.5,
          borderBottom: `1px solid ${tokens.border}`,
        }}
      >
        <NowHearing />
        <StatTiles />
      </Box>
      <Tabs
        value={tab}
        onChange={(_, v: typeof tab) => {
          setTab(v);
        }}
        variant="fullWidth"
        sx={{ borderBottom: `1px solid ${tokens.border}`, flexShrink: 0 }}
      >
        <Tab value="sources" label={unnamed > 0 ? `Sources · ${unnamed} new` : "Sources"} />
        <Tab value="activity" label="Activity" />
        <Tab value="clips" label={clips > 0 ? `Clips · ${clips}` : "Clips"} />
      </Tabs>
      <Box sx={{ flex: 1, overflowY: "auto", minHeight: 0 }}>
        {tab === "sources" ? <SourcesList /> : tab === "activity" ? <ActivityList /> : <ClipsList />}
      </Box>
    </Box>
  );
}
