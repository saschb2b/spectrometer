"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { tokens } from "@/app/theme";
import { hexAlpha } from "@/lib/canvas";
import { signedDb } from "@/lib/format";
import { useStore, useWorkspace } from "@/state/store";

function Tile({ value, label, color }: { value: string; label: string; color: string }) {
  return (
    <Box
      sx={{
        p: 1.5,
        borderRadius: 2.5,
        background: `linear-gradient(160deg, ${hexAlpha(color, 0.28)}, ${hexAlpha(color, 0.08)})`,
        border: `1px solid ${hexAlpha(color, 0.35)}`,
        minWidth: 0,
      }}
    >
      <Typography
        sx={{ fontSize: 26, fontWeight: 600, fontFamily: tokens.mono, lineHeight: 1.1, letterSpacing: -0.5 }}
      >
        {value}
      </Typography>
      <Typography variant="caption" sx={{ color: hexAlpha(color, 1), fontWeight: 550 }} noWrap>
        {label}
      </Typography>
    </Box>
  );
}

export function StatTiles() {
  const ws = useWorkspace();
  const tick = useStore((s) => s.tick);
  const weighting = useStore((s) => s.settings.weighting);
  const delta = tick?.deltaDb?.[weighting];
  const named = ws.profiles.filter((p) => p.named).length;
  const unknown = ws.profiles.length - named;
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1 }}>
      <Tile value={String(ws.events.length)} label="Detections" color="#FF5C8A" />
      <Tile
        value={delta !== undefined ? signedDb(delta) : "—"}
        label={`dB(${weighting}) over baseline`}
        color="#F5B841"
      />
      <Tile value={String(named)} label="Known sources" color="#2DD4BF" />
      <Tile value={String(unknown)} label="Unidentified" color="#A78BFA" />
    </Box>
  );
}
