# Next steps — handoff for the next session (updated 2026-10-26, second session)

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

## Done (all on `main`)
- Previous session: navy/gold palette and brand, Rewards chip, FC-style cards, 27 real photos, career layer (`progress.js`),
  squad builder (`squad.js`), team select, engine overhaul (a74277f), match presentation (73210b8), pub ladder first pass (ad0520b).
- **Balance + rain gameplay** (0c5c2a9): AI v AI 3.96 tries/match dry, 3.11 wet; `decent` bot 4.7–0.4 easy, 1.6–1.15 normal, 0.3–3.3 hard;
  dumb strategies ≤0.2 tries. `game.weather` is now an object `{kind, wet, intensity}` (+ `game.wet`, `game.wetK`); events `slip`, `knockon`,
  `spill`. `tests/sim.js` runs dry then wet (`WET=0|1`), `WET=1 node tests/human.js`.
- **Menus, Season, upgrades** (510a5cd): new full-time screen, pause menu, pack-store placeholder, navy/gold Cup/Training/Settings, phone
  layouts at 390 px; Top 14 **Season** mode (`season.js`, `seasonui.js`, `tests/season.js`); **card upgrades** (`upgrade.js`, `tests/upgrade.js`).
- **Duplicates** (ce7a4df): owner's call, duplicates only refund credits (`R.DUPE_REFUND` 12/30/70/180) and are NOT upgrade material.
  Upgrades cost credits + a full training-XP bar only.
- **Launch prep** (d21b2d8): `site/legal.html` built by `tools/site/build_legal.py` from `site/legal.json`, `_headers`, `_redirects`,
  `docs/LAUNCH.md` (Cloudflare Pages steps).

## Unfinished work saved on branches (helpers were stopped, NOT verified, NOT on main)
1. **`wip/match-graphics`** (based on current main engine, merges cleanly in principle): rain visuals (streaks, ripples, spray, wet pitch and kits,
   overcast sky, mist, scaled by `game.wetK`), stadium rework (aisles, vomitories, roof trusses, pylons, players' tunnel, TV cameras, dugouts),
   baked pitch-side people, **tunnel walk-out cinematic**, athlete LOD for phones (`quality:'low'`), lab page `tools/lab/match.html`.
   Commit 5456988 was finished by the helper; the last WIP commit (render3d.js/main.js/match.html) was mid-edit: the helper's last note was
   "remove that stray placeholder line", so grep render3d.js for a leftover placeholder. To do: merge into main, load a match in 3D (day, night,
   rain) and on a phone viewport, check fps and console errors, run all tests, `python3 tools/build_sw.py`, push.
2. **`wip/pub-game`** (based on OLD main ae64efb → expect conflicts in `src/main.js`, `src/ui.js`, `index.html`, `src/portraits.js`):
   pub game finish + menu redesign: new `src/pintui.js` (pub menu screen) and `src/pint.css`, changes in pint.js/pint3d.js/pint-hud.js,
   `tests/pint.js` extended (passes). Helper's last note: "tweak the portrait crops before rerunning". To do: merge (keep main's menus/season
   changes when resolving), add the new files to index.html + `build_sw.py`, play a full ladder run in the browser (intro → rounds → results →
   reward), check `?2d` fallback and phone width, push.

## Still to do after that
3. **Website screenshots** still show the old green kits: after the graphics merge, `node tools/site/capture.js` (Playwright, swiftshader, slow:
   `SHOTS=hub.jpg,...` / `ONLY_MATCH=1` to filter), check every image, then make **`assets/site/og.jpg`** (1200×630) and point og:image at it
   (absolute URL once the domain exists).
4. Update `CLAUDE.md` for the graphics and pub-game merges.
5. Ideas: squad-building challenges, achievements screen, leaderboard later.

## Waiting on the owner (launch)
- Choose a **domain**; create the **Cloudflare Pages** account (steps in `docs/LAUNCH.md`).
- Fill **`site/legal.json`** (publisher name, address, email, director; host details), then `python3 tools/site/build_legal.py`.

## How to test
- `python3 -m http.server 8765` → http://localhost:8765/ (`?nosw` bypasses the service worker, `?2d` forces 2D; site at /site/).
- Debug: `__rugby.step(sec, input)`, `__rugby.startMatch(a, b, settings)`, `__rugby.game`, `__rugby.closeIntro()`, `__pint.step(sec, [n0, n1])`,
  `Rugby.UI.show(name)`.
- `node tests/sim.js 3`, `node tests/human.js 4 normal|easy|hard`, `node tests/pint.js 20`, `node tests/season.js`, `node tests/upgrade.js`.
  All passed on main at hand-off.
- After adding or renaming files: `python3 tools/build_sw.py`.
- Headless 3D (Playwright): launch args `--use-gl=swiftshader --enable-webgl --ignore-gpu-blocklist`, `waitUntil:'domcontentloaded'`, long timeouts.
- Git: commit with explicit paths, never `git add -A` at the root (helper worktrees live in `.claude/worktrees/`, git-ignored).
