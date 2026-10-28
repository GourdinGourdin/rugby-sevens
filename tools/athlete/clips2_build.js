// Extra match clips for the athlete rig: CMU motion capture retargeted onto the 23-bone skeleton,
// plus a few key-framed rugby poses that no free mocap library has (scrum bind, lineout lift...).
// Output: src/data/athlete_clips2.js  (Rugby.ATHLETE_CLIPS2, same packing as athlete.js clips).
//
//   node tools/athlete/clips2_build.js CMU_DIR            build (CMU_DIR holds the .asf/.amc files)
//   node tools/athlete/clips2_build.js CMU_DIR --probe 10_02   print a per-frame summary to pick ranges
//
// CMU files: http://mocap.cs.cmu.edu/subjects/<subj>/<subj>.asf and <subj>_<trial>.amc (see SOURCES).
// Licence: the CMU Graphics Lab Motion Capture Database is free for all uses, commercial included
// ("you may include this data in commercially-sold products"); credit "mocap.cs.cmu.edu", funded by NSF EIA-0196217.
//
// Retarget: per frame, each target bone takes the source bone's world rotation delta from its rest
// (T-pose to T-pose, both Y-up, +z forward, +x left), then its limb segment is swung onto the source
// segment's exact direction (so hands and feet land where the actor's did). Hips height is scaled by
// leg length; horizontal travel is removed (the engine moves the players), yaw is normalised to face +z.
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
global.window = global; global.self = global;
const T = global.THREE = require(path.join(ROOT, 'vendor', 'three.min.js'));
require(path.join(ROOT, 'src', 'data', 'athlete.js'));
const D = global.Rugby.ATHLETE;

// ---------------- ASF / AMC ----------------
function euler(deg, order = 'XYZ') {
  // ASF/AMC convention: rotate about X, then Y, then Z (static axes): R = Rz * Ry * Rx
  const e = new T.Euler(deg[0] * Math.PI / 180, deg[1] * Math.PI / 180, deg[2] * Math.PI / 180, 'ZYX');
  return new T.Matrix4().makeRotationFromEuler(e);
}
function parseASF(txt) {
  const lines = txt.split(/\r?\n/), bones = { root: { name: 'root', dir: new T.Vector3(), len: 0, axis: euler([0, 0, 0]), dof: ['tx', 'ty', 'tz', 'rx', 'ry', 'rz'], kids: [] } };
  let unit = 0.45, i = 0, cur = null, sect = '';
  for (; i < lines.length; i++) {
    const l = lines[i].trim(); if (!l || l[0] === '#') continue;
    if (l[0] === ':') { sect = l.split(/\s+/)[0]; continue; }
    const w = l.split(/\s+/);
    if (sect === ':units' && w[0] === 'length') unit = +w[1];
    if (sect === ':bonedata') {
      if (w[0] === 'begin') cur = { kids: [], dof: [] };
      else if (w[0] === 'end') { bones[cur.name] = cur; cur = null; }
      else if (w[0] === 'name') cur.name = w[1];
      else if (w[0] === 'direction') cur.dir = new T.Vector3(+w[1], +w[2], +w[3]);
      else if (w[0] === 'length') cur.len = +w[1];
      else if (w[0] === 'axis') cur.axis = euler([+w[1], +w[2], +w[3]]);
      else if (w[0] === 'dof') cur.dof = w.slice(1);
    }
    if (sect === ':hierarchy' && w[0] !== 'begin' && w[0] !== 'end') for (const k of w.slice(1)) { bones[w[0]].kids.push(k); bones[k].parent = w[0]; }
  }
  const M = (1 / unit) * 0.0254; // ASF length units -> metres
  for (const b of Object.values(bones)) { b.len *= M; b.axisInv = b.axis.clone().invert(); }
  return bones;
}
function parseAMC(txt) {
  const frames = []; let f = null;
  for (const raw of txt.split(/\r?\n/)) {
    const l = raw.trim(); if (!l || l[0] === '#' || l[0] === ':') continue;
    if (/^\d+$/.test(l)) { f = {}; frames.push(f); continue; }
    const w = l.split(/\s+/); f[w[0]] = w.slice(1).map(Number);
  }
  return frames;
}
// world matrices (rotation) and joint END positions of every source bone at one frame (null frame = rest)
function fk(asf, fr) {
  const out = {};
  const walk = (name, parentM, parentP) => {
    const b = asf[name], v = (fr && fr[name]) || [];
    let rx = 0, ry = 0, rz = 0, tx = 0, ty = 0, tz = 0;
    b.dof.forEach((d, k) => { const x = v[k] || 0; if (d === 'rx') rx = x; else if (d === 'ry') ry = x; else if (d === 'rz') rz = x; else if (d === 'tx') tx = x; else if (d === 'ty') ty = x; else if (d === 'tz') tz = x; });
    const L = b.axis.clone().multiply(euler([rx, ry, rz])).multiply(b.axisInv);
    const Mw = parentM.clone().multiply(L);
    let P;
    if (name === 'root') P = new T.Vector3(tx, ty, tz).multiplyScalar((1 / 0.45) * 0.0254);
    else P = b.dir.clone().transformDirection(Mw).multiplyScalar(b.len).add(parentP);
    out[name] = { M: Mw, P };
    for (const k of b.kids) walk(k, Mw, P);
  };
  walk('root', new T.Matrix4(), new T.Vector3());
  return out;
}

