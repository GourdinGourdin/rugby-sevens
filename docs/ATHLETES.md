# Athlete characters: pipeline, realism roadmap, and the visual QA gate

How the players are built today, how realism is improved wave by wave without ever shipping
"pixel monsters" again, and what a studio's process looks like mapped onto this repo.

## The anti-regression rule (read first)

Every visual change to the athletes goes through the gate before it lands:

```sh
node tools/athlete/visual_check.js            # real GPU, headed (window briefly appears)
node tools/athlete/visual_check.js --swift    # software GL fallback
node tools/athlete/visual_check.js --save /tmp/qa   # keep the frames for eyeballing
```

It renders fixed, deterministic studio scenes (3 seeded looks) plus a seeded match close-up and
scores them for the two failure modes that ruined the 2026-10-27 AAA rebuild:

- **corruption** — isolated hue-outlier pixels (the mask bake wrote ~2300 stray region texels and
  every player rendered as glitchy speckles; the gate would have caught it instantly);
- **noise trend** — mean |Laplacian| over the character band, so per-pixel shader noise (the
  "pixel mush at broadcast distance" ingredient) can't creep back in.

Re-baseline the thresholds in the script only after eyeballing the saved frames, and only ever
tighten them. The gate FAILs the commit otherwise.

## How the characters are built (current pipeline)

Same shape as a studio character pipeline, all offline procedural because there is no art team:

| Studio step | Here |
|---|---|
| Base body (scan / Daz / sculpt) | MakeHuman hm08 + CC0 targets (`tools/athlete/mh_build.py`) |
| Retopo + UV | the MakeHuman body mesh, kit regions / masks baked into its UV atlas |
| Textures (albedo/normal/roughness) | procedural: region atlas + shader-side tone variation (no image maps — nothing to corrupt, nothing to alias) |
| Skinning + morphs | 23-bone mocap skeleton, 8 morphs (ethnicity, heavy, face, blink, open, smile) |
| Mocap library | Quaternius Universal Animation Library (CC0), 34 clips + IK-solved carry poses |
| Engine material | three.js MeshStandardMaterial + `onBeforeCompile`: wrap-diffuse skin SSS (GDC 2011), per-part roughness, sweat sheen from sprint effort, wet/dirt states |
| Visual QA | the gate above; a change is "done" when it passes and the frames look right |

## Realism waves landed

- **Wave 1 — skin (2026-10-27):** replaced the legacy per-pixel UV skin noise with low-frequency
  tone patches (distance-stable), added the wrap-diffuse translucency with a reddened terminator
  on skin only, softened hair-strand and jersey-weave amplitudes. HF noise 5.76 → 5.01, zero
  corruption.
- **Wave 2 — sweat (2026-10-27):** sprint effort drives a per-player skin sheen (roughness dip +
  specular lift), fading as the player recovers — the standard sports-game "working hard" cue.
- Motion realism was already deep in this repo: head-ball tracking, lean into turns, brake lean,
  get-up rolls, effort faces, try reactions — verified present; extend there rather than rebuild.

## Wave 3 — the look rebuild (2026-10-28)

Owner brief: closer to recent rugby games, no visual bugs, and it must hold at BOTH broadcast distance
(players 60–150 px) and in close-ups. What changed, and why it is distance-safe:

| Problem seen | Fix | Where |
|---|---|---|
| Hair = glossy "helmet" shells with a stair-stepped hairline | Scalp hair is now MakeHuman's own hair proxies (`short02` = short, `short04` = medium), fitted through their `.mhclo` bindings (3 base verts + scaled offset), so they follow every morph and skin weight. Alpha-textured cards from a 1024 hair atlas (R strand luminance tinted by `uHair`, G alpha), drawn with **alpha-to-coverage** (order-independent, MSAA-smoothed) and an alpha that is soft up close and *sharpened* once the atlas is minified, so fringes keep their coverage at distance instead of thinning to nothing. The shadow pass alpha-tests the cards (no rectangular card shadows on faces). | `mh_build.py proxies()/hair_atlas()`, `athlete3d.js hairAlpha` |
| Afro mushroom, jagged cap rim | **Conform shells**: every head triangle the coverage field touches, pushed out by `thick*f` and tucked 2.5 mm *under* the skin where `f→0`; the visible rim is the shell/skin intersection (interpolated inside triangles) and the shader blends shell colour into the skin by coverage. The MakeHuman `afro01` proxy was tried and dropped (striped glossy cap). | `mh_build.py shells()/conform()` |
| Beard = dark block with hard edge | Beard shell carries an edge-coverage value (`uv2.x`); the shader mixes skin (with its stubble) into combed strands by coverage. | `athlete3d.js` kind 2, type 0.25 |
| Plastic, flat faces | **Skin detail ratio maps** from MakeHuman's CC0 young male skins (same UVs as our mesh): light skin ÷ its face median colour = a ratio the shader multiplies onto any skin tone (redder face/hands, lips, nostrils, lids, knuckles, scalp shade); dark skin luminance ratio in a 512 map (lighter palms/soles). Mip-mapped and pre-softened (no pore-scale content), so at distance it is just a tone. Lash line + upper-lid crease painted from the eyeball geometry. Skin spec occluded by the ratio (cavities), roughness 0.52, wrap SSS kept. | `mh_build.py detail_maps()`, `athlete3d.js skinTone()` |
| Dull eyes, no lashes, flat brows | MakeHuman `eyelashes01` + `eyebrow001` proxies (cards, always on); eye shader with pinkish sclera corners, fibrous iris, limbal ring, lid shadow on the top, and a fixed view-space corneal catch-light. Painted brow density kept faintly under the brow cards. | |
| Hard band across faces (stubble zone) | Face masks rebuilt with smooth falloffs and a texture-space blur; stubble is an even shadow at distance and fine dots only when they can be resolved (`aaFade`). | `face_masks()`, `bake()` |
| Heavy build = cartoon pecs/deltoids; asian morph shrank wings into children | `heavy` re-recipe (mass, barrel chest, belly, thick neck/thighs; pecs *down*, no torso-scale-horiz) and driven **negative** for lean backs (`setLook`: heavy 0 → −0.45, 0.35 → 0, 1 → 1). Ethnic morphs restricted to the head with the rigid head shift removed. | `MORPHS`, `setLook` |
| Kits look painted on | Knit and sock ribs are smooth patterns faded out before they can alias (were hard `step()` patterns — a shimmer source); low-frequency fold bump on jersey/shorts via screen-space derivatives (faded by footprint); a soft grazing sheen on cloth. | `athlete3d.js` |

