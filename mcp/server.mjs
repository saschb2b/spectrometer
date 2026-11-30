#!/usr/bin/env node
/**
 * MCP server for the Spectrometer: lets an agent (Claude Code, …) read a running app tab.
 * Registered for this repository in .mcp.json. Talks to the tab through the local bridge (hub.mjs);
 * stdout belongs to MCP, so all logging goes to stderr.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { saveClip, startHub } from "./hub.mjs";

const hub = startHub({ log: (m) => process.stderr.write(`[spectrometer] ${m}\n`) });
const server = new McpServer({ name: "spectrometer", version: "1.0.0" });

const text = (value) => ({ content: [{ type: "text", text: JSON.stringify(value) }] });
const tool = (name, description, inputSchema, run) =>
  server.registerTool(
    name,
    { description, inputSchema, annotations: { readOnlyHint: name !== "classify" } },
    async (args) => {
      try {
        return text(await run(args));
      } catch (e) {
        return { ...text({ error: e instanceof Error ? e.message : String(e) }), isError: true };
      }
    },
  );

tool(
  "status",
  "What the Spectrometer tab is doing right now: workspace (mic/demo), device and sample rate, level and " +
    "excess over the baseline, which sources it hears this moment, strongest tones, counts, sound-model " +
    "state and detector settings. Also lists connected tabs.",
  {},
  async () => ({ ...(await hub.call("status")), tabs: hub.tabList() }),
);

tool(
  "list_sources",
  "All learned sources with kind, category, occurrences, total time, peak excess (dB over the quiet room), " +
    "frequency range, tonal components, a plain-language summary and what the sound model hears.",
  {},
  () => hub.call("sources"),
);

tool(
  "get_source",
  "One source in depth: its fingerprint (excess per 1/12-octave band), notes and every event.",
  { source: z.string().describe("Source id or exact name") },
  ({ source }) => hub.call("source", { id: source }),
);

tool(
  "list_events",
  "Detected events, newest first: source, start time, duration, excess, frequency range, how it was matched " +
    "(presence/cluster/new), typicality, model labels and whether a clip was kept.",
  {
    source: z.string().optional().describe("Only this source (id or exact name)"),
    since: z.string().optional().describe("ISO time; only events starting after it"),
    limit: z.number().int().positive().max(2000).optional().describe("Default 200"),
  },
  (args) => hub.call("events", args),
);

tool(
  "get_clip",
  "Saves an event's audio (~1.5 s before to 1 s after, longer for long events) as a WAV file in .agent/clips " +
    "and returns its path and where the event sits in it. Use the file with `npm run classify:check` " +
    "(INPUT=…) or `npm run isolate:file`.",
  {
    eventId: z.string(),
    isolated: z.boolean().optional().describe("The isolated version instead of the recording"),
  },
  async ({ eventId, isolated }) =>
    saveClip(await hub.call("clip", { id: eventId, isolated: isolated ?? false })),
);

tool(
  "classify",
  "Runs the sound model on kept clips that have no labels yet (or on the given events), in any workspace, " +
    "waits and returns the updated events. Adds labels; may auto-name sources or move events as in the app.",
  { eventIds: z.array(z.string()).optional() },
  ({ eventIds }) => hub.call("classify", eventIds ? { ids: eventIds } : {}),
);

// The bridge's socket server would keep Node alive: exit with the client.
const shutdown = () => {
  hub.close();
  process.exit(0);
};
process.stdin.on("end", shutdown);
process.stdin.on("close", shutdown);

await server.connect(new StdioServerTransport());
