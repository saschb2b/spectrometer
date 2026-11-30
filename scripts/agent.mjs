/**
 * The agent bridge from the command line, without MCP: `npm run agent -- <method> [json params]`.
 * Methods: status, sources, source {"id"}, events {"source","since","limit"}, clip {"id","isolated"},
 * classify {"ids"}. Waits up to 10 s for a tab to connect. Clips are saved to .agent/clips.
 */
import { saveClip, startHub } from "../mcp/hub.mjs";

const [method = "status", raw = "{}"] = process.argv.slice(2);
const hub = startHub({ log: (m) => process.stderr.write(`${m}\n`) });
try {
  let result = await hub.call(method, JSON.parse(raw), { waitMs: 10_000 });
  if (method === "clip") result = saveClip(result);
  if (method === "status") result = { ...result, tabs: hub.tabList() };
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
} catch (e) {
  process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
  process.exitCode = 1;
} finally {
  hub.close();
}