Distance rule used everywhere: every procedural pattern goes through `aaFade(p)` (1 while the period
spans >~3 px, 0 near a pixel), textures are mip-mapped, nothing finer than the 1024 atlas texel is
ever generated. Gate after the change: studio HF 5.0 → 4.15, outliers 1650 → 1462, match band 0.79 %
(thresholds tightened to 2000 / 6.0).

**QA set** (`tools/athlete/look_qa.js`, real GPU, deterministic match seed): `docs/qa/look/before-*.jpg`,
`after-*.jpg`, `compare.jpg` (heads, bodies, wide/broadcast size, match broadcast, match close-up,
card portraits + hub hero, pub), plus `after-close-low.jpg` (phone LOD).

Budget: `athlete.js` 2.07 → 2.84 MB (hair atlas JPEG 272 KB, detail 122 + 43 KB, +5k verts of cards),
26 258 verts / 40 600 tris; LOD 7 600 tris (keeps short hair, brows, lashes, cap). Vertex attributes
unchanged (part/kind/ao still packed in `extra`; hair reuses `uv`/`kituv`).

### Rebuild

```sh
# env (gitignored): .claude/assets-src/{makehuman,gltf-universal-animation-library,mh-assets}, venv numpy scipy pillow scikit-image pyfqmr
B=http://download.tuxfamily.org/makehuman/assets/1.1/base   # MakeHuman 1.1 system assets, CC0
#   skins/textures/young_{light,dark}skinned_male_diffuse.png, hair/short02/*, hair/short04/*,
#   eyebrows/eyebrow001/*, eyelashes/eyelashes01/*  -> .claude/assets-src/mh-assets/<same path>
python tools/athlete/mh_build.py <makehuman/data> <UAL .gltf> [mh-assets dir]
python tools/athlete/lod_build.py
python3 -m http.server 8791 & node tools/athlete/look_qa.js --tag after && node tools/athlete/look_qa.js --sheet
VC_BASE=http://127.0.0.1:8791/ node tools/athlete/visual_check.js
```

A no-change rebuild was verified to reproduce the committed mesh before this wave (body, eyes, shells,
mask bit-identical; only the pyfqmr-simplified boots differ at sub-millimetre level).

### Licences

- MakeHuman hm08 base mesh, targets, skins, hair/eyebrow/eyelash proxies: **CC0 1.0** — MakeHuman's
  `LICENSE.md` §C ("assets ... released under CC0", covering MHCLO-based assets, skins and proxies;
  the skin textures carry a "PUBLICDOMAIN MAKEHUMAN.ORG" stamp). Some legacy `.mhclo/.mhmat` headers
  still contain the old AGPL boilerplate; only geometry and textures are used (re-processed), no
  MakeHuman file is shipped verbatim.
- Quaternius Universal Animation Library: CC0.

### Known remaining issues

- Scrum-cap rim on the forehead is still a polyline at close range (cap field follows hm08 vertices).
- `short04` (medium) reads slicked-back; a third MakeHuman short cut (short01/03) could add variety.
- Hair has no anisotropic (Kajiya-Kay) highlight; spec is just damped.
- Hair cards rely on MSAA for soft edges; without MSAA (WebGL1) they fall back to a smoothstep cutout.

## Roadmap (in risk order, each behind the gate)

1. **Kit fabric**: two-tone pique texture on the jersey in kituv space, sleeve cuff and collar
   bands from the kit's trim colour, sock stripes per team. Shader-only, distance-safe amplitudes.
