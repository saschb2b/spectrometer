import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** Isolation tools: `npm run bench:isolate` (scores) and `npm run isolate:file` (real WAVs). */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["scripts/isolation-bench.ts", "scripts/isolate-file.ts", "scripts/classify-check.ts"],
    environment: "node",
  },
});
