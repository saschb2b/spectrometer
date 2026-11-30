#!/usr/bin/env node
// PostToolUse hook: run Prettier on the file Claude just edited/wrote (if Prettier handles it).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

let input = "";
try {
  input = readFileSync(0, "utf8");
} catch {
  process.exit(0);
}
const file = JSON.parse(input || "{}")?.tool_input?.file_path;
const prettier = "node_modules/prettier/bin/prettier.cjs";
if (
  !file ||
  !existsSync(prettier) ||
  !/\.(tsx?|mjs|cjs|js|json|md|css|ya?ml)$/.test(file) ||
  /node_modules|[\/]out[\/]/.test(file)
) {
  process.exit(0);
}
try {
  execFileSync(process.execPath, [prettier, "--write", "--log-level", "warn", file], { stdio: "inherit" });
} catch {
  // Formatting problems are reported by `npm run check`; never block the edit.
}
