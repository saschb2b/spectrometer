#!/usr/bin/env node
/**
 * End-to-end smoke test + README screenshots.
 *
 * Serves the static export in ./out (run `npm run build` first) or uses --url, drives the demo
 * apartment through the `window.spectrometer` automation hook, asserts that the detector learns
 * and recognises sources, that the sound model loads and runs, and writes PNGs to docs/screenshots/.
 *
 *   npm run build && npm run screenshots
 *   npm run screenshots -- --url http://localhost:3000
 *
 * Uses the installed Chrome (PW_CHANNEL=chrome, default) or Playwright's Chromium (PW_CHANNEL=chromium).
 */
import { createReadStream, existsSync, mkdirSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { chromium } from "@playwright/test";

const args = process.argv.slice(2);
const urlArg = args.includes("--url") ? args[args.indexOf("--url") + 1] : null;
const outDir = resolve("docs/screenshots");
mkdirSync(outDir, { recursive: true });

const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".wasm": "application/wasm",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".json": "application/json",
  ".txt": "text/plain",
  ".ico": "image/x-icon",
};

function serveOut() {
  const root = resolve("out");
  if (!existsSync(root)) throw new Error("./out not found — run `npm run build` first or pass --url.");
  const server = createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    let file = join(root, p);
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
    if (!existsSync(file)) {
      res.writeHead(404).end("not found");
      return;
    }
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
    createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(0, () => ok(server)));
}

const log = (...m) => console.log("·", ...m);

const server = urlArg ? null : await serveOut();
const url = urlArg ?? `http://localhost:${server.address().port}/`;
const channel = process.env.PW_CHANNEL ?? "chrome";
const browser = await chromium.launch({ channel: channel === "chromium" ? undefined : channel });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1.25 });
page.on("pageerror", (e) => {
  console.error("page error:", e.message);
  process.exitCode = 1;
});

