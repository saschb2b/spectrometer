"use client";

import { useSyncExternalStore } from "react";
import Button from "@mui/material/Button";
import Snackbar from "@mui/material/Snackbar";
import { useStore } from "@/state/store";
import type { Workspace } from "@/state/types";

/** Every organising action in the Lab (move, remove, merge) can be undone once, from a toast. */
let pending: { label: string; snapshot: Workspace; id: number } | null = null;
const listeners = new Set<() => void>();
let seq = 0;

function emit() {
  for (const l of listeners) l();
}

export function undoable(label: string, action: () => void): void {
  const s = useStore.getState();
  pending = { label, snapshot: s.workspaces[s.activeKind], id: ++seq };
  action();
  emit();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function UndoSnackbar() {
  const current = useSyncExternalStore(
    subscribe,
    () => pending,
    () => null,
  );
  const close = () => {
    pending = null;
    emit();
  };
  return (
    <Snackbar
      key={current?.id}
      open={current !== null}
      autoHideDuration={8000}
      onClose={(_, reason) => {
        if (reason !== "clickaway") close();
      }}
      message={current?.label}
      anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      action={
        <Button
          color="primary"
          size="small"
          onClick={() => {
            if (current) useStore.getState().importWorkspace(current.snapshot);
            close();
          }}
        >
          Undo
        </Button>
      }
    />
  );
}
