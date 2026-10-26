# Rugby Game — project notes for Claude

A browser rugby game (rugby sevens, 7 v 7), plain HTML5 Canvas + vanilla JS, no build step.
Open `index.html` directly, or serve the folder (`python3 -m http.server 8765`) — `.claude/launch.json` has a `rugby` config for the preview pane.

## Layout
- `index.html` — page shell, loads the scripts in order (no ES modules, so `file://` works).
- `src/engine.js` — all game rules and AI. **No DOM access.** Exposes `Rugby.Game` on `globalThis` and `module.exports`, so it runs headless in Node.
- `src/render.js` — draws the field, players, ball, HUD, overlays from a `Game` instance. Reads state only.
- `src/audio.js` — WebAudio synth sounds (no audio files).
- `src/main.js` — input (keyboard + gamepad), menu, fixed-step loop, wiring events → sounds/popups/commentary, replays, slow-mo on big hits.
- `src/render3d.js` — three.js renderer (default; `?2d` forces render.js). `setOptions({camera:'broadcast'|'close'|'high', quality:'high'|'low'})`, `setTimeOfDay('day'|'dusk'|'night')` (picked per fixture; `renderer.forceTod` overrides on the next fixture), `replayCam`, `commentary(text)`. Player looks (skin/hair/cap) are seeded from the player name.
  Graphics decisions and before/after frames: `docs/GRAPHICS.md` (TV gantry camera ~19°, near-stand roof on layer 3 hidden from it; static stadium shadow cascade on layer 2 sampled via `patchStad`; scene-captured IBL `captureEnv`; night flood-shadow decals; replay DOF). Bench: `__lab.bench()` in `tools/lab/match.html`.
  Match graphics (merged 2026-10-26): rain streaks/ripples/spray and wet pitch+kits scaled by `game.wetK`, overcast sky and mist, stadium rework (aisles, vomitories, roof trusses, lattice pylons, players' tunnel, TV cameras, dugouts, palette ads), baked pitch-side people in 4 cullable chunks (`this.people`, shadows off at low quality), pyro jets at the tunnel, kit mud/dirt when going to ground, **tunnel walk-out cinematic** (`renderer.walkout(game, done)` / `renderer.walkoutEnd()`; main.js gates pause+input during `walkout`, any key/click skips), athlete LOD for phones (`src/data/athlete_lod.js`, built by `tools/athlete/lod_build.py`, fetched on demand when `quality:'low'`). Lab page: `tools/lab/match.html?a=&b=&q=&tod=&rain=0..1`.
- `src/broadcast.js` — `Rugby.Broadcast`: `Replay` (rolling snapshot buffer → proxy Game objects with `__base`, played back after each try), `Commentary` lines from engine events, pre-match line-up card, player of the match.
- `tests/human.js` — scripted dumb-human strategies (straight sprint, zig-zag, idle, passer) v CPU; catches exploits. A dumb strategy should score ≲1 try/match.
- `tests/sim.js` — headless AI-vs-AI simulation: `node tests/sim.js [matches]`. Checks for NaN, stuck states, and prints balance stats (incl. drop goals, 50:22s, lineouts). Run it after every engine change.
- `tests/rules.js` — scripted law checks (drop goal power bar / range / charge-down / AI late drop, 50:22 and its negatives, lineout call / not straight / read): `node tests/rules.js`.
- `src/sethud.js` — `Rugby.SetHUD.update(game, {pad, touch, rotated, hidden})`: DOM panel over either renderer for the lineout call/read and the drop-goal power bar (its buttons press keys, so touch works).

## Meta-game (menus, data, collection)
- `index.html` screens: hub → team select / pack store / my club / 3ème mi-temps; `src/ui.js` handles them, `src/style.css` is the design system (Bebas Neue + Inter, dark navy + gold).
- `src/data/teams_top14.js`, `teams_intl.js`, `icons.js` — researched real squads (2026-27 Top 14, top-10 World Rugby nations as of Oct 2026, ~33 retired legends). Same player shape everywhere: `{name,pos,nat,ovr,pac,pow,tac,han,kic}`.
- `src/data.js` merges them into `Rugby.ALL_TEAMS`, `Rugby.CARD_POOL` (rarity by ovr: ≥86 gold, ≥77 silver, else bronze; icons separate), pack defs/odds (`Rugby.PACKS`, `openPack`), duplicate refunds and `matchReward`.
- `src/save.js` — `Rugby.Save` in localStorage (`rugby7.save.v1`): credits (start 100), cards owned, record, settings.
- Engine takes `teams: [teamDef, teamDef]`; `buildLineup` picks 7 from a squad (slots: 0/6 wings, 1 SH, 2–4 forwards, 5 FH/CE) and ratings map to speed/strength/tackling/handling/kicking. `timeScale` (Slow 0.6 / Normal 0.75 / Fast 1) slows physics without changing the match clock or balance.
- `src/pint.js` — 3ème mi-temps sim: `PintSim` (rhythm band, breath/choke, hiccup, cul-sec ×2), `PintBot` (AI + test drinkers), `PintMatch` (best of 3: demi, pinte, belle), plus the 2D fallback `PintGame2D`. Merged 2026-10-26: the bar ladder of regulars (`R.PINT` — 6 named drinkers + Jean-Mi boss, `regular(id)`, `FORMATS` tournées, `ACHIEVEMENTS`, per-regular rewards with first-win ×2), `rewardFor`, career progress in `Save.data.pint`.
- `src/pintui.js` + `src/pint.css` — the `#pint` pub screen (replaced the old buttons in ui.js): ladder of regulars with lazy 3D portraits (`R.Portraits.hero` with `look` override), mode tabs (ladder / duel), selected-challenger panel, formats unlocked by beating a regular. Started through `startPint(mode, level, {opponent, format})` (third arg new).
- `src/pint3d.js` — three.js pub scene, procedural drinkers and DOM HUD; `Rugby.PintGame` picks 3D or 2D. Debug: `__pint.step(sec, [n0, n1])` (freezes the live loop), `__pint.cam(...)`.
- `tests/pint.js` — pint balance v easy/normal/hard: `node tests/pint.js [matches]`.
- `src/audio.js` — procedural music (`music(track)`, `stinger()`) + effects. The user asked for sound OFF during development: the save has `sfxMuted: true`; keep it muted when testing.

## World conventions
- Units are metres. Field x ∈ [0,120] (in-goals 0–10 and 110–120, try lines at 10 and 110, halfway 60), y ∈ [0,70].
- `team.dir` = +1 attacks toward x=110, −1 toward x=10. Sides swap at half time.
- Team 0 = human, team 1 = CPU (kits come from team data; main.js gives the away side a contrasting kit). `autopilot: true` makes team 0 AI too (used by tests and the menu demo).
- Ball `state`: `carried | air | loose | dead | anim`. Passes never travel forward (aim is clamped).
- Game `state`: `kickoff → play ⇄ ruck/restart → try → conversion → kickoff …`, `play → dropgoal → kickoff`, plus `halftime`, `fulltime`.
- Engine emits events (`game.drainEvents()`) that main.js turns into sounds and popups.

## Match rules & features (engine)
- Sevens clock shown as two 7-minute halves (`gameMinutes`), whatever the real half length. The team that scored kicks off.
- Hand-off (`inp.fend`, F / gamepad Y): beats front-on tacklers for 0.45 s. AI strong carriers use it too.
- `checkLineBreak`: carrier with no defender goal-side within 11 m → `linebreak` event (once per possession).
- Scrums and lineouts form up (`p.bind = 'scrum'|'lineout'`, packs = slots 2–4); ruck penalties (~3 % of rucks) restart as `PENALTY` with a 10 m gap.
- Full law set (2026-10-26): **contested scrums** (`restart.sc`: square-up ~1.6 s, feed window to 3.2 s, human SPACE feed — clean strike 0.18–0.95 s, mistimed feeds
  give the opposition up to ~97 %, rare 5 % wheel with no reset; AI ~87 %; SetHUD `TIME THE FEED` bar driven off `sc.human`), **touch law** (kick out on the full from
  outside the 22 = mark of the kick; inside the 22 / drop-out / penalty = where it crossed), **quick throw-in** (window before the lineout forms on kicked-to-touch,
  `fromKick` flag, human passes with the thrower, defence not back 5 m pinged), **22 drop-out** as a real drop kick (touch-down-in-goal and dead-ball paths;
  `b.deadKick` makes defender-carried-back-over-dead-ball a drop-out instead of the 5 m scrum), **the mark** (clean catch inside the 22 under chase pressure,
  auto-claimed, ~0.1–0.2/match), **dive-tackle spill** (~20 % base `TUNE.diveSpill`, +wet/handling/technique, 5–45 % clamp: a legal loose ball out the back of the
  tackle — NOT a knock-on — either side runs onto it; symmetric: AI covers with dive tackles), **ruck offside gate** (side/tail arrivals flagged `p.offside`
  and stood down a beat `TUNE.offBeat` 0.45 s — `offsideRetreat()`, can't play; side jackals pinged `NOT THROUGH THE GATE` at a fraction of the penalty cadence).
  Events: `spill {kind:'dive', tackler}`, `offside {kind:'gate'|'tail'}`, `mark`, `quickthrow`; stats add `marks`, `quickthrows`. `node tests/rules.js` = 82 checks.
- Per-player stats in `p.st` (tries, tackles, missed, breaks, metres, passes, offloads, turnovers, drops); team stats include `linebreaks`, `penalties`, `metres`, `drops`, `dropAtt`, `fifty22`, `lineouts`, `lineoutsWon`, `lineoutSteals`.
- **Drop goals** (3 pts): `inp.dropHeld` (H / pad LT) fills `p.dropCharge` (TUNE.dropRate, tops out at dropMax = hooked wide); `dropOdds(p)` gives the ideal power `center` (range) and window `half` (angle, kicking, pressure, wet); outside the window = short / wide. `dropGoal(p, power)` flies a real kicked ball (`b.drop`, kickType 'drop'), resolved at the try-line plane (posts 5.6 m, bar 3 m); a defender within ~2 m in front may charge it down (loose ball). Events `dropset`, `kick{kind:'dropkick'}`, `dropgoal`, `dropmiss{how: short|wide|charged}`, `chargedown`. AI (`aiWantsDrop`): golden point, last 20 % of the 2nd half when level / ≤3 behind, last play of the 1st half, rare opportunist from 13–28 m. The scoring side kicks off. Conversions are flagged `conv.style = 'drop'` (sevens).
- **Lineout throw** (`lineoutUpdate`, state in `restart.lo`): form → `call` (marker = triangle wave on the timing bar; throwing human presses J/Space/K = front/middle/back, pad LB/A/RB; `|marker| > 0.88` = not straight → scrum to them on the 15 m line) → `throw` (ball 'air' to the jumper) → contest (defence read `DIFF.loRead`, the human defender picks with the same keys; won → `lineout`, lost contested → `lineoutsteal`, fumbled → knock-on). AI throws after 0.6 s (1.6 s when the human reads). `restart.thrower` stands at touch.
- **50:22** (`isFifty22`, in `checkBounds`): kick from own half (`b.kickFrom`), bounced in the field (`b.bounced`), untouched, out within 22 m of the opponents' try line → lineout to the kicking side, `fifty22` event. Not for kick-offs, penalty touch kicks, drop goals. AI tries it rarely (TUNE.fifty22).
- Weather: `new Game({weather: 'auto'|'clear'|'rain', rainIntensity?})` (auto ≈ 1 match in 5 wet). `game.weather = {kind, wet, intensity 0..1}`
  (`String(game.weather)` gives the kind), `game.wet` mirrors `weather.wet`, `game.wetK` = intensity or 0. Wet: catches/offloads slip
  (scaled by `han`), the odd ball jolted loose in contact, spilled pick-ups, −3 % top speed / −12 % acceleration, rare slips on hard cuts
  and sidesteps (`TUNE.slip`, `stepSlip`, `contactSpill`; a carrier who slips goes to a ruck), ball skids further and bounces lower,
  kicks ~8 % shorter, passes ~8 % slower. About 20 % fewer tries than dry.
- Events for the presentation: `knockon {x, y, team, cause: 'pass'|'kick'|'offload'|'contact', wet}` (every knock-on; the `fumble` and
  `KNOCK-ON!` popup events still fire and carry `wet`), `slip {x, y, team, id, name, carrier}`, `spill {x, y, team, name, wet}` (wet pick-up squirts loose).
- Gameplay mechanics (merged 2026-10-26): break-mode support shape (inside-shoulder offload runner + wide runner in depth), best-positioned runner
  "calls" for the ball (`p.calls`, decays 0.9 s — a bonus in `pickReceiver`; renderers may show it), AI offloads are scored by open grass and only
  released to a genuinely better-positioned supporter (`TUNE.offloadOpen` 2.8 m), ruck pop passes to the first receiver when the defence is scattered
  (`TUNE.popDist`, never for the human half-back), ruck-ball speed scales with support numbers and feeds `game.tempo` for the next phase, isolated
  carriers invite counter-rucks, defence line speed ×1.35 on slow ball, overlap drift with a 2 m deeper last man, cover defenders track the run line
  bending to the posts, decoys at full tilt hold their marker, chip/grubber kicks scan 13 lateral landing spots for the open grass (`kickSpace`,
  ≥2.8 m clearance from every defender). Won kicks open a 4 s counter-attack window (`game.counter`; `counter` event with commentary lines in broadcast.js).
  Balance re-tuned via the documented DIFF levers; no existing event renamed or removed.

## Modes added on top of the match (meta-game)
- `src/cup.js` — SEVENS CUP logic (no DOM, `node`-loadable): 8 teams, 2 pools of 4, top 2 to semis, Final. Other matches simulated from ratings with a seeded RNG; knockout draws go to tries then a coin flip. State saved in `Save.data.cup`; trophies in `Save.data.trophies`. `src/cupui.js` has the screens (hero, pool tables, fixtures, bracket, trophy cabinet).
- Match hook: `startMatch(a, b, {…, onEnd(result)})` — main.js `showEnd` calls it and uses the returned `{title, note, button, onContinue}` (end screen shows "Continue tournament").
- `src/practice.js` + `src/trainingui.js` — TRAINING: 7 drills (incl. drop goal) on a real `Game` (`startMatch(..., {practice: lessonIndex})`). Players are pinned each sub-step via `Practice.tick` (called from main.js loop), success is read from engine events. +100 credits once when all done.
- `src/settings.js` — Settings screen (sound default OFF, music, match defaults, replays, commentary, camera/graphics via `renderer.setOptions`, controls reference, reset progress, Weather auto / always dry / always rain → `Save.data.weather`, read by `startMatch`). Extra screens register with `UI.register(name, {render, refresh, init, sync})`.
- `src/season.js` — TOP 14 SEASON logic (no DOM, node-loadable, `node tests/season.js`): short (8 clubs, 7 rounds) or full (14 clubs, 13 rounds) round robin with balanced home/away, Top 14 points (4/2, +1 for 4 tries, +1 for losing by ≤7), form, top 4 to semis (1v4, 2v3) and a Final; other fixtures simulated from ratings with a seeded RNG; `simPlayer` gives a quick result for the player's own game (half prize). `Save.data.season`, `seasonHistory`, `shields`; `collect()` pays the end-of-season reward once (credits + a free pack). `src/seasonui.js` = screen `#season` (club picker, next-match hero with renders, table, fixtures by round, play-offs, honours). Hooks into `startMatch(..., {onEnd})` like the cup.
- `src/upgrade.js` — card levels (`Save.data.cardLv = {id: {lv, xp}}`, max 5, +1 OVR and +1 per stat per level, cap 99). A level costs credits plus a full training-XP bar (duplicates are refunded in credits instead: `R.DUPE_REFUND` 12/30/70/180). My Club's seven earn XP after each match (`Upgrade.awardMatch(game)`, shown on the full-time screen). `R.ownedCard(id)` = card at its level; `myClubTeam` and `Squad` use it. Card detail + upgrade sheet: `UI.openCard(id)` (My Club). `node tests/upgrade.js`.
- Full-time screen (main.js `showEnd`): crests + score, player-of-the-match hero render (`Portraits.hero`), animated stat bars, rewards / XP / squad-training breakdown, `endInfo` note. Pause menu shows the score, mini stats and the daily objectives with this match's live progress.

## Controls
Move: arrows / WASD (physical keys, AZERTY ok) · Sprint: Shift
Attack: Space smart pass · J pass up-screen · K pass down-screen · E sidestep · F hand-off · hold L kick · hold H drop goal (pad LT; RT sprints)
Lineout: J front · Space middle · K back (your throw: time it on the bar; their throw: the jumper you contest)
Defence: Space switch player · L dive tackle · Conversion: Space to strike · P / Esc pause

## Working rules
- Iterate by running `node tests/sim.js` and playtesting in the preview pane; keep the balance targets below.
- Balance targets (AI v AI, normal, 3-min halves): ~2–6 tries per match total, passes ≫ kicks, turnovers present but < tackles/4, no state stuck > 15 s.
  `tests/sim.js` runs every seed dry then wet (`WET=0`/`WET=1` for one only); `WET=1 node tests/human.js` plays the human tests in the rain.
  Last tuned (2026-10-26, 48 matches each): AI v AI dry ≈ 4.0 tries, 63 passes / 14 kicks, 8 turnovers / 96 tackles; wet ≈ 3.1 tries,
  9 knock-ons (4 dry), 5 slips. `decent` bot: easy 4.7–0.4 tries, normal 1.6–1.2, hard 0.3–3.3, wet normal 1.2–1.2; straight/zigzag/idle ≤ 0.2.
  The big lever was the chase: `TUNE.chaseBoost` > 1 and a heavy `carrierDrain` meant every line break was run down from behind.
- Human targets (`node tests/human.js 4 <diff>`): `decent` bot clearly wins on easy, roughly even on normal, loses on hard; `straight`/`zigzag`/`idle` score ≲1 try on normal (no exploits).
- Balance levers: `DIFF` (per-difficulty CPU speed/tackle/intercept/turnover/reaction), `TUNE`, the defensive reaction window (`passRead`), ruck turnover odds in `ruckUpdate`.

## Lessons learned (don't repeat)
- Human input must not move the receiver during rucks/restarts or a pass in flight — it caused huge exploits (free run behind the defence, dropped passes). `setPieceMove` / the `receiving` check handle this.
- Defenders read `svx/svy` (smoothed velocity), not raw velocity, so jinking doesn't break them.
- Instant defensive reaction to passes made passing pointless; the `passRead` window fixes it.
- The preview pane may be hidden (rAF throttled): use `window.__rugby.step(sec, input)` from the browser console/JS tool to advance and render deterministically.
- Keep engine deterministic given a seed (use `this.rand`, never `Math.random` in engine.js).
- The preview browser caches scripts: before `location.reload()`, run `fetch(f, {cache: 'reload'})` for each changed file.
- Touch UI (virtual stick + buttons) shows on coarse-pointer devices; portrait zooms to ~34 m wide.
- Kicked balls: only the receiving side catches reliably (kicking side 0.3); a dropped pass or kick is a knock-on → scrum.
- After the time-up siren, the next ruck, out, dead ball or try ends the half.
- One-shot inputs live in `pressed` until a frame actually runs a sub-step (high-refresh safety).

## Realistic athletes (2026-10-26)
- `src/data/athlete.js` (generated, ~2 MB) is built by `tools/athlete/mh_build.py` from the MakeHuman hm08 base mesh + targets (CC0,
  `git clone https://github.com/makehumancommunity/makehuman`, sparse `makehuman/data`) and the Quaternius Universal Animation Library
  standard glTF (CC0, `git clone https://github.com/J-Ponzo/gltf-universal-animation-library`). The script poses MakeHuman's A-pose into the
  library's T-pose, maps skin weights onto its 23 bones, bakes kit/eyebrow/stubble/scalp/lip masks into the mesh UVs, models boots, builds
  hair/beard/scrum-cap shells and 8 morphs (african, asian, heavy, face, nose, blink, open, smile), and packs 34 clips.
- `src/athlete3d.js` = `Rugby.Athlete`: `create()` → rig with `setLook(lookFor(player))`, `setKit({shorts, socks, stripe, boot, sole})`,
  `shirtCanvas/shirtTex` (jersey drawn by `Rugby.Kit.drawShirt`), `locomote(speed, dt, {sprint})` (idle/walk/jog/sprint blend with stride sync),
  `play(clip, {loop, fade, at, speed})` full-body override, `layer(clip)` upper-body layer, `turn(bone, axis, angle)` procedural tweaks after
  the mixer, `express({blink, open, smile})`. `ready()` resolves when the mask texture is decoded (needed before rendering kits).
- 16-attribute GPUs: part/kind/ao are packed in one `extra` attribute; keep the attribute count ≤ 16.
- Used by: match (`render3d.js` `buildAthleteRig` / `animateAthlete`; the procedural rig is a fallback), crowd (`crowdAtlas3D` renders
  supporters into a mask atlas), card portraits (`src/portraits.js`), hub/walkout hero renders (`Rugby.Portraits.hero`), pub game
  (`AthleteDrinker` in `pint3d.js`, IK arms).
- Lab pages (serve the repo): `tools/lab/athlete.html?clips=A,B&cam=wide|head|feet`, `tools/lab/cards.html`, `tools/lab/portrait.html`, `tools/lab/logo.html`.

## Brand & UI
- Brand: `src/brand.js` (`Rugby.Brand.mark/lockup`): gold-gradient rugby ball with an italic 7 cut through it, "SEVENS" in Unbounded 900
  skewed −8°. Palette: navy #0A0E1A/#111A2E, champagne gold #E8B64C, crimson #E5484D, ivory #F4EFE6, cobalt #3B6CFF. Never volt green.
- `src/theme.css` is the design layer over `style.css` (glass tiles, gold CTAs, Unbounded headings, loading screen, daily modal). `src/menus.css` loads last: full-time, pause, season, card detail, the navy/gold restyle of Cup/Training/Settings and the phone layouts (check every screen at 390 px).
  Cards keep Bebas Neue.
- Hub is a bento grid with 3D hero renders; the pack store shows one pack at a time (`Packs.shelfHTML(credits, idx)`).
- `src/daily.js`: welcome gift (free Gold Pack once) and 7-day login streak behind the hub Rewards chip (never pops up by itself); `UI.openPack(id, free)` opens a pack without spending.
- `src/progress.js`: manager level/XP, 3 daily objectives, milestones (`Save.data.progress`). Wraps `R.matchReward` and reads `__rugby.game`; XP box on the full-time screen.
- `src/squad.js`: My Club starting seven (`Save.data.squad`, card ids by engine slot) + chemistry; `R.myClubTeam` sets `team.lineup`, which the engine uses as a fixed line-up.
- `src/challenges.js`: squad-building challenges, node-loadable + `R.Challenges` (2026-10-26): 6 career + 3 weekly (reset by ISO week), predicates over the seven fielded
  (upgraded OVR, club/nation counts, gold count, chemistry %, `Squad.saved()` own-picks gate), rewards credits and/or free packs. `track(match, teamDefs[0])` from
  main.js `showEnd` (My Club matches only, surfaces fresh completions on the full-time screen), `claim(id)` pays once and unlocks the next; state in `Save.data.challenges`.
  The Défis hub tile + screen and the claim flow live in `ui.js`. `node tests/challenges.js`.
- `src/achievements.js` + `src/achievements.css`: the Trophées honours board (hub tile `data-go="achievements"`), self-built `<section>` registered via `UI.register`
  (not in ui.js's SCREENS — it syncs visibility off `R.UI.current`). 31 read-only rows in 4 groups (Silverware with 3 secrets, Pub achievements from `R.PINT.ACHIEVEMENTS`,
  Career milestones from `R.Progress.MILESTONES`, Match Records evaluated live from existing save fields — it never writes the save).
- `src/pint-hud.js`: DOM HUD of the pub game (load before pint3d.js use).
- Marketing site: `site/index.html` + `site/site.css`, images in `assets/site/` captured by `tools/site/capture.js` (env `SHOTS=a.jpg,b.jpg` filter, `ONLY_MATCH=1` matches only; also captures `pub.jpg`, the pub ladder screen). `assets/site/og.jpg` (1200×630) is the og:image — rebuild it after recapturing.
- PWA: `manifest.webmanifest`, `sw.js` (network-first; run `python3 tools/build_sw.py` after changing files), icons via `tools/site/icons.js`.

## Cards & packs
- Card art: `<img class="rc-photo" data-pid>` filled by `src/portraits.js` — a real photo from `Rugby.PHOTOS[id]` (generated by
  `tools/photos/fetch_photos.py`, Wikimedia Commons, needs network access to wikidata/commons/upload.wikimedia.org) or else a 3D studio render.
- `src/cards.js` + `src/cards.css`: `Rugby.Cards.html(card, extra, {flippable, size})` renders `.rc` cards (tiers bronze/silver/gold/elite ≥90/icon, flip side with stat bars). Also `flag()`, `crest()`, `tier()`.
  Redesigned 2026-10-26 from the owner's reference (`docs/ref/cards-packs-reference.webp`): chapel-arch cards with an arched photo window, OVR/pos overlay,
  centred Bebas name band, the reference 2×3 stat grid (sixth cell = flag/league/crest), brushed-amber bronze, ivory silver, champagne gold, dark-plate elite,
  dark ink-navy icon tier with champagne type; holo gradient is crimson→gold→ivory→cobalt (never volt green). DOM contract unchanged.
- `src/packs.js`: `Rugby.Packs.shelfHTML()`, `open(pack, results, {audio, canAgain, onAgain, onClub, onDone})`: pack charge, tear, per-card reveal (walkout for gold+), recap, confetti. Quality reference: the owner's GUT repo (`GourdinGourdin/gouvernement-ultimate-team`).
  Pack art redesigned with the cards: domed sealed top + crimp seam + flat base, arched star window, stacked Unbounded names, icon-pack light beam, store floor pool.
- `vendor/three-post.js`: r128 post-processing (EffectComposer, UnrealBloom, FXAA), used by render3d.js.
- See `NEXT_STEPS.md` for the current priorities.
