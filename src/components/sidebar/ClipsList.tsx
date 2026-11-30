"use client";

import { useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import DownloadRoundedIcon from "@mui/icons-material/DownloadRounded";
import PauseRoundedIcon from "@mui/icons-material/PauseRounded";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import { tokens } from "@/app/theme";
import { formatDuration } from "@/dsp/units";
import { encodeWav } from "@/dsp/wav";
import { clockTime } from "@/lib/format";
import { useStore } from "@/state/store";
import type { Clip } from "@/state/types";

function clipUrl(c: Clip): string {
  return URL.createObjectURL(new Blob([encodeWav(c.samples, c.sampleRate)], { type: "audio/wav" }));
}

/** Recorded time frames: play back, download as 32-bit float WAV. Kept in memory only. */
export function ClipsList() {
  const clips = useStore((s) => s.clips);
  const running = useStore((s) => s.stream !== null);
  const saveLast = useStore((s) => s.saveLastSeconds);
  const deleteClip = useStore((s) => s.deleteClip);
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(
    () => () => {
      audio.current?.pause();
    },
    [],
  );

  const play = (c: Clip) => {
    audio.current?.pause();
    if (playing === c.id) {
      setPlaying(null);
      return;
    }
    const url = clipUrl(c);
    const a = new Audio(url);
    a.onended = () => {
      setPlaying(null);
      URL.revokeObjectURL(url);
    };
    void a.play();
    audio.current = a;
    setPlaying(c.id);
  };

  const download = (c: Clip) => {
    const url = clipUrl(c);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${c.name.replace(/[^\w-]+/g, "_")}_${new Date(c.createdAt).toISOString().slice(0, 19).replace(/[:T]/g, "-")}.wav`;
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 5000);
  };

  return (
    <Box sx={{ p: 1.25, display: "flex", flexDirection: "column", gap: 1 }}>
      <Box sx={{ display: "flex", gap: 1 }}>
        {[10, 30, 60].map((s) => (
          <Button
            key={s}
            variant="outlined"
            color="inherit"
            disabled={!running}
            sx={{ flex: 1, color: "text.secondary" }}
            onClick={() => {
              saveLast(s);
            }}
          >
            Save last {s}s
          </Button>
        ))}
      </Box>
      {clips.length === 0 ? (
        <Typography variant="caption" sx={{ color: "text.secondary", p: 1, lineHeight: 1.6 }}>
          Record a time frame with <b>R</b> (or the record button), or grab the last seconds when you hear
          something. Clips stay in this tab until you download them.
        </Typography>
      ) : null}
      {clips.map((c) => (
        <Box
          key={c.id}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 1,
            p: 1,
            borderRadius: 2,
            border: `1px solid ${tokens.border}`,
          }}
        >
          <IconButton
            onClick={() => {
              play(c);
            }}
            sx={{ bgcolor: "rgba(139,124,255,0.15)" }}
          >
            {playing === c.id ? (
              <PauseRoundedIcon fontSize="small" />
            ) : (
              <PlayArrowRoundedIcon fontSize="small" />
            )}
          </IconButton>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography sx={{ fontSize: 13, fontWeight: 600 }} noWrap>
              {c.name}
            </Typography>
            <Typography variant="caption" sx={{ color: "text.secondary", fontFamily: tokens.mono }}>
              {formatDuration(c.durationSec)} · {(c.sampleRate / 1000).toFixed(1)} kHz ·{" "}
              {clockTime(c.createdAt)}
            </Typography>
          </Box>
          <Tooltip title="Download WAV (32-bit float)">
            <IconButton
              onClick={() => {
                download(c);
              }}
            >
              <DownloadRoundedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="Delete">
            <IconButton
              onClick={() => {
                deleteClip(c.id);
              }}
            >
              <DeleteOutlineRoundedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
      ))}
    </Box>
  );
}
