// Realistic rugby player: MakeHuman body (CC0) skinned to the Quaternius mocap skeleton (CC0), data in src/data/athlete.js
// (built by tools/athlete/mh_build.py). Shared by the match renderer, the pub mini-game and the card portraits.
// Rugby.Athlete.create() -> a rig with an AnimationMixer, kit/skin uniforms, hair styles and a locomotion blender.
(function (root) {
  'use strict';
  const R = root.Rugby = root.Rugby || {};
  const THREE = root.THREE;
  if (!THREE) return;

  const b64 = (s) => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
  const view = (s, T) => { const u = b64(s); return new T(u.buffer, 0, u.byteLength / T.BYTES_PER_ELEMENT); };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const setLin = (c, hex) => c.set(hex).convertSRGBToLinear();
  const Z_AXIS = { x: 0, y: 0, z: 1 };

  let GEO = null, GEO_LOD = null, CLIPS = null, MASKS = null, D = null, LOD_P = null;
  // the phone LOD (src/data/athlete_lod.js, built by tools/athlete/lod_build.py) is fetched on demand
  const LOD_URL = (() => { try { return new URL('data/athlete_lod.js', document.currentScript.src).href; } catch (e) { return 'src/data/athlete_lod.js'; } })();
  const PARTS = ['body', 'short', 'afro', 'medium', 'cap', 'beard'];
  const MORPHS = ['african', 'asian', 'heavy', 'face', 'nose', 'blink', 'open', 'smile'];

  function data() { return D || (D = R.ATHLETE || null); }
  function available() { return !!data(); }

  function lod() {
    if (R.ATHLETE_LOD) return Promise.resolve(true);
    if (!LOD_P) {
      LOD_P = new Promise((ok) => {
        if (typeof document === 'undefined') return ok(false);
        const sc = document.createElement('script');
        sc.src = LOD_URL; sc.async = true;
        sc.onload = () => ok(!!R.ATHLETE_LOD); sc.onerror = () => ok(false);
        document.head.appendChild(sc);
      });
    }
    return LOD_P;
  }

  function geometry(low) {
    if (low) { if (GEO_LOD) return GEO_LOD; if (!R.ATHLETE_LOD) return null; }
    else if (GEO) return GEO;
    const m = low ? R.ATHLETE_LOD.mesh : data().mesh, n = m.count;
    const g = new THREE.BufferGeometry();
    const pos = view(m.pos, Int16Array), P = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) P[i] = pos[i] / 10000;
    const nr = view(m.nrm, Int8Array), N = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) N[i] = nr[i] / 127;
    const f16 = (s, k) => { const u = view(s, Uint16Array), o = new Float32Array(n * k); for (let i = 0; i < n * k; i++) o[i] = u[i] / 65535; return o; };
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(f16(m.uv, 2), 2));
    g.setAttribute('kituv', new THREE.BufferAttribute(f16(m.uv2, 2), 2));
    // v3 packed per-vertex layout (tools/athlete/mh_build.py): si = 3 bytes of 5-bit bone indices,
    // sw = 3 weights (the 4th is 255 - their sum), xpa = part(4b) | kind(3b) | tangent sign(1b) | ao(8b),
    // tan = int8 tangent xyz — with 'extra' that is 8 base attributes + 8 morph targets = 16 slots.
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), ex = new Float32Array(n * 3), tan = new Float32Array(n * 4);
    if (m.xpa) {
      const sib = b64(m.si), swb = b64(m.sw), xp = b64(m.xpa), tq = m.tan ? b64(m.tan) : null;
      for (let i = 0; i < n; i++) {
        const v5 = sib[i * 3] | (sib[i * 3 + 1] << 8) | (sib[i * 3 + 2] << 16);
        si[i * 4] = v5 & 31; si[i * 4 + 1] = (v5 >> 5) & 31; si[i * 4 + 2] = (v5 >> 10) & 31; si[i * 4 + 3] = (v5 >> 15) & 31;
        sw[i * 4] = swb[i * 3] / 255; sw[i * 4 + 1] = swb[i * 3 + 1] / 255; sw[i * 4 + 2] = swb[i * 3 + 2] / 255;
        sw[i * 4 + 3] = Math.max(0, 255 - swb[i * 3] - swb[i * 3 + 1] - swb[i * 3 + 2]) / 255;
        const xv = xp[i * 2] | (xp[i * 2 + 1] << 8);
        ex[i * 3] = xv & 15; ex[i * 3 + 1] = (xv >> 4) & 7; ex[i * 3 + 2] = (xv >> 8) / 255;
        const s8 = (v) => (v < 128 ? v : v - 256) / 127;
        tan[i * 4] = tq ? s8(tq[i * 3]) : 1; tan[i * 4 + 1] = tq ? s8(tq[i * 3 + 1]) : 0; tan[i * 4 + 2] = tq ? s8(tq[i * 3 + 2]) : 0;
        tan[i * 4 + 3] = (xv >> 7) & 1 ? 1 : -1;
      }
    } else {
      // legacy layout: 4-byte si/sw, separate part/kind/ao, no tangents
      const s4 = b64(m.si), w4 = b64(m.sw), pa = b64(m.part), ki = b64(m.kind), ao = b64(m.ao);
      for (let i = 0; i < n; i++) {
        si[i * 4] = s4[i * 4]; si[i * 4 + 1] = s4[i * 4 + 1]; si[i * 4 + 2] = s4[i * 4 + 2]; si[i * 4 + 3] = s4[i * 4 + 3];
        sw[i * 4] = w4[i * 4] / 255; sw[i * 4 + 1] = w4[i * 4 + 1] / 255; sw[i * 4 + 2] = w4[i * 4 + 2] / 255; sw[i * 4 + 3] = w4[i * 4 + 3] / 255;
        ex[i * 3] = pa[i]; ex[i * 3 + 1] = ki[i]; ex[i * 3 + 2] = ao[i] / 255;
        tan[i * 4] = 1; tan[i * 4 + 3] = 1;
      }
    }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    // part (hair style / beard id), kind (body, eye, hair, cap), baked ambient occlusion: one attribute (16-attribute GPUs)
    g.setAttribute('extra', new THREE.BufferAttribute(ex, 3));
    g.setAttribute('tangent', new THREE.BufferAttribute(tan, 4));
    g.setIndex(new THREE.BufferAttribute(m.idx32 ? view(m.idx, Uint32Array) : view(m.idx, Uint16Array), 1));
    g.morphAttributes.position = MORPHS.map((k) => {
      const sp = m.morphs[k], o = new Float32Array(n * 3);
      const scale = sp.q8 ? 2000 : 10000;   // q8: dense morphs quantised at 0.5 mm
      const d = view(sp.d, sp.q8 ? Int8Array : Int16Array);
      if (sp.i == null) { for (let i = 0; i < n * 3; i++) o[i] = d[i] / scale; }   // dense morph: no index array
      else {
        const ix = n >= 65536 ? view(sp.i, Uint32Array) : view(sp.i, Uint16Array);
        for (let j = 0; j < sp.n; j++) { const v = ix[j] * 3; o[v] = d[j * 3] / scale; o[v + 1] = d[j * 3 + 1] / scale; o[v + 2] = d[j * 3 + 2] / scale; }
      }
      return new THREE.BufferAttribute(o, 3);
    });
    g.morphTargetsRelative = true;
    g.computeBoundingSphere();
    g.boundingSphere.radius = 2.2;
    if (low) GEO_LOD = g; else GEO = g;
    return g;
  }

  function masks() {
    if (MASKS) return MASKS;
    const img = new Image();
    const near = new THREE.Texture(img), lin = new THREE.Texture(img);
    near.magFilter = near.minFilter = THREE.NearestFilter; near.generateMipmaps = false;
    lin.anisotropy = 4;
    // baked tangent-space normal map (muscle definition, knuckles, joint creases — mh_build.py), same UV atlas as the mask
    let norm = null, nimg = null;
    if (data().norm) {
      nimg = new Image();
      norm = new THREE.Texture(nimg);
      norm.anisotropy = 4;
    }
    const ready = new Promise((ok) => {
      const done = [false, !nimg];
      const check = () => { if (done[0] && done[1]) { MASKS.ok = true; ok(); } };
      img.onload = () => { near.needsUpdate = true; lin.needsUpdate = true; done[0] = true; check(); };
      if (nimg) nimg.onload = () => { norm.needsUpdate = true; done[1] = true; check(); };
    });
    img.src = data().mask;
    if (nimg) nimg.src = data().norm;
    return (MASKS = { near, lin, norm, ready });
  }

  function skeleton() {
    const d = data();
    const bones = d.bones.map((name, i) => {
      const b = new THREE.Bone(); b.name = name;
      const [t, q, s] = d.rest[i];
      b.position.fromArray(t); b.quaternion.fromArray(q); b.scale.fromArray(s);
      return b;
    });
    d.parent.forEach((p, i) => { if (p >= 0) bones[p].add(bones[i]); });
    const by = {}; bones.forEach((b) => (by[b.name] = b));
    return { root: bones[0], bones, by };
  }

  function clips() {
    if (CLIPS) return CLIPS;
    const d = data(); CLIPS = {};
    for (const [name, c] of Object.entries(d.clips)) {
      const tracks = [];
      const times = (k) => { const t = new Float32Array(k); for (let i = 0; i < k; i++) t[i] = k > 1 ? (i / (k - 1)) * c.d : 0; return t; };
      for (const [bi, s] of Object.entries(c.r)) {
        const q = view(s, Int16Array), v = new Float32Array(q.length);
        for (let i = 0; i < q.length; i++) v[i] = q[i] / 32767;
        tracks.push(new THREE.QuaternionKeyframeTrack(d.bones[bi] + '.quaternion', times(q.length / 4), v));
      }
      if (c.t) {
        const t = view(c.t, Int16Array), v = new Float32Array(t.length);
        for (let i = 0; i < t.length; i++) v[i] = t[i] / 10000;
        tracks.push(new THREE.VectorKeyframeTrack('hips.position', times(t.length / 3), v));
      }
      CLIPS[name] = new THREE.AnimationClip(name, c.d, tracks);
    }
    // upper-body only versions (spine, arms, neck, head) for layering over the run
    const UPPER = /^(spine_00[23]|neck|head|shoulder_|upper_arm_|forearm_|hand_)/;
    for (const n of ['Driving_Loop', 'Pistol_Idle_Loop', 'Sword_Idle', 'Spell_Simple_Shoot', 'Punch_Cross', 'Punch_Jab', 'Interact', 'Idle_Torch_Loop', 'Pistol_Aim_Neutral', 'PickUp_Table']) {
      if (!CLIPS[n]) continue;
      CLIPS[n + '@upper'] = new THREE.AnimationClip(n + '@upper', CLIPS[n].duration, CLIPS[n].tracks.filter((t) => UPPER.test(t.name)));
    }
    // The mixer blends every action on a bone by normalised weight, so a "layer at weight 1" over the
    // gait is really a 50/50 average. Split the locomotion clips: the loco actions keep everything but
    // the four arm bones, and the arm swing runs as its own channel whose weight the pose layers duck,
    // exactly how a full-body override already ducks the gait. The torso stays with the legs: the pose
    // clips are solved against the animated chest, so it must keep running under them.
    const ARMTRACK = /^(shoulder_|upper_arm_|forearm_|hand_)/;
    for (const [n] of LOCO) {
      const c = CLIPS[n];
      CLIPS[n + '@legs'] = new THREE.AnimationClip(n + '@legs', c.duration, c.tracks.filter((t) => !ARMTRACK.test(t.name)));
      CLIPS[n + '@arms'] = new THREE.AnimationClip(n + '@arms', c.duration, c.tracks.filter((t) => ARMTRACK.test(t.name)));
    }
    // synthetic static arm poses for the ball carry (built, not mocap): one key per bone, looped forever.
    // Two-bone IK against the rest skeleton puts each wrist ON its target; the previous bare local
    // rotations left the arms in the T-pose, far from the ball the renderer anchors.
    // Chest-relative targets are in the spine_003 frame (the frame the arms hang from at any gait);
    // targets near the ball anchors fixed to the root (tuck, fend) go through the sprint chest posture.
    const pose = (name, parts) => {
      const tracks = [];
      for (const [bone, q] of Object.entries(parts)) tracks.push(new THREE.QuaternionKeyframeTrack(bone + '.quaternion', [0], [q.x, q.y, q.z, q.w]));
      CLIPS[name] = new THREE.AnimationClip(name, 1, tracks);
    };
    const solveArm = (side, target, hint) => {
      const d = data(), lv = (n) => d.rest[d.bones.indexOf(n)];
      const qSh = new THREE.Quaternion().fromArray(lv('shoulder_' + side)[1]);
      const qUp = new THREE.Quaternion().fromArray(lv('upper_arm_' + side)[1]);
      const qFo = new THREE.Quaternion().fromArray(lv('forearm_' + side)[1]);
      const tUp = new THREE.Vector3().fromArray(lv('upper_arm_' + side)[0]);
      const tFo = new THREE.Vector3().fromArray(lv('forearm_' + side)[0]);
      const tHa = new THREE.Vector3().fromArray(lv('hand_' + side)[0]);
      // shoulder joint and the rest segment directions, all in the chest frame
      const S = tUp.clone().applyQuaternion(qSh).add(new THREE.Vector3().fromArray(lv('shoulder_' + side)[0]));
      const upRest = tFo.clone().normalize().applyQuaternion(qUp);
      const foRest = tHa.clone().normalize().applyQuaternion(qFo);
      const L1 = tFo.length(), L2 = tHa.length(), reach = (L1 + L2) * 0.985; // never lock the elbow dead straight
      const T = target.clone();
      if (T.distanceTo(S) > reach) T.sub(S).setLength(reach).add(S);
      const fwd = T.clone().sub(S), L = fwd.length();
      if (L < 1e-6) return { ['shoulder_' + side]: qSh, ['upper_arm_' + side]: qUp, ['forearm_' + side]: qFo }; // degenerate: keep the rest arm
      fwd.normalize();
      const m = hint.clone().addScaledVector(fwd, -hint.dot(fwd));
      if (m.lengthSq() < 1e-8) m.set(0, -1, 0).addScaledVector(fwd, fwd.y);
      m.normalize();
      const a = (L * L + L1 * L1 - L2 * L2) / (2 * L);
      const E = S.clone().addScaledVector(fwd, a).addScaledVector(m, Math.sqrt(Math.max(1e-8, L1 * L1 - a * a)));
      const dUp = E.clone().sub(S).normalize().applyQuaternion(qSh.clone().invert());
      const qUpN = new THREE.Quaternion().setFromUnitVectors(upRest, dUp).multiply(qUp);
      const dFo = T.clone().sub(E).normalize().applyQuaternion(qSh.clone().multiply(qUpN).invert());
      const qFoN = new THREE.Quaternion().setFromUnitVectors(foRest, dFo).multiply(qFo);
      // the shoulder rides at rest: the gait clips underneath animate it, which would swing the
      // solved arm off its ball anchor (the Swim dive pose swings it by half a metre)
      return { ['shoulder_' + side]: qSh, ['upper_arm_' + side]: qUpN, ['forearm_' + side]: qFoN };
    };
    const carryPose = (name, arms) => {
      const parts = {};
      for (const side of ['L', 'R']) if (arms[side]) Object.assign(parts, solveArm(side, arms[side][0], arms[side][1]));
      pose(name, parts);
    };
    // the chest posture of a locomotion blend, averaged over one stride cycle (model space): converts
    // root-space ball anchors into spine_003-frame targets for the poses that play over that gait
    const chestAt = (blend) => {
      const sk = skeleton(), holder = new THREE.Object3D();
      holder.add(sk.root);
      const mix = new THREE.AnimationMixer(holder), acts = [];
      const W = blend.reduce((s, b) => s + b[1], 0);
      for (const [n, w] of blend) { const a = mix.clipAction(CLIPS[n]); a.play(); a.setEffectiveWeight(w / W); acts.push([a, CLIPS[n].duration]); }
      const K = 32, b = sk.by.spine_003, p = new THREE.Vector3(), q = new THREE.Quaternion();
      for (let k = 0; k < K; k++) {
        for (const [a, dur] of acts) a.time = (k / K) * dur;
        mix.update(0); holder.updateMatrixWorld(true);
        p.add(b.getWorldPosition(new THREE.Vector3()));
        const wq = b.getWorldQuaternion(new THREE.Quaternion());
        q.set(q.x + wq.x, q.y + wq.y, q.z + wq.z, q.w + wq.w);
      }
      return { p: p.multiplyScalar(1 / K), q: q.normalize() };
    };
    const sprintChest = chestAt([['Sprint_Loop', 1]]);
    const carryChest = chestAt([['Jog_Fwd_Loop', 1]]);
    const via = (c) => (x, y, z) => new THREE.Vector3(x, y, z).sub(c.p).applyQuaternion(c.q.clone().invert());
    const toChest = via(sprintChest), toCarry = via(carryChest);
    // two-hand carry in traffic: the ball is cradled between the palms in front of the chest,
    // held at a fixed model-space height whatever the run lean
    carryPose('Carry', {
      L: [toCarry(0.14, 1.08, 0.30), new THREE.Vector3(0.25, -1, -0.2)],
      R: [toCarry(-0.14, 1.07, 0.28), new THREE.Vector3(-0.25, -1, -0.2)],
    });
    // one-hand tuck: the renderer pins the ball at the hip in root space; the sprint lean keeps the wrist
    // pressed onto it (the anchor sits low, the arm folds as close to it as the chain allows)
    carryPose('Tuck_R', { R: [toChest(-0.34, 0.62, 0.16), new THREE.Vector3(-0.15, -1, -0.3)] });
    // full extension: both arms straight out along the chest to ground the ball on a dive
    carryPose('Reach', {
      L: [new THREE.Vector3(0.16, -0.18, 0.42), new THREE.Vector3(0.35, -0.6, 0)],
      R: [new THREE.Vector3(-0.16, -0.18, 0.42), new THREE.Vector3(-0.35, -0.6, 0)],
    });
    // hand-off: the right hand holds the ball at the renderer's fend anchor, the left arm pushes stiff into the tackler
    carryPose('Fend', {
      R: [toChest(-0.31, 1.0, 0.36), new THREE.Vector3(-0.1, -1, -0.2)],
      L: [toChest(0.14, 1.22, 0.42), new THREE.Vector3(0.3, -0.5, 0)],
    });
    // the renderer layers these clip names for the carry and the fend; give it the solved poses
    CLIPS['Pistol_Idle_Loop@upper'] = CLIPS.Carry;
    CLIPS['Spell_Simple_Shoot@upper'] = CLIPS.Fend;
    return CLIPS;
  }

  // ---------- material ----------
  const SKINS = ['#e9bf9f', '#deb08e', '#cf9e7a', '#bd8763', '#a5704e', '#8a5a3c', '#6f472e', '#573620', '#432817'];
  const HAIRS = ['#1b1410', '#2a1c14', '#3d2a1c', '#5a3c24', '#7a5634', '#a57a48', '#c9a06a', '#d8b886', '#8a3c1c', '#5b5550'];
  const IRIS = ['#4a2e1a', '#5d3b22', '#3b2616', '#6b8299', '#4b6a52', '#7a6a3a'];

  function makeMaterial(shirtTex) {
    const mk = masks();
    const cols = {};
    for (const k of ['uSkin', 'uHair', 'uShorts', 'uSocks', 'uTrim', 'uBoot', 'uSole', 'uIris', 'uCap']) cols[k] = { value: new THREE.Color(1, 1, 1) };
    const U = Object.assign(cols, {
      uMaskN: { value: mk.near }, uShirt: { value: shirtTex }, uLook: { value: new THREE.Vector4(1, 0.4, 0, 0) },
      uParts: { value: [1, 1, 0, 0, 0, 0] }, uRim: { value: new THREE.Color(0, 0, 0) }, uWet: { value: 0 }, uDirt: { value: 0 },
    });
    const m = new THREE.MeshStandardMaterial({ map: mk.lin, skinning: true, morphTargets: true, roughness: 0.6, metalness: 0 });
    if (mk.norm) { m.normalMap = mk.norm; m.normalScale = new THREE.Vector2(1, 1); m.vertexTangents = true; }
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 kituv; attribute vec3 extra;\nuniform float uParts[6];\nvarying vec2 vKitUv; varying float vKind, vAo, vHide, vTY; varying vec3 vObjN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKitUv = kituv; vKind = extra.y; vAo = extra.z; vObjN = normal; vTY = position.y;\nvHide = 0.0; for (int i = 0; i < 6; i++) { if (i == int(extra.x + 0.5) && uParts[i] < 0.5) vHide = 1.0; }')
        .replace('#include <project_vertex>', '#include <project_vertex>\nif (vHide > 0.5) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', [
          '#include <common>',
          'uniform sampler2D uMaskN, uShirt; uniform vec3 uSkin, uHair, uShorts, uSocks, uTrim, uBoot, uSole, uIris, uCap, uRim; uniform vec4 uLook; uniform float uWet, uDirt;',
          'varying vec2 vKitUv; varying float vKind, vAo, vHide, vTY; varying vec3 vObjN;',
          // fragment-scope masks: read by main() (normal scale) and by RE_Direct_Wrap (SSS), which is file scope
          'float gSkin = 0.0; float gNrm = 0.0;',
          'float hsh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
          'float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hsh(i), hsh(i + vec2(1, 0)), f.x), mix(hsh(i + vec2(0, 1)), hsh(i + vec2(1, 1)), f.x), f.y); }',
        ].join('\n'))
        .replace('#include <map_fragment>', [
          'float kitRough = 0.55; float kitSpec = 1.0;',
          '{',
          '  int kd = int(vKind + 0.5);',
          '  vec4 ml = texture2D(map, vUv);',
          '  vec3 col = uSkin;',
          '  if (kd == 0) {',
          '    float reg = floor(texture2D(uMaskN, vUv).r * 255.0 / 32.0);',
          '    float n1 = vnoise(vUv * 900.0), n2 = vnoise(vUv * 240.0);',
          '    col *= 0.94 + 0.12 * n2;',                                                     // skin tone variation
          '    col = mix(col, uHair * 0.6, clamp(ml.b * uLook.y * (0.35 + 0.65 * n1), 0.0, 1.0));',   // stubble / beard shadow
          '    col = mix(col, uHair, clamp(ml.a * uLook.z * (0.55 + 0.45 * n1), 0.0, 1.0));',          // buzz cut
          '    col = mix(col, uHair * 0.8, clamp(ml.g * uLook.x * (0.55 + 0.45 * n1), 0.0, 0.92));',                  // eyebrows
          '    kitRough = mix(0.46, 0.24, uWet) + 0.06 * (n1 - 0.5); kitSpec = 0.85 + 0.9 * uWet; gSkin = 1.0; gNrm = 1.0;',
          '    if (reg > 6.5) { col = mix(col, uSkin * vec3(0.82, 0.6, 0.58), 0.75); kitRough = 0.38; gNrm = 0.7; }',
          '    else if (reg > 5.5) { col = uTrim; kitRough = 0.7; gSkin = 0.0; gNrm = 0.2; }',
          '    else if (reg > 4.5) { col = uSole; kitRough = 0.45; gSkin = 0.0; gNrm = 0.25; }',
          '    else if (reg > 3.5) { col = uBoot; kitRough = 0.28; kitSpec = 1.4; gSkin = 0.0; gNrm = 0.3; }',
          '    else if (reg > 2.5) {',
          '      col = uSocks * (0.9 + 0.1 * step(0.5, fract(vUv.y * 160.0))); kitRough = 0.9; gSkin = 0.0; gNrm = 0.2;',
          '      float fold = smoothstep(0.150, 0.172, vTY) - smoothstep(0.196, 0.222, vTY);',   // sock crumpled at the ankle
          '      col *= 1.0 - 0.16 * fold;',
          '    }',
          '    else if (reg > 1.5) { col = uShorts; kitRough = 0.72; gSkin = 0.0; gNrm = 0.15; }',
          '    else if (reg > 0.5) {',
          '      col = pow(texture2D(uShirt, vKitUv).rgb, vec3(2.2));',                          // approx sRGB -> linear
          '      col *= 1.0 - 0.22 * smoothstep(0.88, 0.99, vKitUv.y);',                         // shadow the collar throws on the jersey
          '      float plk = (1.0 - smoothstep(0.004, 0.012, abs(vKitUv.x - 0.25))) * smoothstep(0.60, 0.75, vKitUv.y);',
          '      col *= 1.0 - 0.15 * plk;',                                                      // button placket down the front
          '      float weave = 0.93 + 0.07 * step(0.5, fract(vKitUv.x * 700.0)) * step(0.5, fract(vKitUv.y * 500.0));',
          '      col *= weave; kitRough = 0.8; gSkin = 0.0; gNrm = 0.18;',
          '    }',
          '    col = mix(col, col * vec3(0.55, 0.45, 0.32), uDirt * smoothstep(0.35, 0.75, vnoise(vUv * 40.0)) * step(reg, 3.5) * step(0.5, reg));',
          // soaked: cloth darkens and goes satin, skin gets a sheen
          '    float cloth = step(0.5, reg) * step(reg, 3.5);',
          '    col *= 1.0 - uWet * (0.28 * cloth + 0.06);',
          '    kitRough = mix(kitRough, kitRough * (cloth > 0.5 ? 0.62 : 0.85), uWet); kitSpec *= 1.0 + 0.3 * uWet * cloth;',
          '  } else if (kd == 1) {',
          '    vec2 d = vUv - 0.5; float r = length(d) * 2.0;',
          '    float front = smoothstep(0.7, 0.8, vKitUv.x);',
          '    vec3 sclera = vec3(0.62, 0.57, 0.53);',
          '    float ang = atan(d.y, d.x);',
          '    vec3 iris = uIris * (0.65 + 0.5 * vnoise(vec2(ang * 9.0, r * 30.0))) * mix(1.0, 0.45, smoothstep(0.32, 0.46, r));',
          '    col = mix(sclera, iris, front * (1.0 - smoothstep(0.44, 0.48, r)));',
          '    col = mix(col, vec3(0.01), front * (1.0 - smoothstep(0.15, 0.18, r)));',
          '    kitRough = 0.07; kitSpec = 2.3;',   // cornea gloss: crisp key highlight, strong env pickup
          '  } else if (kd == 2) {',
          '    float strand = vnoise(vec2(vUv.x * 1400.0, vUv.y * 90.0));',
          '    float clump = vnoise(vec2(vUv.x * 260.0, vUv.y * 40.0));',
          '    col = uHair * (0.55 + 0.35 * strand + 0.25 * clump) * (1.0 - 0.3 * uWet);',
          '    kitRough = mix(0.68, 0.32, uWet); kitSpec = 0.7 + 0.8 * uWet; gNrm = 0.3;',
          '  } else if (kd == 4) {',
          '    float h = vUv.x;',
          '    col = h < 0.075 ? uSole : uBoot;',
          '    float swoosh = abs(h - 0.2 - (vUv.y - 0.5) * 0.35);',
          '    if (swoosh < 0.022 && h > 0.1) col = uSole;',
          '    if (h > 0.6) col = uBoot * 0.85;',
          '    kitRough = h < 0.075 ? 0.6 : 0.3; kitSpec = 1.3; gNrm = 0.25;',
          '  } else {',
          '    float pad = step(0.5, fract(vUv.x * 60.0 + vUv.y * 4.0));',
          '    col = mix(uCap, uCap * 0.82, pad); kitRough = 0.6; gNrm = 0.2;',
          '  }',
          '  diffuseColor.rgb *= col * mix(0.35, 1.0, vAo);',
          '}',
        ].join('\n'))
        // baked tangent-space normal map, scaled per part by gNrm (0 on eyes/boots, full on skin)
        .replace('#include <normal_fragment_maps>', [
          '#ifdef USE_TANGENT',
          '  vec3 mapN = texture2D(normalMap, vUv).xyz * 2.0 - 1.0;',
          '  mapN.xy *= normalScale * gNrm;',
          '  normal = normalize(vTBN * mapN);',
          '#endif',
        ].join('\n'))
        // skin shading: wrapped diffuse fill with a reddened terminator (SSS-lite) on skin only,
        // layered over the standard direct lighting; cloth and kit keep the plain BRDF.
        .replace('#include <lights_physical_pars_fragment>', [
          '#include <lights_physical_pars_fragment>',
          'void RE_Direct_Wrap(const in IncidentLight directLight, const in GeometricContext geometry, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {',
          '  RE_Direct_Physical(directLight, geometry, material, reflectedLight);',
          '  float ndl = dot(geometry.normal, directLight.direction);',
          '  float w = 0.35 * gSkin;',
          '  float fill = clamp((ndl + w) / (1.0 + w), 0.0, 1.0) - clamp(ndl, 0.0, 1.0);',
          '  float red = clamp(1.0 - abs(ndl) * 2.2, 0.0, 1.0);',
          '  reflectedLight.directDiffuse += fill * directLight.color * material.diffuseColor * mix(vec3(1.0), vec3(1.5, 0.42, 0.32), red * 0.7) * RECIPROCAL_PI;',
          '}',
          '#undef RE_Direct',
          '#define RE_Direct RE_Direct_Wrap',
        ].join('\n'))
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = kitRough;')
        .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectSpecular *= mix(0.4, 1.0, vAo) * kitSpec;')
        .replace('#include <tonemapping_fragment>', [
          '{ float fr = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);',
          '  gl_FragColor.rgb += uRim * pow(fr, 3.0) * 0.6;',
          '  if (vKind > 1.5 && vKind < 2.5) gl_FragColor.rgb *= mix(1.0, 0.55, pow(fr, 1.6)); }',
          '#include <tonemapping_fragment>',
        ].join('\n'));
    };
    m.customProgramCacheKey = () => 'athlete-v3';
    m.userData.U = U;
    return m;
  }

  function depthMaterial(U) {
    const m = new THREE.MeshDepthMaterial({ skinning: true, morphTargets: true, depthPacking: THREE.RGBADepthPacking });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uParts = U.uParts;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 extra; uniform float uParts[6]; varying float vHide;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHide = 0.0; for (int i = 0; i < 6; i++) { if (i == int(extra.x + 0.5) && uParts[i] < 0.5) vHide = 1.0; }')
        .replace('#include <project_vertex>', '#include <project_vertex>\nif (vHide > 0.5) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);');
    };
    m.customProgramCacheKey = () => 'athlete-depth-v1';
    return m;
  }

  // ---------- a stable look per player (seeded by name, nudged by nationality) ----------
  const ORIGIN = { FIJ: 'pacific', SAM: 'pacific', TGA: 'pacific', NZL: 'mixed', AUS: 'mixed', RSA: 'mixed', FRA: 'mixed', ENG: 'mixed', JPN: 'asian', ARG: 'latin', URU: 'latin', COD: 'african', CIV: 'african', SEN: 'african', CMR: 'african', NAM: 'mixed', GEO: 'euro', ITA: 'euro', IRL: 'euro', SCO: 'euro', WAL: 'euro', ROU: 'euro', POR: 'euro', ESP: 'euro', MDA: 'euro' };
  function lookFor(p) {
    const name = (p && p.name) || 'Player', h = hashStr(name), r = (k) => ((h >>> k) & 255) / 255;
    const origin = ORIGIN[p && p.nat] || 'euro';
    let skin, african = 0, asian = 0, heavy = r(25) * 0.25;
    if (origin === 'pacific') { skin = 4 + Math.floor(r(3) * 3); african = 0.35 + r(5) * 0.3; asian = 0.15; heavy = 0.42 + r(25) * 0.33; }
    else if (origin === 'african') { skin = 6 + Math.floor(r(3) * 3); african = 0.8 + r(5) * 0.2; }
    else if (origin === 'asian') { skin = 1 + Math.floor(r(3) * 3); asian = 0.75 + r(5) * 0.25; }
    else if (origin === 'latin') { skin = 1 + Math.floor(r(3) * 4); }
    else if (origin === 'mixed') { const k = r(3); if (k < 0.34) { skin = 5 + Math.floor(r(9) * 4); african = 0.6 + r(5) * 0.4; heavy = Math.max(heavy, 0.3 + r(9) * 0.3); } else { skin = Math.floor(r(9) * 4); } }
    else skin = Math.floor(r(3) * 4);
    skin = clamp(skin, 0, SKINS.length - 1);
    const darkHair = skin >= 4 || origin === 'asian' || r(11) < 0.55;
    // auburn runs through the northern euro squads; everyone else spans near-black to sun-bleached
    const ginger = origin === 'euro' && skin < 3 && r(33) < 0.14;
    const hair = ginger ? HAIRS[8] : darkHair ? HAIRS[Math.floor(r(13) * 4)] : HAIRS[3 + Math.floor(r(13) * 7)];
    const fwd = ['PR', 'HK', 'LK', 'FL', 'N8'].includes(p && p.pos);
    let style = 'short';
    const s = r(17);
    if (african > 0.5 && s < 0.35) style = 'afro';
    else if (s < 0.2) style = 'buzz';
    else if (s < 0.32) style = 'medium';
    else if (s < 0.38) style = 'bald';
    if (fwd && r(19) < 0.22) style = 'cap';
    // shaved heads grow full beards, islanders and forwards wear them; the rest spread across stubble and clean
    const bs = r(21), shaved = style === 'bald' || style === 'buzz' || style === 'cap';
    const beard = bs < (shaved ? 0.48 : 0.26) || (fwd && bs < 0.4) ? 'full' : bs < 0.62 ? 'stubble' : 'clean';
    return {
      skin: SKINS[skin], hair, iris: IRIS[skin >= 4 || darkHair ? Math.floor(r(23) * 3) : Math.floor(r(23) * IRIS.length)],
      african, asian, heavy: fwd ? Math.max(heavy, 0.55 + r(25) * 0.45) : heavy, face: r(27), style, beard,
      brow: 0.7 + r(31) * 0.3,
      nose: (r(4) - 0.5) * 2, smile: 0,
      height: (p && p.pos === 'LK' ? 1.05 : p && p.pos === 'SH' ? 0.95 : 1) * (0.95 + r(29) * 0.1),
    };
  }

  // ---------- the rig ----------
  const LOCO = [ // clip, reference ground speed (m/s), stride cycles per clip
    ['Idle_Loop', 0], ['Walk_Loop', 1.35], ['Jog_Fwd_Loop', 3.6], ['Sprint_Loop', 7.0],
  ];
  class Rig {
    constructor(opts = {}) {
      const geo = geometry();
      const sk = skeleton();
      this.shirtCanvas = opts.shirtCanvas || document.createElement('canvas');
      if (!opts.shirtCanvas) { this.shirtCanvas.width = this.shirtCanvas.height = 512; }
      this.shirtTex = new THREE.CanvasTexture(this.shirtCanvas);
      this.shirtTex.anisotropy = 8;
      this.mat = makeMaterial(this.shirtTex);
      this.U = this.mat.userData.U;
      const mesh = new THREE.SkinnedMesh(geo, this.mat);
      mesh.add(sk.root);
      mesh.updateMatrixWorld(true);
      mesh.bind(new THREE.Skeleton(sk.bones));
      mesh.frustumCulled = false;
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.customDepthMaterial = depthMaterial(this.U);
      mesh.morphTargetInfluences = MORPHS.map(() => 0);
      this.mesh = mesh; this.bone = sk.by; this.bones = sk.bones;
      this.group = new THREE.Group(); this.group.add(mesh);
      this.mixer = new THREE.AnimationMixer(mesh);
      this.act = {};
      const C = clips();
      for (const name of Object.keys(C)) this.act[name] = this.mixer.clipAction(C[name]);
      // locomotion actions all run, weighted: legs/hips on the split clips, the arm swing on its own channel
      this.loco = LOCO.map(([n, sp]) => ({ a: this.act[n + '@legs'], speed: sp, dur: C[n].duration, w: 0 }));
      this.armsA = LOCO.map(([n]) => ({ a: this.act[n + '@arms'], dur: C[n].duration }));
      for (const l of this.loco) { l.a.play(); l.a.setEffectiveWeight(0); }
      for (const l of this.armsA) { l.a.play(); l.a.setEffectiveWeight(0); }
      this.loco[0].a.setEffectiveWeight(1);
      this.armsA[0].a.setEffectiveWeight(1);
      this.phase = Math.random();
      this.effort = 0;       // smoothed running effort 0..1, drives the sprint/tired face
      this._w = [0, 0, 0, 0];
      this.over = null;      // active full-body one-shot / loop override {a, w, target, fade}
      this.overs = [];       // previous overrides still fading out (crossfade, no pop)
      this.upper = null;     // active upper-body layer
      this.uppers = [];      // previous layers still fading out
      this._overW = 0;       // total override weight, read by locomote (one frame stale, as before)
      this._q = new THREE.Quaternion(); this._q2 = new THREE.Quaternion(); this._v = new THREE.Vector3();
      this.look = null;
    }
    setLook(look) {
      this.look = look;
      // the LOD has no afro / medium / full-beard shells: closest look it can show
      if (this.lodOn) look = Object.assign({}, look, { style: look.style === 'afro' || look.style === 'medium' ? 'short' : look.style, beard: look.beard === 'full' ? 'stubble' : look.beard });
      const U = this.U;
      setLin(U.uSkin.value, look.skin); setLin(U.uHair.value, look.hair); setLin(U.uIris.value, look.iris);
      const mi = this.mesh.morphTargetInfluences;
      mi[0] = look.african; mi[1] = look.asian; mi[2] = look.heavy; mi[3] = look.face * 0.9;
      mi[4] = look.nose || 0; mi[5] = 0; mi[6] = 0; mi[7] = look.smile || 0;
      const parts = U.uParts.value;
      parts[0] = 1;
      parts[1] = look.style === 'short' ? 1 : 0;
      parts[2] = look.style === 'afro' ? 1 : 0;
      parts[3] = look.style === 'medium' ? 1 : 0;
      parts[4] = look.style === 'cap' ? 1 : 0;
      parts[5] = look.beard === 'full' ? 1 : 0;
      U.uLook.value.set(look.brow != null ? look.brow : 1, look.beard === 'clean' ? 0.18 : look.beard === 'stubble' ? 0.75 : 0.9, look.style === 'buzz' || look.style === 'short' || look.style === 'medium' ? 1 : look.style === 'cap' ? 0.8 : 0, 0);
      this.group.scale.setScalar(look.height || 1);
    }
    // facial expression on top of the look: blink 0..1, open (mouth) 0..1, smile 0..1
    express(o) {
      const mi = this.mesh.morphTargetInfluences;
      if (o.blink != null) mi[5] = o.blink;
      if (o.open != null) mi[6] = o.open;
      if (o.smile != null) mi[7] = o.smile;
    }
    setKit(kit) {
      const U = this.U;
      setLin(U.uShorts.value, kit.shorts); setLin(U.uSocks.value, kit.socks); setLin(U.uTrim.value, kit.stripe);
      setLin(U.uCap.value, kit.cap || kit.stripe);
      setLin(U.uBoot.value, kit.boot || '#16161a'); setLin(U.uSole.value, kit.sole || '#f2f2f2');
    }
    // speed in m/s; returns nothing. Blends idle/walk/jog/sprint with a shared stride phase.
    locomote(speed, dt, opts = {}) {
      const L = this.loco, w = this._w;
      // pick the two gaits that bracket the speed
      w[0] = 0; w[1] = 0; w[2] = 0; w[3] = 0;
      if (speed < 0.25) w[0] = 1;
      else if (speed < L[1].speed) { const t = (speed - 0.25) / (L[1].speed - 0.25); w[0] = 1 - t; w[1] = t; }
      else if (speed < L[2].speed) { const t = (speed - L[1].speed) / (L[2].speed - L[1].speed); w[1] = 1 - t; w[2] = t; }
      else if (speed < L[3].speed) { const t = (speed - L[2].speed) / (L[3].speed - L[2].speed); w[2] = 1 - t; w[3] = t; }
      else w[3] = 1;
      if (opts.sprint && speed > 4) { const k = clamp((speed - 4) / 2, 0, 1) * 0.5; for (let i = 0; i < 4; i++) w[i] = i === 3 ? w[i] + k : w[i] * (1 - k); }
      // stride frequency: weighted by the moving gaits, scaled to hit the ground speed
      let cyc = 0, ws = 0;
      for (let i = 1; i < 4; i++) { if (w[i] > 0) { cyc += w[i] * (speed / L[i].speed) / L[i].dur; ws += w[i]; } }
      const k = this.smooth || (this.smooth = [1, 0, 0, 0]);
      const f = Math.min(1, dt * 10);
      for (let i = 0; i < 4; i++) k[i] += (w[i] - k[i]) * f;
      // heavy men run with a longer, slower stride; backs stay light on their feet
      const hv = this.look ? clamp(this.look.heavy || 0, 0, 1) : 0;
      // effort ramps up fast with speed and drains slowly, so the tired face lingers after a sprint
      const eT = clamp(speed / 6, 0, 1);
      this.effort += (eT - this.effort) * Math.min(1, dt * (eT > this.effort ? 7 : 1.1));
      if (ws > 0) this.phase = (this.phase + dt * cyc / ws * Math.max(0.6, (opts.cadence || 1) * (1 - hv * 0.07))) % 1;
      const fade = 1 - this._overW;
      for (let i = 0; i < 4; i++) {
        const l = L[i];
        l.a.setEffectiveWeight(k[i] * fade);
        if (i > 0) l.a.time = ((this.phase + (l.off || 0)) % 1) * l.dur;
      }
      L[0].a.timeScale = 1;
    }
    // play a full-body clip on top of locomotion: {loop, fade, speed, hold}
    play(name, o = {}) {
      const a = this.act[name];
      if (!a) return;
      if (this.over && this.over.name === name && !o.restart) { this.over.target = 1; return; }
      a.reset(); a.setLoop(o.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = true;
      a.timeScale = o.speed || 1; a.play(); a.setEffectiveWeight(0);
      if (o.at != null) a.time = o.at;
      // the previous override crossfades out instead of stopping dead (a pose pop at every mode change)
      let w0 = 0;
      if (this.over) { this.over.target = 0; this.over.fade = Math.min(this.over.fade, o.fade || 0.15); this.overs.push(this.over); }
      // the same clip may still be fading out (a mode flip A-B-A): take over its weight seamlessly
      for (let i = this.overs.length - 1; i >= 0; i--) if (this.overs[i].name === name) { w0 = Math.max(w0, this.overs[i].w); this.overs.splice(i, 1); }
      this.over = { name, a, w: w0, target: 1, fade: o.fade || 0.15 };
    }
    stop(fade) { if (this.over) { this.over.target = 0; if (fade) this.over.fade = fade; } }
    // upper-body layer (arms/torso) over whatever the legs are doing
    layer(name, weight = 1, o = {}) {
      const a = name ? this.act[name + '@upper'] || this.act[name] : null;
      if (this.upper && this.upper.a !== a) { this.upper.target = 0; this.uppers.push(this.upper); this.upper = null; }
      if (!a) return;
      if (!this.upper) {
        // the same clip may still be fading out (a carry/tuck flip): inherit its weight
        let w0 = 0;
        for (let i = this.uppers.length - 1; i >= 0; i--) if (this.uppers[i].a === a) { w0 = Math.max(w0, this.uppers[i].w); this.uppers.splice(i, 1); }
        a.reset(); a.setLoop(o.once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = true; a.play(); a.setEffectiveWeight(w0);
        a.timeScale = o.speed || 1;
        if (o.at != null) a.time = o.at;
        this.upper = { a, w: w0, target: weight };
      } else this.upper.target = weight;
    }
    update(dt) {
      let overW = 0;
      const o = this.over;
      if (o) {
        o.w += clamp(o.target - o.w, -dt / o.fade, dt / o.fade);
        o.a.setEffectiveWeight(o.w);
        if (o.target === 0 && o.w <= 0) { o.a.stop(); this.over = null; }
        else overW = o.w;
      }
      for (let i = this.overs.length - 1; i >= 0; i--) {
        const f = this.overs[i];
        f.w += clamp(f.target - f.w, -dt / f.fade, dt / f.fade);
        overW += f.w;
        if (f.w <= 0) { f.a.stop(); this.overs.splice(i, 1); }
        else f.a.setEffectiveWeight(f.w);
      }
      this._overW = overW = Math.min(1, overW);
      let upperW = 0;
      const u = this.upper;
      if (u) {
        u.w += clamp(u.target - u.w, -dt / 0.12, dt / 0.12);
        if (u.target === 0 && u.w <= 0) { u.a.stop(); this.upper = null; }
        else {
          // a pose layer over a full-body clip (the dive's ball reach) has to win the arms:
          // the mixer averages by weight, so lean on it
          u.a.setEffectiveWeight(u.w * (1 + 7 * overW));
          upperW = u.w;
        }
      }
      for (let i = this.uppers.length - 1; i >= 0; i--) {
        const f = this.uppers[i];
        f.w += clamp(-f.w, -dt / 0.12, dt / 0.12);
        upperW += f.w;
        if (f.w <= 0) { f.a.stop(); this.uppers.splice(i, 1); }
        else f.a.setEffectiveWeight(f.w * (1 + 7 * overW));
      }
      upperW = Math.min(1, upperW);
      // the gait's arm swing ducks under the pose layers and the full-body overrides
      const k = this.smooth || [1, 0, 0, 0];
      const duck = (1 - overW) * (1 - upperW);
      for (let i = 0; i < 4; i++) {
        const l = this.armsA[i];
        l.a.setEffectiveWeight(k[i] * duck);
        if (i > 0 && this.smooth) l.a.time = ((this.phase + (l.off || 0)) % 1) * l.dur;
      }
      this.mixer.update(dt);
      // face micro-expression, driven by the running effort alone (speed into locomote):
      // sprint = mouth open and squinting with the stride, effort drains the grin
      const e = this.effort;
      if (e > 0.01) {
        const mi = this.mesh.morphTargetInfluences;
        mi[6] = clamp(mi[6] + e * e * (0.34 + 0.12 * Math.sin(this.phase * 12.566)), 0, 1);
        mi[5] = clamp(mi[5] + e * 0.2 * (1 - mi[5]), 0, 1);
        mi[7] = clamp(mi[7] * (1 - 0.85 * e), 0, 1);
      }
      // heavy men roll their shoulders with the stride; the head steadies itself
      if (!this._overW && this.smooth) {
        const mv = this.smooth[1] + this.smooth[2];
        if (mv > 0.05) {
          const hv = this.look ? clamp(this.look.heavy || 0, 0, 1) : 0;
          const sway = Math.sin(this.phase * 6.2832) * (0.022 + 0.05 * hv) * mv;
          this.turn('spine_002', Z_AXIS, sway);
          if (sway > 0.001 || sway < -0.001) this.turn('neck', Z_AXIS, -sway * 0.5);
        }
      }
    }
    // rotate a bone about an axis given in the rig's (character) space, after the mixer has run
    turn(name, axis, ang) {
      const b = this.bone[name]; if (!b || !ang) return;
      const pq = this._q2, inv = this._q3 || (this._q3 = new THREE.Quaternion());
      b.parent.updateMatrixWorld(true);
      // parent orientation relative to the mesh
      const m = this._m || (this._m = new THREE.Matrix4());
      pq.setFromRotationMatrix(m.copy(this.mesh.matrixWorld).invert().multiply(b.parent.matrixWorld));
      const r = this._q.setFromAxisAngle(this._v.copy(axis).normalize(), ang);
      // local' = pq^-1 * r * pq * local
      b.quaternion.premultiply(inv.copy(pq).invert().multiply(r).multiply(pq));
    }
  }

  // stride alignment: shift each moving gait so its left foot plants at the same phase
  function alignGaits(rig) {
    const foot = rig.bone.foot_L, v = new THREE.Vector3();
    for (let i = 1; i < 4; i++) {
      const l = rig.loco[i];
      for (const m of rig.loco) m.a.setEffectiveWeight(m === l ? 1 : 0);
      let best = -1e9, bt = 0;
      for (let k = 0; k < 24; k++) {
        l.a.time = (k / 24) * l.dur; rig.mixer.update(0);
        rig.mesh.updateMatrixWorld(true); foot.getWorldPosition(v);
        if (v.z > best) { best = v.z; bt = k / 24; }
      }
      l.offTime = bt;
    }
    for (const l of rig.loco.slice(1)) l.off = l.offTime;
  }
  let OFFS = null;
  function create(opts) {
    const r = new Rig(opts);
    if (!OFFS) { alignGaits(r); OFFS = r.loco.map((l) => l.off || 0); }
    r.loco.forEach((l, i) => (l.off = OFFS[i]));
    r.armsA.forEach((l, i) => (l.off = OFFS[i]));
    return r;
  }

  // the decoded region/eyebrow/stubble/scalp mask as RGBA bytes (for baking static figures on the CPU)
  let MASKPIX = null;
  function maskPixels() {
    if (MASKPIX) return MASKPIX;
    const img = MASKS && MASKS.ok && MASKS.near.image;
    if (!img) return null;
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
    return (MASKPIX = { w: c.width, h: c.height, data: ctx.getImageData(0, 0, c.width, c.height).data });
  }

  // swap a rig between the full mesh and the light one (same skeleton, same morph list, so the binding stays valid)
  function setLod(rig, on) {
    on = !!on;
    if (rig.lodWant === on && rig.lodOn === on) return;
    rig.lodWant = on;
    const apply = () => {
      if (rig.lodWant !== on) return;
      const g = geometry(on);
      if (!g) return;
      rig.mesh.geometry = g; rig.lodOn = on;
      if (rig.look) rig.setLook(rig.look);
    };
    if (on && !R.ATHLETE_LOD) lod().then(apply); else apply();
  }

  R.Athlete = { available, create, lookFor, clips, geometry, lod, setLod, maskPixels, maskTexture: () => (MASKS && MASKS.ok ? MASKS.near : null), SKINS, HAIRS, MORPHS, ready: () => (available() ? masks().ready : Promise.reject(new Error('no athlete data'))), isReady: () => !!(MASKS && MASKS.ok) };
})(typeof window !== 'undefined' ? window : globalThis);
