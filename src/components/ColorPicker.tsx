"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Popover from "@mui/material/Popover";
import { tokens } from "@/app/theme";
import { PROFILE_COLORS } from "@/state/store";

/**
 * A source's colour is only used where sources share a visualisation (spectrogram boxes, event lane,
 * sound map), so it is a secondary setting: one small button, swatches on demand.
 */
export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <Button
        variant="outlined"
        color="inherit"
        onClick={(e) => {
          setAnchor(e.currentTarget);
        }}
        startIcon={
          <Box component="span" sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: value }} />
        }
        sx={{ color: "text.secondary" }}
      >
        Spectrogram colour
      </Button>
      <Popover
        open={anchor !== null}
        anchorEl={anchor}
        onClose={() => {
          setAnchor(null);
        }}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        slotProps={{
          paper: { sx: { p: 1.25, display: "grid", gridTemplateColumns: "repeat(5, 22px)", gap: 1 } },
        }}
      >
        {PROFILE_COLORS.map((c) => (
          <Box
            key={c}
            role="button"
            aria-label={`Colour ${c}`}
            onClick={() => {
              onChange(c);
              setAnchor(null);
            }}
            sx={{
              width: 22,
              height: 22,
              borderRadius: "50%",
              bgcolor: c,
              cursor: "pointer",
              outline: value === c ? `2px solid ${tokens.text}` : "none",
              outlineOffset: 2,
            }}
          />
        ))}
      </Popover>
    </>
  );
}
