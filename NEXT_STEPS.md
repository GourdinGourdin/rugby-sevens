> **Owner decision 2026-10-28: PC/Mac only for now. Do NOT spend time on mobile/phone layouts, touch UI or phone LOD.**

> **Baseline 2026-10-28:** `main` is the single reference version (Claude work up to 677a025 + 81 Mistral Vibe commits on 26–27/10, all tests passing).
> Old branches were deleted; the unfinished athlete rework is kept as tag `archive/athletes-wip-2026-10-26`. Known visual issues seen at the baseline:
> the tunnel walk-out shows a corner flag inside the tunnel and a player stuck in a crouch.

# Next steps — handoff for the next session (updated 2026-10-26, fourth session)

Read `CLAUDE.md` first (architecture, rules, balance targets), then this file. Everything below is on `main` at GourdinGourdin/rugby-sevens.

## The owner's standing instructions (apply to everything)
- Goal: a **launchable game at today's standards** ("gaming studio level"), for both the rugby match and the 3ème mi-temps pub game.
  Keep improving design, graphics, gameplay, features and game dynamics, "as if you had infinite tokens". The owner is blunt when quality falls short.
- **Work autonomously**: don't ask for plans or permission. Build, test, commit, push to `main`.
- **Parallelise**: split independent work across helper agents in git worktrees (`.claude/worktrees/`, git-ignored), disjoint file ownership,
  parent wires the shared files (`index.html`, `ui.js`, `sw.js`) when merging.
- **Sound muted** during dev and tests (`Save.data.sfxMuted = true`). Never play audio when testing.
- **Never call the AI opponent "CPU"** in any player-facing text.
- **Palette** (no volt / yellow-green anywhere): ink navy `#0A0E1A` / `#111A2E`, champagne gold `#E8B64C` (light `#F5D58A`, dark `#B8862A`),
  crimson `#E5484D`, ivory `#F4EFE6`, cobalt `#3B6CFF`. Gold is also currency and rarity. (Grass greens in the pitch are fine.)
- **No pop-ups pushed on launch**: gifts wait behind the hub's Rewards chip.
- **Player photos**: real photos only on the top-rated cards (27 done, Wikimedia Commons, credited). Don't extend without asking.
- Quality reference for cards and packs: `docs/ref/cards-packs-reference.webp` (the owner's own reference image) and the GUT repo
  `GourdinGourdin/gouvernement-ultimate-team`. Packs open by clicking the pack itself.

## Done this session (all on `main`, all verified headless)
- **Match graphics merged** (`wip/match-graphics`): rain visuals, stadium rework, pitch-side people, tunnel walk-out cinematic,
  phone athlete LOD, `tools/lab/match.html`.
- **Pub game merged** (`wip/pub-game`): `src/pintui.js` + `src/pint.css` pub screen (ladder of regulars, 3D portraits), formats/achievements,
  `startPint(mode, level, {opponent, format})`; 2D fallback + phone verified.
- **Website imagery recaptured** (new stadium/rain/pub), `pub.jpg` on the site card, `assets/site/og.jpg` (1200×630) as og:image,
  `capture.js` updated (`SHOTS=pint` for the pub shots).
- **Squad-building challenges** (`src/challenges.js` + `tests/challenges.js`, agent work + ui wiring): 6 career + 3 weekly, Défis hub tile,
  screen with claim flow, My Club full-time completions panel.
- **Achievements board** (`src/achievements.js`/`.css`, agent work + wiring): Trophées hub tile, 31 rows in 4 groups, read-only.
- **Gameplay mechanics** (`src/engine.js`, agent work): break-mode support shape, `p.calls` receiver bonus, scored offloads, ruck pop passes,
  tempo-aware ruck speed, smarter defence (line speed, overlap drift, cover tracking), targeted chip/grubber kicks, counter-attack window +
  `counter` event. Balance re-verified: AI v AI dry 3.2 / wet 2.7–3.0 tries, decent easy 2.4v0.3 / normal even / hard 0.0v4.1, dumb ≤0.3.
- **Cards/pack redesign** (`src/cards.js`/`cards.css`/`src/packs.js`, agent work from the owner's reference): chapel-arch cards, 2×3 stat grid,
  dark navy icon tier, domed packs with stacked names. DOM contract unchanged; lab/store/opening/club/390px verified.
- **Graphics polish** (`src/render3d.js`, agent work): position-based body morphs (heavy forwards/lean backs, seeded faces, blinks, smiles),
  medics/photographers/ball-kids in club colours, crowd Mexican wave after tries + excitement sway, LED board animation, night bloom,
  floodlight streaks on the wet pitch, instanced contact shadows (bug fix: low→high quality crowd recolour).
- All test suites green on final main; service worker rebuilt after every merge.

## Next ideas (owner's queue)
- Leaderboard (later), more match-record achievements that need a new save write (e.g. `d.records` for win-in-rain / 5-tries-in-a-match).
- The pub regular portrait crops (`src/pintui.js` `heroOpts`) — owner should eyeball `assets/site/pub.jpg`; tighter crops on request.
- Owner sign-off on the new card/pack look (`tools/lab/cards.html`).

## Waiting on the owner (launch)
- Choose a **domain**; create the **Cloudflare Pages** account (steps in `docs/LAUNCH.md`).
- Fill **`site/legal.json`** (publisher name, address, email, director; host details), then `python3 tools/site/build_legal.py`.
- Once the domain exists: make og:image an absolute URL; recapture site imagery if anything else changes first.

## How to test
- `python3 -m http.server 8765` → http://localhost:8765/ (`?nosw` bypasses the service worker, `?2d` forces 2D; site at /site/).
- Debug: `__rugby.step(sec, input)`, `__rugby.startMatch(a, b, settings)`, `__rugby.game`, `__rugby.closeIntro()` (also skips the walk-out),
  `__rugby.walkout`, `__pint.step(sec, [n0, n1])` (phase is `__pint.game.phase`), `Rugby.UI.show(name)`.
- `node tests/sim.js 3`, `node tests/human.js 4 normal|easy|hard`, `node tests/pint.js 20`, `node tests/season.js`, `node tests/upgrade.js`,
  `node tests/challenges.js`. All passed on main at hand-off.
- After adding or renaming files: `python3 tools/build_sw.py`.
- Headless 3D (Playwright): launch args `--use-gl=swiftshader --enable-webgl --ignore-gpu-blocklist`, `waitUntil:'domcontentloaded'`, long timeouts.
  npm dev dep: `playwright` (`npx playwright install chromium`); swiftshader fps is ~1-5 and NOT representative — judge fps on real hardware.
  The single-threaded `http.server` can wedge under parallel page loads — restart it if a `goto` times out.
- Git: commit with explicit paths, never `git add -A` at the root (helper worktrees live in `.claude/worktrees/`, git-ignored).
