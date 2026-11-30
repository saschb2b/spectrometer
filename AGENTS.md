# AGENTS.md

Guide for coding agents (and humans) working on this repository. Read it fully before changing code.

## What this is

A browser-only, static (GitHub Pages) audio spectrometer. A measurement microphone (miniDSP UMIK-1 or
any input) is analysed live. The app captures a **baseline** of the quiet room, then **detects, isolates
and labels** recurring sounds (fridge, machine-room hum, …). It is face recognition for sound: unknown
sounds become clusters, the user names them, and later occurrences are recognised live.

There is no backend. Audio never leaves the browser.

## Commands

| Command                               | What it does                                                                     |
| ------------------------------------- | -------------------------------------------------------------------------------- |
| `npm run dev`                         | Dev server on http://localhost:3000 (`.claude/launch.json` → `dev`)              |
| `npm run check`                       | **The gate:** typecheck + ESLint (0 warnings) + Prettier check + unit tests      |
| `npm test`                            | Vitest unit tests (`src/**/*.test.ts`, node environment)                         |
| `npm run trace`                       | Prints the detector's timeline vs. ground truth for the synthetic demo apartment |
| `npm run bench:isolate`               | Isolation quality (SDR) on synthetic mixtures with known parts                   |
| `npm run isolate:file`                | Isolate a real WAV (`INPUT=… OUTDIR=…`), prints before/after levels              |
| `npm run agent -- <method> [json]`    | Ask a running app tab via the agent bridge (status, sources, events, clip, …)    |
| `npm run classify:check`              | Sound model on bench sounds (+ `INPUT=clip.wav`): labels and grouping similarity |
| `npm run build`                       | Static export to `out/` (set `NEXT_PUBLIC_BASE_PATH=/spectrometer` for Pages)    |
| `npm run screenshots`                 | E2E smoke test on `out/` + regenerates `docs/screenshots/*.png` (needs a build)  |
| `npm run lint:fix` / `npm run format` | Auto-fix lint / format                                                           |

Definition of done for any change: `npm run check` passes. For UI changes, also look at the running app
(see "Verifying UI changes"). For DSP or detector changes, also read the `npm run trace` output.

## Stack

Next.js 16 (App Router, `output: "export"`), React 19 + React Compiler, MUI 9 (Emotion), TypeScript 6
(strict), zustand, Vitest, Playwright (screenshots only), ESLint 9 flat config (`next/core-web-vitals`,
`typescript-eslint` strict + stylistic type-checked, `react-hooks` incl. React Compiler rules), Prettier.

## Architecture

```
src/
  dsp/            Pure TypeScript signal processing. No DOM, no React. Runs in the browser AND in tests.
    fft.ts          Radix-2 FFT, Hann window, power spectrum in dBFS(RMS)
    analyzer.ts     Sample stream → overlapping frames (power, dB, 1/12-octave bands)
    bands.ts        Fixed 1/12-octave band grid (15.6 Hz – 32 kHz), independent of FFT size
    logGrid.ts      Fixed 2048-cell log-frequency display grid (10 Hz – Nyquist)
    tonal.ts        Narrowband peak finder (hums, whines) + tonal matching
    baseline.ts     Baseline capture (mean band levels, std, display-grid spectrum, weighted levels)
    detector.ts     The recogniser: presence matching of known profiles + unknown-event clustering
    pipeline.ts     Wires the above together per frame. The browser engine and the tests both use it
    calibration.ts  UMIK-1 / REW calibration file parser, SPL offset
    demoScene.ts    Deterministic synthetic apartment (fridge, technical room hum, kettle)
    colormaps.ts, units.ts, wav.ts
  audio/
    engine.ts       AudioContext + AudioWorklet tap (mic) or demo synth → pipeline → history
    history.ts      Ring buffer of display rows (2048 cells × 4096 rows) read by the renderers
  state/
    store.ts        zustand store: settings, workspaces (mic persisted / demo ephemeral), runtime state
    types.ts        SoundProfile, SoundEvent, Clip, Settings
  components/     React UI. Canvas/WebGL renderers run their own rAF loops
    spectrogram/    WebGL2 spectrogram (SpectrogramGL.ts) + overlay canvas (axes, boxes, crosshair)
    sidebar/        Now hearing, stat tiles, sources gallery, activity log + night timeline, clips
    lab/            The Lab view (#lab): library, overview (duplicates, table, sound map), source
                    detail (summary, fingerprint spread, heat map, occurrence review, compare), undo
  ml/             Sound recognition with a small local model (see "Sound types" below)
    melFrontend.ts  EfficientAT's log-mel preprocessing + 48 → 32 kHz resampler (pure, tested vs PyTorch)
    classifier.ts   ONNX Runtime Web session (lazy), 10 s model input, grouping vector (`soundVector`)
    labels.ts       AudioSet label → source name / Lab category; room and umbrella labels
    autoLabel.ts    Per-source running means, name suggestions, "belongs elsewhere" decisions (pure)
    queue.ts        Background queue: snippet → classify → `store.applyClassification`
  lib/            Scales, formatting, canvas helpers, isolate mask
scripts/
  screenshots.mjs   E2E smoke test + README screenshots (drives the app via window.spectrometer)
  detector-trace.ts Detector timeline printer (`npm run trace`)
```

