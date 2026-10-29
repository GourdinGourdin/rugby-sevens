# Match graphics: research, decisions, results

Why the match looked "like a 2007 game", what TV sports and modern games do differently, and what was built in
`src/render3d.js` (three.js r128, no build step). Result frames are in `docs/graphics/` (same seed, same moment,
France v England, `tools/lab/match.html?t=6&a=17&b=18`).

| | after |
|---|---|
| Day, broadcast camera | `after-day.jpg` |
| Floodlit night | `after-night.jpg` |
| Rain (intensity 0.9) | `after-rain.jpg` |
| Close-up (low touchline) | `after-closeup.jpg` |
| Dusk, replay with depth of field | `after-dusk.jpg`, `after-replay-dof.jpg` |

## 1. Diagnosis

The renderer already had good fundamentals: ACES filmic tone mapping with sRGB output, PBR materials, a PMREM
environment, bloom, a grade pass, soft shadow maps, MSAA. The 2007 feeling came from **presentation**, not features:

1. **Camera.** A 30° tracking camera only 49 m from the ball: a near top-down view of a bright green carpet, no stadium, no
   horizon, lines that never converge. Every TV broadcast and every modern football/rugby game uses a low main camera.
2. **Pitch colour.** Lime green (ACES pushes saturated greens toward yellow and the grade added +10 % saturation). Real
   turf on TV is a darker, slightly blue-green with strong mowing stripes.
3. **Flat light.** Nothing in the bowl shadowed the pitch. The single most recognisable cue of a real afternoon match,
   the roof shadow across the turf, was missing, because the real-time shadow map only covers ~84 m round the camera.
4. **Night looked like day.** Same bright stands, no multiple floodlight shadows.
5. **Grey wet turf.** Fresnel sky reflection on rough grass turned the pitch grey in low shots, worst in the rain.
6. Smaller bugs: light-shaft cones produced NaN pixels (dotted dark lines on the pitch at dusk/night).

## 2. Research (sources)

