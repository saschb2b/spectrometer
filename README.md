# Spectrometer

A live audio spectrometer that runs in the browser. It learns the sounds of your room, such as the fridge
or the hum from the machine room below, and labels them every time they come back.

**[Open the app →](https://saschb2b.github.io/spectrometer/)** (no install; try the demo apartment if you
have no mic at hand)

![Dashboard: live spectrogram with recognised sources](docs/screenshots/dashboard.png)

## What it does

- **Full-range, calibrated analysis.** Uses the mic's native sample rate up to Nyquist (0–24 kHz on a
  UMIK-1), with browser audio processing switched off. Load a UMIK-1/REW calibration file for a flat
  response and dB SPL.
- **Baseline.** Capture the quiet room once. Everything else is shown as a difference to it: a
  "+x dB(A) over baseline" readout, the baseline as a ghost trace on the spectrum, and a Δ view in which
  silence turns black.
- **Detect, cluster, label.** Sounds that stand out for a few seconds become sources, each with a
  fingerprint (excess per 1/12 octave plus tonal components such as 49 Hz, 98 Hz, …). Name a source once
  and later occurrences are recognised live, even when several sources overlap.
- **Isolate.** Fade everything outside one source's frequency footprint to see only that sound.
- **Record and review.** Live and review are one timeline (scroll back, Space to return). Record a time
  frame or save the last 10/30/60 s as a 32-bit float WAV.

| Δ vs. baseline                                              | Isolate one source                               |
| ----------------------------------------------------------- | ------------------------------------------------ |
| ![Delta baseline view](docs/screenshots/delta-baseline.png) | ![Isolated source](docs/screenshots/isolate.png) |

![Naming a source](docs/screenshots/source.png)

Audio is processed locally and never leaves the browser. Sources, events and the baseline are stored in
`localStorage`; export/import them as JSON in the settings.

## Using a UMIK-1

1. Plug it in. On Windows, set the device to **48 kHz** and turn off **audio enhancements**, and keep the
   input volume fixed.
2. Click **Start microphone**. A UMIK-1 is selected automatically.
3. Drop your calibration file (`7xxxxxx.txt`) on the start screen or in the settings. Use the level trim
   to match a 94 dB calibrator if you have one.
4. Press **B** in a quiet moment to capture the baseline, then let it listen.

Keyboard: `Space` live/review · `B` baseline · `R` record · `D` Δ view · `F` boxes · `H` mains guides ·
`1–4` time span · `S` settings.

## Development

```bash
npm install
npm run dev          # http://localhost:3000
npm run check        # typecheck, lint, format, unit tests
npm run trace        # detector timeline on the synthetic demo apartment
npm run build        # static export to out/
npm run screenshots  # e2e smoke test + regenerate docs/screenshots (after build)
```

Stack: Next.js 16 (static export), React 19 with React Compiler, MUI 9, TypeScript, zustand, WebGL2 and
the Web Audio API, Vitest, Playwright.

[AGENTS.md](AGENTS.md) documents the architecture, invariants and verification workflow for contributors
and coding agents. [docs/ux-research.md](docs/ux-research.md) explains the design decisions.

## Deployment

Pushes to `main` deploy to GitHub Pages via `.github/workflows/deploy.yml`. One-time setup: **Settings →
Pages → Source: GitHub Actions**.

## License

MIT
