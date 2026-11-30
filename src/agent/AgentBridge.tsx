"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useStore } from "@/state/store";
import { type BridgeState, startBridge } from "./bridge";

let state: BridgeState = "off";
const listeners = new Set<() => void>();

function setState(s: BridgeState) {
  state = s;
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useBridgeState(): BridgeState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => "off",
  );
}

/** On by default when the app runs on this computer (development); opt-in on the public site. */
export function bridgeEnabled(setting: boolean | undefined): boolean {
  if (setting !== undefined) return setting;
  return typeof window !== "undefined" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname);
}

/** Keeps the agent bridge connected while it is enabled. Renders nothing. */
export function AgentBridge() {
  const setting = useStore((s) => s.settings.agentBridge);
  useEffect(() => {
    if (!bridgeEnabled(setting)) return;
    return startBridge(setState);
  }, [setting]);
  return null;
}