Data flow per frame (~21 ms hop): `AudioWorklet chunk → AnalysisPipeline.push → Frame` → display row
into `SpectrogramHistory`, detector outputs → `store.handleOutputs`, and a throttled `tick` (8 Hz) →
store → React. The renderers (spectrogram, event lane, spectrum) never get React state per frame. They
read `useStore.getState()` and `engine.history` inside `requestAnimationFrame`.

## Invariants: don't break these

- **Units.** Everything in `src/dsp` is uncalibrated **dBFS RMS** (a full-scale sine reads −3.01 dB).
  The calibration curve and the SPL offset (`124 − SensFactor + trim`) are applied only for display, in
  `engine.ts` and `pipeline.binCorrection`/`gridCorrection`. Baselines and signatures are stored
  uncalibrated so they survive calibration changes.
- **Signatures** are `number[BAND_COUNT]` of mean excess dB over the reference, with values `< SIG_MIN_DB`
  set to 0. The band grid is fixed. Never make it depend on FFT size or sample rate, or stored profiles
  break.
- **`src/dsp` stays pure** (no `window`, no React, deterministic given its inputs). It must be testable in
  node.
- **Static export only.** No API routes, server actions, `next/image` optimisation, or runtime env. Asset
  URLs must respect `basePath` (the AudioWorklet is loaded from a Blob URL for this reason).
- **Browser-only modules** (Web Audio, WebGL, localStorage) load through `next/dynamic(..., { ssr: false })`
  in `src/app/page.tsx`. Keep it that way.
- **Measurement input:** `getUserMedia` with echoCancellation/noiseSuppression/autoGainControl disabled.
  The AudioContext runs at the track's native sample rate (full bandwidth up to Nyquist).
- **Performance:** the pipeline must stay well above real time (the trace prints the factor, about 15–20×
  on a laptop). Avoid allocations in per-frame paths (`push`, `process`, render loops).
- **React Compiler** is on. Follow the `react-hooks` lint rules: no ref reads during render, no
  `setState` synchronously in effects, no impure calls (`Date.now()`) in render (use `useNow`).

## The detector, briefly

1. Band levels are smoothed in dB (τ 0.35 s, plus a fast copy at τ 50 ms). The reference is the
   baseline, or an adaptive noise floor until one exists. Bands below `minFreqHz` (30 Hz) are ignored,
   and a band can only start or sustain an event when its A-weighted level is within 25 dB of the
   room's A-weighted level (`AUDIBLE_RANGE_DB`). Infrasound drift in a very quiet room is therefore
   not a "sound" (`src/dsp/quietRoom.test.ts`).
2. **Presence (known profiles):** each frame, `score = coverage × (0.3 + 0.7·shapeCorr) × tonalFactor`.
   Hysteresis is on ≥ 0.55 for 0.8 s and off < 0.35 for 1.6 s. Several profiles can be present at
   once. Bands much louder than a profile expects are left out of its shape score, so overlapping
   sounds don't hide it.
3. **Unknown events:** excess not explained by present profiles. When one ends (≥ `minEventSec`), or
   after 30 s if it never ends, its signature is compared to all profiles. Similarity ≥ `matchThreshold`
   counts as an occurrence (`via: "cluster"`); otherwise a new unnamed profile ("Unknown n") is created.
