"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { tokens } from "@/app/theme";
import { signedDb } from "@/lib/format";
import { useNow } from "@/lib/useNow";
import { useStore, useWorkspace } from "@/state/store";

function Stat({ value, label, color }: { value: string; label: string; color?: string }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography
        sx={{
          fontSize: 20,
          fontWeight: 600,
          fontFamily: tokens.mono,
          lineHeight: 1.2,
          color: color ?? "text.primary",
        }}
      >
        {value}
      </Typography>
      <Typography variant="caption" sx={{ color: "text.secondary" }} noWrap>
        {label}
      </Typography>
    </Box>
  );
}

/** Compact summary. Neutral by design; colour only signals how far the room is above baseline. */
export function StatTiles() {
  const ws = useWorkspace();
  const tick = useStore((s) => s.tick);
  const weighting = useStore((s) => s.settings.weighting);
  const delta = tick?.deltaDb?.[weighting];
  const named = ws.profiles.filter((p) => p.named).length;
  const now = useNow(60_000);
  const since = now - 24 * 3600 * 1000;
  const today = ws.events.filter((e) => e.end >= since).length;
  const deltaColor =
    delta === undefined ? undefined : delta > 10 ? tokens.danger : delta > 3 ? tokens.warn : undefined;
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "repeat(3, 1fr)",
        gap: 1.5,
        pt: 1.5,
        borderTop: `1px solid ${tokens.border}`,
      }}
    >
      <Stat
        value={delta !== undefined ? signedDb(delta) : "—"}
        label={`dB(${weighting}) vs baseline`}
        color={deltaColor}
      />
      <Stat value={String(today)} label="Events · 24 h" />
      <Stat value={`${named}/${ws.profiles.length}`} label="Sources named" />
    </Box>
  );
}
