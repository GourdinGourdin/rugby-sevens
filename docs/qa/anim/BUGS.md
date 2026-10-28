# Match animation audit (2026-10-28)

Method: AI v AI matches in `tools/lab/match.html` (real GPU, headed Chromium), a side-on 24° debug camera locked on the
player involved in each engine event, 6-frame strips (`before-*.jpg` in this folder). Numbers from a motion probe over
60 s of play: feet "planted" (ankle < 13 cm) sliding speed, per-bone angular speed spikes, frame time.

Status: **FIXED** / **IMPROVED** (better, not perfect) / **OPEN**.

## Locomotion
| # | Bug | Evidence | Status |
|---|---|---|---|
| L1 | Feet skate: the Quaternius jog clip's stance foot moves at ~5.9 m/s (model) but was played as a 3.6 m/s gait, the sprint as 7.0 vs ~7.9, the walk 1.35 vs ~0.9 — planted feet slide ~1.5 m/s on average | probe: `footSlip 1.47` | **IMPROVED** — CMU gaits with measured speeds (walk 1.32 / jog 3.28 / run 7.24); slip metric 1.47 → 1.08 (residual = blending between gaits; no foot-lock IK yet) |
| L2 | The jog is a bounding, stylised run (15 % ground contact, arms pumping high) — reads as "game-y" next to broadcast rugby | `before-clips-loco-compare.jpg` (bottom row) | **FIXED** — real CMU walk/jog/run cycles (`after-clips-loco.jpg`) |