try {
  await page.goto(url);
  await page.waitForFunction(() => window.spectrometer !== undefined);
  await page.getByText("Try the demo apartment").waitFor();
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(outDir, "start.png") });
  log("start.png");

  await page.evaluate(() => window.spectrometer.store.getState().start("demo"));
  const streamTime = () => page.evaluate(() => window.spectrometer.engine()?.history.latestTime ?? 0);
  const waitForTime = async (t) => {
    while ((await streamTime()) < t) await page.waitForTimeout(500);
  };

  // Name sources by their tonal fingerprint as soon as they have been learned.
  const nameSources = () =>
    page.evaluate(() => {
      const st = window.spectrometer.store.getState();
      const ws = st.workspaces[st.activeKind];
      const near = (p, f) => p.tonal.some((x) => Math.abs(x - f) < f * 0.012);
      for (const p of ws.profiles) {
        if (p.named || p.occurrences === 0) continue;
        if (p.kind === "short") {
          if (p.freqHi > 0 && p.freqHi < 200)
            st.updateProfile(p.id, { name: "Thump upstairs", named: true, color: "#A78BFA" });
          else st.updateProfile(p.id, { name: "Knocking", named: true, color: "#60A5FA" });
          continue;
        }
        if (near(p, 1180) || near(p, 200) || near(p, 300))
          st.updateProfile(p.id, { name: "Technical room", named: true, color: "#FF5C8A" });
        else if (near(p, 49.3) || near(p, 148))
          st.updateProfile(p.id, { name: "Fridge", named: true, color: "#2DD4BF" });
        else if (p.freqLo > 1500 || p.tonal.some((x) => x > 2000))
          st.updateProfile(p.id, { name: "Kettle", named: true, color: "#F5B841" });
      }
      return ws.profiles.map((p) => p.name);
    });

  await waitForTime(52);
  log("after first cycles:", await nameSources());
  await waitForTime(72);
  log("after kettle:", await nameSources());
  await waitForTime(80.5);

  const state = await page.evaluate(() => {
    const st = window.spectrometer.store.getState();
    const ws = st.workspaces[st.activeKind];
    const names = new Map(ws.profiles.map((p) => [p.id, p.name]));
    return {
      profiles: ws.profiles.map((p) => p.name),
      events: ws.events.map((e) => `${names.get(e.profileId)}:${e.via}`),
      live: (st.tick?.live ?? []).map((d) => names.get(d.profileId) ?? "unknown"),
      baseline: ws.baseline !== null,
    };
  });
  log("state:", JSON.stringify(state));
  const fail = (m) => {
    throw new Error(`Smoke test failed: ${m}`);
  };
  if (!state.baseline) fail("no baseline captured");
  for (const n of ["Fridge", "Technical room", "Kettle", "Knocking", "Thump upstairs"])
    if (!state.profiles.includes(n)) fail(`source ${n} not learned`);
  if (!state.live.includes("Fridge")) fail("fridge not recognised on its second cycle");

  await page.mouse.move(700, 520);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(outDir, "dashboard.png") });
  log("dashboard.png");

  await page.mouse.move(1500, 60);
  await page.evaluate(() => window.spectrometer.store.getState().setSettings({ deltaView: true }));
  await page.waitForTimeout(400);
  await page.locator("main").screenshot({ path: join(outDir, "delta-baseline.png") });
  await page.evaluate(() => window.spectrometer.store.getState().setSettings({ deltaView: false }));
  log("delta-baseline.png");

  await page.evaluate(() => {
    const st = window.spectrometer.store.getState();
    const room = st.workspaces[st.activeKind].profiles.find((p) => p.name === "Technical room");
    st.setIsolate(room.id);
  });
  await page.waitForTimeout(400);
  await page.locator("main").screenshot({ path: join(outDir, "isolate.png") });
  await page.evaluate(() => window.spectrometer.store.getState().setIsolate(null));
  log("isolate.png");

  await page.evaluate(() => {
    const st = window.spectrometer.store.getState();
    const fridge = st.workspaces[st.activeKind].profiles.find((p) => p.name === "Fridge");
    st.selectProfile(fridge.id);
  });
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(outDir, "source.png") });
  log("source.png");
  await page.evaluate(() => window.spectrometer.store.getState().selectProfile(null));

  // Short events: the second knock sequence (95 s) and thump (100.5 s) must be recognised.
  await waitForTime(103);
  const shorts = await page.evaluate(() => {
    const st = window.spectrometer.store.getState();
    const ws = st.workspaces[st.activeKind];
    const names = new Map(ws.profiles.map((p) => [p.id, p.name]));
    return ws.events
      .filter((e) => e.t0 > 90)
      .map((e) => `${names.get(e.profileId)}:${e.via}:${e.snippetId ? "audio" : "-"}`);
  });
  log("short events:", JSON.stringify(shorts));
  if (!shorts.some((e) => e.startsWith("Knocking:cluster"))) fail("knocking not recognised");
  if (!shorts.some((e) => e.startsWith("Thump upstairs:cluster"))) fail("thump not recognised");
  if (!shorts.some((e) => e.endsWith(":audio"))) fail("no audio snippets kept");
  await page.getByRole("tab", { name: /Activity/ }).click();
  await page.waitForTimeout(500);
  await page.locator("aside").screenshot({ path: join(outDir, "activity.png") });
  log("activity.png");

  // The Lab: overview, then the fridge's detail page.
  await page.evaluate(() => {
    const st = window.spectrometer.store.getState();
    st.updateProfile(st.workspaces[st.activeKind].profiles.find((p) => p.name === "Fridge").id, {
      category: "appliance",
      notes: "Kitchen fridge compressor.",
    });
    st.updateProfile(st.workspaces[st.activeKind].profiles.find((p) => p.name === "Technical room").id, {
      category: "building",
    });
    st.openInLab(null);
  });
  await page.waitForTimeout(600);
  if (!(await page.getByText("Your room").isVisible())) fail("lab overview not shown");
  await page.screenshot({ path: join(outDir, "lab-overview.png") });
  log("lab-overview.png");
  await page.evaluate(() => {
    const st = window.spectrometer.store.getState();
    st.openInLab(st.workspaces[st.activeKind].profiles.find((p) => p.name === "Fridge").id);
  });
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(outDir, "lab-source.png") });
  log("lab-source.png");
  await page.getByRole("tab", { name: /Occurrences/ }).click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(outDir, "lab-occurrences.png") });
  log("lab-occurrences.png");

  // The sound model loads from the static site (ONNX Runtime wasm and model under basePath) and runs.
  const heard = await page.evaluate(() => {
    const sr = 48000;
    const tone = Float32Array.from(
      { length: sr * 2 },
      (_, i) => 0.3 * Math.sin((2 * Math.PI * 440 * i) / sr),
    );
    return window.spectrometer.classify(tone, sr);
  });
  log("sound model, 440 Hz tone:", heard.map(([n, p]) => `${n} ${Math.round(p * 100)}%`).join(" · "));
  if (heard.length !== 5 || !heard.every(([n, p]) => typeof n === "string" && Number.isFinite(p)))
    fail("sound model did not run");
} finally {
  await browser.close();
  server?.close();
}
