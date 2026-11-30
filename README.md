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
- **Detect, cluster, label.** Hums that stand out for a few seconds and short sounds (knocks, thumps, a
  door) become sources, each with a fingerprint: excess per 1/12 octave, plus tonal components such as
  49 Hz and 98 Hz for hums, or duration for short sounds. Name a source once and later occurrences are
  recognised live, even when several sources overlap.
- **Listen back.** Every detection keeps a few seconds of audio. Its spectrogram is the player: click
  anywhere to play from there, drag to scrub, and watch the playhead run across the detected sound.
  Switch between as recorded and isolated (the room's own noise and other running machines removed,
  learned from the quiet moments around the event) without losing your place. A docked player follows
  you across views and downloads either version as WAV. A night timeline
  shows what happened hour by hour.
- **Sound types, named for you.** A small sound model (EfficientAT, trained on Google's AudioSet with
  527 sound types) listens to each recorded clip, in your browser. It suggests what a source is
  ("Sounds like: Mechanical fan 62 %"), names new sources once it is sure, moves a misfiled event to the
  source it clearly belongs to, and points out unusual occurrences for review. It downloads once (20 MB)
  and can be switched off in the settings.
- **Isolate.** Fade everything outside one source's frequency footprint to see only that sound.
- **Record and review.** Live and review are one timeline (scroll back, Space to return). Record a time
  frame or save the last 10/30/60 s as a 32-bit float WAV.

| Δ vs. baseline                                              | Isolate one source                               |
| ----------------------------------------------------------- | ------------------------------------------------ |
| ![Delta baseline view](docs/screenshots/delta-baseline.png) | ![Isolated source](docs/screenshots/isolate.png) |

| Name a source after listening to it             | The night at a glance, every event replayable       |
| ----------------------------------------------- | --------------------------------------------------- |
| ![Naming a source](docs/screenshots/source.png) | ![Activity timeline](docs/screenshots/activity.png) |

### The Lab

Press **L** (or switch to **Lab** in the top bar) to organise and inspect sources while listening
continues. Each source gets a plain-language summary ("Tonal hum at 49 Hz, 98 Hz, typically +57 dB above
the quiet room, on about 42 % of the time, mostly 22:00–06:00"), its fingerprint with the spread across
occurrences, a weekday × hour heat map, rhythm (typical run, gap, on-time) and notes. The occurrence
gallery shows every event with a spectrogram thumbnail and audio, sorted from most typical to unusual:
confirm with **Y**, move with **N**, and undo any change. The overview suggests likely duplicates
("Same sound?"), has a sortable source table and a sound map of all events.

| Lab overview                                       | A source in the Lab                               |
| -------------------------------------------------- | ------------------------------------------------- |
| ![Lab overview](docs/screenshots/lab-overview.png) | ![Source detail](docs/screenshots/lab-source.png) |

Audio is processed locally and never leaves the browser. Sources, events and the baseline are stored in
`localStorage`, and event audio in IndexedDB. Export/import sources as JSON in the settings.

## Using a UMIK-1

1. Plug it in. On Windows, set the device to **48 kHz** and turn off **audio enhancements**, and keep the
   input volume fixed.
2. Click **Start microphone**. A UMIK-1 is selected automatically.
3. Drop your calibration file (`7xxxxxx.txt`) on the start screen or in the settings. Use the level trim
   to match a 94 dB calibrator if you have one.
4. Press **B** in a quiet moment to capture the baseline, then let it listen. For a whole night, keep the
   tab open and the computer plugged in; the app keeps the screen awake while it listens.

Keyboard: `Space` live/review · `B` baseline · `R` record · `D` Δ view · `F` boxes · `H` mains guides ·
`1–4` time span · `L` Lab · `S` settings. In the Lab's occurrence gallery: `←/→` move · `Y` belongs ·
`N` not this source.

## Development

```bash
npm install
npm run dev          # http://localhost:3000
npm run check        # typecheck, lint, format, unit tests
npm run trace        # detector timeline on the synthetic demo apartment
npm run bench:isolate # isolation quality on synthetic mixtures
npm run classify:check # the sound model on test sounds (INPUT=clip.wav for your own)
npm run agent -- status # ask a running app tab (agent bridge; also an MCP server, see AGENTS.md)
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

MIT. The sound model is [EfficientAT](https://github.com/fschmid56/EfficientAT) `mn10_as` by Florian
Schmid et al. (MIT), the class names come from the
[AudioSet ontology](https://research.google.com/audioset/) (CC BY 4.0).
