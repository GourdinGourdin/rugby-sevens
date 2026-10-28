# 3ème mi-temps — visual / animation QA (2026-10-28)

Audit runs are scripted and deterministic: `python3 -m http.server 8811 &` then `node tools/qa/pub.js <prefix> [scenarios]`.
Scenarios: intro, drink, choke (hiccup + choke), result (round won), lose (round lost v Jean-Mi), matchwin (3-round duo to the hero shot),
shots, girafe, duo, extras, crowd (each regular, idle / sip / cheer), grip (lab: drinker 0 posed by hand, front/side/back), strip (one
whole drink), phone (390×844 touch), flat (`?2d`). Every scenario steps with `__pint.step`, which now poses the characters on every
sub-step (the hands chase their targets frame by frame, as in the live loop). `node tools/qa/sheet.js out.jpg cols width a.jpg …` builds
contact sheets. `node tools/qa/eval.js snippet.js` evaluates a snippet in a running duel (debug).

Files here: `before-*.jpg` (commit 76b0a47) and `after-*.jpg` (this fix), same scenario and frame. `*-strip-drink.jpg` = 6-frame strip
(before: 6 drinking frames; after: countdown → BOIS → chug → cul sec → last gulp → celebration). `after-grip.jpg` = grip lab sheet,
`after-crowd.jpg` = the regulars. Note: `before-hand-p*.jpg` framed the free hand (the old script picked the wrong side).

## Bugs found (before) → status

