---
name: tune-detector
description: Iterate on sound detection/recognition quality (src/dsp/detector.ts, tonal.ts, pipeline.ts) with the deterministic demo scene and the trace tool. Use when sources merge, split, are recognised late, or false events appear.
---

# Tune the detector

The detector is heuristic, so judge changes by evidence, not intuition.

1. Baseline: `npm run trace` (env `TRACE_SECONDS=300`, `TRACE_FFT=16384` optional). It prints the ground
   truth cycles of the synthetic apartment and every detector decision:
   `t0–t1  #id  via  conf  peak  range  tonal`.
   A healthy trace has three `NEW` sources (fridge ~49 Hz harmonics, technical room 100/200/300 Hz and
   1.18 kHz, kettle ~2.8 kHz). Every later cycle is `presence` on the same id, starting within ~1–3 s of
   the ground truth, and there are no extra `NEW` lines.
2. Change one thing. Constants live at the top of `src/dsp/detector.ts`.
3. Re-run the trace and compare. Look especially at overlaps (the fridge, technical room and kettle
   overlap around 59–89 s and 156–186 s).
4. `npm test`. `src/dsp/detector.test.ts` must pass. If you intentionally change behaviour, update the
   test and say why in the commit message.
5. To reproduce a real-world failure, extend `DemoScene` (`src/dsp/demoScene.ts`) with a source that
   mimics it. Keep it deterministic (seeded PRNG), add it to `DEMO_TIMELINE`, and add a test.

Pitfalls already solved (don't reintroduce them):

- Power-domain smoothing has a slow release, so sounds that follow each other merge. Smooth in dB.
- Frames before the FFT window is full are mostly zeros. The pipeline skips them (`settled`).
- An unknown event opened by a known source's onset must be reset when that source's presence turns on.
- An unknown event's signature must drop bands where present sources are strong (`claimed`).
- Tonal matching tolerance is 1 % + 0.5 Hz. Looser tolerances confuse 98.4 Hz with 100 Hz mains hum.