// ---------------- target skeleton ----------------
const TB = D.bones, TI = {}; TB.forEach((n, i) => (TI[n] = i));
function restWorld() {
  const W = [], P = [];
  TB.forEach((n, i) => {
    const [t, q] = D.rest[i], pi = D.parent[i];
    const lq = new T.Quaternion().fromArray(q), lt = new T.Vector3().fromArray(t);
    if (pi < 0) { W[i] = lq; P[i] = lt; } else { W[i] = W[pi].clone().multiply(lq); P[i] = lt.applyQuaternion(W[pi]).add(P[pi]); }
  });
  return { W, P };
}
const REST = restWorld();
const childOf = {}; D.parent.forEach((p, i) => { if (p >= 0 && !(p in childOf)) childOf[p] = i; });
// prefer the limb child (forearm for upper arm etc.): first child in index order is right for limbs
// target bone -> [source bone for the rotation delta, source segment start joint, end joint] (null = delta only)
const MAP = {
  hips: ['root'], spine_001: ['lowerback'], spine_002: ['upperback'], spine_003: ['thorax'], neck: ['lowerneck'], head: ['head'],
  shoulder_L: ['lclavicle'], upper_arm_L: ['lhumerus', 'lclavicle', 'lhumerus'], forearm_L: ['lradius', 'lhumerus', 'lradius'], hand_L: ['lhand', 'lwrist', 'lhand'],
  shoulder_R: ['rclavicle'], upper_arm_R: ['rhumerus', 'rclavicle', 'rhumerus'], forearm_R: ['rradius', 'rhumerus', 'rradius'], hand_R: ['rhand', 'rwrist', 'rhand'],
  thigh_L: ['lfemur', 'lhipjoint', 'lfemur'], shin_L: ['ltibia', 'lfemur', 'ltibia'], foot_L: ['lfoot', 'ltibia', 'lfoot'], toe_L: ['ltoes', 'lfoot', 'ltoes'],
  thigh_R: ['rfemur', 'rhipjoint', 'rfemur'], shin_R: ['rtibia', 'rfemur', 'rtibia'], foot_R: ['rfoot', 'rtibia', 'rfoot'], toe_R: ['rtoes', 'rfoot', 'rtoes'],
};
const LEG_T = REST.P[TI.hips].y; // target hip height (model m)

