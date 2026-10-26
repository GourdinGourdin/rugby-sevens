# Next steps — handoff for the next session

The owner wants a **launchable game at "gaming studio" level**. They don't want to be asked for plans or permission: build, test, commit, push.
Never call the AI opponent "CPU". Keep **sound muted** while testing (`Save.data.sfxMuted`).

## Done on 2026-10-26 (branch `claude/epic-fermat-gujrur`)
- Realistic athletes everywhere (MakeHuman CC0 body + Quaternius CC0 mocap): match, crowd, card portraits, walkouts, hub heroes, pub game.
- New brand (SEVENS mark + wordmark), modern hub, loading screen, theme layer, favicon/app icons, PWA + offline.
- Pack store one pack at a time, new pack art, walkout with the player beside his card, welcome pack + daily streak.
- Marketing site in `site/` with captured imagery. Lower broadcast camera, clean LED boards, compact player markers.
- The 10k testing gift is removed (existing saves keep their credits).

## To do, in priority order
1. **Real player photos.** The owner wants photos on cards (like GUT). Run `tools/photos/fetch_photos.py` (see its docstring) on a machine
   that can reach wikidata.org / commons.wikimedia.org / upload.wikimedia.org, or allow those domains in the cloud environment. Review the
   cut-outs, commit `assets/players/`, `src/data/photos.js`, `CREDITS-PHOTOS.md`, then `python3 tools/build_sw.py`.
2. **Athlete polish.** Hair is shells (fine at broadcast distance, plain in close-ups): consider hair cards with alpha. Tackles use
   `Death01` (falls backward); a forward-falling clip would read better. Pass/kick are procedural tweaks on the mocap.
3. **Stadium.** Stands, roof and seats are still simple; crowd is now realistic sprites. Seats texture and a better roof would help.
4. **Performance on phones.** 14 skinned athletes (~31k tris each) + post. Add a low-poly LOD (decimate in `mh_build.py`) for `quality:'low'`.
5. **Launch:** domain + hosting (static), Open Graph image, analytics without cookies (GUT has `analytics.js`), legal page (not affiliated).

## How to test
- Serve the folder: `python3 -m http.server 8765`, then open http://localhost:8765/ (site: /site/).
- Debug hooks: `__rugby.step(sec, input)`, `__rugby.startMatch(a, b, settings)`, `__rugby.closeIntro()`, `__rugby.renderer`, `__pint.step()`.
- `node tests/sim.js`, `node tests/human.js 4 normal`, `node tests/pint.js`.
- Headless Chromium (swiftshader) is slow: page loads take ~5 s, a match screenshot can take minutes.
