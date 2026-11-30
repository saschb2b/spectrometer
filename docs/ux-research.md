# UX research and design direction

Most analysis tools in this space (REW, Audacity, Sonic Visualiser, Spectroid, classic SLM apps) are
built for one-off measurements by experts: dense menus, modal dialogs, rainbow colormaps, no notion of
"what is this sound". This app is for something else: **leave it listening, and let it tell you what your
room is doing.** We took patterns from products that already solved parts of that.

## What we borrowed

| Source                                      | Pattern                                                                                                                                                                  | How it shows up here                                                                                                                                   |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Merlin Bird ID (Sound ID)                   | Live scrolling spectrogram, recognitions listed as they happen. A repeat highlights the existing entry instead of adding a duplicate. Results are suggestions to verify. | "Now hearing" cards, one card per source in the gallery, an "Active" state when a source repeats, confidence in words ("Very likely · 92 %")           |
| Face recognition / photo apps               | Unknown faces are clustered, you name a cluster once, and every later match uses that name                                                                               | Unknown sounds become "Unknown n" clusters with a **Name it** action, "Same sound as…" merge, and **Forget**                                           |
| iZotope RX                                  | The spectrogram is the main canvas; regions are selected by time × frequency                                                                                             | Detection boxes (time × frequency, corner brackets) drawn on the spectrogram; **Isolate** fades everything outside a source's footprint                |
| Apple Sound Recognition / Nest              | Short, plain-language notifications; custom sounds trained from a few examples                                                                                           | Sources learn from every occurrence (toggle per source); mute a known source that isn't a disturbance                                                  |
| Minut / NoiseAware / environmental monitors | Level-over-time with event markers and a threshold relative to normal                                                                                                    | Event swimlane under the spectrogram with a weighted-level trace; "vs. baseline" delta as the headline number                                          |
| Grafana / Datadog / Linear                  | Live and paused are two states of one timeline (scrolling back pauses, plus a "Jump to live" pill); shared crosshair; dense dark UI; keyboard-first                      | Drag or wheel to review, **Space** toggles live; the crosshair is shared between spectrogram, event lane and spectrum; shortcuts for every main action |

## Principles

1. **Live and Review are one timeline.** No separate "analysis mode": pause, scroll back, jump to live.
2. **Perceptually uniform colour.** Magma by default (black = quiet), with Inferno, Viridis, Turbo and
   Graphite as options. Never jet/rainbow. Always show a colour bar with dB ticks.
3. **Log frequency axis by default** with octave-style ticks (31.5, 63, 125 … 16k). Mel and linear are
   one click away. The axis always reaches Nyquist so the full range of the mic is visible.
4. **Crosshair readouts everywhere:** frequency, nearest note with cents, level with units, Δ vs. baseline,
   and time. Optional mains-harmonic guides (50/60 Hz) because hums are the main use case.
5. **The baseline is the reference.** The spectrum shows a dashed baseline ghost trace with the excess
   filled. The spectrogram has a **Δ Baseline** mode in which a quiet room turns black and anything new
   glows. The headline number is "+x dB(A) over baseline", which answers "can I hear it?".
6. **Sources are first-class objects.** Gallery cards carry a fingerprint (excess per 1/12 octave),
   tonal components, occurrence count and last seen. Unknown clusters are sorted first so they get named.
7. **Detections are visible in place and in time:** corner-bracket boxes on the spectrogram plus a
   swimlane underneath. Click a bar to jump there; click a box to open the source.
8. **Calibration is honest.** A badge shows either "Calibrated · serial" or "Uncalibrated · dBFS".
   Units are shown on every value (dBFS vs dB SPL, A/C/Z weighting).
9. **Onboarding is the empty state:** connect → (optional) calibration file → baseline → name. A
   zero-setup **demo apartment** lets anyone try it without a mic.
