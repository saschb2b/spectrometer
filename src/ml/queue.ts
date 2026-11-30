import { useSyncExternalStore } from "react";
import { levelForListening } from "@/dsp/isolateAudio";
import { eventClipInfo } from "@/lib/eventAudio";
import { loadSnippet } from "@/state/snippets";

/**
 * Background classification of event clips, one at a time (the model is CPU-bound). The store
 * enqueues an event when its clip has been saved; results go back through `applyClassification`.
 */
let pending = 0;
let chain: Promise<void> = Promise.resolve();
const queued = new Set<string>();
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function queueClassification(eventId: string): void {
  if (queued.has(eventId)) return;
  queued.add(eventId);
  pending++;
  emit();
  chain = chain
    .then(() => run(eventId))
    .catch((e: unknown) => {
      console.warn("classification failed", e);
    })
    .finally(() => {
      queued.delete(eventId);
      pending--;
      emit();
    });
}

async function run(eventId: string): Promise<void> {
  // Imported lazily: keeps the store free of a static import cycle and the model out of first load.
  const [{ useStore }, { classify, loadLabels }] = await Promise.all([
    import("@/state/store"),
    import("./classifier"),
  ]);
  const s = useStore.getState();
  const ev = s.workspaces[s.activeKind].events.find((e) => e.id === eventId);
  if (!ev?.snippetId) return;
  const snippet = await loadSnippet(ev.snippetId);
  if (!snippet) return;
  const info = await eventClipInfo(ev);
  // The event itself (plus a little context), levelled: the model was trained on normal levels.
  const sr = snippet.sampleRate;
  const [a, b] = info?.mark ?? [0, snippet.samples.length / sr];
  const from = Math.max(0, Math.floor((a - 0.25) * sr));
  const to = Math.min(snippet.samples.length, Math.ceil((b + 0.25) * sr));
  const clip = levelForListening(snippet.samples.slice(from, to), sr, null);
  const [result, labels] = await Promise.all([classify(clip, sr), loadLabels()]);
  useStore.getState().applyClassification(eventId, result, labels);
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Number of clips waiting for (or in) classification, outside React. */
export function pendingClassifications(): number {
  return pending;
}

/** Number of clips waiting for (or in) classification. */
export function usePendingClassifications(): number {
  return useSyncExternalStore(
    subscribe,
    () => pending,
    () => 0,
  );
}