4. **Short events** (fast path, `processShort`): knocks, thumps and doors between `shortMinSec` and
   `minEventSec`. An event must start with an onset (fast level ≥ 4 dB above the slow one), so fading
   hums never open one. Bands where a running source is audible are hidden; short profiles
   (`kind: "short"`) match on band signature × duration. A partly hidden burst is only labelled when
   the match is unambiguous.
5. Profiles slowly learn from new occurrences (`LEARN_RATE`) unless `learn` is off.

**Audio snippets:** for every occurrence the engine cuts ~1.5 s before to 1 s after the event (long
events: their last ~9 s) from its 60 s raw ring (`AudioEngine.flushSnippets`). The store keeps them in
IndexedDB for the microphone workspace (`src/state/snippets.ts`, 12 per source, 400 in total). "Play
isolated" (`src/dsp/isolateAudio.ts`) learns a noise profile per frequency from the clip's own quiet
part (or the baseline), estimates gains with OM-LSA (Ephraim–Malah log-spectral amplitude with
decision-directed SNR and presence probability, Cohen & Berdugo 2001) with limited reduction, applies a
soft source footprint, and tone handling: long windows for hums (own tones kept, foreign tones cut),
21 ms windows for short sounds. Sources overlapping in time are passed as `others`. Quality is measured,
not guessed: `npm run bench:isolate` prints SDR per scenario (`src/dsp/isolationBench.ts`), and
`src/dsp/isolateAudio.test.ts` holds the floor. For real recordings: `INPUT=clip.wav OUTDIR=dir npm run
isolate:file` (finds the sound automatically and prints noise reduction numbers). Harmonic/percussive
splitting exists (`hpss`) but is off: it lost on the bench.

When tuning: change one thing, run `npm run trace`, and compare against the printed ground truth. Then
run `npm test`. `src/dsp/detector.test.ts` encodes the behaviour the product depends on.

## Sound types (the local model)

Clips are also heard by EfficientAT `mn10_as` (MobileNetV3 trained on AudioSet, 527 classes, MIT,
Florian Schmid) running in ONNX Runtime Web (wasm, one thread: GitHub Pages cannot send COOP/COEP).
Files: `public/models/` (19.5 MB ONNX, mel filter bank, labels; committed) and `public/ort/` (copied from
`node_modules` by `scripts/copy-ort.mjs` before dev/build; ignored). Everything loads from the site
under `basePath`, on first use, and runs in the browser.

- **Microphone workspace only.** The demo's synthetic sounds are unlike anything the model was trained
  on (synthetic knocks read as "Sawing 100 %" with short inputs), so the demo is never classified. For
  testing in the demo use `window.spectrometer.classifyEvent(id)` or `.classify(samples, sr)`.
- **10 s input.** The network saturates on short inputs (dozens of classes at 100 % below ~3 s, also
  in PyTorch). Every clip is repeated to 10 s, like AudioSet clips (`toModelInput`).
- **Grouping vector:** centred, normalised logits (cosine = Pearson correlation). The network's own
  embedding is non-negative and barely separates sounds by cosine. Same sound ≈ 0.99, two hums ≈ 0.77,
  hum vs knock ≈ 0.55.
- **What it changes** (`applyClassification`): the event gets its top classes and similarity to its
  source; the source keeps running means (`ml`). An unnamed source is named once the model agrees
  (≥ 0.3 mean over ≥ 2 clips, a specific class preferred over its umbrella class), with
  `autoNamed: true`; names typed by the user are never touched. An unverified event moves to another
  source only when it clearly sounds like that one (≥ 0.8) and not like its own (< 0.6). Typicality
  and "Same sound?" take the lower of fingerprint and model similarity: the model can veto (a hum is
  not a knock) but not vouch, because it hears all hums as alike.
- Preprocessing must match PyTorch: `src/ml/ml.test.ts` compares the mel frontend with
  `src/ml/fixtures/mel-reference.json`. To re-export the model, see `scripts/export-efficientat.py`.

Known limitation: sweeping tones (the kettle) match the static band template weakly, so they are
recognised late or as `cluster` matches after the fact.

