/**
 * The local end of the agent bridge (see src/agent/bridge.ts). Listens on 127.0.0.1 for app tabs,
 * forwards requests to the best connected tab and saves clips as WAV files. Used by the MCP server
 * (mcp/server.mjs) and the CLI (scripts/agent.mjs).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";

export const PORT = Number(process.env.SPECTROMETER_BRIDGE_PORT ?? 47913);
export const CLIP_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", ".agent", "clips");

// Only the app itself may connect: local dev servers and the published site (plus any extra origins).
const ALLOWED = [
  /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/,
  /^https:\/\/saschb2b\.github\.io$/,
  ...(process.env.SPECTROMETER_ORIGINS ?? "")
    .split(",")
    .filter(Boolean)
    .map((o) => new RegExp(`^${o.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`)),
];

export function startHub({ log = () => {} } = {}) {
  /** @type {Map<import("ws").WebSocket, { hello: any; connectedAt: number }>} */
  const tabs = new Map();
  /** @type {Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>} */
  const pending = new Map();
  const waiters = new Set();
  let seq = 0;
  let failure = null;

  const wss = new WebSocketServer({
    host: "127.0.0.1",
    port: PORT,
    maxPayload: 256 * 1024 * 1024,
    verifyClient: ({ origin }) => Boolean(origin) && ALLOWED.some((r) => r.test(origin)),
  });
  const ready = new Promise((ok) => {
    wss.on("listening", () => ok(true));
    wss.on("error", (e) => {
      failure =
        e.code === "EADDRINUSE"
          ? `Port ${PORT} is in use: another agent bridge (MCP server or CLI) is already running.`
          : String(e.message ?? e);
      log(failure);
      ok(false);
    });
  });

  wss.on("connection", (ws) => {
    tabs.set(ws, { hello: null, connectedAt: Date.now() });
    ws.on("message", (data) => {
      let msg;
      try {
        msg = JSON.parse(String(data));
      } catch {
        return;
      }
      if (msg.hello) {
        tabs.get(ws).hello = msg.hello;
        log(`tab connected: ${msg.hello.url}`);
        for (const w of waiters) w();
        return;
      }
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(msg.error));
      else p.resolve(msg.result);
    });
    ws.on("close", () => tabs.delete(ws));
  });

  const send = (ws, method, params, timeoutMs) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`The app did not answer ${method} within ${timeoutMs / 1000} s.`));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ id, method, params }));
    });

  const connected = () => [...tabs].filter(([, t]) => t.hello);

  async function waitForTab(ms) {
    if (connected().length > 0) return;
    await new Promise((ok) => {
      const done = () => {
        waiters.delete(done);
        clearTimeout(timer);
        ok();
      };
      const timer = setTimeout(done, ms);
      waiters.add(done);
    });
  }

  /** The tab to talk to: one listening to the microphone, else one running, else the newest. */
  async function pickTab() {
    const list = connected();
    if (list.length <= 1) return list[0]?.[0];
    const scored = await Promise.all(
      list.map(async ([ws, t]) => {
        try {
          const s = await send(ws, "status", {}, 2000);
          return {
            ws,
            score: (s.status === "running" ? 2 : 0) + (s.workspace === "mic" ? 1 : 0),
            at: t.connectedAt,
          };
        } catch {
          return { ws, score: -1, at: t.connectedAt };
        }
      }),
    );
    scored.sort((a, b) => b.score - a.score || b.at - a.at);
    return scored[0].ws;
  }

  async function call(method, params = {}, { timeoutMs = 130_000, waitMs = 8000 } = {}) {
    if (!(await ready)) throw new Error(failure);
    await waitForTab(waitMs);
    const ws = await pickTab();
    if (!ws) {
      throw new Error(
        "No Spectrometer tab is connected. Open the app (on localhost the bridge is on by default; on the " +
          "published site turn on Settings → Agent) and keep the tab open.",
      );
    }
    return send(ws, method, params, timeoutMs);
  }

  function tabList() {
    return connected().map(([, t]) => ({
      url: t.hello.url,
      connectedAt: new Date(t.connectedAt).toISOString(),
    }));
  }

  function close() {
    for (const ws of tabs.keys()) ws.close();
    wss.close();
  }

  return { call, tabList, close, ready };
}

/** Writes a `clip` result to .agent/clips and returns it without the audio payload. */
export function saveClip(result) {
  mkdirSync(CLIP_DIR, { recursive: true });
  const stamp = result.start.slice(0, 19).replace(/[:T]/g, "-");
  const name = `${stamp}_${(result.source ?? "sound").replace(/[^\w-]+/g, "_")}_${result.eventId}${
    result.mode === "isolated" ? "_isolated" : ""
  }.wav`;
  const path = join(CLIP_DIR, name);
  writeFileSync(path, Buffer.from(result.wavBase64, "base64"));
  const rest = { ...result };
  delete rest.wavBase64;
  return { ...rest, path, format: "WAV, 32-bit float, mono, unlevelled (as recorded)" };
}