- **Broadcast main camera.** UEFA regulations: main camera exactly on the halfway line, **12–15° to the horizontal** when
  aimed at the centre spot, facing away from the sun. Australian Free TV OP-32: main platform ~30–40 m back from the
  touchline, 16–22 m above the pitch.
  [UEFA Champions League regs E.2.1](https://documents.uefa.com/r/Regulations-of-the-UEFA-Champions-League-2025/26/E.2.1-Main-cameras-Online),
  [Free TV OP-32 (rugby league, rugby union, soccer)](https://www.freetv.com.au/wp-content/uploads/2019/08/OP-32-Outside-broadcast-requirements-for-rugby-league-rugby-union-and-soccer-Issue-4-January-2015..pdf),
  [Why is this interesting: World Cup camera angles](https://whyisthisinteresting.substack.com/p/the-world-cup-camera-angles-edition).
- **Game cameras.** FIFA/EA FC modders note the default broadcast cam pans *and* zooms from a fixed position; the
  "TV" feel comes from a fixed gantry that pans/zooms rather than a camera that flies along the touchline.
  [soccergaming forum thread](https://soccergaming.com/forums/threads/rhzhs-work.6469146/post-6848222).
  EA's GDC/SIGGRAPH talks (Madden "Football at 60 fps" on stadium + grass + weather at 60 fps, Frostbite GI) confirm
  the priorities: big stadium, believable grass, weather, dynamic light, post.
  [GDC Vault: Football at 60 fps](https://gdcvault.com/play/1012475/Football-at-60-fps-The), [EA SIGGRAPH 2024](https://www.ea.com/news/ea-technology-siggraph-2024).
- **Tone mapping.** Khronos: filmic curves (ACES, AgX) compress bright saturated greens/yellows; PBR Neutral keeps base
  colours for product shots. We keep ACES (HDR floodlights, bloom) and fix the greens in the material and grade.
  [Khronos PBR Neutral](https://khronos.org/news/press/khronos-pbr-neutral-tone-mapper-released-for-true-to-life-color-rendering-of-3d-products),
  [three.js tone mapping overview](https://discourse.threejs.org/t/tone-mapping-overview/75204).
- **Grass.** Instanced blades / shell texturing (Acerola, Godot demos) look great close up but break at shallow angles and
  cost fill rate; at broadcast distance a well-graded texture + mowing stripes + detail noise is what reads.
  [Codrops: fluffy grass in three.js](https://tympanus.net/codrops/?p=83092), [80.lv: shell grass](https://80.lv/articles/classic-video-games-trick-for-rendering-grass-fur/).
- **Ambient occlusion.** SAOPass/SSAOPass are expensive full-screen passes in three.js; for characters on a flat pitch,
  contact shadows (already present) give most of the grounding.
  [three.js SSAOPass](https://threejs.org/docs/pages/SSAOPass.html), [forum: composer kills performance](https://discourse.threejs.org/t/composer-kills-performance/51680).
- **HDRIs.** Poly Haven assets are CC0 ([FAQ](https://polyhaven.com/faq)), but there is no stadium HDRI in the library
  (only fields, parks, courts). An open-field HDRI would light the players as if there were no stands.

## 3. Decisions and what was built

| Area | Decision | Where |
|---|---|---|
| **Broadcast camera** | Main cam ~19° elevation (close 15°, high 40° keeps the old tactical view). It rides a rail only 55 % of the way and pans the rest, so lines converge like TV and the far stand fills the top of the frame. The gantry sits inside the near stand: that stand's roof and back wall are on layer 3 and hidden from the high camera only (they still cast shadows and appear in low/replay shots). Low cams never go inside the near stand. | `updateCamera`, `buildStadium` (`NEAR_ROOF`) |
| **Static shadow cascade** | The stands, roofs, corners and posts (layer 2) are rendered once from the sun into a 2048² depth map covering the whole bowl, re-baked when the light changes. Every lit material on the pitch (turf, players, ball, people) samples it with a 9-tap PCF through a chained `onBeforeCompile` (`patchStad`), so players run in and out of the roof shadow. Off at night, faded in rain. Day sun moved behind the gantry (UEFA: cameras face away from the sun) so the near stand throws its line on the near touchline; dusk sun from the far end gives the golden-hour half-shadowed pitch. Back walls were raised to the roofs (no sun slots). | `buildStadShadow`, `bakeStadShadow`, `patchStad*` |
| **Image-based light** | The reflection/ambient environment is now a cube capture of the *real* stadium (crowd, roofs, lamps, sky) from above the centre spot, linear HDR, PMREM-filtered, re-captured on light/weather change. Low quality keeps the old cheap procedural env. No HDRI file: zero bytes, and it matches the bowl. | `captureEnv` |
| **Pitch** | Darker blue-green base, stronger baked + view-dependent mowing stripes, per-time-of-day turf tint `uGrass`, day grade saturation 1.10 → 0.98. Grazing-angle sky reflection limited to standing water (fixes grey turf in rain and close-ups), while keeping main's floodlight streaks on wet turf. | `buildGround`, `drawPitch`, `setTimeOfDay` |
| **Night** | Bowl and crowd darkened (spill light only), more contrast, and a **four-way floodlight shadow star** under every player (one instanced draw of soft decals pointing away from the four pylons). | `buildFloodShadows`, `updateFloodShadows` |
| **Weather** | Rain haze stays on the far stands (fog starts further out); turf stays green. | `applyAtmos` |
| **Depth of field** | Replays, kick-off/try cinematics and the walk-out get a golden-angle disc DOF from a half-res depth pre-pass, focused on the camera's subject; eases in/out. The live broadcast cam stays sharp. | `DOF`, `updateDof` |
| **Bug fixes** | Light-shaft shader NaN (dotted lines). | `buildStadium` shaft material |

Not done (considered): SSAO/GTAO (cost vs. gain at broadcast distance), shell grass (only pays off in close-ups),
motion blur (camera moves slowly), LUT grading (the existing grade pass does the job), TAA (MSAA ×4 on WebGL2 + FXAA on
WebGL1 already), HDRI (see above).

## 4. Performance

`__lab.bench(n)` in `tools/lab/match.html`: n synchronous frames (sim + render) each forced to finish with a 1-pixel
read-back. 1920×1080 drawing buffer (dpr 1.5), same machine and session, 240 frames after warm-up:

| | before | after |
|---|---|---|
| Day, broadcast | 5.5 ms (181 fps) | 6.2 ms (162 fps) |
| Night | 6.2 ms (161 fps) | 6.1 ms (163 fps) |
| Rain 0.9 | 6.2 ms (162 fps) | 6.6 ms (152 fps) |
| Replay with DOF | — | 10.4 ms (96 fps) |
| Phone viewport, `quality:'low'`, 562×1218 | — | 6.8 ms |

Numbers on this Mac vary ±40 % with other GPU load (an earlier pair measured 11.6 ms before vs 10–11 ms after); the
relative cost is +0.5 ms on the broadcast shot. One-off costs on a light change: stadium shadow bake (one depth render)
and env capture (6 cube faces + PMREM, plus compiling the no-tone-mapping shader variants once).

`quality:'low'` (phones): no post (so no DOF), no flood shadow decals, no light shafts, procedural env instead of the
cube capture, 1024 shadow map, capped pixel ratio. The static stadium shadow stays (one bake; 9 texture taps on the turf).

## 5. Tools

- `tools/lab/match.html?tod=day|dusk|night&rain=0..1&cam=broadcast|close|high&q=low&t=6&a=17&b=18`
- `__lab.bench(n)`, `__lab.shot(w)` (data URL of WebGL + HUD), `__lab.save(name)` / `__lab.sheet(name, [setup fns])` POST jpgs to a
  dev server that saves uploads, `__lab.closeUp()`; `renderer.focus = {x, y}` frames a point, `renderer.debugCam = {pos, look, fov}`.

## 6. Assets and licences

No new third-party assets. Everything is procedural (canvas textures, shaders). Sources above are references only.

## 7. Visual bug pass (2026-10-29)

Frames in `docs/qa/match/` (before/after sheets). All render-only, engine untouched.

- **Scrums** interlock: bound front rows close to shoulder contact, the two lines offset by half a man so heads alternate
  (`updatePlayers`, `r.scrumAt` / `r.scrumK`); the capsule solver skips pairs inside a bound scrum.
- **Set-piece ball**: the half-back holds it while the scrum forms, the hooker carries it to the lineout mark
  (`setPieceHolder`, lobbed into the hands with a short arc instead of popping).
- **Director cuts**: entering/leaving the kick-off and try cut-scenes is a hard cut (a full match had ~107 frames of
  camera swoop, now 0; `camera-swoops-before-after.txt`).
- **Replays**: shots are rejected when a padded upright close to the lens or a body right in front of it would fill the
  frame (`postsBlock` angular test, `bodyBlock`); no stamina bar, minimap, attack strip, ruck disc or landing ring over
  replays and cut-scenes.
- **Score bug**: clock digits and the 1H/2H/TIME tag no longer overlap.
- **Pitch**: mowing band edges softened with distance (no crawl on pans), mow contrast 0.16 → 0.14, ruck wear builds
  more slowly, darker mud in the rain.
- **Bodies**: the separation solver reacts faster (frames with a torso overlap in a 3000-frame AI match 3.2 % → 2.4 %,
  the rest is intended tackle contact).
- Perf (`__lab.bench`, 1600×900): day 8.4 → 8.4 ms, night rain 9.3 → 9.4 ms, low quality 2.3 → 2.3 ms (noise).
