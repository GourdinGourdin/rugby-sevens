// "3ème mi-temps" in three.js: a cosy French rugby pub at night, two detailed drinkers, real pint
// glasses, and a DOM HUD in the style.css look. Wraps the headless PintSim/PintMatch from
// src/pint.js; falls back to Rugby.PintGame2D when WebGL isn't available.
// Load after vendor/three.min.js and src/pint.js.
(function (root) {
  'use strict';
  const Rugby = root.Rugby = root.Rugby || {};
  const THREE = root.THREE;
  if (typeof window === 'undefined' || typeof document === 'undefined' || !Rugby.PintSim || !THREE) return;
  const Base2D = Rugby.PintGame2D;

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
  const g2 = (a, b) => Math.exp(-(a * a + b * b));
  const DISPLAY = "'Bebas Neue', Impact, 'Arial Narrow', sans-serif";
  const BODY = "Inter, system-ui, sans-serif";

  function webglOK() {
    if (!THREE) return false;
    try { if (/[?&]2d\b/.test(root.location.search)) return false; } catch (e) { /* ignore */ }
    try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
  }

  // ------------------------------------------------------------------ small helpers
  function hash3(x, y, z) {
    let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function noise3(x, y, z) { // value noise, smooth trilinear
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = x - xi, yf = y - yi, zf = z - zi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
    const c = (a, b, d) => hash3(xi + a, yi + b, zi + d);
    const x00 = lerp(c(0, 0, 0), c(1, 0, 0), u), x10 = lerp(c(0, 1, 0), c(1, 1, 0), u);
    const x01 = lerp(c(0, 0, 1), c(1, 0, 1), u), x11 = lerp(c(0, 1, 1), c(1, 1, 1), u);
    return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w);
  }
  const fbm = (x, y, z) => noise3(x, y, z) * 0.55 + noise3(x * 2.1, y * 2.1, z * 2.1) * 0.3 + noise3(x * 4.3, y * 4.3, z * 4.3) * 0.15;
  const hexRGB = (hex) => { const c = new THREE.Color(hex); return [c.r * 255, c.g * 255, c.b * 255]; };
  const shadeHex = (hex, k) => { const c = new THREE.Color(hex); c.multiplyScalar(k); return '#' + c.getHexString(); };
  let SEEDR = 12345;
  const rnd = () => { SEEDR = (SEEDR * 16807) % 2147483647; return (SEEDR - 1) / 2147483646; }; // visuals only

  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function tex(c, o) {
    o = o || {};
    const t = new THREE.CanvasTexture(c);
    if (o.color !== false) t.encoding = THREE.sRGBEncoding;
    if (o.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(o.repeat[0], o.repeat[1]); }
    t.anisotropy = 8;
    return t;
  }
  // paint a sphere-mapped canvas (u=0.5 is the front, see headGeo) from a per-direction function
  function paintSphere(w, h, fn) {
    const c = canvas(w, h), ctx = c.getContext('2d'), img = ctx.createImageData(w, h), d = img.data;
    for (let py = 0; py < h; py++) {
      const th = (py + 0.5) / h * Math.PI, st = Math.sin(th), y = Math.cos(th);
      for (let px = 0; px < w; px++) {
        const ph = (px + 0.5) / w * Math.PI * 2;
        const x = -Math.sin(ph) * st, z = -Math.cos(ph) * st;
        const o = fn(x, y, z), k = (py * w + px) * 4;
        d[k] = o[0]; d[k + 1] = o[1]; d[k + 2] = o[2]; d[k + 3] = o.length > 3 ? o[3] : 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }
  const V2 = (a) => a.map((p) => new THREE.Vector2(p[0], p[1]));
  function lathe(pts, seg, phiStart) { return new THREE.LatheGeometry(V2(pts), seg || 24, phiStart == null ? Math.PI : phiStart); }
  // capsule-like limb hanging from the origin down to y = -len (r0 at the top, r1 at the bottom)
  function limbGeo(r0, r1, len, seg, bulge) {
    const pts = [], n = 5, b = bulge == null ? 0.08 : bulge;
    for (let i = 0; i <= n; i++) { const a = i / n * Math.PI / 2; pts.push([Math.sin(a) * r1, -len - Math.cos(a) * r1 * 0.8]); }
    const m = 8;
    for (let i = 1; i < m; i++) { const t = i / m; pts.push([lerp(r1, r0, t) * (1 + b * Math.sin(Math.pow(t, 0.8) * Math.PI)), -len * (1 - t)]); }
    for (let i = 0; i <= n; i++) { const a = i / n * Math.PI / 2; pts.push([Math.cos(a) * r0, Math.sin(a) * r0 * 0.8]); }
    return lathe(pts, seg || 16, 0);
  }
  // capsule centred on the origin, lying along x
  function capsuleX(r0, r1, len, seg, bulge) { const g = limbGeo(r0, r1, len, seg || 10, bulge); g.translate(0, len / 2, 0); g.rotateZ(Math.PI / 2); return g; }
  function deformGeo(g, fn) {
    const p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); fn(v); p.setXYZ(i, v.x, v.y, v.z); }
    g.computeVertexNormals();
    return g;
  }
  function glowTex(rgb) {
    const c = canvas(128, 128), x = c.getContext('2d');
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, `rgba(${rgb},1)`); g.addColorStop(0.25, `rgba(${rgb},0.45)`); g.addColorStop(1, `rgba(${rgb},0)`);
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    return tex(c);
  }
  function glowSprite(t, size, opacity) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: opacity == null ? 1 : opacity, toneMapped: false, fog: false }));
    s.scale.set(size, size, 1);
    return s;
  }

  // ------------------------------------------------------------------ textures
  function woodCanvas(w, h, o) {
    // planks running along x; o: { base, dark, plank (px), gap }
    const c = canvas(w, h), x = c.getContext('2d');
    const [br, bg, bb] = hexRGB(o.base);
    const ph = o.plank || 64;
    for (let row = 0; row * ph < h; row++) {
      let x0 = -Math.floor(rnd() * w);
      while (x0 < w) {
        const len = o.len ? o.len * (0.7 + rnd() * 0.6) : w * 2;
        const k = 0.75 + rnd() * 0.4;
        x.fillStyle = `rgb(${br * k | 0},${bg * k | 0},${bb * k | 0})`;
        x.fillRect(x0, row * ph, len, ph);
        // grain
        const seed = rnd() * 100;
        for (let i = 0; i < ph * 1.2; i++) {
          const yy = row * ph + rnd() * ph, a = 0.04 + rnd() * 0.1;
          x.strokeStyle = rnd() < 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,220,170,${a * 0.6})`;
          x.lineWidth = 0.6 + rnd() * 1.6;
          x.beginPath();
          for (let s = 0; s <= len; s += 16) {
            const yo = Math.sin((s + seed * 40) / (60 + seed)) * 3 + Math.sin(s / 23 + i) * 0.8;
            s ? x.lineTo(x0 + s, yy + yo) : x.moveTo(x0 + s, yy + yo);
          }
          x.stroke();
        }
        // knots
        if (rnd() < 0.3) {
          const kx = x0 + rnd() * len, ky = row * ph + ph * (0.3 + rnd() * 0.4);
          for (let r = 9; r > 1; r -= 2) { x.strokeStyle = `rgba(40,20,5,${0.12})`; x.lineWidth = 1.5; x.beginPath(); x.ellipse(kx, ky, r * 1.8, r * 0.7, 0, 0, 7); x.stroke(); }
        }
        for (let i = 0; i < len * ph / 90; i++) { x.fillStyle = `rgba(20,8,2,${0.08 + rnd() * 0.14})`; x.fillRect(x0 + rnd() * len, row * ph + rnd() * ph, 2 + rnd() * 5, 0.8); } // open pores
        const sh = x.createLinearGradient(0, row * ph, 0, row * ph + ph);
        sh.addColorStop(0, 'rgba(255,225,180,0.06)'); sh.addColorStop(0.5, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.1)');
        x.fillStyle = sh; x.fillRect(x0, row * ph, len, ph);
        x.fillStyle = o.gap || 'rgba(0,0,0,0.65)';
        x.fillRect(x0, row * ph, 2, ph);
        x0 += len;
      }
      x.fillStyle = o.gap || 'rgba(0,0,0,0.65)'; x.fillRect(0, row * ph, w, 2);
      x.fillStyle = 'rgba(255,255,255,0.05)'; x.fillRect(0, row * ph + 2, w, 1);
    }
    return c;
  }
  function brickCanvas(w, h) {
    // old pub brick: sandy lime mortar with grit, recessed joints (shadow under each course), chipped arrises,
    // mottled fired faces (darker headers, the odd clinker), soot towards the ceiling, a little efflorescence
    const c = canvas(w, h), x = c.getContext('2d');
    x.fillStyle = '#7a6d5e'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { const v = rnd(); x.fillStyle = v < 0.5 ? `rgba(40,32,24,${rnd() * 0.25})` : `rgba(210,195,170,${rnd() * 0.2})`; x.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2); }
    const bw = 128, bh = 42, gap = 7;
    for (let row = 0; row * bh < h; row++) {
      const off = row % 2 ? bw / 2 : 0;
      for (let col = -1; col * bw < w + bw; col++) {
        const X = col * bw + off + gap / 2, Y = row * bh + gap / 2, W = bw - gap, H = bh - gap;
        const t = rnd();
        const base = t < 0.08 ? [70, 36, 28] : t < 0.22 ? [150, 78, 50] : t < 0.35 ? [104, 50, 34] : [126, 60, 40];
        const k = 0.82 + rnd() * 0.3;
        // chipped outline
        x.beginPath();
        const j = () => (rnd() < 0.25 ? rnd() * 3 : rnd() * 0.8);
        x.moveTo(X + j(), Y + j()); x.lineTo(X + W * 0.5, Y + j()); x.lineTo(X + W - j(), Y + j());
        x.lineTo(X + W - j(), Y + H * 0.5); x.lineTo(X + W - j(), Y + H - j()); x.lineTo(X + W * 0.5, Y + H - j());
        x.lineTo(X + j(), Y + H - j()); x.lineTo(X + j(), Y + H * 0.5); x.closePath();
        x.fillStyle = `rgb(${base[0] * k | 0},${base[1] * k | 0},${base[2] * k | 0})`; x.fill();
        x.save(); x.clip();
        for (let i = 0; i < 4; i++) { // mottling
          const px = X + rnd() * W, py = Y + rnd() * H, r = 10 + rnd() * 30, g = x.createRadialGradient(px, py, 0, px, py, r);
          const d = rnd() < 0.5; g.addColorStop(0, d ? 'rgba(30,10,5,0.22)' : 'rgba(255,190,140,0.12)'); g.addColorStop(1, 'rgba(0,0,0,0)');
          x.fillStyle = g; x.fillRect(X, Y, W, H);
        }
        for (let i = 0; i < 90; i++) { x.fillStyle = rnd() < 0.55 ? 'rgba(0,0,0,0.14)' : 'rgba(255,210,170,0.09)'; x.fillRect(X + rnd() * W, Y + rnd() * H, 1 + rnd() * 3, 1 + rnd() * 2); }
        const g = x.createLinearGradient(0, Y, 0, Y + H);
        g.addColorStop(0, 'rgba(255,230,200,0.10)'); g.addColorStop(0.15, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.22)');
        x.fillStyle = g; x.fillRect(X, Y, W, H);
        x.restore();
        // the joint below is in shadow (recessed mortar)
        x.fillStyle = 'rgba(20,14,10,0.35)'; x.fillRect(X, Y + H, W, 2.5);
      }
    }
    // soot from the top, white salt blooms low down
    const s = x.createLinearGradient(0, 0, 0, h * 0.35); s.addColorStop(0, 'rgba(15,10,8,0.35)'); s.addColorStop(1, 'rgba(15,10,8,0)');
    x.fillStyle = s; x.fillRect(0, 0, w, h * 0.35);
    for (let i = 0; i < 6; i++) {
      const px = rnd() * w, py = h * (0.6 + rnd() * 0.4), r = 30 + rnd() * 60, g = x.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, 'rgba(230,225,210,0.10)'); g.addColorStop(1, 'rgba(230,225,210,0)'); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2);
    }
    return c;
  }
  function panelCanvas(w, h, cols, rows, base) {
    const c = woodCanvas(w, h, { base, plank: h / 4, gap: 'rgba(0,0,0,0.25)' }), x = c.getContext('2d');
    const pw = w / cols, phh = h / rows;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const X = i * pw + pw * 0.12, Y = j * phh + phh * 0.14, W = pw * 0.76, H = phh * 0.72;
      x.strokeStyle = 'rgba(0,0,0,0.55)'; x.lineWidth = 6; x.strokeRect(X, Y, W, H);
      x.strokeStyle = 'rgba(255,210,150,0.18)'; x.lineWidth = 2; x.strokeRect(X - 4, Y - 4, W + 8, H + 8);
      x.strokeStyle = 'rgba(0,0,0,0.3)'; x.lineWidth = 3; x.strokeRect(X + 10, Y + 10, W - 20, H - 20);
    }
    return c;
  }
  function jerseyCanvas(main, hoop, trim, num) {
    const W = 1024, H = 512, c = canvas(W, H), x = c.getContext('2d');
    x.fillStyle = main; x.fillRect(0, 0, W, H);
    // hoops (v = height on the torso; canvas y = 0 is the top)
    const hoops = [[0.2, 0.3], [0.42, 0.52], [0.64, 0.74]];
    for (const [a, b] of hoops) {
      x.fillStyle = hoop; x.fillRect(0, a * H, W, (b - a) * H);
      x.fillStyle = trim; x.fillRect(0, a * H - 5, W, 4); x.fillRect(0, b * H + 1, W, 4);
    }
    // knit texture
    for (let i = 0; i < 9000; i++) { x.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.05)'; x.fillRect(rnd() * W, rnd() * H, 2, 1); }
    for (let px = 0; px < W; px += 3) { x.fillStyle = 'rgba(0,0,0,0.035)'; x.fillRect(px, 0, 1, H); }
    // placket at the front (u = 0.5)
    x.fillStyle = trim; x.fillRect(W * 0.5 - 7, 0, 14, H * 0.12);
    x.fillStyle = 'rgba(0,0,0,0.35)'; for (let k = 0; k < 2; k++) { x.beginPath(); x.arc(W * 0.5, H * (0.04 + k * 0.05), 3, 0, 7); x.fill(); }
    // crest on the left chest (u > 0.5 is the wearer's left)
    const cx = W * 0.565, cy = H * 0.36;
    x.save(); x.translate(cx, cy);
    x.fillStyle = trim; x.beginPath(); x.moveTo(0, -30); x.lineTo(24, -22); x.lineTo(22, 6); x.quadraticCurveTo(14, 26, 0, 34); x.quadraticCurveTo(-14, 26, -22, 6); x.lineTo(-24, -22); x.closePath(); x.fill();
    x.fillStyle = main; x.font = `700 26px ${DISPLAY}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('XV', 0, 3);
    x.restore();
    // small number on the right chest, big one on the back (u = 0 / 1 seam: draw both halves)
    x.fillStyle = trim; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `400 64px ${DISPLAY}`; x.fillText(String(num), W * 0.435, H * 0.37);
    x.font = `400 210px ${DISPLAY}`;
    x.lineWidth = 8; x.strokeStyle = hoop;
    for (const ox of [0, W]) { x.strokeText(String(num), ox, H * 0.45); x.fillText(String(num), ox, H * 0.45); }
    // side seams darker
    for (const u of [0.25, 0.75]) { const g = x.createLinearGradient(W * u - 40, 0, W * u + 40, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, 'rgba(0,0,0,0.12)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(W * u - 40, 0, 80, H); }
    return c;
  }

  // ------------------------------------------------------------------ the head
  // Unit-sphere point → sculpted head point (still ~unit). `b`: { jaw, chin, brow, cheek }
  function headShape(x, y, z, b) {
    let X = x, Y = y, Z = z;
    if (Y < 0) { const k = Math.min(1, -Y); X *= 1 - (0.3 - 0.14 * b.jaw) * k * k * k; }   // taper to the chin, square jaw
    if (Z < 0) Z *= 1.12 - (Y < -0.25 ? 0.32 * Math.min(1, (-Y - 0.25) * 1.6) : 0);       // skull back, nape in
    if (Y > 0.55) { X *= 1 - (Y - 0.55) * 0.18; }
    if (Z > 0) Z *= 0.9 - 0.04 * Math.max(0, Y);                                            // flatter face
    if (Y < -0.5 && Z > 0) Z += (0.16 + 0.08 * b.chin) * (-Y - 0.5) * Z;                   // chin forward
    const front = Z > 0 ? Math.min(1, Z * 1.6) : 0;
    Z += (0.06 + 0.03 * b.brow) * g2(X / 0.6, (Y - 0.24) / 0.09) * front;                  // brow ridge
    for (const s of [-1, 1]) {
      Z -= 0.075 * g2((X - s * 0.35) / 0.17, (Y - 0.11) / 0.11) * front;                    // eye sockets
      X += s * (0.04 + 0.03 * b.cheek) * g2((X - s * 0.62) / 0.22, (Y + 0.04) / 0.16) * front; // cheekbones
      Z += 0.03 * g2((X - s * 0.42) / 0.2, (Y + 0.22) / 0.16) * front;                      // cheeks
    }
    Z += 0.03 * g2(X / 0.16, (Y + 0.48) / 0.08) * front;                                    // lips bump
    return [X, Y, Z];
  }
  function headGeo(R, sx, sy, sz, b, grow) {
    const g = new THREE.SphereGeometry(1, 72, 54);
    g.rotateY(-Math.PI / 2); // u = 0.5 at the front (+z), seam at the back
    const k = grow || 1;
    return deformGeo(g, (v) => { const p = headShape(v.x, v.y, v.z, b); v.set(p[0] * R * sx * k, p[1] * R * sy * k, p[2] * R * sz * k); });
  }

  // ------------------------------------------------------------------ the pub
  class Pub {
    constructor(scene, renderer, colors, opts) {
      this.scene = scene; this.colors = colors; this.t = 0; this.gl = renderer;
      this.anim = []; this.patrons = []; this.opts = opts || {};
      SEEDR = 4242;
      this.buildRoom(renderer);
      this.buildBar();
      this.buildBackBar();
      this.buildDecor();
      this.buildLights();
      this.buildWindows();
      this.buildScoreboard();
      this.buildMotes();
      if (this.opts.patrons !== false) this.buildPatrons();
      this.buildBarrel();
    }
    add(o, x, y, z) { if (x != null) o.position.set(x, y, z); this.scene.add(o); return o; }
    mesh(geo, mat, x, y, z, shadow) {
      const m = new THREE.Mesh(geo, mat); m.position.set(x || 0, y || 0, z || 0);
      if (shadow !== false) { m.castShadow = !!shadow; m.receiveShadow = true; }
      this.scene.add(m); return m;
    }
    buildRoom(renderer) {
      const aniso = renderer.capabilities.getMaxAnisotropy();
      // floor: worn oak planks — scuffed in front of the bar, ring stains, polished patches
      const fc = woodCanvas(1024, 1024, { base: '#6a4426', plank: 96, len: 700, gap: 'rgba(15,8,3,0.8)' });
      this.wearFloor(fc);
      const ft = tex(fc, { repeat: [3, 3] }); ft.anisotropy = aniso;
      const fb = tex(fc, { repeat: [3, 3], color: false });
      this.floorMat = new THREE.MeshStandardMaterial({ map: ft, bumpMap: fb, bumpScale: 0.004, roughnessMap: tex(this.floorRoughCanvas(), { repeat: [3, 3], color: false }), roughness: 1, metalness: 0, envMapIntensity: 0.7 });
      const floor = this.mesh(new THREE.PlaneGeometry(14, 12), this.floorMat, 0, 0, -0.5);
      floor.rotation.x = -Math.PI / 2;
      // brick walls
      const bc = brickCanvas(1024, 1024);
      const bt = tex(bc, { repeat: [3, 1.2] }), bb = tex(bc, { repeat: [3, 1.2], color: false });
      const brick = new THREE.MeshStandardMaterial({ map: bt, bumpMap: bb, bumpScale: 0.012, roughness: 0.92, envMapIntensity: 0.25 });
      this.mesh(new THREE.PlaneGeometry(12, 4), brick, 0, 2, -3.45);
      const bt2 = tex(bc, { repeat: [2.5, 1.2] }), bb2 = tex(bc, { repeat: [2.5, 1.2], color: false });
      const brick2 = new THREE.MeshStandardMaterial({ map: bt2, bumpMap: bb2, bumpScale: 0.012, roughness: 0.92, envMapIntensity: 0.25 });
      for (const s of [-1, 1]) {
        const w = this.mesh(new THREE.PlaneGeometry(10, 4), brick2, s * 5.2, 2, 0.5);
        w.rotation.y = -s * Math.PI / 2;
        // wainscot
        const pc = panelCanvas(1024, 256, 6, 1, '#3b2414');
        const wm = new THREE.MeshStandardMaterial({ map: tex(pc, { repeat: [2, 1] }), roughness: 0.5, envMapIntensity: 0.5 });
        const wn = this.mesh(new THREE.BoxGeometry(10, 1.15, 0.05), wm, s * 5.17, 0.575, 0.5);
        wn.rotation.y = -s * Math.PI / 2;
      }
      // ceiling + beams
      const cc = woodCanvas(512, 512, { base: '#2a1a10', plank: 64, gap: 'rgba(0,0,0,0.6)' });
      const ceil = this.mesh(new THREE.PlaneGeometry(14, 12), new THREE.MeshStandardMaterial({ map: tex(cc, { repeat: [4, 4] }), roughness: 0.8 }), 0, 3.6, -0.5);
      ceil.rotation.x = Math.PI / 2;
      const beamMat = new THREE.MeshStandardMaterial({ map: tex(woodCanvas(512, 128, { base: '#3a2414', plank: 128 }), { repeat: [3, 1] }), roughness: 0.7 });
      for (const z of [-2.6, -0.8, 1.0, 2.8]) this.mesh(new THREE.BoxGeometry(12, 0.22, 0.2), beamMat, 0, 3.49, z);
    }
    wearFloor(c) {
      const x = c.getContext('2d'), W = c.width, H = c.height;
      // the strip in front of the bar (canvas y ~ 0.39 of the tile) is worn to bare wood
      const band = H * 0.39;
      const g = x.createLinearGradient(0, band - 90, 0, band + 90);
      g.addColorStop(0, 'rgba(20,10,4,0)'); g.addColorStop(0.5, 'rgba(22,11,4,0.32)'); g.addColorStop(1, 'rgba(20,10,4,0)');
      x.fillStyle = g; x.fillRect(0, band - 90, W, 180);
      for (let i = 0; i < 260; i++) { // scuff streaks under the regulars' feet
        const yy = band + (rnd() - 0.5) * 130;
        x.strokeStyle = rnd() < 0.5 ? `rgba(18,9,3,${0.05 + rnd() * 0.12})` : `rgba(214,170,110,${0.03 + rnd() * 0.07})`;
        x.lineWidth = 0.8 + rnd() * 2.4;
        x.beginPath(); x.moveTo(rnd() * W, yy); x.lineTo(rnd() * W, yy + (rnd() - 0.5) * 8); x.stroke();
      }
      for (let i = 0; i < 14; i++) { // glass rings and old stains
        const cx = rnd() * W, cy = rnd() * H, r = 12 + rnd() * 30;
        x.strokeStyle = `rgba(24,12,4,${0.1 + rnd() * 0.15})`; x.lineWidth = 2 + rnd() * 3;
        x.beginPath(); x.ellipse(cx, cy, r, r * 0.8, rnd() * 3, 0, 7); x.stroke();
        x.fillStyle = 'rgba(26,13,4,0.05)'; x.beginPath(); x.ellipse(cx, cy, r * 0.8, r * 0.6, 0, 0, 7); x.fill();
      }
      for (let i = 0; i < 26; i++) { // sheen where the varnish survives
        const px = rnd() * W, py = rnd() * H, r = 40 + rnd() * 60;
        const gg = x.createRadialGradient(px, py, 2, px, py, r);
        gg.addColorStop(0, 'rgba(255,214,150,0.10)'); gg.addColorStop(1, 'rgba(255,214,150,0)');
        x.fillStyle = gg; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill();
      }
    }
    floorRoughCanvas() {
      // roughness map: the worn strip and the sheen patches are polished (darker = smoother)
      const c = canvas(512, 512), x = c.getContext('2d');
      x.fillStyle = '#787878'; x.fillRect(0, 0, 512, 512);
      const band = 512 * 0.39;
      const g = x.createLinearGradient(0, band - 60, 0, band + 60);
      g.addColorStop(0, 'rgba(120,120,120,0)'); g.addColorStop(0.5, 'rgba(64,64,64,1)'); g.addColorStop(1, 'rgba(120,120,120,0)');
      x.fillStyle = g; x.fillRect(0, band - 60, 512, 120);
      for (let i = 0; i < 90; i++) {
        const px = rnd() * 512, py = rnd() * 512, r = 8 + rnd() * 36, v = rnd() < 0.5 ? 40 : 160;
        const gg = x.createRadialGradient(px, py, 0, px, py, r);
        gg.addColorStop(0, `rgba(${v},${v},${v},0.5)`); gg.addColorStop(1, `rgba(${v},${v},${v},0)`);
        x.fillStyle = gg; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill();
      }
      for (let i = 0; i < 500; i++) { const v = (100 + rnd() * 60) | 0; x.fillStyle = `rgba(${v},${v},${v},0.35)`; x.fillRect(rnd() * 512, rnd() * 512, 1 + rnd() * 3, 1 + rnd() * 3); }
      return c;
    }
    buildBar() {
      const darkWood = tex(woodCanvas(1024, 256, { base: '#4a2a16', plank: 64, gap: 'rgba(0,0,0,0.35)' }), { repeat: [3, 1] });
      this.topMat = new THREE.MeshStandardMaterial({ map: darkWood, roughness: 0.22, metalness: 0, envMapIntensity: 1.2 });
      const panel = panelCanvas(2048, 256, 12, 1, '#3d2213');
      const frontMat = new THREE.MeshStandardMaterial({ map: tex(panel), bumpMap: tex(panel, { color: false }), bumpScale: 0.01, roughness: 0.45, envMapIntensity: 0.7 });
      const brassR = (() => { // brushed metal: faint lengthwise streaks in the roughness
        const c = canvas(128, 128), x = c.getContext('2d');
        x.fillStyle = '#404040'; x.fillRect(0, 0, 128, 128);
        for (let i = 0; i < 260; i++) {
          const v = (48 + rnd() * 80) | 0, px = rnd() * 128;
          x.strokeStyle = `rgba(${v},${v},${v},0.5)`; x.lineWidth = 0.5 + rnd() * 1.2;
          x.beginPath(); x.moveTo(px, 0); x.lineTo(px + (rnd() - 0.5) * 4, 128); x.stroke();
        }
        return tex(c, { color: false, repeat: [2, 1] });
      })();
      this.brass = new THREE.MeshStandardMaterial({ color: 0xd9a84e, metalness: 1, roughness: 1, roughnessMap: brassR, envMapIntensity: 1.1 });
      const L = 8.6;
      this.mesh(new THREE.BoxGeometry(L, 1.0, 0.08), frontMat, 0, 0.52, -1.52, true);
      this.mesh(new THREE.BoxGeometry(L, 1.0, 0.6), new THREE.MeshStandardMaterial({ color: 0x1c1009, roughness: 0.8 }), 0, 0.52, -1.86);
      this.mesh(new THREE.BoxGeometry(L + 0.1, 0.07, 0.78), this.topMat, 0, 1.06, -1.82, true);
      // rounded front edge of the top
      const edge = this.mesh(new THREE.CylinderGeometry(0.045, 0.045, L + 0.1, 16), this.topMat, 0, 1.05, -1.43, true); edge.rotation.z = Math.PI / 2;
      // brass trim + foot rail
      const trim = this.mesh(new THREE.CylinderGeometry(0.012, 0.012, L, 10), this.brass, 0, 0.98, -1.465); trim.rotation.z = Math.PI / 2;
      const rail = this.mesh(new THREE.CylinderGeometry(0.03, 0.03, L, 16), this.brass, 0, 0.2, -1.3, true); rail.rotation.z = Math.PI / 2;
      for (let x = -4; x <= 4; x += 1.6) {
        const br = this.mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.24, 8), this.brass, x, 0.2, -1.4); br.rotation.x = Math.PI / 2;
      }
      // kick plate
      this.mesh(new THREE.BoxGeometry(L, 0.08, 0.1), new THREE.MeshStandardMaterial({ color: 0x120a05, roughness: 0.6 }), 0, 0.04, -1.5);
      // beer taps: a brass T tower in the middle, a ceramic tower on each side
      this.buildTapTower(0, -1.7, ['#E5484D', '#3B6CFF', '#E8B64C'], ['BLONDE', 'XV', 'IPA']);
      this.buildTapTower(-2.4, -1.75, ['#1f4a32', '#F4EFE6'], ['BRUNE', 'CIDRE']);
      this.buildTapTower(2.4, -1.75, ['#6d2c3a', '#b8561a'], ['AMBRÉE', 'ROUSSE']);
      // drip trays + a few glasses on the bar
      const tray = new THREE.MeshStandardMaterial({ color: 0x8a8f96, metalness: 1, roughness: 0.35 });
      void tray; // drip trays are part of each tap tower
    }
    buildTapTower(x, z, cols, labels) {
      // a proper font: flanged foot, fluted brass column, T-bar with a frosted chrome band, lathe-turned handles
      // carrying an enamel badge (house names), curved spouts with a drip collar; a grilled drip tray under them
      const g = new THREE.Group(); g.position.set(x, 1.1, z); this.scene.add(g);
      const n = cols.length, half = 0.075 * n + 0.04;
      const chrome = this.chrome || (this.chrome = new THREE.MeshStandardMaterial({ color: 0xe6e8ec, metalness: 1, roughness: 0.18, envMapIntensity: 1.3 }));
      const frost = this.frost || (this.frost = new THREE.MeshPhysicalMaterial({ color: 0xdfe8ee, metalness: 0.6, roughness: 0.55, clearcoat: 0.4, envMapIntensity: 0.9 }));
      const add = (geo, mat, px, py, pz, rx, ry, rz) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.rotation.set(rx || 0, ry || 0, rz || 0); m.castShadow = true; g.add(m); return m; };
      add(lathe([[0, 0], [0.085, 0], [0.085, 0.012], [0.06, 0.022], [0.045, 0.04], [0, 0.04]], 32, 0), this.brass, 0, 0, 0);
      add(lathe([[0, 0], [0.04, 0], [0.036, 0.1], [0.034, 0.26], [0.042, 0.29], [0.042, 0.31], [0, 0.31]], 24, 0), this.brass, 0, 0.03, 0);
      add(new THREE.CylinderGeometry(0.034, 0.034, half * 2, 20), this.brass, 0, 0.36, 0, 0, 0, Math.PI / 2);
      add(new THREE.CylinderGeometry(0.0355, 0.0355, half * 2 - 0.06, 20), frost, 0, 0.36, 0, 0, 0, Math.PI / 2);
      for (const s of [-1, 1]) add(new THREE.SphereGeometry(0.036, 16, 12), this.brass, s * half, 0.36, 0);
      const handleGeo = lathe([[0, 0], [0.014, 0], [0.012, 0.03], [0.015, 0.09], [0.021, 0.17], [0.022, 0.2], [0.016, 0.215], [0, 0.218]], 18, 0);
      const spoutGeo = new THREE.TorusGeometry(0.035, 0.009, 10, 16, Math.PI / 2);
      for (let i = 0; i < n; i++) {
        const tx = (i - (n - 1) / 2) * 0.15;
        add(spoutGeo, chrome, tx, 0.325, 0.035, 0, Math.PI / 2, 0);
        add(new THREE.CylinderGeometry(0.011, 0.009, 0.03, 12), chrome, tx, 0.29, 0.07);
        add(new THREE.CylinderGeometry(0.02, 0.02, 0.025, 14), chrome, tx, 0.38, 0.02);
        const hm = new THREE.MeshPhysicalMaterial({ color: cols[i], roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.08 });
        add(handleGeo, hm, tx, 0.392, 0.02);
        // enamel badge: a shield with the house name
        const c = canvas(128, 160), cx = c.getContext('2d');
        cx.beginPath(); cx.moveTo(10, 10); cx.lineTo(118, 10); cx.lineTo(118, 100); cx.quadraticCurveTo(118, 140, 64, 154); cx.quadraticCurveTo(10, 140, 10, 100); cx.closePath();
        cx.fillStyle = '#E8B64C'; cx.fill(); cx.save(); cx.clip();
        cx.fillStyle = cols[i]; cx.fillRect(18, 18, 92, 128); cx.restore();
        cx.strokeStyle = '#F4EFE6'; cx.lineWidth = 3; cx.strokeRect(24, 24, 80, 2);
        cx.fillStyle = cols[i] === '#F4EFE6' ? '#0A0E1A' : '#F4EFE6'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
        cx.font = `400 ${labels[i].length > 5 ? 26 : 34}px ${DISPLAY}`; cx.fillText(labels[i], 64, 74);
        cx.font = `400 18px ${DISPLAY}`; cx.fillText('★ XV ★', 64, 112);
        const badge = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.0625), new THREE.MeshStandardMaterial({ map: tex(c), transparent: true, alphaTest: 0.5, roughness: 0.3, metalness: 0.1 }));
        badge.position.set(tx, 0.53, 0.02 + 0.0225); g.add(badge);
      }
      // drip tray with a grille
      const tw = Math.max(0.36, half * 2 + 0.08);
      const tray = new THREE.Mesh(new THREE.BoxGeometry(tw, 0.018, 0.15), chrome); tray.position.set(0, 0.009, 0.1); g.add(tray);
      const rib = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 1, roughness: 0.3 });
      const ribGeo = new THREE.BoxGeometry(tw - 0.03, 0.004, 0.006);
      for (let k = 0; k < 9; k++) { const r = new THREE.Mesh(ribGeo, rib); r.position.set(0, 0.02, 0.04 + k * 0.0145); g.add(r); }
    }
    buildBackBar() {
      // base cabinet
      const cab = new THREE.MeshStandardMaterial({ map: tex(panelCanvas(2048, 256, 10, 1, '#331c0e')), roughness: 0.5 });
      this.mesh(new THREE.BoxGeometry(7.6, 0.95, 0.5), cab, 0, 0.475, -3.15, true);
      this.mesh(new THREE.BoxGeometry(7.7, 0.05, 0.56), this.topMat, 0, 0.97, -3.15, true);
      // mirror with a wooden frame
      const mirror = new THREE.MeshStandardMaterial({ color: 0x8c8a86, metalness: 1, roughness: 0.08, envMapIntensity: 0.55 });
      this.mesh(new THREE.PlaneGeometry(5.4, 1.25), mirror, 0, 1.68, -3.42, false);
      const frame = new THREE.MeshStandardMaterial({ color: 0x2a160b, roughness: 0.4 });
      for (const [w, h, x, y] of [[5.6, 0.1, 0, 2.33], [5.6, 0.1, 0, 1.03], [0.1, 1.4, -2.75, 1.68], [0.1, 1.4, 2.75, 1.68]]) this.mesh(new THREE.BoxGeometry(w, h, 0.08), frame, x, y, -3.4);
      // glass sheen: soft vertical streaks across the mirror
      const shC = canvas(64, 256), shX = shC.getContext('2d');
      const shG = shX.createLinearGradient(0, 0, 64, 0);
      shG.addColorStop(0, 'rgba(255,228,186,0)'); shG.addColorStop(0.5, 'rgba(255,228,186,0.55)'); shG.addColorStop(1, 'rgba(255,228,186,0)');
      shX.fillStyle = shG; shX.fillRect(0, 0, 64, 256);
      const shT = tex(shC);
      for (const [sx, sw] of [[-1.7, 0.3], [0.55, 0.42]]) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(sw, 1.24), new THREE.MeshBasicMaterial({ map: shT, transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
        m.position.set(sx + sw / 2, 1.68, -3.405); m.rotation.z = 0.1; this.scene.add(m);
      }
      // shelves with LED strips underneath and bottles on top
      const shelfMat = new THREE.MeshStandardMaterial({ color: 0x3a2213, roughness: 0.35 });
      const led = new THREE.MeshBasicMaterial({ color: 0xffc98a, toneMapped: false });
      const shelfY = [1.42, 1.9];
      for (const y of shelfY) {
        this.mesh(new THREE.BoxGeometry(5.3, 0.04, 0.26), shelfMat, 0, y, -3.27, true);
        this.mesh(new THREE.BoxGeometry(5.2, 0.008, 0.02), led, 0, y - 0.024, -3.2, false);
      }
      for (const s of [-1, 1]) for (const y of shelfY) { const br = this.mesh(new THREE.BoxGeometry(0.03, 0.08, 0.2), this.brass, s * 2.62, y - 0.05, -3.27); br.castShadow = false; }
      // trophies among the bottles: [shape, metal, x, y, z, scale, rotY]; the bottles leave their spots free
      this.trophySpots = [['shield', 'silver', 1.72, 1.92, -3.29, 0.95, -0.08], ['cup', 'gold', -0.95, 1.92, -3.27, 0.95, 0.1], ['ball', 'gold', 2.2, 1.44, -3.25, 1.1, 0.3]];
      this.buildBottles(shelfY.concat([0.995]));
      this.buildShelfTrophies();
      // little LED warm lights
      for (const x of [-1.8, 0, 1.8]) { const l = new THREE.PointLight(0xffb070, 0.5, 2.2, 2); l.position.set(x, 1.36, -3.1); this.scene.add(l); }
      // joinery around the mirror: fluted pilasters with plinths and capitals, a moulded cornice, brass picture lamps
      const oak = new THREE.MeshStandardMaterial({ map: tex(woodCanvas(256, 512, { base: '#3a2011', plank: 256 })), roughness: 0.38, envMapIntensity: 0.8 });
      for (const s of [-1, 1]) {
        const px = s * 2.93;
        this.mesh(new THREE.BoxGeometry(0.2, 1.3, 0.1), oak, px, 1.67, -3.37, true);
        for (let k = -1; k <= 1; k++) { const fl = this.mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.12, 8, 1, false, -Math.PI / 2, Math.PI), oak, px + k * 0.05, 1.67, -3.32); fl.castShadow = false; }
        this.mesh(new THREE.BoxGeometry(0.26, 0.08, 0.14), oak, px, 1.04, -3.36);
        this.mesh(new THREE.BoxGeometry(0.26, 0.06, 0.14), oak, px, 2.3, -3.36);
      }
      this.mesh(new THREE.BoxGeometry(6.2, 0.07, 0.16), oak, 0, 2.375, -3.36, true);
      const crown = this.mesh(new THREE.CylinderGeometry(0.03, 0.03, 6.1, 12), oak, 0, 2.345, -3.29); crown.rotation.z = Math.PI / 2;
      const bulb = new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false });
      for (const x of [-1.9, 1.9]) {
        const arm = this.mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.22, 8), this.brass, x, 2.3, -3.25); arm.rotation.x = Math.PI / 2.6;
        const shade = this.mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.12, 16, 1, true), this.brass, x, 2.24, -3.15); shade.rotation.x = -0.5;
        this.mesh(new THREE.SphereGeometry(0.018, 10, 8), bulb, x, 2.22, -3.13, false);
      }
    }
    buildBottles(levels) {
      // Back-bar bottles (reworked 2026-10-30): lathe silhouettes cut from real bottle shapes (Bordeaux, Burgundy, Alsace flute,
      // magnum, round and square spirits, gin, rum, cognac flask, pastis litre, aperitif, liqueur, longneck beer), tinted glass in
      // three passes (back faces, front faces, an additive reflection-only pass lit by a softbox PMREM so the glass carries the
      // vertical highlights of a real back bar), an inner liquid mesh cut at its fill level with a meniscus, closures (foil
      // capsules, wax, screw caps, bar stoppers, pourers, crown caps) and fictional labels from one canvas atlas.
      // Everything is merged per material (~40 draw calls for ~150 bottles). Uses its own seed and puts the shared one back
      // where the old bottles left it, so the rest of the pub's random decor is unchanged.
      const seed0 = SEEDR; SEEDR = 90917;
      const TAU = Math.PI * 2;
      const qb = (a, c, b, n) => { const o = []; for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t; o.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]); } return o; };
      const fine = (pts, step) => {
        const o = [pts[0]];
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1], b = pts[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (step || 0.012)));
          for (let j = 1; j <= n; j++) o.push([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]);
        }
        return o;
      };
      // ---- silhouettes: r body radius, h top of the straight body, nr neck radius, sh where the shoulder meets the neck,
      // c shoulder control (0..1 toward the neck / toward sh: high = round, square-ish shoulder), top, lip ring, body bulge
      const K = {
        bordeaux: { r: 0.037, h: 0.195, nr: 0.0148, sh: 0.238, c: [0.04, 0.92], top: 0.3, lip: 0.0022, base: 0.028, label: [0.035, 0.15] },
        burgundy: { r: 0.040, h: 0.112, nr: 0.0152, sh: 0.228, c: [0.02, 0.5], top: 0.3, lip: 0.0022, base: 0.03, label: [0.03, 0.105] },
        flute: { r: 0.0335, h: 0.125, nr: 0.0135, sh: 0.262, c: [0.06, 0.42], top: 0.338, lip: 0.002, base: 0.012, label: [0.03, 0.12] },
        magnum: { r: 0.05, h: 0.255, nr: 0.0175, sh: 0.31, c: [0.04, 0.9], top: 0.405, lip: 0.0025, base: 0.035, label: [0.06, 0.2] },
        spirit: { r: 0.041, h: 0.186, nr: 0.0162, sh: 0.218, c: [0.05, 0.85], top: 0.272, lip: 0.0025, base: 0.008, label: [0.035, 0.17] },
        square: { r: 0.045, h: 0.172, nr: 0.0175, sh: 0.192, c: [0.02, 0.92], top: 0.245, lip: 0.003, base: 0.01, label: [0.03, 0.16], sq: 5 },
        gin: { r: 0.042, h: 0.198, nr: 0.019, sh: 0.222, c: [0.04, 0.88], top: 0.262, lip: 0.003, base: 0.01, label: [0.05, 0.18], sq: 2.6 },
        rum: { r: 0.047, h: 0.13, nr: 0.017, sh: 0.172, c: [0.12, 0.62], top: 0.222, lip: 0.003, base: 0.01, label: [0.025, 0.12], bulge: 0.004 },
        flask: { r: 0.046, h: 0.15, nr: 0.016, sh: 0.176, c: [0.03, 0.85], top: 0.215, lip: 0.003, base: 0.01, label: [0.03, 0.14], flat: 0.55 },
        pastis: { r: 0.043, h: 0.228, nr: 0.0172, sh: 0.262, c: [0.08, 0.72], top: 0.322, lip: 0.0028, base: 0.01, label: [0.05, 0.2] },
        aperitif: { r: 0.0385, h: 0.158, nr: 0.0168, sh: 0.204, c: [0.05, 0.6], top: 0.272, lip: 0.0026, base: 0.01, label: [0.035, 0.15] },
        liqueur: { r: 0.033, h: 0.165, nr: 0.0122, sh: 0.215, c: [0.1, 0.45], top: 0.305, lip: 0.002, base: 0.008, label: [0.03, 0.15], bulge: 0.005 },
        beer: { r: 0.0305, h: 0.118, nr: 0.0128, sh: 0.188, c: [0.0, 0.32], top: 0.232, lip: 0.0028, base: 0.006, label: [0.03, 0.105] },
      };
      for (const k in K) {
        const d = K[k], r = d.r, lipH = 0.007;
        const body = [[0, 0], [r - 0.006, 0], ...qb([r - 0.006, 0], [r, 0], [r, 0.008], 4)];
        if (d.bulge) body.push([r + d.bulge * 0.6, d.h * 0.35], [r + d.bulge, d.h * 0.7]);
        body.push([r + (d.bulge || 0) * 0.8, d.h]);
        const rb = r + (d.bulge || 0) * 0.8;
        const ctrl = [rb + (d.nr - rb) * d.c[0], d.h + (d.sh - d.h) * d.c[1]];
        const sh = qb([rb, d.h], ctrl, [d.nr, d.sh], 14);
        const neck = [[d.nr * 0.98, d.top - lipH - 0.004], [d.nr + d.lip, d.top - lipH], [d.nr + d.lip, d.top - 0.0015], [d.nr + d.lip * 0.4, d.top], [d.nr - 0.0035, d.top], [0, d.top]];
        d.pts = fine(body).concat(fine([[rb, d.h], ...sh]).slice(1), fine([[d.nr, d.sh], ...neck]).slice(1));
        // radius of the outside wall at a height (profile is monotonic in y up to the lip)
        const prof = d.pts;
        d.rAt = (y) => { for (let i = 1; i < prof.length; i++) { const a = prof[i - 1], b = prof[i]; if (b[1] > a[1] && y >= a[1] && y <= b[1]) return a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]); } return d.nr; };
        d.seg = d.sq ? 36 : 28;
      }
      // rounded-square bodies: push the round lathe out toward a superellipse below the shoulder
      const squarify = (g, d, inset) => {
        if (!d.sq && !d.flat) return g;
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
          let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
          if (d.sq) {
            const w = y < d.h ? 1 : y < d.h + 0.018 ? 1 - (y - d.h) / 0.018 : 0, th = Math.atan2(x, z), n = d.sq;
            const kk = Math.pow(Math.pow(Math.abs(Math.cos(th)), n) + Math.pow(Math.abs(Math.sin(th)), n), -1 / n);
            x *= 1 + (kk - 1) * w; z *= 1 + (kk - 1) * w;
          }
          if (d.flat) { const w = y < d.sh ? 1 : y < d.sh + 0.01 ? 1 - (y - d.sh) / 0.01 : 0; z *= 1 - (1 - d.flat) * w; }
          p.setXYZ(i, x, y, z);
        }
        g.computeVertexNormals();
        return g;
      };
      for (const k in K) K[k].geo = squarify(lathe(K[k].pts, K[k].seg), K[k]);
      // liquid inside, cut at height L with a meniscus climbing the wall
      const liquidGeo = (d, L) => {
        const wall = 0.0026, y0 = d.base, pts = [[0, y0]];
        for (let y = y0; y < L - 0.002; y += 0.006) pts.push([Math.max(0.002, d.rAt(Math.max(y, 0.008)) - wall), y]);
        const rl = Math.max(0.002, d.rAt(L) - wall);
        pts.push([rl, L - 0.001], [rl - 0.0006, L + 0.0018], [rl * 0.82, L + 0.0002], [0, L]);
        return squarify(lathe(pts, d.seg), d);
      };
      // ---- environment for the glass: a dim warm room with softboxes, so reflections read as long vertical highlights
      if (!this.bottleEnv && this.gl) {
        const es = new THREE.Scene();
        es.add(new THREE.Mesh(new THREE.BoxGeometry(10, 6, 10), new THREE.MeshBasicMaterial({ color: 0x24140a, side: THREE.BackSide })));
        const panel = (x, y, z, w, h, c, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, y * 0.3, 0); es.add(m); };
        panel(-2.6, 0.6, 3.6, 0.45, 3.4, 0xffe6c4, 5); // tall strips in front-left / front-right: the classic glass streaks
        panel(2.9, 0.4, 3.2, 0.3, 3.2, 0xffd8a8, 3.5);
        panel(0, 2.9, 0.5, 3.5, 1.2, 0xffd49a, 2.2); // ceiling lamps
        panel(0.6, 0.2, 4.9, 2.2, 1.3, 0xa8c0ff, 1.1); // the street window
        panel(0, -0.2, -4.9, 4, 0.12, 0xffb070, 4); // LED strip behind
        panel(-4.9, 0.5, 0, 1.6, 1.0, 0xff9a60, 1.2);
        const pm = new THREE.PMREMGenerator(this.gl);
        this.bottleEnv = pm.fromScene(es, 0.015).texture; pm.dispose();
        es.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
      }
      const envM = this.bottleEnv || null;
      // ---- materials
      const GL = {
        clear: [0xf2f7f3, 0.16, 0.02], flint: [0xdfe8c8, 0.2, 0.02], green: [0x1f421f, 0.7, 0.03], dark: [0x14281a, 0.84, 0.03],
        amber: [0x6a3410, 0.74, 0.03], brown: [0x3a1c08, 0.86, 0.04], cobalt: [0x2c56b8, 0.52, 0.02], aqua: [0xbfe6de, 0.24, 0.02],
        frost: [0xe8eef0, 0.62, 0.42], smoke: [0x585450, 0.5, 0.03],
      };
      const glass = {};
      for (const g in GL) {
        const [c, op, ro] = GL[g];
        glass[g] = {
          back: new THREE.MeshStandardMaterial({ color: c, roughness: ro + 0.1, metalness: 0, transparent: true, opacity: op * 0.55, depthWrite: false, side: THREE.BackSide, envMap: envM, envMapIntensity: 0.4 }),
          front: new THREE.MeshPhysicalMaterial({ color: c, roughness: ro, metalness: 0, transparent: true, opacity: op, depthWrite: false, envMap: envM, envMapIntensity: 0.5, clearcoat: ro > 0.2 ? 0.2 : 0 }),
        };
      }
      const shine = new THREE.MeshPhysicalMaterial({ color: 0x000000, roughness: 0.05, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04, reflectivity: 0.7,
        envMap: envM, envMapIntensity: 2.2, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      const shineFrost = new THREE.MeshPhysicalMaterial({ color: 0x000000, roughness: 0.4, metalness: 0, reflectivity: 0.5, envMap: envM, envMapIntensity: 1.4, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      const liqMats = new Map();
      const liqMat = (c, op) => {
        const key = c + ':' + op;
        if (!liqMats.has(key)) {
          const col = new THREE.Color(c);
          liqMats.set(key, new THREE.MeshPhysicalMaterial({ color: col, emissive: col.clone().multiplyScalar(0.05), roughness: 0.08, metalness: 0, transparent: true, opacity: op,
            depthWrite: false, envMap: envM, envMapIntensity: 0.5, clearcoat: 0.5 }));
        }
        return liqMats.get(key);
      };
      const metal = (c, ro, k) => new THREE.MeshPhysicalMaterial({ color: c, metalness: 1, roughness: ro, envMap: envM, envMapIntensity: k || 1.2, clearcoat: 0.3 });
      const CL = {
        foilRed: metal(0x7a1420, 0.28), foilBlack: metal(0x1a1a1e, 0.3), foilGold: metal(0xc79a3e, 0.25), foilGreen: metal(0x1e4a2c, 0.3), foilCream: metal(0xd8cfb8, 0.3),
        capBlack: new THREE.MeshPhysicalMaterial({ color: 0x141416, roughness: 0.32, clearcoat: 0.6, envMap: envM, envMapIntensity: 0.8 }),
        capGold: metal(0xd2a54a, 0.22), capSilver: metal(0xd6d9de, 0.2), capRed: metal(0xa01a22, 0.3),
        wax: new THREE.MeshPhysicalMaterial({ color: 0x8a121a, roughness: 0.3, clearcoat: 0.7, envMap: envM, envMapIntensity: 0.7 }),
        waxBlack: new THREE.MeshPhysicalMaterial({ color: 0x18110e, roughness: 0.28, clearcoat: 0.7, envMap: envM, envMapIntensity: 0.7 }),
        wood: new THREE.MeshStandardMaterial({ color: 0x3a1f10, roughness: 0.45, envMap: envM, envMapIntensity: 0.5 }),
        cork: new THREE.MeshStandardMaterial({ color: 0xb08250, roughness: 0.92, envMap: envM, envMapIntensity: 0.2 }),
        chrome: metal(0xe8eaee, 0.12, 1.6), rubber: new THREE.MeshStandardMaterial({ color: 0x101012, roughness: 0.6 }),
        crown: metal(0xb88a30, 0.3),
      };
      // ---- labels: one atlas of fictional brands, 8 x 4 cells of 256 x 320 (aspect 0.8), shaped ones cut by alpha
      const CW = 256, CH = 320, AC = 8, AR = 4, atlas = canvas(CW * AC, CH * AR), ax = atlas.getContext('2d');
      let cellN = 0;
      const SERIF = 'Georgia, "Times New Roman", serif', SANS = '"Helvetica Neue", Arial, sans-serif', DISP = '"Bebas Neue", Impact, "Arial Narrow", sans-serif';
      const fitText = (t, maxW, size, font, weight) => { let s = size; do { ax.font = `${weight || ''} ${s}px ${font}`; s -= 1; } while (ax.measureText(t).width > maxW && s > 6); };
      const text = (t, x, y, maxW, size, font, col, weight, ls) => { fitText(t, maxW, size, font, weight); ax.fillStyle = col; ax.textAlign = 'center'; ax.textBaseline = 'middle'; if (ls != null && 'letterSpacing' in ax) ax.letterSpacing = ls + 'px'; ax.fillText(t, x, y); if ('letterSpacing' in ax) ax.letterSpacing = '0px'; };
      const lines = (x0, x1, y, n, col, gap) => { ax.fillStyle = col; for (let i = 0; i < n; i++) { const w = (x1 - x0) * (0.55 + rnd() * 0.45); ax.fillRect((x0 + x1) / 2 - w / 2, y + i * (gap || 7), w, 2); } };
      const grain = (x, y, w, h, k) => { for (let i = 0; i < 500; i++) { ax.fillStyle = `rgba(${rnd() < 0.5 ? '60,40,20' : '255,255,255'},${rnd() * (k || 0.06)})`; ax.fillRect(x + rnd() * w, y + rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2); } };
      const shapePath = (shape, x, y, w, h) => {
        ax.beginPath();
        if (shape === 'oval') ax.ellipse(x + w / 2, y + h / 2, w / 2 - 2, h / 2 - 2, 0, 0, TAU);
        else if (shape === 'arch') { ax.moveTo(x + 2, y + h - 2); ax.lineTo(x + 2, y + w / 2); ax.arc(x + w / 2, y + w / 2, w / 2 - 2, Math.PI, 0); ax.lineTo(x + w - 2, y + h - 2); ax.closePath(); }
        else if (shape === 'shield') { ax.moveTo(x + 4, y + 6); ax.lineTo(x + w - 4, y + 6); ax.lineTo(x + w - 4, y + h * 0.62); ax.quadraticCurveTo(x + w - 6, y + h * 0.9, x + w / 2, y + h - 4); ax.quadraticCurveTo(x + 6, y + h * 0.9, x + 4, y + h * 0.62); ax.closePath(); }
        else if (shape === 'band') ax.rect(x, y + h * 0.18, w, h * 0.64);
        else ax.rect(x, y, w, h);
      };
      // one label design into the next cell; returns its uv rectangle [u0, v0, u1, v1] and the visible band (for 'band' shapes)
      const label = (L) => {
        const cx = (cellN % AC) * CW, cy = ((cellN / AC) | 0) * CH; cellN++;
        const w = CW, h = CH, m = w / 2 + cx;
        ax.save(); shapePath(L.shape, cx, cy, w, h); ax.clip();
        const gr = ax.createLinearGradient(cx, cy, cx + w, cy + h); gr.addColorStop(0, L.paper); gr.addColorStop(1, shadeHex(L.paper, 0.86));
        ax.fillStyle = gr; ax.fillRect(cx, cy, w, h); grain(cx, cy, w, h, L.dark ? 0.08 : 0.06);
        const ink = L.ink, acc = L.acc;
        ax.strokeStyle = acc; ax.lineWidth = 3; shapePath(L.shape, cx + 9, cy + 9, w - 18, h - 18); ax.stroke();
        ax.lineWidth = 1; shapePath(L.shape, cx + 15, cy + 15, w - 30, h - 30); ax.stroke();
        const top = L.shape === 'arch' ? cy + 70 : L.shape === 'band' ? cy + 78 : cy + 46;
        switch (L.deco) {
          case 'house': { // engraved chateau
            ax.strokeStyle = ink; ax.lineWidth = 1.5; const bx = m, by = top + 46;
            ax.strokeRect(bx - 42, by - 18, 84, 30); ax.strokeRect(bx - 12, by - 34, 24, 46);
            ax.beginPath(); ax.moveTo(bx - 16, by - 34); ax.lineTo(bx, by - 52); ax.lineTo(bx + 16, by - 34); ax.moveTo(bx - 46, by - 18); ax.lineTo(bx - 30, by - 32); ax.lineTo(bx + 30, by - 32); ax.lineTo(bx + 46, by - 18); ax.stroke();
            for (let i = -3; i <= 3; i++) if (i) ax.strokeRect(bx + i * 12 - 3, by - 10, 6, 9);
            for (let i = 0; i < 18; i++) { ax.beginPath(); ax.moveTo(cx + 30 + i * 11, by + 16); ax.lineTo(cx + 34 + i * 11, by + 12); ax.stroke(); }
            break; }
          case 'sun': { ax.fillStyle = acc; ax.beginPath(); ax.arc(m, top + 34, 26, 0, TAU); ax.fill(); ax.strokeStyle = acc; ax.lineWidth = 2;
            for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; ax.beginPath(); ax.moveTo(m + Math.cos(a) * 32, top + 34 + Math.sin(a) * 32); ax.lineTo(m + Math.cos(a) * 44, top + 34 + Math.sin(a) * 44); ax.stroke(); } break; }
          case 'leaf': { ax.strokeStyle = acc; ax.lineWidth = 2; ax.beginPath(); ax.arc(m, top + 36, 34, 0, TAU); ax.stroke(); ax.fillStyle = acc;
            for (let i = 0; i < 7; i++) { const a = -Math.PI / 2 + (i - 3) * 0.42; ax.save(); ax.translate(m + Math.cos(a) * 16, top + 40 + Math.sin(a) * 16); ax.rotate(a + Math.PI / 2); ax.beginPath(); ax.ellipse(0, 0, 5, 13, 0, 0, TAU); ax.fill(); ax.restore(); }
            ax.beginPath(); ax.arc(m, top + 52, 6, 0, TAU); ax.fill(); break; }
          case 'crest': { ax.fillStyle = acc; ax.beginPath(); ax.moveTo(m - 24, top + 6); ax.lineTo(m + 24, top + 6); ax.lineTo(m + 24, top + 38); ax.quadraticCurveTo(m, top + 66, m - 24, top + 38); ax.closePath(); ax.fill();
            ax.fillStyle = L.paper; ax.font = `bold 26px ${SERIF}`; ax.textAlign = 'center'; ax.textBaseline = 'middle'; ax.fillText(L.mono || L.name[0], m, top + 30); break; }
          case 'stripes': { ax.fillStyle = acc; ax.fillRect(cx + 15, top + 6, w - 30, 10); ax.fillRect(cx + 15, top + 22, w - 30, 4); break; }
          case 'medal': { ax.fillStyle = acc; ax.beginPath(); ax.arc(m, top + 34, 30, 0, TAU); ax.fill(); ax.strokeStyle = L.paper; ax.lineWidth = 1.5; ax.beginPath(); ax.arc(m, top + 34, 24, 0, TAU); ax.stroke();
            text(L.mono || '★', m, top + 35, 40, 22, SERIF, L.paper, 'bold'); break; }
          default: break;
        }
        let y = top + (L.deco ? 92 : 30);
        if (L.pre) { text(L.pre, m, y, w - 50, 13, SANS, ink, '600', 3); y += 24; }
        for (const n of L.name) { text(n, m, y + 12, w - 40, L.size || 40, L.font || SERIF, L.nameCol || ink, L.weight || 'bold', L.ls); y += (L.size || 40) * 0.95; }
        if (L.sub) { y += 4; text(L.sub, m, y + 6, w - 60, 15, L.subFont || SERIF, acc, 'italic', 1); y += 24; }
        if (L.big) { text(L.big, m, y + 22, w - 80, 46, DISP, acc, '', 2); y += 50; }
        lines(cx + 50, cx + w - 50, Math.min(y + 8, cy + h - 66), 2, shadeHex(ink, L.dark ? 0.7 : 1.6) , 8);
        text(L.foot || '70 cl · 40 % vol', m, cy + h - 36, w - 70, 13, SANS, ink, '500', 1);
        ax.restore();
        const pad = 0.5;
        return [(cx + pad) / atlas.width, 1 - (cy + h - pad) / atlas.height, (cx + w - pad) / atlas.width, 1 - (cy + pad) / atlas.height];
      };
      const P = (paper, ink, acc, o) => Object.assign({ paper, ink, acc, shape: 'rect' }, o);
      // ---- families (all names fictional)
      const FAM = {
        redWine: { kinds: ['bordeaux', 'bordeaux', 'burgundy'], glass: ['dark', 'green', 'dark'], liq: [0x3a0610, 0.95], close: ['foilRed', 'foilBlack', 'foilGold', 'wax'], sealed: 0.85,
          labs: [P('#efe6cf', '#2a1a10', '#7a1420', { deco: 'house', name: ['Château', 'Lagravère'], sub: 'Grand Vin de Bordeaux', foot: '2019 · 75 cl · 13,5 %' }),
            P('#f4efe2', '#1d1d1d', '#9a7a3a', { deco: 'crest', mono: 'M', name: ['Château', 'Mauvezin'], sub: 'Saint-Émilion', foot: '2018 · 75 cl · 14 %' }),
            P('#1b1814', '#e8d9b0', '#c79a3e', { dark: 1, shape: 'band', name: ['Clos des', 'Sept Ormes'], sub: 'Côtes du Rhône', foot: '2020 · 75 cl', size: 34 }),
            P('#e9e1cf', '#3a1a20', '#5a1520', { deco: 'stripes', name: ['Domaine', 'Barthas'], sub: 'Minervois', foot: '2021 · 75 cl · 13 %' })] },
        whiteWine: { kinds: ['flute', 'burgundy', 'bordeaux'], glass: ['flint', 'green', 'flint'], liq: [0xd9c46a, 0.7], close: ['foilGold', 'foilGreen', 'foilCream'], sealed: 0.8,
          labs: [P('#f6f2e6', '#2b3a2a', '#3a6a3a', { shape: 'arch', deco: 'leaf', name: ['Frénel'], pre: 'DOMAINE', sub: 'Riesling · Alsace', foot: '2022 · 75 cl' }),
            P('#fbf8ef', '#1d2a3a', '#c79a3e', { deco: 'crest', mono: 'H', name: ['Haut-Vallon'], sub: 'Chablis', foot: '2021 · 75 cl · 12,5 %' })] },
        whisky: { kinds: ['square', 'spirit', 'square'], glass: ['clear', 'clear', 'smoke'], liq: [0x8a400e, 0.86], close: ['wood', 'capBlack', 'capGold'], sealed: 0.35, pour: 0.5,
          labs: [P('#151412', '#e6d4a4', '#c79a3e', { dark: 1, pre: 'SINGLE MALT', name: ['Glen Arrach'], big: '12', sub: 'Years · Speyside', foot: '70 cl · 43 % vol' }),
            P('#efe3c4', '#2a1a10', '#8a2a14', { deco: 'medal', mono: 'K', name: ['Old Kestrel'], sub: 'Blended Scotch', foot: '70 cl · 40 % vol' }),
            P('#e8e4da', '#1b2a20', '#2a5a3a', { shape: 'shield', pre: 'HIGHLAND', name: ['Ben Corran'], big: '15', foot: '70 cl · 46 %' })] },
        cognac: { kinds: ['flask', 'rum'], glass: ['clear'], liq: [0x7a3410, 0.9], close: ['wood', 'waxBlack', 'capGold'], sealed: 0.5, pour: 0.25,
          labs: [P('#141210', '#d8bf80', '#c79a3e', { dark: 1, shape: 'oval', deco: 'crest', mono: 'D', name: ['Dauzat'], pre: 'MAISON', big: 'XO', foot: 'Cognac · 70 cl' }),
            P('#efe6d0', '#3a1a0c', '#9a6a2a', { shape: 'arch', name: ['Vieux', 'Ferrand'], big: 'VSOP', foot: 'Armagnac · 70 cl' })] },
        gin: { kinds: ['gin', 'gin', 'spirit'], glass: ['cobalt', 'aqua', 'clear'], liq: [0xe4f0ec, 0.07], close: ['capSilver', 'capBlack', 'wood'], sealed: 0.4, pour: 0.5,
          labs: [P('#f2efe6', '#1a2e5a', '#2a5a8a', { deco: 'leaf', name: ['Hartmoor'], sub: 'London Dry Gin', foot: '70 cl · 41,6 %' }),
            P('#1e3a3a', '#e8efe6', '#c9b27a', { dark: 1, shape: 'oval', pre: 'BOTANICAL', name: ['Saint-Ondrel'], sub: 'Gin de Bretagne', foot: '50 cl · 43 %', size: 32 }),
            P('#e6efe8', '#203a2a', '#7a2a4a', { shape: 'arch', deco: 'medal', mono: 'B', name: ['Bramble', '& Co'], foot: '70 cl · 40 %', size: 34 })] },
        vodka: { kinds: ['spirit'], glass: ['frost', 'clear'], liq: [0xeef4f4, 0.06], close: ['capSilver', 'capBlack', 'capRed'], sealed: 0.4, pour: 0.5,
          labs: [P('#f6f6f4', '#14161c', '#a01a22', { deco: 'stripes', name: ['VOLNAYA'], font: SANS, size: 34, ls: 4, sub: 'Vodka · Pure Grain', foot: '70 cl · 40 % vol' }),
            P('#10141c', '#e6e8ee', '#8fa6c8', { dark: 1, shape: 'band', name: ['SEVERNY', 'LYOD'], font: SANS, size: 32, ls: 3, foot: '70 cl · 40 %' })] },
        rum: { kinds: ['rum', 'spirit', 'rum'], glass: ['amber', 'clear', 'brown'], liq: [0x5a2608, 0.92], close: ['wood', 'capBlack', 'capGold'], sealed: 0.4, pour: 0.45,
          labs: [P('#b81f28', '#f4efe6', '#e8b64c', { deco: 'sun', name: ['Capitán', 'Moreno'], sub: 'Ron Añejo', foot: '70 cl · 40 %', nameCol: '#f8eedc' }),
            P('#efe2c0', '#3a1a08', '#2a5a3a', { shape: 'oval', deco: 'leaf', name: ['Isla', 'Cabrita'], sub: 'Rhum Ambré', foot: '70 cl · 45 %' }),
            P('#1c1410', '#e8b64c', '#b81f28', { dark: 1, shape: 'shield', name: ['Morne', 'Rouge'], big: 'VIEUX', foot: 'Rhum agricole · 50 cl', size: 34 })] },
        pastis: { kinds: ['pastis'], glass: ['clear'], liq: [0xb88418, 0.8], close: ['capGold', 'capSilver'], sealed: 0.25, pour: 0.6,
          labs: [P('#1a3a7a', '#f4efe6', '#e8b64c', { deco: 'sun', name: ['Mistral'], pre: 'PASTIS', sub: 'de Marseille', foot: '1 L · 45 % vol', nameCol: '#f6d36a' }),
            P('#f6e7a0', '#1a2a5a', '#c0302a', { shape: 'arch', deco: 'stripes', name: ['Calanque'], pre: 'ANIS', sub: 'Apéritif anisé', foot: '1 L · 45 %' })] },
        aperitif: { kinds: ['aperitif'], glass: ['clear', 'clear', 'smoke'], liq: [0x6a0810, 0.9], close: ['capBlack', 'capGold', 'capRed'], sealed: 0.35, pour: 0.4,
          labs: [P('#f2ead8', '#7a1018', '#7a1018', { shape: 'oval', deco: 'medal', mono: 'V', name: ['Vespera'], pre: 'BITTER', sub: 'Aperitivo', foot: '70 cl · 25 %' }),
            P('#5a1018', '#f2e6cc', '#d2a54a', { dark: 1, name: ['Quinquina', 'Brune'], sub: 'Vin aromatisé', foot: '75 cl · 17 %', size: 34 }),
            P('#efe8d6', '#2a2a2a', '#b81f28', { deco: 'crest', mono: 'F', name: ['Rosso', 'Fiorai'], sub: 'Vermouth', foot: '75 cl · 16 %' })] },
        liqueur: { kinds: ['liqueur', 'liqueur', 'aperitif'], glass: ['green', 'clear', 'amber'], liq: [0x6a8a18, 0.85], liq2: [0xd8a020, 0.8], close: ['wax', 'waxBlack', 'capGold'], sealed: 0.5, pour: 0.2,
          labs: [P('#efe4c4', '#204a2a', '#9a7a3a', { shape: 'arch', deco: 'crest', mono: '✠', name: ['Liqueur', 'des Moines'], foot: '70 cl · 55 %', size: 32 }),
            P('#e8e6d6', '#4a3a10', '#7a8a20', { shape: 'oval', deco: 'leaf', name: ['Herbe de', 'St-Aubrac'], foot: '50 cl · 40 %', size: 30 })] },
        beer: { kinds: ['beer'], glass: ['amber', 'brown', 'green'], liq: [0x7a4008, 0.9], close: ['crown', 'capRed', 'capGold'], sealed: 1,
          labs: [P('#efe2bc', '#1a2a4a', '#b81f28', { shape: 'shield', deco: 'stripes', name: ['La Mêlée'], sub: 'Bière Blonde', foot: '33 cl · 5,5 %', size: 34 }),
            P('#1a2a4a', '#f4efe6', '#e8b64c', { dark: 1, shape: 'oval', pre: 'BRASSERIE', name: ['du Pack'], sub: 'Ambrée', foot: '33 cl · 6 %' }),
            P('#e6c27a', '#3a1a08', '#2a4a2a', { deco: 'medal', mono: '3', name: ['Troisième', 'Ligne'], sub: 'Triple', foot: '33 cl · 8 %', size: 30 })] },
        magnum: { kinds: ['magnum'], glass: ['dark', 'green'], liq: [0x3a0610, 0.95], close: ['foilRed', 'foilGold', 'wax'], sealed: 1,
          labs: [P('#efe6cf', '#2a1a10', '#7a1420', { deco: 'house', name: ['Château', 'Lagravère'], sub: 'Magnum · Grand Cru', foot: '2016 · 150 cl' })] },
      };
      for (const k in FAM) FAM[k].uv = FAM[k].labs.map(label);
      const labT = tex(atlas); labT.anisotropy = 8;
      const labMat = new THREE.MeshStandardMaterial({ map: labT, roughness: 0.62, alphaTest: 0.5, side: THREE.FrontSide, envMap: envM, envMapIntensity: 0.35, polygonOffset: true, polygonOffsetFactor: -1 });
      const setUV = (g, r) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, r[0] + (r[2] - r[0]) * uv.getX(i), r[1] + (r[3] - r[1]) * uv.getY(i)); return g; };
      // ---- assembly: each part is transformed into place and appended to its material's bucket
      const buckets = new Map();
      const M4 = new THREE.Matrix4(), tmp = new THREE.Matrix4(), q = new THREE.Quaternion(), eu = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
      const put = (geo, mat, order, local, base, keep) => {
        const g = keep ? geo.clone() : geo;
        if (local) g.applyMatrix4(local);
        g.applyMatrix4(base);
        if (!buckets.has(mat)) buckets.set(mat, { list: [], order });
        buckets.get(mat).list.push(g);
      };
      const at = (x, y, z, rx, ry, rz, sx, sy, sz) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.setFromEuler(eu.set(rx || 0, ry || 0, rz || 0)), new THREE.Vector3(sx || 1, sy || sx || 1, sz || sx || 1));
      const tube = (r0, r1, h, seg) => new THREE.CylinderGeometry(r1, r0, h, seg || 20, 1, false);
      const pick = (a) => a[(rnd() * a.length) | 0];
      let count = 0;
      const addBottle = (fk, kind, x, y, z, s, rotY, open, li) => {
        const F = FAM[fk], d = K[kind];
        const base = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.setFromEuler(eu.set(0, rotY, 0)), new THREE.Vector3(s, s, s));
        const gk = F.glass[(rnd() * F.glass.length) | 0], gm = glass[gk];
        // liquid: sealed bottles are filled into the neck, open ones anywhere from a finger to most of the body
        const full = d.sh + (d.top - d.sh) * 0.35;
        const L = open ? d.base + 0.012 + (d.h - d.base) * (0.08 + rnd() * 0.85) : full - rnd() * 0.012;
        const lc = F.liq2 && rnd() < 0.5 ? F.liq2 : F.liq;
        put(liquidGeo(d, L), liqMat(lc[0], lc[1]), 2, null, base);
        put(d.geo, gm.back, 1, null, base, true);
        put(d.geo, gm.front, 3, null, base, true);
        put(d.geo, gk === 'frost' ? shineFrost : shine, 4, null, base, true);
        // closure
        const top = d.top, nr = d.nr + d.lip;
        let cl = pick(F.close);
        const pour = open && F.pour && rnd() < F.pour;
        if (cl === 'crown') {
          put(tube(nr * 1.12, nr * 1.05, 0.007, 21), CL.crown, 0, at(0, top + 0.0025, 0), base);
        } else if (pour) { // bar pourer: rubber bung, chrome collar and an angled spout
          put(tube(nr * 0.95, nr * 1.0, 0.012, 16), CL.rubber, 0, at(0, top + 0.004, 0), base);
          put(tube(nr * 0.82, nr * 0.78, 0.008, 16), CL.chrome, 0, at(0, top + 0.013, 0), base);
          put(tube(0.0042, 0.0034, 0.06, 10), CL.chrome, 0, at(0, top + 0.035, 0.01, 0.5, 0, 0), base);
        } else if (cl.startsWith('foil') || (cl.startsWith('wax') && d.base > 0.02)) {
          if (open && cl.startsWith('foil')) { // cut capsule, the cork pushed back in proud of the lip
            put(tube(nr * 1.04, nr * 1.04, 0.035, 22), CL[cl], 0, at(0, top - 0.024, 0), base);
            put(tube(d.nr * 0.85, d.nr * 0.9, 0.022, 14), CL.cork, 0, at(0, top + 0.008, 0), base);
          } else {
            const ch = cl.startsWith('wax') ? 0.04 : 0.052;
            put(tube(nr * 1.06, nr * (cl.startsWith('wax') ? 1.2 : 1.06), ch, 24), CL[cl], 0, at(0, top - ch / 2 + 0.0015, 0), base);
          }
        } else if (cl === 'wax' || cl === 'waxBlack') { // wax-dipped stopper with a drip line
          put(tube(nr * 1.15, nr * 1.3, 0.03, 22), CL[cl], 0, at(0, top - 0.008, 0), base);
          put(new THREE.SphereGeometry(nr * 1.32, 18, 8, 0, TAU, 0, Math.PI / 2), CL[cl], 0, at(0, top + 0.006, 0, 0, 0, 0, 1, 0.35, 1), base);
        } else if (cl === 'wood') { // bar-top stopper: wooden head over a gold neck seal
          const hr = nr * 1.55;
          put(tube(hr, hr * 0.96, 0.016, 24), CL.wood, 0, at(0, top + 0.011, 0), base);
          put(new THREE.SphereGeometry(hr * 0.96, 20, 6, 0, TAU, 0, Math.PI / 2), CL.wood, 0, at(0, top + 0.019, 0, 0, 0, 0, 1, 0.3, 1), base);
          put(tube(nr * 1.03, nr * 1.03, 0.018, 20), CL.foilGold, 0, at(0, top - 0.012, 0), base);
        } else { // ribbed screw cap
          const g = tube(nr * 1.22, nr * 1.2, 0.026, 32), p = g.attributes.position;
          for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getX(i), p.getZ(i)), r = Math.hypot(p.getX(i), p.getZ(i)); if (r > nr) { const k = 1 + 0.03 * (Math.round(a / TAU * 32) % 2); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); } }
          g.computeVertexNormals();
          put(g, CL[cl], 0, at(0, top + 0.004, 0), base);
        }
        // front label: an arc on round bodies, a flat panel on square / flask fronts
        const r0 = F.uv[li % F.uv.length], [ly0, ly1] = d.label;
        const avail = ly1 - ly0;
        if (d.sq || d.flat) {
          const fw = d.flat ? d.r * 1.25 : d.r * 1.62, fh = Math.min(avail, fw / 0.8), fw2 = fh * 0.8;
          const zf = d.flat ? d.r * d.flat + 0.0012 : d.r + 0.0012;
          const pg = setUV(new THREE.PlaneGeometry(fw2, fh), r0);
          put(pg, labMat, 0, at(0, ly0 + (avail - fh) * 0.45 + fh / 2, zf), base);
        } else {
          const rr = (y) => d.rAt(y) + 0.0009;
          let arc = Math.PI * (0.62 + rnd() * 0.18), lh = arc * d.rAt(ly0 + avail / 2) / 0.8;
          if (lh > avail) { lh = avail; arc = lh * 0.8 / d.rAt(ly0 + avail / 2); }
          const yc = ly0 + (avail - lh) * (0.35 + rnd() * 0.3);
          // a lathe band so the label follows bulges and tapers
          const pts = []; for (let i = 0; i <= 6; i++) { const yy = yc + lh * i / 6; pts.push([rr(yy), yy]); }
          const lg = new THREE.LatheGeometry(V2(pts), 24, -arc / 2, arc); // u runs left to right seen from the front
          const uv = lg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, (lg.attributes.position.getY(i) - yc) / lh);
          lg.computeVertexNormals();
          put(setUV(lg, r0), labMat, 0, null, base);
          if (kind !== 'beer' && rnd() < 0.45) { // neck collar label
            const ny = d.sh + (d.top - d.sh) * 0.3, nh = 0.018, npts = [[d.rAt(ny) + 0.0008, ny], [d.rAt(ny + nh) + 0.0008, ny + nh]];
            const ng = new THREE.LatheGeometry(V2(npts), 16, -1.1, 2.2);
            ng.computeVertexNormals();
            put(setUV(ng, [r0[0], r0[1] + (r0[3] - r0[1]) * 0.03, r0[2], r0[1] + (r0[3] - r0[1]) * 0.1]), labMat, 0, null, base);
          }
        }
        count++;
      };
      // ---- stocking: wines and liqueurs up top, spirits in the middle, the pours of the day (beer, pastis, aperitifs,
      // open spirits with pourers) on the back bar
      const STOCK = {
        top: [['redWine', 5], ['whiteWine', 3], ['magnum', 1], ['liqueur', 2], ['cognac', 1.5], ['whisky', 1]],
        mid: [['whisky', 3], ['gin', 2.5], ['vodka', 1.5], ['rum', 2], ['cognac', 1.5], ['liqueur', 1.5], ['aperitif', 1], ['redWine', 1]],
        bar: [['beer', 2.5], ['pastis', 2], ['aperitif', 2], ['whisky', 1.5], ['gin', 1.5], ['rum', 1], ['vodka', 1]],
      };
      const wpick = (list) => { let t = 0; for (const e of list) t += e[1]; let r = rnd() * t; for (const e of list) if ((r -= e[1]) <= 0) return e[0]; return list[0][0]; };
      for (const y of levels) {
        const lvl = y < 1 ? 'bar' : y > 1.6 ? 'top' : 'mid', maxH = lvl === 'top' ? 0.43 : lvl === 'mid' ? 0.4 : 0.36;
        const z = y < 1 ? -3.06 : -3.27, x1 = 2.55;
        let x = -x1;
        while (x < x1) {
          if (y < 1 && Math.abs(x) < 0.55) { x += 0.55; continue; } // gap behind the central tap
          const tsp = (this.trophySpots || []).find((s) => Math.abs(s[3] - y - 0.02) < 0.05 && x > s[2] - 0.22 && x < s[2] + 0.16);
          if (tsp) { x = tsp[2] + 0.17; continue; } // a trophy stands here
          if (rnd() < 0.07) { x += 0.06 + rnd() * 0.12; continue; } // a bottle is out on the bar
          const fk = wpick(STOCK[lvl]), F = FAM[fk];
          let kind = pick(F.kinds);
          let s = 0.94 + rnd() * 0.1;
          if (K[kind].top * s > maxH) s = maxH / K[kind].top;
          if (K[kind].top * s > maxH + 0.001) continue;
          const run = fk === 'beer' ? 3 + ((rnd() * 2) | 0) : 1 + ((rnd() * 2) | 0); // stocked in twos and threes
          const li = (rnd() * 8) | 0;
          for (let k = 0; k < run && x < x1; k++) {
            const d = K[kind], w = d.r * 2 * s * (d.sq ? 1.12 : 1) + (d.bulge || 0) * 2 * s;
            if (y < 1 && x + w > -1.45 && x < -1.05) { x = -1.05 + 0.01; continue; } // leave room for the rugby ball on the back bar
            if (x + w > x1) break;
            if ((this.trophySpots || []).some((s) => Math.abs(s[3] - y - 0.02) < 0.05 && x + w > s[2] - 0.17 && x < s[2] + 0.17)) break;
            const open = rnd() > (lvl === 'top' ? Math.max(F.sealed, 0.85) : lvl === 'mid' ? F.sealed : F.sealed * 0.6);
            const turned = rnd() < 0.12 ? (rnd() < 0.5 ? -1 : 1) * (0.6 + rnd() * 0.9) : 0;
            const rotY = turned || (rnd() - 0.5) * (d.sq ? 0.24 : 0.4);
            const depth = z + (rnd() - 0.5) * 0.04 + (k % 2) * 0.012 - (lvl === 'bar' ? 0 : (d.top > 0.3 ? 0.03 : 0));
            addBottle(fk, kind, x + w / 2, y + 0.02, depth, s, rotY, open, li + (k && rnd() < 0.2 ? 1 : 0));
            x += w + 0.006 + rnd() * 0.014;
          }
          x += 0.07 + rnd() * 0.12; // breathing space between groups
        }
      }
      // ---- merge per material (indexed)
      for (const [mat, b] of buckets) {
        let nv = 0, ni = 0;
        for (const g of b.list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
        const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
        let o = 0, oi = 0;
        for (const g of b.list) {
          const c = g.attributes.position.count;
          pos.set(g.attributes.position.array, o * 3);
          if (!g.attributes.normal) g.computeVertexNormals();
          nrm.set(g.attributes.normal.array, o * 3);
          if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
          if (g.index) { const a = g.index.array; for (let i = 0; i < a.length; i++) idx[oi + i] = a[i] + o; oi += a.length; } else { for (let i = 0; i < c; i++) idx[oi + i] = o + i; oi += c; }
          o += c; g.dispose();
        }
        const mg = new THREE.BufferGeometry();
        mg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); mg.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); mg.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        mg.setIndex(new THREE.BufferAttribute(idx, 1));
        mg.computeBoundingSphere();
        const mesh = new THREE.Mesh(mg, mat); mesh.renderOrder = b.order; mesh.castShadow = false; mesh.receiveShadow = false; this.scene.add(mesh);
      }
      for (const k in K) K[k].geo.dispose();
      this.bottleCount = count; this.bottleDraws = buckets.size;
      SEEDR = seed0 === 1229273417 ? 1044696780 : seed0; // where the previous bottle code left the shared seed
    }
    buildDecor() {
      const c0 = this.colors[0], c1 = this.colors[1];
      // neon sign
      const nc = canvas(1024, 256), nx = nc.getContext('2d');
      this.neonCanvas = nc;
      this.drawNeon(1);
      this.neonTex = tex(nc);
      const back = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 0.62), new THREE.MeshStandardMaterial({ color: 0x0b0a10, roughness: 0.3, transparent: true, opacity: 0.6 }));
      back.position.set(0, 2.7, -3.4); this.scene.add(back);
      this.neon = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 0.675), new THREE.MeshBasicMaterial({ map: this.neonTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      this.neon.position.set(0, 2.7, -3.38); this.scene.add(this.neon);
      this.neonLight = new THREE.PointLight(0xffa850, 1.6, 4.5, 2); this.neonLight.position.set(0, 2.8, -3.0); this.scene.add(this.neonLight);
      // TV in the left bay of the back wall, clear of the back-bar cornice (live sevens)
      this.buildTV();
      // signed jerseys in glass box frames (club colours from the game's teams, fictional signatures), photos by the mirror
      const TJ = (Rugby.ALL_TEAMS || []).filter((t) => t.colors && t.colors.primary);
      const teamAt = (i, fb) => TJ.length ? TJ[(i * 7 + 3) % TJ.length] : { colors: { primary: fb[0], secondary: fb[1] } };
      this.boxJersey(-3.66, 2.0, teamAt(1, [c0, '#14285a']), '10', 6, 'FINALE 2019 · J. LABARTHE');
      this.boxJersey(-4.6, 2.0, teamAt(4, [c1, '#111111']), '9', 5, 'TOURNOI 2021 · M. ETCHEBERRY');
      this.frame(-4.15, 2.75, 0.5, 0.36, (x, w, h) => this.drawPhoto(x, w, h, 1));
      // the draught menu, in the right bay under the scoreboard: right of where the side tap tower and its handles
      // fall from the game cameras
      this.frame(4.42, 1.95, 0.62, 0.84, (x, w, h) => this.drawChalk(x, w, h), 0x3a2414);
      this.frame(2.0, 2.98, 0.5, 0.36, (x, w, h) => this.drawPhoto(x, w, h, 3));
      // a rugby ball on the back bar
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.1, 24, 16), new THREE.MeshStandardMaterial({ map: tex(this.ballCanvas()), roughness: 0.6 }));
      ball.scale.set(1.45, 0.92, 0.92); ball.rotation.z = 0.25; ball.position.set(-1.25, 1.07, -3.12); ball.castShadow = true; this.scene.add(ball);
      // bunting: strings of pennants in club colours
      const flagCols = [c0, '#ffffff', c1, '#E8B64C'];
      const flagGeo = new THREE.BufferGeometry();
      flagGeo.setAttribute('position', new THREE.Float32BufferAttribute([-0.09, 0, 0, 0.09, 0, 0, 0, -0.2, 0], 3));
      flagGeo.computeVertexNormals();
      const flagMats = flagCols.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, side: THREE.DoubleSide }));
      this.flags = [];
      const strings = [[[-5.1, 3.4, -2.9], [5.1, 3.4, -2.9], 0.3], [[-5.1, 3.42, -0.9], [5.1, 3.42, -0.9], 0.22], [[-5.1, 3.45, 1.0], [5.1, 3.45, 1.0], 0.18]];
      const cordMat = new THREE.LineBasicMaterial({ color: 0x8a7a60 });
      for (const [a, b, sag] of strings) {
        const pts = [];
        for (let i = 0; i <= 40; i++) { const t = i / 40; pts.push(new THREE.Vector3(lerp(a[0], b[0], t), lerp(a[1], b[1], t) - sag * 4 * t * (1 - t), lerp(a[2], b[2], t))); }
        this.scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), cordMat));
        const n = 34;
        for (let i = 1; i < n; i++) {
          const t = i / n;
          const f = new THREE.Mesh(flagGeo, flagMats[i % flagMats.length]);
          f.position.set(lerp(a[0], b[0], t), lerp(a[1], b[1], t) - sag * 4 * t * (1 - t), lerp(a[2], b[2], t));
          f.castShadow = false; this.scene.add(f);
          this.flags.push({ m: f, ph: rnd() * 6 });
        }
      }
      // pendant lamps over the bar
      this.lamps = [];
      const shadeMat = new THREE.MeshStandardMaterial({ color: 0x1f4a33, metalness: 0.6, roughness: 0.35, side: THREE.DoubleSide });
      const shadeIn = new THREE.MeshBasicMaterial({ color: 0xffe2b0, side: THREE.BackSide, toneMapped: false });
      const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfff1d0, toneMapped: false });
      const cordM = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 });
      const shadeGeo = lathe([[0.02, 0.2], [0.05, 0.19], [0.07, 0.14], [0.17, 0.03], [0.2, 0], [0.205, -0.005]], 32, 0);
      const glowT = glowTex('255,190,120');
      const poolGeo = new THREE.CircleGeometry(0.5, 28);
      const poolMat = (op) => new THREE.MeshBasicMaterial({ map: glowT, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      for (const x of [-3.1, -1.55, 1.55, 3.1]) {
        const y = 2.55, z = -2.0;
        const grp = new THREE.Group(); grp.position.set(x, y, z); this.scene.add(grp);
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 3.6 - y, 6), cordM); cord.position.y = (3.6 - y) / 2 + 0.2; grp.add(cord);
        const sh = new THREE.Mesh(shadeGeo, shadeMat); sh.castShadow = true; grp.add(sh);
        const inner = new THREE.Mesh(shadeGeo, shadeIn); inner.scale.setScalar(0.98); grp.add(inner);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12), bulbMat); bulb.position.y = 0.02; grp.add(bulb);
        const gl = glowSprite(glowT, 0.9, 0.55); gl.position.y = -0.02; grp.add(gl);
        const l = new THREE.PointLight(0xffb066, 1.1, 5.5, 2); l.position.set(x, y - 0.1, z); this.scene.add(l);
        // warm pools: on the bar top under the lamp, and a soft disc on the floor
        const pool = new THREE.Mesh(poolGeo, poolMat(0.3));
        pool.rotation.x = -Math.PI / 2; pool.position.set(x, 1.0965, -1.82); pool.scale.set(0.85, 1.55, 1); this.scene.add(pool);
        const fpool = new THREE.Mesh(poolGeo, poolMat(0.13));
        fpool.rotation.x = -Math.PI / 2; fpool.position.set(x, 0.013, -1.55); fpool.scale.set(1.2, 1.8, 1); this.scene.add(fpool);
        this.lamps.push({ grp, light: l, ph: rnd() * 6 });
      }
      // glow halo for the neon
      const ng = glowSprite(glowTex('255,60,110'), 3.6, 0.25); ng.position.set(0, 2.7, -3.3); ng.scale.set(4.2, 1.4, 1); this.scene.add(ng);
      this.neonGlow = ng;
    }
    frame(x, y, w, h, draw, frameCol, rotY) {
      const g = new THREE.Group(); g.position.set(x, y, -3.4); if (rotY) g.rotation.y = rotY; this.scene.add(g);
      const fm = new THREE.MeshStandardMaterial({ color: frameCol || 0xb08a3e, metalness: frameCol ? 0 : 0.8, roughness: 0.35 });
      const d = 0.035;
      for (const [fw, fh, fx, fy] of [[w + 2 * d, d, 0, h / 2 + d / 2], [w + 2 * d, d, 0, -h / 2 - d / 2], [d, h, -w / 2 - d / 2, 0], [d, h, w / 2 + d / 2, 0]]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(fw, fh, 0.04), fm); m.position.set(fx, fy, 0.02); m.castShadow = true; g.add(m);
      }
      const c = canvas(256, Math.round(256 * h / w)), cx = c.getContext('2d');
      draw(cx, c.width, c.height);
      const pic = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex(c), roughness: frameCol ? 0.9 : 0.25, envMapIntensity: 0.4 }));
      pic.position.z = 0.01; g.add(pic);
      return g;
    }
    drawFramedJersey(x, w, h, main, hoop, num) {
      x.fillStyle = '#1b1712'; x.fillRect(0, 0, w, h);
      const g = x.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.7); g.addColorStop(0, 'rgba(255,230,190,0.12)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
      x.save(); x.translate(w / 2, h * 0.52); const s = w / 64 * 0.8; x.scale(s, s); x.translate(-32, -34);
      x.beginPath(); x.moveTo(20, 6); x.lineTo(8, 12); x.lineTo(2, 26); x.lineTo(12, 30); x.lineTo(14, 24); x.lineTo(14, 62); x.lineTo(50, 62); x.lineTo(50, 24); x.lineTo(52, 30); x.lineTo(62, 26); x.lineTo(56, 12); x.lineTo(44, 6); x.quadraticCurveTo(38, 12, 32, 12); x.quadraticCurveTo(26, 12, 20, 6); x.closePath();
      x.fillStyle = main; x.fill(); x.save(); x.clip();
      x.fillStyle = hoop; for (const yy of [18, 32, 46]) x.fillRect(0, yy, 64, 7);
      x.restore();
      x.strokeStyle = 'rgba(0,0,0,0.4)'; x.lineWidth = 1; x.stroke();
      x.fillStyle = '#fff'; x.font = `400 18px ${DISPLAY}`; x.textAlign = 'center'; x.fillText(num, 32, 44);
      x.restore();
      x.fillStyle = '#d9c38a'; x.font = `600 ${Math.round(w / 16)}px ${BODY}`; x.textAlign = 'center'; x.fillText('FINALE 2019', w / 2, h - 12);
    }
    drawPhoto(x, w, h, seed) {
      SEEDR = 77 + seed;
      x.fillStyle = '#efe2c4'; x.fillRect(0, 0, w, h);
      x.fillStyle = '#5a4a36'; x.fillRect(8, 8, w - 16, h - 16);
      const g = x.createLinearGradient(0, 8, 0, h); g.addColorStop(0, '#8f7a5c'); g.addColorStop(0.55, '#6c5a44'); g.addColorStop(1, '#4c7040'); x.fillStyle = g; x.fillRect(8, 8, w - 16, h - 16);
      for (let row = 0; row < 2; row++) for (let i = 0; i < 8; i++) {
        const px = 22 + i * (w - 44) / 7 + (row ? 10 : 0), py = h * (0.45 + row * 0.18);
        x.fillStyle = '#2a2018'; x.beginPath(); x.arc(px, py, 7, 0, 7); x.fill();
        x.fillStyle = row ? '#3a2f25' : '#e8dcc0'; x.fillRect(px - 9, py + 6, 18, 22);
      }
      x.fillStyle = 'rgba(255,240,200,0.15)'; x.fillRect(8, 8, w - 16, h - 16);
    }
    drawChalk(x, w, h) {
      x.fillStyle = '#1e2420'; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 400; i++) { x.fillStyle = `rgba(255,255,255,${rnd() * 0.04})`; x.fillRect(rnd() * w, rnd() * h, 6, 2); }
      x.fillStyle = '#f2efe6'; x.textAlign = 'center';
      x.font = `400 34px ${DISPLAY}`; x.fillText('À LA PRESSION', w / 2, 44);
      x.font = `500 18px ${BODY}`; x.textAlign = 'left';
      const lines = [['Demi', '3,50 €'], ['Pinte', '6,50 €'], ['Formidable', '9 €'], ['Monaco', '4 €'], ['Picon bière', '5 €']];
      lines.forEach(([a, b], i) => { x.fillStyle = i % 2 ? '#f7d58a' : '#f2efe6'; x.fillText(a, 22, 118 + i * 34); x.textAlign = 'right'; x.fillText(b, w - 22, 118 + i * 34); x.textAlign = 'left'; });
      x.fillStyle = '#ff9a9a'; x.font = `400 24px ${DISPLAY}`; x.textAlign = 'center'; x.fillText('HAPPY HOUR 18H-20H', w / 2, 76);
      x.strokeStyle = 'rgba(242,239,230,0.5)'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(40, 92); x.lineTo(w - 40, 92); x.stroke();
    }
    // ---- TV on the back wall (left bay, clear of the back-bar cornice): bezel, wall arm, a soft glare, and live sevens
    // from a headless autopilot Rugby.Game drawn as a broadcast (gantry view, score bug) at ~15 fps into a small canvas
    buildTV() {
      const tvg = new THREE.Group(); tvg.position.set(-2.95, 2.79, -3.45); this.scene.add(tvg);
      const W = 0.86, H = 0.49;
      const plastic = new THREE.MeshPhysicalMaterial({ color: 0x0b0b0d, roughness: 0.32, metalness: 0.2, clearcoat: 0.6, clearcoatRoughness: 0.2, envMap: this.bottleEnv || null, envMapIntensity: 0.6 });
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.02), new THREE.MeshStandardMaterial({ color: 0x1a1a1c, metalness: 0.7, roughness: 0.4 })); plate.position.z = 0.01; tvg.add(plate);
      for (const s of [-1, 1]) { const arm = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.07), plate.material); arm.position.set(s * 0.09, 0, 0.055); tvg.add(arm); }
      const body = new THREE.Mesh(new THREE.BoxGeometry(W + 0.03, H + 0.03, 0.04), plastic); body.position.z = 0.11; body.castShadow = true; tvg.add(body);
      const back = new THREE.Mesh(new THREE.BoxGeometry(W * 0.7, H * 0.6, 0.03), plastic); back.position.z = 0.08; tvg.add(back);
      this.tvCanvas = canvas(384, 216); this.tvTex = tex(this.tvCanvas); this.tvTex.anisotropy = 4;
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: this.tvTex, toneMapped: false, color: 0xd8d8d8 }));
      scr.position.z = 0.1305; tvg.add(scr);
      // glare: a diagonal sheen and the reflection-only glass pass
      const gc = canvas(256, 128), gx = gc.getContext('2d'), gg = gx.createLinearGradient(0, 0, 256, 128);
      gg.addColorStop(0, 'rgba(255,240,220,0)'); gg.addColorStop(0.38, 'rgba(255,240,220,0)'); gg.addColorStop(0.46, 'rgba(255,240,220,0.5)'); gg.addColorStop(0.6, 'rgba(255,240,220,0.08)'); gg.addColorStop(1, 'rgba(255,240,220,0)');
      gx.fillStyle = gg; gx.fillRect(0, 0, 256, 128);
      const glare = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: tex(gc), transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      glare.position.z = 0.132; tvg.add(glare);
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshPhysicalMaterial({ color: 0x000000, roughness: 0.06, clearcoat: 1, envMap: this.bottleEnv || null, envMapIntensity: 0.35, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      glass.position.z = 0.1325; tvg.add(glass);
      const led = new THREE.Mesh(new THREE.PlaneGeometry(0.008, 0.004), new THREE.MeshBasicMaterial({ color: 0xff3020, toneMapped: false })); led.position.set(W / 2 - 0.03, -H / 2 - 0.008, 0.1305); tvg.add(led);
      const tvl = new THREE.PointLight(0x9fd8b0, 0.35, 2.6, 2); tvl.position.set(-2.95, 2.6, -2.8); this.scene.add(tvl);
      this.tvLight = tvl;
      this.newTVMatch();
      this.drawTV(0);
    }
    newTVMatch() {
      const colDist = (p, q) => { const A = new THREE.Color(p), B = new THREE.Color(q); return Math.abs(A.r - B.r) + Math.abs(A.g - B.g) + Math.abs(A.b - B.b); };
      this.tvMatch = null;
      try {
        const T = (Rugby.ALL_TEAMS || []).filter((t) => t.players && t.players.length >= 7 && t.colors && t.colors.primary);
        if (!Rugby.Game || T.length < 2) return;
        const a = T[(Math.random() * T.length) | 0];
        let b = a; for (let k = 0; k < 40 && (b === a || colDist(a.colors.primary, b.colors.primary) < 0.6); k++) b = T[(Math.random() * T.length) | 0];
        const g = new Rugby.Game({ autopilot: true, weather: 'clear', halfLength: 9999, timeScale: 1, teams: [a, b] });
        this.tvKits = [a, b].map((t) => ({ main: t.colors.primary, trim: t.colors.secondary || '#fff', shorts: t.colors.shorts || '#1c1c22', name: String(t.short || t.name).slice(0, 3).toUpperCase() }));
        this.tvCam = 60;
        for (let i = 0; i < 240; i++) g.update(1 / 30); // past the kick-off
        if (g.drainEvents) g.drainEvents();
        this.tvMatch = g;
      } catch (e) { this.tvMatch = null; }
    }
    tvTick(dt) {
      this._tvT = (this._tvT || 0) + dt;
      if (this._tvT < 1 / 15) return;
      const step = Math.min(this._tvT, 0.25); this._tvT = 0;
      const g = this.tvMatch;
      if (g) {
        try {
          for (let k = 0; k < 2; k++) g.update(step / 2);
          if (g.drainEvents) g.drainEvents();
          if (g.state === 'fulltime' || g.teams[0].score + g.teams[1].score > 70) this.newTVMatch();
        } catch (e) { this.tvMatch = null; }
      }
      this.drawTV(this.t);
      this.tvLight.intensity = 0.3 + Math.random() * 0.08;
    }
    drawTV(t) {
      const c = this.tvCanvas, x = c.getContext('2d'), W = c.width, H = c.height, g = this.tvMatch;
      if (!g) { // no engine: a still test card
        x.fillStyle = '#0a1a10'; x.fillRect(0, 0, W, H);
        x.fillStyle = '#E8B64C'; x.font = `400 40px ${DISPLAY}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('SEVENS LIVE', W / 2, H / 2);
        this.tvTex.needsUpdate = true; return;
      }
      // gantry camera on the near touchline side, following the ball
      const b = g.ball;
      this.tvCam = this.tvCam + (clamp(b.x, 22, 98) - this.tvCam) * 0.12;
      const cx = this.tvCam, CY = -50, CZ = 26, F = 640, HOR = -122;
      const P = (px, py, pz) => { const d = py - CY; return [W / 2 + (px - cx) * F / d, HOR + (CZ - (pz || 0)) * F / d, F / d]; };
      // stand + crowd at the top
      const far = P(cx, 70)[1];
      const sg = x.createLinearGradient(0, 0, 0, far); sg.addColorStop(0, '#1a1b22'); sg.addColorStop(1, '#2a2630'); x.fillStyle = sg; x.fillRect(0, 0, W, far + 1);
      if (!this._crowd) { this._crowd = []; for (let i = 0; i < 260; i++) this._crowd.push([Math.random(), Math.random(), ['#c8102e', '#f4efe6', '#2f6fe0', '#E8B64C', '#3a3a44'][(Math.random() * 5) | 0]]); }
      for (const [u, v, col] of this._crowd) { x.fillStyle = col; x.fillRect(((u * W * 2 - cx * 3) % W + W) % W, v * (far - 10), 2, 2); }
      // ad boards
      for (let i = -2; i < 8; i++) { const a = P(i * 20 + 0, 72), bb = P(i * 20 + 20, 72); x.fillStyle = i % 2 ? '#0A0E1A' : '#E8B64C'; x.fillRect(a[0], a[1] - 6, bb[0] - a[0], 6); }
      // mown stripes, 10 m bands
      for (let i = 0; i < 12; i++) {
        const q = [P(i * 10, 0), P(i * 10 + 10, 0), P(i * 10 + 10, 70), P(i * 10, 70)];
        x.fillStyle = i < 1 || i > 10 ? '#2f7a36' : i % 2 ? '#3a8f3f' : '#34863a';
        x.beginPath(); x.moveTo(q[0][0], q[0][1]); for (const p of q.slice(1)) x.lineTo(p[0], p[1]); x.closePath(); x.fill();
      }
      const line = (x0, y0, x1, y1, dash) => { const a = P(x0, y0), bb = P(x1, y1); x.setLineDash(dash || []); x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(bb[0], bb[1]); x.stroke(); };
      x.strokeStyle = 'rgba(255,255,255,0.85)'; x.lineWidth = 1.2;
      for (const lx of [0, 10, 60, 110, 120]) line(lx, 0, lx, 70);
      line(0, 0, 120, 0); line(0, 70, 120, 70);
      x.strokeStyle = 'rgba(255,255,255,0.6)';
      for (const lx of [32, 88]) line(lx, 0, lx, 70);
      for (const lx of [50, 70]) line(lx, 0, lx, 70, [4, 5]);
      x.setLineDash([]);
      // posts
      x.strokeStyle = '#f2f2f2'; x.lineWidth = 1.5;
      for (const px of [10, 110]) { for (const s of [-2.8, 2.8]) line(px, 35 + s, px, 35 + s); const l = P(px, 32.2, 0), r = P(px, 37.8, 0), lt = P(px, 32.2, 11), rt = P(px, 37.8, 11), lc = P(px, 32.2, 3), rc = P(px, 37.8, 3);
        x.beginPath(); x.moveTo(l[0], l[1]); x.lineTo(lt[0], lt[1]); x.moveTo(r[0], r[1]); x.lineTo(rt[0], rt[1]); x.moveTo(lc[0], lc[1]); x.lineTo(rc[0], rc[1]); x.stroke(); }
      // players, far side first
      const ps = g.players.filter((p) => !(p.off > 0)).slice().sort((a, bb) => bb.y - a.y);
      for (const p of ps) {
        const [sx, sy, s] = P(p.x, p.y), k = this.tvKits[p.team] || this.tvKits[0];
        x.fillStyle = 'rgba(0,0,0,0.3)'; x.beginPath(); x.ellipse(sx, sy, 0.45 * s, 0.16 * s, 0, 0, 7); x.fill();
        if (p.down) { x.fillStyle = k.main; x.fillRect(sx - 0.9 * s, sy - 0.45 * s, 1.4 * s, 0.4 * s); x.fillStyle = '#c99a78'; x.fillRect(sx + 0.5 * s, sy - 0.45 * s, 0.3 * s, 0.3 * s); continue; }
        const run = Math.hypot(p.vx || 0, p.vy || 0) > 1 ? Math.sin(t * 14 + p.id) * 0.18 * s : 0;
        x.fillStyle = '#1a1410'; x.fillRect(sx - 0.2 * s + run, sy - 0.85 * s, 0.14 * s, 0.85 * s); x.fillRect(sx + 0.06 * s - run, sy - 0.85 * s, 0.14 * s, 0.85 * s);
        x.fillStyle = k.shorts; x.fillRect(sx - 0.24 * s, sy - 1.05 * s, 0.48 * s, 0.32 * s);
        x.fillStyle = k.main; x.fillRect(sx - 0.27 * s, sy - 1.62 * s, 0.54 * s, 0.6 * s);
        x.fillStyle = k.trim; x.fillRect(sx - 0.27 * s, sy - 1.38 * s, 0.54 * s, 0.1 * s);
        x.fillStyle = '#c99a78'; x.beginPath(); x.arc(sx, sy - 1.78 * s, 0.14 * s, 0, 7); x.fill();
      }
      // ball
      { const [sx, sy, s] = P(b.x, b.y, 0), top = P(b.x, b.y, (b.z || 0) + (b.state === 'carried' ? 1.1 : 0.15));
        x.fillStyle = 'rgba(0,0,0,0.35)'; x.beginPath(); x.ellipse(sx, sy, 0.25 * s, 0.1 * s, 0, 0, 7); x.fill();
        x.fillStyle = '#f2ead6'; x.beginPath(); x.ellipse(top[0], top[1], Math.max(1.3, 0.16 * s), Math.max(0.9, 0.1 * s), 0.4, 0, 7); x.fill(); }
      // score bug + channel tag
      const T0 = g.teams[0], T1 = g.teams[1], K = this.tvKits;
      x.fillStyle = 'rgba(8,12,24,0.88)'; x.fillRect(10, 10, 150, 22);
      x.fillStyle = K[0].main; x.fillRect(10, 10, 5, 22); x.fillStyle = K[1].main; x.fillRect(155, 10, 5, 22);
      x.font = `400 17px ${DISPLAY}`; x.textBaseline = 'middle'; x.fillStyle = '#fff';
      x.textAlign = 'left'; x.fillText(K[0].name, 20, 22); x.textAlign = 'right'; x.fillText(K[1].name, 150, 22);
      x.textAlign = 'center'; x.fillStyle = '#E8B64C'; x.fillText(`${T0.score} - ${T1.score}`, 85, 22);
      const ck = Math.floor((g.clock || 0) % 840), mm = Math.floor(ck / 60), ss = String(ck % 60).padStart(2, '0');
      x.fillStyle = 'rgba(8,12,24,0.88)'; x.fillRect(160, 10, 40, 22); x.fillStyle = '#fff'; x.font = `500 11px ${BODY}`; x.fillText(`${mm}:${ss}`, 180, 22);
      x.fillStyle = 'rgba(8,12,24,0.7)'; x.fillRect(W - 74, 10, 64, 18); x.fillStyle = '#E5484D'; x.beginPath(); x.arc(W - 64, 19, 3.5, 0, 7); x.fill();
      x.fillStyle = '#fff'; x.font = `400 13px ${DISPLAY}`; x.textAlign = 'left'; x.fillText('LIVE  7s', W - 56, 20);
      // a soft vignette and fine scanlines
      const vg = x.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, W * 0.7); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.35)'); x.fillStyle = vg; x.fillRect(0, 0, W, H);
      x.fillStyle = 'rgba(0,0,0,0.08)'; for (let y = 0; y < H; y += 2) x.fillRect(0, y, W, 1);
      this.tvTex.needsUpdate = true;
    }
    // ---- glass-fronted box frame with a signed jersey, a brass plaque and a picture light (emissive, no extra light)
    boxJersey(x, y, team, num, sig, caption) {
      const w = 0.6, h = 0.74, depth = 0.08;
      const g = new THREE.Group(); g.position.set(x, y, -3.45); this.scene.add(g);
      const env = this.bottleEnv || null;
      const fm = new THREE.MeshPhysicalMaterial({ color: 0x15100c, roughness: 0.35, clearcoat: 0.5, envMap: env, envMapIntensity: 0.5 });
      const d = 0.035;
      for (const [fw, fh, fx, fy] of [[w + 2 * d, d, 0, h / 2 + d / 2], [w + 2 * d, d, 0, -h / 2 - d / 2], [d, h, -w / 2 - d / 2, 0], [d, h, w / 2 + d / 2, 0]]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(fw, fh, depth), fm); m.position.set(fx, fy, depth / 2); m.castShadow = true; g.add(m);
      }
      const c = canvas(384, Math.round(384 * h / w)); this.drawSignedJersey(c, team, num, sig, caption);
      const pic = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.85, envMapIntensity: 0.2 }));
      pic.position.z = 0.006; g.add(pic);
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshPhysicalMaterial({ color: 0x000000, roughness: 0.05, clearcoat: 1, envMap: env, envMapIntensity: 1.0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      glass.position.z = depth - 0.004; g.add(glass);
      // picture light: brass arm and bar lamp, a warm wash fading down the frame
      const brass = this.brass;
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.14, 8), brass); arm.rotation.x = Math.PI / 2.4; arm.position.set(0, h / 2 + d + 0.03, 0.06); g.add(arm);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.3, 16, 1, false, 0, Math.PI), brass); bar.rotation.z = Math.PI / 2; bar.rotation.y = Math.PI; bar.position.set(0, h / 2 + d + 0.055, 0.13); g.add(bar);
      const bulb = new THREE.Mesh(new THREE.PlaneGeometry(0.27, 0.01), new THREE.MeshBasicMaterial({ color: 0xffe0b0, toneMapped: false })); bulb.rotation.x = Math.PI / 2; bulb.position.set(0, h / 2 + d + 0.04, 0.13); g.add(bulb);
      const wc = canvas(64, 128), wx = wc.getContext('2d'), wg = wx.createLinearGradient(0, 0, 0, 128);
      wg.addColorStop(0, 'rgba(255,214,160,0.9)'); wg.addColorStop(0.5, 'rgba(255,200,140,0.25)'); wg.addColorStop(1, 'rgba(255,200,140,0)'); wx.fillStyle = wg; wx.fillRect(0, 0, 64, 128);
      const hx = wx.createLinearGradient(0, 0, 64, 0); hx.addColorStop(0, 'rgba(0,0,0,1)'); hx.addColorStop(0.2, 'rgba(0,0,0,0)'); hx.addColorStop(0.8, 'rgba(0,0,0,0)'); hx.addColorStop(1, 'rgba(0,0,0,1)');
      wx.globalCompositeOperation = 'destination-out'; wx.fillStyle = hx; wx.fillRect(0, 0, 64, 128);
      const wash = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.12, h + 0.1), new THREE.MeshBasicMaterial({ map: tex(wc), transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      wash.position.set(0, 0.02, 0.01); g.add(wash);
      return g;
    }
    drawSignedJersey(c, team, num, sig, caption) {
      const x = c.getContext('2d'), w = c.width, h = c.height;
      const main = (team && team.colors && team.colors.primary) || '#c8102e', trim = (team && team.colors && team.colors.secondary) || '#ffffff';
      // mount board: dark felt with a soft light falloff
      x.fillStyle = '#16120f'; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 1500; i++) { x.fillStyle = `rgba(255,255,255,${Math.random() * 0.03})`; x.fillRect(Math.random() * w, Math.random() * h, 1, 1); }
      const lg = x.createRadialGradient(w / 2, h * 0.15, 10, w / 2, h * 0.4, h * 0.75); lg.addColorStop(0, 'rgba(255,220,170,0.18)'); lg.addColorStop(1, 'rgba(0,0,0,0.25)'); x.fillStyle = lg; x.fillRect(0, 0, w, h);
      // the shirt, pinned flat with the sleeves spread
      x.save(); x.translate(w / 2, h * 0.46); const s = w / 64 * 0.86; x.scale(s, s); x.translate(-32, -34);
      const shirt = () => { x.beginPath(); x.moveTo(21, 5); x.lineTo(8, 10); x.lineTo(1, 26); x.lineTo(11, 30); x.lineTo(14, 24); x.lineTo(13.5, 63); x.quadraticCurveTo(32, 65.5, 50.5, 63); x.lineTo(50, 24); x.lineTo(53, 30); x.lineTo(63, 26); x.lineTo(56, 10); x.lineTo(43, 5); x.quadraticCurveTo(38, 11, 32, 11); x.quadraticCurveTo(26, 11, 21, 5); x.closePath(); };
      x.shadowColor = 'rgba(0,0,0,0.6)'; x.shadowBlur = 6; x.shadowOffsetY = 1.5; shirt(); x.fillStyle = main; x.fill(); x.shadowColor = 'transparent';
      x.save(); shirt(); x.clip();
      x.fillStyle = trim; for (const yy of [20, 34, 48]) x.fillRect(0, yy, 64, 5);
      // folds and fabric shading
      const fg = x.createLinearGradient(0, 0, 64, 0); fg.addColorStop(0, 'rgba(0,0,0,0.3)'); fg.addColorStop(0.25, 'rgba(255,255,255,0.06)'); fg.addColorStop(0.5, 'rgba(0,0,0,0.06)'); fg.addColorStop(0.75, 'rgba(255,255,255,0.05)'); fg.addColorStop(1, 'rgba(0,0,0,0.3)');
      x.fillStyle = fg; x.fillRect(0, 0, 64, 70);
      x.strokeStyle = 'rgba(0,0,0,0.18)'; x.lineWidth = 0.6; for (const [a, b2, c2, d2] of [[18, 30, 22, 50], [44, 28, 41, 52], [30, 40, 33, 60]]) { x.beginPath(); x.moveTo(a, b2); x.quadraticCurveTo(a + 3, (b2 + d2) / 2, c2, d2); x.stroke(); }
      x.restore();
      // collar
      x.fillStyle = trim; x.beginPath(); x.moveTo(21, 5); x.quadraticCurveTo(26, 11, 32, 11); x.quadraticCurveTo(38, 11, 43, 5); x.lineTo(41, 4.4); x.quadraticCurveTo(37, 9, 32, 9); x.quadraticCurveTo(27, 9, 23, 4.4); x.closePath(); x.fill();
      x.fillStyle = '#fff'; x.strokeStyle = 'rgba(0,0,0,0.5)'; x.lineWidth = 0.6; x.font = `400 17px ${DISPLAY}`; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.strokeText(num, 32, 40); x.fillText(num, 32, 40);
      // marker signature across the chest
      x.strokeStyle = 'rgba(12,12,16,0.92)'; x.lineWidth = 0.9; x.lineCap = 'round'; x.beginPath();
      let px = 16, py = 28; x.moveTo(px, py);
      for (let i = 0; i < sig; i++) { const nx = px + 2 + Math.random() * 3.2, ny = 26 + Math.random() * 6; x.quadraticCurveTo(px + Math.random() * 4 - 1, py - 5 + Math.random() * 10, nx, ny); px = nx; py = ny; }
      x.moveTo(17, 33); x.quadraticCurveTo(30, 35.5, px + 2, 31); x.stroke();
      x.restore();
      // brass plaque
      const pw = w * 0.5, ph = h * 0.06, py0 = h * 0.9;
      const pg = x.createLinearGradient(0, py0 - ph / 2, 0, py0 + ph / 2); pg.addColorStop(0, '#f0cf7a'); pg.addColorStop(0.5, '#b8862e'); pg.addColorStop(1, '#e2b45a');
      x.fillStyle = pg; x.fillRect(w / 2 - pw / 2, py0 - ph / 2, pw, ph);
      x.fillStyle = '#2a1a08'; x.font = `600 ${Math.round(ph * 0.42)}px ${BODY}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(caption, w / 2, py0 + 1);
    }
    // trophies among the bottles (shapes shared with the Trophées room)
    buildShelfTrophies() {
      const S = Rugby.TrophyRoom && Rugby.TrophyRoom.SHAPES;
      if (!S) return;
      const env = this.bottleEnv || null;
      const gold = new THREE.MeshPhysicalMaterial({ color: 0xe0b45a, metalness: 1, roughness: 0.2, clearcoat: 0.4, envMap: env, envMapIntensity: 1.4 });
      const silver = new THREE.MeshPhysicalMaterial({ color: 0xdfe3e8, metalness: 1, roughness: 0.16, clearcoat: 0.4, envMap: env, envMapIntensity: 1.4 });
      const wood = new THREE.MeshStandardMaterial({ color: 0x3a1f10, roughness: 0.45, envMap: env, envMapIntensity: 0.4 });
      const stone = new THREE.MeshPhysicalMaterial({ color: 0x15151a, roughness: 0.25, clearcoat: 0.7, envMap: env, envMapIntensity: 0.6 });
      for (const [k, mat, x, y, z, s, ry] of (this.trophySpots || [])) {
        const o = S[k](k === 'shield' ? silver : mat === 'silver' ? silver : gold, wood, null, stone);
        o.position.set(x, y, z); o.scale.setScalar(s); o.rotation.y = ry || 0;
        o.traverse((m) => { if (m.isMesh) { m.castShadow = false; m.receiveShadow = false; } });
        this.scene.add(o);
      }
    }
    ballCanvas() {
      const c = canvas(256, 128), x = c.getContext('2d');
      x.fillStyle = '#efe9dc'; x.fillRect(0, 0, 256, 128);
      x.fillStyle = '#1e5bff'; x.fillRect(0, 40, 256, 10); x.fillStyle = '#c8102e'; x.fillRect(0, 78, 256, 10);
      x.fillStyle = '#222'; x.font = `400 30px ${DISPLAY}`; x.textAlign = 'center'; x.fillText('XV', 64, 72); x.fillText('XV', 192, 72);
      return c;
    }
    drawNeon(on) {
      const c = this.neonCanvas, x = c.getContext('2d'), W = c.width, H = c.height;
      x.clearRect(0, 0, W, H);
      const txt = '3ÈME MI-TEMPS';
      x.font = `400 150px ${DISPLAY}`; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.lineJoin = 'round'; x.lineCap = 'round';
      const a = on ? 1 : 0.18;
      x.shadowColor = `rgba(232,150,40,${a})`; x.shadowBlur = 40;
      x.strokeStyle = `rgba(232,182,76,${a * 0.9})`; x.lineWidth = 14; x.strokeText(txt, W / 2, H / 2 + 8);
      x.shadowBlur = 14; x.strokeStyle = `rgba(245,213,138,${a})`; x.lineWidth = 6; x.strokeText(txt, W / 2, H / 2 + 8);
      x.shadowBlur = 0; x.strokeStyle = `rgba(255,246,228,${a})`; x.lineWidth = 2.2; x.strokeText(txt, W / 2, H / 2 + 8);
      // underline with a little rugby ball
      x.shadowColor = `rgba(229,72,77,${a})`; x.shadowBlur = 24; x.strokeStyle = `rgba(240,110,114,${a})`; x.lineWidth = 6;
      x.beginPath(); x.moveTo(170, H - 26); x.lineTo(W / 2 - 50, H - 26); x.moveTo(W / 2 + 50, H - 26); x.lineTo(W - 170, H - 26); x.stroke();
      x.beginPath(); x.ellipse(W / 2, H - 26, 34, 18, 0, 0, 7); x.stroke();
      x.lineWidth = 2; x.strokeStyle = `rgba(255,236,232,${a})`; x.beginPath(); x.ellipse(W / 2, H - 26, 34, 18, 0, 0, 7); x.stroke();
      x.shadowBlur = 0;
      if (this.neonTex) this.neonTex.needsUpdate = true;
    }
    buildLights() {
      const s = this.scene;
      s.add(new THREE.HemisphereLight(0xffd6a8, 0x1a0c05, 0.32));
      // warm key on the duelists, with soft shadows
      const key = new THREE.SpotLight(0xffc48a, 2.4, 14, 0.62, 0.75, 1.2);
      key.position.set(0.6, 3.4, 2.4); key.target.position.set(0, 1.2, -0.4);
      key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 4;
      key.shadow.camera.near = 1; key.shadow.camera.far = 9;
      s.add(key); s.add(key.target);
      this.key = key;
      // cool rim from behind the bar, so the characters pop from the background
      const rim = new THREE.DirectionalLight(0x9db8ff, 0.55); rim.position.set(-2, 3, -4); rim.target.position.set(0, 1.3, 0); s.add(rim); s.add(rim.target);
      const rim2 = new THREE.DirectionalLight(0xffa860, 0.35); rim2.position.set(3, 2.5, -3); rim2.target.position.set(0, 1.3, 0); s.add(rim2); s.add(rim2.target);
      // soft warm fill from the camera side
      const fill = new THREE.PointLight(0xffb27a, 0.5, 9, 2); fill.position.set(-2.5, 2.2, 3.5); s.add(fill);
    }
    buildPatrons() {
      // blurred silhouettes: two poses each (idle, cheering)
      const make = (pose, hue) => {
        const c = canvas(256, 512), x = c.getContext('2d');
        x.filter = 'blur(9px)';
        const col = `rgb(${34 + hue},${22 + hue / 2},${16})`;
        x.fillStyle = col;
        const cx = 128;
        x.beginPath(); x.ellipse(cx, 120, 40, 50, 0, 0, 7); x.fill();              // head
        x.fillRect(cx - 18, 160, 36, 30);                                           // neck
        x.beginPath(); x.moveTo(cx - 95, 230); x.quadraticCurveTo(cx - 90, 180, cx - 40, 180); x.lineTo(cx + 40, 180); x.quadraticCurveTo(cx + 90, 180, cx + 95, 230); x.lineTo(cx + 85, 512); x.lineTo(cx - 85, 512); x.closePath(); x.fill();
        x.lineCap = 'round'; x.strokeStyle = col; x.lineWidth = 42;
        if (pose === 1) { // arms up
          x.beginPath(); x.moveTo(cx - 80, 220); x.lineTo(cx - 110, 120); x.lineTo(cx - 100, 30); x.stroke();
          x.beginPath(); x.moveTo(cx + 80, 220); x.lineTo(cx + 115, 125); x.lineTo(cx + 95, 35); x.stroke();
          x.fillStyle = 'rgba(200,130,40,0.55)'; x.fillRect(cx + 80, 8, 26, 38); x.fillStyle = 'rgba(255,240,210,0.5)'; x.fillRect(cx + 80, 4, 26, 8);
        } else {
          x.beginPath(); x.moveTo(cx - 82, 225); x.lineTo(cx - 92, 360); x.stroke();
          x.beginPath(); x.moveTo(cx + 82, 225); x.lineTo(cx + 70, 330); x.lineTo(cx + 40, 290); x.stroke();
          x.fillStyle = 'rgba(200,130,40,0.55)'; x.fillRect(cx + 26, 238, 24, 36); x.fillStyle = 'rgba(255,240,210,0.5)'; x.fillRect(cx + 26, 234, 24, 7);
        }
        // warm rim from the lamps
        x.filter = 'blur(2px)'; x.globalCompositeOperation = 'source-atop';
        const g = x.createLinearGradient(0, 0, 256, 0); g.addColorStop(0, 'rgba(255,170,90,0.28)'); g.addColorStop(0.3, 'rgba(0,0,0,0)'); g.addColorStop(0.7, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(255,170,90,0.22)');
        x.fillStyle = g; x.fillRect(0, 0, 256, 512);
        return tex(c);
      };
      const texs = [[make(0, 0), make(1, 0)], [make(0, 14), make(1, 14)]];
      this.patrons = [];
      const spots = [[-1.75, -1.15, 0.98], [-2.5, -1.2, 0.95], [-3.3, -0.6, 1.02], [1.8, -1.12, 1.0], [2.55, -1.25, 0.96], [3.35, -0.7, 1.0], [-4.1, 0.4, 1.05], [4.15, 0.3, 1.02]];
      spots.forEach(([x, z, s], i) => {
        const set = texs[i % 2];
        const m = new THREE.SpriteMaterial({ map: set[0], transparent: true, depthWrite: false, opacity: 0.72 });
        const sp = new THREE.Sprite(m);
        const hgt = 1.75 * s;
        sp.scale.set(hgt * 0.5, hgt, 1); sp.position.set(x, hgt / 2 + 0.05, z);
        this.scene.add(sp);
        this.patrons.push({ sp, set, base: hgt / 2 + 0.05, ph: i * 1.3, cheer: 0 });
      });
      // a couple of very close, very blurred heads in the foreground
      const fg = (() => {
        const c = canvas(256, 256), x = c.getContext('2d'); x.filter = 'blur(10px)'; x.fillStyle = '#080503';
        x.beginPath(); x.ellipse(128, 110, 52, 64, 0, 0, 7); x.fill(); x.beginPath(); x.ellipse(128, 260, 120, 80, 0, 0, 7); x.fill();
        return tex(c);
      })();
      for (const [x, z] of [[-1.75, 2.75], [1.9, 2.85]]) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: fg, transparent: true, depthWrite: false, opacity: 0.9, fog: false }));
        sp.scale.set(0.95, 0.95, 1); sp.position.set(x, 1.12, z); this.scene.add(sp);
        this.patrons.push({ sp, set: null, base: 1.12, ph: x, cheer: 0 });
      }
    }
    buildBarrel() {
      const c = canvas(1024, 256), x = c.getContext('2d');
      for (let i = 0; i < 16; i++) {
        const k = 0.8 + rnd() * 0.3;
        x.fillStyle = `rgb(${110 * k | 0},${66 * k | 0},${34 * k | 0})`; x.fillRect(i * 64, 0, 64, 256);
        for (let j = 0; j < 30; j++) { x.fillStyle = `rgba(0,0,0,${rnd() * 0.12})`; x.fillRect(i * 64 + rnd() * 64, 0, 1 + rnd() * 2, 256); }
        x.fillStyle = 'rgba(0,0,0,0.6)'; x.fillRect(i * 64, 0, 3, 256);
      }
      const prof = []; const H = 1.0;
      for (let i = 0; i <= 12; i++) { const t = i / 12; prof.push([0.3 + 0.05 * Math.sin(t * Math.PI), t * H]); }
      const g = new THREE.Group(); g.position.set(0, 0, 0.0); this.scene.add(g);
      const body = new THREE.Mesh(lathe(prof, 40, 0), new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.6, envMapIntensity: 0.5 }));
      body.castShadow = body.receiveShadow = true; g.add(body);
      const iron = new THREE.MeshStandardMaterial({ color: 0x2a2724, metalness: 0.8, roughness: 0.45 });
      for (const t of [0.1, 0.3, 0.7, 0.9]) {
        const r = 0.3 + 0.05 * Math.sin(t * Math.PI) + 0.004;
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.045, 40, 1, true), iron); ring.position.y = t * H; g.add(ring);
      }
      const topC = woodCanvas(512, 512, { base: '#7a4a24', plank: 85, gap: 'rgba(0,0,0,0.5)' });
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.05, 48), new THREE.MeshStandardMaterial({ map: tex(topC), roughness: 0.35, envMapIntensity: 0.8 }));
      top.position.y = H + 0.025; top.castShadow = top.receiveShadow = true; g.add(top);
      this.tableY = H + 0.05;
      // beer mats
      const mc = canvas(128, 128), mx = mc.getContext('2d');
      mx.fillStyle = '#f2e6c8'; mx.beginPath(); mx.arc(64, 64, 63, 0, 7); mx.fill(); mx.fillStyle = '#b8202a'; mx.beginPath(); mx.arc(64, 64, 52, 0, 7); mx.fill();
      mx.fillStyle = '#fff'; mx.font = `400 40px ${DISPLAY}`; mx.textAlign = 'center'; mx.textBaseline = 'middle'; mx.fillText('XV', 64, 66);
      const matM = new THREE.MeshStandardMaterial({ map: tex(mc), roughness: 0.9, transparent: true });
      for (const s of [-1, 1]) {
        const mt = new THREE.Mesh(new THREE.CircleGeometry(0.055, 32), matM); mt.rotation.x = -Math.PI / 2; mt.rotation.z = s; mt.position.set(s * 0.2, this.tableY + 0.002, -0.1); mt.receiveShadow = true; g.add(mt);
      }
      this.barrel = g;
    }
    buildWindows() {
      // frosted panes with the dusk outside: cool sky, warm band at the horizon, rooftop silhouettes
      const dusk = (() => {
        const c = canvas(256, 256), x = c.getContext('2d');
        const g = x.createLinearGradient(0, 0, 0, 256);
        g.addColorStop(0, '#1c2c50'); g.addColorStop(0.5, '#5c4a6e'); g.addColorStop(0.74, '#c67c48'); g.addColorStop(0.9, '#8a4a30'); g.addColorStop(1, '#3a2820');
        x.fillStyle = g; x.fillRect(0, 0, 256, 256);
        x.fillStyle = '#241a20';
        for (let i = 0; i < 8; i++) { const w = 18 + rnd() * 40, h2 = 12 + rnd() * 34, px = i * 32 + rnd() * 10; x.fillRect(px, 190 - h2, w, h2 + 34); }
        for (let i = 0; i < 26; i++) { // frost bloom
          const px = rnd() * 256, py = rnd() * 256, r = 24 + rnd() * 60;
          const gg = x.createRadialGradient(px, py, 0, px, py, r);
          gg.addColorStop(0, 'rgba(228,236,246,0.22)'); gg.addColorStop(1, 'rgba(228,236,246,0)');
          x.fillStyle = gg; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill();
        }
        for (let i = 0; i < 60; i++) { x.fillStyle = `rgba(226,234,244,${0.05 + rnd() * 0.1})`; x.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 2, 16 + rnd() * 60); } // frost runs
        return tex(c);
      })();
      const paneMat = new THREE.MeshStandardMaterial({ map: dusk, emissive: 0xd8c8b8, emissiveMap: dusk, emissiveIntensity: 0.55, roughness: 0.35, metalness: 0 });
      const frameMat = new THREE.MeshStandardMaterial({ map: tex(woodCanvas(256, 64, { base: '#2c1a0e', plank: 64 })), roughness: 0.6 });
      const mkWindow = (s, z, lit) => {
        const g = new THREE.Group(); g.position.set(s * 5.17, 1.98, z); g.rotation.y = -s * Math.PI / 2; this.scene.add(g);
        const W = 0.92, H = 1.06, D = 0.045;
        for (const [fw, fh, fx, fy] of [[W + 2 * D, D, 0, H / 2 + D / 2], [W + 2 * D, D, 0, -H / 2 - D / 2], [D, H + 2 * D, -W / 2 - D / 2, 0], [D, H + 2 * D, W / 2 + D / 2, 0]]) {
          const m = new THREE.Mesh(new THREE.BoxGeometry(fw, fh, 0.1), frameMat); m.position.set(fx, fy, 0); m.castShadow = true; g.add(m);
        }
        const pane = new THREE.Mesh(new THREE.PlaneGeometry(W, H), paneMat); pane.position.z = -0.02; g.add(pane);
        const mull = new THREE.MeshStandardMaterial({ color: 0x1c120a, roughness: 0.6 });
        const m1 = new THREE.Mesh(new THREE.BoxGeometry(0.035, H, 0.05), mull); m1.position.z = 0.012; g.add(m1);
        const m2 = new THREE.Mesh(new THREE.BoxGeometry(W, 0.035, 0.05), mull); m2.position.z = 0.012; g.add(m2);
        const gl = glowSprite(glowTex('150,170,230'), 1.5, 0.26); gl.position.set(s * 5.0, 1.98, z); this.scene.add(gl);
        // dusk pool + shaft across the floor
        const pool = new THREE.Mesh(new THREE.CircleGeometry(0.85, 28), new THREE.MeshBasicMaterial({ map: glowTex('255,196,150'), transparent: true, opacity: 0.13, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
        pool.rotation.x = -Math.PI / 2; pool.position.set(s * 4.35, 0.015, z + s * 0.85); pool.scale.set(1, 1.5, 1); this.scene.add(pool);
        const shaft = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 2.5), new THREE.MeshBasicMaterial({ color: 0x9db4ff, transparent: true, opacity: 0.045, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
        shaft.position.set(s * 4.62, 1.02, z + s * 0.5); shaft.rotation.set(-s * 0.2, -s * Math.PI / 2, 0); this.scene.add(shaft);
        if (lit) { const l = new THREE.PointLight(0x9fb4e8, 0.32, 4, 2); l.position.set(s * 4.5, 1.9, z + s * 0.4); this.scene.add(l); }
      };
      mkWindow(-1, -1.5, true); mkWindow(-1, 1.1, true); mkWindow(1, 0.9, false);
    }
    buildScoreboard() {
      // chalk scoreboard on the back wall, redrawn each round by PintGame3D
      this.scoreC = canvas(512, 320);
      this.score = { names: ['', ''], sc: [0, 0], round: 0, drink: '', note: '' };
      this.drawScore();
      const g = new THREE.Group(); g.position.set(4.42, 2.72, -3.36); g.rotation.y = -0.16; this.scene.add(g);
      const w = 0.92, h = 0.555, d = 0.03;
      const fm = new THREE.MeshStandardMaterial({ map: tex(woodCanvas(256, 64, { base: '#2c1a0e', plank: 64 })), roughness: 0.6 });
      for (const [fw, fh, fx, fy] of [[w + 2 * d, d, 0, h / 2 + d / 2], [w + 2 * d, d, 0, -h / 2 - d / 2], [d, h, -w / 2 - d / 2, 0], [d, h, w / 2 + d / 2, 0]]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(fw, fh, 0.04), fm); m.position.set(fx, fy, 0.02); m.castShadow = true; g.add(m);
      }
      const pic = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: this.scoreTex = tex(this.scoreC), roughness: 0.92 }));
      pic.position.z = 0.012; g.add(pic);
    }
    drawScore() {
      if (!this.scoreC) return;
      const x = this.scoreC.getContext('2d'), W = 512, H = 320, s = this.score;
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.fillStyle = '#232a24'; x.fillRect(0, 0, W, H);
      for (let i = 0; i < 700; i++) { x.fillStyle = `rgba(255,255,255,${rnd() * 0.05})`; x.fillRect(rnd() * W, rnd() * H, 4 + rnd() * 5, 1.5 + rnd() * 2); }
      for (let i = 0; i < 6; i++) { const px = rnd() * W, py = rnd() * H; x.fillStyle = 'rgba(255,255,255,0.03)'; x.save(); x.translate(px, py); x.rotate(rnd() * 3); x.fillRect(-60, -5, 120, 10); x.restore(); } // half-erased smears
      x.textAlign = 'center'; x.textBaseline = 'alphabetic';
      x.fillStyle = '#f2efe6'; x.font = `400 30px ${DISPLAY}`;
      x.fillText('AU COMPTOIR', W / 2, 44);
      x.strokeStyle = 'rgba(242,239,230,0.45)'; x.lineWidth = 2; x.beginPath(); x.moveTo(70, 60); x.lineTo(W - 70, 60); x.stroke();
      const n0 = String(s.names[0] || '—').toUpperCase(), n1 = String(s.names[1] || '—').toUpperCase();
      x.font = `400 42px ${DISPLAY}`;
      x.fillStyle = '#f5d58a'; x.fillText(n0, W * 0.28, 122); x.fillText(n1, W * 0.72, 122);
      x.fillStyle = '#f2efe6'; x.font = `400 96px ${DISPLAY}`;
      x.fillText(String(s.sc[0] || 0), W * 0.36, 216); x.fillText(String(s.sc[1] || 0), W * 0.64, 216);
      x.fillStyle = 'rgba(242,239,230,0.4)'; x.font = `400 54px ${DISPLAY}`; x.fillText('–', W / 2, 206);
      x.fillStyle = 'rgba(242,239,230,0.82)'; x.font = `700 19px ${BODY}`;
      x.fillText(String(s.note || ('MANCHE ' + (s.round + 1) + ' · ' + s.drink)).toUpperCase().slice(0, 30), W / 2, 254);
      // tally of manches won, in chalk strokes
      x.lineWidth = 5; x.lineCap = 'round'; x.strokeStyle = '#f5d58a';
      for (let i = 0; i < 3; i++) {
        for (const [cx, on] of [[W * 0.28 - 40 + i * 40, i < (s.sc[0] || 0)], [W * 0.72 - 40 + i * 40, i < (s.sc[1] || 0)]]) {
          x.globalAlpha = on ? 0.95 : 0.14;
          x.beginPath(); x.moveTo(cx - 11, 290); x.lineTo(cx + 11, 276); x.stroke();
        }
      }
      x.globalAlpha = 1;
      if (this.scoreTex) this.scoreTex.needsUpdate = true;
    }
    buildMotes() {
      // dust drifting in the lamp columns and the dusk shafts
      const N = 190, pos = new Float32Array(N * 3);
      this.motes = [];
      const lampX = [-3.1, -1.55, 1.55, 3.1];
      for (let i = 0; i < N; i++) {
        let x, y, z;
        const r = rnd();
        if (r < 0.6) { const lx = lampX[(rnd() * 4) | 0]; x = lx + (rnd() - 0.5) * 1.0; y = 0.35 + rnd() * 2.1; z = -2.0 + (rnd() - 0.5) * 1.1; }
        else if (r < 0.8) { const s = rnd() < 0.62 ? -1 : 1; x = s * (4.1 + rnd() * 0.9); y = 0.25 + rnd() * 1.9; z = (rnd() < 0.5 ? -1.5 : 1.0) + (rnd() - 0.5) * 0.9; }
        else { x = (rnd() - 0.5) * 9; y = 0.3 + rnd() * 3.1; z = -3.1 + rnd() * 5.8; }
        this.motes.push({ x, y, z, ph: rnd() * 7, am: 0.03 + rnd() * 0.09 });
        pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      }
      this.motesGeo = new THREE.BufferGeometry();
      this.motesGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      this.scene.add(new THREE.Points(this.motesGeo, new THREE.PointsMaterial({ size: 0.02, map: glowTex('255,226,180'), transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })));
    }
    update(dt, excite, chant) {
      this.t += dt;
      const t = this.t;
      for (const f of this.flags) f.m.rotation.x = Math.sin(t * 1.4 + f.ph) * 0.18;
      for (const l of this.lamps) { l.grp.rotation.z = Math.sin(t * 0.7 + l.ph) * 0.015; if (l.light) l.light.intensity = 1.08 + 0.06 * Math.sin(t * 9.3 + l.ph) + 0.03 * Math.sin(t * 23 + l.ph * 2); }
      if (this.motes && this.motesGeo) { // dust drifts slowly through the light
        const p = this.motesGeo.attributes.position;
        for (let i = 0; i < this.motes.length; i++) {
          const m = this.motes[i];
          p.setXYZ(i, m.x + Math.sin(t * 0.16 + m.ph) * m.am, m.y + Math.sin(t * 0.23 + m.ph * 1.7) * m.am * 1.6, m.z + Math.cos(t * 0.13 + m.ph) * m.am * 0.6);
        }
        p.needsUpdate = true;
      }
      // neon flicker
      if (!this._nf) this._nf = 0;
      this._nf -= dt;
      if (this._nf < 0) {
        // a lazy neon buzz: rare, short dips — never a strobe
        const off = Math.random() < 0.045;
        this.drawNeon(!off);
        this.neonLight.intensity = off ? 0.75 : 1.6;
        this.neonGlow.material.opacity = off ? 0.12 : 0.25;
        this._nf = off ? 0.04 + Math.random() * 0.06 : 3.5 + Math.random() * 5.5;
      }
      this.tvTick(dt);
      for (const p of this.patrons) {
        p.cheer = Math.max(excite, damp(p.cheer, 0, 1.5, dt));
        const hop = chant ? Math.max(0, Math.sin(t * Math.PI * 4 + p.ph * 0.3)) * 0.06 : 0;
        const bob = Math.sin(t * (1.2 + p.cheer * 8) + p.ph) * (0.01 + p.cheer * 0.05) + hop;
        p.sp.position.y = p.base + bob;
        if (p.set) {
          const up = p.cheer > 0.5 || (chant && Math.sin(t * Math.PI * 2 + p.ph) > 0);
          p.sp.material.map = p.set[up ? 1 : 0];
        }
      }
    }
  }

  // ------------------------------------------------------------------ glassware
  // GLASS_PROFILE / GLASS_H: the nonic pint, also used by the legacy procedural drinker
  const GLASS_PROFILE = [[0.031, 0], [0.033, 0.03], [0.037, 0.08], [0.041, 0.115], [0.0455, 0.128], [0.0445, 0.14], [0.0435, 0.158]];
  const GLASS_H = 0.158;
  // one entry per drink: outer profile [r, y], wall, base thickness, max liquid height, liquid look
  const GLASS_TYPES = {
    demi: { prof: [[0.03, 0], [0.0312, 0.012], [0.0345, 0.055], [0.0385, 0.1], [0.0392, 0.108]], wall: 0.0026, base: 0.011, top: 0.097, liquid: 'beer', grip: 0.38, scale: 1.6 },
    pinte: { prof: GLASS_PROFILE, wall: 0.0028, base: 0.012, top: 0.135, liquid: 'beer', grip: 0.38, scale: 1.42 },
    girafe: { prof: [[0.033, 0], [0.0345, 0.016], [0.0355, 0.05], [0.0375, 0.17], [0.0405, 0.27], [0.0425, 0.3], [0.0428, 0.305]], wall: 0.0028, base: 0.018, top: 0.285, liquid: 'beer', grip: 0.36, scale: 1.28 },
    shot: { prof: [[0.019, 0], [0.0195, 0.008], [0.0222, 0.05], [0.0232, 0.06], [0.0234, 0.062]], wall: 0.0032, base: 0.016, top: 0.054, liquid: 'shot', grip: 0.5, scale: 1.42 },
  };
  for (const k in GLASS_TYPES) {
    const G = GLASS_TYPES[k], P = G.prof;
    G.H = P[P.length - 1][1];
    G.rimR = P[P.length - 1][0];
    G.rIn = (y) => {
      if (y <= P[0][1]) return P[0][0] - G.wall;
      for (let i = 1; i < P.length; i++) if (y <= P[i][1]) return lerp(P[i - 1][0], P[i][0], (y - P[i - 1][1]) / (P[i][1] - P[i - 1][1])) - G.wall;
      return P[P.length - 1][0] - G.wall;
    };
    // level (0..1 of the drink) → liquid height in the glass, accounting for the taper
    const N = 120, ys = [], cum = [0];
    for (let i = 0; i <= N; i++) ys.push(G.base + (G.top - G.base) * i / N);
    for (let i = 1; i <= N; i++) { const r = G.rIn((ys[i] + ys[i - 1]) / 2); cum.push(cum[i - 1] + r * r * (ys[i] - ys[i - 1])); }
    G.levelH = (l) => {
      const target = clamp(l, 0, 1) * cum[N];
      for (let i = 1; i < cum.length; i++) if (cum[i] >= target) return lerp(ys[i - 1], ys[i], (target - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]));
      return G.top;
    };
  }
  const rInner = GLASS_TYPES.pinte.rIn;

  // shared textures for all glasses (built once)
  let GLASS_TEX = null;
  function glassTextures() {
    if (GLASS_TEX) return GLASS_TEX;
    // condensation: alpha (green channel) with droplets and a few runs; the base alpha is low
    const c = canvas(512, 512), x = c.getContext('2d');
    x.fillStyle = 'rgb(34,34,34)'; x.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 1400; i++) {
      const px = rnd() * 512, py = 40 + rnd() * 472, r = 0.8 + Math.pow(rnd(), 3) * 4.5;
      const g = x.createRadialGradient(px - r * 0.3, py - r * 0.3, 0, px, py, r);
      g.addColorStop(0, 'rgb(255,255,255)'); g.addColorStop(0.6, 'rgb(150,150,150)'); g.addColorStop(1, 'rgba(34,34,34,0)');
      x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill();
    }
    for (let i = 0; i < 14; i++) { // runs
      const px = rnd() * 512, py = 80 + rnd() * 300, len = 60 + rnd() * 140;
      x.strokeStyle = 'rgba(200,200,200,0.7)'; x.lineWidth = 1.5 + rnd() * 1.5; x.beginPath(); x.moveTo(px, py);
      for (let k = 0; k < len; k += 8) x.lineTo(px + Math.sin(k * 0.05 + i) * 2, py + k); x.stroke();
      x.fillStyle = 'rgb(255,255,255)'; x.beginPath(); x.arc(px + Math.sin(len * 0.05 + i) * 2, py + len, 3, 0, 7); x.fill();
    }
    const cond = tex(c, { color: false, repeat: [2, 1] });
    // creamy foam: a bumpy, cratered noise for colour + bump
    const f = canvas(256, 256), fx = f.getContext('2d');
    fx.fillStyle = '#efe2c4'; fx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) {
      const px = rnd() * 256, py = rnd() * 256, r = 1 + Math.pow(rnd(), 2) * 6;
      const g = fx.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, 'rgba(255,252,240,0.95)'); g.addColorStop(0.7, 'rgba(240,226,196,0.5)'); g.addColorStop(1, 'rgba(190,160,110,0.55)');
      fx.fillStyle = g; fx.beginPath(); fx.arc(px, py, r, 0, 7); fx.fill();
    }
    const foam = tex(f, { repeat: [3, 2] }), foamB = tex(f, { color: false, repeat: [3, 2] });
    // beer: vertical colour ramp (darker at the bottom), tiny suspended specks
    const b = canvas(64, 256), bx = b.getContext('2d');
    const bg = bx.createLinearGradient(0, 256, 0, 0);
    bg.addColorStop(0, '#7a3204'); bg.addColorStop(0.5, '#c2650a'); bg.addColorStop(1, '#eb9a1c');
    bx.fillStyle = bg; bx.fillRect(0, 0, 64, 256);
    for (let i = 0; i < 160; i++) { bx.fillStyle = `rgba(255,236,170,${0.15 + rnd() * 0.3})`; bx.fillRect(rnd() * 64, rnd() * 256, 1, 1); }
    const beer = tex(b);
    // bubble sprite
    const s = canvas(32, 32), sx = s.getContext('2d');
    const sg = sx.createRadialGradient(13, 12, 1, 16, 16, 14);
    sg.addColorStop(0, 'rgba(255,255,250,1)'); sg.addColorStop(0.35, 'rgba(255,245,215,0.55)'); sg.addColorStop(0.8, 'rgba(255,240,200,0.25)'); sg.addColorStop(1, 'rgba(255,240,200,0)');
    sx.fillStyle = sg; sx.fillRect(0, 0, 32, 32);
    const bub = tex(s);
    return (GLASS_TEX = { cond, foam, foamB, beer, bub });
  }

  class Glass {
    constructor(scene, type) {
      const G = this.G = GLASS_TYPES[type] || GLASS_TYPES.pinte;
      this.type = type;
      const TX = glassTextures();
      this.g = new THREE.Group(); scene.add(this.g);
      this.inner = new THREE.Group(); this.g.add(this.inner); // the glass itself (scaled; g carries the pose)
      const P = G.prof, W = G.wall;
      const outer = [[0, 0]].concat(P, [[P[P.length - 1][0] - W * 0.5, G.H + 0.0015]]);
      const inner = P.slice().reverse().map(([r, y]) => [r - W, Math.max(G.base, y)]);
      const prof = outer.concat(inner, [[0, G.base]]);
      const gm = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.03, transparent: true, opacity: 0.42, alphaMap: TX.cond, clearcoat: 1, clearcoatRoughness: 0.03,
        envMapIntensity: 2.4, depthWrite: false, side: THREE.DoubleSide, reflectivity: 1 });
      gm.onBeforeCompile = (sh) => { // fresnel: the edges of the glass read brighter and more opaque
        sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>',
          'float fr = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.4);\n gl_FragColor.rgb += vec3(0.14) * fr; gl_FragColor.a = clamp(gl_FragColor.a + fr * 0.5, 0.0, 1.0);\n#include <dithering_fragment>');
      };
      this.glass = new THREE.Mesh(lathe(prof, 48, 0), gm); this.glass.renderOrder = 5; this.glass.castShadow = true;
      this.inner.add(this.glass);
      // thick base: a solid lens of glass catches the light
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(P[0][0] - W, P[0][0] * 0.98, G.base * 0.9, 40), new THREE.MeshPhysicalMaterial({ color: 0xf4fbff, roughness: 0.05, transparent: true, opacity: 0.35, clearcoat: 1, envMapIntensity: 2.5, depthWrite: false }));
      lens.position.y = G.base * 0.45; lens.renderOrder = 5; this.inner.add(lens);
      // liquid + foam: the same inner volume, clipped by world-space planes so the surface stays level
      this.pLiq = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
      this.pFoamLo = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      this.pFoamHi = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
      const volPts = [[0, G.base + 0.0005], [G.rIn(G.base) * 0.985, G.base + 0.0005]].concat(P.filter((p) => p[1] > G.base).map(([r, y]) => [(r - W) * 0.985, y]), [[0, G.H]]);
      const volGeo = lathe(volPts, 48, 0);
      // UVs for the beer ramp: v = height in the glass
      const uv = volGeo.attributes.uv, pos = volGeo.attributes.position;
      for (let i = 0; i < uv.count; i++) uv.setY(i, clamp(pos.getY(i) / G.top, 0, 1));
      const shot = G.liquid === 'shot';
      this.beerMat = new THREE.MeshPhysicalMaterial({ color: shot ? 0x6a1405 : 0xffffff, map: shot ? null : TX.beer, emissive: shot ? 0x300600 : 0x8a3a00, emissiveIntensity: shot ? 0.6 : 0.42,
        roughness: 0.08, metalness: 0, transmission: 0.12, transparent: true, opacity: 0.97, clearcoat: 0.6, clipShadows: true, clippingPlanes: [this.pLiq], side: THREE.DoubleSide, envMapIntensity: 1.6 });
      this.beerMat.onBeforeCompile = (sh) => { // light scattering through the beer: glows at grazing angles and where it's thin
        sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>',
          'float sc = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 1.6);\n gl_FragColor.rgb += vec3(0.55, 0.26, 0.03) * sc * 0.35;\n#include <dithering_fragment>');
      };
      this.beer = new THREE.Mesh(volGeo, this.beerMat); this.beer.castShadow = true; this.beer.renderOrder = 3; this.inner.add(this.beer);
      this.foamMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: TX.foam, bumpMap: TX.foamB, bumpScale: 0.002, emissive: 0x3a2a14, emissiveIntensity: 0.32, roughness: 0.9,
        clippingPlanes: [this.pFoamLo, this.pFoamHi], clipShadows: true, side: THREE.DoubleSide });
      this.foam = new THREE.Mesh(volGeo, this.foamMat); this.foam.scale.set(1.006, 1, 1.006); this.foam.visible = !shot; this.foam.renderOrder = 4; this.inner.add(this.foam);
      // the foam's top: a cap that bulges a little over the surface
      this.cap = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 10, 0, Math.PI * 2, 0, Math.PI / 2), this.foamMat.clone());
      this.cap.material.clippingPlanes = []; this.cap.visible = false; this.inner.add(this.cap);
      // rising bubbles (glass space), plus the girafe's big air bubble
      const N = shot ? 0 : 60, bp = new Float32Array(Math.max(1, N) * 3);
      this.bub = [];
      for (let i = 0; i < N; i++) this.bub.push({ a: rnd() * 6.3, r: rnd(), y: rnd() * G.top, sp: 0.018 + rnd() * 0.04 });
      const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(bp, 3));
      this.bubbles = new THREE.Points(bg, new THREE.PointsMaterial({ size: 0.0035, map: TX.bub, transparent: true, depthWrite: false, clippingPlanes: [this.pLiq], color: 0xfff0c8, blending: THREE.AdditiveBlending }));
      this.bubbles.renderOrder = 4; this.bubbles.visible = N > 0; this.inner.add(this.bubbles);
      this.air = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshPhysicalMaterial({ color: 0xfff6dc, roughness: 0.05, transparent: true, opacity: 0.55, clearcoat: 1, envMapIntensity: 3, clippingPlanes: [this.pLiq], depthWrite: false }));
      this.air.visible = false; this.air.renderOrder = 4; this.inner.add(this.air);
      this.level = 1; this.s = 1;
      this.setScale(1);
      this._v = new THREE.Vector3(); this._s = new THREE.Vector3();
    }
    get H() { return this.G.H * this.s; }
    get rim() { return this.G.rimR * this.s; }
    setScale(s) { this.s = s * this.G.scale; this.inner.scale.setScalar(this.s); }
    set visible(v) { this.g.visible = v; }
    get visible() { return this.g.visible; }
    // level 0..1, foam 0..1; air: girafe bubble progress (null, or 0..1 as it rises); rumble 0..1 shakes the glass
    update(dt, level, foam, agitate, air, rumble) {
      const G = this.G;
      this.level = level;
      if (rumble > 0) { const k = rumble * 0.012; this.inner.position.set((rnd() - 0.5) * k, 0, (rnd() - 0.5) * k); this.inner.rotation.z = (rnd() - 0.5) * rumble * 0.05; }
      else { this.inner.position.set(0, 0, 0); this.inner.rotation.z = 0; }
      this.g.updateMatrixWorld(true);
      const h = G.levelH(level);
      const show = level > 0.003;
      this.beer.visible = show; this.bubbles.visible = show && this.bub.length > 0;
      const sc = this._s.setFromMatrixScale(this.inner.matrixWorld).y;
      const fh = this.foam.visible ? (show ? 0.006 + 0.017 * foam : 0.002) * Math.min(1, 0.3 + level * 3) : 0;
      const surf = this._v.set(0, h, 0).applyMatrix4(this.inner.matrixWorld).y;
      this.pLiq.constant = show ? surf : -10;
      this.pFoamLo.constant = show ? -surf : 10;
      this.pFoamHi.constant = surf + fh * sc;
      // foam cap: only when upright enough that the surface is a disc near the rim
      const up = this.inner.matrixWorld.elements[5] / sc;
      const capOn = this.foam.visible && show && up > 0.93 && fh > 0.004;
      this.cap.visible = capOn;
      if (capOn) {
        const r = G.rIn(h) * 0.99;
        this.cap.position.set(0, h + fh * 0.75, 0); this.cap.scale.set(r, 0.003 + foam * 0.004, r);
      }
      // bubbles rise in glass space
      if (this.bub.length) {
        const p = this.bubbles.geometry.attributes.position;
        for (let i = 0; i < this.bub.length; i++) {
          const b = this.bub[i];
          b.y += b.sp * dt * (1 + agitate * 3);
          if (b.y > h) { b.y = G.base + 0.002; b.a = rnd() * 6.3; b.r = rnd(); }
          const rr = G.rIn(b.y) * 0.9 * Math.sqrt(b.r);
          p.setXYZ(i, Math.cos(b.a) * rr, b.y, Math.sin(b.a) * rr);
        }
        p.needsUpdate = true;
      }
      // the girafe's air bubble: wobbles up from the bottom to the surface
      if (air != null && show) {
        const y = lerp(G.base + 0.01, h, clamp(air, 0, 1)), r = G.rIn(y) * (0.55 + 0.15 * Math.sin(air * 20));
        this.air.visible = true; this.air.position.set(Math.sin(air * 13) * r * 0.2, y, 0); this.air.scale.set(r, r * (0.8 + 0.25 * Math.sin(air * 31)), r);
      } else this.air.visible = false;
    }
  }

  // ------------------------------------------------------------------ a drinker
  const LOOKS = [
    { // P1: young back-rower. Dark crop with a quiff, stubble, blue eyes, athletic.
      skin: '#e8b08a', hair: '#24170f', hairStyle: 'crop', beard: 'stubble', beardCol: '#2a1a10', eye: '#4f78a8', brow: '#20140c',
      W: 1.16, D: 0.66, belly: 0.05, neck: 0.064, head: { sx: 0.74, sy: 1.0, sz: 0.88, jaw: 0.6, chin: 0.6, brow: 0.3, cheek: 0.3 },
      num: 7, height: 1.0, cauli: false, noseW: 1.0,
    },
    { // P2: Jean-Mi, the club's veteran prop. Receding grey-brown hair, big ginger beard, wide and round.
      skin: '#dfa07c', hair: '#6d5a4c', hairStyle: 'receding', beard: 'full', beardCol: '#8a4f2c', eye: '#5b3a20', brow: '#5a3a22',
      W: 1.32, D: 0.78, belly: 0.9, neck: 0.08, headY: 0.118, head: { sx: 0.84, sy: 0.97, sz: 0.9, jaw: 1, chin: 0.2, brow: 1, cheek: 1 },
      num: 3, height: 0.97, cauli: true, noseW: 1.35,
    },
  ];

  class Drinker {
    constructor(scene, look, kit, side) {
      this.look = look; this.side = side; // side: -1 left of screen, +1 right
      this.hs = -side; // the hand that holds the glass is the inner one (local x: +1 = his left)
      this.root = new THREE.Group(); scene.add(this.root);
      this.body = new THREE.Group(); this.root.add(this.body);
      this.skinMats = [];
      this.baseSkin = new THREE.Color(look.skin).convertSRGBToLinear();
      this.build(kit);
      this.v = { hold: 0, drink: 0, back: 0, slump: 0, jolt: 0, cough: 0, red: 0, blink: 0, blinkT: 2 + Math.random() * 2, gulp: 0, mouth: 0, arms: 0, brows: 0, breathe: 0, look: 0, cheer: 0, grip: 1 };
    }
    skinMat(o) {
      const m = new THREE.MeshStandardMaterial(Object.assign({ color: this.look.skin, roughness: 0.55, metalness: 0, emissive: 0x3a1206, emissiveIntensity: 0.25 }, o || {}));
      this.skinMats.push(m); return m;
    }
    build(kit) {
      const L = this.look, B = this.body;
      const jerseyMain = kit.main, hoop = kit.hoop, trim = kit.trim;
      const jt = tex(jerseyCanvas(jerseyMain, hoop, trim, L.num));
      this.jerseyMat = new THREE.MeshStandardMaterial({ map: jt, roughness: 0.78, envMapIntensity: 0.5 });
      const sleeveMat = new THREE.MeshStandardMaterial({ color: jerseyMain, roughness: 0.78, envMapIntensity: 0.5 });
      const trimMat = new THREE.MeshStandardMaterial({ color: trim, roughness: 0.7 });
      const hoopMat = new THREE.MeshStandardMaterial({ color: hoop, roughness: 0.78 });
      const denim = (() => { const c = canvas(256, 256), x = c.getContext('2d'); x.fillStyle = '#2b3a55'; x.fillRect(0, 0, 256, 256); for (let i = 0; i < 4000; i++) { x.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.1)'; x.fillRect(rnd() * 256, rnd() * 256, 3, 1); } return tex(c, { repeat: [2, 4] }); })();
      const jeans = new THREE.MeshStandardMaterial({ map: denim, roughness: 0.9 });
      const shoe = new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 0.5 });
      const skin = this.skinMat();
      this.skin = skin;
      const add = (geo, mat, parent, x, y, z, shadow) => { const m = new THREE.Mesh(geo, mat); m.position.set(x || 0, y || 0, z || 0); m.castShadow = shadow !== false; m.receiveShadow = true; parent.add(m); return m; };
      // legs (static stance)
      const hipY = 0.95 * L.height;
      for (const s of [-1, 1]) {
        const th = add(limbGeo(0.088, 0.068, 0.46, 16, 0.06), jeans, B, s * 0.11 * L.W, hipY - 0.04, 0);
        th.rotation.z = s * 0.04;
        const sh = add(limbGeo(0.064, 0.05, 0.44, 16, 0.08), jeans, B, s * 0.125 * L.W, hipY - 0.5, 0.0);
        sh.rotation.z = s * 0.02;
        const sb = add(new THREE.SphereGeometry(1, 20, 12), shoe, B, s * 0.13 * L.W, 0.05, 0.06);
        sb.scale.set(0.055, 0.05, 0.13);
      }
      // pelvis
      const pel = add(lathe([[0.0, -0.2], [0.13, -0.19], [0.16, -0.12], [0.168, -0.04], [0.165, 0.04], [0.0, 0.05]], 28), jeans, B, 0, hipY, 0);
      pel.scale.set(L.W, 1, L.D + 0.06 + L.belly * 0.05);
      const belt = add(new THREE.TorusGeometry(0.166, 0.012, 8, 40), new THREE.MeshStandardMaterial({ color: 0x3a2412, roughness: 0.5 }), B, 0, hipY + 0.03, 0);
      belt.rotation.x = Math.PI / 2; belt.scale.set(L.W, L.D + 0.06 + L.belly * 0.05, 1);
      // spine → torso (jersey)
      const spine = this.spine = new THREE.Group(); spine.position.y = hipY + 0.04; B.add(spine);
      const prof = [[0.16, -0.12], [0.164, -0.04], [0.168, 0.04], [0.172, 0.12], [0.18, 0.2], [0.192, 0.28], [0.206, 0.36], [0.216, 0.43], [0.218, 0.48], [0.21, 0.52], [0.19, 0.555], [0.155, 0.58], [0.11, 0.595], [0.07, 0.6], [0.0, 0.602]];
      const tg = deformGeo(lathe(prof, 48), (v) => {
        const a = Math.atan2(v.x, v.z), f = Math.max(0, Math.cos(a)), sideK = Math.abs(Math.sin(a));
        let x = v.x * L.W, z = v.z * L.D;
        z += 0.035 * f * f * g2((v.y - 0.4) / 0.08, Math.sin(a) / 0.5) * 1.0;      // pecs
        z += L.belly * 0.085 * f * g2((v.y - 0.1) / 0.14, 0) ;                      // belly
        x *= 1 + L.belly * 0.08 * g2((v.y - 0.1) / 0.16, 0) * sideK;
        if (v.z < 0) z *= 1.06;                                                      // lats/back
        v.set(x, v.y, z);
      });
      this.torso = add(tg, this.jerseyMat, spine);
      // collar + neck
      const shoulderY = 0.47, shoulderX = 0.205 * L.W;
      const neckG = new THREE.Group(); neckG.position.y = 0.585; spine.add(neckG); this.neck = neckG;
      const nr = L.neck;
      add(lathe([[nr * 1.1, -0.06], [nr, 0.02], [nr * 0.95, 0.1], [nr * 0.92, 0.17], [nr * 0.8, 0.2]], 24), skin, neckG).scale.set(1.05, 1, 0.95);
      const collar = add(new THREE.TorusGeometry(nr + 0.016, 0.009, 10, 40), trimMat, neckG, 0, -0.012, 0.004); collar.rotation.x = Math.PI / 2 - 0.15; collar.scale.set(1.2, 1.1, 1);
      this.apple = add(new THREE.SphereGeometry(0.01, 10, 8), skin, neckG, 0, 0.08, nr * 0.84, false); this.apple.scale.set(1, 1.4, 1);
      // deltoids / sleeves caps
      this.shoulders = [];
      for (const s of [-1, 1]) {
        const d = add(new THREE.SphereGeometry(1, 24, 16), sleeveMat, spine, s * (shoulderX + 0.02), shoulderY + 0.005, -0.005);
        d.scale.set(0.088, 0.085, 0.085);
        const a = new THREE.Object3D(); a.position.set(s * (shoulderX + 0.035), shoulderY - 0.02, 0); spine.add(a);
        this.shoulders.push(a);
      }
      // head
      const H = this.head = new THREE.Group(); H.position.set(0, L.headY || 0.15, 0.016); H.scale.setScalar(1.1); neckG.add(H);
      this.buildHead(H, L);
      // arms: positioned each frame by IK (children of the root, in root space)
      this.arms = [];
      for (const s of [-1, 1]) {
        const up = new THREE.Group(), fo = new THREE.Group();
        this.root.add(up); this.root.add(fo);
        const ua = 0.29, fa = 0.27;
        add(limbGeo(0.068 * (L.W / 1.16), 0.052, ua, 16, 0.12), skin, up);
        const sl = add(limbGeo(0.082 * (L.W / 1.16), 0.074 * (L.W / 1.16), 0.14, 18, 0.02), sleeveMat, up, 0, -0.005, 0);
        const cuff = add(new THREE.TorusGeometry(0.073 * (L.W / 1.16), 0.007, 8, 24), hoopMat, up, 0, -0.14, 0); cuff.rotation.x = Math.PI / 2;
        add(limbGeo(0.05, 0.038, fa, 16, 0.14), skin, fo);
        // fist (shown when not gripping the glass)
        const fist = add(new THREE.SphereGeometry(1, 16, 12), skin, fo, 0, -fa - 0.045, 0);
        fist.scale.set(0.042, 0.055, 0.05);
        const thumb = add(limbGeo(0.013, 0.011, 0.04, 8), skin, fist, 0.6, 0.2, 0.6); thumb.scale.set(1 / 0.042, 1 / 0.055, 1 / 0.05); thumb.rotation.z = 0.5;
        this.arms.push({ s, up, fo, ua, fa, fist, sleeve: sl });
      }
      this.armBySide = (s) => this.arms[s < 0 ? 0 : 1];
      // grip (lives in the glass group): palm + wrapped fingers + thumb
      this.grip = new THREE.Group();
      const R = GLASS_PROFILE[3][0];
      const palm = add(new THREE.SphereGeometry(1, 16, 12), skin, this.grip, R + 0.016, 0.07, -0.012);
      palm.scale.set(0.02, 0.05, 0.04);
      for (let k = 0; k < 4; k++) {
        const fy = 0.1 - k * 0.019;
        const fing = add(new THREE.TorusGeometry(R + 0.009 - k * 0.0006, 0.0095 - k * 0.0006, 8, 16, 1.75 - k * 0.12), skin, this.grip, 0, fy, 0);
        fing.rotation.x = Math.PI / 2; // arc from +x towards +z (around the front of the glass)
        const tip = add(new THREE.SphereGeometry(0.0098 - k * 0.0006, 8, 6), skin, this.grip, Math.cos(1.75 - k * 0.12) * (R + 0.009), fy, Math.sin(1.75 - k * 0.12) * (R + 0.009));
        tip.castShadow = false;
      }
      const th = add(new THREE.TorusGeometry(R + 0.008, 0.011, 8, 12, 1.0), skin, this.grip, 0, 0.115, 0);
      th.rotation.x = -Math.PI / 2; // arc from +x towards -z (thumb on the near side)
      this.wrist = new THREE.Object3D(); this.wrist.position.set(R + 0.03, 0.05, -0.03); this.grip.add(this.wrist);
    }
    buildHead(H, L) {
      const hp = L.head, R = 0.118;
      this.R = R; this.hp = hp;
      const P = (x, y, z, grow) => { const n = Math.hypot(x, y, z); const p = headShape(x / n, y / n, z / n, hp); const k = grow || 1; return new THREE.Vector3(p[0] * R * hp.sx * k, p[1] * R * hp.sy * k, p[2] * R * hp.sz * k); };
      this.P = P;
      // skin texture: tone variation, blush, lips, stubble
      const sk = hexRGB(L.skin), lip = [sk[0] * 0.82, sk[1] * 0.52, sk[2] * 0.5], bc = hexRGB(L.beardCol);
      const stubble = (x, y, z) => {
        const sm = (v, w) => clamp(v / w + 0.5, 0, 1);
        let d = sm(-0.12 - 0.14 * (1 - Math.abs(x)) - y, 0.12);                              // jaw and chin
        d *= sm(y + 0.95, 0.1) * sm(z + 0.3, 0.2);
        d = Math.max(d, 0.8 * sm(Math.abs(x) - 0.84, 0.06) * sm(0.12 - y, 0.1) * sm(z + 0.25, 0.15) * sm(0.35 - z, 0.15)); // sideburns
        d = Math.max(d, sm(0.3 - Math.abs(x), 0.08) * sm(-0.33 - y, 0.04) * sm(y + 0.45, 0.04) * sm(z - 0.75, 0.1)); // moustache zone
        d *= 1 - 0.85 * g2(x / 0.17, (y + 0.5) / 0.05) * (z > 0.7 ? 1 : 0);              // lips
        return d;
      };
      this.stubbleFn = stubble;
      const skinCanvas = paintSphere(1024, 512, (x, y, z) => {
        const n = fbm(x * 6 + 3, y * 6, z * 6), fine = noise3(x * 70, y * 70, z * 70);
        let r = sk[0] * (0.92 + 0.12 * n), g = sk[1] * (0.92 + 0.12 * n), b = sk[2] * (0.92 + 0.12 * n);
        const fineK = 0.97 + 0.06 * fine; r *= fineK; g *= fineK; b *= fineK;
        // flush: cheeks, nose, ears
        let blush = 0;
        for (const s of [-1, 1]) blush += g2((x - s * 0.5) / 0.22, (y + 0.15) / 0.18) * (z > 0 ? 1 : 0);
        blush += 0.6 * g2(x / 0.12, (y + 0.15) / 0.12) * (z > 0.8 ? 1 : 0);
        blush += 0.5 * (Math.abs(x) > 0.9 ? 1 : 0);
        r += blush * 22; g -= blush * 14; b -= blush * 12;
        // lips
        const lk = g2(x / 0.17, (y + 0.5) / 0.045) * (z > 0.7 ? 1 : 0);
        r = lerp(r, lip[0], lk * 0.85); g = lerp(g, lip[1], lk * 0.85); b = lerp(b, lip[2], lk * 0.85);
        // stubble shadow
        const st = stubble(x, y, z) * (L.beard === 'stubble' ? 0.42 : 0.4) * (0.55 + 0.45 * noise3(x * 260, y * 260, z * 260));
        r = lerp(r, bc[0], st); g = lerp(g, bc[1], st); b = lerp(b, bc[2], st);
        // eye sockets darker
        for (const s of [-1, 1]) { const e = g2((x - s * 0.35) / 0.2, (y - 0.08) / 0.12) * (z > 0 ? 1 : 0) * 0.18; r *= 1 - e; g *= 1 - e * 1.2; b *= 1 - e * 1.1; }
        return [clamp(r, 0, 255), clamp(g, 0, 255), clamp(b, 0, 255)];
      });
      const headMat = this.skinMat({ map: tex(skinCanvas), color: 0xffffff, roughness: 0.5 });
      this.headMat = headMat;
      const headMesh = new THREE.Mesh(headGeo(R, hp.sx, hp.sy, hp.sz, hp), headMat);
      headMesh.castShadow = true; headMesh.receiveShadow = true; H.add(headMesh);
      const add = (geo, mat, x, y, z, parent) => { const m = new THREE.Mesh(geo, mat); if (x && x.isVector3) m.position.copy(x); else m.position.set(x || 0, y || 0, z || 0); (parent || H).add(m); return m; };
      const skin = this.skin;
      // eyes
      const eyeC = canvas(256, 128), ex = eyeC.getContext('2d');
      ex.fillStyle = '#e6d9cc'; ex.fillRect(0, 0, 256, 128);
      const ec = hexRGB(L.eye);
      for (let i = 0; i < 40; i++) { ex.strokeStyle = 'rgba(200,80,80,0.15)'; ex.beginPath(); const yy = rnd() * 128; ex.moveTo(rnd() < 0.5 ? 0 : 256, yy); ex.lineTo(128 + (rnd() - 0.5) * 120, 64 + (rnd() - 0.5) * 60); ex.stroke(); }
      const ig = ex.createRadialGradient(128, 64, 2, 128, 64, 26);
      ig.addColorStop(0, '#050505'); ig.addColorStop(0.32, '#050505'); ig.addColorStop(0.36, `rgb(${ec[0] * 0.6 | 0},${ec[1] * 0.6 | 0},${ec[2] * 0.6 | 0})`);
      ig.addColorStop(0.8, `rgb(${ec[0] | 0},${ec[1] | 0},${ec[2] | 0})`); ig.addColorStop(1, '#1a120c');
      ex.fillStyle = ig; ex.beginPath(); ex.ellipse(128, 64, 17, 34, 0, 0, 7); ex.fill();
      ex.fillStyle = 'rgba(255,255,255,0.85)'; ex.beginPath(); ex.ellipse(122, 54, 3, 6, 0, 0, 7); ex.fill();
      const eyeMat = new THREE.MeshStandardMaterial({ map: tex(eyeC), roughness: 0.12, envMapIntensity: 1.5 });
      const eyeR = 0.0122;
      this.eyes = []; this.lids = [];
      for (const s of [-1, 1]) {
        const sp = P(s * 0.35, 0.11, 0.93);
        const c = sp.clone(); c.z -= eyeR * 0.85; c.x *= 0.97;
        const eye = add(new THREE.SphereGeometry(eyeR, 24, 16).rotateY(-Math.PI / 2), eyeMat, c);
        this.eyes.push(eye);
        // upper lid (hemisphere shell that rotates down to blink) + lower lid
        const lidG = new THREE.SphereGeometry(eyeR * 1.12, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
        const lid = add(lidG, skin, c); lid.rotation.x = -0.35; lid.castShadow = false;
        const low = add(new THREE.SphereGeometry(eyeR * 1.08, 20, 8, 0, Math.PI * 2, Math.PI * 0.58, Math.PI * 0.42), skin, c); low.castShadow = false; low.rotation.x = -0.2;
        this.lids.push(lid);
        // brows
        const browMat = new THREE.MeshStandardMaterial({ color: L.brow, roughness: 0.9 });
        const bp = P(s * 0.37, 0.25, 0.93, 1.0);
        const thick = L.hairStyle === 'receding' ? 1.5 : 1;
        const bw = add(capsuleX(0.0042 * thick, 0.0028 * thick, 0.034, 8, 0.3), browMat, bp);
        if (s > 0) bw.scale.x = -1; // thick end towards the nose
        bw.scale.z = 0.6; bw.rotation.y = s * 0.35;
        bw.userData.y0 = bp.y;
        (this.brows || (this.brows = [])).push(bw);
      }
      // nose
      const nb = P(0, -0.05, 1);
      const nw = L.noseW;
      const bridge = add(new THREE.SphereGeometry(1, 16, 12), skin, nb.x, nb.y + 0.008, nb.z - 0.006); bridge.scale.set(0.0085 * nw, 0.027, 0.0135); bridge.rotation.x = -0.35;
      if (L.cauli) bridge.rotation.z = 0.12;
      const tip = add(new THREE.SphereGeometry(0.0098 * Math.sqrt(nw), 16, 12), skin, nb.x + (L.cauli ? 0.002 : 0), nb.y - 0.016, nb.z + 0.006);
      for (const s of [-1, 1]) { const al = add(new THREE.SphereGeometry(0.0072 * Math.sqrt(nw), 12, 10), skin, nb.x + s * 0.0098 * nw, nb.y - 0.019, nb.z - 0.002); al.scale.set(1, 0.85, 1); }
      tip.castShadow = true;
      // mouth: dark cavity + lips that part when drinking
      const mp = P(0, -0.5, 0.86);
      this.mouthAnchor = new THREE.Object3D(); this.mouthAnchor.position.set(mp.x, mp.y, mp.z + 0.006); H.add(this.mouthAnchor);
      const cav = add(new THREE.CircleGeometry(0.016, 20), new THREE.MeshBasicMaterial({ color: 0x1a0606 }), mp.x, mp.y, mp.z - 0.002);
      cav.scale.set(0.9, 0.1, 1); this.cavity = cav;
      const lipMat = this.skinMat({ color: shadeHex(L.skin, 0.82), roughness: 0.4 });
      lipMat.color.setRGB(lipMat.color.r * 1.0, lipMat.color.g * 0.72, lipMat.color.b * 0.72); lipMat.userData.lip = true;
      const ul = add(capsuleX(0.0034, 0.0034, 0.03, 10, 0.35), lipMat, mp.x, mp.y + 0.0035, mp.z - 0.002); ul.scale.set(1, 1, 0.55);
      const ll = add(capsuleX(0.0042, 0.0042, 0.026, 10, 0.4), lipMat, mp.x, mp.y - 0.004, mp.z - 0.003); ll.scale.set(1, 1, 0.6);
      this.lips = [ul, ll]; this.lipY = [ul.position.y, ll.position.y];
      // ears
      for (const s of [-1, 1]) {
        const ep = P(s * 1, 0.02, -0.08);
        const ear = add(new THREE.SphereGeometry(1, 16, 12), skin, ep.x + s * 0.002, ep.y, ep.z);
        ear.scale.set(0.008, 0.029, 0.018); ear.rotation.y = s * 0.3; ear.rotation.z = s * 0.06;
        const conch = add(new THREE.SphereGeometry(1, 12, 10), new THREE.MeshStandardMaterial({ color: shadeHex(L.skin, 0.6), roughness: 0.7 }), ep.x + s * 0.0075, ep.y - 0.002, ep.z + 0.002);
        conch.scale.set(0.003, 0.016, 0.009); conch.rotation.y = s * 0.3;
        if (L.cauli && s > 0) for (let k = 0; k < 4; k++) { const lump = add(new THREE.SphereGeometry(0.008, 8, 6), skin, ep.x + 0.01, ep.y - 0.015 + k * 0.01, ep.z + (k % 2 ? 0.006 : -0.004)); lump.castShadow = false; }
      }
      // hair: sculpted shells (same head shape, slightly grown) with painted alpha + strands
      const hc = hexRGB(L.hair), bcol = hexRGB(L.beardCol);
      const hairRegion = L.hairStyle === 'crop'
        ? (x, y, z) => {
          const wf = clamp((z - 0.15) / 0.45, 0, 1), wb = clamp((-z - 0.1) / 0.4, 0, 1);
          const front = 0.5 + 0.08 * g2((Math.abs(x) - 0.42) / 0.16, 0) - 0.04 * g2(x / 0.2, 0); // temples recede a touch
          const line = lerp(lerp(0.16, front, wf), -0.42, wb);
          return clamp((y - line) * 16 + 0.5, 0, 1);
        }
        : (x, y, z) => {
          const front = z > 0 ? z : 0;
          let line = 0.5 + 0.2 * front + 0.15 * g2(x / 0.25, 0) * front;  // receding, a widow's peak island
          if (z < 0.4) line = lerp(-0.05, line, clamp((z + 0.1) * 2, 0, 1));
          if (z < -0.2) line = -0.35;
          if (Math.abs(x) > 0.75 && z > -0.3 && z < 0.35) line = Math.max(line, 0.12);
          let a = clamp((y - line) * 12 + 0.5, 0, 1);
          if (y > 0.78 && z > -0.3) a *= 0.25 + 0.75 * clamp((0.95 - y) * 6, 0, 1); // thinning crown
          return a;
        };
      const hairCanvas = paintSphere(512, 256, (x, y, z) => {
        const n = noise3(x * 90, y * 18, z * 90), n2 = noise3(x * 30, y * 30, z * 30);
        const k = 0.6 + 0.6 * n;
        const grey = L.hairStyle === 'receding' ? 0.35 * noise3(x * 50, y * 50, z * 50) : 0;
        const a = hairRegion(x, y, z) * (0.75 + 0.5 * n2);
        return [clamp(lerp(hc[0] * k, 170, grey), 0, 255), clamp(lerp(hc[1] * k, 165, grey), 0, 255), clamp(lerp(hc[2] * k, 160, grey), 0, 255), clamp(a * 255, 0, 255)];
      });
      const hairMat = new THREE.MeshStandardMaterial({ map: tex(hairCanvas), alphaTest: 0.45, roughness: 0.75, side: THREE.FrontSide });
      const hair = new THREE.Mesh(headGeo(R, hp.sx, hp.sy, hp.sz, hp, L.hairStyle === 'crop' ? 1.05 : 1.03), hairMat); hair.castShadow = true; H.add(hair);
      // beard
      if (L.beard === 'full') {
        const sm = (v, w) => clamp(v / w + 0.5, 0, 1);
        const beardRegion = (x, y, z) => {
          const ax = Math.abs(x);
          let a = sm(-0.06 - 0.42 * Math.max(0, 0.85 - ax) - y, 0.08);                    // cheek line: ear level down to the mouth corners
          a = Math.max(a, sm(ax - 0.8, 0.06) * sm(0.18 - y, 0.08));                           // sideburns into the hair
          a *= sm(z + 0.45, 0.2);                                                             // not round the back
          a = Math.max(a, sm(0.3 - ax, 0.06) * sm(-0.3 - y, 0.05) * sm(z - 0.6, 0.15));     // moustache
          a *= 1 - g2(x / 0.15, (y + 0.51) / 0.05) * (z > 0.7 ? 1 : 0);                      // keep the lower lip clear
          return a;
        };
        const mk = (dens) => paintSphere(512, 256, (x, y, z) => {
          const n = noise3(x * 110, y * 40, z * 110), n2 = noise3(x * 12, y * 12, z * 12);
          const k = 0.55 + 0.7 * n, grey = 0.22 * clamp(noise3(x * 40, y * 40, z * 40) * 1.6 - 0.6, 0, 1) + 0.12 * g2(x / 0.25, (y + 0.8) / 0.15);
          const a = beardRegion(x, y, z) * (dens + 0.5 * n2 + 0.45 * n) * 1.15;
          return [clamp(lerp(bcol[0] * k, 190, grey), 0, 255), clamp(lerp(bcol[1] * k, 180, grey), 0, 255), clamp(lerp(bcol[2] * k, 170, grey), 0, 255), clamp(a * 255, 0, 255)];
        });
        const b1 = new THREE.Mesh(headGeo(R, hp.sx, hp.sy, hp.sz, hp, 1.04), new THREE.MeshStandardMaterial({ map: tex(mk(0.4)), alphaTest: 0.45, roughness: 0.85 }));
        const b2 = new THREE.Mesh(headGeo(R, hp.sx, hp.sy, hp.sz, hp, 1.09), new THREE.MeshStandardMaterial({ map: tex(mk(-0.05)), alphaTest: 0.5, roughness: 0.85 }));
        b2.position.set(0, -0.004, 0.004);
        b1.castShadow = b2.castShadow = true; H.add(b1); H.add(b2);
        // moustache over the lip
        const mm = new THREE.MeshStandardMaterial({ color: L.beardCol, roughness: 0.85 });
        for (const s of [-1, 1]) {
          const m = add(capsuleX(0.0062, 0.0035, 0.026, 10, 0.25), mm, mp.x + s * 0.013, mp.y + 0.006, mp.z + 0.002);
          if (s < 0) m.scale.x = -1; m.rotation.z = s * -0.35; m.scale.z = 0.7;
        }
      }
    }
    // ---------------------------------------------------------------- per-frame pose
    // state: { hold, drink, tilt (glass angle), back, slump, jolt, cough, red, mouth, arms (celebrate 0..1), grip }
    pose(dt, t, s, glass, tableP, tmp) {
      const v = this.v, L = this.look;
      // breathing, idle sway
      const breathe = Math.sin(t * (2.2 + s.pant * 3) + this.side) * (0.006 + s.pant * 0.014);
      this.body.position.set(Math.sin(t * 0.6 + this.side) * 0.006, s.jolt * 0.035 + Math.abs(Math.sin(t * 30)) * s.cough * 0.008, 0);
      this.spine.rotation.x = -0.05 * s.drink - s.back * 0.08 + s.slump * 0.32 + s.jolt * -0.05 + s.cough * Math.sin(t * 28) * 0.04;
      this.spine.rotation.z = Math.sin(t * 0.5 + this.side) * 0.012 + s.arms * Math.sin(t * 7) * 0.03;
      this.spine.scale.set(1 + breathe, 1 + breathe * 0.5, 1 + breathe);
      this.spine.rotation.y = -this.side * 0.05 * s.arms;
      // head: tilt back as the glass empties; look at the rival or the glass; slump down
      const hb = -(0.08 + 0.55 * s.tilt / 1.6) * s.drink;
      this.neck.rotation.x = hb * 0.5 + s.slump * 0.25 - s.arms * 0.2;
      this.head.rotation.x = hb * 0.6 + s.slump * 0.35 - s.jolt * 0.2 - s.arms * 0.15 + Math.sin(t * 26) * s.cough * 0.05;
      this.head.rotation.y = this.side * -0.25 * s.look * (1 - s.drink);
      this.head.rotation.z = Math.sin(t * 0.4 + this.side * 2) * 0.03;
      // throat bobs on each gulp
      this.apple.position.y = 0.08 - s.gulp * 0.018;
      // face
      v.blinkT -= dt;
      if (v.blinkT < 0) { v.blink = 1; v.blinkT = 2.5 + Math.random() * 3; }
      v.blink = Math.max(0, v.blink - dt * 7);
      const shut = Math.max(Math.sin(v.blink * Math.PI), s.squint);
      for (const lid of this.lids) lid.rotation.x = lerp(-0.32 + s.wide * -0.3, 1.3, shut);
      for (let i = 0; i < 2; i++) { const b = this.brows[i]; b.position.y = b.userData.y0 + s.browUp * 0.006 - s.squint * 0.003; b.rotation.z = (i ? 1 : -1) * (-0.08 - s.browUp * 0.12 + s.squint * 0.18); }
      for (const e of this.eyes) { e.rotation.y = this.side * -0.25 * s.look; e.rotation.x = -0.15 * s.drink + 0.25 * s.slump; }
      const mo = s.mouth;
      this.cavity.scale.set(0.9 - mo * 0.2, 0.1 + mo * 0.6, 1);
      this.lips[0].position.y = this.lipY[0] + mo * 0.005; this.lips[1].position.y = this.lipY[1] - mo * 0.008;
      // flushed face
      const red = s.red;
      for (const m of this.skinMats) {
        if (m.map) m.color.setRGB(1, 1 - red * 0.2, 1 - red * 0.24);
        else if (!m.userData.lip) m.color.copy(this.baseSkin).lerp(tmp.redCol, red * 0.35);
        m.emissiveIntensity = 0.25 + red * 0.5;
      }
      this.root.updateMatrixWorld(true);
      // glass: table → chest → mouth
      const chest = tmp.v1.set(this.hs * 0.12, 1.24 * L.height - s.slump * 0.12, 0.3).applyMatrix4(this.root.matrixWorld);
      const mouth = this.mouthAnchor.getWorldPosition(tmp.v2);
      const q = tmp.q1.setFromEuler(tmp.e.set(0, this.root.rotation.y, 0));
      const tiltQ = tmp.q2.setFromAxisAngle(tmp.ax.set(1, 0, 0), -s.tilt);
      // drinking position: rim (near side) at the mouth
      const sc = glass.s || 1;
      const rimLocal = tmp.v3.set(0, GLASS_H * sc, -GLASS_PROFILE[GLASS_PROFILE.length - 1][0] * sc).applyQuaternion(tmp.q3.copy(q).multiply(tiltQ));
      const drinkP = tmp.v4.copy(mouth).sub(rimLocal);
      drinkP.add(tmp.v5.set(0, 0, 0.006).applyQuaternion(q));
      const pos = tmp.v6.copy(tableP).lerp(chest, s.hold).lerp(drinkP, s.drink);
      if (s.slam) pos.y += s.slam;
      glass.g.position.copy(pos);
      glass.g.quaternion.copy(q).slerp(tmp.q3.copy(q).multiply(tiltQ), 1);
      if (s.tableTilt) glass.g.quaternion.copy(q);
      glass.g.updateMatrixWorld(true);
      // grip hand follows the glass
      if (s.grip > 0.5) {
        if (this.grip.parent !== glass.g) glass.g.add(this.grip);
        // the grip is modelled on the unscaled nonic bulge: match it to this glass's size
        const gs = glass.s * glass.G.prof[3][0] / GLASS_PROFILE[3][0];
        this.grip.scale.set(this.hs * gs, gs, gs);
        this.grip.visible = true;
      } else this.grip.visible = false;
      this.grip.updateMatrixWorld(true);
      // arms by IK
      const inv = tmp.m.copy(this.root.matrixWorld).invert();
      for (const arm of this.arms) {
        const S = this.shoulders[arm.s < 0 ? 0 : 1].getWorldPosition(tmp.v7).applyMatrix4(inv);
        let T;
        const holding = arm.s === this.hs && s.grip > 0.5;
        if (holding) T = this.wrist.getWorldPosition(tmp.v8).applyMatrix4(inv);
        else {
          // free arm: hang / rest on the barrel / punch the air / wipe the bar
          const rest = tmp.v8.set(arm.s * 0.3 * L.W / 1.16, 0.98 * L.height - s.slump * 0.08, 0.1 + (s.breathHand || 0) * 0.12);
          const up = tmp.v9.set(arm.s * (0.38 + 0.03 * Math.sin(t * 6 + arm.s)), 2.0 * L.height + Math.sin(t * 9 + arm.s) * 0.04, 0.12);
          T = rest.lerp(up, s.arms);
          if (s.wipe > 0.02) T.lerp(tmp.v10.set(0.02 + Math.sin(t * 2.3 + this.side) * 0.16, 1.07, 0.3 + Math.cos(t * 1.8 + this.side) * 0.09), s.wipe);
        }
        const pole = tmp.v10.set(arm.s * 0.8, -0.6 + s.arms * -0.3, -0.5 + (holding ? 0.2 : 0)).normalize();
        this.ik(S, T, arm, pole, tmp);
        arm.fist.visible = !holding;
      }
    }
    ik(S, T, arm, pole, tmp) {
      const a = arm.ua, b = arm.fa + (arm.fist.visible ? 0.0 : 0.0);
      const d = tmp.d1.subVectors(T, S);
      let dist = d.length();
      const maxR = (a + b) * 0.995;
      if (dist > maxR) { d.multiplyScalar(maxR / dist); dist = maxR; }
      dist = Math.max(dist, Math.abs(a - b) + 0.01);
      const n = tmp.d2.copy(d).normalize();
      const cosA = clamp((a * a + dist * dist - b * b) / (2 * a * dist), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
      const p = tmp.d3.copy(pole).addScaledVector(n, -pole.dot(n)).normalize();
      const E = tmp.d4.copy(S).addScaledVector(n, a * cosA).addScaledVector(p, a * sinA);
      const Tc = tmp.d5.copy(S).add(d);
      arm.up.position.copy(S);
      arm.up.quaternion.setFromUnitVectors(tmp.down, tmp.d6.subVectors(E, S).normalize());
      arm.fo.position.copy(E);
      arm.fo.quaternion.setFromUnitVectors(tmp.down, tmp.d6.subVectors(Tc, E).normalize());
    }
  }

  // ------------------------------------------------------------------ athlete hands + arms (the duel drinkers and the bar regulars)
  // The athlete has no finger bones (src/data/athlete.js skins the fingers to the hand), so grips are a vertex bend in the
  // skinning shader: past the knuckle line the finger vertices are wrapped onto an arc of radius 1/k towards the palm and
  // the thumb swings into opposition. Rest hand frame, measured from the mesh: +y runs down the fingers, the palm faces +x
  // on the left hand and -x on the right, the thumb points +z, the knuckles sit 11.8 cm from the wrist.
  let HAND_M = null;
  function handFrames() {
    if (HAND_M) return HAND_M;
    const D = Rugby.ATHLETE, W = [];
    D.bones.forEach((b, i) => {
      const [t, q, s] = D.rest[i];
      const L = new THREE.Matrix4().compose(new THREE.Vector3().fromArray(t), new THREE.Quaternion().fromArray(q), new THREE.Vector3().fromArray(s));
      W[i] = D.parent[i] >= 0 ? W[D.parent[i]].clone().multiply(L) : L;
    });
    const iL = D.bones.indexOf('hand_L'), iR = D.bones.indexOf('hand_R');
    return (HAND_M = { idx: [iL, iR], m: [W[iL], W[iR]], mi: [W[iL].clone().invert(), W[iR].clone().invert()] });
  }
  const CURL_GLSL = (iL, iR) => [
    'uniform vec2 uCurl; uniform mat4 uHandM[2]; uniform mat4 uHandMI[2];',
    'void curlHand(inout vec3 p, inout vec3 n) {',
    '#ifdef USE_SKINNING',
    `  float wl = dot(vec4(equal(skinIndex, vec4(${iL}.0))), skinWeight), wr = dot(vec4(equal(skinIndex, vec4(${iR}.0))), skinWeight);`,
    '  if (max(wl, wr) < 0.5) return;',
    '  bool left = wl > wr; float k = left ? uCurl.x : uCurl.y;',
    '  if (k < 0.05) return;',
    '  float ps = left ? 1.0 : -1.0;',
    '  mat4 MI = left ? uHandMI[0] : uHandMI[1]; mat4 M = left ? uHandM[0] : uHandM[1];',
    '  vec3 q = (MI * vec4(p, 1.0)).xyz, qn = mat3(MI) * n;',
    '  float nn = ps * q.x, nnN = ps * qn.x;',  // depth towards the palm
    // the thumb (beside the index, short of the knuckles) swings across the palm about its root
    '  float th = smoothstep(0.046, 0.064, q.z) * (1.0 - smoothstep(0.122, 0.14, q.y)) * smoothstep(0.04, 0.06, q.y);',
    '  float ph = th * clamp(k * 0.045, 0.0, 0.95), cp = cos(ph), sp = sin(ph);',
    '  float dz = q.z - 0.04;',
    '  q.z = 0.04 + dz * cp - nn * sp; nn = dz * sp + nn * cp;',
    '  float dzN = qn.z; qn.z = dzN * cp - nnN * sp; nnN = dzN * sp + nnN * cp;',
    // the four fingers bend round an arc from the knuckle line
    '  float a = q.y - 0.118, ke = k * (1.0 - th);',
    '  if (a > 0.0 && ke > 0.05) {',
    '    float t = ke * a, s = sin(t), c = cos(t);',
    '    float a2 = s / ke - nn * s; nn = (1.0 - c) / ke + nn * c; q.y = 0.118 + a2;',
    '    float ny = qn.y; qn.y = ny * c - nnN * s; nnN = ny * s + nnN * c;',
    '  }',
    '  q.x = ps * nn; qn.x = ps * nnN;',
    '  p = (M * vec4(q, 1.0)).xyz; n = normalize(mat3(M) * qn);',
    '#endif',
    '}',
  ].join('\n');
  // finger curl per hand on a rig's own material: rig.U.uCurl = (left, right) curvature in 1/m
  // (0 flat, ~8 relaxed, ~13 round a pint, ~30 a fist)
  function curlHands(rig) {
    if (rig.U.uCurl) return;
    const H = handFrames(), m = rig.mat, U = rig.U;
    U.uCurl = { value: new THREE.Vector2(8, 8) };
    U.uHandM = { value: H.m }; U.uHandMI = { value: H.mi };
    const prev = m.onBeforeCompile, key = m.customProgramCacheKey;
    m.onBeforeCompile = function (sh, r) {
      prev.call(this, sh, r);
      sh.uniforms.uCurl = U.uCurl; sh.uniforms.uHandM = U.uHandM; sh.uniforms.uHandMI = U.uHandMI;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + CURL_GLSL(H.idx[0], H.idx[1]))
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 cuP = position; curlHand(cuP, objectNormal);')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = cuP;');
    };
    m.customProgramCacheKey = function () { return (key ? key.call(this) : 'athlete') + '-curl1'; };
    m.needsUpdate = true;
  }

  // Two-bone arm IK on the athlete rig, with an explicit hand orientation:
  //  - analytic solve in the live chest frame, elbow on the plane of a world-space pole hint (no flips);
  //  - the hand is turned to a world palm normal + finger direction, its twist about the forearm split half/half
  //    with the forearm (no candy-wrapper wrist), the remaining wrist swing clamped to what a wrist can do;
  //  - everything blends over the animated arm by a weight, bone by bone (slerp), so going back to the clip never pops.
  const IK_AX = { L: new THREE.Vector3(), R: new THREE.Vector3() };
  class ArmIK {
    constructor(rig) {
      this.rig = rig;
      const D = Rugby.ATHLETE, lv = (n) => D.rest[D.bones.indexOf(n)];
      this.rest = {};
      for (const k of ['L', 'R']) {
        const r = this.rest[k] = { palm: k === 'L' ? 1 : -1 };
        r.qSh = new THREE.Quaternion().fromArray(lv('shoulder_' + k)[1]);
        r.qUp = new THREE.Quaternion().fromArray(lv('upper_arm_' + k)[1]);
        r.qFo = new THREE.Quaternion().fromArray(lv('forearm_' + k)[1]);
        r.qShI = r.qSh.clone().invert();
        const tSh = new THREE.Vector3().fromArray(lv('shoulder_' + k)[0]), tUp = new THREE.Vector3().fromArray(lv('upper_arm_' + k)[0]);
        const tFo = new THREE.Vector3().fromArray(lv('forearm_' + k)[0]), tHa = new THREE.Vector3().fromArray(lv('hand_' + k)[0]);
        r.S = tUp.clone().applyQuaternion(r.qSh).add(tSh); // shoulder joint in the chest (spine_003) frame
        r.upRest = tFo.clone().normalize().applyQuaternion(r.qUp);
        r.foRest = tHa.clone().normalize().applyQuaternion(r.qFo);
        r.L1 = tFo.length(); r.L2 = tHa.length();
        r.reach = (r.L1 + r.L2) * 0.985; // never lock the elbow dead straight
      }
      this.V = Array.from({ length: 12 }, () => new THREE.Vector3());
      this.Q = Array.from({ length: 8 }, () => new THREE.Quaternion());
      this.M = new THREE.Matrix4();
      this.save = ['shoulder_', 'upper_arm_', 'forearm_', 'hand_'].map(() => new THREE.Quaternion());
    }
    // world position of the shoulder joint
    shoulder(k, out) { return out.copy(this.rest[k].S).applyMatrix4(this.rig.bone.spine_003.matrixWorld); }
    // keep / put back an arm's bone rotations (re-solving from the same animated pose)
    snap(k) { const b = this.rig.bone; return (this.snaps || (this.snaps = {}))[k] = ['shoulder_', 'upper_arm_', 'forearm_', 'hand_'].map((n) => b[n + k].quaternion.clone()); }
    restore(k) { const s = this.snaps && this.snaps[k], b = this.rig.bone; if (s) ['shoulder_', 'upper_arm_', 'forearm_', 'hand_'].forEach((n, i) => b[n + k].quaternion.copy(s[i])); }
    reach(k) { return this.rest[k].reach * (this.rig.group.scale.x || 1); }
    // T: world wrist target; hint: world direction the elbow points to; palmN / finger: world unit vectors (or null:
    // keep the animated hand); w: blend over the animated arm 0..1
    solve(k, T, hint, palmN, finger, w) {
      if (w <= 0.001) return;
      if (!isFinite(T.x + T.y + T.z) || !isFinite(hint.x + hint.y + hint.z)) return;
      const r = this.rest[k], V = this.V, Q = this.Q, b = this.rig.bone;
      const names = ['shoulder_' + k, 'upper_arm_' + k, 'forearm_' + k, 'hand_' + k];
      for (let i = 0; i < 4; i++) this.save[i].copy(b[names[i]].quaternion);
      const chest = b.spine_003;
      chest.updateWorldMatrix(true, false);
      const cq = chest.getWorldQuaternion(Q[0]), inv = Q[1].copy(cq).invert();
      const sc = this.rig.group.scale.x || 1;
      const cp = V[0].setFromMatrixPosition(chest.matrixWorld);
      // into the chest frame, in rest units (the rig group carries the look's height scale)
      const t = V[1].subVectors(T, cp).applyQuaternion(inv).multiplyScalar(1 / sc);
      const h = V[2].copy(hint).applyQuaternion(inv);
      const d = V[3].subVectors(t, r.S);
      let L = d.length();
      if (L < 1e-5) return;
      if (L > r.reach) { d.multiplyScalar(r.reach / L); L = r.reach; t.copy(r.S).add(d); }
      const fwd = V[4].copy(d).normalize();
      const m = V[5].copy(h).addScaledVector(fwd, -h.dot(fwd));
      if (m.lengthSq() < 1e-8) m.set(0, -1, 0).addScaledVector(fwd, fwd.y);
      m.normalize();
      const a = (L * L + r.L1 * r.L1 - r.L2 * r.L2) / (2 * L);
      const E = V[6].copy(r.S).addScaledVector(fwd, a).addScaledVector(m, Math.sqrt(Math.max(1e-8, r.L1 * r.L1 - a * a)));
      const qUp = Q[2].setFromUnitVectors(r.upRest, V[7].subVectors(E, r.S).normalize().applyQuaternion(r.qShI)).multiply(r.qUp);
      const upW = Q[3].copy(r.qSh).multiply(qUp); // upper arm in the chest frame
      const qFo = Q[4].setFromUnitVectors(r.foRest, V[8].subVectors(t, E).normalize().applyQuaternion(Q[5].copy(upW).invert())).multiply(r.qFo);
      b[names[0]].quaternion.copy(r.qSh);
      b[names[1]].quaternion.copy(qUp);
      b[names[2]].quaternion.copy(qFo);
      if (palmN && finger) {
        // target hand basis in world: x = palm axis (palm normal on the left hand, minus it on the right), y = fingers
        const Y = V[9].copy(finger).normalize();
        const X = V[10].copy(palmN).multiplyScalar(r.palm).addScaledVector(Y, -r.palm * palmN.dot(Y)).normalize();
        const Z = V[11].crossVectors(X, Y);
        const hw = Q[5].setFromRotationMatrix(this.M.makeBasis(X, Y, Z));
        // forearm world = chest * upW * qFo -> hand local = forearm^-1 * hw
        const foW = Q[6].copy(cq).multiply(upW).multiply(qFo);
        const hl = Q[7].copy(foW).invert().multiply(hw);
        // swing-twist about the forearm axis (local y): half the twist goes to the forearm
        let tw = Q[6].set(0, hl.y, 0, hl.w);
        if (tw.lengthSq() < 1e-9) tw.identity(); else tw.normalize();
        const half = Q[5].identity().slerp(tw, 0.5);
        b[names[2]].quaternion.multiply(half);
        hl.premultiply(half.invert());
        // a wrist bends about 70 degrees, not more
        const ang = 2 * Math.acos(Math.min(1, Math.abs(hl.w)));
        if (ang > 1.25) hl.slerp(Q[6].identity(), 1 - 1.25 / ang);
        b[names[3]].quaternion.copy(hl);
      }
      if (w < 0.999) for (let i = 0; i < 4; i++) b[names[i]].quaternion.slerp(this.save[i], 1 - w);
    }
  }
  // a hand pose in the body frame, turned to world by the root quaternion: [palm normal, finger direction, curl]
  const handPose = (q, px, py, pz, fx, fy, fz, out) => { out[0].set(px, py, pz).normalize().applyQuaternion(q); out[1].set(fx, fy, fz).normalize().applyQuaternion(q); return out; };
  // follows a target point at a capped speed with a soft finish: reaches read as reaches, never snaps
  const chase = (p, target, rate, maxSpeed, dt) => {
    const gap = p.distanceTo(target);
    if (gap < 1e-6) return p;
    const step = Math.min(gap * (1 - Math.exp(-rate * dt)), maxSpeed * dt);
    return p.lerp(target, step / gap);
  };

  // the realistic mocap athlete as a drinker (src/athlete3d.js): idle mocap underneath, IK arms with real grips on top,
  // spine and head turns, expressions by morphs. The glass is either on the table or in the hand, never in between:
  // while held, its pose is read back from the solved hand.
  class AthleteDrinker {
    constructor(scene, side, who) {
      this.side = side; this.hs = -side; this.who = who;
      const A = Rugby.Athlete;
      const rig = this.rig = A.create();
      this.root = new THREE.Group(); this.root.add(rig.group); scene.add(this.root);
      rig.play('Idle_Loop', { loop: true, fade: 0.0001, at: Math.random() * 2 });
      rig.locomote(0, 0.016); rig.update(0.016);
      this.head = rig.bone.head;
      this.mouthAnchor = new THREE.Object3D(); this.head.add(this.mouthAnchor);
      this.lipAnchor = new THREE.Object3D(); this.head.add(this.lipAnchor);
      this.blinkT = 2 + Math.random() * 3; this.blink = 0; this.anim = 'Idle_Loop';
      this.ik = new ArmIK(rig); curlHands(rig);
      this.holdK = this.hs > 0 ? 'L' : 'R'; this.freeK = this.holdK === 'L' ? 'R' : 'L';
      // per arm: damped wrist point, IK weight, curl
      this.arm = {};
      for (const k of ['L', 'R']) this.arm[k] = { p: new THREE.Vector3(), w: 0, curl: 8, init: false, pn: new THREE.Vector3(), fd: new THREE.Vector3() };
      this.held = null; this.attached = false; this.lean = 0;
      this._q = new THREE.Quaternion(); this._q2 = new THREE.Quaternion(); this._e = new THREE.Euler();
      this._v = Array.from({ length: 22 }, () => new THREE.Vector3());
      this._hp = [new THREE.Vector3(), new THREE.Vector3()];
      // the glass sits in the hand: hand basis = glass basis * GRIP (palm against the glass, fingers round the front, thumb up)
      this.gripQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)));
      this.gripQI = this.gripQ.clone().invert();
    }
    // who he is: look (Athlete.lookFor fields), kit, shirt name/number
    setIdentity(o) {
      const A = Rugby.Athlete, rig = this.rig;
      const al = Object.assign(A.lookFor({ name: o.name, nat: 'FRA', pos: 'FL' }), { african: 0, asian: 0 }, o.look || {});
      const c = rig.shirtCanvas.getContext('2d'), kit = o.kit;
      if (Rugby.Kit) Rugby.Kit.drawShirt(c, { main: kit.main, stripe: kit.hoop, text: '#ffffff' }, kit.pattern || 'band', { name: o.shirt || o.name, num: o.num == null ? 7 : o.num }, { short: o.crest || 'XV' });
      else { c.fillStyle = kit.main; c.fillRect(0, 0, 512, 512); }
      rig.shirtTex.needsUpdate = true;
      rig.setKit({ shorts: kit.shorts || '#1b2238', socks: kit.main, stripe: kit.trim || kit.hoop, boot: '#2a1d14', sole: '#d8d2c4' });
      rig.setLook(al);
      this.look = al;
      this.baseSkin = new THREE.Color(al.skin).convertSRGBToLinear();
      // mouth anchor in the head bone's space, from the eye positions of the rest pose
      this.root.updateMatrixWorld(true); rig.mesh.updateMatrixWorld(true);
      const E = Rugby.ATHLETE.eyes;
      const m = new THREE.Vector3((E[0][0] + E[1][0]) / 2, (E[0][1] + E[1][1]) / 2 - 0.078, (E[0][2] + E[1][2]) / 2 + 0.035);
      const saveQ = rig.bones.map((b) => b.quaternion.clone()), saveP = rig.bones.map((b) => b.position.clone());
      const d = Rugby.ATHLETE;
      rig.bones.forEach((b, i) => { b.position.fromArray(d.rest[i][0]); b.quaternion.fromArray(d.rest[i][1]); });
      rig.group.updateMatrixWorld(true);
      // the lower lip: just under and in front of the mouth centre (where the near rim of the glass rests)
      const lip = m.clone().add(new THREE.Vector3(0, -0.012, 0.009));
      this.mouthAnchor.position.copy(this.head.worldToLocal(m.applyMatrix4(rig.group.matrixWorld)));
      this.lipAnchor.position.copy(this.head.worldToLocal(lip.applyMatrix4(rig.group.matrixWorld)));
      rig.bones.forEach((b, i) => { b.quaternion.copy(saveQ[i]); b.position.copy(saveP[i]); });
      for (const k of ['L', 'R']) this.arm[k].init = false;
    }
    // a full-body clip (celebration) over the idle; null back to idle
    act(name) {
      if (this.anim === (name || 'Idle_Loop')) return;
      this.anim = name || 'Idle_Loop';
      this.rig.play(this.anim, { loop: true, fade: 0.35 });
    }
    // glass pose from a hand pose (world): what the hand holds
    _glassFromHand(glass, hp, hq, outP, outQ) {
      outQ.copy(hq).multiply(this.gripQI);
      return outP.copy(hp).sub(this._gripOff(glass, this._v[13]).applyQuaternion(outQ));
    }
    // outer radius of a glass at height h (world metres)
    _glassR(glass, h) { return (glass.G.rIn(h / glass.s) + glass.G.wall) * glass.s; }
    // the wrist in glass space for a hand on the side `sd` (+1/-1, default the holding side) at height fraction hf.
    // Hand geometry (rest units, see curlHands): the knuckle line is 11.8 cm down the hand from the wrist, the palm skin
    // ~1.6 cm off the bone axis. The palm lies on the side wall just short of the knuckles and the fingers wrap the front
    // wall (curl = 1/(r + finger depth), see _gripCurl): the glass axis sits 10.4 cm down the hand, r + 1.6 cm in from it.
    // The wrist is therefore 10.4 cm behind the glass axis (towards the drinker) — the same offset drives the IK target
    // (glass -> wrist) and _glassFromHand (hand -> glass).
    _gripOff(glass, out, sd, hf) {
      const sc = this.rig.group.scale.x || 1, h = glass.H * (hf == null ? glass.G.grip : hf), r = this._glassR(glass, h);
      return out.set((sd || this.hs) * (r + 0.016 * sc), h, -0.104 * sc);
    }
    // finger curvature (1/m, rest units) that wraps a glass of radius r at the grip height
    _gripCurl(glass, hf) {
      const sc = this.rig.group.scale.x || 1, r = this._glassR(glass, glass.H * (hf == null ? glass.G.grip : hf));
      return 1 / (r / sc + 0.011);
    }
    // s: the visual state (see PintGame3D._updateVis); glass: the one this drinker should hold (or null);
    // restP: where that glass rests on the table
    pose(dt, t, s, glass, restP, tmp) {
      const rig = this.rig, V = this._v, X = tmp.axX || (tmp.axX = new THREE.Vector3(1, 0, 0)), Y = tmp.axY || (tmp.axY = new THREE.Vector3(0, 1, 0)), Z = tmp.axZ || (tmp.axZ = new THREE.Vector3(0, 0, 1));
      this.root.position.y = s.hop * Math.abs(Math.sin(t * 8.5 + this.side)) * 0.07;
      rig.locomote(0, dt);
      rig.update(dt);
      // body: breathe, lean back to drink, slump when beaten, jolt on a hiccup, cough, pant; lean in to reach the table
      const breathe = Math.sin(t * 1.7 + this.side) * 0.012;
      const pant = Math.sin(t * 9) * s.pant;
      // one drink progress for the glass and the head: the glass comes up to the lip first (gk leads), the head tips back
      // as it arrives (hk lags) and the glass tilts with the head, so the mouth never waits open in front of an empty space
      const dr = clamp(s.drink, 0, 1), gk = 1 - (1 - dr) * (1 - dr), hk = dr * dr;
      const back = -(0.04 + 0.13 * (s.tilt || 0) / 1.6) * hk - s.back * 0.08;
      rig.turn('spine_002', X, back * 0.5 + s.slump * 0.3 - s.jolt * 0.1 + pant * 0.02 + s.chest * 0.12 + this.lean * 0.16 + breathe);
      rig.turn('spine_003', X, back * 0.5 + s.slump * 0.22 + s.cough * Math.sin(t * 28) * 0.06 + pant * 0.025 + this.lean * 0.1 - breathe * 0.6);
      rig.turn('spine_003', Z, Math.sin(t * 0.5 + this.side) * 0.015 + s.arms * Math.sin(t * 7) * 0.05);
      const hb = -(0.08 + 0.34 * (s.tilt || 0) / 1.6) * hk;
      rig.turn('neck', X, hb * 0.45 + s.slump * 0.25 - s.arms * 0.2 + s.nod * Math.sin(t * 10) * 0.08 + this.lean * 0.12);
      rig.turn('head', X, hb * 0.55 + s.slump * 0.35 - s.jolt * 0.3 - s.arms * 0.15 + Math.sin(t * 26) * s.cough * 0.06 - s.glou * 0.25 + this.lean * 0.15);
      // look: at the rival (y > 0 turns towards the centre), or at the camera; the torso carries part of the turn
      rig.turn('spine_002', Y, -this.side * 0.10 * s.look * (1 - s.drink));
      rig.turn('head', Y, (-this.side * 0.38 * s.look + this.side * 0.32 * s.cam) * (1 - s.drink) + s.shake * Math.sin(t * 14) * 0.25);
      rig.turn('neck', Y, (-this.side * 0.15 * s.look + this.side * 0.2 * s.cam) * (1 - s.drink));
      // face: blinks, squint, mouth, smile, flushed skin
      this.blinkT -= dt;
      if (this.blinkT < 0) { this.blink = 1; this.blinkT = 2.5 + Math.random() * 3; }
      this.blink = Math.max(0, this.blink - dt * 7);
      const talk = s.talk ? Math.max(0, Math.sin(t * 13) * 0.5 + Math.sin(t * 7.3) * 0.4) * s.talk : 0;
      rig.express({ blink: Math.max(Math.sin(this.blink * Math.PI), s.squint * 0.8), open: clamp(s.mouth * 0.9 + s.gulp * 0.3 + talk * 0.6, 0, 1), smile: clamp(s.smile + s.arms * 0.7, 0, 1) });
      rig.U.uSkin.value.copy(this.baseSkin).lerp(tmp.redCol, s.red * 0.32);
      this.root.updateMatrixWorld(true);
      const rootQ = this.root.getWorldQuaternion(this._q);
      const hold = this.holdK, free = this.freeK, fs = free === 'L' ? 1 : -1, ik = this.ik;
      const chestP = rig.bone.spine_003.getWorldPosition(V[14]);
      const headP = this.head.getWorldPosition(V[15]);
      const hipsP = rig.bone.hips.getWorldPosition(V[16]);
      // the animated hands, before any IK (what the arms go back to)
      for (const k of ['L', 'R']) {
        const a = this.arm[k], hp = rig.bone['hand_' + k].getWorldPosition(this._hp[k === 'L' ? 0 : 1]);
        if (!a.init) { a.p.copy(hp); a.init = true; a.w = 0; }
      }
      // ---- the glass
      if (glass !== this.held) {
        // a new glass (next round, next shot): an old glass still in the hand is set back on its spot, the hand reaches for this one
        if (this.held && this.attached && this.heldRest) this.drop = { g: this.held.g, rest: this.heldRest.clone(), q: this.root.getWorldQuaternion(new THREE.Quaternion()), t: 0 };
        this.held = glass; this.attached = false;
      }
      if (glass) (this.heldRest || (this.heldRest = new THREE.Vector3())).copy(restP);
      if (this.drop) {
        const d = this.drop; d.t = Math.min(1, d.t + dt / 0.22);
        const k = d.t * d.t * (3 - 2 * d.t);
        d.g.position.lerp(d.rest, k); d.g.quaternion.slerp(d.q.setFromEuler(this._e.set(0, this.root.rotation.y, 0)), k);
        d.g.updateMatrixWorld(true);
        if (d.t >= 1) this.drop = null;
      }
      const wantHold = !!glass && s.grip > 0.5 && (s.hold > 0.02 || s.drink > 0.02);
      const yawQ = tmp.q1.setFromEuler(this._e.set(0, this.root.rotation.y, 0));
      const HA = this.arm[hold];
      let holdTarget = null, holdPn = null, holdFd = null, holdW = 0, holdCurl = 8;
      if (glass) {
        const gq = tmp.q3, gp = tmp.v6;
        if (this.attached) {
          // where the drink wants the glass: table -> chest -> mouth (the near rim on the lower lip, tilted with the head)
          const tiltQ = tmp.q2.setFromAxisAngle(tmp.ax.set(1, 0, 0), -(s.tilt || 0) * dr);
          gq.copy(yawQ).multiply(tiltQ);
          const chest = tmp.v1.copy(chestP).add(tmp.v5.set(this.hs * 0.12, -0.17 - s.slump * 0.08, 0.32).applyQuaternion(rootQ)); // glass base at the belly: the rim stays under the chin
          // the lip is read after the spine / neck / head turns above (root.updateMatrixWorld)
          const lip = this.lipAnchor.getWorldPosition(tmp.v2);
          const rimLocal = tmp.v3.set(0, glass.H, -glass.rim).applyQuaternion(gq);
          const drinkP = tmp.v4.copy(lip).sub(rimLocal);
          gp.copy(restP).lerp(chest, clamp(s.hold, 0, 1)).lerp(drinkP, gk);
          if (s.slam) gp.y += s.slam;
          if (s.raise) gp.lerp(tmp.v5.copy(headP).add(tmp.v3.set(this.hs * 0.3, 0.4, 0.15).applyQuaternion(rootQ)), s.raise);
          // never through the table top
          if (gp.y < restP.y) gp.y = restP.y;
          if (!wantHold && gp.distanceTo(restP) < 0.03 && HA.p.distanceTo(this._wristFor(glass, restP, yawQ, V[0])) < 0.02) {
            this.attached = false; // set down: the hand lets go
          }
        } else gq.copy(yawQ);
        if (this.attached || wantHold) {
          // wrist target from the wanted glass pose (on the table while the hand is still reaching)
          const at = this.attached ? gp : restP;
          if (!this.attached) gq.copy(yawQ);
          holdTarget = V[1].copy(this._gripOff(glass, V[2])).applyQuaternion(gq).add(at);
          holdPn = V[3].set(-this.hs, 0, 0).applyQuaternion(gq); holdFd = V[4].set(0, 0, 1).applyQuaternion(gq);
          holdW = 1; holdCurl = this._gripCurl(glass); // fingers wrap the front wall, not splayed beside it
          if (!this.attached && HA.w > 0.97 && HA.p.distanceTo(holdTarget) < 0.012) this.attached = true; // got it
        }
      } else this.attached = false;
      // lean in while the hand works at the table (picking up, setting down)
      const low = glass && (wantHold || this.attached) ? clamp((chestP.y - 0.25 - HA.p.y) / 0.2, 0, 1) : 0;
      this.lean = damp(this.lean, low * 0.9, 6, dt);
      // ---- gestures (free hand; both hands when no glass is held)
      const hands = this.attached || holdTarget ? [[free, fs]] : [['L', 1], ['R', -1]];
      const P = [V[5], V[6]];
      for (const [k, sg] of hands) {
        const a = this.arm[k], hp = this._hp[k === 'L' ? 0 : 1];
        let w = 0, curl = 8;
        const T = V[7].copy(hp), pn = V[8].set(0, 0, 0), fd = V[9].set(0, 0, 0);
        const blend = (pos, pose, cv, wt) => {
          if (wt <= 0.01) return;
          const f = clamp(wt, 0, 1);
          if (w <= 0.01) { pn.copy(pose[0]); fd.copy(pose[1]); } else { pn.lerp(pose[0], f).normalize(); fd.lerp(pose[1], f).normalize(); }
          T.lerp(pos, w <= 0.01 ? 1 : f); curl = lerp(curl, cv, f); w = Math.max(w, f);
        };
        const at = (base, dx, dy, dz) => V[10].copy(base).add(V[11].set(dx, dy, dz).applyQuaternion(rootQ));
        // free hand while the other one has the glass: on the hip (palm on the hip bone, fingers forward and down, elbow
        // out) instead of hanging open by the glass; any gesture below blends over it
        if (k === free && glass && (this.attached || holdTarget)) blend(at(hipsP, sg * 0.175, 0.1, 0.0), handPose(rootQ, -sg, 0.05, -0.1, -sg * 0.15, -0.8, 0.55, P), 11, 1);
        // arms up: fists above the shoulders, punching the air
        blend(at(headP, sg * (0.36 + 0.03 * Math.sin(t * 6 + sg)), 0.3 + Math.sin(t * 9 + sg) * 0.05, 0.08), handPose(rootQ, -sg * 0.35, 0, 1, 0, 1, 0.15, P), 30, s.arms);
        // fist pump in front of the shoulder
        blend(at(chestP, sg * 0.3, 0.38 + Math.max(0, Math.sin(t * 6.4)) * 0.26, 0.22), handPose(rootQ, -sg * 0.4, 0, 1, 0, 1, 0.1, P), 30, s.pump);
        // hand flat on the chest (choking, coughing)
        blend(at(chestP, -sg * 0.0, 0.1, 0.16), handPose(rootQ, 0, -0.1, -1, -sg * 0.7, 0.7, 0, P), 5, s.chest);
        // facepalm: palm over the eyes, fingers up into the hair
        blend(at(headP, sg * 0.02, -0.03, 0.27), handPose(rootQ, sg * 0.15, 0, -1, -sg * 0.2, 1, 0.2, P), 7, s.face);
        // "come on then": an open hand, palm up, held out low beside him (never into the lens)
        blend(at(chestP, sg * 0.26, -0.12, 0.34), handPose(rootQ, 0, 1, 0.15, sg * 0.25, 0, 1, P), 6, s.point);
        // wiping the barrel top: flat hand in a slow oval near his own glass
        blend(V[12].set(this.side * 0.3 + Math.sin(t * 2.3 + this.side) * 0.1, restP.y + 0.035, restP.z - 0.12 + Math.cos(t * 1.8 + this.side) * 0.07), handPose(rootQ, 0, -1, 0, 0, 0, 1, P), 3, s.wipe);
        a.curl = damp(a.curl, curl, 10, dt);
        a.w = damp(a.w, w, 9, dt);
        if (w > 0.01) { a.pn.copy(pn); a.fd.copy(fd); chase(a.p, T, 14, 3.2, dt); } else chase(a.p, hp, 9, 3.2, dt);
        if (a.w > 0.002) {
          // elbows out and low; a raised arm reads with the elbow out to the side
          const hint = V[11].set(sg * 0.85, -0.9 + 0.7 * clamp(s.arms + s.pump, 0, 1), -0.3 + 0.2 * s.chest).applyQuaternion(rootQ);
          ik.solve(k, a.p, hint, a.pn, a.fd, smooth(a.w));
        }
      }
      // ---- the holding arm
      if (holdTarget) {
        HA.w = damp(HA.w, holdW, 10, dt);
        HA.pn.copy(holdPn); HA.fd.copy(holdFd);
        HA.curl = damp(HA.curl, holdCurl, 12, dt);
        // tight on the glass when holding it, a quick capped reach when going for it
        if (this.attached) chase(HA.p, holdTarget, 30, 4.5, dt); else chase(HA.p, holdTarget, 16, 2.6, dt);
        // elbow down and out at the table, up and forward as the glass comes to the mouth
        const hint = V[21].set(this.hs * (0.7 + 0.2 * dr), -1 + 0.75 * dr, -0.35 + 0.45 * dr).applyQuaternion(rootQ);
        ik.snap(hold);
        ik.solve(hold, HA.p, hint, HA.pn, HA.fd, smooth(HA.w));
      } else if (!hands.some((h) => h[0] === hold)) {
        HA.w = damp(HA.w, 0, 9, dt);
        chase(HA.p, this._hp[hold === 'L' ? 0 : 1], 9, 3.2, dt);
        HA.curl = damp(HA.curl, 8, 10, dt);
        if (HA.w > 0.002) ik.solve(hold, HA.p, V[11].set(this.hs * 0.8, -1, -0.3).applyQuaternion(rootQ), HA.pn, HA.fd, smooth(HA.w));
      }
      // ---- the glass follows the hand that holds it, or rests on the table
      let support = 0;
      if (glass) {
        if (this.attached) {
          const hb = rig.bone['hand_' + hold];
          const place = () => {
            hb.updateWorldMatrix(true, false);
            const hp = V[0].setFromMatrixPosition(hb.matrixWorld), hq = hb.getWorldQuaternion(tmp.q2);
            this._glassFromHand(glass, hp, hq, glass.g.position, glass.g.quaternion);
          };
          place();
          const rimL = V[17].set(0, glass.H, -glass.rim);
          const rimAt = (out) => out.copy(rimL).applyQuaternion(glass.g.quaternion).add(glass.g.position);
          if (holdTarget && HA.w > 0.3) {
            // close the loop: the glass the wrist target asks for (wrist HA.p, wanted tilt) v the glass the solved hand
            // holds. A clamped wrist or a short arm moves the rim; nudge the wrist target by the miss and re-solve.
            const want = V[18].copy(rimL).sub(this._gripOff(glass, V[19])).applyQuaternion(tmp.q3).add(HA.p);
            const T = V[19].copy(HA.p);
            for (let it = 0; it < 3; it++) {
              const miss = rimAt(V[20]).sub(want);
              if (miss.lengthSq() < 4e-6) break;
              T.sub(miss);
              ik.restore(hold); ik.solve(hold, T, V[21], HA.pn, HA.fd, smooth(HA.w)); place();
            }
          }
          // at the lip: whatever is left of the gap (arm at full stretch, lag) is closed by the head coming to the glass
          const pull = smooth(clamp((gk - 0.55) / 0.4, 0, 1));
          if (pull > 0.01) {
            this.head.updateWorldMatrix(true, true);
            const neck = rig.bone.neck, np = neck.getWorldPosition(V[18]);
            const a = this.lipAnchor.getWorldPosition(V[19]).sub(np), b = rimAt(V[20]).sub(np);
            if (a.lengthSq() > 1e-6 && b.lengthSq() > 1e-6) {
              const q = tmp.qPull || (tmp.qPull = new THREE.Quaternion()), pq = tmp.qPar || (tmp.qPar = new THREE.Quaternion());
              q.setFromUnitVectors(a.normalize(), b.normalize());
              const ang = 2 * Math.acos(Math.min(1, Math.abs(q.w)));
              const lim = ang > 0.3 ? 0.3 / ang : 1;
              q.slerp(this._q2.identity(), 1 - lim * pull);
              neck.parent.getWorldQuaternion(pq);
              const pqi = tmp.qParI || (tmp.qParI = new THREE.Quaternion());
              neck.quaternion.premultiply(q.premultiply(pqi.copy(pq).invert()).multiply(pq));
              neck.updateMatrixWorld(true);
            }
          }
          if (glass.g.position.y < restP.y) glass.g.position.y = restP.y;
          // the girafe is long and heavy: the free hand steadies its base once it is off the table
          if (glass.type === 'girafe') support = clamp((glass.g.position.y - restP.y) / 0.06, 0, 1) * (1 - clamp(s.chest + s.face + s.point + s.arms + s.pump, 0, 1));
        } else { glass.g.position.copy(restP); glass.g.quaternion.copy(yawQ); }
        glass.g.updateMatrixWorld(true);
      }
      const FA = this.arm[free];
      this.supW = glass ? damp(this.supW || 0, support, 8, dt) : 0;
      let freeCurl = FA.curl;
      if (this.supW > 0.002) {
        // palm on the far side wall just above the base, fingers round the front: the mirror of the holding grip
        const gq = glass.g.quaternion, hf = 0.1;
        const T = V[17].copy(this._gripOff(glass, V[18], -this.hs, hf)).applyQuaternion(gq).add(glass.g.position);
        const pn = V[18].set(this.hs, 0, 0).applyQuaternion(gq), fd = V[19].set(0, 0, 1).applyQuaternion(gq);
        const hint = V[20].set(fs * 0.7, -1, -0.2).applyQuaternion(rootQ);
        ik.solve(free, T, hint, pn, fd, smooth(this.supW));
        freeCurl = lerp(FA.curl, this._gripCurl(glass, hf), this.supW);
      }
      rig.U.uCurl.value.set(free === 'L' ? freeCurl : this.arm.L.curl, free === 'R' ? freeCurl : this.arm.R.curl);
    }
    _wristFor(glass, restP, yawQ, out) { return out.copy(this._gripOff(glass, out)).applyQuaternion(yawQ).add(restP); }
  }

  // regulars at the bar: athletes in club tees with a life of their own — chatting, nursing a pint (and sipping it),
  // leaning on the bar, the barman polishing the counter. They cheer with a fist (or raise their pint), never with stiff arms.
  class BarCrowd {
    constructor(scene, n) {
      this.list = [];
      const A = Rugby.Athlete;
      // x, z, facing, clip, role
      const spots = [[-2.05, -0.98, 0.55, 'Idle_Talking_Loop', 'talk'], [-2.8, -1.24, 1.25, 'Idle_Loop', 'lean'], [2.1, -1.0, -0.55, 'Idle_Loop', 'pint'], [2.85, -1.24, -1.25, 'Idle_Loop', 'lean'],
        [-3.55, 0.15, 1.2, 'Idle_Loop', 'pint'], [3.5, 0.1, -1.25, 'Idle_Talking_Loop', 'talk'], [-1.5, -2.55, 0.1, 'Idle_Loop', 'wipe'], [1.4, -2.6, -0.2, 'Idle_Loop', 'pint']];
      const tees = [['#1b2238', '#E8B64C'], ['#7a1f24', '#F4EFE6'], ['#2b4a3a', '#F4EFE6'], ['#3B6CFF', '#0A0E1A'], ['#5a4a3a', '#E8B64C'], ['#E5484D', '#0A0E1A'], ['#26324a', '#E5484D'], ['#0f3a5a', '#F5D58A']];
      const names = ['Pierrot', 'Momo', 'Nico', 'Fred', 'Loulou', 'Bébert', 'Jojo', 'Toto'];
      const nats = ['FRA', 'FRA', 'FIJ', 'FRA', 'ARG', 'FRA', 'SAM', 'FRA'];
      const hairs = ['#1b1410', '#2a1c14', '#3d2a1c', '#5a3c24', '#7a5634'];
      for (let i = 0; i < Math.min(n, spots.length); i++) {
        const [x, z, ry, clip, role] = spots[i];
        const rig = A.create();
        const c = rig.shirtCanvas.getContext('2d');
        if (Rugby.Kit) Rugby.Kit.drawShirt(c, { main: tees[i][0], stripe: tees[i][1], text: '#fff' }, i % 3 === 0 ? 'hoops' : 'band', { name: names[i], num: 10 + i }, { short: 'XV' });
        rig.shirtTex.needsUpdate = true;
        rig.setKit({ shorts: '#20283c', socks: tees[i][0], stripe: tees[i][1], boot: '#2a1d14', sole: '#cfc8ba' });
        const look = A.lookFor({ name: names[i] + ' du club', nat: nats[i], pos: i % 2 ? 'PR' : 'WG' });
        // natural hair colours only, and no wig-like afro on the regulars
        look.hair = hairs[(i * 3) % hairs.length]; if ((look.style === 'afro' && nats[i] === 'FRA') || look.style === 'cap') look.style = 'short'; // no scrum caps at the bar
        rig.setLook(look);
        rig.mesh.castShadow = i < 4;
        rig.group.position.set(x, 0, z); rig.group.rotation.y = ry;
        scene.add(rig.group);
        rig.play(clip, { loop: true, fade: 0.0001, at: Math.random() * 3 });
        curlHands(rig);
        const m = { rig, role, ik: new ArmIK(rig), ph: Math.random() * 6, cheer: 0, ry, side: i % 2 ? -1 : 1,
          arm: { L: { p: new THREE.Vector3(), w: 0, curl: 8, init: false }, R: { p: new THREE.Vector3(), w: 0, curl: 8, init: false } },
          fan: i === 0 || i === 2 || i === 5, sipT: 2 + Math.random() * 6, sip: 0, level: 0.4 + Math.random() * 0.5,
          tA: new THREE.Vector3(), tB: new THREE.Vector3(), tC: new THREE.Vector3(), yq: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), gqT: new THREE.Quaternion() };
        // the pint sits in the right hand (the left for the odd ones); a regular holds it at the belly, forearm level
        if (role === 'pint') { m.glass = new Glass(scene, i === 4 ? 'demi' : 'pinte'); m.hand = m.side > 0 ? 'R' : 'L'; m.glass.glass.castShadow = false; }
        // leaning: the forearm nearest the bar rests on the counter
        if (role === 'lean') m.hand = ry > 0 ? 'L' : 'R';
        this.list.push(m);
      }
      this._v = Array.from({ length: 12 }, () => new THREE.Vector3());
      this._q = new THREE.Quaternion(); this._q2 = new THREE.Quaternion();
      this._P = [new THREE.Vector3(), new THREE.Vector3()];
      this.gripQI = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0))).invert();
    }
    // excite 0..1 (a big moment), chant: singing along
    update(dt, t, excite, chant) {
      const V = this._v, X = V[11].set(1, 0, 0);
      for (const c of this.list) {
        const rig = c.rig;
        c.cheer = Math.max(excite, c.cheer - dt * 0.5);
        // the loud ones sing along with every chant; the others only rise for the big moments
        const hype = Math.max(c.cheer > 0.6 && c.role !== 'wipe' ? 1 : 0, chant && c.fan ? 1 : 0);
        c.hype = damp(c.hype || 0, hype, 4, dt);
        rig.update(dt);
        // a bounce on the chant, head up to the room
        rig.group.position.y = c.hype * Math.max(0, Math.sin(t * Math.PI * 2.2 + c.ph)) * 0.035;
        rig.turn('spine_002', X, -0.04 * c.hype + Math.sin(t * 1.5 + c.ph) * 0.01);
        rig.turn('head', X, -0.22 * c.hype);
        rig.group.updateMatrixWorld(true);
        const q = rig.group.getWorldQuaternion(this._q);
        const chestP = rig.bone.spine_003.getWorldPosition(V[0]), headP = rig.bone.head.getWorldPosition(V[1]);
        // sipping (pint holders)
        if (c.glass) {
          c.sipT -= dt;
          if (c.sipT < 0 && c.hype < 0.2) { c.sip = 1.6; c.sipT = 7 + Math.random() * 7; }
          c.sip = Math.max(0, c.sip - dt);
          c.sipK = damp(c.sipK || 0, c.sip > 0.25 ? 1 : 0, 5, dt);
          if (c.sip > 0) c.level = Math.max(0.05, c.level - dt * 0.012);
          rig.turn('head', X, -0.25 * c.sipK);
        }
        for (const k of ['L', 'R']) {
          const a = c.arm[k], sg = k === 'L' ? 1 : -1, hp = rig.bone['hand_' + k].getWorldPosition(V[2]);
          if (!a.init) { a.p.copy(hp); a.init = true; }
          let T = null, pn = null, fd = null, curl = 8, hint = V[3].set(sg * 0.8, -1, -0.3), lim = 2.4;
          const body = (dx, dy, dz, base) => V[4].copy(base).add(V[5].set(dx, dy, dz).applyQuaternion(q));
          if (c.glass && k === c.hand) {
            // the pint: held at the belly, up to the mouth for a sip, raised high on a cheer
            const gq = c.gqT.setFromAxisAngle(X, -1.05 * c.sipK).premultiply(c.yq);
            const rest = c.tA.copy(body(sg * 0.12, -0.3, 0.3, chestP));
            const mouth = c.tB.copy(body(0, -0.12, 0.09, headP)).sub(V[7].set(0, c.glass.H, -c.glass.rim).applyQuaternion(gq));
            // on the chant the pint goes up and down with the beat ("santé !"), on a big moment it stays up
            const beat = chant ? 0.55 + 0.45 * Math.sin(t * Math.PI * 2.2 + c.ph) : 1;
            const toast = c.tC.copy(body(sg * 0.28, 0.1 + 0.22 * beat, 0.18, headP));
            const gp = V[8].copy(rest).lerp(mouth, c.sipK).lerp(toast, c.hype * (chant ? 0.85 : 1));
            const h = c.glass.H * c.glass.G.grip, r = (c.glass.G.rIn(h / c.glass.s) + c.glass.G.wall) * c.glass.s;
            const off = V[9].set(sg * (r + 0.017), h, -0.04).applyQuaternion(gq);
            T = V[10].copy(gp).add(off);
            pn = this._P[0].set(-sg, 0, 0).applyQuaternion(gq); fd = this._P[1].set(0, 0, 1).applyQuaternion(gq);
            curl = 1 / (c.glass.rim * 0.9 + 0.012); hint.set(sg * 0.8, -1 + 0.6 * c.sipK + 0.4 * c.hype, -0.35 + 0.4 * c.sipK); lim = 4;
          } else if (c.role === 'lean' && k === c.hand) {
            // forearm along the counter: the hand flat on the bar top in front of the shoulder
            // The hand is placed ON the bar top, behind the front edge (z -1.43), so the near-straight arm passes
            // above the edge instead of the forearm sinking through the counter front.
            const sh = c.ik.shoulder(k, V[6]);
            T = body(0, 0, 0.1, sh); T.y = 1.125; T.z = -1.66;
            pn = this._P[0].set(0, -1, 0); fd = this._P[1].set(0, 0, -1); curl = 6; hint.set(sg * 0.9, -0.35, 0);
            rig.turn('spine_002', V[7].set(0, 0, 1), -sg * 0.05);
          } else if (c.role === 'wipe' && k === 'R') {
            // the barman polishes the counter in slow circles
            T = body(Math.sin(t * 2.1 + c.ph) * 0.12 - 0.12, 0, 0.42 + Math.cos(t * 2.1 + c.ph) * 0.06, chestP); T.y = 1.13;
            pn = this._P[0].set(0, -1, 0); fd = this._P[1].set(0.3, 0, 1).normalize().applyQuaternion(q); curl = 4; hint.set(-0.6, -1, -0.2);
          }
          // cheering: the free hand goes up in a fist (pumping on the chant)
          if (c.hype > 0.02 && !T && (c.side > 0 ? k === 'L' : k === 'R')) {
            const pump = chant ? Math.max(0, Math.sin(t * Math.PI * 2.2 + c.ph)) * 0.16 : 0;
            T = body(sg * 0.3, 0.12 + pump, 0.12, headP);
            pn = this._P[0].set(-sg * 0.3, 0, 1).normalize().applyQuaternion(q); fd = this._P[1].set(0, 1, 0.15).normalize().applyQuaternion(q); curl = 30; hint.set(sg * 0.9, -0.2, -0.3);
            a.cheerW = c.hype;
          } else a.cheerW = 0;
          const want = T ? (a.cheerW ? a.cheerW : 1) : 0;
          a.w = damp(a.w, want, 7, dt);
          a.curl = damp(a.curl, curl, 8, dt);
          if (T) chase(a.p, T, 12, lim, dt); else chase(a.p, hp, 8, 2.4, dt);
          if (a.w > 0.002) c.ik.solve(k, a.p, hint.applyQuaternion(q), pn || a.pn, fd || a.fd, smooth(a.w));
          if (pn) { a.pn = a.pn || new THREE.Vector3(); a.fd = a.fd || new THREE.Vector3(); a.pn.copy(pn); a.fd.copy(fd); }
        }
        rig.U.uCurl.value.set(c.arm.L.curl, c.arm.R.curl);
        if (c.glass) {
          const hb = rig.bone['hand_' + c.hand];
          hb.updateWorldMatrix(true, false);
          const hq = hb.getWorldQuaternion(this._q2), gq = c.glass.g.quaternion.copy(hq).multiply(this.gripQI);
          const h = c.glass.H * c.glass.G.grip, r = (c.glass.G.rIn(h / c.glass.s) + c.glass.G.wall) * c.glass.s;
          const sg = c.hand === 'L' ? 1 : -1;
          c.glass.g.position.setFromMatrixPosition(hb.matrixWorld).sub(V[9].set(sg * (r + 0.017), h, -0.04).applyQuaternion(gq));
          c.glass.update(dt, c.level, 0.4, 0, null, 0);
        }
      }
    }
  }

  // ------------------------------------------------------------------ post-processing: bloom + a warm film grade
  const POST_OK = () => !!(THREE.EffectComposer && THREE.RenderPass && THREE.ShaderPass && THREE.UnrealBloomPass);
  const PUB_GRADE = {
    uniforms: {
      tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 },
      uSat: { value: 1.08 }, uCon: { value: 1.05 }, uVig: { value: 0.42 }, uCA: { value: 0.8 }, uGrain: { value: 0.022 },
      uLow: { value: new THREE.Vector3(0.94, 0.98, 1.06) }, uHigh: { value: new THREE.Vector3(1.05, 1.0, 0.93) }, uFlash: { value: 0 }, uFocus: { value: 0 },
    },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uTime, uSat, uCon, uVig, uCA, uGrain, uFlash, uFocus; uniform vec3 uLow, uHigh;',
      'varying vec2 vUv;',
      'vec3 toSRGB(vec3 c) { c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }',
      'float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
      'void main() {',
      '  vec2 d = vUv - 0.5; float r2 = dot(d, d);',
      '  vec2 off = d * r2 * uCA * 8.0 / uRes.x;',
      '  vec3 c = vec3(texture2D(tDiffuse, vUv - off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv + off).b);',
      // soft focus at the frame edges (a cheap depth-of-field for the close-ups)
      '  if (uFocus > 0.0) { float k = smoothstep(0.08, 0.32, r2) * uFocus; vec2 px = 1.0 / uRes; vec3 b = vec3(0.0);',
      '    for (int i = 0; i < 8; i++) { float a = float(i) * 0.785398; b += texture2D(tDiffuse, vUv + vec2(cos(a), sin(a)) * px * 6.0 * k).rgb; }',
      '    c = mix(c, b / 8.0, k); }',
      '  c = toSRGB(c);',
      '  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));',
      '  c = mix(vec3(l), c, uSat);',
      '  c = (c - 0.5) * uCon + 0.5;',
      '  c *= mix(uLow, uHigh, smoothstep(0.15, 0.85, l));',
      '  vec2 dv = d * vec2(uRes.x / uRes.y, 1.0) * 0.8;',
      '  c *= mix(1.0, smoothstep(1.08, 0.2, length(dv)), uVig);',
      '  c += vec3(1.0, 0.86, 0.6) * uFlash;',
      '  c += (hash(vUv * uRes + fract(uTime * 7.31) * 91.7) - 0.5) * uGrain;',
      '  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);',
      '}',
    ].join('\n'),
  };

  // ------------------------------------------------------------------ game
  const LEVEL_FR = Rugby.PINT.LEVEL_FR;
  const DRINK_ICON = { demi: 'Demi', pinte: 'Pinte', girafe: 'Girafe', shots: 'Shots' };
  const CD = 2.25; // "3, 2, 1" before BOIS !
  const P0_LOOK = { skin: '#e2ae8a', hair: '#24170f', style: 'short', beard: 'clean', heavy: 0.25, height: 1.0, iris: '#4f78a8', face: 0.3 };
  const P1_DUO_LOOK = { skin: '#c99872', hair: '#3a2416', style: 'buzz', beard: 'full', heavy: 0.6, height: 1.0, iris: '#5b3a20', face: 0.6 };
  const COMBO_CALL = ['', 'EN RYTHME !', 'ÇA DESCEND !', 'MACHINE !'];
  const tr = (f, e, v) => (Rugby.I18n ? Rugby.I18n.tr(f, e, v) : f), PB = (s) => (Rugby.I18n ? Rugby.I18n.p(s) : s);

  class PintGame3D {
    constructor(container, opts) {
      opts = opts || {};
      const PINT = this.PINT = Rugby.PINT;
      this.container = container;
      this.mode = opts.mode === 'duo' ? 'duo' : 'cpu';
      this.duo = this.mode === 'duo';
      this.online = !!opts.online;   // online duel (src/online.js): each player drinks with SPACE on their own computer
      this.level = PINT.DIFF[opts.difficulty] ? opts.difficulty : 'normal';
      this.colors = ['#3B6CFF', '#E5484D'];
      this.names = (opts.names || (this.duo ? [PB('Joueur 1'), PB('Joueur 2')] : [PB('Toi'), 'Jean-Mi'])).map((n) => String(n));
      this.audio = opts.audio || null;
      this.onFinish = opts.onFinish || null;
      this.onQuit = opts.onQuit || null;
      this.dead = false;
      this.touch = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
      this.seed = (Math.random() * 1e9) >>> 0;
      // career progress (Rugby.Save, key "pint")
      this.prog = this._loadProg();
      // the menu screen (src/pintui.js) picks the opponent / format and owns the ladder: external = no in-game lobby
      this.external = !!opts.external;
      const ri = PINT.REGULARS.findIndex((r) => r.id === opts.opponent);
      this.regIdx = ri >= 0 && PINT.isUnlocked(this.prog, ri) ? ri : PINT.currentIdx(this.prog);
      const fk = Object.keys(PINT.FORMATS);
      this.formatIdx = Math.max(0, fk.indexOf(opts.format));
      // a beaten regular can be challenged on any format ("à la carte"); otherwise he picks the drinks
      this.formatKey = !this.duo && PINT.FORMATS[opts.format] && PINT.isBeaten(this.prog, this.reg.id) ? opts.format : null;
      this.match = new Rugby.PintMatch(this._format());
      this.sim = this._newSim();
      this.phase = 'lobby'; this.phaseT = 0; this.time = 0; this.vt = 1;
      this.pending = [0, 0];
      this.shake = 0; this.excite = 0; this.chant = null; this.chantCool = 0; this.flash = 0;
      this.dropList = []; this.confList = [];
      this.finished = false;
      this.vis = [this._mkVis(), this._mkVis()];
      this.shotAnim = [null, null];
      this.roundStats = [];

      this._initView(container);

      // HUD
      const keys = (this.online ? ['ESPACE', 'ESPACE'] : this.duo ? (this.touch ? ['TOUCHE GAUCHE', 'TOUCHE DROITE'] : ['ESPACE', 'ENTRÉE']) : [this.touch ? 'TAPE L\'ÉCRAN' : 'ESPACE', '']).map(PB);
      this.hud = new Rugby.PintHUD(container, { tune: PINT.TUNE, keys, colors: this.colors });
      if (this.touch) { this.hud.root.classList.add('pq-touch'); this.hud.el.x.textContent = PB('✕ QUITTER'); }
      this.hud.el.x.addEventListener('click', (e) => { e.stopPropagation(); this._back(); });
      this.hud.panelEl.addEventListener('click', (e) => this._panelClick(e));
      this._setPlates();
      if (this.external) this._startMatch(); else this._showLobby();

      this._onKey = (e) => this._keydown(e);
      this._onPtr = (e) => this._pointer(e);
      this._onResize = () => this._resize();
      window.addEventListener('keydown', this._onKey, true);
      window.addEventListener('resize', this._onResize);
      container.addEventListener('pointerdown', this._onPtr);
      this._resize();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (!this.dead && this.pub) this.pub.drawNeon(true); });

      this._last = 0;
      this._loop = (ts) => {
        if (this.dead) return;
        this.raf = requestAnimationFrame(this._loop);
        const dt = this._last ? Math.min(0.05, (ts - this._last) / 1000) : 0;
        this._last = ts;
        if (!this.frozen) { this.step(dt); this.render(); }
      };
      this.raf = requestAnimationFrame(this._loop);

      // debug hook (freezes the live loop once used, so stepping is deterministic): advance even when rAF is throttled
      const self = this;
      root.__pint = {
        game: self,
        step(sec, presses) {
          self.frozen = true; self.hud.root.classList.add('noanim');
          const n = Math.max(1, Math.round(sec * 60)), pr = presses || [0, 0];
          const acc = [0, 0];
          for (let k = 0; k < n; k++) {
            for (let i = 0; i < 2; i++) { const want = Math.round(pr[i] * (k + 1) / n); while (acc[i] < want) { self._press(i); acc[i]++; } }
            self.step(1 / 60);
            if (k < n - 1 && !self.ctx) self.render(true); // 3D: pose every frame (the hands chase their targets), draw the last one
          }
          self.render();
          return { phase: self.phase, level: self.sim.p.map((p) => +p.level.toFixed(3)), breath: self.sim.p.map((p) => +p.breath.toFixed(2)), combo: self.sim.p.map((p) => p.combo), score: self.match.score.slice(), round: self.match.round, t: +self.sim.t.toFixed(2) };
        },
        press(i) { self.frozen = true; self._press(i == null ? 0 : i); },
        key(code) { self.frozen = true; self._keydown({ code, preventDefault() {}, repeat: false }); },
        resume() { self.frozen = false; },
        cam(x, y, z, lx, ly, lz) { self.debugCam = x == null ? null : [x, y, z, lx, ly, lz]; if (self.camera) self._camera(0); self.render(); },
      };
    }

    // ---------------------------------------------------------------- view (three.js); PintGameFlat swaps it for a canvas
    _initView(container) {
      const gl = this.gl = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
      gl.setPixelRatio(Math.min(this.touch ? 1.5 : 2, window.devicePixelRatio || 1));
      gl.outputEncoding = THREE.sRGBEncoding;
      gl.toneMapping = THREE.ACESFilmicToneMapping;
      gl.toneMappingExposure = 1.05;
      gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap;
      gl.localClippingEnabled = true;
      gl.physicallyCorrectLights = false;
      const cv = this.canvas = gl.domElement;
      cv.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;display:block;touch-action:none;user-select:none;-webkit-user-select:none;';
      container.appendChild(cv);

      const scene = this.scene = new THREE.Scene();
      scene.background = new THREE.Color(0x120a06);
      scene.fog = new THREE.Fog(0x1a0e07, 7, 15);
      this.camera = new THREE.PerspectiveCamera(32, 1, 0.05, 40);
      this._buildEnv();
      this.realistic = !!(Rugby.Athlete && Rugby.Athlete.available() && Rugby.Athlete.isReady && Rugby.Athlete.isReady());
      this.pub = new Pub(scene, gl, this.colors, { patrons: !this.realistic });
      if (this.realistic) {
        this.drinkers = [new AthleteDrinker(scene, -1, 0), new AthleteDrinker(scene, 1, 1)];
        this.crowd = new BarCrowd(scene, this.touch ? 4 : 8);
      } else {
        const kits = [0, 1].map((i) => ({ main: this.colors[i], hoop: i ? '#141414' : '#14285a', trim: '#ffffff' }));
        this.drinkers = [new Drinker(scene, LOOKS[0], kits[0], -1), new Drinker(scene, LOOKS[1], kits[1], 1)];
      }
      const place = [[-0.52, -0.36, 0.55], [0.52, -0.36, -0.55]];
      this.drinkers.forEach((d, i) => { d.root.position.set(place[i][0], 0, place[i][1]); d.root.rotation.y = place[i][2]; });
      this._identities();
      // glassware: one of each per drinker, five shots each
      this.glassSets = [0, 1].map(() => ({ demi: new Glass(scene, 'demi'), pinte: new Glass(scene, 'pinte'), girafe: new Glass(scene, 'girafe'), shots: [0, 1, 2, 3, 4].map(() => new Glass(scene, 'shot')) }));
      // each glass rests on the drinker's side of the barrel, within reach of his holding hand (on its mat)
      this.tableP = [new THREE.Vector3(-0.2, this.pub.tableY, -0.1), new THREE.Vector3(0.2, this.pub.tableY, -0.1)];
      // the five shots in an arc on his side of the top, first one nearest the camera
      this.shotSlots = [0, 1].map((i) => [0, 1, 2, 3, 4].map((k) => { const a = (i ? -0.5 : -Math.PI + 0.5) + (i ? -1 : 1) * (k - 2) * 0.24; return new THREE.Vector3(Math.cos(a) * 0.29, this.pub.tableY, Math.sin(a) * 0.29); }));
      this._buildParticles();
      // hex colours were authored in sRGB: convert material colours to linear once (textures are already decoded)
      const seen = new Set();
      scene.traverse((o) => {
        for (const m of [].concat(o.material || [])) {
          if (seen.has(m) || (m.userData && m.userData.U)) continue; seen.add(m);
          if (m.color) m.color.convertSRGBToLinear();
          if (m.emissive) m.emissive.convertSRGBToLinear();
        }
      });
      for (const c of this.confCols) c.convertSRGBToLinear();
      this.tmp = {
        v1: new THREE.Vector3(), v2: new THREE.Vector3(), v3: new THREE.Vector3(), v4: new THREE.Vector3(), v5: new THREE.Vector3(), v6: new THREE.Vector3(),
        v7: new THREE.Vector3(), v8: new THREE.Vector3(), v9: new THREE.Vector3(), v10: new THREE.Vector3(),
        d1: new THREE.Vector3(), d2: new THREE.Vector3(), d3: new THREE.Vector3(), d4: new THREE.Vector3(), d5: new THREE.Vector3(), d6: new THREE.Vector3(),
        q1: new THREE.Quaternion(), q2: new THREE.Quaternion(), q3: new THREE.Quaternion(), e: new THREE.Euler(), ax: new THREE.Vector3(),
        m: new THREE.Matrix4(), down: new THREE.Vector3(0, -1, 0), redCol: new THREE.Color('#d2402a').convertSRGBToLinear(),
      };
      this.camPos = new THREE.Vector3(0, 2.0, 8); this.camLook = new THREE.Vector3(0, 1.4, -0.6); this.camInit = false; this.fovK = 1;
      this._buildPost();
    }
    // ---------------------------------------------------------------- career data
    _loadProg() { const S = Rugby.Save; return this.PINT.loadProg(S && S.data && S.data.pint); }
    _saveProg() { const S = Rugby.Save; if (S && S.set) try { S.set('pint', this.prog); } catch (e) { /* ignore */ } }
    _beaten(id) { return this.PINT.isBeaten(this.prog, id); }
    _unlocked(i) { return this.PINT.isUnlocked(this.prog, i); }
    get reg() { return this.PINT.REGULARS[this.regIdx]; }
    _format() { const F = this.PINT.FORMATS; return this.duo ? F[Object.keys(F)[this.formatIdx]].drinks : this.formatKey ? F[this.formatKey].drinks : this.reg.format; }
    _newSim() {
      const P = this.PINT, reg = this.reg;
      return new Rugby.PintSim({ mode: this.mode, seed: (this.seed = (this.seed * 1103515245 + 12345) >>> 0), drink: this.match.def.key, countdown: CD,
        bots: [null, this.duo ? null : P.regularBot(reg, this.level)], traits: [null, this.duo ? null : reg.trait || null] });
    }
    _identities() {
      const reg = this.reg;
      const p0 = { name: this.names[0], shirt: this.duo ? 'J1' : 'Toi', look: P0_LOOK, kit: { main: '#3B6CFF', hoop: '#F4EFE6', trim: '#F4EFE6', pattern: 'band' }, num: 7, crest: '7S' };
      const p1 = this.duo ? { name: this.names[1], shirt: 'J2', look: P1_DUO_LOOK, kit: { main: '#E5484D', hoop: '#0A0E1A', trim: '#F4EFE6', pattern: 'hoops' }, num: 8, crest: '7S' }
        : { name: reg.name, shirt: reg.name, look: reg.look, kit: reg.kit, num: reg.num, crest: 'XV' };
      if (this.realistic) { this.drinkers[0].setIdentity(p0); this.drinkers[1].setIdentity(p1); }
      this.idents = [p0, p1];
    }
    _setPlates() {
      const reg = this.reg;
      this.hud.setPlayers([
        { name: this.names[0], nick: PB(this.duo ? (this.touch ? 'Moitié gauche' : 'Touche Espace') : 'Ailier · n°7'), color: this.colors[0] },
        { name: this.duo ? this.names[1] : reg.name, nick: this.duo ? PB(this.touch ? 'Moitié droite' : 'Touche Entrée') : reg.nick, color: this.colors[1] },
      ]);
    }
    _mkVis() {
      return { hold: 0, drink: 0, tilt: 0, back: 0, slump: 0, jolt: 0, cough: 0, red: 0, mouth: 0, smile: 0, arms: 0, grip: 1, gulp: 0, look: 1, cam: 0, squint: 0, pant: 0,
        slam: 0, raise: 0, chest: 0, face: 0, point: 0, pump: 0, hop: 0, nod: 0, shake: 0, glou: 0, talk: 0, wipe: 0, foam: 0.6, level: 1, slammed: false, agitate: 0, air: null, rumble: 0, sloshT: 0,
        microT: 1 + Math.random() * 2, microAct: null };
    }
    _buildEnv() {
      // a warm, dim "room" for reflections on glass, brass and bottles
      const env = new THREE.Scene();
      env.background = new THREE.Color(0x2a1608);
      const box = new THREE.Mesh(new THREE.BoxGeometry(10, 5, 10), new THREE.MeshBasicMaterial({ color: 0x3a2010, side: THREE.BackSide }));
      env.add(box);
      const lamp = (x, y, z, w, h, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m); };
      lamp(0, 2.4, 0, 3, 1, 0xffd9a0);
      lamp(-3, 1.5, -4.5, 1.2, 0.6, 0xffb070);
      lamp(3, 1.5, -4.5, 1.2, 0.6, 0xffb070);
      lamp(0, 1.4, -4.9, 2.5, 0.5, 0xff4d7a);
      lamp(4.9, 1, 1, 1.5, 2, 0x8fb0ff);
      lamp(-4.9, 1.2, 2, 2, 1.5, 0xffc080);
      lamp(0, 0.5, 4.9, 4, 1.5, 0x704020);
      const pm = new THREE.PMREMGenerator(this.gl);
      this.envTex = pm.fromScene(env, 0.04).texture;
      this.scene.environment = this.envTex;
      pm.dispose();
    }
    _buildPost() {
      this.post = null;
      if (!POST_OK() || /[?&]nopost\b/.test(root.location.search || '')) return;
      try {
        const gl = this.gl, gl2 = gl.capabilities.isWebGL2;
        const o = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, stencilBuffer: false };
        let rt;
        if (gl2 && THREE.WebGLMultisampleRenderTarget) { rt = new THREE.WebGLMultisampleRenderTarget(16, 16, o); rt.samples = this.touch ? 2 : 4; }
        else rt = new THREE.WebGLRenderTarget(16, 16, o);
        const comp = new THREE.EffectComposer(gl, rt);
        comp.addPass(new THREE.RenderPass(this.scene, this.camera));
        const bloom = new THREE.UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.65, 0.78);
        comp.addPass(bloom);
        const grade = new THREE.ShaderPass(PUB_GRADE);
        comp.addPass(grade);
        if (!gl2 && THREE.FXAAShader) comp.addPass(new THREE.ShaderPass(THREE.FXAAShader));
        this.post = { comp, bloom, grade };
      } catch (e) { if (root.console) console.warn('pint: post-processing off', e); this.post = null; }
    }
    _buildParticles() {
      // beer drops / foam flecks
      const N = 220;
      this.drops = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshStandardMaterial({ color: 0xf0b040, emissive: 0x5a2a00, emissiveIntensity: 0.5, roughness: 0.15, transparent: true, opacity: 0.9 }), N);
      this.drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.drops.count = 0; this.drops.frustumCulled = false;
      this.scene.add(this.drops);
      this.foams = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshStandardMaterial({ color: 0xfff4dc, emissive: 0x403020, emissiveIntensity: 0.4, roughness: 0.9 }), N);
      this.foams.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.foams.count = 0; this.foams.frustumCulled = false;
      this.scene.add(this.foams);
      // confetti
      const C = 360;
      this.conf = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.03, 0.018), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.6 }), C);
      this.conf.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.conf.count = 0; this.conf.frustumCulled = false;
      this.scene.add(this.conf);
      this.confCols = ['#3B6CFF', '#F4EFE6', '#E5484D', '#E8B64C', '#F5D58A', '#E8B64C'].map((c) => new THREE.Color(c));
      this._m4 = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._s = new THREE.Vector3(); this._p = new THREE.Vector3();
    }

    destroy() {
      if (this.dead) return;
      this.dead = true;
      if (this.raf) cancelAnimationFrame(this.raf);
      window.removeEventListener('keydown', this._onKey, true);
      window.removeEventListener('resize', this._onResize);
      this.container.removeEventListener('pointerdown', this._onPtr);
      if (root.__pint && root.__pint.game === this) root.__pint = null;
      this._destroyView();
      this.hud.destroy();
    }
    _destroyView() {
      try {
        this.scene.traverse((o) => {
          if (o.geometry && !o.isSkinnedMesh) o.geometry.dispose();
          if (o.material) for (const m of [].concat(o.material)) { for (const k in m) if (m[k] && m[k].isTexture && k !== 'envMap') m[k].dispose(); m.dispose(); }
        });
        if (this.envTex) this.envTex.dispose();
        if (this.post) { this.post.comp.renderTarget1.dispose(); this.post.comp.renderTarget2.dispose(); }
        this.gl.dispose();
        if (this.gl.forceContextLoss) this.gl.forceContextLoss();
      } catch (e) { /* ignore */ }
      if (this.canvas && this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
    }
    _snd(type) { try { if (this.audio && this.audio.play) this.audio.play(type); } catch (e) { /* ignore */ } }

    // ---------------------------------------------------------------- input
    _keydown(e) {
      if (this.dead) return;
      const c = e.code, ph = this.phase;
      if (c === 'Escape') { e.preventDefault(); if (e.stopPropagation) e.stopPropagation(); this._back(); return; } // not to ui.js too
      if (ph === 'lobby') {
        const n = this.duo ? Object.keys(this.PINT.FORMATS).length : this.PINT.REGULARS.length;
        const mv = { ArrowLeft: -1, ArrowUp: this.duo ? -2 : -2, ArrowRight: 1, ArrowDown: 2, KeyA: -1, KeyD: 1, KeyQ: -1, KeyW: -2, KeyS: 2 }[c];
        if (mv) { e.preventDefault(); this._select(clamp((this.duo ? this.formatIdx : this.regIdx) + mv, 0, n - 1)); return; }
      }
      if (c !== 'Space' && c !== 'Enter' && c !== 'NumpadEnter') return;
      e.preventDefault();
      if (e.repeat) return;
      if (c === 'Space') this._press(0);
      else this._press(this.duo ? 1 : 0, true);
    }
    _pointer(e) {
      if (this.dead) return;
      if (e.target && e.target.closest && (e.target.closest('.pq-panel') || e.target.closest('.pq-btn'))) return;
      e.preventDefault();
      const r = this.container.getBoundingClientRect();
      this._press(this.duo ? (e.clientX - r.left < r.width / 2 ? 0 : 1) : 0);
    }
    _panelClick(e) {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      e.stopPropagation();
      const a = b.dataset.act, v = b.dataset.v != null ? +b.dataset.v : null;
      if (a === 'pick') { if (v === (this.duo ? this.formatIdx : this.regIdx)) this._press(0); else this._select(v); }
      else if (a === 'go') this._press(0);
      else if (a === 'lobby') this._toLobby();
      else if (a === 'next') { this._select(Math.min(this.regIdx + 1, this.PINT.REGULARS.length - 1)); this._startMatch(); }
      else if (a === 'again') this._startMatch();
      else if (a === 'quit') this._back(true);
    }
    _back(quit) {
      if (quit || this.phase === 'lobby' || this.external) { if (this.onQuit) this.onQuit(); return; }
      this._toLobby();
    }
    _press(i, enter) {
      const ph = this.phase;
      if (ph === 'lobby') {
        if (this.duo || this._unlocked(this.regIdx)) this._startMatch();
        else this.hud.call(1, 'VERROUILLÉ', 'red', 1.1);
        return;
      }
      if (ph === 'versus') { if (this.phaseT > 0.4) this._ready(); return; }
      if (ph === 'ready') { if (this.phaseT > 0.35) this._countdown(); return; }
      if (ph === 'roundEnd') { if (this.phaseT > 1.2) this._nextRound(); return; }
      if (ph === 'matchEnd') {
        if (this.phaseT < 1.6) return;
        if (enter) { this._toLobby(); return; }
        const next = !this.duo && this.match.winner === 0 && this.regIdx + 1 < this.PINT.REGULARS.length && this._unlocked(this.regIdx + 1);
        if (next && this.lastFirstWin) { this._select(this.regIdx + 1); }
        this._startMatch();
        return;
      }
      if ((ph === 'countdown' || ph === 'drinking') && i >= 0) this.pending[i]++;
    }

    // ---------------------------------------------------------------- flow
    _setPhase(p) { this.phase = p; this.phaseT = 0; if (p !== 'matchEnd' && this.hud) this.hud.root.classList.remove('ended'); }
    _select(idx) {
      if (this.duo) { this.formatIdx = idx; this.match = new Rugby.PintMatch(this._format()); this._showLobby(); return; }
      if (idx === this.regIdx && this.phase !== 'lobby') return;
      const changed = idx !== this.regIdx;
      this.regIdx = idx;
      this.match = new Rugby.PintMatch(this._format());
      if (changed) { this.formatKey = null; this._identities(); this._setPlates(); this.flash = 0.35; this.vis[1].talk = 1; this.talkT = 0; }
      if (this.phase === 'lobby') {
        this._showLobby();
        if (changed) this.hud.bubble(1, this._unlocked(idx) ? this.reg.taunt : '…', 'talk', 3.2);
      }
    }
    _toLobby() {
      if (this.external) { if (this.onQuit) this.onQuit(); return; }
      this.match = new Rugby.PintMatch(this._format());
      this.sim = this._newSim();
      this.finished = false; this.chant = null; this.hud.chant(null);
      this.confList.length = 0; this.dropList.length = 0;
      this.vis = [this._mkVis(), this._mkVis()];
      this._setPhase('lobby');
      this._showLobby();
    }
    _startMatch() {
      this.match = new Rugby.PintMatch(this._format());
      this.finished = false; this.roundStats = [];
      this.confList.length = 0;
      this._setPlates();
      if (this.duo) { this._ready(); return; }
      this._setPhase('versus');
      this.vis[1].talk = 1;
      this.hud.bubble(1, this.reg.taunt, 'talk', 3.4);
      this.hud.calm = true; this.hud.menu = false;
      this._showVersus();
      this._scoreboard();
    }
    _ready() {
      this._setPhase('ready');
      this.sim = this._newSim();
      this.pending = [0, 0];
      this.vis = [this._mkVis(), this._mkVis()];
      this.shotAnim = [null, null];
      this.dropList.length = 0;
      this.chant = null; this.hud.chant(null);
      this.hud.calm = false; this.hud.menu = false;
      this.hud.setRound({ idx: this.match.round, drink: this.match.def, score: this.match.score, belle: this.match.round === 2 });
      this._scoreboard();
      this._showReady();
      if (this.match.round === 2) this._banter('belle', 0.6);
    }
    _countdown() {
      this._setPhase('countdown');
      this.hud.panel(null);
      this.cdLast = -1;
      this.pending = [0, 0];
      if (!this.prog.tut) { this.prog.tut = true; this._saveProg(); }
    }
    _nextRound() { this.match.nextRound(); this._ready(); }

    // ---------------------------------------------------------------- panels
    _showLobby() {
      const P = this.PINT, esc = Rugby.PintHUD.esc;
      this.hud.calm = true; this.hud.menu = true;
      this.vis[1].point = 0;
      let html;
      if (this.duo) {
        const fk = Object.keys(P.FORMATS);
        html = `<div class="pq-head"><div><div class="pq-kick">${tr('3ème mi-temps · duel à deux', 'Third half · two-player duel')}</div><div class="pq-h gold">${tr('CHOISIS LA TOURNÉE', 'PICK THE ROUND')}</div>
          <p class="pq-p">${tr('Au meilleur des 3 manches. J1 boit avec <kbd>ESPACE</kbd> (ou la moitié gauche de l\'écran), J2 avec <kbd>ENTRÉE</kbd> (ou la moitié droite).', 'Best of 3 rounds. P1 drinks with <kbd>SPACE</kbd> (or the left half of the screen), P2 with <kbd>ENTER</kbd> (or the right half).')}</p></div></div>
          <div class="pq-formats">${fk.map((k, i) => { const f = P.FORMATS[k]; return `<button class="pq-reg ${i === this.formatIdx ? 'sel' : ''}" data-act="pick" data-v="${i}" style="--rc:${['#E8B64C', '#3B6CFF', '#E5484D', '#F4EFE6'][i]}">
            <div class="rk"><span>FORMAT</span></div><div class="nm">${esc(f.name.toUpperCase())}</div><div class="sty">${esc(f.desc)}</div>
            <div class="fm">${f.drinks.map((d) => `<span>${DRINK_ICON[d]}</span>`).join('')}</div></button>`; }).join('')}</div>
          <div class="pq-foot"><span>${tr('<kbd>←</kbd><kbd>→</kbd> choisir · <kbd>ESPACE</kbd> ou <kbd>ENTRÉE</kbd> trinquer · <kbd>ÉCHAP</kbd> quitter', '<kbd>←</kbd><kbd>→</kbd> choose · <kbd>SPACE</kbd> or <kbd>ENTER</kbd> cheers · <kbd>ESC</kbd> quit')}</span></div>`;
        this.hud.panel(html, 'side');
        return;
      }
      const R = P.REGULARS, prog = this.prog;
      const nAch = Object.keys(prog.ach).length;
      const cards = R.map((r, i) => {
        const un = this._unlocked(i), b = prog.beaten[r.id] || {};
        const beat = b.easy || b.normal || b.hard;
        const rew = P.rewardFor(r, this.level, !beat);
        return `<button class="pq-reg ${r.boss ? 'boss' : ''} ${i === this.regIdx ? 'sel' : ''} ${un ? '' : 'locked'}" data-act="pick" data-v="${i}" style="--rc:${r.kit.main}">
          <div><div class="rk"><span>${r.boss ? tr('LE BOSS', 'THE BOSS') : tr('HABITUÉ ', 'REGULAR ') + (i + 1)}</span><span class="st">${'★'.repeat(r.stars)}${'☆'.repeat(5 - r.stars)}</span></div>
          <div class="nm">${esc(r.name.toUpperCase())}</div><div class="nk">${esc(r.nick)}</div><div class="ro">${esc(r.role)}</div></div>
          <div><div class="sty">${esc(r.style)}</div><div class="fm">${r.format.map((d) => `<span>${DRINK_ICON[d]}</span>`).join('')}</div></div>
          ${beat ? `<span class="bd">${tr('BATTU', 'BEATEN')}${b.hard ? tr(' · DIFFICILE', ' · HARD') : ''}</span>` : ''}
          <span class="rw"><i></i>${un ? '+' + rew : ''}</span>
          ${un ? '' : `<span class="lk">${tr('BATS', 'BEAT')} ${esc(R[i - 1].name.toUpperCase())}</span>`}</button>`;
      }).join('');
      const achs = P.ACHIEVEMENTS.map((a) => `<div class="${prog.ach[a.id] ? 'on' : ''}"><b>${esc(a.name)}</b>${esc(a.desc)}</div>`).join('');
      html = `<div class="pq-head"><div><div class="pq-kick">${tr('3ème mi-temps · le comptoir du club', 'Third half · the club bar')}</div><div class="pq-h gold">${tr('LES HABITUÉS', 'THE REGULARS')}</div>
        <p class="pq-p">${tr('Six piliers de comptoir, chacun sa façon de boire. Bats-les un par un pour défier Jean-Mi, invaincu depuis 2009.', 'Six pillars of the bar, each with his own way of drinking. Beat them one by one to challenge Jean-Mi, unbeaten since 2009.')}</p></div>
        <div class="pq-chips"><span class="pq-chip">${tr('Niveau', 'Level')} <b>${LEVEL_FR[this.level]}</b></span><span class="pq-chip">${tr('Succès', 'Achievements')} <b>${nAch}/${P.ACHIEVEMENTS.length}</b></span><span class="pq-chip">Duels <b>${prog.wins}/${prog.duels}</b></span></div></div>
        <div class="pq-ladder">${cards}</div>
        <div class="pq-foot"><span>${tr('<kbd>←</kbd><kbd>→</kbd> choisir · <kbd>ESPACE</kbd> défier · <kbd>ÉCHAP</kbd> quitter', '<kbd>←</kbd><kbd>→</kbd> choose · <kbd>SPACE</kbd> challenge · <kbd>ESC</kbd> quit')}</span><span>${tr('1re victoire : récompense ×2', 'First win: reward ×2')}</span></div>
        <div class="pq-achlist">${achs}</div>`;
      this.hud.panel(html, 'side');
      const sel = this.hud.panelEl.querySelector('.pq-reg.sel');
      if (sel && sel.scrollIntoView) try { sel.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ignore */ }
    }
    _showVersus() {
      const r = this.reg, esc = Rugby.PintHUD.esc, P = this.PINT;
      const b = this.prog.beaten[r.id] || {}, first = !(b.easy || b.normal || b.hard);
      const rew = P.rewardFor(r, this.level, first);
      const html = `<div class="pq-kick">${r.boss ? tr('Le boss du comptoir', 'The boss of the bar') : tr('Défi au comptoir', 'Challenge at the bar')} · ${LEVEL_FR[this.level]}</div>
        <div class="pq-h gold">${esc(r.name.toUpperCase())}</div>
        <div class="pq-vs"><div class="nk">${esc(r.nick)} · ${esc(r.role)}</div>
        ${r.traitName ? `<div><span class="trait">${esc(r.traitName)}</span></div>` : ''}</div>
        <div class="pq-drinks">${this.match.format.map((d, i) => `<div><small>${i === 2 ? tr('La belle', 'The decider') : tr('Manche ', 'Round ') + (i + 1)}</small><b>${esc(P.DRINKS[d].name)}</b><span>${esc(P.DRINKS[d].vol)}</span></div>`).join('')}</div>
        <div class="pq-foot"><span>${tr('Victoire', 'Win')} : <b style="color:var(--gold2)">+${rew} ${tr('crédits', 'credits')}</b>${first ? tr(' (1re fois ×2)', ' (first time ×2)') : ''}</span><span class="pq-go">${this.touch ? tr('TAPE', 'TAP') : tr('ESPACE', 'SPACE')} : ${tr('C\'EST PARTI', 'LET\'S GO')}</span></div>`;
      this.hud.panel(html, 'low');
    }
    _showReady() {
      const d = this.match.def, esc = Rugby.PintHUD.esc, duo = this.duo;
      const k0 = this.touch ? (duo ? tr('la moitié gauche', 'the left half') : tr('l\'écran', 'the screen')) : tr('ESPACE', 'SPACE');
      const tut = !this.prog.tut;
      const rules = `<div class="pq-rules">
          ${tr(`<div><i class="r1"></i><span><b>Tape en rythme.</b> Garde l'aiguille dans la <em>zone dorée</em> (7 tapes/s) : PARFAIT. Trop vite : <b>hoquet</b>.</span></div>
          <div><i class="r3"></i><span><b>Combo.</b> 10, 20, 30 gorgées en rythme : tu bois jusqu'à <em>12 % plus vite</em>. Un raté casse le combo.</span></div>
          <div><i class="r6"></i><span><b>Souffle.</b> Boire vide tes poumons : lâche un instant pour respirer, sinon tu t'étouffes.</span></div>
          <div><i class="r2"></i><span><b>Grande inspiration.</b> Reprends quand le souffle est dans la <em>zone dorée</em> : poumons gonflés à bloc.</span></div>
          <div><i class="r5"></i><span><b>Départ.</b> Tape pile sur « BOIS ! » : départ canon. Avant : faux départ.</span></div>
          <div><i class="r3"></i><span><b>Cul sec !</b> Dans les 20 derniers %, chaque gorgée en rythme compte <em>double</em>.</span></div>`, `<div><i class="r1"></i><span><b>Tap in rhythm.</b> Keep the needle in the <em>gold zone</em> (7 taps/s): PERFECT. Too fast: <b>hiccup</b>.</span></div>
          <div><i class="r3"></i><span><b>Combo.</b> 10, 20, 30 gulps in rhythm: you drink up to <em>12% faster</em>. A miss breaks the combo.</span></div>
          <div><i class="r6"></i><span><b>Breath.</b> Drinking empties your lungs: let go for a moment to breathe, or you choke.</span></div>
          <div><i class="r2"></i><span><b>Deep breath.</b> Go again when your breath is in the <em>gold zone</em>: lungs full.</span></div>
          <div><i class="r5"></i><span><b>Start.</b> Tap right on “DRINK!”: rocket start. Before it: false start.</span></div>
          <div><i class="r3"></i><span><b>Down it!</b> In the last 20%, every gulp in rhythm counts <em>double</em>.</span></div>`)}
        </div>`;
      const shotRules = `<div class="pq-rules">${tr(`<div><i class="r4"></i><span><b>Une pression par shot</b>, quand le curseur traverse la zone bleue. Au centre doré : <em>PARFAIT</em>. Raté : ça brûle, tu perds du temps.</span></div>
        <div><i class="r5"></i><span><b>Cinq shots</b>, de plus en plus rapides. Le premier qui retourne son dernier verre gagne.</span></div>`, `<div><i class="r4"></i><span><b>One press per shot</b>, as the marker crosses the blue zone. Gold centre: <em>PERFECT</em>. Miss: it burns and you lose time.</span></div>
        <div><i class="r5"></i><span><b>Five shots</b>, faster and faster. The first to turn over the last glass wins.</span></div>`)}</div>`;
      const html = `<div class="pq-kick">${this.match.round === 2 ? tr('La belle · manche décisive', 'The decider · final round') : tr('Manche {n} sur 3', 'Round {n} of 3', { n: this.match.round + 1 })}</div>
        <div class="pq-h gold">${esc(d.name.toUpperCase())} <span style="font-size:.5em;color:var(--muted);-webkit-text-fill-color:var(--muted)">${esc(d.vol)}</span></div>
        <p class="pq-p">${esc(d.tip)}</p>
        ${d.kind === 'shots' ? shotRules : tut ? rules : ''}
        <div class="pq-foot"><span>${this.online ? `${tr('Bois avec', 'Drink with')} <kbd>${tr('ESPACE', 'SPACE')}</kbd>` : duo ? `${tr('J1', 'P1')} <kbd>${this.touch ? tr('GAUCHE', 'LEFT') : tr('ESPACE', 'SPACE')}</kbd> · ${tr('J2', 'P2')} <kbd>${this.touch ? tr('DROITE', 'RIGHT') : tr('ENTRÉE', 'ENTER')}</kbd>` : `${tr('Bois avec', 'Drink with')} <kbd>${esc(k0)}</kbd>`}</span><span class="pq-go">${this.touch ? tr('TAPE', 'TAP') : tr('ESPACE', 'SPACE')} : ${tr('TRINQUER', 'CHEERS')}</span></div>`;
      this.hud.panel(html, tut && d.kind !== 'shots' ? '' : 'low');
    }
    // the regular's personality between rounds: a line in a speech bubble (delayed a little)
    _banter(kind, delay) {
      const b = !this.duo && this.reg.banter && this.reg.banter[kind];
      if (!b || !b.length) return;
      const line = b[(Math.random() * b.length) | 0];
      clearTimeout(this._banterT);
      this._banterT = setTimeout(() => { if (this.dead) return; this.vis[1].talk = 1; this.talkT = 0; this.hud.bubble(1, line, 'talk', 2.8); }, (delay || 0) * 1000);
    }
    // the chalk scoreboard on the back wall, redrawn for the phase
    _scoreboard() {
      if (!this.pub || !this.pub.drawScore) return;
      const n = this._names(), w = this.match.winner;
      this.pub.score = {
        names: [String(n[0]).split(' ')[0], String(n[1]).split(' ')[0]],
        sc: this.match.score.slice(), round: this.match.round, drink: this.match.def.name,
        note: this.phase === 'matchEnd' && w != null ? String(n[w]).split(' ')[0] + tr(' GAGNE', ' WINS') : null,
      };
      this.pub.drawScore();
    }
    _showRoundEnd() {
      this._banter(this.lastWinner === 1 ? 'up' : 'down', 0.9);
      const w = this.lastWinner, n = this._names(), esc = Rugby.PintHUD.esc, sc = this.match.score, duo = this.duo;
      const title = !duo && w === 0 ? tr('MANCHE GAGNÉE !', 'ROUND WON!') : (esc(n[w]).toUpperCase() + tr(' PREND LA MANCHE', ' TAKES THE ROUND'));
      const next = this.PINT.DRINKS[this.match.format[this.match.round + 1]] || this.match.def;
      const st = this.roundStats[this.roundStats.length - 1];
      const t = st.time[w] != null ? st.time[w].toFixed(2) + ' s' : '';
      const html = `<div class="pq-kick">${tr('Manche', 'Round')} ${this.match.round + 1} · ${esc(this.match.def.name)} · ${t}</div>
        <div class="pq-h ${!duo && w === 1 ? 'red' : 'gold'}">${title}</div>
        <div class="pq-final"><span>${esc(n[0])}</span><b>${sc[0]}</b><i>–</i><b>${sc[1]}</b><span>${esc(n[1])}</span></div>
        ${this._statsHTML(st)}
        <div class="pq-foot"><span>${tr('Ensuite', 'Next')} : <b>${esc(next.name)}</b> · ${esc(next.vol)}${this.match.round + 1 === 2 ? tr(' — la belle !', ' — the decider!') : ''}</span><span class="pq-go">${this.touch ? tr('TAPE', 'TAP') : tr('ESPACE', 'SPACE')} : ${tr('CONTINUER', 'CONTINUE')}</span></div>`;
      this.hud.panel(html, 'low');
    }
    _statsHTML(st) {
      const s = st.p[0];
      if (st.drink === 'shots') {
        const good = s.shotJudges.filter((j) => j === 'perfect' || j === 'good').length;
        return `<div class="pq-stats"><div><b>${s.shotJudges.filter((j) => j === 'perfect').length}</b><small>${tr('Parfaits', 'Perfects')}</small></div><div><b>${good}/5</b><small>${tr('Dans la zone', 'In the zone')}</small></div>
          <div><b>${s.time != null ? s.time.toFixed(2) : '—'}</b><small>${tr('Ton temps', 'Your time')}</small></div><div><b>${st.p[1].time != null ? st.p[1].time.toFixed(2) : '—'}</b><small>${this.duo ? tr('J2', 'P2') : tr('Rival', 'Rival')}</small></div></div>`;
      }
      const acc = s.perfects + s.goods + s.misses ? Math.round(100 * s.perfects / (s.perfects + s.goods + s.misses)) : 0;
      return `<div class="pq-stats"><div><b>${acc}%</b><small>${tr('Parfaits', 'Perfects')}</small></div><div><b>${s.maxCombo}</b><small>${tr('Meilleur combo', 'Best combo')}</small></div>
        <div><b>${s.inspires}</b><small>${tr('Inspirations', 'Deep breaths')}</small></div><div><b>${s.perfectStart ? tr('CANON', 'ROCKET') : s.falseStart ? tr('FAUX', 'FALSE') : 'OK'}</b><small>${tr('Départ', 'Start')}</small></div></div>`;
    }
    _showMatchEnd(res) {
      const n = this._names(), esc = Rugby.PintHUD.esc, sc = this.match.score, mw = this.match.winner, duo = this.duo, r = this.reg;
      let title, cls = 'gold', kick;
      if (duo) { title = esc(n[mw]).toUpperCase() + tr(' GAGNE !', ' WINS!'); kick = tr('Fin du duel', 'End of the duel'); }
      else if (mw === 0) { title = r.boss ? tr('PATRON DU COMPTOIR !', 'KING OF THE BAR!') : tr('VICTOIRE !', 'VICTORY!'); kick = tr('{n} est battu', '{n} is beaten', { n: esc(r.name) }); }
      else { title = tr('DÉFAITE…', 'DEFEAT…'); cls = 'red'; kick = tr('{n} {k} garde son tabouret', '{n}, {k}, keeps his stool', { n: esc(r.name), k: esc(r.nick.toLowerCase()) }); }
      const rows = this.match.results.map((x) => `<div class="${x.winner ? 'w1' : 'w0'}"><small>${esc(this.PINT.DRINKS[x.drink].name)}</small><b>${esc(n[x.winner])}</b><span>${x.times[x.winner] != null ? x.times[x.winner].toFixed(2) + ' s' : ''}</span></div>`).join('');
      const next = !duo && mw === 0 && this.regIdx + 1 < this.PINT.REGULARS.length ? this.PINT.REGULARS[this.regIdx + 1] : null;
      const quote = !duo ? (mw === 0 ? r.lose : r.win) : '';
      if (quote) { this.vis[1].talk = 1; this.hud.bubble(1, quote, 'talk', 4); }
      this.hud.calm = true;
      const html = `<div class="pq-kick">${kick}</div><div class="pq-h ${cls}">${title}</div>
        ${quote ? `<div class="pq-quote">« ${esc(quote)} »<small>${esc(r.name)}</small></div>` : ''}
        <div class="pq-final"><span>${esc(n[0])}</span><b>${sc[0]}</b><i>–</i><b>${sc[1]}</b><span>${esc(n[1])}</span></div>
        <div class="pq-drinks">${rows}</div>
        ${!duo ? `<div class="pq-reward"><i></i>+${res.reward}<small>${tr('crédits', 'credits')}${res.first ? tr(' · 1re victoire ×2', ' · first win ×2') : ''}</small></div>` : ''}
        ${res.achs && res.achs.length ? `<div class="pq-achs">${res.achs.map((a) => `<span>★ ${esc(a.name)} +${a.reward}</span>`).join('')}</div>` : ''}
        ${res.unlocked ? `<div class="pq-unlock">${tr('Nouveau défi débloqué', 'New challenge unlocked')} : ${esc(res.unlocked.name)}, ${esc(res.unlocked.nick.toLowerCase())}</div>` : ''}
        ${res.record ? `<div class="pq-unlock" style="color:var(--gold2)">${tr('Record perso', 'Personal best')} : ${esc(res.record)}</div>` : ''}
        <div class="pq-actions">
          <button class="pq-act pri" data-act="${next && res.first ? 'next' : 'again'}">${next && res.first ? tr('DÉFIER ', 'CHALLENGE ') + esc(next.name.toUpperCase()) : tr('REVANCHE', 'REMATCH')}<kbd>${tr('ESPACE', 'SPACE')}</kbd></button>
          ${this.online ? '' : `<button class="pq-act" data-act="lobby">${duo ? 'FORMATS' : tr('LES HABITUÉS', 'THE REGULARS')}<kbd>${tr('ENTRÉE', 'ENTER')}</kbd></button>`}
          <button class="pq-act" data-act="quit">${tr('QUITTER', 'QUIT')}<kbd>${tr('ÉCHAP', 'ESC')}</kbd></button></div>`;
      this.hud.panel(html, mw === 0 ? 'right' : 'side end');
      this.hud.root.classList.add('ended');
    }
    _names() { return [this.names[0], this.duo ? this.names[1] : this.reg.name]; }

    // ---------------------------------------------------------------- update
    step(dt) {
      if (this.dead) return;
      // slow motion for the last gulp
      const sl = this.slowmo > 0 ? 0.3 : 1;
      this.slowmo = Math.max(0, (this.slowmo || 0) - dt);
      const vdt = dt * sl;
      this.time += vdt; this.phaseT += dt;
      const sim = this.sim, ph = this.phase;
      if (ph === 'countdown' || ph === 'drinking') {
        const pr = this.pending; this.pending = [0, 0];
        sim.step(dt, pr);
        this._events();
        if (ph === 'countdown') {
          const n = Math.floor((sim.t + CD) / 0.75);
          if (n !== this.cdLast && n < 3) { this.cdLast = n; this._snd('countdown'); }
          if (sim.t >= 0) { this._setPhase('drinking'); this._snd('clink'); this._snd('go'); this.excite = 0.6; this.hud.big('BOIS !', 0.75, 'gold'); this.phaseT = sim.t; }
        }
        if (sim.over && this.phase === 'drinking') this._roundOver();
      } else if (ph === 'finish') {
        sim.step(dt, null); sim.drainEvents();
        if (this.phaseT > 1.1) {
          this._setPhase(this.match.over ? 'matchEnd' : 'roundEnd');
          if (this.phase === 'matchEnd') this._matchOver(); else this._showRoundEnd();
        }
      } else if (ph === 'roundEnd' || ph === 'matchEnd') {
        sim.step(dt, null); sim.drainEvents();
        if (ph === 'roundEnd' && this.phaseT > 7) this._nextRound();
      }
      this.talkT = (this.talkT || 0) + dt;
      this._chants(dt);
      this.excite = Math.max(0, this.excite - dt * 0.6);
      this.shake *= Math.exp(-7 * dt);
      this.flash = Math.max(0, this.flash - dt * 2.5);
      this._updateVis(vdt);
      this._updateParticles(vdt);
      this._viewStep(vdt);
      this._updateHUD(dt);
    }
    _viewStep(vdt) {
      this.pub.update(vdt, this.excite, !!this.chant && (this.phase === 'drinking' || this.phase === 'finish'));
      if (this.crowd) this.crowd.update(vdt, this.time, this.excite, !!this.chant || this.phase === 'finish' || (this.phase === 'matchEnd' && this.phaseT < 4));
      this._camera(vdt);
    }
    _act(i, clip) { if (this.realistic) this.drinkers[i].act(clip); }
    // a drinker's head in screen pixels (speech bubbles), or null when off screen
    _headPos(i) {
      const hp = this.drinkers[i].head.getWorldPosition(this.tmp.v1); hp.y += 0.2;
      hp.project(this.camera);
      if (hp.z > 1 || Math.abs(hp.x) > 1.08) return null; // off screen: no bubble pinned to the edge over someone else
      return [(hp.x * 0.5 + 0.5) * this.cw, (-hp.y * 0.5 + 0.5) * this.ch];
    }
    _events() {
      const sim = this.sim;
      for (const ev of sim.drainEvents()) {
        const i = ev.p, v = this.vis[i], me = !this.duo && i === 0;
        switch (ev.type) {
          case 'sip':
            v.gulp = 1; v.agitate = 1;
            if (this.time - (v.sndT || -9) >= 1 / 10) { v.sndT = this.time; this._snd('gulp'); }
            this.hud.judge(i, ev.judge, ev.combo);
            if (ev.judge === 'miss' && Math.random() < 0.5) this._spill(i, 2);
            else if (Math.random() < 0.06) this._spill(i, 1);
            break;
          case 'combo': this.hud.call(i, `${PB(COMBO_CALL[ev.tier])} ×${this.PINT.TUNE.comboMul[ev.tier - 1].toFixed(2)}`, 'gold', 1.2); if (ev.tier === 3) this.excite = Math.max(this.excite, 0.7); break;
          case 'perfectstart': this.hud.call(i, 'DÉPART CANON !', 'gold', 1.3); this.hud.judge(i, 'start'); break;
          case 'falsestart': this.hud.call(i, 'FAUX DÉPART !', 'red', 1.4); this.hud.bubble(i, 'Oups…', 'red', 1); v.shakeT = 0.8; this._snd('error'); if (me) this._banter('mock', 1.1); break;
          case 'inspire': this.hud.call(i, 'GRANDE INSPIRATION', 'blue', 1.3); v.inhale = 1; break;
          case 'bubblewarn': v.bubble = { warn: ev.open - this.PINT.TUNE.bubbleWarn, open: ev.open, close: ev.close }; if (me || this.duo) this.hud.call(i, 'ATTENTION, BULLE !', 'ivory', 0.9); break;
          case 'glouglou':
            v.bubble = null; v.glouT = 1; this._spill(i, 26, 'nose'); this.shake = Math.max(this.shake, 0.6);
            this.hud.call(i, 'GLOUGLOU !', 'red', 1.3); this.hud.bubble(i, 'GLOUGLOU !', 'red', 1.1); this.hud.judge(i, 'glou'); this._snd('groan');
            this._setChant('GLOU ! GLOU ! GLOU !', 2); break;
          case 'bubbledodge': v.bubble = null; this.hud.call(i, 'BULLE ÉVITÉE', 'blue', 1); break;
          case 'shot':
            this.shotAnim[i] = { idx: ev.idx, t: 0, cost: ev.cost, judge: ev.judge };
            this.hud.shotJudge(i, ev.idx, ev.judge);
            if (ev.judge === 'perfect') this.hud.call(i, 'PILE !', 'gold', 0.9);
            else if (ev.judge === 'miss') { this.hud.call(i, 'ÇA BRÛLE !', 'red', 1.1); v.coughT = 1; }
            this._snd('gulp');
            break;
          case 'hiccup': v.jolt = 1; this._spill(i, 14); this.shake = Math.max(this.shake, 0.5); this.hud.bubble(i, 'HIC !', '', 1); this._snd('groan'); break;
          case 'choke': v.coughT = 1.2; this._spill(i, 10); this.hud.bubble(i, 'KOF KOF !', 'red', 1.1); this._snd('groan'); this._setChant('OHHHH !', 1.4); break;
          case 'culsec':
            if (!this.culSaid) { this.culSaid = true; this.hud.big('CUL SEC !', 1.1, 'gold'); this._snd('cheer'); }
            v.shakeT = Math.max(v.shakeT || 0, 0.45); // a quick triumphant head shake
            v.sloshT = 0.5; v.agitate = 1; // the beer churns in the glass at double time
            this.excite = Math.max(this.excite, 0.8);
            break;
          default: break;
        }
      }
    }
    _setChant(text, dur) { this.chant = text; this.chantDur = dur || 2.6; this.chantT = 0; this.hud.chant(text, dur || 2.6); }
    _chants(dt) {
      if (this.chant) { this.chantT += dt; if (this.chantT > this.chantDur) this.chant = null; }
      this.chantCool -= dt;
      if (this.phase !== 'drinking' || this.chantCool > 0) return;
      const p = this.sim.p, d = this.sim.drink, nick = this.duo ? null : this.reg.name.split(' ')[0].toUpperCase();
      const lead = p[1].level - p[0].level; // > 0: player 0 ahead
      let c = null, dur = 2.6;
      if (p[0].cul || p[1].cul) c = 'CUL SEC ! CUL SEC !';
      else if (d.kind === 'shots') c = this.sim.t > 1 ? 'SHOT ! SHOT ! SHOT !' : null;
      else if (Math.abs(lead) < 0.05 && Math.min(p[0].level, p[1].level) < 0.65) c = 'ALLEZ ! ALLEZ ! ALLEZ !';
      else if (!this.duo && lead < -0.12) c = `${nick} ! ${nick} !`;
      else if (lead > 0.12) c = this.duo ? tr('J1 ! J1 ! J1 !', 'P1! P1! P1!') : 'ET BOIS ! ET BOIS !';
      else if (this.duo && lead < -0.12) c = 'J2 ! J2 ! J2 !';
      if (c && c !== this.chant) { this._setChant(c, dur); this.chantCool = 2.2; }
      else this.chantCool = 0.4;
    }
    _roundOver() {
      const sim = this.sim, w = sim.winner;
      const times = [sim.p[0].time, sim.p[1].time];
      const pick = (p) => ({ perfects: p.perfects, goods: p.goods, misses: p.misses, maxCombo: p.maxCombo, inspires: p.inspires, perfectStart: p.perfectStart, perfectStarts: p.perfectStart ? 1 : 0,
        falseStart: p.falseStart, hiccups: p.hiccups, chokes: p.chokes, glouglous: p.glouglous, shotJudges: p.shotJudges.slice(), time: p.time, level: p.level });
      const st = { drink: this.match.def.key, winner: w, time: times, p: [pick(sim.p[0]), pick(sim.p[1])] };
      this.roundStats.push(st);
      this.match.record(w, times, { left: [sim.p[0].level, sim.p[1].level], stats: st.p[0] });
      this.lastWinner = w;
      this._scoreboard();
      this._setPhase('finish');
      this.slowmo = 0.9; this.flash = 0.5;
      this.hud.bigT = null;
      this.hud.call(w, `${this._names()[w].toUpperCase()} · ${times[w].toFixed(2)} s`, w ? 'red' : 'blue', 2.2);
      this.culSaid = false;
      this.excite = 1; this._snd('burp'); this._snd('cheer');
      this._setChant(this.duo ? (w ? tr('J2 ! J2 ! J2 !', 'P2! P2! P2!') : tr('J1 ! J1 ! J1 !', 'P1! P1! P1!')) : (w === 0 ? 'ET C\'EST GAGNÉ !' : `${this.reg.name.split(' ')[0].toUpperCase()} ! ${this.reg.name.split(' ')[0].toUpperCase()} !`), 2.5);
      this._confetti(this.match.over ? 320 : 120);
      // personal best (player 0 against the bar)
      if (!this.duo && w === 0 && times[0] != null) {
        const k = st.drink, b = this.prog.best[k];
        if (b == null || times[0] < b) { this.prog.best[k] = +times[0].toFixed(2); this.newRecord = `${this.match.def.name}, ${times[0].toFixed(2)} s`; if (b != null) this.hud.call(0, 'RECORD PERSO !', 'gold', 1.6); }
      }
    }
    _matchOver() {
      const mw = this.match.winner, P = this.PINT, prog = this.prog;
      const res = { reward: 0, achs: [], first: false, unlocked: null, record: this.newRecord || null };
      this.newRecord = null;
      if (!this.duo && !this.finished) {
        Object.assign(res, P.settleDuel(prog, { regIdx: this.regIdx, level: this.level, won: mw === 0, score: this.match.score,
          rounds: this.match.results.map((x) => ({ drink: x.drink, winner: x.winner, stats: x.stats })) }));
        for (const a of res.achs) this.hud.toast(a);
        this.lastFirstWin = res.first;
        this._saveProg();
      }
      if (!this.finished) {
        this.finished = true;
        if (this.onFinish) {
          try { this.onFinish({ winner: mw, mode: this.mode, score: this.match.score.slice(), reward: res.reward, achievements: res.achs.map((a) => a.id), opponent: this.duo ? null : this.reg.id, rounds: this.match.results.slice() }); } catch (e) { /* ignore */ }
        }
      }
      this._showMatchEnd(res);
      this._scoreboard();
    }

    // ---------------------------------------------------------------- characters
    _updateVis(dt) {
      const sim = this.sim, ph = this.phase, shots = this.sim.drink.kind === 'shots';
      for (let i = 0; i < 2; i++) {
        const v = this.vis[i], p = sim.p[i];
        const T = { hold: 0, drink: 0, tilt: 0, back: 0, slump: 0, mouth: 0, smile: 0, arms: 0, look: 1, cam: 0, squint: 0, pant: 0, red: 0, chest: 0, face: 0, point: 0, pump: 0, hop: 0, nod: 0, shake: 0, glou: 0, talk: 0, raise: 0, wipe: 0 };
        let grip = 1;
        const idle = sim.t - p.lastT;
        const lvl = p.level;
        const tilt = 0.5 + Math.pow(1 - lvl, 0.8) * 1.15;
        const isWinner = (ph === 'finish' || ph === 'roundEnd' || ph === 'matchEnd') && sim.winner === i;
        if (ph === 'lobby') {
          T.look = i === 0 ? 1 : 0.2; T.cam = i === 1 ? 0.8 : 0; T.smile = 0.25;
          if (i === 1) { T.talk = this.talkT < 2.6 ? 1 : 0; T.point = this.talkT > 0.3 && this.talkT < 1.6 ? 1 : 0; }
        } else if (ph === 'versus') {
          T.look = 1; T.smile = i ? 0.35 : 0.1;
          if (i === 1) { T.talk = this.phaseT < 3 ? 1 : 0; T.point = this.phaseT > 0.5 && this.phaseT < 2.0 ? 1 : 0; T.cam = 1; T.look = 0; }
        } else if (ph === 'ready') { T.look = 1; T.smile = 0.15; T.nod = i ? 0.3 : 0; }
        else if (ph === 'countdown') {
          const k = sim.t + CD;
          T.hold = k > 1.5 ? 0.35 : 0; T.look = 1; T.squint = 0.2; T.red = 0.05;
          if (p.falseStart) { T.hold = 0.2; T.shake = 1; T.mouth = 0.5; }
        } else if (ph === 'drinking') {
          if (shots) {
            const a = this.shotAnim[i];
            if (a && a.t < a.cost) {
              const f = a.t / Math.max(0.2, a.cost);
              T.hold = 1; T.drink = f < 0.75 ? 1 : 0; T.tilt = 2.15; T.squint = 1; T.mouth = a.judge === 'miss' || a.judge === 'near' ? 0.9 : 0.3;
              if (a.judge === 'miss') { T.chest = f > 0.4 ? 1 : 0; T.shake = f > 0.4 ? 1 : 0; }
            } else { T.hold = p.done ? 0 : 0.8; T.look = 0.3; T.squint = 0.3; T.mouth = 0.1; }
            T.red = clamp(p.shot / 5 * 0.6, 0, 1);
          } else {
            if (p.choke > 0) { T.hold = 0.85; T.drink = 0; T.mouth = 0.8; T.squint = 0.8; T.pant = 1; T.chest = 1; }
            else if (p.lock > 0 && p.lockKind === 'glouglou') { T.hold = 0.9; T.drink = 0.1; T.mouth = 1; T.squint = 1; T.glou = 1; T.chest = 0.4; }
            else if (p.lock > 0 && p.lockKind === 'false') { T.hold = 0.3; T.shake = 1; T.mouth = 0.4; T.look = 1; }
            else if (p.hic > 0) { T.hold = 1; T.drink = 0.25; T.mouth = 0.4; }
            else if ((idle > 0.32 || !p.started) && !p.done) { T.hold = p.started ? 1 : 0.5; T.drink = p.started ? 0.15 : 0; T.mouth = 0.7; T.pant = clamp(1 - p.breath / p.lungs, 0, 1); T.look = 1; } // catching breath
            else { T.hold = 1; T.drink = 1; T.tilt = tilt; T.mouth = 0.5; T.squint = 0.6 + 0.4 * clamp(1 - p.breath / p.lungs, 0, 1); }
            T.red = clamp(p.bloat * 0.7 + (1 - p.breath / p.lungs) * 0.5 + (1 - lvl) * 0.25 + (p.choke > 0 ? 0.6 : 0), 0, 1);
          }
        } else { // finish / roundEnd / matchEnd
          const k = ph === 'finish' ? this.phaseT * 0.3 : this.phaseT + 0.33;
          T.red = 0.35 + (1 - lvl) * 0.2;
          const final = ph === 'matchEnd';
          if (isWinner) {
            // finish the glass, slam it (or raise it high), arms up, jump
            if (k < 0.3) { T.hold = 1; T.drink = 1; T.tilt = 2.0; }
            else if (k < 0.55) { T.hold = 0.6; T.drink = 0; v.slamUp = 1; }
            else { T.hold = 0; T.drink = 0; }
            if (k > 0.55 && !v.slammed) { v.slammed = true; this.shake = Math.max(this.shake, 1); this._spill(i, 10, 'splash'); this._snd('clink'); }
            if (k > 0.75) { grip = 0; T.arms = 1; T.mouth = 0.9; T.smile = 1; T.look = 0; T.cam = 0.6; T.hop = final ? 1 : 0.5; }
          } else {
            T.hold = 0.75; T.drink = 0; T.slump = clamp(k / 1.2, 0, 1); T.mouth = 0.2; T.look = 0.2; T.squint = 0.3;
            if (k > 0.8) { T.face = final ? 1 : 0.6; T.shake = final && k < 2.5 ? 0.6 : 0; }
          }
        }
        // idle micro-life between rounds: chat turns, wiping the bar, glancing round the room
        if (ph === 'ready' || ph === 'lobby') {
          v.microT -= dt;
          if (v.microT <= 0) {
            v.microAct = null;
            const r = Math.random();
            if (r < 0.42) { T.talk = 1; v.microT = 2 + Math.random() * 1.4; }
            else if (r < 0.66) { v.microAct = 'wipe'; v.microT = 2.4 + Math.random() * 1.8; }
            else if (r < 0.82) { T.cam = 0.6; T.look = 0.15; v.microT = 1.4 + Math.random(); }
            else v.microT = 2 + Math.random() * 2.5;
          }
          if (v.microAct === 'wipe') T.wipe = 1;
        } else if (v.microAct) v.microAct = null;
        // timers from events
        if (v.shakeT > 0) { v.shakeT -= dt; T.shake = 1; }
        if (v.sloshT > 0) v.sloshT -= dt;
        if (v.coughT > 0) { v.coughT -= dt; T.chest = Math.max(T.chest, 1); T.mouth = Math.max(T.mouth, 0.8); }
        if (v.glouT > 0) { v.glouT -= dt; T.glou = 1; }
        if (v.inhale > 0) { v.inhale -= dt * 1.5; T.back = 1; T.mouth = 0.9; }
        const r = (ph === 'drinking') ? 14 : 6;
        v.hold = damp(v.hold, T.hold, ph === 'finish' || ph === 'roundEnd' || ph === 'matchEnd' ? 16 : shots ? 14 : 8, dt);
        v.drink = damp(v.drink, T.drink, shots ? 16 : r, dt);
        v.tilt = damp(v.tilt, Math.max(T.tilt, v.drink > 0.3 ? tilt * 0.8 : 0), shots ? 12 : 8, dt);
        for (const k of ['slump']) v[k] = damp(v[k], T[k], 3, dt);
        for (const k of ['arms', 'face', 'point', 'pump', 'hop', 'cam', 'smile', 'wipe']) v[k] = damp(v[k], T[k], 5, dt);
        if (i === 1 && !this.duo && (ph === 'roundEnd' || ph === 'ready') && this.talkT < 2.4) T.talk = 1; // banter
        for (const k of ['mouth', 'squint', 'glou', 'talk']) v[k] = damp(v[k], T[k], 12, dt);
        for (const k of ['chest', 'shake', 'nod', 'back']) v[k] = damp(v[k], T[k], 8, dt);
        v.look = damp(v.look, T.look, 4, dt);
        v.pant = damp(v.pant, T.pant, 3, dt);
        v.red = damp(v.red, T.red, 2, dt);
        v.grip = grip;
        v.jolt = Math.max(0, v.jolt - dt * 3.5);
        v.cough = p.choke > 0 || v.coughT > 0 ? 1 : Math.max(0, v.cough - dt * 2);
        v.gulp = Math.max(0, v.gulp - dt * 7);
        v.agitate = Math.max(0, v.agitate - dt * 2);
        v.level = ph === 'lobby' || ph === 'versus' || ph === 'ready' ? 1 : lvl;
        v.foam = damp(v.foam, ph === 'drinking' ? clamp(0.3 + p.foam * 0.7, 0, 1) : 0.7, 3, dt);
        v.slamUp = Math.max(0, (v.slamUp || 0) - dt * 4);
        v.slam = v.slamUp * 0.08;
        // girafe air bubble: rises while it rumbles
        const b = ph === 'drinking' ? v.bubble : null;
        if (b) { const f = (sim.t - b.warn) / (b.close - b.warn); v.air = f; v.rumble = f < 1 ? 0.4 + 0.6 * f : 0; if (f > 1.2) v.bubble = null; }
        else { v.air = null; v.rumble = 0; }
        if (this.shotAnim[i]) { this.shotAnim[i].t += dt; }
        // celebrate with a dance on the final win
        this._act(i, ph === 'matchEnd' && isWinner && this.phaseT > 1.2 && (this.phaseT % 7) < 4 ? 'Jump_Loop' : null);
      }
    }
    // which glass each drinker holds; the others sit on the table (or are hidden)
    _placeGlasses(dt) {
      const d = this.sim.drink, shots = d.kind === 'shots', sim = this.sim;
      const showDrink = this.phase !== 'lobby' || true;
      for (let i = 0; i < 2; i++) {
        const S = this.glassSets[i], v = this.vis[i], p = sim.p[i];
        for (const k of ['demi', 'pinte', 'girafe']) S[k].visible = showDrink && !shots && k === d.key;
        let held = null;
        if (shots) {
          const a = this.shotAnim[i];
          const cur = a && a.t < a.cost ? a.idx : (p.shot < 5 ? p.shot : -1);
          S.shots.forEach((g, k) => {
            g.visible = true;
            if (k === cur && this.phase === 'drinking') { held = g; return; }
            const drunk = k < p.shot && !(a && a.idx === k && a.t < a.cost);
            const at = this.shotSlots[i][k];
            g.g.position.copy(at);
            g.g.quaternion.setFromEuler(this._e.set(drunk ? Math.PI : 0, 0, 0));
            if (drunk) g.g.position.y += g.H;
            g.update(dt, drunk ? 0 : 1, 0, 0, null, 0);
          });
          if (!held && this.phase !== 'drinking') held = null;
        } else {
          held = S[d.key];
          for (const g of S.shots) g.visible = false;
        }
        this.held = this.held || [null, null];
        this.held[i] = held;
      }
    }
    _spill(i, n, kind) {
      const d = this.drinkers[i], foam = kind === 'nose';
      const g = this.held && this.held[i];
      const src = kind === 'splash' && g ? g.g.position.clone().add(new THREE.Vector3(0, g.H * 0.9, 0)) : d.mouthAnchor.getWorldPosition(new THREE.Vector3());
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(d.root.quaternion);
      for (let k = 0; k < n && this.dropList.length < 220; k++) {
        const a = Math.random() * Math.PI * 2, sp = kind === 'splash' ? 0.6 + Math.random() * 0.9 : foam ? 0.5 + Math.random() * 0.9 : 0.15 + Math.random() * (n > 5 ? 0.9 : 0.25);
        const vel = new THREE.Vector3(Math.cos(a) * sp * 0.5, (kind === 'splash' ? 1.2 : foam ? 0.9 : 0.3) * Math.random() + (n > 5 ? 0.5 : -0.1), Math.sin(a) * sp * 0.3).addScaledVector(fwd, foam ? sp * 0.8 : 0.1);
        this.dropList.push({ p: src.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.02, -0.01, 0.01)), v: vel,
          r: 0.003 + Math.random() * (n > 5 ? 0.007 : 0.004), life: 1.6, foam: foam ? Math.random() < 0.7 : Math.random() < 0.2 });
      }
    }
    _confetti(n) {
      for (let k = 0; k < n && this.confList.length < 360; k++) {
        this.confList.push({ p: new THREE.Vector3((Math.random() - 0.5) * 4.5, 3.3 + Math.random() * 1.5, -1.6 + Math.random() * 3.6), vy: -0.4 - Math.random() * 0.5,
          rx: Math.random() * 6, ry: Math.random() * 6, vr: (Math.random() - 0.5) * 12, ph: Math.random() * 6, c: (Math.random() * this.confCols.length) | 0 });
      }
    }
    _updateParticles(dt) {
      const m = this._m4, q = this._q, e = this._e, s = this._s;
      for (const d of this.dropList) {
        d.life -= dt;
        d.v.y -= 9.8 * dt; d.p.addScaledVector(d.v, dt);
        const floor = (Math.hypot(d.p.x, d.p.z) < 0.42) ? this.pub.tableY : 0.002;
        if (d.p.y < floor && d.v.y < 0) { d.p.y = floor; d.v.set(0, 0, 0); d.flat = true; }
      }
      this.dropList = this.dropList.filter((d) => d.life > 0);
      let n = 0, nf = 0;
      for (const d of this.dropList) {
        const k = d.flat ? Math.min(1, d.life * 2) : 1;
        s.set(d.r * (d.flat ? 2.2 : 1) * k, d.r * (d.flat ? 0.25 : 1.3) * k, d.r * (d.flat ? 2.2 : 1) * k);
        m.compose(d.p, q.identity(), s);
        if (d.foam) this.foams.setMatrixAt(nf++, m); else this.drops.setMatrixAt(n++, m);
      }
      this.drops.count = n; this.drops.instanceMatrix.needsUpdate = true;
      this.foams.count = nf; this.foams.instanceMatrix.needsUpdate = true;
      n = 0;
      for (const c of this.confList) {
        c.p.y += c.vy * dt; c.p.x += Math.sin(this.time * 2 + c.ph) * 0.2 * dt;
        c.rx += c.vr * dt; c.ry += c.vr * 0.7 * dt;
        if (c.p.y < 0.01) { c.p.y = 0.01; c.vr = 0; c.rx = -Math.PI / 2; }
      }
      for (const c of this.confList) {
        q.setFromEuler(e.set(c.rx, c.ry, 0)); s.set(1, 1, 1);
        m.compose(c.p, q, s); this.conf.setMatrixAt(n, m); this.conf.setColorAt(n, this.confCols[c.c]); n++;
      }
      this.conf.count = n; this.conf.instanceMatrix.needsUpdate = true; if (this.conf.instanceColor) this.conf.instanceColor.needsUpdate = true;
    }

    // ---------------------------------------------------------------- HUD
    _updateHUD(dt) {
      const sim = this.sim, ph = this.phase, shots = this.sim.drink.kind === 'shots', T = this.PINT.TUNE;
      const players = [0, 1].map((i) => {
        const p = sim.p[i];
        const won = (ph === 'finish' || ph === 'roundEnd' || ph === 'matchEnd') && sim.winner === i;
        const breathing = ph === 'drinking' && p.started && !p.done && sim.t - p.lastT > 0.3 && p.breath < p.lungs * 0.99 && p.choke <= 0;
        const lockKind = p.choke > 0 ? 'choke' : p.hic > 0 ? 'hic' : p.lock > 0 ? p.lockKind : '';
        return { level: ph === 'lobby' || ph === 'versus' || ph === 'ready' ? 1 : p.level, rate: p.rate, breath: p.breath, lungs: p.lungs, combo: p.combo, cul: p.cul, won, lock: p.lock > 0,
          lockKind, breathing, choke: p.choke > 0, shot: p.shot, marker: shots ? sim.shotPos(p, Math.max(0, sim.t)) : 0, done: p.done || p.doneAt != null };
      });
      // speech bubbles follow the heads
      const heads = [0, 1].map((i) => this._headPos(i));
      const vm = { phase: ph, players, heads, score: this.match.score, shots: shots ? { count: 5, list: sim.shots } : null,
        countdown: ph === 'countdown' ? sim.t + CD : null, clock: ph === 'drinking' || ph === 'finish' ? Math.max(0, sim.t).toFixed(2) + ' s' : '' };
      this.hud.update(dt, vm);
      // hint line
      let hint = '';
      if (ph === 'drinking') {
        const p = sim.p[0];
        if (this.online) hint = 'ESPACE : bois en rythme';
        else if (this.duo) hint = this.touch ? 'J1 : touche à gauche · J2 : à droite' : 'J1 : ESPACE · J2 : ENTRÉE';
        else if (shots) hint = p.lock > 0 ? '' : 'Appuie quand le curseur passe dans la zone';
        else if (p.choke > 0) hint = 'Tu t\'étouffes ! Respire entre les gorgées.';
        else if (p.lock > 0 && p.lockKind === 'false') hint = 'Faux départ : attends « BOIS ! » la prochaine fois.';
        else if (p.lock > 0 && p.lockKind === 'glouglou') hint = 'Glouglou ! Lâche quand le verre gronde.';
        else if (p.bubble && sim.t < p.bubble.close) hint = 'Une bulle remonte : arrête de boire !';
        else if (p.hic > 0) hint = 'Hoquet ! Tu tapais trop vite.';
        else if (p.breath / p.lungs < 0.25) hint = 'Plus de souffle : lâche la touche une seconde !';
        else if (players[0].breathing) hint = 'Reprends quand le souffle est dans la zone dorée !';
        else if (p.cul) hint = 'CUL SEC : reste en rythme, chaque gorgée compte double !';
        else if (p.rate > T.band[1]) hint = 'Trop vite : ralentis jusqu\'à la zone dorée.';
        else if (p.rate > 0.5 && p.rate < T.band[0]) hint = 'Plus vite : vise la zone dorée.';
        else hint = this.touch ? 'Tape l\'écran en rythme' : 'Tape ESPACE en rythme';
      } else if (ph === 'countdown') hint = 'Attends « BOIS ! »… pas avant !';
      this.hud.hint(hint);
    }

    // ---------------------------------------------------------------- camera + render
    _resize() {
      const r = this.container.getBoundingClientRect();
      const w = Math.max(1, r.width | 0 || this.container.clientWidth || 800), h = Math.max(1, r.height | 0 || this.container.clientHeight || 450);
      if (w === this.cw && h === this.ch) return;
      this.cw = w; this.ch = h;
      this.gl.setSize(w, h, false);
      if (this.post) {
        const pr = this.gl.getPixelRatio();
        this.post.comp.setPixelRatio(pr); this.post.comp.setSize(w, h);
        this.post.bloom.setSize(Math.round(w * pr / 2), Math.round(h * pr / 2));
        this.post.grade.uniforms.uRes.value.set(w * pr, h * pr);
      }
      this.camera.aspect = w / h;
      this.baseFov = w / h < 1 ? 50 : w / h < 1.4 ? 38 : 30;
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }
    _camera(dt) {
      const ph = this.phase, t = this.time, cam = this.camera;
      const aspect = this.cw / this.ch, portrait = aspect < 1, wideUI = aspect > 1.2;
      const V = (x, y, z) => new THREE.Vector3(x, y, z);
      let pos, look, fov = 1, focus = 0;
      const base = V(0, 1.56, portrait ? 4.4 : 3.0), baseLook = V(0, 1.42, -0.5);
      const head = (i) => this.drinkers[i].head.getWorldPosition(new THREE.Vector3());
      if (ph === 'lobby') {
        // the selected regular, framed on the right of the panel; a slow drift
        const h = head(1), ry = this.drinkers[1].root.rotation.y;
        const f = V(Math.sin(ry), 0, Math.cos(ry)), rt = V(Math.cos(ry), 0, -Math.sin(ry));
        pos = h.clone().addScaledVector(f, wideUI ? 2.5 : 3.2).addScaledVector(rt, 0.15 + Math.sin(t * 0.2) * 0.12).add(V(0, -0.08, 0));
        look = h.clone().addScaledVector(rt, wideUI ? -0.62 : 0).add(V(0, wideUI ? -0.3 : -0.55, 0));
        focus = 0.6;
      } else if (ph === 'versus') {
        // opens on a two-shot across the table, then pushes in on the regular, slightly off-axis
        const h = head(1), ry = this.drinkers[1].root.rotation.y, k = smooth(this.phaseT / 1.4);
        const f = V(Math.sin(ry), 0, Math.cos(ry)), rt = V(Math.cos(ry), 0, -Math.sin(ry));
        const dist = lerp(2.3, portrait ? 1.9 : 1.45, k);
        const closePos = h.clone().addScaledVector(f, dist).addScaledVector(rt, 0.28).add(V(0, 0.02, 0));
        const closeLook = h.clone().addScaledVector(rt, -0.08).add(V(0, -0.2, 0));
        const widePos = V(portrait ? 0.45 : 0.95, 1.66, portrait ? 2.95 : 2.05), wideLook = V(-0.1, 1.28, -0.45);
        pos = widePos.lerp(closePos, k);
        look = wideLook.lerp(closeLook, k);
        fov = portrait ? lerp(1.3, 1.15, k) : 1; // on a phone the two-shot needs the wider gate to frame both drinkers
        focus = lerp(0, 0.8, k);
      } else if (ph === 'ready') {
        const k = smooth(this.phaseT / 1.5);
        pos = V(lerp(-0.6, 0, k), lerp(1.75, base.y + 0.1, k), lerp(2.6, base.z, k));
        look = V(0, lerp(1.2, baseLook.y, k), baseLook.z);
        fov = portrait ? 1.22 : 1;
      } else if (ph === 'countdown') {
        const k = smooth((this.sim.t + CD) / CD);
        pos = V(0, base.y + 0.1 - 0.1 * k, base.z - 0.25 * k); look = baseLook.clone();
        fov = 1 - 0.04 * k;
      } else if (ph === 'drinking') {
        const cul = this.chant && this.chant.startsWith('CUL') ? 1 : 0;
        this._cul = damp(this._cul || 0, cul, 1.5, dt);
        // drift towards whoever leads
        const p = this.sim.p, lead = clamp((p[1].level - p[0].level) * 3, -1, 1);
        this._lead = damp(this._lead || 0, lead, 1, dt);
        pos = base.clone().add(V(-this._lead * 0.18, -0.03 * this._cul, -0.25 - 0.35 * this._cul));
        look = baseLook.clone().add(V(-this._lead * 0.12, 0.05 * this._cul, 0));
        fov = 1 - 0.06 * this._cul;
        focus = 0.3 * this._cul;
      } else if (ph === 'matchEnd') {
        // the final whistle: both drinkers whole in frame (the winner celebrating, the loser in his hands), on the side
        // away from the result panel; a tighter single would always cut the other one in half at the frame edge
        const w = this.sim.winner, wx = this.drinkers[w].root.position.x;
        const panelSide = wideUI ? (w === 0 ? 1 : -1) : 0;
        const drift = Math.sin(this.phaseT * 0.3) * 0.08;
        if (portrait) { pos = V(wx * 0.25 + drift, 1.9, 4.4); look = V(wx * 0.25, 0.75, -0.4); }
        else { pos = V(panelSide * 0.5 + wx * 0.2 + drift, 1.74, 3.25); look = V(panelSide * 0.5 + wx * 0.12, 1.42, -0.4); }
        fov = 1;
        focus = 0.35;
      } else {
        // finish / round result: a two-shot that favours the winner (slow push-in on the last gulp), heads in the top
        // half above the result panel, both drinkers whole in frame
        const w = this.sim.winner, wx = this.drinkers[w].root.position.x;
        const k = ph === 'finish' ? smooth(this.phaseT / 1.1) : 1;
        const two = V(wx * 0.2, portrait ? 1.86 : 1.86, portrait ? 3.9 : 3.0), twoLook = V(wx * 0.15, portrait ? 1.42 : 1.47, -0.4);
        pos = base.clone().lerp(two, k).add(V(Math.sin(this.phaseT * 0.3) * 0.06, 0, 0));
        look = baseLook.clone().lerp(twoLook, k);
        fov = portrait ? 1.12 : ph === 'finish' ? 1 - 0.06 * k : 0.98;
        focus = 0.25 * k;
      }
      if (!this.camInit) { this.camPos.copy(pos); this.camLook.copy(look); this.camInit = true; }
      const rate = ph === 'finish' ? 6 : ph === 'lobby' ? 2.2 : 3;
      for (const a of ['x', 'y', 'z']) { this.camPos[a] = damp(this.camPos[a], pos[a], rate, dt); this.camLook[a] = damp(this.camLook[a], look[a], rate, dt); }
      this.fovK = damp(this.fovK, fov, 3, dt);
      this.focus = damp(this.focus || 0, focus, 2, dt);
      cam.fov = (this.baseFov || 30) * this.fovK; cam.updateProjectionMatrix();
      // handheld sway + shake
      const sw = 0.012, sh = this.shake * 0.02;
      cam.position.set(this.camPos.x + Math.sin(t * 0.7) * sw + Math.sin(t * 1.9) * sw * 0.4 + (Math.random() - 0.5) * sh,
        this.camPos.y + Math.sin(t * 0.9 + 1) * sw * 0.7 + (Math.random() - 0.5) * sh, this.camPos.z);
      cam.lookAt(this.camLook.x + Math.sin(t * 0.5 + 2) * sw * 0.5, this.camLook.y + Math.sin(t * 0.8) * sw * 0.3, this.camLook.z);
      if (this.debugCam) { const c = this.debugCam; cam.position.set(c[0], c[1], c[2]); cam.lookAt(c[3], c[4], c[5]); }
    }
    render(poseOnly) {
      if (this.dead) return;
      this._resize();
      const dt = Math.min(0.05, Math.max(0, this.time - (this._rt || 0))); this._rt = this.time;
      this._placeGlasses(dt);
      for (let i = 0; i < 2; i++) {
        const v = this.vis[i], d = this.drinkers[i], g = this.held[i];
        const shotIdx = g && this.sim.drink.kind === 'shots' ? this.glassSets[i].shots.indexOf(g) : -1;
        d.pose(dt, this.time, v, g, shotIdx >= 0 ? this.shotSlots[i][shotIdx] : this.tableP[i], this.tmp);
        if (g) g.update(dt, this.sim.drink.kind === 'shots' ? (this.shotAnim[i] && this.shotAnim[i].t < this.shotAnim[i].cost ? clamp(1 - this.shotAnim[i].t / (this.shotAnim[i].cost * 0.7), 0, 1) : 1) : v.level, v.foam, v.agitate, v.air, v.rumble + v.jolt * 0.8 + (v.sloshT > 0 ? 0.45 : 0));
      }
      if (poseOnly) return;
      if (this.post) {
        const G = this.post.grade.uniforms;
        G.uTime.value = this.time; G.uFlash.value = this.flash * 0.25; G.uFocus.value = this.focus || 0;
        this.post.comp.render();
      } else this.gl.render(this.scene, this.camera);
    }
  }

  // ------------------------------------------------------------------ 2D view (no WebGL, or ?2d)
  // Same game flow, ladder, HUD and rewards as the 3D game; the pub is drawn on a canvas with the
  // PintGame2D artwork from src/pint.js (borrowed through an adapter object).
  class PintGameFlat extends PintGame3D {
    _initView(container) {
      this.realistic = false;
      const cv = this.canvas = document.createElement('canvas');
      cv.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;display:block;touch-action:none;user-select:none;-webkit-user-select:none;';
      container.appendChild(cv);
      this.ctx = cv.getContext('2d');
      this.cw = 0; this.ch = 0; this.dpr = 1;
      // the artwork's state lives on an adapter that inherits PintGame2D's drawing methods
      const a = this.art = Object.create(Base2D.prototype);
      Object.assign(a, { colors: this.colors, names: this.names, mode: this.mode, time: 0, parts: [], texts: [], phase: 'intro', phaseT: 0, sim: this.sim, shake: 0 });
      a.vis = [a._mkVis(0), a._mkVis(1)];
      this._identities();
    }
    _identities() { super._identities(); if (this.art) this.art.colors = this.colors; }
    _destroyView() { if (this.canvas && this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas); }
    _viewStep(dt) {
      const a = this.art, ph = this.phase;
      a.sim = this.sim; a.time = this.time;
      a.phase = ph === 'drinking' || ph === 'countdown' ? 'drinking' : ph === 'finish' || ph === 'roundEnd' || ph === 'matchEnd' ? 'result' : 'intro';
      // map the 3D pose state onto the 2D drinkers
      for (let i = 0; i < 2; i++) {
        const v = this.vis[i], o = a.vis[i], p = this.sim.p[i];
        o.tilt = clamp(v.drink * v.hold, 0, 1); o.raise = v.arms; o.sad = v.slump; o.pulse = v.gulp;
        o.hic = p.hic > 0 || v.cough > 0.5 ? 0.8 : 0; o.bloat = clamp(v.red * 0.6, 0, 1); o.rate = p.rate;
        for (const b of o.bubbles) { b.y += b.sp * dt * (1 + o.pulse * 2); if (b.y > 1) { b.y = 0; b.x = Math.random() * 1.6 - 0.8; } }
      }
      a._updateParts(dt);
      a.shake = this.shake * 14;
    }
    _act() { /* no full-body clips in 2D */ }
    _headPos(i) {
      const s = this.scale || 1, ox = this.ox || 0, oy = this.oy || 0;
      return [ox + (i === 0 ? 400 : 1200) * s, oy + 300 * s];
    }
    _spill(i, n, kind) { this.art._spray(i, kind === 'nose' || n > 8 ? Math.max(n, 6) : n); }
    _confetti(n) { this.art._confetti(Math.min(n, 160)); }
    _updateParticles() { /* the adapter's particles move in _viewStep */ }
    _placeGlasses() { this.held = [null, null]; }
    _camera() { /* fixed 2D framing */ }
    _resize() {
      const r = this.container.getBoundingClientRect();
      const w = Math.max(1, r.width | 0 || this.container.clientWidth || 800), h = Math.max(1, r.height | 0 || this.container.clientHeight || 450);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (w === this.cw && h === this.ch && dpr === this.dpr) return;
      this.cw = w; this.ch = h; this.dpr = dpr;
      this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    }
    render() {
      if (this.dead) return;
      this._resize();
      const ctx = this.ctx, a = this.art, cw = this.cw, ch = this.ch, W = 1600, H = 900;
      // cover the screen with the bar: on a tall phone the drinkers stay framed side by side
      const s = this.scale = Math.max(cw / W, ch / H) * (cw / ch < 1 ? 0.62 : 1);
      this.ox = (cw - W * s) / 2; this.oy = (ch - H * s) / 2 + (cw / ch < 1 ? ch * 0.06 : 0);
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.fillStyle = '#140c08'; ctx.fillRect(0, 0, cw, ch);
      ctx.save();
      const sh = a.shake;
      ctx.translate(this.ox + (sh ? (Math.random() - 0.5) * sh : 0), this.oy + (sh ? (Math.random() - 0.5) * sh : 0));
      ctx.scale(s, s);
      a.ctx = ctx;
      a._scene(ctx);
      for (let i = 0; i < 2; i++) a._drinker(ctx, i);
      a._drawParts(ctx, 'drop');
      a._counter(ctx);
      a._drawParts(ctx, 'conf');
      ctx.restore();
      // warm vignette so the DOM HUD reads well
      const g = ctx.createRadialGradient(cw / 2, ch * 0.45, Math.min(cw, ch) * 0.3, cw / 2, ch * 0.5, Math.max(cw, ch) * 0.75);
      g.addColorStop(0, 'rgba(10,14,26,0)'); g.addColorStop(1, 'rgba(10,14,26,0.55)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
      if (this.flash > 0) { ctx.fillStyle = `rgba(255,236,190,${(this.flash * 0.35).toFixed(3)})`; ctx.fillRect(0, 0, cw, ch); }
    }
  }

  // public constructor: 3D when possible, else the 2D view of the same game
  function PintGame(container, opts) {
    if (webglOK() && Rugby.PintHUD) {
      try { return new PintGame3D(container, opts); } catch (e) {
        if (root.console) console.warn('3D pint game failed, using 2D', e);
        try { while (container.firstChild) container.removeChild(container.firstChild); } catch (e2) { /* ignore */ }
      }
    }
    if (Rugby.PintHUD) return new PintGameFlat(container, opts);
    return new Base2D(container, opts);
  }
  Rugby.PintGame = PintGame;
  Rugby.PintGame3D = PintGame3D;
  Rugby.PintGameFlat = PintGameFlat;
})(typeof globalThis !== 'undefined' ? globalThis : window);
