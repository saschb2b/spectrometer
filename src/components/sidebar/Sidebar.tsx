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

function TabLabel({ label, count }: { label: string; count?: number }) {
  return (
    <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.75 }}>
      {label}
      {count ? (
        <Box
          component="span"
          sx={{
            fontFamily: tokens.mono,
            fontSize: 10.5,
            lineHeight: "16px",
            minWidth: 16,
            px: 0.5,
            borderRadius: 8,
            bgcolor: tokens.surfaceHover,
            color: "text.secondary",
          }}
        >
          {count}
        </Box>
      ) : null}
    </Box>
  );
}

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
      <Box sx={{ px: 2, pt: 1.5, pb: 1.5, borderBottom: `1px solid ${tokens.border}` }}>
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
        <Tab value="sources" label={<TabLabel label="Sources" count={unnamed} />} />
        <Tab value="activity" label={<TabLabel label="Activity" />} />
        <Tab value="clips" label={<TabLabel label="Clips" count={clips} />} />
      </Tabs>
      <Box sx={{ flex: 1, overflowY: "auto", minHeight: 0 }}>
        {tab === "sources" ? <SourcesList /> : tab === "activity" ? <ActivityList /> : <ClipsList />}
      </Box>
    </Box>
  );
}
