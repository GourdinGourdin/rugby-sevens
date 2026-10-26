# Next steps — handoff for the next session

The owner wants a **launchable game at "gaming studio" level**. Their latest feedback (2026-10-26):
- Match graphics still "look like a 2007 game" → top priority.
- Packs and cards were reworked to match their other project, **GUT** (repo `GourdinGourdin/gouvernement-ultimate-team`: see `cards.css`, `animations.js` walkout, `app.css` packs). Use it as the quality bar for anything card/pack related.
- Never call the AI opponent "CPU". Keep **sound muted** while developing and testing (`Save.data.sfxMuted`). The owner said to **stop work on player photos**, so leave them out until they bring it up again.
- The owner doesn't want to be asked for plans or permission: build, test, commit, push.

## State at handoff (commit after 64c0355)
- Match: three.js renderer `src/render3d.js` + `vendor/three-post.js` (EffectComposer, bloom, FXAA). The graphics overhaul was **stopped mid-way**. It runs without errors (about 2.5 ms per frame stepped in the preview), but it is unfinished.
- Cards: `src/cards.js` + `src/cards.css` (`.rc-*`, tiers bronze/silver/gold/elite/icon, flippable back).
- Packs: `src/packs.js` (store art, opening cinematic, walkouts, recap, confetti); `ui.js` `buy()` calls `R.Packs.open`.
- Modes: Sevens Cup (`cup.js`, `cupui.js`), Training (`practice.js`, `trainingui.js`), Settings (`settings.js`), 3ème mi-temps (`pint.js`, `pint3d.js`).
- Presentation: `broadcast.js` (try replays, commentary, line-up intro, player of the match).

## To do, in priority order
1. **Match graphics, continue the overhaul in `render3d.js`.** Targets:
   - Higher-fidelity players: smooth merged bodies, faces, boots, fabric shading. Better animation blending (run/sprint/decelerate, tackle impact, ruck bind, idle).
   - Turf detail texture and wear; crisp painted lines.
   - Stadium detail and crowd: sprite people, flags, lens flare.
   - Sky with clouds; a proper night floodlight look.
   - Ball model.
   - Keep 60 fps, `setOptions({quality:'low'})` = no post/shadows, `?2d` fallback, replays (`g.__base` proxies), the portrait rotated camera, HUD, fireworks.
   - Take before/after screenshots.
2. **Player card art.** The silhouettes in `cards.js bust()` could be richer: stylised illustrated busts with kit patterns. Again, no photos.
3. **Remove the testing gift** of +10,000 credits in `src/save.js` (`gift10k`) before launch.
4. **Gameplay feel.** Playtest human v AI. Normal difficulty may be hard for newcomers; consider assist options. Run `node tests/sim.js` and `node tests/human.js 6 normal` after any engine change.
5. **Launch polish:**
   - Loading screen.
   - PWA manifest and offline cache (GUT has `sw.js` + manifest as reference).
   - Daily rewards and objectives, like GUT.
   - A share card.
   - Check performance on mobile.

## How to test
- Serve the folder: `python3 -m http.server 8765`, then open http://localhost:8765/.
- Debug hooks: `__rugby.step(sec, input)`, `__rugby.startMatch(a, b, settings)`, `__rugby.closeIntro()`, `__pint.step()`.
- The preview browser caches scripts: run `fetch(f, {cache:'reload'})` before `location.reload()`.
- Screenshots may lag one frame behind.
