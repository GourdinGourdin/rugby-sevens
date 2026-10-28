# Match animation audit (2026-10-28)

Method: AI v AI matches in `tools/lab/match.html` (real GPU, headed Chromium), a side-on 24° debug camera locked on the
player involved in each engine event, 6-frame strips (`before-*.jpg` in this folder). Numbers from a motion probe over
60 s of play: feet "planted" (ankle < 13 cm) sliding speed, per-bone angular speed spikes, frame time.

Status: **FIXED** / **IMPROVED** (better, not perfect) / **OPEN**.

## Locomotion
| # | Bug | Evidence | Status |
|---|---|---|---|
| L1 | Feet skate: the Quaternius jog clip's stance foot moves at ~5.9 m/s (model) but was played as a 3.6 m/s gait, the sprint as 7.0 vs ~7.9, the walk 1.35 vs ~0.9 — planted feet slide ~1.5 m/s on average | probe: `footSlip 1.47` | |
| L2 | The jog is a bounding, stylised run (15 % ground contact, arms pumping high) — reads as "game-y" next to broadcast rugby | `before-clips-loco-compare.jpg` (bottom row) | |

## Contact
| # | Bug | Evidence | Status |
|---|---|---|---|
| C1 | Tackle reads as two men pushing a wall: tackler and carrier both play `Push_Loop` upright, the tackler never wraps, the carrier never drives low or protects the ball | `before-tackle.jpg` | |
| C2 | Tackled / downed players lie in the `Swim` "superman" pose (arms stretched ahead), not on their side/front with the ball placed back | `before-ruck.jpg`, `before-offload-fall.jpg` | |
| C3 | Two downed players occupy the same spot and interpenetrate (tackler and carrier lie inside each other) | `before-ruck.jpg`, `before-fulltime.jpg` | |
| C4 | Ruck: arriving players stand upright doing `Push_Loop` in the air instead of binding low over the ball | `before-ruck.jpg`, `before-jackal.jpg` | |
| C5 | Jackal plays `Fixing_Kneeling` (a mechanic's kneel), not feet-planted hips-low hands-on-ball | `before-jackal.jpg` | |
| C6 | Dive tackle / score dive: the `Swim` clip with an arc offset — no take-off, no reach, no landing; arms flap | `before-dive-tackle.jpg` | |
| C7 | Getting up snaps through a `Roll`/`Crouch` loop at speed 1.3–1.35 (a pop after every tackle) | probe: `down` p99 35 rad/s | |

## Set pieces
| # | Bug | Evidence | Status |
|---|---|---|---|
| S1 | Scrum: packs crouch (`Crouch_Fwd_Loop`, a sneak walk) a metre apart, never bound to each other, arms hanging | `before-scrum.jpg` | |
| S2 | Lineout thrower uses the pass pose at shoulder height, no two-handed overhead throw | `before-lineout.jpg` | |
| S3 | Lineout lifters play a frozen `Jump_Start` frame; jumper plays `Jump_Loop` (a skipping jump) | — | |

## Ball skills
| # | Bug | Evidence | Status |
|---|---|---|---|
| B1 | Kick-off: kicker stands idle beside a ball lying on the halfway line; the ball launches from the turf by itself (no drop kick) | `before-kickoff.jpg` | |
| B2 | Punts / grubbers / chips: a 0.45 s procedural thigh swing on top of the run; no plant, no follow-through, ball never dropped from the hands | `before-punt.jpg` | |
| B3 | Conversion (drop kick): the kicker stands holding the ball with the kicking leg cocked back for the whole aim phase (looks like a stork) | `before-conversion.jpg` | |
| B4 | Pass: the gun-aim layer + spine twist; arms don't swing through to the receiver | `before-pass.jpg` | |
| B5 | Hand-off: a frozen spell-cast frame | `before-fend.jpg` | |

## Try, half time, full time
| # | Bug | Evidence | Status |
|---|---|---|---|
| T1 | Try scorer lies flat in the Swim pose for ~1.5 s, then pops upright; the ball is left on the turf as he gets up | `before-try.jpg` | |
| T2 | Team-mates' celebration is `Dance_Loop` (a club dance) | `before-try.jpg` | |
| T3 | Full time: players who were down when the siren went lie on the turf forever (engine freezes `p.down` after full time); nobody reacts to the result | `before-fulltime.jpg` | |

## Walk-out
| # | Bug | Evidence | Status |
|---|---|---|---|
| W1 | The halfway flag post (x 60, 2 m outside the far touchline) stands inside the inflatable tunnel | `before-walkout.jpg` frames 1–3 | |
| W2 | A photographer (baked pitch-side person, crouched) sits inside the tunnel mouth — the "player stuck in a crouch" | `before-walkout.jpg` frames 1–2 | |

## Smoothness
| # | Bug | Evidence | Status |
|---|---|---|---|
| M1 | Joint angular-speed spikes > 25 rad/s (visible pops): 190 per minute of play; worst in `drive` (54 rad/s p99), `jackal` 39, `down` 35 | probe | |