2. **More mocap**: the Quaternius library is CC0 and large — a lineout throw clip, a goalkeeper-style
   high-ball claim, angry/walk-back idles for penalties, warm-up jog for the walk-out.
3. **Geometry, only with the bake fixed**: re-install the MakeHuman env (numpy, scipy, PIL,
   scikit-image, pyfqqr), re-run `mh_build.py` (it now clamps the seam-dilation barycentrics and
   despeckles the bake — the bug that caused the speckles), validate with the gate, and land a
   *moderate* density bump (not 45k tris: the face and hands only). If the gate or your eyeball
   says no, the revert is one commit.
4. **Ambient/detail**: baked AO already modulates the body; consider a soft cavity term in the
   collar/armpits in shader rather than a texture.

## On machine learning (honest assessment)

There is no ML connector in this toolchain and no GPU training in the sandbox, and — more
importantly — sports studios do not train models to "fine-tune graphics quality" either: EA
scans real heads (photogrammetry) and hand-finishes maps; the realism comes from validated
pipelines and visual QA, which is what the gate formalises here. ML-generated skin textures
would also be unlicensable CC0 and per-pixel noisy — exactly the look we just removed. If ML
ever enters, the plausible place is upscaling/mip generation of a *validated* hand-made mask —
not the runtime look.

## Animation (match) — research, decisions, licences (2026-10-28)

Audit, numbers and before/after frames: `docs/qa/anim/BUGS.md`, `docs/qa/anim/before-*.jpg` / `after-*.jpg`.

**What modern sports games do** (EA FC / Madden motion matching, Big Ant Rugby 25, Ubisoft's motion-matching talks,
Daniel Holden's inertialization and "Learned Motion Matching", Unreal/Unity blend-space docs):
1. *Speed-matched locomotion*: each gait clip is tagged with the ground speed it was captured at; a 1-D blend space
   picks the two gaits that bracket the actual speed and plays them on one shared, foot-aligned phase at
   `speed / clipSpeed`, so the planted foot moves at exactly the ground speed (no skating).
2. *Foot locking / 2-bone leg IK* for residual slip and hard stops; *lean into turns*, turn-in-place.
3. *Layering*: upper-body layer (carry, pass, catch, hand-off) over the legs; full-body one-shots for contact.
4. *Transitions*: cross-fades sized to the pose distance, or inertialization — never a pop.
5. *Root motion vs engine*: the simulation owns the position; clips are cleaned in place and the renderer adds only
   visual offsets (lift, separation of bodies on the turf).
6. *Render interpolation* between fixed sim steps (here the existing `lead` extrapolation of the 120 Hz sim).

**Decisions.** Real mocap where a free, redistributable take exists; key-framed clips solved with 2-bone IK on the
same skeleton where none does (no free library has rugby tackles, rucks, scrums or lineouts).
- `tools/athlete/clips2_build.js` parses CMU ASF/AMC and retargets T-pose to T-pose (per-bone world rotation delta,
  then each limb segment swung onto the actor's exact segment direction so hands/feet land where the actor's did),
  scales hip height by leg length, normalises yaw, removes travel, finds locomotion cycles by pose similarity and
  measures their ground speed. `clips2_list.js` = the takes; `clips2_keys.js` = the key-framed poses (tackle wrap,
  carrier drive, forward fall, prone ball presentation, tackler on the turf, try dive, dive tackle, ruck bind, jackal,
  scrum bind, lineout throw/jump/lift, pass left/right, catch, kick hold, hand-off, cheer, hands-on-hips).
  Output `src/data/athlete_clips2.js` (~140 KB; `Rugby.ATHLETE_CLIPS2.install/equip`). Lab: `tools/lab/clips.html`
  (`__clab.sheet([...clips], n, 'side'|'front')`).
- render3d `equipAthlete` swaps the Quaternius jog/sprint (a bounding stylised run whose stance foot moves at
  ~5.9 m/s, played as a 3.6 m/s gait) for CMU walk 1.32 / jog 3.28 / run 7.24 m/s (model units) — measured.
- `animateAthlete` maps engine state to clips (mode table); one-shots (kick, fall, dives, lineout throw, get-up)
  fade in over 0.08–0.2 s and hand back to locomotion with 0.25–0.35 s fades. athlete3d.js is untouched.
- Rebuild: fetch the takes listed in `clips2_list.js` from `http://mocap.cs.cmu.edu/subjects/<s>/` into a folder, then
  `node tools/athlete/clips2_build.js <folder>`. The CMU files are not committed.

**Licences.**
- CMU Graphics Lab Motion Capture Database — free for all uses including commercial products; credited
  "mocap.cs.cmu.edu, created with funding from NSF EIA-0196217" (in `athlete_clips2.js` `credits`). Takes: 35_01 walk,
  35_17 jog, 143_01 run, 10_02 kick, 140_01 get-up from the front.
- Quaternius Universal Animation Library — CC0 (idle, back fall, roll, kept).
- Rejected: Bandai-Namco Research Motion Dataset (CC BY-NC 4.0, no commercial use); Mixamo (licence forbids
  redistributing raw animation files in an open repo); AMASS/SMPL-derived sets (non-commercial research licences).
