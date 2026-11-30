// Copies ONNX Runtime Web's WebAssembly files into public/ort so the static site serves them itself
// (no CDN at runtime). Runs before `dev` and `build`.
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const from = join("node_modules", "onnxruntime-web", "dist");
const to = join("public", "ort");
mkdirSync(to, { recursive: true });
for (const f of ["ort-wasm-simd-threaded.wasm", "ort-wasm-simd-threaded.mjs"])
  copyFileSync(join(from, f), join(to, f));
console.log("onnxruntime-web runtime copied to public/ort");