## Contact
| # | Bug | Evidence | Status |
|---|---|---|---|
| C1 | Tackle reads as two men pushing a wall: tackler and carrier both play `Push_Loop` upright, the tackler never wraps, the carrier never drives low or protects the ball | `before-tackle.jpg` | **FIXED** — `K_TackleWrap` (low wrap, head to the side) + `K_Drive` (carrier low, ball locked) (`after-tackle.jpg`) |
| C2 | Tackled / downed players lie in the `Swim` "superman" pose (arms stretched ahead), not on their side/front with the ball placed back | `before-ruck.jpg`, `before-offload-fall.jpg` | **FIXED** — `K_FallFwd` → `K_Prone` (ball presented back), `K_TackleGround` for the tackler (`after-ruck.jpg`) |
| C3 | Two downed players occupy the same spot and interpenetrate (tackler and carrier lie inside each other) | `before-ruck.jpg`, `before-fulltime.jpg` | **IMPROVED** — downed players are eased apart sideways (render only); rare overlap with 3+ bodies in one spot |
| C4 | Ruck: arriving players stand upright doing `Push_Loop` in the air instead of binding low over the ball | `before-ruck.jpg`, `before-jackal.jpg` | **FIXED** — `K_Ruck` bind, back flat, reaching onto the ruck |
| C5 | Jackal plays `Fixing_Kneeling` (a mechanic's kneel), not feet-planted hips-low hands-on-ball | `before-jackal.jpg` | **FIXED** — `K_Jackal`: feet wide, hips low, hands on the ball |
| C6 | Dive tackle / score dive: the `Swim` clip with an arc offset — no take-off, no reach, no landing; arms flap | `before-dive-tackle.jpg` | **FIXED** — `K_Dive` / `K_DiveTackle`: take-off, flight at full stretch, chest landing (`after-dive.jpg`) |
| C7 | Getting up snaps through a `Roll`/`Crouch` loop at speed 1.3–1.35 (a pop after every tackle) | probe: `down` p99 35 rad/s | **FIXED** — CMU get-up from the front (`M_GetUp`) replaces the crouch loop |

## Set pieces
| # | Bug | Evidence | Status |
|---|---|---|---|
| S1 | Scrum: packs crouch (`Crouch_Fwd_Loop`, a sneak walk) a metre apart, never bound to each other, arms hanging | `before-scrum.jpg` | **FIXED** — `K_Scrum`: bound packs, heads interlocked (`after-scrum.jpg`) |
| S2 | Lineout thrower uses the pass pose at shoulder height, no two-handed overhead throw | `before-lineout.jpg` | **FIXED** — `K_LoThrow`: ball behind the head, two-handed throw, follow-through (`after-lineout.jpg`) |
| S3 | Lineout lifters play a frozen `Jump_Start` frame; jumper plays `Jump_Loop` (a skipping jump) | — | **FIXED** — `K_LoJump` (arms straight up), `K_LoLift` (lifters turn to the jumper and close in) |

## Ball skills
| # | Bug | Evidence | Status |
|---|---|---|---|
| B1 | Kick-off: kicker stands idle beside a ball lying on the halfway line; the ball launches from the turf by itself (no drop kick) | `before-kickoff.jpg` | **FIXED** — the kick-off taker holds the ball (`K_KickHold`) and strikes it with the CMU kick (`after-kickoff.jpg`) |
| B2 | Punts / grubbers / chips: a 0.45 s procedural thigh swing on top of the run; no plant, no follow-through, ball never dropped from the hands | `before-punt.jpg` | **FIXED** — every kick (punt, grubber, chip, box, drop goal, touch) plays the CMU approach/plant/swing/follow-through (`after-punt.jpg`) |
| B3 | Conversion (drop kick): the kicker stands holding the ball with the kicking leg cocked back for the whole aim phase (looks like a stork) | `before-conversion.jpg` | **FIXED** — aim phase = ball held out at the waist; the strike plays the kick clip (`after-conversion.jpg`) |
| B4 | Pass: the gun-aim layer + spine twist; arms don't swing through to the receiver | `before-pass.jpg` | **IMPROVED** — `K_PassL/R` two-handed swing across the body; the hands trail the released ball by ~0.05 s |
| B5 | Hand-off: a frozen spell-cast frame | `before-fend.jpg` | **FIXED** — `K_Fend`: stiff arm locked out, ball anchored in the right hand |

## Try, half time, full time
| # | Bug | Evidence | Status |
|---|---|---|---|
| T1 | Try scorer lies flat in the Swim pose for ~1.5 s, then pops upright; the ball is left on the turf as he gets up | `before-try.jpg` | **FIXED** — the scorer goes down at full stretch (`K_Dive` landing), ball pinned under his hands, then pops up (`after-try.jpg`) |
| T2 | Team-mates' celebration is `Dance_Loop` (a club dance) | `before-try.jpg` | **FIXED** — `K_Cheer` arms-up celebration; opponents stand hands on hips (`K_Dejected`) |
| T3 | Full time: players who were down when the siren went lie on the turf forever (engine freezes `p.down` after full time); nobody reacts to the result | `before-fulltime.jpg` | **FIXED** — at full/half time downed players get up; winners cheer, losers hands on hips (`after-fulltime.jpg`) |

## Walk-out
| # | Bug | Evidence | Status |
|---|---|---|---|
| W1 | The halfway flag post (x 60, 2 m outside the far touchline) stands inside the inflatable tunnel | `before-walkout.jpg` frames 1–3 | **FIXED** — the halfway flag on the tunnel side is hidden during the walk-out (`after-walkout.jpg`) |
| W2 | A photographer (baked pitch-side person, crouched) sits inside the tunnel mouth — the "player stuck in a crouch" | `before-walkout.jpg` frames 1–2 | **FIXED** — photographers are never placed within 5.5 m of the tunnel mouth |

## Smoothness
| # | Bug | Evidence | Status |
|---|---|---|---|
| M1 | Joint angular-speed spikes > 25 rad/s (visible pops): 190 per minute of play; worst in `drive` (54 rad/s p99), `jackal` 39, `down` 35 | probe | **IMPROVED** — spikes > 25 rad/s 190 → 81 per minute of play; remaining: the hand-off layer snap and a few mode flips |

## Kit clash (reported by the coordinator)
| K1 | Toulouse v Lyon: both sides in red. `awayKit` (main.js) picked a white change strip, but returned `Object.assign({}, away)`, which copied the renderers' cached `_kit` (derived from the home strip the first time Lyon was drawn) | **FIXED** — the copy resets `_kit: null` |

## Numbers (AI v AI, 60 s, seed 1, real GPU, 1280×720)
| | before | after |
|---|---|---|
| planted-foot slip (m/s, ankle < 13 cm) | 1.47 | 1.08 |
| joint angular speed p50 / p99 (rad/s) | 8.3 / 21.2 | 6.7 / 16.0 |
| spikes > 25 rad/s per minute (14 players) | 190 | 81 |
| tackle carrier (`drive`) p99 | 54.9 | 31.1 |
