"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import { useModelState } from "@/ml/hooks";
import { usePendingClassifications } from "@/ml/queue";
import { useStore, useWorkspace } from "@/state/store";

/**
 * One line about automatic sound recognition: what it is doing, or how to start it for clips
 * recorded before it was switched on.
 */
export function RecognitionStatus() {
  const kind = useStore((s) => s.activeKind);
  const enabled = useStore((s) => s.settings.autoClassify);
  const classifyPending = useStore((s) => s.classifyPending);
  const ws = useWorkspace();
  const pending = usePendingClassifications();
  const model = useModelState();
  const waiting = ws.events.filter((e) => e.snippetId && !e.ml).length;

  let text: string;
  let action: React.ReactNode = null;
  if (kind === "demo") {
    text =
      "Sound types are recognised on microphone recordings only. The demo's synthetic sounds are unlike anything the model was trained on.";
  } else if (pending > 0) {
    text =
      model === "loading"
        ? "Downloading the sound model (20 MB, once)…"
        : `Recognising sound types · ${String(pending)} ${pending === 1 ? "clip" : "clips"} left`;
  } else if (model === "failed") {
    text = "The sound model could not be loaded.";
    action = waiting > 0 ? <Button onClick={classifyPending}>Try again</Button> : null;
  } else if (waiting > 0) {
    text = `${String(waiting)} ${waiting === 1 ? "clip has" : "clips have"} not been listened to by the sound model yet.`;
    action = (
      <Button variant="outlined" color="inherit" onClick={classifyPending}>
        Recognise {waiting === 1 ? "it" : "them"}
      </Button>
    );
  } else if (!enabled) {
    text = "Automatic sound recognition is off (Settings → Recognition).";
  } else {
    return null;
  }

  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
      {pending > 0 ? <CircularProgress size={14} color="inherit" sx={{ color: "text.secondary" }} /> : null}
      <Typography variant="body2" sx={{ color: "text.secondary" }}>
        {text}
      </Typography>
      {action}
    </Box>
  );
}
