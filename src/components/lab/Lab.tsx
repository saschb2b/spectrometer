"use client";

import Box from "@mui/material/Box";
import { tokens } from "@/app/theme";
import { useStore, useWorkspace } from "@/state/store";
import { Library } from "./Library";
import { Overview } from "./Overview";
import { SourceDetail } from "./SourceDetail";
import { UndoSnackbar } from "./undo";

/**
 * The Lab: organise and inspect learned sources in depth — library on the left, workspace on the
 * right. Listening continues in the background while the Lab is open.
 */
export function Lab() {
  const ws = useWorkspace();
  const id = useStore((s) => s.labProfileId);
  const profile = id ? ws.profiles.find((p) => p.id === id) : undefined;
  return (
    <Box
      sx={{
        flex: 1,
        minHeight: 0,
        display: "grid",
        gap: 1.25,
        p: 1.25,
        gridTemplateColumns: { xs: "1fr", md: "300px minmax(0, 1fr)" },
        gridTemplateRows: { xs: "auto auto", md: "minmax(0, 1fr)" },
        overflow: { xs: "auto", md: "hidden" },
      }}
    >
      <Box sx={{ minHeight: { xs: 280, md: 0 }, display: "flex", flexDirection: "column" }}>
        <Library />
      </Box>
      <Box
        component="main"
        sx={{
          minHeight: 0,
          overflowY: "auto",
          bgcolor: tokens.surface,
          border: `1px solid ${tokens.border}`,
          borderRadius: 3,
        }}
      >
        {profile ? <SourceDetail key={profile.id} profile={profile} /> : <Overview />}
      </Box>
      <UndoSnackbar />
    </Box>
  );
}
