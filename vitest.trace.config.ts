import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** `npm run trace` — prints the detector timeline for the demo scene (see scripts/detector-trace.ts). */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { include: ["scripts/detector-trace.ts"], environment: "node" },
});
