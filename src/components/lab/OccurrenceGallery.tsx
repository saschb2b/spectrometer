"use client";

import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import ListSubheader from "@mui/material/ListSubheader";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import { tokens } from "@/app/theme";
import { formatDuration } from "@/dsp/units";
import { clockTime } from "@/lib/format";
import { snippetThumbnail } from "@/lib/thumbnail";
import { useStore, useWorkspace } from "@/state/store";
import type { SoundEvent, SoundProfile } from "@/state/types";
import { SnippetButtons } from "../SnippetButtons";
import { SourceDot } from "../SourceDot";
import { typicality } from "./summary";
import { undoable } from "./undo";

type Order = "typical" | "unusual" | "newest" | "shuffle";

/**
 * Review the events assigned to a source. Most typical first (fast confirmation), unusual first
 * (where mistakes hide), newest, or shuffled to avoid bias. Keyboard: ←/→ move, Y belongs,
 * N not this source.
 */
export function OccurrenceGallery({ profile }: { profile: SoundProfile }) {
  const ws = useWorkspace();
  const [order, setOrder] = useState<Order>("typical");
  const [focus, setFocus] = useState(0);
  const [seed] = useState(() => Math.random());
  const events = ws.events.filter((e) => e.profileId === profile.id);
  const scored = events.map((e) => ({ e, t: typicality(profile, e) }));
  const sorted = [...scored].sort((a, b) => {
    if (order === "newest") return b.e.start - a.e.start;
    if (order === "shuffle") return hash(a.e.id, seed) - hash(b.e.id, seed);
    const ta = a.t ?? 0.5;
    const tb = b.t ?? 0.5;
    return order === "typical" ? tb - ta : ta - tb;
  });
  const reviewed = events.filter((e) => e.verified).length;

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const item = sorted[Math.min(focus, sorted.length - 1)] as (typeof sorted)[number] | undefined;
      if (ev.key === "ArrowRight") setFocus((f) => Math.min(sorted.length - 1, f + 1));
      else if (ev.key === "ArrowLeft") setFocus((f) => Math.max(0, f - 1));
      else if (ev.key.toLowerCase() === "y" && item) {
        useStore.getState().verifyEvent(item.e.id, true);
        setFocus((f) => Math.min(sorted.length - 1, f + 1));
      } else if (ev.key.toLowerCase() === "n" && item) {
        undoable("Moved to a new source", () => {
          useStore.getState().moveEvent(item.e.id, null);
        });
      } else return;
      ev.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  });

  return (
    <Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 2, mb: 1.5, flexWrap: "wrap" }}>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={order}
          onChange={(_, v: Order | null) => {
            if (v) {
              setOrder(v);
              setFocus(0);
            }
          }}
        >
          <ToggleButton value="typical">Most typical</ToggleButton>
          <ToggleButton value="unusual">Unusual first</ToggleButton>
          <ToggleButton value="newest">Newest</ToggleButton>
          <ToggleButton value="shuffle">Shuffle</ToggleButton>
        </ToggleButtonGroup>
        <Typography variant="caption" sx={{ color: "text.secondary", flex: 1 }}>
          {reviewed} of {events.length} reviewed · ←/→ move · Y belongs · N not this source
        </Typography>
      </Box>
      {events.length === 0 ? (
        <Typography variant="body2" sx={{ color: "text.secondary" }}>
          No events left for this source.
        </Typography>
      ) : (
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 1.5 }}>
          {sorted.slice(0, 120).map(({ e, t }, i) => (
            <OccurrenceCard
              key={e.id}
              event={e}
              profile={profile}
              typical={t}
              focused={i === focus}
              onFocus={() => {
                setFocus(i);
              }}
            />
          ))}
        </Box>
      )}
    </Box>
  );
}

function hash(id: string, seed: number): number {
  let h = Math.floor(seed * 1e9);
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return h;
}

