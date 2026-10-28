// Key-framed rugby clips that no free mocap library has (tackle wrap, ruck/scrum binds, lineout, ground poses,
// dives, passes, celebrations). Each key is a POSE solved on the 23-bone skeleton: body placement, spine/head
// angles, then two-bone IK for the arms and legs onto targets; keys are blended with eased slerp at 30 fps.
//
// Spaces: character space is the clip space (y up, +z forward, +x the player's left, turf at y = 0).
//   body: { pos: [x, y, z] hips joint, rot: [pitch, yaw, roll] }  pitch > 0 tips the body forward (prone = PI/2)
//   spine: [pitch, yaw, roll] spread over the three spine bones (pitch > 0 = bend forward), head: [pitch, yaw, roll]
//   L / R (arms): { at: [x, y, z], pole: [x, y, z], space: 'chest' | 'world' }  'chest' = from the chest joint, in
//     the chest's own upright frame (follows the spine) — use it for anything carried over locomotion
//   FL / FR (legs): { at: [x, y, z] ankle in character space, pole: knee direction, toe: foot direction }
'use strict';
exports.build = function (B) {
  const { T, D, TB, TI, REST, packClip } = B;
  const childOf = {}; D.parent.forEach((p, i) => { if (p >= 0 && !(p in childOf)) childOf[p] = i; });
  const restLocal = TB.map((n, i) => new T.Quaternion().fromArray(D.rest[i][1]));
  const off = TB.map((n, i) => new T.Vector3().fromArray(D.rest[i][0]));
  const V = (a) => new T.Vector3(a[0], a[1], a[2]);
  const SPINE = [['spine_001', 0.3], ['spine_002', 0.35], ['spine_003', 0.35]];

  function solve(k) {
    const L = restLocal.map((q) => q.clone());
    const hipsP = V((k.body && k.body.pos) || [0, REST.P[TI.hips].y, REST.P[TI.hips].z]);
    const W = [], P = [];
    const fk = () => TB.forEach((n, i) => {
      const pi = D.parent[i];
      if (pi < 0) { W[i] = L[i].clone(); P[i] = new T.Vector3(); return; }
      W[i] = W[pi].clone().multiply(L[i]);
      P[i] = n === 'hips' ? hipsP.clone() : off[i].clone().applyQuaternion(W[pi]).add(P[pi]);
    });
    fk();
    const r = (k.body && k.body.rot) || [0, 0, 0];
    const Qb = new T.Quaternion().setFromEuler(new T.Euler(r[0], r[1], r[2], 'YXZ'));
    const bx = new T.Vector3(1, 0, 0).applyQuaternion(Qb), by = new T.Vector3(0, 1, 0).applyQuaternion(Qb), bz = new T.Vector3(0, 0, 1).applyQuaternion(Qb);
    // hips: body orientation
    L[TI.hips] = W[0].clone().invert().multiply(Qb.clone().multiply(REST.W[TI.hips]));
    fk();
    const turn = (i, axis, ang) => {
      if (!ang) return;
      const pq = W[D.parent[i]], R = new T.Quaternion().setFromAxisAngle(axis.clone().normalize(), ang);
      L[i].premultiply(pq.clone().invert().multiply(R).multiply(pq)); fk();
    };
    const sp = k.spine || [0, 0, 0];
    for (const [n, s] of SPINE) { turn(TI[n], bx, sp[0] * s); turn(TI[n], by, sp[1] * s); turn(TI[n], bz, sp[2] * s); }
    const hd = k.head || [0, 0, 0];
    // the head frame follows the chest
    const Qc = () => W[TI.spine_003].clone().multiply(REST.W[TI.spine_003].clone().invert());
    for (const [n, s] of [['neck', 0.4], ['head', 0.6]]) { const q = Qc(); turn(TI[n], new T.Vector3(1, 0, 0).applyQuaternion(q), hd[0] * s); turn(TI[n], new T.Vector3(0, 1, 0).applyQuaternion(q), hd[1] * s); turn(TI[n], new T.Vector3(0, 0, 1).applyQuaternion(q), (hd[2] || 0) * s); }
    const setDir = (i, d) => {
      const c = childOf[i]; if (c == null || d.lengthSq() < 1e-10) return;
      const a = off[c].clone().normalize().applyQuaternion(W[i]);
      const q = new T.Quaternion().setFromUnitVectors(a, d.clone().normalize()).multiply(W[i]);
      L[i] = W[D.parent[i]].clone().invert().multiply(q); fk();
    };
    const limb = (a, b, c, tgt, pole, endDir) => {
      const S = P[a], L1 = off[b].length(), L2 = off[c].length(), reach = (L1 + L2) * 0.999;
      const Tg = tgt.clone(); if (Tg.distanceTo(S) > reach) Tg.sub(S).setLength(reach).add(S);
      const f = Tg.clone().sub(S), Ln = Math.max(1e-4, f.length()); f.normalize();
      const m = pole.clone().addScaledVector(f, -pole.dot(f)); if (m.lengthSq() < 1e-8) m.set(0, 0, 1).addScaledVector(f, -f.z); m.normalize();
      const x = (Ln * Ln + L1 * L1 - L2 * L2) / (2 * Ln), h = Math.sqrt(Math.max(0, L1 * L1 - x * x));
      const E = S.clone().addScaledVector(f, x).addScaledVector(m, h);
      setDir(a, E.clone().sub(S)); setDir(b, Tg.clone().sub(P[b]));
      if (endDir) setDir(c, endDir.clone());
    };
    const chestPt = (v) => V(v).applyQuaternion(Qc()).add(P[TI.spine_003]);
    const chestDir = (v) => V(v).applyQuaternion(Qc());
    for (const s of ['L', 'R']) {
      const a = k[s]; if (!a) continue;
      const sp2 = a.space || 'chest';
      const tgt = sp2 === 'world' ? V(a.at) : chestPt(a.at);
      const pole = a.pole ? (sp2 === 'world' ? V(a.pole) : chestDir(a.pole)) : chestDir([s === 'L' ? 0.4 : -0.4, -0.6, -0.5]);
      const hand = a.hand ? (sp2 === 'world' ? V(a.hand) : chestDir(a.hand)) : null;
      limb(TI['upper_arm_' + s], TI['forearm_' + s], TI['hand_' + s], tgt, pole, hand);
    }
    for (const s of ['L', 'R']) {
      const g = k['F' + s]; if (!g) continue;
      const pole = g.pole ? V(g.pole) : bz.clone();
      limb(TI['thigh_' + s], TI['shin_' + s], TI['foot_' + s], V(g.at), pole, null);
      setDir(TI['foot_' + s], g.toe ? V(g.toe) : new T.Vector3(bz.x, 0, bz.z).normalize().add(new T.Vector3(0, -0.45, 0)));
    }
    return { L, hips: hipsP };
  }

  const ease = (u) => u * u * (3 - 2 * u);
  function clip(name, keys, o = {}) {
    const fps = o.fps || 30, poses = keys.map((k) => ({ t: k.t, p: solve(k) }));
    const dur = keys[keys.length - 1].t, n = Math.round(dur * fps) + 1, frames = [];
    for (let f = 0; f < n; f++) {
      const t = (f / (n - 1)) * dur;
      let j = 0; while (j < poses.length - 2 && t > poses[j + 1].t) j++;
      const A = poses[j], Bk = poses[Math.min(j + 1, poses.length - 1)];
      const u = Bk.t > A.t ? ease(Math.min(1, Math.max(0, (t - A.t) / (Bk.t - A.t)))) : 0;
      frames.push({ L: A.p.L.map((q, i) => q.clone().slerp(Bk.p.L[i], u)), hips: A.p.hips.clone().lerp(Bk.p.hips, u) });
    }
    return packClip(name, frames, fps, { src: 'key-framed' });
  }
  // a pose held as a 1 s loop with a slow breathing/drive sway between two keys
  const hold = (name, a, b, period = 1.2) => clip(name, [Object.assign({ t: 0 }, a), Object.assign({ t: period / 2 }, b || a), Object.assign({ t: period }, a)], { fps: 15 });
  const mix = (a, b) => JSON.parse(JSON.stringify(Object.assign({}, a, b)));

  const H = REST.P[TI.hips].y; // ~1.0
  const out = {};
  // ---- standing references ----
  const stand = { body: { pos: [0, H - 0.02, 0] }, FL: { at: [0.13, 0.08, 0.02] }, FR: { at: [-0.13, 0.08, -0.02] }, L: { at: [0.24, -0.62, 0.02] }, R: { at: [-0.24, -0.62, 0.02] } };

  // ---- the tackle ----
  // tackler: shoulder into the hips, head to the side, arms locked round the thighs, legs driving
  const wrapA = { body: { pos: [0, 0.74, -0.05], rot: [0.95, 0, 0] }, spine: [0.25, 0, 0], head: [-0.55, 0.45, 0],
    L: { at: [-0.02, 0.62, 0.62], space: 'world', pole: [0.6, 0.3, -0.2] }, R: { at: [0.06, 0.58, 0.6], space: 'world', pole: [-0.6, 0.3, -0.2] },
    FL: { at: [0.2, 0.09, -0.25] }, FR: { at: [-0.18, 0.12, -0.75], toe: [0, -0.9, 0.4] } };
  const wrapB = mix(wrapA, { body: { pos: [0, 0.72, -0.02], rot: [1.0, 0, 0] }, FL: { at: [0.2, 0.12, -0.7], toe: [0, -0.9, 0.4] }, FR: { at: [-0.18, 0.09, -0.3] } });
  out.K_TackleWrap = hold('K_TackleWrap', wrapA, wrapB, 0.7);
  // carrier in contact: low, leaning into it, ball locked in both arms, short driving steps
  const driveA = { body: { pos: [0, 0.8, -0.05], rot: [0.6, 0, 0] }, spine: [0.25, 0, 0], head: [-0.35, 0, 0],
    L: { at: [0.05, -0.25, 0.3], pole: [0.6, -0.4, -0.3] }, R: { at: [-0.1, -0.22, 0.28], pole: [-0.6, -0.4, -0.3] },
    FL: { at: [0.17, 0.09, 0.05] }, FR: { at: [-0.17, 0.13, -0.6], toe: [0, -0.8, 0.5] } };
  const driveB = mix(driveA, { body: { pos: [0, 0.79, -0.02], rot: [0.62, 0, 0] }, FL: { at: [0.17, 0.13, -0.6], toe: [0, -0.8, 0.5] }, FR: { at: [-0.17, 0.09, 0.05] } });
  out.K_Drive = hold('K_Drive', driveA, driveB, 0.6);

  // ---- going to ground ----
  // prone, ball presented back toward his own side (the hands at the right hip), head up
  const prone = { body: { pos: [0, 0.2, 0.55], rot: [1.5, 0, 0.12] }, spine: [-0.1, 0, 0], head: [-0.7, 0.3, 0],
    L: { at: [-0.12, 0.12, 0.25], space: 'world', pole: [0.5, 1, 0] }, R: { at: [-0.32, 0.1, 0.18], space: 'world', pole: [-0.6, 1, 0] },
    FL: { at: [0.18, 0.12, -0.42], pole: [0, -1, 0], toe: [0, -1, -0.3] }, FR: { at: [-0.12, 0.1, -0.45], pole: [0, -1, 0], toe: [0, -1, -0.3] } };
  out.K_Prone = hold('K_Prone', prone, mix(prone, { spine: [-0.05, 0, 0], head: [-0.6, 0.35, 0] }), 2.0);
  // tackled forward: knees buckle, the body pitches over the ball and lands on the chest, then the ball is placed back
  const run = { body: { pos: [0, 0.95, 0], rot: [0.3, 0, 0] }, spine: [0.1, 0, 0], L: { at: [0.06, -0.3, 0.3] }, R: { at: [-0.1, -0.28, 0.28] }, FL: { at: [0.15, 0.1, 0.25] }, FR: { at: [-0.15, 0.25, -0.45], toe: [0, -0.7, 0.5] } };
  const knees = { body: { pos: [0, 0.62, 0.25], rot: [0.85, 0, 0.05] }, spine: [0.2, 0, 0], head: [-0.3, 0, 0], L: { at: [0.06, -0.3, 0.3] }, R: { at: [-0.1, -0.28, 0.3] }, FL: { at: [0.16, 0.12, -0.15], pole: [0, -0.3, 1] }, FR: { at: [-0.16, 0.12, -0.45], pole: [0, -0.6, 1] } };
  const chest = { body: { pos: [0, 0.28, 0.5], rot: [1.42, 0, 0.1] }, spine: [0, 0, 0], head: [-0.6, 0.2, 0], L: { at: [0.05, 0.1, 0.75], space: 'world', pole: [0.5, 1, 0] }, R: { at: [-0.12, 0.1, 0.75], space: 'world', pole: [-0.5, 1, 0] },
    FL: { at: [0.18, 0.15, -0.4], pole: [0, -1, 0.2], toe: [0, -1, -0.3] }, FR: { at: [-0.14, 0.18, -0.45], pole: [0, -1, 0.2], toe: [0, -1, -0.3] } };
  out.K_FallFwd = clip('K_FallFwd', [Object.assign({ t: 0 }, run), Object.assign({ t: 0.2 }, knees), Object.assign({ t: 0.42 }, chest), Object.assign({ t: 0.75 }, prone)]);
  // the tackler on the turf after the tackle: on his front, still holding the legs
  const tGround = { body: { pos: [0, 0.22, 0.45], rot: [1.45, 0.1, -0.2] }, spine: [0.05, 0, 0], head: [-0.75, -0.25, 0],
    L: { at: [0.1, 0.22, 1.0], space: 'world', pole: [0.5, 1, 0] }, R: { at: [-0.15, 0.2, 0.95], space: 'world', pole: [-0.5, 1, 0] },
    FL: { at: [0.25, 0.12, -0.45], pole: [0.3, -1, 0], toe: [0, -1, -0.3] }, FR: { at: [-0.1, 0.1, -0.5], pole: [0, -1, 0], toe: [0, -1, -0.3] } };
  out.K_TackleGround = clip('K_TackleGround', [Object.assign({ t: 0 }, wrapA), Object.assign({ t: 0.35 }, tGround), Object.assign({ t: 1.4 }, mix(tGround, { head: [-0.7, -0.15, 0] }))]);

  // ---- dives: take-off, flight at full stretch, landing on the chest ----
  const take = { body: { pos: [0, 0.85, 0.1], rot: [0.75, 0, 0] }, spine: [0.1, 0, 0], head: [-0.6, 0, 0], L: { at: [0.12, -0.1, 0.45] }, R: { at: [-0.12, -0.1, 0.45] }, FL: { at: [0.15, 0.1, -0.2] }, FR: { at: [-0.15, 0.3, -0.7], toe: [0, -0.5, -0.8] } };
  const fly = { body: { pos: [0, 0.7, 0.4], rot: [1.45, 0, 0] }, spine: [-0.15, 0, 0], head: [-0.8, 0, 0], L: { at: [0.16, 0.72, 1.25], space: 'world', pole: [0.5, 0.5, -0.5] }, R: { at: [-0.16, 0.72, 1.25], space: 'world', pole: [-0.5, 0.5, -0.5] },
    FL: { at: [0.15, 0.55, -0.55], pole: [0, -1, 0], toe: [0, -0.2, -1] }, FR: { at: [-0.15, 0.62, -0.5], pole: [0, -1, 0.2], toe: [0, -0.2, -1] } };
  const land = { body: { pos: [0, 0.22, 0.55], rot: [1.52, 0, 0] }, spine: [-0.2, 0, 0], head: [-0.75, 0, 0], L: { at: [0.13, 0.1, 1.8], space: 'world', pole: [0.5, 1, 0] }, R: { at: [-0.13, 0.1, 1.8], space: 'world', pole: [-0.5, 1, 0] },
    FL: { at: [0.17, 0.12, -0.42], pole: [0, -1, 0], toe: [0, -1, -0.3] }, FR: { at: [-0.13, 0.12, -0.45], pole: [0, -1, 0], toe: [0, -1, -0.3] } };
  out.K_Dive = clip('K_Dive', [Object.assign({ t: 0 }, run), Object.assign({ t: 0.1 }, take), Object.assign({ t: 0.28 }, fly), Object.assign({ t: 0.48 }, land), Object.assign({ t: 1.2 }, mix(land, { head: [-0.6, 0.25, 0] }))]);
  // dive tackle: the same flight, arms closing round the legs at the end
  const flyT = mix(fly, { L: { at: [0.02, 0.5, 1.2], space: 'world', pole: [0.6, 0.6, -0.3] }, R: { at: [-0.02, 0.48, 1.18], space: 'world', pole: [-0.6, 0.6, -0.3] } });
  const landT = mix(land, { L: { at: [-0.05, 0.25, 1.1], space: 'world', pole: [0.6, 1, 0] }, R: { at: [0.05, 0.22, 1.08], space: 'world', pole: [-0.6, 1, 0] } });
  out.K_DiveTackle = clip('K_DiveTackle', [Object.assign({ t: 0 }, run), Object.assign({ t: 0.1 }, take), Object.assign({ t: 0.26 }, flyT), Object.assign({ t: 0.46 }, landT), Object.assign({ t: 1.2 }, landT)]);

  // ---- breakdown ----
  const bind = { body: { pos: [0, 0.82, -0.12], rot: [1.15, 0, 0] }, spine: [0.15, 0, 0], head: [-0.75, 0, 0],
    L: { at: [0.36, 0.72, 1.02], space: 'world', pole: [0.6, -0.5, -0.2] }, R: { at: [-0.34, 0.7, 1.0], space: 'world', pole: [-0.6, -0.5, -0.2] },
    FL: { at: [0.24, 0.1, -0.35] }, FR: { at: [-0.24, 0.13, -0.75], toe: [0, -0.8, 0.5] } };
  out.K_Ruck = hold('K_Ruck', bind, mix(bind, { body: { pos: [0, 0.8, -0.08], rot: [1.18, 0, 0] }, FL: { at: [0.24, 0.13, -0.72], toe: [0, -0.8, 0.5] }, FR: { at: [-0.24, 0.1, -0.38] } }), 0.9);
  // jackal: feet wide and planted, hips low, hands on the ball, chest over it
  const jack = { body: { pos: [0, 0.58, -0.15], rot: [1.05, 0, 0] }, spine: [0.4, 0, 0], head: [-0.6, 0, 0],
    L: { at: [0.11, 0.12, 0.42], space: 'world', pole: [0.5, 0, -0.5] }, R: { at: [-0.11, 0.12, 0.42], space: 'world', pole: [-0.5, 0, -0.5] },
    FL: { at: [0.32, 0.09, -0.2], pole: [0.4, 0, 1] }, FR: { at: [-0.32, 0.09, -0.25], pole: [-0.4, 0, 1] } };
  out.K_Jackal = hold('K_Jackal', jack, mix(jack, { body: { pos: [0, 0.7, -0.18], rot: [0.95, 0.08, 0] }, L: { at: [0.12, 0.2, 0.4], space: 'world', pole: [0.5, 0, -0.5] }, R: { at: [-0.1, 0.16, 0.42], space: 'world', pole: [-0.5, 0, -0.5] } }), 0.5);
  // scrum: back flat, knees bent, binding onto the men beside him, head up
  const scrum = { body: { pos: [0, 0.72, -0.2], rot: [1.42, 0, 0] }, spine: [0.05, 0, 0], head: [-1.0, 0, 0],
    L: { at: [0.55, 0.7, 0.32], space: 'world', pole: [0.3, -1, -0.3] }, R: { at: [-0.55, 0.7, 0.32], space: 'world', pole: [-0.3, -1, -0.3] },
    FL: { at: [0.27, 0.1, -0.75], toe: [0, -0.8, 0.5] }, FR: { at: [-0.27, 0.12, -0.85], toe: [0, -0.8, 0.5] } };
  out.K_Scrum = hold('K_Scrum', scrum, mix(scrum, { body: { pos: [0, 0.71, -0.16], rot: [1.44, 0, 0] } }), 0.8);

  // ---- lineout ----
  const throwA = { body: { pos: [0, H - 0.03, 0], rot: [-0.12, 0, 0] }, spine: [-0.25, 0, 0], head: [-0.15, 0, 0],
    L: { at: [0.08, 0.58, -0.12], pole: [0.8, 0, -0.4], hand: [0, 0.6, 1] }, R: { at: [-0.08, 0.58, -0.14], pole: [-0.8, 0, -0.4], hand: [0, 0.6, 1] },
    FL: { at: [0.14, 0.08, 0.2] }, FR: { at: [-0.14, 0.08, -0.3] } };
  const throwB = mix(throwA, { body: { pos: [0, H - 0.04, 0.05], rot: [0.15, 0, 0] }, spine: [0.2, 0, 0], L: { at: [0.1, 0.45, 0.52], pole: [0.8, -0.3, -0.2], hand: [0, 0.2, 1] }, R: { at: [-0.1, 0.45, 0.5], pole: [-0.8, -0.3, -0.2], hand: [0, 0.2, 1] } });
  const throwC = mix(throwB, { L: { at: [0.16, 0.0, 0.55], pole: [0.8, -0.6, 0] }, R: { at: [-0.16, 0.0, 0.55], pole: [-0.8, -0.6, 0] } });
  out.K_LoThrow = clip('K_LoThrow', [Object.assign({ t: 0 }, throwA), Object.assign({ t: 0.45 }, throwA), Object.assign({ t: 0.62 }, throwB), Object.assign({ t: 1.1 }, throwC)]);
  // jumper: stretched tall, both arms straight up for the ball
  const jump = { body: { pos: [0, H, 0] }, spine: [-0.08, 0, 0], head: [-0.45, 0, 0], L: { at: [0.13, 0.82, 0.12], pole: [1, 0, -0.3], hand: [0, 1, 0.1] }, R: { at: [-0.13, 0.82, 0.12], pole: [-1, 0, -0.3], hand: [0, 1, 0.1] },
    FL: { at: [0.12, 0.02, 0.02], toe: [0, -1, 0.3] }, FR: { at: [-0.12, 0.04, -0.04], toe: [0, -1, 0.3] } };
  out.K_LoJump = hold('K_LoJump', jump, mix(jump, { head: [-0.55, 0.1, 0] }), 1.0);
  // lifter: braced squat, arms driving up under the jumper (who is in front of him)
  const lift = { body: { pos: [0, 0.88, -0.05], rot: [0.12, 0, 0] }, spine: [0.05, 0, 0], head: [-0.4, 0, 0], L: { at: [0.14, 0.42, 0.45], pole: [1, -0.3, -0.3] }, R: { at: [-0.14, 0.42, 0.45], pole: [-1, -0.3, -0.3] },
    FL: { at: [0.22, 0.09, 0.1] }, FR: { at: [-0.22, 0.09, -0.15] } };
  out.K_LoLift = hold('K_LoLift', lift, mix(lift, { body: { pos: [0, 0.93, 0], rot: [0.08, 0, 0] }, L: { at: [0.14, 0.5, 0.42], pole: [1, -0.3, -0.3] }, R: { at: [-0.14, 0.5, 0.42], pole: [-1, -0.3, -0.3] } }), 0.8);

  // ---- passing and catching (upper-body layers, keyed over a neutral stance) ----
  // pass to the left (+x): ball from the right hip swept across the body, released at chest height, fingers follow it
  const passKeys = (s) => {
    const k = (L, R, sp) => Object.assign({}, stand, { spine: sp, L: { at: [L[0] * s, L[1], L[2]], pole: [0.6 * s, -0.6, -0.4] }, R: { at: [R[0] * s, R[1], R[2]], pole: [-0.6 * s, -0.6, -0.4] } });
    return [
      Object.assign({ t: 0 }, k([0.0, -0.32, 0.28], [-0.2, -0.36, 0.22], [0.1, -0.35 * s, 0])),
      Object.assign({ t: 0.1 }, k([-0.08, -0.42, 0.22], [-0.3, -0.44, 0.12], [0.12, -0.6 * s, 0])),
      Object.assign({ t: 0.22 }, k([0.42, -0.16, 0.44], [0.22, -0.14, 0.5], [0.05, 0.35 * s, 0])),
      Object.assign({ t: 0.42 }, k([0.6, -0.1, 0.36], [0.36, -0.06, 0.48], [0.0, 0.5 * s, 0])),
    ];
  };
  out.K_PassL = clip('K_PassL', passKeys(1));
  out.K_PassR = clip('K_PassR', passKeys(-1));
  // catch: hands up in a W in front of the face, fingers spread to the ball
  const catchP = Object.assign({}, stand, { spine: [0.05, 0, 0], head: [0.1, 0, 0], L: { at: [0.12, -0.02, 0.42], pole: [0.6, -1, 0], hand: [0, 0.6, 1] }, R: { at: [-0.12, -0.02, 0.42], pole: [-0.6, -1, 0], hand: [0, 0.6, 1] } });
  out.K_Catch = hold('K_Catch', catchP, catchP, 1.0);
  // the ball held out in front at the waist before a drop kick / punt
  const holdP = Object.assign({}, stand, { spine: [0.12, 0, 0], head: [0.25, 0, 0], L: { at: [0.1, -0.38, 0.4], pole: [0.6, -0.6, -0.3] }, R: { at: [-0.1, -0.38, 0.4], pole: [-0.6, -0.6, -0.3] } });
  out.K_KickHold = hold('K_KickHold', holdP, holdP, 1.0);
  // hand-off: ball in the right arm, left arm locked out ahead at shoulder height, palm forward
  const fend = Object.assign({}, stand, { spine: [0.15, 0.15, 0], L: { at: [0.12, 0.05, 0.62], pole: [0.5, -1, 0], hand: [0, 0.8, 0.6] }, R: { at: [-0.22, -0.3, 0.2], pole: [-0.6, -0.6, -0.3] } });
  out.K_Fend = hold('K_Fend', fend, fend, 1.0);

  // ---- emotions ----
  const cheerA = Object.assign({}, stand, { spine: [-0.18, 0, 0], head: [-0.35, 0, 0], L: { at: [0.42, 0.62, 0.12], pole: [1, 0, -0.3], hand: [0.3, 1, 0] }, R: { at: [-0.42, 0.62, 0.12], pole: [-1, 0, -0.3], hand: [-0.3, 1, 0] } });
  const cheerB = mix(cheerA, { body: { pos: [0, H - 0.08, 0] }, FL: { at: [0.15, 0.08, 0.05] }, FR: { at: [-0.15, 0.08, -0.05] }, L: { at: [0.32, 0.4, 0.2], pole: [1, -0.2, -0.3] }, R: { at: [-0.34, 0.68, 0.1], pole: [-1, 0, -0.3] } });
  out.K_Cheer = hold('K_Cheer', cheerA, cheerB, 0.7);
  const hips = Object.assign({}, stand, { spine: [0.12, 0, 0], head: [0.4, 0, 0], L: { at: [0.2, -0.42, 0.0], pole: [1, 0.3, -0.5], hand: [-0.3, -1, 0] }, R: { at: [-0.2, -0.42, 0.0], pole: [-1, 0.3, -0.5], hand: [0.3, -1, 0] } });
  out.K_Dejected = hold('K_Dejected', hips, mix(hips, { head: [0.5, 0.15, 0], spine: [0.15, 0.05, 0] }), 2.4);
  return out;
};
