"use client";

import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import { type PlayMode, player, usePlayer } from "@/lib/player";

/** Recorded vs. isolated. Global: the choice sticks for the next clip, and switching keeps position. */
export function ModeSwitch() {
  const p = usePlayer();
  return (
    <ToggleButtonGroup
      size="small"
      exclusive
      value={p.mode}
      disabled={!p.canIsolate && p.id !== null}
      onChange={(_, v: PlayMode | null) => {
        if (v) void player.setMode(v);
      }}
      aria-label="Playback version"
    >
      <ToggleButton value="recorded">Recorded</ToggleButton>
      <ToggleButton value="isolated">Isolated</ToggleButton>
    </ToggleButtonGroup>
  );
}