function OccurrenceCard({
  event: e,
  profile,
  typical,
  focused,
  onFocus,
}: {
  event: SoundEvent;
  profile: SoundProfile;
  typical: number | null;
  focused: boolean;
  onFocus: () => void;
}) {
  const ws = useWorkspace();
  const colormap = useStore((s) => s.settings.colormap);
  const [thumb, setThumb] = useState<string | null>(null);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const others = ws.profiles.filter((p) => p.id !== profile.id && p.kind === profile.kind);

  useEffect(() => {
    if (!e.snippetId) return;
    let alive = true;
    void snippetThumbnail(e.snippetId, colormap).then((url) => {
      if (alive) setThumb(url);
    });
    return () => {
      alive = false;
    };
  }, [e.snippetId, colormap]);

  const label =
    typical === null ? null : typical >= 0.8 ? "Typical" : typical >= 0.6 ? "Somewhat unusual" : "Unusual";

  return (
    <Box
      onClick={onFocus}
      sx={{
        border: `1px solid ${focused ? tokens.borderStrong : tokens.border}`,
        boxShadow: focused ? `0 0 0 1px ${tokens.accent}` : "none",
        borderRadius: 2.5,
        overflow: "hidden",
        bgcolor: tokens.surface,
      }}
    >
      <Box
        sx={{
          height: 84,
          bgcolor: "#05070A",
          display: "grid",
          placeItems: "center",
          backgroundImage: thumb ? `url(${thumb})` : "none",
          backgroundSize: "100% 100%",
          imageRendering: "auto",
        }}
      >
        {!e.snippetId ? (
          <Typography variant="caption" sx={{ color: "text.disabled" }}>
            No audio kept
          </Typography>
        ) : null}
      </Box>
      <Box sx={{ p: 1.25 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography sx={{ fontFamily: tokens.mono, fontSize: 12, flex: 1 }} noWrap>
            {clockTime(e.start)} · {formatDuration((e.end - e.start) / 1000)}
          </Typography>
          <SnippetButtons event={e} />
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mt: 0.5 }}>
          <Typography variant="caption" sx={{ color: "text.secondary", flex: 1 }} noWrap>
            {e.verified ? "Confirmed" : (label ?? "—")} · +{Math.round(e.peakExcessDb)} dB
          </Typography>
          <Tooltip title="Belongs to this source (Y)">
            <IconButton
              size="small"
              aria-label="Belongs"
              onClick={(ev) => {
                ev.stopPropagation();
                useStore.getState().verifyEvent(e.id, !e.verified);
              }}
              sx={{ width: 26, height: 26, color: e.verified ? "text.primary" : "text.secondary" }}
            >
              <CheckRoundedIcon sx={{ fontSize: 17 }} />
            </IconButton>
          </Tooltip>
          <Tooltip title="Not this source… (N)">
            <IconButton
              size="small"
              aria-label="Not this source"
              onClick={(ev) => {
                ev.stopPropagation();
                setMenu(ev.currentTarget);
              }}
              sx={{ width: 26, height: 26, color: "text.secondary" }}
            >
              <CloseRoundedIcon sx={{ fontSize: 17 }} />
            </IconButton>
          </Tooltip>
        </Box>
      </Box>
      <Menu
        anchorEl={menu}
        open={menu !== null}
        onClose={() => {
          setMenu(null);
        }}
      >
        <MenuItem
          onClick={() => {
            setMenu(null);
            undoable("Moved to a new source", () => {
              useStore.getState().moveEvent(e.id, null);
            });
          }}
        >
          Move to a new source
        </MenuItem>
        {others.length > 0 ? (
          <ListSubheader sx={{ bgcolor: "transparent", lineHeight: "28px" }}>Move to</ListSubheader>
        ) : null}
        {others.map((o) => (
          <MenuItem
            key={o.id}
            onClick={() => {
              setMenu(null);
              undoable(`Moved to ${o.name}`, () => {
                useStore.getState().moveEvent(e.id, o.id);
              });
            }}
            sx={{ gap: 1 }}
          >
            <SourceDot color={o.color} />
            {o.name}
          </MenuItem>
        ))}
        <MenuItem
          onClick={() => {
            setMenu(null);
            undoable("Event removed", () => {
              useStore.getState().removeEvent(e.id);
            });
          }}
          sx={{ color: "error.main" }}
        >
          Remove — it was nothing
        </MenuItem>
      </Menu>
    </Box>
  );
}
