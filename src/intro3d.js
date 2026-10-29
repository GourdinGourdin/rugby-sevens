// Boot intro, three.js version (src/intro.js is the controller and keeps the 2D SVG cut as the fallback).
// A single still scene (~5 s): on a floodlit night pitch the carrier in black (ball tucked) and the tackler in crimson
// (shoulder dropping) are frozen a stride before contact; the camera makes one slow ease-in-out push-in onto the gold
// ball, the frame goes navy and the ball turns into the Brand mark, which glides into the SEVENS lockup.
// The pose is produced by running the tackle simulation below up to APOSE once (it is never animated on screen).
// Built from the realistic athletes (Rugby.Athlete + the key-framed K_ clips of athlete_clips2.js) with
// procedural bone tweaks on top (impact jolt, shoulder drive, fold), a blade-geometry turf near the camera
// over a textured ground, a defocused bokeh background, DOF + bloom + grade post.
// Everything runs on a warped "action" clock (slow motion at the hit and the bounce), stepped at a fixed
// rate, so a frame is the same whatever the refresh rate. Debug: Rugby.Intro.seek(sec) (forward only).
(function (root) {
  'use strict';
  const R = root.Rugby = root.Rugby || {};
  const THREE = root.THREE;

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, k) => a + (b - a) * k;
  const ease = (k) => k * k * (3 - 2 * k);
  const sm = (a, b, t) => ease(clamp((t - a) / (b - a), 0, 1));
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  // ---------------- timeline (action seconds) ----------------
  const TC = 0.72;            // shoulder meets hips
  const TREL = TC + 0.08;     // ball squirts out of the tuck
  const TFLY = 0.75;          // ball flight time to the first bounce
  const TB = TREL + TFLY;     // first bounce
  const TGND = TC + 0.14;     // tackler drives to ground
  const A_END = TB + 1.0;
  const V_RUN = 7.0, V_TAC = 5.0;
  const TAC_X = 0.58, TAC_Z = 0.28;   // tackler root at contact: a body-width toward the camera, head past the near hip
  // playback rate (action s per real s): the whole shot is slowed (the players cross a fixed frame), deep slow
  // motion at the hit, quicker through the flight, a dip on the bounce, back up for the fade
  const rate = (a) => {
    let r = 0.4 - 0.2 * sm(TC - 0.12, TC, a);                   // 0.2 at the hit
    r += 0.42 * sm(TC + 0.15, TC + 0.4, a);                      // 0.62 through the flight
    r -= 0.22 * sm(TB - 0.2, TB - 0.02, a);                      // 0.4 on the bounce
    r += 0.5 * sm(TB + 0.15, TB + 0.5, a);                       // 0.9 for the roll and fade
    return r;
  };
  const WT = new Float64Array(Math.ceil(A_END * 1000) + 2);
  for (let i = 1; i < WT.length; i++) WT[i] = WT[i - 1] + 0.001 / rate((i - 0.5) * 0.001);
  const realAt = (a) => WT[Math.round(clamp(a, 0, A_END) * 1000)];
  const ACT_END = realAt(A_END), SCENE_END = 3.4;   // the still scene renders until the frame is navy
  function actionAt(t) {
    if (t >= ACT_END) return A_END;
    let lo = 0, hi = WT.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (WT[m] <= t) lo = m; else hi = m; }
    return (lo + (t - WT[lo]) / (WT[hi] - WT[lo])) * 0.001;
  }
  // still intro (~5 s): push-in 0-3.3 s, navy 2.75-3.35, the ball blooms into a glow, the mark rises from it 3.5-3.8, SEVENS 3.95-4.45
  const FADE0 = 2.75, FADE1 = 3.35, MARK0 = 3.3, MARK1 = 3.75, LOGO0 = 3.95, LOGO1 = 4.45;   // the word only after the mark has landed
  const END = 5.1;

  function supported() {
    if (!THREE || !R.Athlete || !R.Athlete.available() || !R.ATHLETE_CLIPS2 || !R.Kit || !THREE.EffectComposer) return false;
    try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
  }

  // ---------------- textures ----------------
  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h || w; return c; }
  // top-down turf: thousands of short blade strokes over a dark loam base, plus a height map for the normals
  function turfTextures() {
    const N = 1024, c = canvas(N), x = c.getContext('2d'), hc = canvas(N), hx = hc.getContext('2d');
    x.fillStyle = '#1f3a17'; x.fillRect(0, 0, N, N);
    hx.fillStyle = '#000'; hx.fillRect(0, 0, N, N);
    for (let i = 0; i < 5200; i++) {   // soil and thatch speckle
      const px = rnd() * N, py = rnd() * N, r = 0.6 + rnd() * 1.6;
      x.fillStyle = rnd() < 0.5 ? 'rgba(52,40,22,.5)' : 'rgba(24,34,14,.6)'; x.fillRect(px, py, r, r);
    }
    x.lineCap = hx.lineCap = 'round';
    for (let i = 0; i < 90000; i++) {
      const px = rnd() * N, py = rnd() * N, a = rnd() * Math.PI * 2, L = 3 + rnd() * 9, wv = rnd();
      const g = 70 + rnd() * 70, rr = g * (0.42 + rnd() * 0.25), bb = g * (0.18 + rnd() * 0.16);
      x.strokeStyle = `rgba(${rr | 0},${g | 0},${bb | 0},${0.55 + rnd() * 0.45})`;
      x.lineWidth = 0.8 + wv * 1.4;
      const dx = Math.cos(a) * L, dy = Math.sin(a) * L;
      for (const ox of [0, -N, N]) for (const oy of [0, -N, N]) {
        if ((ox && px + dx > 0 && px + dx < N && px > 0 && px < N) || (oy && py + dy > 0 && py + dy < N && py > 0 && py < N)) continue;
        x.beginPath(); x.moveTo(px + ox, py + oy); x.lineTo(px + dx + ox, py + dy + oy); x.stroke();
        const hv = 120 + rnd() * 135 | 0; hx.strokeStyle = `rgb(${hv},${hv},${hv})`; hx.lineWidth = x.lineWidth;
        hx.beginPath(); hx.moveTo(px + ox, py + oy); hx.lineTo(px + dx + ox, py + dy + oy); hx.stroke();
      }
    }
    // normal map from the stroke heights
    const hd = hx.getImageData(0, 0, N, N).data, nc = canvas(N), nx = nc.getContext('2d'), out = nx.createImageData(N, N), o = out.data;
    const H = (i, j) => hd[(((j + N) % N) * N + ((i + N) % N)) * 4] / 255;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const sx = (H(i + 1, j) - H(i - 1, j)) * 2.2, sy = (H(i, j + 1) - H(i, j - 1)) * 2.2, l = Math.hypot(sx, sy, 1), k = (j * N + i) * 4;
      o[k] = (-sx / l * 0.5 + 0.5) * 255; o[k + 1] = (sy / l * 0.5 + 0.5) * 255; o[k + 2] = (1 / l * 0.5 + 0.5) * 255; o[k + 3] = 255;
    }
    nx.putImageData(out, 0, 0);
    const map = new THREE.CanvasTexture(c), nrm = new THREE.CanvasTexture(nc);
    for (const t of [map, nrm]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
    map.encoding = THREE.sRGBEncoding;
    return { map, nrm };
  }
  // gold leather ball: u = round the ball, v = tip to tip. Four panels, an ivory lace seam, a navy band, grip pimples
  function ballTextures() {
    const W = 1024, Hh = 512, c = canvas(W, Hh), x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, Hh); g.addColorStop(0, '#C9952F'); g.addColorStop(0.5, '#E8B64C'); g.addColorStop(1, '#C9952F');
    x.fillStyle = g; x.fillRect(0, 0, W, Hh);
    const mr = canvas(W, Hh), m = mr.getContext('2d');   // G = roughness, B = metalness
    m.fillStyle = 'rgb(0,92,190)'; m.fillRect(0, 0, W, Hh);
    const bc = canvas(W, Hh), b = bc.getContext('2d');
    b.fillStyle = '#808080'; b.fillRect(0, 0, W, Hh);
    // grip pimples (bump) with a tint so they catch the light
    for (let yy = 4; yy < Hh; yy += 7) for (let xx = (yy / 7 % 2) * 3.5; xx < W; xx += 7) {
      b.fillStyle = '#d0d0d0'; b.beginPath(); b.arc(xx, yy, 1.9, 0, 7); b.fill();
      x.fillStyle = 'rgba(255,236,180,.12)'; x.fillRect(xx - 1, yy - 1, 2, 2);
    }
    // navy band near one tip (the brand mark's stripe)
    const y0 = Hh * 0.70, y1 = Hh * 0.79;
    x.fillStyle = '#0A0E1A'; x.fillRect(0, y0, W, y1 - y0);
    m.fillStyle = 'rgb(0,150,10)'; m.fillRect(0, y0, W, y1 - y0);
    b.fillStyle = '#7a7a7a'; b.fillRect(0, y0, W, y1 - y0);
    // panel seams
    for (let k = 0; k < 4; k++) {
      const sx = k * W / 4;
      for (const ctx of [x, b]) { ctx.fillStyle = ctx === x ? 'rgba(70,46,10,.85)' : '#3a3a3a'; ctx.fillRect(sx - 2, 0, 4, Hh); ctx.fillRect(sx - 2 + (k ? 0 : W), 0, 4, Hh); }
    }
    // lace seam: ivory cross stitches along u = 0.25 between the shoulders of the ball
    const ls = W * 0.25;
    for (let yy = Hh * 0.33; yy < Hh * 0.62; yy += 11) {
      x.fillStyle = '#F4EFE6'; x.fillRect(ls - 13, yy, 26, 5);
      b.fillStyle = '#f0f0f0'; b.fillRect(ls - 13, yy, 26, 5);
      m.fillStyle = 'rgb(0,170,0)'; m.fillRect(ls - 13, yy, 26, 5);
    }
    const map = new THREE.CanvasTexture(c), mrT = new THREE.CanvasTexture(mr), bump = new THREE.CanvasTexture(bc);
    map.encoding = THREE.sRGBEncoding;
    for (const t of [map, mrT, bump]) { t.anisotropy = 8; t.wrapS = THREE.RepeatWrapping; }
    return { map, mr: mrT, bump };
  }
  // camera-lens bokeh: soft disc with a brighter rim
  function bokehTexture() {
    const N = 128, c = canvas(N), x = c.getContext('2d');
    const g = x.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
    g.addColorStop(0, 'rgba(255,255,255,.55)'); g.addColorStop(0.72, 'rgba(255,255,255,.7)'); g.addColorStop(0.86, 'rgba(255,255,255,.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.beginPath(); x.arc(N / 2, N / 2, N / 2, 0, 7); x.fill();
    return new THREE.CanvasTexture(c);
  }
  function glowTexture() {
    const N = 128, c = canvas(N), x = c.getContext('2d');
    const g = x.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, N, N);
    return new THREE.CanvasTexture(c);
  }

  // ---------------- post ----------------
  const DOF = {
    uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uNear: { value: 0.03 }, uFar: { value: 400 }, uFocus: { value: 3 }, uAperture: { value: 1 }, uMaxBlur: { value: 10 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'uniform sampler2D tDiffuse, tDepth; uniform vec2 uRes; uniform float uNear, uFar, uFocus, uAperture, uMaxBlur; varying vec2 vUv;',
      'float viewZ(vec2 uv) { float d = texture2D(tDepth, uv).r; return uNear * uFar / ((uFar - uNear) * d - uFar); }',
      'float coc(vec2 uv) { float z = -viewZ(uv); return clamp(abs(z - uFocus) / max(z, 0.05) * uAperture, 0.0, 1.0) * uMaxBlur; }',
      'void main() {',
      '  vec4 base = texture2D(tDiffuse, vUv); float c0 = coc(vUv);',
      '  if (c0 < 0.5) { gl_FragColor = base; return; }',
      '  vec3 acc = base.rgb; float ws = 1.0;',
      '  for (int i = 1; i < 33; i++) {',
      '    float fi = float(i), r = sqrt(fi / 32.0) * c0, a = fi * 2.39996;',
      '    vec2 uv = vUv + vec2(cos(a), sin(a)) * r / uRes; float ci = coc(uv);',
      '    float w = smoothstep(r - 1.0, r + 0.5, max(ci, c0 * 0.35));',
      '    vec3 s = texture2D(tDiffuse, uv).rgb; w *= 1.0 + 1.5 * smoothstep(1.2, 3.0, dot(s, vec3(0.33)));',  // bright points bloom into discs
      '    acc += s * w; ws += w;',
      '  }',
      '  gl_FragColor = vec4(acc / ws, base.a);',
      '}',
    ].join('\n'),
  };
  const GRADE = {
    uniforms: { tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 }, uFade: { value: 1 }, uNavy: { value: new THREE.Vector3(0.039, 0.055, 0.102) }, uPunch: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uTime, uFade, uPunch; uniform vec3 uNavy; varying vec2 vUv;',
      'vec3 toSRGB(vec3 c) { c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }',
      'float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
      'void main() {',
      '  vec2 d = vUv - 0.5; float r2 = dot(d, d);',
      '  vec2 off = d * r2 * (0.6 + uPunch * 2.0) * 8.0 / uRes.x;',
      '  vec3 c = vec3(texture2D(tDiffuse, vUv - off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv + off).b);',
      '  c = toSRGB(c);',
      '  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));',
      '  c = mix(vec3(l), c, 1.04);',
      '  c = (c - 0.5) * 1.08 + 0.5;',
      '  c *= mix(vec3(0.93, 0.99, 1.08), vec3(1.05, 1.0, 0.93), smoothstep(0.1, 0.8, l));',   // cool shadows, warm highlights
      '  vec2 dv = d * vec2(uRes.x / uRes.y, 1.0) * 0.85;',
      '  c *= mix(1.0, smoothstep(1.1, 0.2, length(dv)), 0.5);',
      '  c += (hash(vUv * uRes + fract(uTime * 7.31) * 91.7) - 0.5) * 0.028;',
      '  c = mix(uNavy, c, uFade);',
      '  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);',
      '}',
    ].join('\n'),
  };

  // stripe shading shared by the ground and the blades (mown bands across the run)
  const STRIPE = 'float stripeK(vec3 p) { float s = sin(p.x * 0.6283 + 0.6); return 1.0 + 0.09 * smoothstep(-0.25, 0.25, s) - 0.045; }';

  // ---------------- the scene ----------------
  function build(ctl) {
    let gl;
    try {
      gl = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', alpha: false });
    } catch (e) { return null; }
    if (!gl || !gl.getContext()) return null;
    const dpr = Math.min(root.devicePixelRatio || 1, 1.5);
    gl.setPixelRatio(dpr);
    gl.outputEncoding = THREE.sRGBEncoding;
    gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.05;
    gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap;
    gl.setClearColor(0x05070c, 1);
    const cv = gl.domElement; cv.className = 'in3-stage';

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x05070d, 10, 55);
    const cam = new THREE.PerspectiveCamera(30, 16 / 9, 0.03, 400);

    // environment for reflections (ball, boots, skin sheen): dark bowl with hot floodlight panels
    {
      const env = new THREE.Scene();
      env.add(new THREE.Mesh(new THREE.SphereGeometry(20, 24, 12), new THREE.MeshBasicMaterial({ color: 0x0b1020, side: THREE.BackSide })));
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ color: 0x1a3015, side: THREE.DoubleSide }));
      floor.rotation.x = -Math.PI / 2; floor.position.y = -1; env.add(floor);
      const panel = (x, y, z, w, h, c) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })); p.position.set(x, y, z); p.lookAt(0, 0, 0); env.add(p); };
      panel(-9, 9, -12, 6, 2, 0xfff2dc); panel(8, 10, -12, 6, 2, 0xfff2dc); panel(-10, 8, 10, 5, 2, 0xffe6c0); panel(10, 9, 9, 5, 2, 0xe8eeff);
      panel(0, 14, 0, 8, 8, 0x30384a);
      const pm = new THREE.PMREMGenerator(gl);
      scene.environment = pm.fromScene(env, 0.03).texture;
      pm.dispose();
    }

    // lights: warm floodlight key from the camera side, a hard cool-white back light, low navy/green fill
    const hemi = new THREE.HemisphereLight(0x7080a8, 0x16240f, 0.16); scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff0dc, 1.75);
    key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
    const sc = key.shadow.camera; sc.left = -4.5; sc.right = 4.5; sc.top = 4.5; sc.bottom = -4.5; sc.near = 1; sc.far = 60;
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.015; key.shadow.radius = 3;
    scene.add(key); scene.add(key.target);
    const back = new THREE.DirectionalLight(0xe6eeff, 3.4); scene.add(back); scene.add(back.target);
    const side = new THREE.DirectionalLight(0xffe2b8, 0.45); scene.add(side); scene.add(side.target);

    // sky and stands: a dark dome with a lit haze at the horizon and a glow under each floodlight bank
    const dome = new THREE.Mesh(new THREE.SphereGeometry(180, 48, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {},
      vertexShader: 'varying vec3 vD; void main() { vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: [
        'varying vec3 vD;',
        'float hsh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
        'void main() {',
        '  float e = vD.y;',
        '  vec3 top = vec3(0.002, 0.003, 0.008), hz = vec3(0.016, 0.02, 0.032);',
        '  vec3 c = mix(hz, top, smoothstep(0.0, 0.45, e));',
        // the stands: a darker band just above the horizon with faint scattered seat lights
        '  float st = smoothstep(0.0, 0.02, e) * (1.0 - smoothstep(0.1, 0.2, e));',
        '  float az = atan(vD.x, vD.z);',
        '  float sp = step(0.985, hsh(floor(vec2(az * 420.0, e * 420.0))));',
        '  c = mix(c, vec3(0.018, 0.022, 0.032) + sp * vec3(0.12, 0.1, 0.07), st * 0.9);',
        // floodlight glow lobes
        '  for (int i = 0; i < 4; i++) { float fi = float(i); vec3 L = normalize(vec3(-0.75 + fi * 0.5, 0.26 + 0.03 * mod(fi, 2.0), -1.0));',
        '    float g = max(dot(vD, L), 0.0); c += vec3(1.0, 0.93, 0.8) * (pow(g, 300.0) * 0.12 + pow(g, 30.0) * 0.04); }',
        '  gl_FragColor = vec4(c, 1.0);',
        '}',
      ].join('\n'),
    }));
    dome.renderOrder = -10; scene.add(dome);
    // bokeh: floodlight banks and stand lights far behind the action (they are blurred again by the DOF)
    const bokTex = bokehTexture(), glowTex = glowTexture();
    const bokeh = new THREE.Group(); scene.add(bokeh);
    const addBokeh = (x, y, z, s, col, k) => {
      const m = new THREE.SpriteMaterial({ map: bokTex, color: new THREE.Color(col).multiplyScalar(k), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
      const sp = new THREE.Sprite(m); sp.position.set(x, y, z); sp.scale.set(s, s, 1); bokeh.add(sp); return sp;
    };
    for (let i = 0; i < 4; i++) {
      const L = new THREE.Vector3(-0.75 + i * 0.5, 0.26 + 0.03 * (i % 2), -1).normalize().multiplyScalar(150);
      for (let r = 0; r < 2; r++) for (let c = 0; c < 7; c++) addBokeh(L.x + (c - 3) * 3.1 + (r % 2) * 1.5, L.y + r * 2.6, L.z, 2.6, 0xfff1dc, 2.2 + rnd() * 0.8);
      const g = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(0xffe8c8).multiplyScalar(0.9), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      g.position.copy(L); g.position.y += 1.3; g.scale.set(46, 30, 1); g.material.color.multiplyScalar(0.12); bokeh.add(g);
    }
    const TINTS = [0xF4EFE6, 0xF4EFE6, 0xE8B64C, 0xF4EFE6, 0xE5484D, 0x3B6CFF];
    for (let i = 0; i < 70; i++) {
      const az = -1.1 + rnd() * 2.2, d = 110 + rnd() * 40;
      addBokeh(Math.sin(az) * d, 2 + rnd() * 16, -Math.cos(az) * d, 1.6 + rnd() * 3.2, TINTS[(rnd() * TINTS.length) | 0], 0.25 + rnd() * 0.5);
    }

    // ---------------- turf ----------------
    const tt = turfTextures();
    const patchStripe = (m, extra) => {
      m.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;' + (extra ? extra.vh : ''))
          .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (extra ? extra.vb : '') + '\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        if (extra && extra.vn) sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', extra.vn);
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;\n' + STRIPE)
          .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= stripeK(vWP);');
        if (extra && extra.uniforms) Object.assign(sh.uniforms, extra.uniforms);
      };
    };
    const groundMat = new THREE.MeshLambertMaterial({ map: tt.map, color: 0x5d6b52 });
    tt.map.repeat.set(160, 160); tt.nrm.repeat.set(160, 160);
    patchStripe(groundMat);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(480, 480), groundMat);
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
    // a few painted lines far off (touch-in-goal / 22) for scale, softened by the DOF
    const lineMat = new THREE.MeshStandardMaterial({ color: 0xd8d4c8, roughness: 0.9 });
    for (const [x, z, w, d] of [[0, -9.5, 80, 0.1], [11, -30, 0.1, 40]]) { const l = new THREE.Mesh(new THREE.PlaneGeometry(w, d), lineMat); l.rotation.x = -Math.PI / 2; l.position.set(x, 0.002, z); l.receiveShadow = true; scene.add(l); }

    // blades: one merged geometry of triangle blades along the camera's path, sway in the shader
    const uTime = { value: 0 };
    const blades = (() => {
      const areas = [[-4.5, 6, 2, 5.6, 4200], [-4.5, 6, -2, 2, 3000], [-6.5, 8, -8, -2, 1100], [-14, 16, -20, -8, 240]];
      let n = 0; for (const [x0, x1, z0, z1, d] of areas) n += Math.round((x1 - x0) * (z1 - z0) * d);
      const P = new Float32Array(n * 9), C = new Uint8Array(n * 9);
      let k = 0;
      for (const [x0, x1, z0, z1, d] of areas) {
        const cnt = Math.round((x1 - x0) * (z1 - z0) * d);
        for (let i = 0; i < cnt; i++) {
          const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0);
          const h = (0.028 + rnd() * 0.034) * (rnd() < 0.06 ? 1.6 : 1), w = 0.0022 + rnd() * 0.0028, a = rnd() * Math.PI;
          const ca = Math.cos(a) * w, sa = Math.sin(a) * w, lean = rnd() * Math.PI * 2, lk = h * (0.15 + rnd() * 0.35);
          const o = k * 9;
          P[o] = x - ca; P[o + 1] = 0; P[o + 2] = z - sa;
          P[o + 3] = x + ca; P[o + 4] = 0; P[o + 5] = z + sa;
          P[o + 6] = x + Math.cos(lean) * lk; P[o + 7] = h; P[o + 8] = z + Math.sin(lean) * lk;
          // colour: dark at the root, lit green at the tip; some blades yellower or bluer
          const v = rnd(), dry = rnd() < 0.08 ? 1 : 0;
          const tr = 24 + v * 30 + dry * 48, tg = 70 + v * 60 + dry * 22, tb = 14 + v * 16;
          C[o] = C[o + 3] = 7; C[o + 1] = C[o + 4] = 18; C[o + 2] = C[o + 5] = 6;
          C[o + 6] = tr; C[o + 7] = tg; C[o + 8] = tb;
          k++;
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(P, 3));
      g.setAttribute('color', new THREE.BufferAttribute(C, 3, true));
      const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
      patchStripe(m, {
        uniforms: { uTime },
        vh: '\nuniform float uTime;',
        vb: 'float tipK = position.y / 0.06; transformed.x += sin(uTime * 1.7 + position.x * 3.1 + position.z * 2.3) * 0.004 * tipK * tipK; transformed.z += cos(uTime * 1.3 + position.x * 2.2) * 0.003 * tipK * tipK;',
        vn: 'vec3 objectNormal = normalize(vec3(0.0, 1.0, 0.0) + 0.25 * vec3(sin(position.x * 91.0), 0.0, cos(position.z * 77.0)));\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3(1.0, 0.0, 0.0);\n#endif',
      });
      const mesh = new THREE.Mesh(g, m);
      mesh.receiveShadow = true; mesh.frustumCulled = false;
      return mesh;
    })();
    scene.add(blades);

    // ---------------- athletes ----------------
    const A = R.Athlete;
    function athlete(o) {
      const rig = A.create();
      R.ATHLETE_CLIPS2.equip(rig);
      rig.U.uRim.value = new THREE.Color(0.55, 0.52, 0.48);
      R.Kit.drawShirt(rig.shirtCanvas.getContext('2d'), Object.assign({ text: '#F4EFE6' }, o.kit), o.pattern, { name: o.name, num: o.num }, { short: '7S' });
      rig.shirtTex.needsUpdate = true;
      rig.setKit({ shorts: o.kit.shorts, socks: o.kit.socks, stripe: o.kit.stripe, boot: o.boot, sole: o.sole });
      const look = Object.assign(A.lookFor({ name: o.name, nat: o.nat, pos: o.pos }), o.look || {});
      look.height = 1;
      rig.setLook(look);
      const holder = new THREE.Group(); holder.add(rig.group); scene.add(holder);
      rig.mesh.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      return { rig, holder };
    }
    const RUN = athlete({ name: 'Sevens', num: 11, nat: 'FIJ', pos: 'WG', pattern: 'band', boot: '#111216', sole: '#E8B64C',
      kit: { main: '#101318', stripe: '#E8B64C', shorts: '#0d0f14', socks: '#101318' }, look: { style: 'short', beard: 'stubble', heavy: 0.15 } });
    const TAC = athlete({ name: 'Rouge', num: 7, nat: 'FRA', pos: 'FL', pattern: 'band', boot: '#16161a', sole: '#F4EFE6',
      kit: { main: '#B8262E', stripe: '#F4EFE6', shorts: '#F4EFE6', socks: '#B8262E' }, look: { style: 'short', beard: 'full', heavy: 0.55, african: 0, asian: 0 } });
    RUN.rig.phase = +(root.__runPhase || 0.1); TAC.rig.phase = +(root.__tacPhase || 0.6);   // fixed stride phases: the frozen pose is the same every time

    // ---------------- ball ----------------
    const bt = ballTextures();
    const ballGeo = (() => {
      const pts = [], HL = 0.148, RAD = 0.094;
      for (let i = 0; i <= 40; i++) { const y = -HL + (2 * HL * i) / 40, u = y / HL; pts.push(new THREE.Vector2(Math.max(0.003, RAD * Math.pow(Math.max(0, 1 - u * u), 0.68)), y)); }
      const g = new THREE.LatheGeometry(pts, 64);
      g.computeVertexNormals();
      return g;
    })();
    const ballMat = new THREE.MeshStandardMaterial({ map: bt.map, roughnessMap: bt.mr, metalnessMap: bt.mr, bumpMap: bt.bump, bumpScale: 0.0012, roughness: 1, metalness: 1, envMapIntensity: 1.0 });
    const ball = new THREE.Mesh(ballGeo, ballMat); ball.castShadow = true; scene.add(ball);
    const BALL_A = 0.148, BALL_B = 0.094;

    // ---------------- turf debris ----------------
    const debris = (() => {
      const N = 260;
      const clodG = new THREE.DodecahedronGeometry(1, 0);
      const bladeG = new THREE.PlaneGeometry(1, 1);
      const clods = new THREE.InstancedMesh(clodG, new THREE.MeshStandardMaterial({ roughness: 1 }), N);
      const bits = new THREE.InstancedMesh(bladeG, new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide }), N);
      clods.castShadow = true; bits.castShadow = false; clods.frustumCulled = bits.frustumCulled = false;
      const P = [];
      const col = new THREE.Color();
      for (let i = 0; i < N; i++) {
        col.set(rnd() < 0.7 ? '#1c140c' : '#2a1d10').multiplyScalar(0.6 + rnd() * 0.5); clods.setColorAt(i, col);
        col.set(rnd() < 0.5 ? '#2c5a1c' : '#3d6a24').multiplyScalar(0.6 + rnd() * 0.7); bits.setColorAt(i, col);
      }
      scene.add(clods, bits);
      const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
      const hide = new THREE.Matrix4().makeScale(0, 0, 0);
      for (let i = 0; i < N; i++) { clods.setMatrixAt(i, hide); bits.setMatrixAt(i, hide); }
      return {
        burst(x, y, z, n, o) {
          for (let i = 0; i < n; i++) {
            const a = rnd() * Math.PI * 2, sp = (o.spread || 1) * (0.4 + rnd() * 1.2);
            P.push({ clod: rnd() < (o.clod || 0.5), x: x + (rnd() - 0.5) * 0.12, y: y + rnd() * 0.02, z: z + (rnd() - 0.5) * 0.12,
              vx: Math.cos(a) * sp + (o.vx || 0) * (0.5 + rnd()), vy: (o.up || 2) * (0.5 + rnd() * 0.8), vz: Math.sin(a) * sp + (o.vz || 0) * (0.5 + rnd()),
              rx: rnd() * 6, ry: rnd() * 6, wx: (rnd() - 0.5) * 30, wy: (rnd() - 0.5) * 30, s: (o.size || 1) * (0.003 + rnd() * 0.008), life: 0, rest: 0 });
          }
        },
        step(dt) {
          for (const d of P) {
            if (d.rest) { d.rest += dt; continue; }
            d.life += dt;
            const drag = d.clod ? 0.2 : 2.2;
            d.vx -= d.vx * drag * dt; d.vz -= d.vz * drag * dt; d.vy -= (d.clod ? 9.8 : 4.5) * dt;
            d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; d.rx += d.wx * dt; d.ry += d.wy * dt;
            if (d.y < 0.003) { d.y = 0.003; d.rest = 1e-6; }
          }
        },
        draw() {
          let ic = 0, ib = 0;
          for (const d of P) {
            const k = d.rest ? Math.max(0, 1 - d.rest / 0.6) : 1;
            if (k <= 0) continue;
            p.set(d.x, d.y, d.z); q.setFromEuler(e.set(d.rx, d.ry, 0));
            if (d.clod) { if (ic >= N) continue; s.set(d.s, d.s * 0.7, d.s * 0.9).multiplyScalar(k); M.compose(p, q, s); clods.setMatrixAt(ic++, M); }
            else { if (ib >= N) continue; s.set(d.s * 0.25, d.s * 3.2, 1).multiplyScalar(k); M.compose(p, q, s); bits.setMatrixAt(ib++, M); }
          }
          for (let i = ic; i < N; i++) clods.setMatrixAt(i, hide);
          for (let i = ib; i < N; i++) bits.setMatrixAt(i, hide);
          clods.instanceMatrix.needsUpdate = bits.instanceMatrix.needsUpdate = true;
          if (clods.instanceColor) clods.instanceColor.needsUpdate = true;
          if (bits.instanceColor) bits.instanceColor.needsUpdate = true;
        },
      };
    })();

    // ---------------- post ----------------
    const gl2 = gl.capabilities.isWebGL2;
    const rtOpts = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, stencilBuffer: false };
    let rt;
    if (gl2 && THREE.WebGLMultisampleRenderTarget) { rt = new THREE.WebGLMultisampleRenderTarget(16, 16, rtOpts); rt.samples = 4; }
    else rt = new THREE.WebGLRenderTarget(16, 16, rtOpts);
    const comp = new THREE.EffectComposer(gl, rt);
    comp.addPass(new THREE.RenderPass(scene, cam));
    const dof = new THREE.ShaderPass(DOF); comp.addPass(dof);
    const bloom = new THREE.UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.6, 0.9); comp.addPass(bloom);
    const grade = new THREE.ShaderPass(GRADE); comp.addPass(grade);
    let depthRT = null;
    let W = 0, H = 0;
    function resize() {
      const w = root.innerWidth || 1280, h = root.innerHeight || 720;
      if (w === W && h === H) return;
      W = w; H = h;
      gl.setSize(w, h); comp.setSize(w, h);
      cam.aspect = w / h;
      // keep the action framed on tall windows: widen the lens rather than crop the players
      cam.fov = w / h < 1.4 ? 30 * clamp(1.6 / (w / h), 1, 1.9) : 30;
      cam.updateProjectionMatrix();
      const dw = Math.max(2, Math.floor(w * dpr / 2)), dh = Math.max(2, Math.floor(h * dpr / 2));
      if (!depthRT) {
        depthRT = new THREE.WebGLRenderTarget(dw, dh, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, stencilBuffer: false });
        depthRT.depthTexture = new THREE.DepthTexture(dw, dh); depthRT.depthTexture.type = THREE.UnsignedIntType;
      } else depthRT.setSize(dw, dh);
      dof.uniforms.uRes.value.set(w * dpr, h * dpr); grade.uniforms.uRes.value.set(w * dpr, h * dpr);
      dof.uniforms.uMaxBlur.value = 0.011 * h * dpr;
    }

    // ---------------- simulation state ----------------
    const v3 = () => new THREE.Vector3();
    const st = {
      run: { x: 0, z: 0, mode: 'run' },
      tac: { x: 0, z: 0, mode: 'run' },
      ball: { held: true, p: v3(), v: v3(), q: new THREE.Quaternion(), w: v3(), bounces: 0, local: null },
      pushR: v3(), pushT: v3(),                     // contact resolver offsets (carrier / tackler), eased
      wrapS: { L: null, R: null },                  // smoothed hand targets of the wrap
    };
    const tmpQ = new THREE.Quaternion(), tmpV = v3(), tmpV2 = v3(), tmpM = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0);
    const AX = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };

    // carrier root: sprinting on z = 0 until his legs are taken, then a short skid as he goes over
    const runX = (a) => (a < TC ? V_RUN * (a - TC) : 0.35 * (1 - Math.exp(-(a - TC) * 7)));
    // tackler: square on, a body-width toward the camera so his head goes past the near hip; he stops dead and
    // gives a little ground as the carrier's weight comes over him
    const tacX = (a) => (a < TC ? TAC_X + V_TAC * (TC - a) : TAC_X + 0.2 * (1 - Math.exp(-(a - TC) * 6)));

    // ---- two-bone arm IK in world space on (upper_arm, forearm): wrist to T, elbow toward the pole, w blends ----
    const ikV = { S: v3(), E: v3(), Wr: v3(), T: v3(), E2: v3(), f: v3(), m: v3(), d0: v3(), d1: v3() }, ikQ = new THREE.Quaternion(), ikP = new THREE.Quaternion(), ikB = new THREE.Quaternion(), ikI = new THREE.Quaternion();
    function aimBone(bone, from, to, w) {
      ikQ.setFromUnitVectors(from, to);
      if (w < 1) ikQ.slerp(ikI, 1 - w);
      bone.parent.getWorldQuaternion(ikP);
      bone.getWorldQuaternion(ikB);
      ikB.premultiply(ikQ);
      bone.quaternion.copy(ikP.invert().multiply(ikB));
      bone.updateMatrixWorld(true);
    }
    function armIK(rig, side, T, pole, w, leg) {
      if (w <= 0.001) return;
      const up = rig.bone[(leg ? 'thigh_' : 'upper_arm_') + side], fo = rig.bone[(leg ? 'shin_' : 'forearm_') + side], ha = rig.bone[(leg ? 'foot_' : 'hand_') + side], V = ikV;
      up.parent.updateMatrixWorld(true); up.updateMatrixWorld(true);
      up.getWorldPosition(V.S); fo.getWorldPosition(V.E); ha.getWorldPosition(V.Wr);
      const L1 = V.E.distanceTo(V.S), L2 = V.Wr.distanceTo(V.E), reach = (L1 + L2) * 0.985;
      V.T.copy(T); if (V.T.distanceTo(V.S) > reach) V.T.sub(V.S).setLength(reach).add(V.S);
      V.f.copy(V.T).sub(V.S); const L = Math.max(1e-4, V.f.length()); V.f.normalize();
      V.m.copy(pole).addScaledVector(V.f, -pole.dot(V.f)); if (V.m.lengthSq() < 1e-8) V.m.set(0, -1, 0); V.m.normalize();
      const x = (L * L + L1 * L1 - L2 * L2) / (2 * L), hh = Math.sqrt(Math.max(0, L1 * L1 - x * x));
      V.E2.copy(V.S).addScaledVector(V.f, x).addScaledVector(V.m, hh);
      aimBone(up, V.d0.copy(V.E).sub(V.S).normalize(), V.d1.copy(V.E2).sub(V.S).normalize(), w);
      fo.getWorldPosition(V.E); ha.getWorldPosition(V.Wr);
      V.T.lerp(V.Wr, 1 - w);
      aimBone(fo, V.d0.copy(V.Wr).sub(V.E).normalize(), V.d1.copy(V.T).sub(V.E).normalize(), 1);
    }
    // ---- the carrier's chest basis (origin at the chest joint): U up the spine, F forward, Lf to his left ----
    const CB = { O: v3(), U: v3(), F: v3(), Lf: v3(), a: v3() };
    function chestBasis() {
      const rig = RUN.rig; RUN.holder.updateMatrixWorld(true);
      rig.bone.spine_003.getWorldPosition(CB.O); rig.bone.hips.getWorldPosition(CB.a);
      rig.bone.neck.getWorldPosition(CB.U); CB.U.sub(CB.a).normalize();
      CB.F.set(0, 0, 1).applyQuaternion(RUN.holder.quaternion);
      CB.F.addScaledVector(CB.U, -CB.F.dot(CB.U)).normalize();
      CB.Lf.crossVectors(CB.U, CB.F).normalize();
      return CB;
    }
    const inChest = (out, r, u, f) => out.copy(CB.O).addScaledVector(CB.Lf, -r).addScaledVector(CB.U, u).addScaledVector(CB.F, f);
    // the tuck: ball against the OUTSIDE of the right ribs, nose forward and up in the palm, forearm under it
    const BALL_IN = [0.33, -0.17, 0.1], WRIST_IN = [0.25, -0.27, 0.22];
    const tuckT = v3(), tuckPole = v3(), wrapT = v3(), wrapPole = v3(), thA = v3(), thB = v3(), bk = v3();

    // ---- contact resolver: capsules on both skeletons, the carrier is lifted / slid over the tackler ----
    const CAPS = [['hips', 'spine_001', 0.13, 'pelvis'], ['spine_001', 'spine_003', 0.14, 'torso'], ['spine_003', 'neck', 0.12, 'chest'], ['head', 'head+', 0.1, 'head'],
      ['thigh_L', 'shin_L', 0.08, 'thigh'], ['thigh_R', 'shin_R', 0.08, 'thigh'], ['shin_L', 'foot_L', 0.055, 'shin'], ['shin_R', 'foot_R', 0.055, 'shin'],
      ['upper_arm_L', 'forearm_L', 0.05, 'upper'], ['upper_arm_R', 'forearm_R', 0.05, 'upper'], ['forearm_L', 'hand_L', 0.04, 'fore'], ['forearm_R', 'hand_R', 0.04, 'fore']];
    const capsOf = (rig) => CAPS.map(([a, b, r, k]) => ({ a: rig.bone[a], b: b === 'head+' ? null : rig.bone[b], r, k, p: v3(), q: v3() }));
    const capR = capsOf(RUN.rig), capT = capsOf(TAC.rig);
    function updCaps(caps, rig) {
      for (const c of caps) {
        c.a.getWorldPosition(c.p);
        if (c.b) c.b.getWorldPosition(c.q);
        else { rig.bone.neck.getWorldPosition(tmpV); c.q.copy(c.p).sub(tmpV).normalize().multiplyScalar(0.13).add(c.p); }
      }
    }
    // closest points between segments p1q1 / p2q2 (Ericson)
    const cA = v3(), cB = v3(), d1 = v3(), d2 = v3(), rr0 = v3();
    function segSeg(p1, q1, p2, q2) {
      d1.subVectors(q1, p1); d2.subVectors(q2, p2); rr0.subVectors(p1, p2);
      const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(rr0);
      let s, t;
      if (a <= 1e-9 && e <= 1e-9) { s = t = 0; }
      else if (a <= 1e-9) { s = 0; t = clamp(f / e, 0, 1); }
      else {
        const c = d1.dot(rr0);
        if (e <= 1e-9) { t = 0; s = clamp(-c / a, 0, 1); }
        else {
          const b = d1.dot(d2), den = a * e - b * b;
          s = den > 1e-9 ? clamp((b * f - c * e) / den, 0, 1) : 0;
          t = (b * s + f) / e;
          if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
        }
      }
      cA.copy(p1).addScaledVector(d1, s); cB.copy(p2).addScaledVector(d2, t);
      return cA.distanceTo(cB);
    }
    // the wrap is contact by design: the tackler's arms on the carrier's legs and hips are not resolved
    const allowed = (kr, kt) => (kt === 'fore' || kt === 'upper') && (kr === 'thigh' || kr === 'shin' || kr === 'pelvis');
    const sep = v3();
    function penetration(out) {
      RUN.holder.updateMatrixWorld(true); TAC.holder.updateMatrixWorld(true);
      updCaps(capR, RUN.rig); updCaps(capT, TAC.rig);
      let worst = 0; out.set(0, 0, 0);
      for (const r of capR) for (const t of capT) {
        if (allowed(r.k, t.k)) continue;
        const d = segSeg(r.p, r.q, t.p, t.q), pen = r.r + t.r - d;
        if (pen > 0) {
          tmpV.subVectors(cA, cB); if (tmpV.lengthSq() < 1e-10) tmpV.set(0, 1, 0); tmpV.normalize();
          out.addScaledVector(tmpV, pen);
          if (pen > worst) worst = pen;
        }
      }
      return worst;
    }
    st.out = { worst: 0 };
    function resolve(a, dt) {
      // push the bodies apart: the carrier takes the lift and the sideways slide, the tackler gives ground in x
      for (let it = 0; it < 3; it++) {
        const w = penetration(sep);
        if (w < 0.002) break;
        const k = 0.7;
        // the tackler is on the near side: the carrier gives way to the far side (and a little up), the tackler in x
        // before the fold he slides off sideways; once going down he is carried up onto the tackler's back
        const over = sm(TC + 0.1, TC + 0.3, a);
        st.pushR.z -= w * 0.9 * k * (1 - over) + w * 0.15 * k * over;
        st.pushR.y += (Math.max(0, sep.y) * 0.25 * (1 - over) + w * 0.9 * over) * k; st.pushR.x += sep.x * 0.2 * k;
        st.pushT.x -= sep.x * 0.5 * k; st.pushT.z += w * 0.2 * k;
        applyRoots(a);
      }
      st.out.worst = penetration(sep);
      // ease back toward the clip positions when free (slowly: the next contact pushes again, no jitter)
      const dec = Math.exp(-dt * 1.2);
      st.pushR.y *= dec; st.pushR.x *= dec; st.pushR.z *= dec; st.pushT.multiplyScalar(dec);
    }
    function applyRoots(a) {
      const fall = sm(TC + 0.05, TC + 0.55, a);
      RUN.holder.position.set(st.run.x + st.pushR.x, st.pushR.y, st.run.z + st.pushR.z);
      RUN.holder.rotation.set(0, Math.PI / 2 - 0.1 * fall, 0);
      RUN.holder.rotateOnAxis(AX.z, -0.22 * fall);     // rolls toward the far side as he lands
      TAC.holder.position.set(st.tac.x + st.pushT.x, 0, st.tac.z + st.pushT.z);
      TAC.holder.rotation.set(0, -Math.PI / 2, 0);
    }

    function poseRigs(a, dt) {
      const r = st.run, t = st.tac, rr = RUN.rig, tr = TAC.rig;
      r.x = runX(a); r.z = -0.06 * sm(TC + 0.08, TC + 0.5, a);    // he goes over the tackler's back
      t.x = tacX(a); t.z = TAC_Z;
      applyRoots(a);
      // ---- carrier ----
      if (a < TC) rr.locomote(V_RUN, dt, { sprint: true });
      else {
        if (r.mode === 'run') { r.mode = 'fall'; rr.play('K_FallFwd', { fade: 0.14, speed: 0.8 }); }
        rr.locomote(0, dt);
      }
      rr.update(dt);
      // ---- tackler ----
      if (a < TC - 0.18) tr.locomote(V_TAC, dt, { sprint: true });
      else {
        if (t.mode === 'run') { t.mode = 'wrap'; tr.play('K_TackleWrap', { fade: 0.18, loop: true }); }
        if (t.mode === 'wrap' && a >= TC) tr.over.a.timeScale = 0;   // feet stop: he has hit
        // down onto his chest: a straight blend from the wrap into the prone pose (no in-between keys to swing through)
        if (t.mode === 'wrap' && a >= TGND) { t.mode = 'ground'; tr.play('K_Prone', { fade: 0.42, loop: true, speed: 0.0001 }); for (const f of tr.overs) f.fade = 0.42; }   // equal cross-fade: no idle stand-up in between
        tr.locomote(a < TC ? V_TAC : 0, dt);
      }
      tr.update(dt);
      tweak(a);
      // the carrier's right arm locks the ball against his ribs (the left keeps pumping); eased off after the spill
      const tw = 1 - sm(TREL, TREL + 0.22, a);
      if (tw > 0) {
        chestBasis();
        inChest(tuckT, WRIST_IN[0], WRIST_IN[1], WRIST_IN[2]);
        tuckPole.copy(CB.Lf).multiplyScalar(-0.7).addScaledVector(CB.F, -0.6).addScaledVector(CB.U, -0.5);
        armIK(rr, 'R', tuckT, tuckPole, tw);
      }
      RUN.holder.updateMatrixWorld(true); TAC.holder.updateMatrixWorld(true);
      const ease1 = (S, T, k) => (S.v ? S.v.lerp(T, k) : (S.v = T.clone()));
      const smoothK = 1 - Math.exp(-dt * 10);
      // the carrier's arms: both hands go out onto the grass ahead of the shoulders, one each side. Both stay on the camera side of his body and above the turf.
      const bw = sm(TC + 0.22, TC + 0.45, a);
      if (bw > 0) {
        // ground frame (the chest basis degenerates once he is horizontal): forward flat, his right = camera side
        rr.bone.upper_arm_L.getWorldPosition(thA); rr.bone.upper_arm_R.getWorldPosition(thB);
        CB.O.copy(thA).add(thB).multiplyScalar(0.5);
        CB.F.set(0, 0, 1).applyQuaternion(RUN.holder.quaternion); CB.F.y = 0; CB.F.normalize();
        CB.U.set(0, 1, 0); CB.Lf.set(CB.F.z, 0, -CB.F.x);
        // far hand: on the grass ahead and out to his left
        inChest(wrapT, -0.3, 0, 0.45); wrapT.y = 0.06;
        const SL = st.braceL || (st.braceL = {}); ease1(SL, wrapT, smoothK);
        rr.bone.upper_arm_L.getWorldPosition(thA);
        wrapPole.copy(CB.Lf).addScaledVector(CB.U, 0.4).normalize();
        armIK(rr, 'L', SL.v, wrapPole, bw);
        // near hand: on the grass ahead, on the camera side
        inChest(wrapT, 0.3, 0, 0.45); wrapT.y = 0.06;
        const SR = st.braceR || (st.braceR = {}); ease1(SR, wrapT, smoothK);
        wrapPole.copy(CB.Lf).multiplyScalar(-1).addScaledVector(CB.U, 0.5).normalize();
        armIK(rr, 'R', SR.v, wrapPole, bw);
      }
      // the tackler's arms lock round the carrier's thighs: the near arm over the top of them (seen by the camera),
      // the far hand round the back of the far thigh. Targets smoothed so the hands hold on rather than chase.
      const ww = sm(TC - 0.1, TC + 0.03, a);
      if (ww > 0) {
        const gk = sm(TC + 0.2, TC + 0.5, a);   // standing wrap -> grounded wrap
        bk.set(0, 0, -1).applyQuaternion(RUN.holder.quaternion);
        for (const sd of ['L', 'R']) {
          const ts = sd === 'L' ? 'R' : 'L';      // his left (near) hand on the carrier's right (near) thigh
          // standing: round the thighs; on the ground his arms slide down onto the carrier's calves (in reach, in view)
          rr.bone['thigh_' + ts].getWorldPosition(thA); rr.bone['shin_' + ts].getWorldPosition(thB);
          wrapT.copy(thA).lerp(thB, 0.45).addScaledVector(bk, 0.1 * (1 - gk));
          rr.bone['foot_' + ts].getWorldPosition(thA); thA.lerp(thB, 0.55);
          wrapT.lerp(thA, gk);
          if (sd === 'L') { wrapT.y += 0.16 * gk; wrapT.z += 0.08 * gk; } else { wrapT.z -= 0.1 * gk; }
          wrapT.y = Math.max(wrapT.y, 0.07);
          const S = st.wrapS[sd] || (st.wrapS[sd] = wrapT.clone());
          S.lerp(wrapT, 1 - Math.exp(-dt * 14));
          tr.bone['upper_arm_' + sd].getWorldPosition(thA);
          wrapPole.copy(thA).sub(TAC.holder.position); wrapPole.y = lerp(-0.2, sd === 'L' ? 1.2 : 0.3, gk); wrapPole.normalize();
          armIK(tr, sd, S, wrapPole, ww);
        }
      }
      // knees: once down, both bend their knees (shins lifted off the turf, a bit of spread), eased in
      const lw = sm(TC + 0.4, TC + 0.75, a);
      if (lw > 0) {
        for (const [P, rig, key] of [[RUN, rr, 'legR'], [TAC, tr, 'legT']]) {
          const fwd = tmpV.set(0, 0, 1).applyQuaternion(P.holder.quaternion); fwd.y = 0; fwd.normalize();
          const side = tmpV2.set(-fwd.z, 0, fwd.x);
          const st2 = st[key] || (st[key] = {});
          for (const [sd, sg, lift] of key === 'legT' ? [['L', 1, 0.16], ['R', -1, 0.1]] : [['L', 1, 0.3], ['R', -1, 0.18]]) {
            rig.bone['thigh_' + sd].getWorldPosition(thA);
            wrapT.copy(thA).addScaledVector(fwd, key === 'legT' ? -0.74 : -0.62).addScaledVector(side, sg * 0.1); wrapT.y = lift;
            const S = st2[sd] || (st2[sd] = {}); ease1(S, wrapT, smoothK);
            wrapPole.copy(fwd).multiplyScalar(-0.3); wrapPole.y = -1; wrapPole.normalize();
            armIK(rig, sd, S.v, wrapPole, lw, true);
          }
        }
      }
      // heads: once down, neck and head are held still on a pose captured on landing (the tackler's cheek turned to
      // the carrier's thigh), blended in; nothing else turns them after that
      for (const [rig, t0, key, yaw] of [[tr, TGND + 0.3, 'hdT', -0.45], [rr, TC + 0.5, 'hdR', 0.25]]) {
        const hw = sm(t0, t0 + 0.3, a);
        if (hw <= 0) continue;
        if (!st[key]) {
          rig.turn('neck', AX.y, yaw * 0.5); rig.turn('head', AX.y, yaw * 0.5);
          st[key] = { n: rig.bone.neck.quaternion.clone(), h: rig.bone.head.quaternion.clone() };
        }
        rig.bone.neck.quaternion.slerp(st[key].n, hw); rig.bone.head.quaternion.slerp(st[key].h, hw);
      }
      resolve(a, dt);
    }
    // procedural layer after the mixer: the impact jolt and the fold, faded out before they hit the ground
    function tweak(a) {
      const rr = RUN.rig, tr = TAC.rig, h = a - TC;
      if (h > -0.05 && h < 0.7) {
        const j = h > 0 ? Math.exp(-h * 9) * Math.sin(Math.min(h * 18, Math.PI)) : 0;     // whiplash
        const fold = sm(0, 0.16, h) * (1 - sm(0.2, 0.55, h));
        rr.turn('spine_001', AX.x, 0.45 * fold + 0.2 * j);     // jack-knife over the shoulder
        rr.turn('spine_003', AX.x, 0.2 * fold);
        rr.turn('neck', AX.x, -0.3 * j);                        // head snaps back then forward
        const hd = sm(-0.12, 0.02, h) * (1 - sm(0.3, 0.6, h));
        tr.turn('neck', AX.y, 0.45 * hd);                       // cheek to the near side, past the hip
        tr.turn('spine_003', AX.y, 0.15 * hd);
      }
      // a sprinter's lean into the run
      if (a < TC) { rr.turn('hips', AX.x, 0.1); rr.turn('spine_002', AX.x, 0.08 + 0.1 * sm(TC - 0.4, TC, a)); }
    }
    // the ball rides in the right hand (child of the hand bone). Its offset in the hand is solved once from the
    // tuck placement (outside the ribs), so it moves with the hand and can't sink into the chest.
    const ballQ = new THREE.Quaternion(), ballP = v3(), ballS = new THREE.Vector3(1, 1, 1);
    function holdBall() {
      const b = st.ball, hand = RUN.rig.bone.hand_R;
      if (!b.local) {
        chestBasis();
        inChest(ballP, BALL_IN[0], BALL_IN[1], BALL_IN[2]);
        tmpV.copy(CB.F).addScaledVector(CB.U, 0.6).addScaledVector(CB.Lf, -0.12).normalize();
        ballQ.setFromUnitVectors(UP, tmpV);
        hand.updateMatrixWorld(true);
        b.local = new THREE.Matrix4().copy(hand.matrixWorld).invert().multiply(tmpM.compose(ballP, ballQ, ballS));
        hand.add(ball); ball.matrixAutoUpdate = true;
        b.local.decompose(ball.position, ball.quaternion, ball.scale);
      }
      ball.updateMatrixWorld(true);
      ball.matrixWorld.decompose(b.p, b.q, tmpV2);
    }
    function stepBall(a, dt) {
      const b = st.ball;
      if (b.held) {
        holdBall();
        if (a >= TREL) {
          b.held = false;
          scene.attach(ball);
          // squirts forward and up out of the arm, a little toward the lens, timed to land on TB
          const T = TFLY, yEnd = BALL_B + 0.01;
          b.v.set(1.75, (yEnd - b.p.y + 4.9 * T * T) / T, 0.55);
          b.w.set(0.6, 1.2, -15);
        }
        return;
      }
      b.v.y -= 9.81 * dt;
      b.v.multiplyScalar(1 - 0.03 * dt);
      b.p.addScaledVector(b.v, dt);
      const wl = b.w.length();
      if (wl > 1e-5) { tmpQ.setFromAxisAngle(tmpV.copy(b.w).divideScalar(wl), wl * dt); b.q.premultiply(tmpQ); }
      // support of the spheroid along -y
      const ax = tmpV.set(0, 1, 0).applyQuaternion(b.q), uy = ax.y;
      const ext = Math.sqrt(BALL_A * BALL_A * uy * uy + BALL_B * BALL_B * (1 - uy * uy));
      if (b.p.y - ext < 0 && b.v.y < 0) {
        b.p.y = ext;
        const hard = -b.v.y;
        b.bounces++;
        // a prolate ball kicks off its tip: the tilt turns some of the drop into run and a new spin
        const tilt = uy * Math.sign(ax.x || 1);
        b.v.y = hard * (b.bounces === 1 ? 0.5 : 0.38);
        b.v.x = b.v.x * 0.6 + tilt * 0.5; b.v.z *= 0.5;
        b.w.set(b.w.x * 0.4 + 2.5, b.w.y * 0.5, b.w.z * 0.55 - tilt * 9);
        if (hard > 1.2) {
          const n = b.bounces === 1 ? 140 : 40;
          debris.burst(b.p.x, 0, b.p.z, n, { up: hard * (b.bounces === 1 ? 0.75 : 0.5), spread: 0.9, vx: b.v.x * 0.35, vz: b.v.z * 0.3, clod: 0.5, size: b.bounces === 1 ? 1.6 : 1.0 });
        }
      }
      if (b.p.y <= ext + 0.002) { b.v.x *= 1 - 1.6 * dt; b.v.z *= 1 - 1.6 * dt; b.w.multiplyScalar(1 - 1.2 * dt); }
    }

    // ---------------- camera: one fixed, low, side-on shot ----------------
    const CAM_P = new THREE.Vector3(0.72, 0.62, 4.8), CAM_L = new THREE.Vector3(0.72, 0.55, 0);

    // ---------------- stepping ----------------
    let lastA = 0;
    function simulate(toA) {
      while (lastA < toA - 1e-6) {
        const dt = Math.min(1 / 180, toA - lastA);
        const a = lastA + dt;
        poseRigs(a, dt);
        stepBall(a, dt);
        debris.step(dt);
        if (a >= TC && !st.hit) { st.hit = true; debris.burst(0.55, 0, TAC_Z, 18, { up: 0.8, spread: 0.6, clod: 0.5, size: 0.8 }); }
        lastA = a;
      }
    }
    // ---- still scene: the players frozen a stride before contact, one slow push-in onto the ball ----
    const APOSE = TC - 0.09;                      // tackler dropping his shoulder, under a metre apart
    const Z1 = 3.3;                               // push-in ends (real s)
    const smoother = (k) => k * k * k * (k * (6 * k - 15) + 10);
    const camP0 = new THREE.Vector3(0.2, 0.8, 7.4), camL0 = new THREE.Vector3(0.3, 0.82, 0);
    const camP = v3(), camL = v3(), bTipA = v3(), bTipB = v3(), bAx = v3();
    const scr = (v) => { const p = v.clone().project(cam); return [(p.x * 0.5 + 0.5) * W, (-p.y * 0.5 + 0.5) * H]; };
    let posed = false;
    const fly = { x: 0, y: 0, s: 0, r: 0, sy: 1 };
    function render(t) {
      resize();
      if (!posed) { simulate(APOSE); posed = true; }
      const b = st.ball;
      ball.updateMatrixWorld(true);
      const k = smoother(clamp(t / Z1, 0, 1));
      // the aim stays between the two players for most of the move and only swings onto the ball at the end,
      // so the tackler stays in frame until the close-up
      const kL = Math.pow(k, 2.6), kP = Math.pow(k, 2.2);
      camL.copy(camL0).lerp(b.p, kL);
      camP.copy(b.p).add(tmpV.set(-0.4, 0.06, 0.44));   // a touch behind the ball: the tackler stays in the back of the shot
      camP.lerpVectors(camP0, camP, kP);
      cam.position.copy(camP); cam.lookAt(camL);
      if (root.__introCam) { cam.position.fromArray(root.__introCam, 0); cam.lookAt(tmpV.fromArray(root.__introCam, 3)); }
      cam.updateMatrixWorld();
      const cx = 0.2;
      key.position.set(cx - 7, 14, 9); key.target.position.set(cx, 0, 0);
      back.position.set(cx + 4, 9, -14); back.target.position.set(cx, 0.8, 0);
      side.position.set(cx + 12, 4, 4); side.target.position.set(cx, 0.8, 0);
      uTime.value = t;
      // focus: the players, then the ball as the lens closes in
      const U = dof.uniforms;
      U.uFocus.value = lerp(cam.position.distanceTo(camL0), cam.position.distanceTo(b.p), k);
      U.uAperture.value = 1.5;
      U.uNear.value = cam.near; U.uFar.value = cam.far;
      bokeh.visible = false; dome.visible = false;
      gl.setRenderTarget(depthRT); gl.clear(true, true, false);
      gl.render(scene, cam);
      gl.setRenderTarget(null);
      bokeh.visible = true; dome.visible = true;
      U.tDepth.value = depthRT.depthTexture;
      grade.uniforms.uTime.value = t;
      grade.uniforms.uPunch.value = 0;
      const open = sm(0, 0.5, t), shut = sm(FADE0, FADE1, t);
      grade.uniforms.uFade.value = open * (1 - shut);
      grade.uniforms.uNavy.value.set(lerp(0.0, 0.039, shut), lerp(0.0, 0.055, shut), lerp(0.0, 0.102, shut));
      comp.render();
      // where the ball sits on screen: the logo mark starts exactly on its silhouette
      bAx.set(0, 1, 0).transformDirection(ball.matrixWorld);
      bTipA.copy(b.p).addScaledVector(bAx, -BALL_A); bTipB.copy(b.p).addScaledVector(bAx, BALL_A);
      const A0 = scr(bTipA), B0 = scr(bTipB);
      fly.x = (A0[0] + B0[0]) / 2; fly.y = (A0[1] + B0[1]) / 2;
      fly.s = Math.hypot(B0[0] - A0[0], B0[1] - A0[1]) / 0.9;
      fly.r = Math.atan2(A0[1] - B0[1], A0[0] - B0[0]) * 180 / Math.PI;   // the 3D band sits at the -axis tip
      // the ball's projected width (it is foreshortened from this angle): the mark is squashed to match
      tmpV2.set(0, 1, 0).applyQuaternion(cam.quaternion); tmpV2.addScaledVector(bAx, -tmpV2.dot(bAx)).normalize();
      const C0 = scr(b.p), E0 = scr(tmpV2.multiplyScalar(BALL_B).add(b.p));
      fly.sy = clamp(2 * Math.hypot(E0[0] - C0[0], E0[1] - C0[1]) / (0.48 * fly.s), 0.5, 2.5);
      // no 180-degree folding: the band of the mark must land on the 3D ball band
    }
    // the ball turns into the logo: the 3D ball's sheen blooms into a soft gold glow while the scene fades to navy
    // (the ball fades out inside it), the glow drifts to the mark's place in the lockup and the Brand mark scales
    // up out of it at its normal proportions; only one ball shape is ever on screen
    const glowEl = document.createElement('div'); glowEl.className = 'in3-bloom';
    const flyEl = document.createElement('div');
    flyEl.className = 'in3-fly';
    flyEl.innerHTML = R.Brand ? R.Brand.mark({ cls: 'in3-flymark' }) : '';
    const G0 = FADE0 - 0.1, MARKIN0 = MARK1 - 0.25, MARKIN1 = MARK1 + 0.05;
    function morph(t) {
      const lockMark = logo.querySelector('.sv-mark');
      const rc = lockMark ? lockMark.getBoundingClientRect() : { left: W / 2, top: H / 2, width: 80, height: 80 };
      const mx = rc.left + rc.width / 2, my = rc.top + rc.height / 2;
      const mv = smoother(clamp((t - MARK0) / (MARK1 - MARK0), 0, 1));
      // glow: grows over the ball, holds, drifts and shrinks onto the mark, then thins to a halo
      const gIn = sm(G0, FADE1 - 0.05, t), gOut = sm(MARKIN0, LOGO1, t);
      const gs = lerp(fly.s * 1.5, rc.width * 2.2, mv);
      glowEl.style.opacity = (gIn * (1 - 0.75 * gOut)).toFixed(3);
      glowEl.style.width = glowEl.style.height = gs.toFixed(1) + 'px';
      glowEl.style.transform = `translate(${(lerp(fly.x, mx, mv) - gs / 2).toFixed(1)}px, ${(lerp(fly.y, my, mv) - gs / 2).toFixed(1)}px)`;
      // mark: appears at its lockup slot, scaled up from the glow, upright, true proportions
      const k = sm(MARKIN0, MARKIN1, t), done = t >= LOGO1;
      flyEl.style.opacity = done ? 0 : k.toFixed(3);
      const sc = 0.55 + 0.45 * k;
      flyEl.style.width = flyEl.style.height = rc.width.toFixed(1) + 'px';
      flyEl.style.transform = `translate(${(mx - rc.width / 2).toFixed(1)}px, ${(my - rc.height / 2).toFixed(1)}px) scale(${sc.toFixed(3)})`;
      if (lockMark) lockMark.style.opacity = done ? 1 : 0;
    }
    // ---------------- DOM: canvas + lockup ----------------
    const wrap = document.createElement('div');
    wrap.className = 'in3';
    wrap.appendChild(cv);
    const logo = document.createElement('div');
    logo.className = 'in3-logo';
    logo.innerHTML = '<div class="in3-glow"></div>' + (R.Brand ? R.Brand.lockup({ tag: false, cls: 'in3-lock' }) : '<span class="sv-word">SEVENS</span>');
    wrap.appendChild(logo);
    wrap.appendChild(glowEl);
    wrap.appendChild(flyEl);
    const load = document.createElement('div'); load.className = 'in-load'; load.innerHTML = '<i></i>';
    wrap.appendChild(load);
    if (/[?&]introfreeze\b/.test(location.search)) root.__intro3d = { RUN, TAC, ball, st, cam, THREE, scene };
    // warm-up: compile every program and fill the shadow map once before the first visible frame
    resize();
    gl.compile(scene, cam);

    return {
      wrap, render, morph, logo, A_END, END, SCENE_END, LOGO0, LOGO1,
      dispose() {
        try {
          scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach((x) => { for (const k in x) if (x[k] && x[k].isTexture) x[k].dispose(); x.dispose(); }); });
          comp.renderTarget1.dispose(); comp.renderTarget2.dispose(); if (depthRT) depthRT.dispose();
          gl.dispose(); if (gl.forceContextLoss) gl.forceContextLoss();
        } catch (e) { /* best effort */ }
        if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
      },
    };
  }

  // ctl (from intro.js): { boot, finish(), fail(), skipped }
  function start(ctl) {
    if (!supported()) return false;
    let S = null, t0 = 0, frozen = /[?&]introfreeze\b/.test(location.search) ? 0 : null, finished = false, stopped = false, skipped = false, started = false;
    const boot = ctl.boot;
    const go = () => {
      if (stopped || started) return;
      started = true;
      try { S = build(ctl); } catch (e) { console.warn('intro 3d failed', e); S = null; }
      if (!S) { stopped = true; ctl.fail(); return; }
      boot.innerHTML = ''; boot.appendChild(S.wrap);
      // first frame rendered behind black; time starts on the next frame so a slow compile doesn't eat the intro
      try { S.render(0); } catch (e) { console.warn('intro 3d render failed', e); S.dispose(); S = null; stopped = true; ctl.fail(); return; }
      requestAnimationFrame((now) => { t0 = now; if (ctl.skipped) skip(); requestAnimationFrame(tick); });
    };
    function logoAt(t) {
      const k = sm(S.LOGO0, S.LOGO1, t);
      S.logo.style.opacity = k.toFixed(3);
      S.logo.style.transform = `scale(${(1.08 - 0.08 * ease(k)).toFixed(4)})`;
      S.logo.style.filter = k < 1 ? `blur(${((1 - k) * 8).toFixed(1)}px)` : 'none';
      S.wrap.classList.toggle('in3-sheen', t >= S.LOGO1);
      S.morph(t);
    }
    function tick(now) {
      if (stopped || frozen !== null) return;
      const t = skipped ? S.END : (now - t0) / 1000;
      if (t < S.SCENE_END + 0.1 || t < S.LOGO0 + 0.2) { try { S.render(Math.min(t, S.SCENE_END)); } catch (e) { console.warn(e); } }
      logoAt(t);
      if (t < S.END) { requestAnimationFrame(tick); return; }
      if (!finished) { finished = true; ctl.finish(); }
    }
    // Rugby.Athlete must have decoded its mask textures; give it a few seconds behind black, else the 2D cut
    const wait = R.Athlete.ready();
    const to = setTimeout(() => { if (!started) { stopped = true; ctl.fail(); } }, 4500);
    wait.then(() => { clearTimeout(to); if (!stopped) requestAnimationFrame(go); }, () => { clearTimeout(to); if (!started) { stopped = true; ctl.fail(); } });
    function skip() {
      skipped = true;
      if (S && frozen === null) { S.render(S.SCENE_END); logoAt(S.END); requestAnimationFrame(tick); }
    }
    return {
      skip() { skipped = true; if (S) skip(); },
      seek(sec) { if (!S) return; frozen = sec; S.render(Math.min(sec, S.SCENE_END)); logoAt(sec); },
      resume() { if (!S) return; frozen = null; t0 = performance.now() - S.END * 1000; requestAnimationFrame(tick); },
      stop() { stopped = true; if (S) { const s = S; S = null; s.dispose(); } },
      get length() { return END; },
      get done() { return finished; },
      mode: '3d',
    };
  }

  R.Intro3D = { start, supported, length: END };
})(typeof window !== 'undefined' ? window : globalThis);