10. **Keyboard first:** Space, B, R, D, F, H, 1–4, S. Shortcuts appear in tooltips.
11. **Dense but calm.** Low-saturation graphite surfaces so the data colours carry the meaning; tabular
    monospaced numbers; one accent colour; colour per source used consistently across all views.

## Measurement facts that shaped the UI

- **UMIK-1 calibration:** the first line is `Sens Factor =…dB, AGain =…dB, SERNO: …`, followed by
  frequency/dB pairs. Like REW, the per-frequency values are **subtracted** and interpolated on a log
  axis. Absolute level is `dB SPL = dBFS(RMS) + 124 − SensFactor (+ trim)`. There is no official miniDSP
  statement of this; the formula is community-verified (within about 2 dB of reference meters). The
  settings therefore expose a **trim** for a 94 dB calibrator.
- **Browser capture:** `echoCancellation`, `noiseSuppression` and `autoGainControl` are disabled. The
  app checks `track.getSettings()` and shows a warning if the browser kept any of them on. The
  AudioContext is created at the track's sample rate (Firefox refuses mismatches; Chrome would silently
  resample). On Windows the shared-mode format and "audio enhancements" of the device apply, so the start
  screen tells users to set 48 kHz and disable enhancements.
- **The OS input volume** applies digital gain on the UMIK-1, so it should stay fixed once calibrated.

## The Lab: organising and inspecting sources

The live dashboard answers "what is happening now". The Lab answers "what is this sound, when does it
happen, how bad is it, and is the grouping right?" It is a separate view (`#lab`, key **L**), and
listening continues while it is open.

| Source                              | Pattern                                                                                                                       | How it shows up in the Lab                                                                                                                                              |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kaleidoscope Pro (cluster analysis) | Clusters with a distance to the cluster centre; review typical examples first and outliers last; name a whole cluster at once | The occurrence gallery sorts by typicality (similarity to the source's fingerprint): "Most typical", "Unusual first"                                                    |
| Arbimon pattern matching            | A grid of spectrogram thumbnails with play buttons; mark each present or absent                                               | Thumbnail cards rendered from each event's audio, with play as recorded or isolated, and a ✓ / ✗ verdict per card                                                       |
| BirdNET review                      | Review by score, or shuffled to avoid bias                                                                                    | "Newest" and "Shuffle" orders, plus a "x of n reviewed" progress count                                                                                                  |
| Google / Apple Photos people        | "Same or different?", remove a photo from a person, merge people                                                              | "Same sound?" duplicate suggestions with overlaid fingerprints; "Not this source → move to … / new source / remove". Every change can be undone (Google's merge cannot) |
| Edge Impulse data explorer          | 2D map of samples coloured by label                                                                                           | Sound map: each event projected by its fingerprint (PCA). It is secondary, below the table, never the default view                                                      |
| Raven Pro                           | A selection table with measurements                                                                                           | Sortable sources table (events, total time with on-time, peak, last heard)                                                                                              |
| Noise compliance reports            | Events by hour of day, heat maps, duty cycle                                                                                  | Weekday × hour heat map, typical run, typical gap, on-time %, and a plain-language summary                                                                              |

Principles specific to the Lab:

1. **Lead with a sentence, not numbers.** For example: "Tonal hum at 49 Hz, 98 Hz, typically +57 dB
   above the quiet room, on about 42 % of the time, mostly 22:00–06:00."
2. **Say "typical" or "unusual", not confidence scores.** Non-experts should not have to interpret
   percentages.
3. **Undo instead of confirm** for organising actions (move, remove, merge). Only deleting a whole source
   asks first.
4. **Keyboard review** in the gallery: ←/→, **Y** (belongs), **N** (not this source).
5. **Show spread, not just the mean.** The fingerprint draws the 10–90 % band across events. A wide band
   is the visual hint that a source mixes two sounds.
6. **Same colour rules as the dashboard.** Source colours only where several sources share one
   visualisation without per-mark labels (the sound map, with a legend). Lists, headers, single-source
   charts and two-source overlays (solid vs. dashed) are neutral.
