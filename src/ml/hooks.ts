import { useSyncExternalStore } from "react";
import { loadLabels, modelState, onModelState, type ModelState } from "./classifier";

/** Model download/initialisation state, for status lines. */
export function useModelState(): ModelState {
  return useSyncExternalStore(onModelState, modelState, () => "idle");
}

let labels: string[] | null = null;
const listeners = new Set<() => void>();

function subscribeLabels(l: () => void) {
  listeners.add(l);
  if (!labels) {
    void loadLabels().then(
      (x) => {
        labels = x;
        for (const fn of listeners) fn();
      },
      () => undefined,
    );
  }
  return () => {
    listeners.delete(l);
  };
}

/** AudioSet class names (fetched once, ~10 KB), or null while loading. */
export function useAudioSetLabels(): string[] | null {
  return useSyncExternalStore(
    subscribeLabels,
    () => labels,
    () => null,
  );
}
