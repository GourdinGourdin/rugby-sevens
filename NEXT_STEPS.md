# Next steps — handoff for the next session (updated 2026-10-26, third session)

Read `CLAUDE.md` first (architecture, rules, balance targets), then this file. Everything below is on `main` at GourdinGourdin/rugby-sevens.

## The owner's standing instructions (apply to everything)
- Goal: a **launchable game at today's standards** ("gaming studio level"), for both the rugby match and the 3ème mi-temps pub game.
  Keep improving design, graphics, gameplay, features and game dynamics, "as if you had infinite tokens". The owner is blunt when quality falls short.
- **Work autonomously**: don't ask for plans or permission. Build, test, commit, push to `main`.
- **Parallelise**: split independent work (separate files) across helper agents and run them at the same time.
- **Sound muted** during dev and tests (`Save.data.sfxMuted = true`). Never play audio when testing.
- **Never call the AI opponent "CPU"** in any player-facing text.
- **Palette** (no volt / yellow-green anywhere): ink navy `#0A0E1A` / `#111A2E`, champagne gold `#E8B64C` (light `#F5D58A`, dark `#B8862A`),
  crimson `#E5484D`, ivory `#F4EFE6`, cobalt `#3B6CFF`. Gold is also currency and rarity. (Grass greens in the pitch are fine — verified muted olive tones in the shots.)
- **No pop-ups pushed on launch**: gifts wait behind the hub's Rewards chip.
- **Player photos**: real photos only on the top-rated cards (27 done, Wikimedia Commons, credited). Don't extend without asking.
- Quality reference for cards and packs: the owner's GUT repo `GourdinGourdin/gouvernement-ultimate-team` and **`docs/ref/cards-packs-reference.webp`** (owner's own reference image, added this session). Packs open by clicking the pack itself.

## Done this session (all on `main`)
- **Match graphics merged** (`wip/match-graphics`): rain visuals (streaks, ripples, spray, wet pitch and kits, overcast sky, mist, scaled by `game.wetK`),
  stadium rework (aisles, vomitories, roof trusses, pylons, players' tunnel, TV cameras, dugouts), baked pitch-side people (4 cullable chunks),
  tunnel walk-out cinematic (skippable, input-gated), athlete LOD for phones (`quality:'low'`, `src/data/athlete_lod.js` fetched on demand),
  lab page `tools/lab/match.html`. Verified headless: day/night/rain + phone 390px low-q, no console errors; LOD loads, people shadows off at low q.
- **Pub game merged** (`wip/pub-game`): `src/pintui.js` + `src/pint.css` (new `#pint` pub screen: ladder of 6 regulars + Jean-Mi, lazy 3D portraits with
  `look` overrides), ladder/formats/achievements in `src/pint.js`, `startPint(mode, level, {opponent, format})`. Verified headless: full run
  (versus → rounds → matchEnd, credits paid), 2D fallback (`PintGameFlat`), phone 390px, no console errors. `node tests/pint.js` extended and passing.
- **Website imagery recaptured** with the new stadium/rain/pub: all `assets/site/*.jpg` + `pub.jpg` (pub ladder screen, used on the site mode card),
  `assets/site/og.jpg` (1200×630) built and wired as og:image; pixel-checked — no volt green, natural grass tones.
- `tools/site/capture.js` updated for the new pub flow (`SHOTS=pint` to redo just the pub shots).
- Service worker rebuilt after both merges; all test suites green (sim, human, pint, season, upgrade).

## Card / pack redesign (in flight at hand-off)
- A helper agent worked in `.claude/worktrees/cards` (branch `worktree-agent-cards`, based on current main) on matching
  `docs/ref/cards-packs-reference.webp`: `src/cards.js`, `src/cards.css`, `src/packs.js` only. **Check `git log worktree-agent-cards` first.**
- If committed: review the diff, load `tools/lab/cards.html` + hub/packs/club screens, check phone 390px, then merge into main,
  `python3 tools/build_sw.py`, run the test suites, push. If not finished, continue from its last note.

## Still to do after that
- Update `CLAUDE.md` for the card/pack redesign (done for the merges).
- Ideas queue: squad-building challenges, achievements screen, leaderboard later.
- The old helper note "tweak the portrait crops" (pub regular portraits, `src/pintui.js` `heroOpts`: w:420 h:700 zoom:1.0) — the framing fits
  the whole body by design; owner should eyeball `assets/site/pub.jpg` and ask for tighter crops if wanted.

## Waiting on the owner (launch)
- Choose a **domain**; create the **Cloudflare Pages** account (steps in `docs/LAUNCH.md`).
- Fill **`site/legal.json`** (publisher name, address, email, director; host details), then `python3 tools/site/build_legal.py`.
- Once the domain exists: make og:image an absolute URL.

## How to test
- `python3 -m http.server 8765` → http://localhost:8765/ (`?nosw` bypasses the service worker, `?2d` forces 2D; site at /site/).
- Debug: `__rugby.step(sec, input)`, `__rugby.startMatch(a, b, settings)`, `__rugby.game`, `__rugby.closeIntro()` (also skips the walk-out),
  `__rugby.walkout`, `__pint.step(sec, [n0, n1])` (phase is `__pint.game.phase`), `Rugby.UI.show(name)`.
- `node tests/sim.js 3`, `node tests/human.js 4 normal|easy|hard`, `node tests/pint.js 20`, `node tests/season.js`, `node tests/upgrade.js`.
  All passed on main at hand-off.
- After adding or renaming files: `python3 tools/build_sw.py`.
- Headless 3D (Playwright): launch args `--use-gl=swiftshader --enable-webgl --ignore-gpu-blocklist`, `waitUntil:'domcontentloaded'`, long timeouts.
  npm dev dep: `playwright` (`npx playwright install chromium`); swiftshader fps is ~1-5 and NOT representative — judge fps on real hardware.
- Git: commit with explicit paths, never `git add -A` at the root (helper worktrees live in `.claude/worktrees/`, git-ignored).
