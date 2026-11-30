---
name: verify-ui
description: See a UI change working in the real app — start the dev server, run the demo apartment through the automation hook, inspect and screenshot. Use after any change under src/components, src/app or src/state.
---

# Verify a UI change

1. Start the preview with the `dev` configuration in `.claude/launch.json` (or `npm run dev`).
   Set the viewport to 1600×1000. The layout switches to a single column below 1200 px.
2. Start the demo without clicking:
   ```js
   await window.spectrometer.store.getState().start("demo");
   ```
   Timeline (stream seconds): baseline 0–5 s, fridge 7–29 s, technical room 33–48 s, kettle 62–69 s,
   fridge again from 59 s, technical room again from 74 s.
3. Get to the state you need through the store, e.g.
   ```js
   const s = window.spectrometer.store.getState();
   s.workspaces.demo.profiles; // learned sources
   s.updateProfile(id, { name: "Fridge", named: true });
   s.setSettings({ deltaView: true }); // Δ baseline view
   s.setIsolate(id); // isolate a source
   s.freezeAt(window.spectrometer.engine().history.latestTime - 20); // review mode
   ```
4. Check the browser console for errors. Take a screenshot and look at it: labels clipped? numbers
   without units? overlaps at narrow widths?
5. Stop with `await window.spectrometer.store.getState().stop()`.

For a full regression run: `npm run build && npm run screenshots`. It asserts the demo learns three
sources and recognises the fridge live, and rewrites `docs/screenshots/`. Commit the new PNGs only if the
UI changed intentionally.