function retarget(asf, frames, o) {
  const rest = fk(asf, null), restQ = {};
  for (const [n, v] of Object.entries(rest)) restQ[n] = new T.Quaternion().setFromRotationMatrix(v.M);
  const srcLeg = rest.root.P.y - Math.min(rest.ltoes.P.y, rest.lfoot.P.y); // hip height over the toes at rest
  const k = (LEG_T - 0.02) / srcLeg;
  const out = [];
  // yaw: facing from the hip line (left hip minus right hip, crossed with up)
  const facing = (F) => { const h = F.lhipjoint.P.clone().sub(F.rhipjoint.P); const f = h.clone().cross(new T.Vector3(0, 1, 0)); f.y = 0; return Math.atan2(f.x, f.z); };
  const fks = frames.map((fr) => fk(asf, fr));
  let yaw0;
  if (o.yaw === 'travel') { const a = fks[0].root.P, b = fks[fks.length - 1].root.P; yaw0 = Math.atan2(b.x - a.x, b.z - a.z); }
  else if (o.yaw === 'mean') { let sx = 0, sz = 0; for (const F of fks) { const y = facing(F); sx += Math.sin(y); sz += Math.cos(y); } yaw0 = Math.atan2(sx, sz); }
  else yaw0 = facing(fks[o.yawFrame < 0 ? fks.length + o.yawFrame : o.yawFrame || 0]);
  yaw0 += (o.yawAdd || 0);
  const Y = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), -yaw0), YM = new T.Matrix4().makeRotationFromQuaternion(Y);
  const p0 = fks[0].root.P.clone(), pN = fks[fks.length - 1].root.P.clone();
  fks.forEach((F, fi) => {
    const u = fks.length > 1 ? fi / (fks.length - 1) : 0;
    // source world joint positions, yaw-normalised, relative to the travel reference
    const ref = o.travel === 'loop' ? p0.clone().lerp(pN, u) : o.anchor === 'end' ? pN.clone() : p0.clone();
    const SP = {}, SQ = {};
    for (const [n, v] of Object.entries(F)) {
      SP[n] = v.P.clone().sub(ref).applyMatrix4(YM);
      SQ[n] = Y.clone().multiply(new T.Quaternion().setFromRotationMatrix(v.M));
    }
    const W = [], L = [];
    TB.forEach((n, i) => {
      const pi = D.parent[i], m = MAP[n];
      let q;
      if (!m) q = REST.W[i].clone();
      else {
        const Dq = SQ[m[0]].clone().multiply(restQ[m[0]].clone().invert());
        q = Dq.multiply(REST.W[i]);
        if (m[1]) {
          const ci = childOf[i];
          if (ci != null) {
            const a = new T.Vector3().fromArray(D.rest[ci][0]).normalize().applyQuaternion(q);
            const d = SP[m[2]].clone().sub(SP[m[1]]).normalize();
            q = new T.Quaternion().setFromUnitVectors(a, d).multiply(q);
          }
        }
      }
      W[i] = q;
      L[i] = pi < 0 ? q.clone() : W[pi].clone().invert().multiply(q);
    });
    // hips position (root-local: world (x,y,z) -> local (x,-z,y))
    const hp = SP.root.clone().multiplyScalar(k);
    hp.x *= o.keepX || 0; hp.z *= o.keepZ || 0;
    out.push({ L, hips: new T.Vector3(hp.x, hp.y, hp.z) });
  });
  return { frames: out, yaw0 };
}

// ground: offset the hips so the lowest foot/toe over the clip (or per frame for 'contact') sits on the turf
function ground(clip, mode) {
  const pos = (fr) => {
    const W = [], P = [];
    TB.forEach((n, i) => {
      const pi = D.parent[i];
      if (pi < 0) { W[i] = fr.L[i]; P[i] = new T.Vector3(); return; }
      W[i] = W[pi].clone().multiply(fr.L[i]);
      P[i] = n === 'hips' ? new T.Vector3(fr.hips.x, fr.hips.y, fr.hips.z) : new T.Vector3().fromArray(D.rest[i][0]).applyQuaternion(W[pi]).add(P[pi]);
    });
    return P;
  };
  // the hips track is set in world terms here (x, y up, z); the root's own rotation is applied on packing
  const lows = clip.map((fr) => { const P = pos(fr); let lo = 9; for (const n of ['toe_L', 'toe_R', 'foot_L', 'foot_R', 'hand_L', 'hand_R', 'head']) lo = Math.min(lo, P[TI[n]].y - (n.startsWith('foot') ? 0.075 : n.startsWith('toe') ? 0.02 : n.startsWith('hand') ? 0.03 : 0.1)); return lo; });
  if (mode === 'clip') { const m = Math.min(...lows); for (const fr of clip) fr.hips.y -= m; }
  else if (mode === 'frame') clip.forEach((fr, i) => (fr.hips.y -= lows[i]));
  else if (mode === 'floor') clip.forEach((fr, i) => { if (lows[i] < 0) fr.hips.y -= lows[i]; });
}

