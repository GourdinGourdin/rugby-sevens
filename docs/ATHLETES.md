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
