"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import InputAdornment from "@mui/material/InputAdornment";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import SpaceDashboardRoundedIcon from "@mui/icons-material/SpaceDashboardRounded";
import { tokens } from "@/app/theme";
import { useStore, useWorkspace } from "@/state/store";
import { CATEGORY_LABELS, type SoundProfile, type SourceCategory } from "@/state/types";
import { SignatureBars } from "../SignatureBars";
import { SourceDot } from "../SourceDot";

/** Left column of the Lab: every source, grouped — unnamed ones first, then by category. */
export function Library() {
  const ws = useWorkspace();
  const selected = useStore((s) => s.labProfileId);
  const openInLab = useStore((s) => s.openInLab);
  const tick = useStore((s) => s.tick);
  const [query, setQuery] = useState("");
  const live = new Set((tick?.live ?? []).map((d) => d.profileId));
  const q = query.trim().toLowerCase();
  const matches = ws.profiles.filter((p) => !q || p.name.toLowerCase().includes(q));
  const groups: { title: string; items: SoundProfile[] }[] = [];
  const unnamed = matches.filter((p) => !p.named);
  if (unnamed.length > 0) groups.push({ title: "Needs a name", items: unnamed });
  const named = matches.filter((p) => p.named);
  for (const cat of Object.keys(CATEGORY_LABELS) as SourceCategory[]) {
    const items = named.filter((p) => (p.category ?? "other") === cat);
    if (items.length > 0) groups.push({ title: CATEGORY_LABELS[cat], items });
  }

  return (
    <Box
      component="nav"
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
      <Box sx={{ p: 1.5, borderBottom: `1px solid ${tokens.border}` }}>
        <TextField
          size="small"
          fullWidth
          placeholder="Search sources"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
          }}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchRoundedIcon sx={{ fontSize: 18 }} />
                </InputAdornment>
              ),
            },
          }}
        />
      </Box>
      <Box sx={{ flex: 1, overflowY: "auto", px: 1, pb: 1.5 }}>
        <Item
          active={selected === null}
          onClick={() => {
            openInLab(null);
          }}
        >
          <SpaceDashboardRoundedIcon sx={{ fontSize: 16, color: "text.secondary" }} />
          <Typography sx={{ fontSize: 13.5, fontWeight: 600, flex: 1 }}>Overview</Typography>
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            {ws.profiles.length}
          </Typography>
        </Item>
        {groups.map((g) => (
          <Box key={g.title}>
            <Typography variant="overline" sx={{ display: "block", color: "text.secondary", px: 1, pt: 1.5 }}>
              {g.title} · {g.items.length}
            </Typography>
            {g.items
              .sort((a, b) => b.lastSeen - a.lastSeen)
              .map((p) => (
                <Item
                  key={p.id}
                  active={selected === p.id}
                  onClick={() => {
                    openInLab(p.id);
                  }}
                >
                  <SourceDot color={p.color} live={live.has(p.id)} />
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Box sx={{ display: "flex", alignItems: "baseline", gap: 1 }}>
                      <Typography sx={{ fontSize: 13.5, fontWeight: 600, flex: 1, minWidth: 0 }} noWrap>
                        {p.name}
                      </Typography>
                      <Typography variant="caption" sx={{ color: "text.secondary", fontFamily: tokens.mono }}>
                        {p.occurrences}×
                      </Typography>
                    </Box>
                    <Box sx={{ mt: 0.5, opacity: 0.8 }}>
                      <SignatureBars signature={p.signature} color={p.color} height={12} />
                    </Box>
                  </Box>
                </Item>
              ))}
          </Box>
        ))}
        {matches.length === 0 && ws.profiles.length > 0 ? (
          <Typography variant="body2" sx={{ color: "text.secondary", p: 1.5 }}>
            No source matches &ldquo;{query}&rdquo;.
          </Typography>
        ) : null}
      </Box>
    </Box>
  );
}

function Item({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Box
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter") onClick();
      }}
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1.25,
        px: 1,
        py: 0.9,
        mt: 0.25,
        borderRadius: 2,
        cursor: "pointer",
        bgcolor: active ? tokens.surfaceHover : "transparent",
        boxShadow: active ? `inset 2px 0 0 ${tokens.accent}` : "none",
        "&:hover": { bgcolor: tokens.surfaceHover },
        outline: "none",
        "&:focus-visible": { boxShadow: `0 0 0 2px ${tokens.accent}` },
      }}
    >
      {children}
    </Box>
  );
}
