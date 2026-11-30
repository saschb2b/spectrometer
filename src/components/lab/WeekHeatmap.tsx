"use client";

import Box from "@mui/material/Box";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { tokens } from "@/app/theme";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Occurrences per weekday × hour. One hue (the source's colour) encodes the count. */
export function WeekHeatmap({ matrix, color }: { matrix: number[][]; color: string }) {
  const max = Math.max(1, ...matrix.flat());
  return (
    <Box>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "32px repeat(24, 1fr)",
          gap: "2px",
          alignItems: "center",
        }}
      >
        {matrix.map((row, d) => (
          <Box key={DAYS[d]} sx={{ display: "contents" }}>
            <Typography sx={{ fontSize: 10.5, color: "text.secondary" }}>{DAYS[d]}</Typography>
            {row.map((v, h) => (
              <Tooltip
                key={h}
                title={`${DAYS[d]} ${h.toString().padStart(2, "0")}:00 · ${v}×`}
                enterDelay={150}
              >
                <Box
                  sx={{
                    height: 14,
                    borderRadius: "3px",
                    bgcolor: v === 0 ? tokens.surfaceHover : color,
                    opacity: v === 0 ? 1 : 0.25 + 0.75 * (v / max),
                  }}
                />
              </Tooltip>
            ))}
          </Box>
        ))}
        <span />
        {Array.from({ length: 24 }, (_, h) => (
          <Typography
            key={h}
            sx={{ fontSize: 9.5, fontFamily: tokens.mono, color: "text.disabled", textAlign: "center" }}
          >
            {h % 3 === 0 ? h.toString().padStart(2, "0") : ""}
          </Typography>
        ))}
      </Box>
    </Box>
  );
}