| # | Where | Bug | Status |
|---|---|---|---|
| 1 | drinking, every format | The glass was placed on its own path and the hand chased it through a "ladder" of reachable points: the glass floated in the air with the hand beside it or resting on the barrel (`before-intro-bois`: Kévin's demi hangs at shoulder height, his hand on the table; `before-girafe-b`: both glasses float, no hand on them). | **Fixed** — the glass is either on the table or in the hand. While held, its pose is read back from the solved hand bone (`AthleteDrinker._glassFromHand`); the drink's path drives the *wrist* target. Pick-up = the hand reaches the resting glass first, attaches, then lifts; set-down = the reverse. |
| 2 | everywhere | Wrists twisted / fingers splayed flat: the hand rotation was a 75 % slerp to "forearm-relative rest", unrelated to the glass or the gesture (`before-lose-roundend-b`, `before-finish-b`: contorted hands in front of the chest). | **Fixed** — `ArmIK.solve` sets an explicit world hand basis (palm normal + finger direction), splits the twist about the forearm half/half between forearm and hand (no candy-wrapper), clamps the remaining wrist swing to ~70°. |
| 3 | everywhere | No finger animation: the rig has no finger bones, so hands were always flat T-pose hands, even "holding" a pint. | **Fixed** — finger curl in the skinning shader (`curlHands`): vertices past the knuckle line bend onto an arc of radius 1/k towards the palm, the thumb swings into opposition. Relaxed (k≈8), round the glass (k = 1/(rim+1.2 cm)), fist (k=30), flat on the bar (k≈3–7). Hand frame measured from the mesh. |
| 4 | versus | "Pointing" was an open hand thrust at the lens, filling the frame (`before-intro-versus-b`). | **Fixed** — "come on then" open palm up, held low beside the body (`after-intro-versus-b`). |
| 5 | drinking, chants | Regulars at the bar switched to `Jump_Loop` on every chant: arms stuck out stiffly (near T-pose) for the whole drink (`before-drink-4/5`, `before-girafe-b`). | **Fixed** — no clip swap; three loud regulars pump a fist (IK) on chants, everyone rises for big moments, pint holders raise their glass with the beat. |
| 6 | bar | Regulars all stood in the same two idles, nothing in hand. | **Fixed** — roles: talking, nursing a pint (held at the belly, sipped every 7–14 s with the head tilting into the glass, level going down), leaning a forearm on the counter, the barman polishing the counter. Natural hair colours, no scrum cap or wig-like afro on French regulars. |
| 7 | round result | Camera pushed in on the winner and aimed at his chest: head cut off at the top, raised arms out of frame (`before-roundend-*`, `before-lose-roundend-b`). | **Fixed** — two-shot that favours the winner, heads above the result panel. |
| 8 | round/match result | The other drinker cut in half at the frame edge (arm + glass entering from the left/right edge) — any single of one drinker at that distance puts the other on the edge (checked numerically: no frontal angle avoids it). | **Fixed** — round result = two-shot; match end = both drinkers whole on the side away from the panel (phone: heads up top, above the panel). |
| 9 | glass on the table | Resting glasses and shots were out of arm's reach (front of the barrel), hence the ladder hack of #1. | **Fixed** — glasses rest (on their mats) on each drinker's side of the barrel, the five shots in an arc within reach; drinkers stand 10 cm closer. Shot pick-up uses the held shot's own slot (it used the *next* slot). |
| 10 | between rounds | Arms dead still apart from the idle clip; reaching for the table did not move the body. | **Fixed** — breathing layer on the spine, lean-in (spine + head) while the hand works at the table, relaxed curled fingers. |
| 11 | celebration | Winner's free arm IK reused the clip's hand position as a base and kept the hand flat; arms "up" read as open claws. | **Fixed** — fists, elbows out; the glass is put down on the table before both arms go up. |
| 12 | defeat | Facepalm / hand on chest were flat hands pushed into the body. | **Fixed** — palm turned to the face / chest with a soft curl. |
| 13 | debug | `__pint.step` posed the characters once per call (one 50 ms tick), so captured frames never showed settled poses. | **Fixed** — poses every sub-step, draws the last. |

## Pass 2 (2026-10-28, pub redesign)

| # | Where | Bug | Status |
|---|---|---|---|
| 14 | bar regulars | A leaning regular's forearm sank through the counter front (hand target in front of the bar edge). | **Fixed**: hand on the bar top behind the edge (z −1.66), elbow out; leaners stand 7 cm closer. |
| 15 | drinking | At the mouth the holding hand sat between the glass and the face (wrist 7 cm behind the palm in glass space), so fingers covered the eyes. | **Improved**: wrist 4 cm behind, grip lower on demi/pinte (0.38 of the height); same offset for the regulars. |
| 16 | drinking | Holding fingers read half-open beside the glass. | **Improved**: tighter hold curl (k = 1/(0.8·rim + 7 mm)). |
| 17 | back-bar | Bottles were 4 repeated lathe shapes with stuck-on text labels; low-segment bottles showed pale triangles (corner normals smeared over tall faces). | **Fixed**: 9 silhouettes, liquid cores, 10 glass families, closures, flat labels on faceted bottles, profiles subdivided ≤ 1.5 cm. Labels are colour bands (text was illegible at 3 m). Merged per material: ~800 → ~40 draw calls; 60 fps at 1440×900. |
| 18 | decor | Neon pink/blue clashed with the gold HUD behind the scoreboard. | **Fixed**: gold neon with crimson underline, opaque navy scoreboard plate. |
| 19 | decor | Taps were thin brass sticks, flat brick and wood. | **Fixed**: flanged font, frosted T-bar, lathe handles with enamel badges, curved spouts, grilled drip trays; chipped, mottled brick with recessed joints and soot; pores and plank sheen on wood. |

Fixed: a glass still in hand when the next glass is served now settles back onto its table spot over 0.22 s instead of hanging in the air.

## Pass 3 (2026-10-28, grip and drink contact)

| # | Where | Bug | Status |
|---|---|---|---|
| 20 | drinking, every format | The hand was open beside the glass: the wrist sat 4 cm behind the glass axis but the knuckle line is 11.8 cm down the hand, so the fingers started past the front wall and curled round air. | **Fixed**: `_gripOff` puts the wrist 10.4 cm behind the axis (palm on the side wall just short of the knuckles), curl `_gripCurl` = 1/(r + 1.1 cm) wraps the front wall. The same offset drives the IK target and `_glassFromHand`. |
| 21 | drinking | Head back and mouth open while the glass still hung 10–20 cm in front of the face (head and glass both followed `s.drink` linearly). | **Fixed**: one drink progress: the glass leads (gk = 1-(1-d)^2), the head and spine lag (hk = d^2), the glass tilt follows (tilt·d). The rim target is the new `lipAnchor` (lower lip), read after the spine/neck/head turns. After the IK, the miss between the wanted and the held rim is fed back into the wrist target (up to 3 re-solves). Anything left at the lip (arm at full stretch) is closed by turning the neck toward the rim (≤0.3 rad). Rim-to-lip at the peak ≤ 2 mm for demi, pinte, girafe and shots, both drinkers. |
| 22 | drinking | The free hand hung open by the glass. | **Fixed**: on the hip while the other hand has the glass (gestures blend over it); the girafe's base is steadied by the free hand once it is off the table. |

`tools/qa/pub.js` now skips the boot intro (it covered every capture).

## Remaining / out of scope

- **Faces / skin read plastic** — owned by the athlete3d.js helper (not touched here).
- Shots: the small glass is drunk with the whole hand in front of the face; reads as a shot but hides the face for ~0.3 s.
- Hands have no shadow-pass curl (the depth material is athlete3d.js's): finger shadows are those of the flat hand — invisible at play distance.
- The drinkers' hold hand is always the inner one (his left for player 1, right for the opponent); no hand swap.
- The loser in a round-result two-shot is partly behind the result panel (by design: the winner is the subject).
- `?2d` fallback unchanged (`after-flat-drink.jpg`).

## Research notes (what the fix follows)

- Two-bone IK with a pole vector: elbow on the plane of the target and a hint direction; the pole is a direction in the body frame,
  blended with the action (elbow down at the table, out and up when chugging), so it never flips
  ([Maya pole vector](https://download.autodesk.com/us/Maya/2009help/files/Glossary_P_pole_vector.htm)).
- Wrist alignment to a held object: drive the hand from the object's grip frame, then derive the object from the solved hand so they can't
  drift apart; distribute forearm twist instead of twisting the wrist alone — the "candy-wrapper" problem
  ([Autodesk forum](https://forums.autodesk.com/t5/motionbuilder-forum/hand-twisted-like-candy-wrapper-even-with-twist-joints-in-hik/m-p/13681908),
  [UE two-bone IK twist](https://forums.unrealengine.com/t/two-bone-ik-is-twisting-the-middle-joint/211287)).
- Grip poses: curl as a per-finger angle toward the palm blended from relaxed to object-specific by a weight
  ([HurricaneVR poser](https://cloudwalker2020.github.io/HurricaneVR-Docs/manual/hand_posing.html),
  [FBG curl shape](https://makatopia.github.io/FBG_Documentation/pose/hands/)); without finger bones the same curl is done as an arc bend in the vertex shader.
- Secondary motion: breathing on the spine, damped/speed-capped reaches (no snaps), head pitch into the glass, look turns spread over spine/neck/head.
- Camera staging for bar duels: two-shot during the duel, push-in on the moment, result shots that keep both players whole and the UI over the
  torsos, never a half body at the frame edge.
