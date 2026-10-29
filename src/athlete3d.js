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
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Array.from(b64(m.si)), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(Array.from(b64(m.sw), (x) => x / 255)), 4));
    // part (hair style / beard id), kind (body, eye, hair, cap), baked ambient occlusion: one attribute (16-attribute GPUs)
    const pa = b64(m.part), ki = b64(m.kind), ao = b64(m.ao), ex = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { ex[i * 3] = pa[i]; ex[i * 3 + 1] = ki[i]; ex[i * 3 + 2] = ao[i] / 255; }
    g.setAttribute('extra', new THREE.BufferAttribute(ex, 3));
    g.setIndex(new THREE.BufferAttribute(m.idx32 ? view(m.idx, Uint32Array) : view(m.idx, Uint16Array), 1));
    g.morphAttributes.position = MORPHS.map((k) => {
      const sp = m.morphs[k], o = new Float32Array(n * 3);
      const ix = n >= 65536 ? view(sp.i, Uint32Array) : view(sp.i, Uint16Array), d = view(sp.d, Int16Array);
      for (let j = 0; j < sp.n; j++) { const v = ix[j] * 3; o[v] = d[j * 3] / 10000; o[v + 1] = d[j * 3 + 1] / 10000; o[v + 2] = d[j * 3 + 2] / 10000; }
      return new THREE.BufferAttribute(o, 3);
    });
    g.morphTargetsRelative = true;
    g.computeBoundingSphere();
    g.boundingSphere.radius = 2.2;
    if (low) GEO_LOD = g; else GEO = g;
    return g;
  }

  // textures embedded in athlete.js as data URLs (file:// safe): the region/face mask, the skin detail ratio maps
  // (MakeHuman CC0 skins, see tools/athlete/mh_build.py detail_maps) and the hair/brow/lash atlas (R lum, G alpha)
  // neutral 1x1 placeholder until the image decodes (ratio 1.0 = sqrt(0.5) = 181; hair alpha 0)
  const PLACE = (css) => { const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d'); x.fillStyle = css; x.fillRect(0, 0, 1, 1); const t = new THREE.Texture(c); t.needsUpdate = true; return t; };
  function masks() {
    if (MASKS) return MASKS;
    const d = data();
    const img = new Image();
    const near = new THREE.Texture(img), lin = new THREE.Texture(img);
    near.magFilter = near.minFilter = THREE.NearestFilter; near.generateMipmaps = false;
    lin.anisotropy = 4;
    const load = (src, tex, onDone) => new Promise((ok) => {
      if (!src) return ok();
      const im = new Image();
      im.onload = () => { tex.image = im; tex.needsUpdate = true; if (onDone) onDone(); ok(); };
      im.onerror = () => ok();
      im.src = src;
    });
    const mk = (css) => { const t = PLACE(css); t.anisotropy = 4; return t; };
    const detail = mk('rgb(181,181,181)'), detail2 = mk('rgb(128,128,128)'), hair = mk('rgb(128,0,128)');
    const ready = Promise.all([
      new Promise((ok) => { img.onload = () => { near.needsUpdate = true; lin.needsUpdate = true; ok(); }; img.src = d.mask; }),
      load(d.detail, detail), load(d.detail2, detail2), load(d.hair, hair),
    ]).then(() => { MASKS.ok = true; });
    return (MASKS = { near, lin, detail, detail2, hair, ready });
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
      uDetail: { value: mk.detail }, uDetail2: { value: mk.detail2 }, uHairT: { value: mk.hair },
      uParts: { value: [1, 1, 0, 0, 0, 0] }, uRim: { value: new THREE.Color(0, 0, 0) }, uWet: { value: 0 }, uDirt: { value: 0 }, uEffort: { value: 0 },
    });
    const m = new THREE.MeshStandardMaterial({ map: mk.lin, skinning: true, morphTargets: true, roughness: 0.6, metalness: 0 });
    // hair, brows and lashes are alpha-textured cards: alpha-to-coverage (MSAA) gives soft, order-independent edges;
    // everything else writes alpha 1 so it is unaffected
    m.alphaToCoverage = true;
    m.extensions = { derivatives: true };
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 kituv; attribute vec3 extra;\nuniform float uParts[6];\nvarying vec2 vKitUv; varying float vKind, vAo, vHide, vTY; varying vec3 vObjN, vObjP;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKitUv = kituv; vKind = extra.y; vAo = extra.z; vObjN = normal; vTY = position.y; vObjP = position;\nvHide = 0.0; for (int i = 0; i < 6; i++) { if (i == int(extra.x + 0.5) && uParts[i] < 0.5) vHide = 1.0; }')
        .replace('#include <project_vertex>', '#include <project_vertex>\nif (vHide > 0.5) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', [
          '#include <common>',
          'uniform sampler2D uMaskN, uShirt, uDetail, uDetail2, uHairT; uniform vec3 uSkin, uHair, uShorts, uSocks, uTrim, uBoot, uSole, uIris, uCap, uRim; uniform vec4 uLook; uniform float uWet, uDirt, uEffort;',
          'varying vec2 vKitUv; varying float vKind, vAo, vHide, vTY; varying vec3 vObjN, vObjP;',
          'float gSkin = 0.0, gCloth = 0.0, gFold = 0.0, gSpecOcc = 1.0;',   // set in main(), read by the lighting wrappers (file scope)
          'float hsh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
          'float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hsh(i), hsh(i + vec2(1, 0)), f.x), mix(hsh(i + vec2(0, 1)), hsh(i + vec2(1, 1)), f.x), f.y); }',
          // detail fade: 1 while a pattern of coordinate p is well sampled, 0 once its period nears a pixel
          // (the anti-shimmer rule: nothing finer than ~3 px survives at broadcast distance)
          '#if defined(GL_OES_standard_derivatives) || __VERSION__ >= 300',
          '#define HAS_DERIV 1',
          'float aaFade(vec2 p) { vec2 w = fwidth(p); return 1.0 - smoothstep(0.18, 0.4, max(w.x, w.y)); }',
          'float aaAlpha(float a, float cut) { return clamp((a - cut) / max(fwidth(a), 1e-4) * 0.7 + 0.5, 0.0, 1.0); }',
          // hair cards: the texture's soft alpha up close; once the atlas is minified (texels per pixel > 1) the alpha
          // is sharpened around the cut so mip-averaged fringes keep their coverage instead of thinning out
          'float hairAlpha(float a, float cut, vec2 uv) { float k = clamp(max(fwidth(uv.x), fwidth(uv.y)) * 1024.0 - 0.6, 0.0, 1.0); return mix(smoothstep(cut * 0.3, cut * 1.6, a), aaAlpha(a, cut), k); }',
          '#else',
          'float aaFade(vec2 p) { return 0.0; }',
          'float aaAlpha(float a, float cut) { return smoothstep(cut - 0.15, cut + 0.15, a); }',
          'float hairAlpha(float a, float cut, vec2 uv) { return smoothstep(cut * 0.4, cut * 1.4, a); }',
          '#endif',
          'float lum3(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }',
          // skin: the MakeHuman skin as a colour RATIO over the player's tone (redder face/hands, lips, lids, knuckles),
          // mip-mapped, so it is a smooth tone at broadcast distance and real features in a close-up; then the painted
          // stubble shadow, scalp-under-the-hair and brow density from the face mask
          'vec3 skinTone(vec2 uv, vec4 ml, out float occ) {',
          '  vec3 dt = texture2D(uDetail, uv).rgb; dt = dt * dt * 2.0;',
          '  float dk = texture2D(uDetail2, uv).r * 2.0;',
          '  float dark = smoothstep(0.16, 0.035, lum3(uSkin));',
          '  vec3 chroma = dt / max(lum3(dt), 0.05);',
          '  vec3 ratio = mix(dt, dk * mix(vec3(1.0), chroma, 0.45), dark);',
          '  occ = clamp(lum3(ratio) * 1.15, 0.45, 1.0);',
          '  vec3 col = uSkin * mix(vec3(1.0), ratio, 0.9);',
          '  float ne = vnoise(uv * 36.0);',
          // stubble: an even shadow at distance, fine dots up close (was a blotchy noise that read as dirt)
          '  vec2 sp = uv * 1800.0; float dots = mix(0.55, smoothstep(0.3, 0.75, vnoise(sp)), aaFade(sp));',
          '  col = mix(col, uHair * 0.5, clamp(ml.b * uLook.y * (0.3 + 0.6 * dots) * (0.85 + 0.15 * ne), 0.0, 0.85));',
          '  col = mix(col, uHair * 0.85, clamp(ml.a * uLook.z * (0.8 + 0.2 * ne), 0.0, 1.0));',     // scalp under the hair, buzz cut
          '  col = mix(col, uHair * 0.6, clamp(ml.g * uLook.x * 0.6, 0.0, 0.6));',                    // brow density under the brow cards
          '  return col;',
          '}',
        ].join('\n'))
        .replace('#include <map_fragment>', [
          'float kitRough = 0.55; float kitSpec = 1.0;',
          '{',
          '  int kd = int(vKind + 0.5);',
          '  vec4 ml = texture2D(map, vUv);',
          '  vec3 col = uSkin;',
          '  if (kd == 0) {',
          '    float reg = floor(texture2D(uMaskN, vUv).r * 255.0 / 32.0);',
          '    col = skinTone(vUv, ml, gSpecOcc);',
          '    kitRough = 0.52 - 0.12 * uWet - 0.14 * uEffort;',
          '    kitSpec = 0.75 + 0.5 * uEffort;',   // sprint effort reads as sweat: a soft sheen on the skin
          '    gSkin = 1.0;',
          '    if (reg > 6.5) { col = mix(col, uSkin * vec3(0.78, 0.52, 0.5), 0.35); kitRough = 0.4; }',
          '    else if (reg > 5.5) { col = uTrim; kitRough = 0.7; gSkin = 0.0; gCloth = 1.0; gSpecOcc = 1.0; }',
          '    else if (reg > 4.5) { col = uSole; kitRough = 0.45; gSkin = 0.0; gSpecOcc = 1.0; }',
          '    else if (reg > 3.5) { col = uBoot; kitRough = 0.28; kitSpec = 1.4; gSkin = 0.0; gSpecOcc = 1.0; }',
          '    else if (reg > 2.5) {',
          '      float rib = aaFade(vec2(vUv.y * 160.0));',
          '      col = uSocks * (0.93 + 0.07 * rib * (0.5 + 0.5 * sin(vUv.y * 1005.3))); kitRough = 0.9;',
          '      float fold = smoothstep(0.150, 0.172, vTY) - smoothstep(0.196, 0.222, vTY);',   // sock crumpled at the ankle
          '      col *= 1.0 - 0.16 * fold;',
          '      gSkin = 0.0; gCloth = 1.0; gSpecOcc = 1.0;',
          '    }',
          '    else if (reg > 1.5) {',
          '      col = uShorts; kitRough = 0.72; gSkin = 0.0; gCloth = 1.0; gSpecOcc = 1.0;',
          '      gFold = 0.004 * (vnoise(vec2(vObjP.x * 22.0, vObjP.y * 9.0)) - 0.5) * aaFade(vObjP.xy * 22.0);',
          '    }',
          '    else if (reg > 0.5) {',
          '      col = pow(texture2D(uShirt, vKitUv).rgb, vec3(2.2));',                          // approx sRGB -> linear
          '      col *= 1.0 - 0.22 * smoothstep(0.88, 0.99, vKitUv.y);',                         // shadow the collar throws on the jersey
          '      float plk = (1.0 - smoothstep(0.004, 0.012, abs(vKitUv.x - 0.25))) * smoothstep(0.60, 0.75, vKitUv.y);',
          '      col *= 1.0 - 0.15 * plk;',                                                      // button placket down the front
          // knit: a fine two-way rib that fades out before it can alias (was a hard step pattern)
          '      vec2 kp = vec2(vKitUv.x * 700.0, vKitUv.y * 500.0);',
          '      col *= 1.0 - 0.04 * aaFade(kp) * (0.5 + 0.5 * sin(kp.x * 6.2832) * sin(kp.y * 6.2832));',
          // drape: soft diagonal tension folds from the shoulders and a few horizontal ones at the waist, as a bump
          '      vec3 q = vObjP;',
          '      float fa = sin((q.y * 26.0 + abs(q.x) * 30.0) + 2.0 * vnoise(q.xy * 8.0)) * smoothstep(1.05, 1.3, q.y) * smoothstep(0.08, 0.2, abs(q.x));',
          '      float fb = sin(q.y * 70.0 + 3.0 * vnoise(q.xz * 10.0)) * (1.0 - smoothstep(0.95, 1.08, q.y));',
          '      gFold = (0.0016 * fa + 0.0009 * fb) * aaFade(q.yy * 12.0);',
          '      kitRough = 0.8; gSkin = 0.0; gCloth = 1.0; gSpecOcc = 1.0;',
          '    }',
          '    col = mix(col, col * vec3(0.55, 0.45, 0.32), uDirt * smoothstep(0.35, 0.75, vnoise(vUv * 40.0)) * step(reg, 3.5) * step(0.5, reg));',
          // soaked: cloth darkens and goes satin, skin gets a sheen
          '    float cloth = step(0.5, reg) * step(reg, 3.5);',
          '    col *= 1.0 - uWet * (0.28 * cloth + 0.06);',
          '    kitRough = mix(kitRough, kitRough * (cloth > 0.5 ? 0.62 : 0.85), uWet); kitSpec *= 1.0 + 0.3 * uWet * cloth;',
          '  } else if (kd == 1) {',
          // eye: wet sclera with pink corners, a fibrous iris with a dark limbal ring, the upper lid's shadow
          '    vec2 d = vUv - 0.5; float r = length(d) * 2.0;',
          '    float front = smoothstep(0.7, 0.8, vKitUv.x);',
          '    vec3 sclera = mix(vec3(0.50, 0.46, 0.43), vec3(0.50, 0.30, 0.28), smoothstep(0.55, 1.0, abs(d.x) * 2.0) * 0.6);',
          '    float ang = atan(d.y, d.x);',
          '    float fib = vnoise(vec2(ang * 14.0, r * 6.0)) * 0.6 + vnoise(vec2(ang * 40.0, r * 3.0)) * 0.4 * aaFade(vec2(ang * 6.0, 0.0));',
          '    vec3 iris = uIris * (0.55 + 0.75 * fib) * mix(1.25, 0.5, smoothstep(0.22, 0.45, r));',
          '    iris = mix(iris, uIris * 0.25, smoothstep(0.36, 0.45, r));',                         // limbal ring
          '    col = mix(sclera, iris, front * (1.0 - smoothstep(0.43, 0.47, r)));',
          '    col = mix(col, vec3(0.008), front * (1.0 - smoothstep(0.14, 0.17, r)));',
          '    col *= mix(1.0, 0.45, smoothstep(0.05, 0.6, vObjN.y));',                             // the lid and lashes shade the top
          '    kitRough = 0.06; kitSpec = 1.5;',
          '  } else if (kd == 2) {',
          '    float typ = vKitUv.y; float a = 1.0;',
          '    if (typ > 0.1 && typ < 0.4) {',
          // conform shells (short afro, full beard): blend from the skin (with its painted stubble / scalp) into the
          // hair by coverage, so the edge is a soft hairline, not a hard rim
          '      float so; vec3 sk = skinTone(vUv, ml, so);',
          '      float cov = vKitUv.x;',
          '      if (typ < 0.2) {',
          '        vec2 c1 = vObjP.xy * 260.0, c2 = vObjP.zy * 260.0;',
          '        float coil = (vnoise(c1) * 0.5 + vnoise(c2) * 0.5) * aaFade(c1) + 0.5 * (1.0 - aaFade(c1));',
          '        float tuft = vnoise(vObjP.xz * 70.0 + vObjP.y * 30.0);',
          '        vec3 hc = uHair * (0.55 + 0.5 * coil) * (0.85 + 0.3 * tuft);',
          '        float dens = smoothstep(0.12, 0.5, cov);',
          '        col = mix(sk, hc, dens); kitRough = mix(0.5, 0.9, dens); kitSpec = mix(0.75, 0.2, dens); gSkin = 1.0 - dens;',
          '      } else {',
          '        vec2 bp = vec2(vUv.x * 1400.0, vUv.y * 260.0);',
          '        float strand = vnoise(bp) * aaFade(bp) + 0.5 * (1.0 - aaFade(bp));',
          '        float clump = vnoise(vUv * 160.0);',
          '        vec3 hc = uHair * 0.8 * (0.7 + 0.35 * strand + 0.2 * clump);',
          '        float dens = smoothstep(0.05, 0.8, cov) * (0.8 + 0.2 * clump);',
          '        col = mix(sk, hc, dens); kitRough = mix(0.5, 0.78, dens); kitSpec = mix(0.75, 0.4, dens); gSkin = 1.0 - dens;',
          '      }',
          '    } else {',
          '      vec4 ht = texture2D(uHairT, vUv);',
          '      float L = min(ht.r * 2.0, 1.5);',
          '      if (typ > 0.75) { col = uHair * 0.3 + vec3(0.008); a = hairAlpha(ht.g, 0.3, vUv); kitRough = 0.6; kitSpec = 0.5; }',           // lashes
          '      else if (typ > 0.4) { col = uHair * 0.9 * mix(1.0, L, 0.6); a = hairAlpha(ht.g, 0.15, vUv) * 0.9; kitRough = 0.7; kitSpec = 0.4; }',  // brows
          '      else {',
          '        col = uHair * mix(1.0, L, 0.8);',
          '        a = hairAlpha(ht.g, 0.4, vUv);',
          '        kitRough = mix(0.62, 0.35, uWet); kitSpec = 0.35 + 0.8 * uWet; gSpecOcc = 0.55 + 0.45 * uWet;',
          '      }',
          '      col *= 1.0 - 0.3 * uWet;',
          '    }',
          '    if (a < 0.02) discard;',
          '    diffuseColor.a = a;',
          '  } else if (kd == 4) {',
          '    float h = vUv.x;',
          '    col = h < 0.075 ? uSole : uBoot;',
          '    float swoosh = abs(h - 0.2 - (vUv.y - 0.5) * 0.35);',
          '    if (swoosh < 0.022 && h > 0.1) col = uSole;',
          '    if (h > 0.6) col = uBoot * 0.85;',
          '    kitRough = h < 0.075 ? 0.6 : 0.3; kitSpec = 1.3;',
          '  } else {',
          '    vec2 pp = vec2(vUv.x * 60.0 + vUv.y * 4.0, 0.0);',
          '    float pad = 0.5 + 0.5 * sin(pp.x * 6.2832) * aaFade(pp);',
          '    col = mix(uCap, uCap * 0.82, pad); kitRough = 0.6;',
          '  }',
          '  diffuseColor.rgb *= col * mix(0.35, 1.0, vAo);',
          '}',
        ].join('\n'))
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = kitRough;')
        // cloth folds as a screen-space bump of the procedural height gFold (no tangents needed)
        .replace('#include <normal_fragment_maps>', [
          '#include <normal_fragment_maps>',
          '#ifdef HAS_DERIV',
          'if (gFold != 0.0) {',
          '  vec3 sX = dFdx(-vViewPosition), sY = dFdy(-vViewPosition);',
          '  vec3 R1 = cross(sY, normal), R2 = cross(normal, sX);',
          '  float fDet = dot(sX, R1) * faceDirection;',
          '  vec3 grad = sign(fDet) * (dFdx(gFold) * R1 + dFdy(gFold) * R2);',
          '  normal = normalize(abs(fDet) * normal - grad);',
          '}',
          '#endif',
        ].join('\n'))
        // wrap diffuse on skin (GDC 2011 "Approximating Translucency"): soft shadow terminator with
        // a reddened rim where light grazes — the cheapest cue that reads as living skin.
        // Cloth gets a soft grazing sheen (fibres catching the light), the cue that it is fabric, not paint.
        .replace('#include <lights_physical_pars_fragment>', [
          '#include <lights_physical_pars_fragment>',
          'void RE_Direct_Wrap(const in IncidentLight directLight, const in GeometricContext geometry, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {',
          '  RE_Direct_Physical(directLight, geometry, material, reflectedLight);',
          '  float ndl = dot(geometry.normal, directLight.direction);',
          '  float w = 0.35 * gSkin;',
          '  float fill = clamp((ndl + w) / (1.0 + w), 0.0, 1.0) - clamp(ndl, 0.0, 1.0);',
          '  float red = clamp(1.0 - abs(ndl) * 2.4, 0.0, 1.0);',
          '  reflectedLight.directDiffuse += fill * directLight.color * material.diffuseColor * mix(vec3(1.0), vec3(1.45, 0.45, 0.35), red * 0.55) * RECIPROCAL_PI;',
          '  float ndv = clamp(dot(geometry.normal, geometry.viewDir), 0.0, 1.0);',
          '  reflectedLight.directDiffuse += gCloth * 0.35 * pow(1.0 - ndv, 4.0) * clamp(ndl + 0.3, 0.0, 1.0) * directLight.color * material.diffuseColor;',
          '}',
          '#undef RE_Direct',
          '#define RE_Direct RE_Direct_Wrap',
        ].join('\n'))
        .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectSpecular *= mix(0.4, 1.0, vAo) * kitSpec * gSpecOcc;\nreflectedLight.directSpecular *= gSpecOcc;')
        .replace('#include <tonemapping_fragment>', [
          '{ float fr = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);',
          '  gl_FragColor.rgb += uRim * pow(fr, 3.0) * 0.6;',
          '  if (vKind > 1.5 && vKind < 2.5 && vKitUv.y < 0.1) gl_FragColor.rgb *= mix(1.0, 0.7, pow(fr, 1.6));',
          // corneal catch-light: a small fixed view-space glint keeps the eyes alive under any light rig
          '  if (vKind > 0.5 && vKind < 1.5) { vec3 hv = normalize(vec3(-0.35, 0.45, 1.0)); gl_FragColor.rgb += vec3(0.55) * pow(max(dot(normalize(normal), hv), 0.0), 260.0) * smoothstep(0.7, 0.8, vKitUv.x); } }',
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
      sh.uniforms.uParts = U.uParts; sh.uniforms.uHairT = U.uHairT;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 extra; attribute vec2 kituv; uniform float uParts[6]; varying float vHide, vHair; varying vec2 vHUv;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHUv = uv; vHair = (extra.y > 1.5 && extra.y < 2.5 && (kituv.y < 0.1 || kituv.y > 0.4)) ? 1.0 : 0.0;\nvHide = 0.0; for (int i = 0; i < 6; i++) { if (i == int(extra.x + 0.5) && uParts[i] < 0.5) vHide = 1.0; }')
        .replace('#include <project_vertex>', '#include <project_vertex>\nif (vHide > 0.5) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);');
      // hair cards cast shadows only where they have strands (no rectangular card shadows on the face)
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uHairT; varying float vHair; varying vec2 vHUv;')
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vHair > 0.5 && texture2D(uHairT, vHUv).g < 0.5) discard;');
    };
    m.customProgramCacheKey = () => 'athlete-depth-v2';
    return m;
  }

  // ---------- a stable look per player (seeded by name, nudged by nationality) ----------
  const ORIGIN = { FIJ: 'pacific', SAM: 'pacific', TGA: 'pacific', NZL: 'mixed', AUS: 'mixed', RSA: 'mixed', FRA: 'mixed', ENG: 'mixed', JPN: 'asian', ARG: 'latin', URU: 'latin', COD: 'african', CIV: 'african', SEN: 'african', CMR: 'african', NAM: 'mixed', GEO: 'euro', ITA: 'euro', IRL: 'euro', SCO: 'euro', WAL: 'euro', ROU: 'euro', POR: 'euro', ESP: 'euro', MDA: 'euro' };
  function seededLook(p) {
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
  // real players: Rugby.LOOKS (src/data/looks.js, read off the card photos by tools/photos/looks.py) overrides
  // skin / hair / style / beard / african / asian, by card id or, failing that, by name (engine players carry the name)
  let LOOK_BY_NAME = null;
  const nkey = (s) => String(s || '').normalize('NFKD').replace(/[^A-Za-z]/g, '').toLowerCase();
  function realLook(p) {
    const L = R.LOOKS; if (!L || !p) return null;
    if (p.id && L[p.id]) return L[p.id];
    if (p.cardId && L[p.cardId]) return L[p.cardId];
    if (!LOOK_BY_NAME) {
      LOOK_BY_NAME = {};
      for (const c of R.CARD_POOL || []) if (L[c.id]) LOOK_BY_NAME[nkey(c.name)] = L[c.id];
      for (const id in L) if (!/^icon-/.test(id)) LOOK_BY_NAME[nkey(id)] = LOOK_BY_NAME[nkey(id)] || L[id];
    }
    return LOOK_BY_NAME[nkey(p.name)] || null;
  }
  function lookFor(p) {
    const look = seededLook(p), o = realLook(p);
    if (!o) return look;
    Object.assign(look, o);
    if (SKINS.indexOf(look.skin) >= 4) look.iris = IRIS[0];
    return look;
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
      // build: look.heavy 0..1 (callers: backs ~0-0.35, forwards 0.5-1). The base mesh is a back-row build, so the
      // morph runs negative for the lean end (wings, scrum-halves) and positive for props
      const hv = clamp(look.heavy || 0, 0, 1);
      mi[0] = look.african; mi[1] = look.asian; mi[2] = hv >= 0.35 ? (hv - 0.35) / 0.65 : -0.45 * (0.35 - hv) / 0.35; mi[3] = look.face * 0.9;
      mi[4] = look.nose || 0; mi[5] = 0; mi[6] = 0; mi[7] = look.smile || 0;
      const parts = U.uParts.value;
      parts[0] = 1;
      parts[1] = look.style === 'short' ? 1 : 0;
      parts[2] = look.style === 'afro' ? 1 : 0;
      parts[3] = look.style === 'medium' ? 1 : 0;
      parts[4] = look.style === 'cap' ? 1 : 0;
      parts[5] = look.beard === 'full' ? 1 : 0;
      U.uLook.value.set(look.brow != null ? look.brow : 1, look.beard === 'clean' ? 0.18 : look.beard === 'stubble' ? 0.75 : 0.9, look.style === 'buzz' || look.style === 'short' || look.style === 'medium' || look.style === 'afro' ? 1 : look.style === 'cap' ? 0.8 : 0, 0);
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
      { const s = w[0] + w[1] + w[2] + w[3]; if (s > 1) for (let i = 0; i < 4; i++) w[i] /= s; }
      const k = this.smooth || (this.smooth = [1, 0, 0, 0]);
      const f = Math.min(1, dt * 10);
      for (let i = 0; i < 4; i++) k[i] += (w[i] - k[i]) * f;
      // stride frequency: the blended pose covers the weighted stride length per cycle (idle = none), so the
      // cadence that keeps the planted foot still is speed / that length. The old weighted average of each
      // gait's own cadence over-spun every walk/jog and jog/sprint blend: the planted foot skated backwards.
      let S = 0, ws = 0;
      for (let i = 1; i < 4; i++) { S += k[i] * L[i].speed * L[i].dur; ws += k[i]; }
      const cyc = ws > 0.001 ? speed / Math.max(S, 0.35 * L[1].speed * L[1].dur) : 0;
      // heavy men run with a longer, slower stride; backs stay light on their feet
      const hv = this.look ? clamp(this.look.heavy || 0, 0, 1) : 0;
      // effort ramps up fast with speed and drains slowly, so the tired face lingers after a sprint
      const eT = clamp(speed / 6, 0, 1);
      this.effort += (eT - this.effort) * Math.min(1, dt * (eT > this.effort ? 7 : 1.1));
      if (this.U) this.U.uEffort.value = this.effort;
      if (ws > 0.001) this.phase = (this.phase + dt * cyc * Math.max(0.6, (opts.cadence || 1) * (1 - hv * 0.07))) % 1;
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
