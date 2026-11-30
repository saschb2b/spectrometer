/**
 * Keeps the screen (and with it the machine) awake while listening, so overnight monitoring is not
 * cut off by sleep. Browsers release the lock when the tab is hidden; it is re-acquired when the
 * tab becomes visible again.
 */
export type WakeState = "off" | "on" | "unsupported" | "denied";

let sentinel: WakeLockSentinel | null = null;
let wanted = false;
let notify: ((s: WakeState) => void) | null = null;

async function acquire(): Promise<void> {
  if (!("wakeLock" in navigator)) {
    notify?.("unsupported");
    return;
  }
  try {
    sentinel = await navigator.wakeLock.request("screen");
    notify?.("on");
    sentinel.addEventListener("release", () => {
      sentinel = null;
      if (wanted) notify?.("off");
    });
  } catch {
    notify?.("denied");
  }
}

function onVisibility(): void {
  if (wanted && document.visibilityState === "visible" && !sentinel) void acquire();
}

export async function keepAwake(onChange: (s: WakeState) => void): Promise<void> {
  notify = onChange;
  if (!wanted) document.addEventListener("visibilitychange", onVisibility);
  wanted = true;
  if (!sentinel) await acquire();
}

export async function releaseAwake(): Promise<void> {
  wanted = false;
  document.removeEventListener("visibilitychange", onVisibility);
  const s = sentinel;
  sentinel = null;
  await s?.release().catch(() => undefined);
}
