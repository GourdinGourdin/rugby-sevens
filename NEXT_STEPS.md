# Next steps — handoff for the next session (written 2026-10-26)

Read `CLAUDE.md` first (architecture, rules, balance targets), then this file. Everything below is on `main` at GourdinGourdin/rugby-sevens.

## The owner's standing instructions (apply to everything)
- Goal: a **launchable game at today's standards** ("gaming studio level"), for both the rugby match and the 3ème mi-temps pub game.
  Keep improving design, graphics, gameplay, features and game dynamics, "as if you had infinite tokens". The owner is blunt when quality falls short.
- **Work autonomously**: don't ask for plans or permission. Build, test, commit, push to `main`.
- **Parallelise**: split independent work (separate files) across helper agents and run them at the same time.
- **Sound muted** during dev and tests (`Save.data.sfxMuted = true`). Never play audio when testing.
- **Never call the AI opponent "CPU"** in any player-facing text.
- **Palette** (no volt / yellow-green anywhere): ink navy `#0A0E1A` / `#111A2E`, champagne gold `#E8B64C` (light `#F5D58A`, dark `#B8862A`),
  crimson `#E5484D`, ivory `#F4EFE6`, cobalt `#3B6CFF`. Gold is also currency and rarity.
- **No pop-ups pushed on launch**: gifts wait behind the hub's Rewards chip.
- **Player photos**: real photos only on the top-rated cards (27 done, Wikimedia Commons, credited). Don't extend without asking.
- Quality reference for cards and packs: the owner's GUT repo `GourdinGourdin/gouvernement-ultimate-team`. Packs open by clicking the pack itself.

## Done in this session
- **Palette and brand** moved from volt to navy + gold: app, logo (gold-gradient ball), icons, site CSS, hub tiles, cards.
- **Rewards chip** replaces the free-pack pop-up (`src/daily.js`).
- **Cards**: FC-style layout (big OVR + position, larger portrait, 5-stat row, nation / competition / club badges). NEW badge in crimson.
- **Photos + ratings**: 27 real photos (`assets/players/*.webp`, `src/data/photos.js`, `CREDITS-PHOTOS.md`, pipeline `tools/photos/`),
  ratings fact-checked (`docs/RATINGS.md`), 8 missing stars added (Feinberg-Mngomezulu, Savea, Itoje, Ramos, Snyman, Doris, T. du Toit, Huw Jones).
- **Career layer** (`src/progress.js`): manager level + XP per match (shown on the full-time screen), 3 daily objectives with Claim buttons,
  milestones. Hooks `R.matchReward` and reads `__rugby.game`, so no match code is involved.
- **Squad builder** (`src/squad.js` + My Club in `src/ui.js`): pick the starting seven on a pitch, chemistry 0–21 (position, nation, club)
  adjusts ratings in the match. The engine honours `team.lineup` (fixed line-ups).
- **Team select**: matchup panels (crest, OVR, ATT/DEF/PACE/KICK bars compared, key player rendered in the team kit), crests in the grid.
- **Match engine** (helper commit a74277f): leg-drive tackles, offload window, gang tackles, breakdown contest (jackal, counter-ruck),
  kick variety (chip, grubber, cross-field, box) with oval bounces, quick taps, kicks to touch, warnings and yellow cards, golden point,
  momentum, fatigue, drift/blitz defence, smarter switching, input buffering, hit-stop.
- **Match presentation** (helper commit 73210b8): palette in the HUD, button prompts over the player, momentum meter, sin-bin in the score bug,
  half-time stats, kick arcs, contact / forward-fall / jackal animations, kick-off and try cut-scenes, multi-angle replays, camera shake.
- **3ème mi-temps** (commit ad0520b, the helper was stopped mid-way): bar ladder of regulars, drink types, rhythm judgements + combos,
  new HUD `src/pint-hud.js`, reworked pub scene. `tests/pint.js` passes.

## To do, in priority order
1. **Verify the 3ème mi-temps work that was cut off.** Play a full ladder run (vs an opponent and duo) in the browser: intro panel → rounds →
   results → reward (main.js pays `res.reward`). Check the HUD, the "Warming up…" overlay hides, the 2D fallback (`?2d`) still works,
   and the pint menu screen (`#pint` in index.html) shows the ladder / opponents nicely (it's still two plain tiles: redesign it with
   opponent portraits, progress through the ladder, drink choice).
2. **Weather is half-wired**: engine sets `game.wet` (≈1 match in 5 rains on 'auto', `Save.data.weather`), but nothing uses it yet.
   Make wet weather matter (handling errors, slower ball on the ground, slips) and render it (rain particles, wet pitch sheen, darker sky),
   add the option to `src/settings.js`.
3. **Balance after the engine overhaul.** `node tests/sim.js 3` → ~1.7 tries/match (target 2–6). `node tests/human.js 2 normal`: the `decent`
   bot loses ~2.5–12 on normal (target roughly even) and the dumb strategies score 0 (good). Tune `DIFF` / `TUNE` / ruck turnover odds.
4. **Match graphics** (the owner said it looked "like a 2007 game"): stadium (stands, roof, seats texture, floodlights), pitch detail,
   tunnel walk-out intro, crowd reactions, phone LOD for athletes (`tools/athlete/mh_build.py` decimation for `quality:'low'`), performance check.
5. **Menus still to polish**: full-time screen (main.js `showEnd`: hero render of the player of the match, animated stat bars), pause menu,
   pack store featured-player silhouette (shows a dark placeholder until the portrait renders), Cup screens, Training, Settings, phone layouts.
6. **More game features** that would make it launchable: season / league mode, card upgrades or evolutions, squad-building challenges
   (exchange cards for packs), match objectives from the daily list shown in the pause menu, achievements screen, online leaderboard later.
7. **Site**: recapture `assets/site/*.jpg` with the new palette and match graphics (`tools/site/capture.js`, needs Playwright), update copy.
8. **Launch**: hosting (static), domain, Open Graph image, privacy-friendly analytics, legal page ("not affiliated"), README refresh.

## How to test
- `python3 -m http.server 8765` → http://localhost:8765/ (add `?nosw` to bypass the service worker; site at /site/).
- Debug: `__rugby.step(sec, input)`, `__rugby.startMatch(a, b, settings)`, `__rugby.game`, `__rugby.closeIntro()`, `__pint.step(sec, [n0, n1])`.
- `node tests/sim.js 3`, `node tests/human.js 2 normal`, `node tests/pint.js 20`. All passed at hand-off.
- After adding or renaming files: `python3 tools/build_sw.py` (only commit tracked files in its list).
- The preview browser caches scripts: `fetch(f, {cache: 'reload'})` before `location.reload()`; unregister the service worker when files look stale.