## Agent bridge (MCP): reading a real session

Real recordings live in the user's browser (localStorage, IndexedDB). The agent bridge lets an agent
read them directly. `mcp/server.mjs` is an MCP server (registered in `.mcp.json`) that listens on
`ws://127.0.0.1:47913`. The app (`src/agent/bridge.ts`) connects out to it, on by default on
localhost and opt-in on the published site (Settings → Agent). Only the app's own origins may connect.

Tools: `status` (what it hears now, levels, device, model state, settings), `list_sources`,
`get_source` (fingerprint and all events), `list_events`, `get_clip` (saves the event's audio as a WAV
in `.agent/clips/`, recorded or isolated, ready for `npm run classify:check` / `npm run isolate:file`)
and `classify` (runs the sound model, also on the demo). Everything is read-only except `classify`.
Without MCP, use the same calls from the shell: `npm run agent -- events '{"limit":20}'`. Only one
bridge (MCP server or CLI) can own the port at a time.

Use it to tune on real data: list what was detected, pull clips of doubtful events, and replay them
through the tools in `scripts/`. Editing files reloads a dev tab (Fast Refresh), which stops a running
recording. Work in a separate worktree/dev server while the user records.

## Verifying UI changes

1. Start the dev server (`.claude/launch.json` config `dev`, or `npm run dev`).
2. Click **Try the demo apartment**, or call `await window.spectrometer.store.getState().start("demo")`.
   The demo captures its own baseline in the first 5 s. Fridge cycles start at 7 s, the technical room at
   33 s, knocks at 51 s, a thump at 54.5 s, the kettle at 62 s (see `DEMO_TIMELINE`).
3. Automation hook: `window.spectrometer.store` (zustand store: `getState()`, `setState`, all actions) and
   `window.spectrometer.engine()` (the `AudioEngine`, e.g. `engine().history.latestTime`).
4. For a full end-to-end check: `npm run build && npm run screenshots`. It fails if the demo does not
   produce a baseline, five learned sources (three continuous, two short), a live recognition,
   recognised short events with audio, or if the sound model does not load and run from the export.

Real microphones cannot be tested headlessly. If you change `engine.ts` mic code, say so in your summary
so a human can test with hardware.

## Conventions

- MUI `sx` with tokens from `src/app/theme.ts` (`tokens.*`). Dark-only UI. Monospace (`tokens.mono`)
  and tabular numbers for readouts. Always show units.
- **Colour** (Material colour roles). Surfaces, text, controls, lists and single-source charts are
  neutral graphite. `tokens.accent` marks the one primary action in a context and selected toggles;
  selected list items get a neutral highlight, never a coloured border. **Source colours** exist only
  where several sources share one visualisation without a label on every mark: spectrogram boxes,
  event-lane bars and the sound map (with a legend). No colour dots next to names: the name already
  identifies the source. Two-source overlays use solid vs. dashed, not hues. `live`/`warn`/`danger`
  mean status only (listening, recording, over baseline, warnings). No gradients or tinted panels for
  decoration. If a colour does not guide the eye to something important, group something, or encode
  data that has no other label, leave it out.
- Canvas drawing: size with `fitCanvas`, loop with `startLoop`. Share pointer state via `hover`
  (`src/lib/format.ts`).
- State: add actions to `src/state/store.ts`. Components select narrow slices (`useStore((s) => s.x)`).
- Imports use `@/…`. Type-only imports use inline `type`.
- Keep the README concise. If the UI changes visibly, regenerate screenshots with `npm run screenshots`.
- UX direction and rationale: `docs/ux-research.md` (live dashboard and Lab).
- Audio playback goes through the single global player (`src/lib/player.ts`, `playEvent` in
  `src/lib/eventAudio.ts`). UI: `ClipPlayer` (spectrogram scrubber), `PlayButton` (progress ring for
  rows), `NowPlayingBar` (docked transport). Don't create `Audio` elements in components.
- Lab edits that change data (move/remove/merge) go through `undoable()` (`src/components/lab/undo.tsx`).
  Events carry a compact fingerprint (`sig`, `src/lib/sigCodec.ts`) used for typicality, spread and the
  sound map; keep it when creating events.