// world hips -> root-local hips; the root bone's rest rotation maps local (x,y,z) to world (x,z,-y)
function packClip(name, frames, fps, o = {}) {
  const n = frames.length, d = (n - 1) / fps;
  const r = {};
  for (let i = 0; i < TB.length; i++) {
    if (i === 0) continue;
    const a = new Int16Array(n * 4); let prev = null;
    frames.forEach((fr, f) => {
      const q = fr.L[i].clone().normalize();
      if (prev && prev.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      prev = q;
      a[f * 4] = Math.round(q.x * 32767); a[f * 4 + 1] = Math.round(q.y * 32767); a[f * 4 + 2] = Math.round(q.z * 32767); a[f * 4 + 3] = Math.round(q.w * 32767);
    });
    r[i] = Buffer.from(a.buffer).toString('base64');
  }
  const t = new Int16Array(n * 3);
  frames.forEach((fr, f) => { t[f * 3] = Math.round(fr.hips.x * 10000); t[f * 3 + 1] = Math.round(-fr.hips.z * 10000); t[f * 3 + 2] = Math.round(fr.hips.y * 10000); });
  return { d: +d.toFixed(4), r, t: Buffer.from(t.buffer).toString('base64'), src: o.src || '' };
}

// resample source frames (120 or 60 fps) to `fps`, frames [a, b] inclusive in source numbering (1-based)
function cut(amc, a, b, srcFps, fps, speed = 1) {
  const out = [], step = (srcFps / fps) * speed;
  for (let f = a - 1; f <= b - 1 + 1e-6; f += step) out.push(amc[Math.min(amc.length - 1, Math.round(f))]);
  return out;
}
// seamless loop: cross-fade the last `m` frames toward the first ones (slerp per bone, lerp hips)
function closeLoop(frames, m) {
  const n = frames.length;
  for (let j = 0; j < m; j++) {
    const fi = n - m + j, w = (j + 1) / m, src = frames[j === m - 1 ? 0 : 0]; // blend toward frame 0 continuation
    const tgt = frames[0];
    frames[fi].L = frames[fi].L.map((q, i) => q.clone().slerp(tgt.L[i], w * w * (3 - 2 * w)));
    frames[fi].hips.lerp(tgt.hips, w * w * (3 - 2 * w));
  }
  frames[n - 1] = { L: frames[0].L.map((q) => q.clone()), hips: frames[0].hips.clone() };
}

// ---------------- the clip list ----------------
// [name, file, srcFps, first, last, options]
//   travel 'loop' removes the straight-line travel of a locomotion cycle; keepZ/keepX keep a share of the actor's
//   own travel for one-shots (0 = in place); ground 'clip' | 'frame' | 'floor'; loop: frames cross-faded at the seam
const SOURCES = [];

function build(dir, only) {
  const asfCache = {};
  const asfOf = (subj) => asfCache[subj] || (asfCache[subj] = parseASF(fs.readFileSync(path.join(dir, subj + '.asf'), 'utf8')));
  const clips = {};
  for (const [name, file, srcFps, a0, b0, o] of SOURCES) {
    let a = a0, b = b0;
    if (only && !only.includes(name)) continue;
    const subj = file.split('_')[0];
    const amc = parseAMC(fs.readFileSync(path.join(dir, file + '.amc'), 'utf8'));
    const fps = o.fps || 30;
    let meta = {};
    if (o.cycle) {
      // locomotion cycle: start at a left-foot mid-stance (lowest ankle), end at the most similar pose one stride later
      const asf = asfOf(subj), F = (i) => fk(asf, amc[i - 1]);
      let lo = 9; for (let i = a0; i < a0 + o.cycle[0]; i++) { const y = F(i).lfoot.P.y; if (y < lo) { lo = y; a = i; } }
      const rel = (G) => ['lfoot', 'rfoot', 'lhand', 'rhand', 'lradius', 'rradius', 'ltibia', 'rtibia'].map((n) => G[n].P.clone().sub(G.root.P));
      const A = rel(F(a)); let best = 1e9;
      for (let i = a + o.cycle[0]; i <= Math.min(amc.length, a + o.cycle[1]); i++) { const Bp = rel(F(i)); const dd = A.reduce((s2, v, k) => s2 + v.distanceToSquared(Bp[k]), 0); if (dd < best) { best = dd; b = i; } }
      const P0 = F(a).root.P, P1 = F(b).root.P, asfK = (LEG_T - 0.02) / (fk(asf, null).root.P.y - Math.min(fk(asf, null).ltoes.P.y, fk(asf, null).lfoot.P.y));
      meta = { speed: +(Math.hypot(P1.x - P0.x, P1.z - P0.z) * asfK / ((b - a) / srcFps) / (o.speed || 1)).toFixed(3) };
      console.log('  cycle', file, a, '->', b, 'mismatch', best.toFixed(4), 'speed', meta.speed);
    }
    const fr = cut(amc, a, b, srcFps, fps, o.speed || 1);
    const { frames } = retarget(asfOf(subj), fr, o);
    ground(frames, o.ground || 'clip');
    if (o.loop) closeLoop(frames, o.loop);
    clips[name] = Object.assign(packClip(name, frames, fps, { src: `CMU ${file} frames ${a}-${b}` }), meta);
    console.log(name.padEnd(16), file, `${frames.length} frames, ${clips[name].d}s`);
  }
  return clips;
}

function probe(dir, file, every = 10) {
  const subj = file.split('_')[0];
  const asf = parseASF(fs.readFileSync(path.join(dir, subj + '.asf'), 'utf8'));
  const amc = parseAMC(fs.readFileSync(path.join(dir, file + '.amc'), 'utf8'));
  console.log(file, amc.length, 'frames');
  const f = (v) => v.toFixed(2).padStart(6);
  for (let i = 0; i < amc.length; i += every) {
    const F = fk(asf, amc[i]);
    console.log(String(i + 1).padStart(5), 'root', f(F.root.P.x), f(F.root.P.y), f(F.root.P.z), '| lfoot y', f(F.lfoot.P.y), 'rfoot y', f(F.rfoot.P.y), '| lhand', f(F.lhand.P.y), 'rhand', f(F.rhand.P.y), '| head y', f(F.head.P.y));
  }
}

// runtime installer written into the data file: decodes the clips into THREE.AnimationClips, adds them to the
// athlete clip table (with @legs/@arms splits for the locomotion cycles) and gives a rig its missing actions
const INSTALL = `  R.ATHLETE_CLIPS2.install = function (C) {
    const X = R.ATHLETE_CLIPS2;
    if (!C || C.__clips2) return C;
    const view = (s) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Int16Array(u.buffer); };
    const ARM = /^(shoulder_|upper_arm_|forearm_|hand_)/, UPPER = /^(spine_00[23]|neck|head|shoulder_|upper_arm_|forearm_|hand_)/;
    for (const [name, c] of Object.entries(X.clips)) {
      const tracks = [];
      const times = (k) => { const t = new Float32Array(k); for (let i = 0; i < k; i++) t[i] = k > 1 ? (i / (k - 1)) * c.d : 0; return t; };
      for (const [bi, s] of Object.entries(c.r)) {
        const q = view(s), v = new Float32Array(q.length);
        for (let i = 0; i < q.length; i++) v[i] = q[i] / 32767;
        tracks.push(new THREE.QuaternionKeyframeTrack(X.bones[bi] + '.quaternion', times(q.length / 4), v));
      }
      if (c.t) { const t = view(c.t), v = new Float32Array(t.length); for (let i = 0; i < t.length; i++) v[i] = t[i] / 10000; tracks.push(new THREE.VectorKeyframeTrack('hips.position', times(t.length / 3), v)); }
      const clip = C[name] = new THREE.AnimationClip(name, c.d, tracks);
      C[name + '@legs'] = new THREE.AnimationClip(name + '@legs', c.d, tracks.filter((t) => !ARM.test(t.name)));
      C[name + '@arms'] = new THREE.AnimationClip(name + '@arms', c.d, tracks.filter((t) => ARM.test(t.name)));
      C[name + '@upper'] = new THREE.AnimationClip(name + '@upper', c.d, tracks.filter((t) => UPPER.test(t.name)));
    }
    Object.defineProperty(C, '__clips2', { value: true });
    return C;
  };
  R.ATHLETE_CLIPS2.equip = function (rig) {
    const C = R.ATHLETE_CLIPS2.install(R.Athlete.clips());
    for (const name of Object.keys(C)) if (name !== '__clips2' && !rig.act[name]) rig.act[name] = rig.mixer.clipAction(C[name]);
    return rig;
  };
`;

module.exports = { parseASF, parseAMC, fk, retarget, ground, packClip, cut, closeLoop, SOURCES, build, TB, TI, REST, D, T };

if (require.main === module) {
  const dir = process.argv[2];
  if (!dir) { console.error('usage: node tools/athlete/clips2_build.js CMU_DIR [--probe FILE [every]] [--only a,b]'); process.exit(1); }
  const pi = process.argv.indexOf('--probe');
  if (pi > 0) { probe(dir, process.argv[pi + 1], +(process.argv[pi + 2] || 10)); process.exit(0); }
  require('./clips2_list.js');
  const oi = process.argv.indexOf('--only');
  const clips = build(dir, oi > 0 ? process.argv[oi + 1].split(',') : null);
  const authored = require('./clips2_keys.js').build(module.exports);
  Object.assign(clips, authored);
  const credits = 'Motion capture: CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu), created with funding from NSF EIA-0196217 — free for any use. Key-framed rugby poses: SEVENS project.';
  const js = '// generated by tools/athlete/clips2_build.js — do not edit\n(function (root) {\n  const R = root.Rugby = root.Rugby || {};\n  R.ATHLETE_CLIPS2 = ' +
    JSON.stringify({ credits, bones: TB, clips }) + ';\n' + INSTALL + '})(typeof window !== "undefined" ? window : globalThis);\n';
  fs.writeFileSync(path.join(ROOT, 'src', 'data', 'athlete_clips2.js'), js);
  console.log('wrote src/data/athlete_clips2.js', (js.length / 1024).toFixed(0) + ' KB', Object.keys(clips).length, 'clips');
}
