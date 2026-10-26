// "3ème mi-temps" in three.js: a cosy French rugby pub at night, two detailed drinkers, real pint
// glasses, and a DOM HUD in the style.css look. Wraps the headless PintSim/PintMatch from
// src/pint.js; falls back to Rugby.PintGame2D when WebGL isn't available.
// Load after vendor/three.min.js and src/pint.js.
(function (root) {
  'use strict';
  const Rugby = root.Rugby = root.Rugby || {};
  const THREE = root.THREE;
  if (typeof window === 'undefined' || typeof document === 'undefined' || !Rugby.PintSim) return;
  const Base2D = Rugby.PintGame2D;
  const { ROUNDS, TUNE } = Rugby.PINT;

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
    const c = canvas(w, h), x = c.getContext('2d');
    x.fillStyle = '#6d5f52'; x.fillRect(0, 0, w, h);
    const bw = 128, bh = 42, gap = 6;
    for (let row = 0; row * bh < h; row++) {
      const off = row % 2 ? bw / 2 : 0;
      for (let col = -1; col * bw < w + bw; col++) {
        const X = col * bw + off + gap / 2, Y = row * bh + gap / 2;
        const t = rnd();
        const base = t < 0.15 ? [96, 44, 30] : t < 0.3 ? [140, 70, 44] : [120, 56, 36];
        const k = 0.8 + rnd() * 0.35;
        x.fillStyle = `rgb(${base[0] * k | 0},${base[1] * k | 0},${base[2] * k | 0})`;
        x.fillRect(X, Y, bw - gap, bh - gap);
        for (let i = 0; i < 60; i++) {
          x.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,200,160,0.08)';
          x.fillRect(X + rnd() * (bw - gap), Y + rnd() * (bh - gap), 1 + rnd() * 4, 1 + rnd() * 3);
        }
        const g = x.createLinearGradient(0, Y, 0, Y + bh - gap);
        g.addColorStop(0, 'rgba(255,255,255,0.07)'); g.addColorStop(1, 'rgba(0,0,0,0.18)');
        x.fillStyle = g; x.fillRect(X, Y, bw - gap, bh - gap);
      }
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
    constructor(scene, renderer, colors) {
      this.scene = scene; this.colors = colors; this.t = 0;
      this.anim = [];
      SEEDR = 4242;
      this.buildRoom(renderer);
      this.buildBar();
      this.buildBackBar();
      this.buildDecor();
      this.buildLights();
      this.buildPatrons();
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
      // floor: worn oak planks
      const fc = woodCanvas(1024, 1024, { base: '#6a4426', plank: 96, len: 700, gap: 'rgba(15,8,3,0.8)' });
      const ft = tex(fc, { repeat: [3, 3] }); ft.anisotropy = aniso;
      const fb = tex(fc, { repeat: [3, 3], color: false });
      this.floorMat = new THREE.MeshStandardMaterial({ map: ft, bumpMap: fb, bumpScale: 0.004, roughness: 0.42, metalness: 0, envMapIntensity: 0.6 });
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
    buildBar() {
      const darkWood = tex(woodCanvas(1024, 256, { base: '#4a2a16', plank: 64, gap: 'rgba(0,0,0,0.35)' }), { repeat: [3, 1] });
      this.topMat = new THREE.MeshStandardMaterial({ map: darkWood, roughness: 0.22, metalness: 0, envMapIntensity: 1.2 });
      const panel = panelCanvas(2048, 256, 12, 1, '#3d2213');
      const frontMat = new THREE.MeshStandardMaterial({ map: tex(panel), bumpMap: tex(panel, { color: false }), bumpScale: 0.01, roughness: 0.45, envMapIntensity: 0.7 });
      this.brass = new THREE.MeshStandardMaterial({ color: 0xd9a84e, metalness: 1, roughness: 0.25 });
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
      this.buildTapTower(0, -1.7, ['#c8102e', '#1e5bff', '#f5c542'], ['KRO', 'XV', 'IPA']);
      this.buildTapTower(-2.4, -1.75, ['#2e7d32', '#ffffff'], ['BLA', 'CID']);
      this.buildTapTower(2.4, -1.75, ['#6d2c8a', '#d9530f'], ['AMB', 'RSE']);
      // drip trays + a few glasses on the bar
      const tray = new THREE.MeshStandardMaterial({ color: 0x8a8f96, metalness: 1, roughness: 0.35 });
      for (const x of [0, -2.4, 2.4]) this.mesh(new THREE.BoxGeometry(0.5, 0.02, 0.16), tray, x, 1.105, -1.62);
    }
    buildTapTower(x, z, cols, labels) {
      const g = new THREE.Group(); g.position.set(x, 1.1, z); this.scene.add(g);
      const n = cols.length;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.36, 20), this.brass); col.position.y = 0.18; col.castShadow = true; g.add(col);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.14 * n + 0.08, 16), this.brass); bar.rotation.z = Math.PI / 2; bar.position.y = 0.36; bar.castShadow = true; g.add(bar);
      for (const s of [-1, 1]) { const cap = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), this.brass); cap.position.set(s * (0.07 * n + 0.04), 0.36, 0); g.add(cap); }
      for (let i = 0; i < n; i++) {
        const tx = (i - (n - 1) / 2) * 0.14;
        const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.1, 10), this.brass); sp.position.set(tx, 0.31, 0.03); sp.rotation.x = 0.4; g.add(sp);
        // handle with a printed badge
        const c = canvas(64, 128), cx = c.getContext('2d');
        cx.fillStyle = cols[i]; cx.fillRect(0, 0, 64, 128);
        cx.fillStyle = 'rgba(255,255,255,0.9)'; cx.font = `400 34px ${DISPLAY}`; cx.textAlign = 'center'; cx.textBaseline = 'middle';
        cx.save(); cx.translate(32, 64); cx.rotate(-Math.PI / 2); cx.fillStyle = cols[i] === '#ffffff' ? '#222' : '#fff'; cx.fillText(labels[i], 0, 2); cx.restore();
        const hm = new THREE.MeshPhysicalMaterial({ map: tex(c), roughness: 0.25, clearcoat: 1 });
        const h = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.011, 0.2, 14), hm);
        h.position.set(tx, 0.48, 0.02); h.rotation.y = Math.PI / 2; h.castShadow = true; g.add(h);
        const knob = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 8), hm); knob.position.set(tx, 0.585, 0.02); g.add(knob);
      }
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
      // shelves with LED strips underneath and bottles on top
      const shelfMat = new THREE.MeshStandardMaterial({ color: 0x3a2213, roughness: 0.35 });
      const led = new THREE.MeshBasicMaterial({ color: 0xffc98a, toneMapped: false });
      const shelfY = [1.42, 1.9];
      for (const y of shelfY) {
        this.mesh(new THREE.BoxGeometry(5.3, 0.04, 0.26), shelfMat, 0, y, -3.27, true);
        this.mesh(new THREE.BoxGeometry(5.2, 0.008, 0.02), led, 0, y - 0.024, -3.2, false);
      }
      for (const s of [-1, 1]) for (const y of shelfY) { const br = this.mesh(new THREE.BoxGeometry(0.03, 0.08, 0.2), this.brass, s * 2.62, y - 0.05, -3.27); br.castShadow = false; }
      this.buildBottles(shelfY.concat([0.995]));
      // little LED warm lights
      for (const x of [-1.8, 0, 1.8]) { const l = new THREE.PointLight(0xffb070, 0.5, 2.2, 2); l.position.set(x, 1.36, -3.1); this.scene.add(l); }
    }
    buildBottles(levels) {
      const profiles = {
        wine: [[0, 0], [0.036, 0], [0.037, 0.005], [0.037, 0.2], [0.03, 0.235], [0.014, 0.27], [0.013, 0.33], [0.015, 0.335], [0.015, 0.345], [0, 0.345]],
        spirit: [[0, 0], [0.042, 0], [0.044, 0.006], [0.044, 0.17], [0.04, 0.19], [0.018, 0.215], [0.016, 0.26], [0.018, 0.27], [0, 0.27]],
        squat: [[0, 0], [0.05, 0], [0.052, 0.008], [0.052, 0.12], [0.045, 0.14], [0.02, 0.16], [0.018, 0.2], [0.02, 0.21], [0, 0.21]],
        liqueur: [[0, 0], [0.03, 0], [0.032, 0.005], [0.034, 0.12], [0.038, 0.17], [0.03, 0.2], [0.012, 0.23], [0.011, 0.29], [0.013, 0.3], [0, 0.3]],
      };
      const geos = {}; for (const k in profiles) geos[k] = lathe(profiles[k], 20, 0);
      const glassCols = [0x2d6b3a, 0x6b3a14, 0xdfeee6, 0x2a4f8a, 0x9a5a12, 0x5a1520, 0xc8d8c0, 0x1e3a22];
      const mats = glassCols.map((c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, transparent: true, opacity: 0.78, envMapIntensity: 2.2 }));
      // labels
      const labelMats = [];
      const labelText = ['RHUM', 'COGNAC', 'PASTIS', 'WHISKY', 'GIN', 'ARMAGNAC', 'CHARTREUSE', 'VODKA'];
      for (let i = 0; i < 8; i++) {
        const c = canvas(128, 64), x = c.getContext('2d');
        x.fillStyle = ['#efe4c8', '#1d1d1d', '#f5c542', '#ffffff', '#b8202a', '#e8d7a8', '#204a2a', '#d9d9d9'][i]; x.fillRect(0, 0, 128, 64);
        x.fillStyle = ['#7a1a1a', '#d9b25a', '#1a3a7a', '#333', '#fff', '#5a3010', '#e8d38a', '#1a3a7a'][i];
        x.font = `400 24px ${DISPLAY}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(labelText[i], 64, 34);
        x.fillRect(10, 8, 108, 2); x.fillRect(10, 54, 108, 2);
        labelMats.push(new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.7 }));
      }
      const kinds = Object.keys(profiles);
      for (const y of levels) {
        const z = y < 1 ? -3.08 : -3.27;
        let x = -2.55;
        while (x < 2.55) {
          const kind = kinds[(rnd() * kinds.length) | 0];
          const s = 0.85 + rnd() * 0.3;
          const w = (kind === 'squat' ? 0.11 : kind === 'spirit' ? 0.1 : 0.08) * s;
          if (y < 1 && Math.abs(x) < 0.5) { x += 0.5; continue; } // gap behind the central tap
          const b = new THREE.Mesh(geos[kind], mats[(rnd() * mats.length) | 0]);
          b.scale.setScalar(s); b.position.set(x + w / 2, y + 0.02, z + (rnd() - 0.5) * 0.06);
          b.castShadow = false; this.scene.add(b);
          if (rnd() < 0.8) {
            const top = profiles[kind][3][1] * s;
            const lab = new THREE.Mesh(new THREE.CylinderGeometry(profiles[kind][3][0] * s * 1.03, profiles[kind][3][0] * s * 1.03, top * 0.38, 20, 1, true, -Math.PI * 0.45, Math.PI * 0.9), labelMats[(rnd() * 8) | 0]);
            lab.position.set(b.position.x, y + 0.02 + top * 0.42, b.position.z); this.scene.add(lab);
          }
          x += w + 0.02 + rnd() * 0.04;
        }
      }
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
      this.neonLight = new THREE.PointLight(0xff3b6b, 1.6, 4.5, 2); this.neonLight.position.set(0, 2.8, -3.0); this.scene.add(this.neonLight);
      // TV on a bracket, showing a match
      const tvg = new THREE.Group(); tvg.position.set(3.05, 2.5, -3.2); tvg.rotation.y = -0.35; this.scene.add(tvg);
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.62, 0.06), new THREE.MeshStandardMaterial({ color: 0x08080a, roughness: 0.35, metalness: 0.3 })); body.castShadow = true; tvg.add(body);
      this.tvCanvas = canvas(512, 288); this.tvTex = tex(this.tvCanvas); this.drawTV(0);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.56), new THREE.MeshBasicMaterial({ map: this.tvTex, toneMapped: false })); scr.position.z = 0.032; tvg.add(scr);
      const tvl = new THREE.PointLight(0x7fd8a0, 0.5, 3, 2); tvl.position.set(2.8, 2.4, -2.7); this.scene.add(tvl);
      this.tvLight = tvl;
      // framed jerseys + photos on the back wall (left), a chalkboard on the right
      this.frame(-3.2, 2.55, 0.62, 0.72, (x, w, h) => this.drawFramedJersey(x, w, h, c0, '#14285a', '10'));
      this.frame(-2.35, 2.75, 0.5, 0.36, (x, w, h) => this.drawPhoto(x, w, h, 1));
      this.frame(-2.35, 2.28, 0.5, 0.36, (x, w, h) => this.drawPhoto(x, w, h, 2));
      this.frame(-3.95, 2.3, 0.62, 0.72, (x, w, h) => this.drawFramedJersey(x, w, h, c1, '#111111', '9'));
      this.frame(3.85, 1.65, 0.7, 0.95, (x, w, h) => this.drawChalk(x, w, h), 0x3a2414, -0.2);
      this.frame(2.0, 2.98, 0.5, 0.36, (x, w, h) => this.drawPhoto(x, w, h, 3));
      // a rugby ball on the back bar
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.1, 24, 16), new THREE.MeshStandardMaterial({ map: tex(this.ballCanvas()), roughness: 0.6 }));
      ball.scale.set(1.45, 0.92, 0.92); ball.rotation.z = 0.25; ball.position.set(-1.25, 1.07, -3.12); ball.castShadow = true; this.scene.add(ball);
      // bunting: strings of pennants in club colours
      const flagCols = [c0, '#ffffff', c1, '#f5c542'];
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
      for (const x of [-3.1, -1.55, 1.55, 3.1]) {
        const y = 2.55, z = -2.0;
        const grp = new THREE.Group(); grp.position.set(x, y, z); this.scene.add(grp);
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 3.6 - y, 6), cordM); cord.position.y = (3.6 - y) / 2 + 0.2; grp.add(cord);
        const sh = new THREE.Mesh(shadeGeo, shadeMat); sh.castShadow = true; grp.add(sh);
        const inner = new THREE.Mesh(shadeGeo, shadeIn); inner.scale.setScalar(0.98); grp.add(inner);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12), bulbMat); bulb.position.y = 0.02; grp.add(bulb);
        const gl = glowSprite(glowT, 0.9, 0.55); gl.position.y = -0.02; grp.add(gl);
        const l = new THREE.PointLight(0xffb066, 1.1, 5.5, 2); l.position.set(x, y - 0.1, z); this.scene.add(l);
        this.lamps.push({ grp, ph: rnd() * 6 });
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
      lines.forEach(([a, b], i) => { x.fillStyle = i % 2 ? '#f7d58a' : '#f2efe6'; x.fillText(a, 22, 92 + i * 34); x.textAlign = 'right'; x.fillText(b, w - 22, 92 + i * 34); x.textAlign = 'left'; });
      x.fillStyle = '#ff9a9a'; x.font = `400 26px ${DISPLAY}`; x.textAlign = 'center'; x.fillText('HAPPY HOUR 18H-20H', w / 2, h - 26);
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
      x.shadowColor = `rgba(255,40,100,${a})`; x.shadowBlur = 40;
      x.strokeStyle = `rgba(255,70,120,${a * 0.9})`; x.lineWidth = 14; x.strokeText(txt, W / 2, H / 2 + 8);
      x.shadowBlur = 14; x.strokeStyle = `rgba(255,140,170,${a})`; x.lineWidth = 6; x.strokeText(txt, W / 2, H / 2 + 8);
      x.shadowBlur = 0; x.strokeStyle = `rgba(255,235,240,${a})`; x.lineWidth = 2.2; x.strokeText(txt, W / 2, H / 2 + 8);
      // underline with a little rugby ball
      x.shadowColor = `rgba(80,160,255,${a})`; x.shadowBlur = 24; x.strokeStyle = `rgba(140,200,255,${a})`; x.lineWidth = 6;
      x.beginPath(); x.moveTo(170, H - 26); x.lineTo(W / 2 - 50, H - 26); x.moveTo(W / 2 + 50, H - 26); x.lineTo(W - 170, H - 26); x.stroke();
      x.beginPath(); x.ellipse(W / 2, H - 26, 34, 18, 0, 0, 7); x.stroke();
      x.lineWidth = 2; x.strokeStyle = `rgba(235,245,255,${a})`; x.beginPath(); x.ellipse(W / 2, H - 26, 34, 18, 0, 0, 7); x.stroke();
      x.shadowBlur = 0;
      if (this.neonTex) this.neonTex.needsUpdate = true;
    }
    drawTV(t) {
      const c = this.tvCanvas, x = c.getContext('2d'), W = c.width, H = c.height;
      for (let i = 0; i < 10; i++) { x.fillStyle = i % 2 ? '#2f8a3a' : '#2a7d34'; x.fillRect(i * W / 10, 0, W / 10 + 1, H); }
      x.strokeStyle = 'rgba(255,255,255,0.85)'; x.lineWidth = 2;
      for (const u of [0.08, 0.5, 0.92]) { x.beginPath(); x.moveTo(W * u, 0); x.lineTo(W * u, H); x.stroke(); }
      x.setLineDash([8, 8]); for (const u of [0.3, 0.7]) { x.beginPath(); x.moveTo(W * u, 0); x.lineTo(W * u, H); x.stroke(); } x.setLineDash([]);
      for (let i = 0; i < 14; i++) {
        const px = W * (0.3 + 0.4 * (0.5 + 0.5 * Math.sin(t * 0.4 + i * 1.7))) + Math.sin(t * 1.3 + i) * 30, py = H * (0.15 + (i % 7) * 0.12) + Math.cos(t * 0.9 + i) * 10;
        x.fillStyle = i < 7 ? '#1e5bff' : '#e8e8e8'; x.beginPath(); x.arc(px, py, 6, 0, 7); x.fill();
      }
      x.fillStyle = '#c69a4a'; x.beginPath(); x.ellipse(W * (0.5 + 0.2 * Math.sin(t * 0.5)), H * 0.5, 5, 3.5, 0.4, 0, 7); x.fill();
      x.fillStyle = 'rgba(8,12,24,0.85)'; x.fillRect(12, 12, 170, 30);
      x.fillStyle = '#f5c542'; x.fillRect(12, 12, 6, 30);
      x.fillStyle = '#fff'; x.font = `400 24px ${DISPLAY}`; x.textBaseline = 'middle'; x.fillText('TOU 21 - 17 SFP', 26, 28);
      x.fillStyle = 'rgba(0,0,0,0.15)'; for (let y = 0; y < H; y += 3) x.fillRect(0, y, W, 1);
      this.tvTex && (this.tvTex.needsUpdate = true);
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
        const mt = new THREE.Mesh(new THREE.CircleGeometry(0.055, 32), matM); mt.rotation.x = -Math.PI / 2; mt.rotation.z = s; mt.position.set(s * 0.17, this.tableY + 0.002, 0.12); mt.receiveShadow = true; g.add(mt);
      }
      this.barrel = g;
    }
    update(dt, excite, chant) {
      this.t += dt;
      const t = this.t;
      for (const f of this.flags) f.m.rotation.x = Math.sin(t * 1.4 + f.ph) * 0.18;
      for (const l of this.lamps) l.grp.rotation.z = Math.sin(t * 0.7 + l.ph) * 0.015;
      // neon flicker
      if (!this._nf) this._nf = 0;
      this._nf -= dt;
      if (this._nf < 0) {
        const off = Math.random() < 0.12;
        this.drawNeon(!off);
        this.neonLight.intensity = off ? 0.3 : 1.6;
        this.neonGlow.material.opacity = off ? 0.05 : 0.25;
        this._nf = off ? 0.05 + Math.random() * 0.08 : 1.5 + Math.random() * 4;
      }
      this._tvT = (this._tvT || 0) + dt;
      if (this._tvT > 0.12) { this._tvT = 0; this.drawTV(t); this.tvLight.intensity = 0.4 + Math.random() * 0.2; }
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

  // ------------------------------------------------------------------ the glass of beer
  const GLASS_PROFILE = [[0.031, 0], [0.033, 0.03], [0.037, 0.08], [0.041, 0.115], [0.0455, 0.128], [0.0445, 0.14], [0.0435, 0.158]];
  const GLASS_H = 0.158, GLASS_IN = 0.0028, GLASS_BASE = 0.012;
  const rInner = (y) => {
    const P = GLASS_PROFILE;
    if (y <= P[0][1]) return P[0][0] - GLASS_IN;
    for (let i = 1; i < P.length; i++) if (y <= P[i][1]) return lerp(P[i - 1][0], P[i][0], (y - P[i - 1][1]) / (P[i][1] - P[i - 1][1])) - GLASS_IN;
    return P[P.length - 1][0] - GLASS_IN;
  };
  // level (0..1 of the drink) → liquid height in the glass, accounting for the taper
  const LEVEL_TOP = 0.135;
  const VOL = (() => {
    const N = 120, ys = [], cum = [0];
    for (let i = 0; i <= N; i++) ys.push(GLASS_BASE + (LEVEL_TOP - GLASS_BASE) * i / N);
    for (let i = 1; i <= N; i++) { const r = rInner((ys[i] + ys[i - 1]) / 2); cum.push(cum[i - 1] + r * r * (ys[i] - ys[i - 1])); }
    return { ys, cum, total: cum[N] };
  })();
  function levelHeight(l) {
    const target = clamp(l, 0, 1) * VOL.total, c = VOL.cum;
    for (let i = 1; i < c.length; i++) if (c[i] >= target) return lerp(VOL.ys[i - 1], VOL.ys[i], (target - c[i - 1]) / Math.max(1e-9, c[i] - c[i - 1]));
    return LEVEL_TOP;
  }

  class Glass {
    constructor(scene, envMap) {
      this.g = new THREE.Group(); scene.add(this.g);
      const P = GLASS_PROFILE;
      const outer = [[0, 0]].concat(P, [[P[P.length - 1][0] - GLASS_IN * 0.5, GLASS_H + 0.0015]]);
      const inner = P.slice().reverse().map(([r, y]) => [r - GLASS_IN, Math.max(GLASS_BASE, y)]);
      const prof = outer.concat(inner, [[0, GLASS_BASE]]);
      const gm = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.02, transparent: true, opacity: 0.12, clearcoat: 1, clearcoatRoughness: 0.02,
        envMapIntensity: 2.6, depthWrite: false, side: THREE.DoubleSide, reflectivity: 1 });
      gm.onBeforeCompile = (sh) => { // fresnel: the edges of the glass read brighter and more opaque
        sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>',
          'float fr = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.5);\n gl_FragColor.rgb += vec3(0.12) * fr; gl_FragColor.a = clamp(gl_FragColor.a + fr * 0.45, 0.0, 1.0);\n#include <dithering_fragment>');
      };
      this.glass = new THREE.Mesh(lathe(prof, 40, 0), gm); this.glass.renderOrder = 5; this.glass.castShadow = true;
      this.g.add(this.glass);
      // beer + foam: the same inner volume, clipped by world-space planes so the surface stays level
      this.pLiq = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
      this.pFoamLo = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      this.pFoamHi = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
      const volPts = [[0, GLASS_BASE + 0.0005], [rInner(GLASS_BASE) * 0.985, GLASS_BASE + 0.0005]].concat(P.filter((p) => p[1] > GLASS_BASE).map(([r, y]) => [(r - GLASS_IN) * 0.985, y]), [[0, GLASS_H]]);
      const volGeo = lathe(volPts, 40, 0);
      this.beerMat = new THREE.MeshStandardMaterial({ color: 0xd8820e, emissive: 0x7a3400, emissiveIntensity: 0.45, roughness: 0.15, metalness: 0,
        clippingPlanes: [this.pLiq], clipShadows: true, side: THREE.DoubleSide, envMapIntensity: 1.4 });
      this.beer = new THREE.Mesh(volGeo, this.beerMat); this.beer.castShadow = true; this.g.add(this.beer);
      this.foamMat = new THREE.MeshStandardMaterial({ color: 0xfff3da, emissive: 0x3a2a14, emissiveIntensity: 0.3, roughness: 0.85,
        clippingPlanes: [this.pFoamLo, this.pFoamHi], clipShadows: true, side: THREE.DoubleSide });
      this.foam = new THREE.Mesh(volGeo, this.foamMat); this.foam.scale.set(1.005, 1, 1.005); this.g.add(this.foam);
      // bubbles
      const N = 70, pos = new Float32Array(N * 3);
      this.bub = [];
      for (let i = 0; i < N; i++) { const b = { a: Math.random() * 6.3, r: Math.random(), y: Math.random() * GLASS_H, sp: 0.02 + Math.random() * 0.04 }; this.bub.push(b); }
      const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const bc = canvas(32, 32), bx = bc.getContext('2d'); bx.strokeStyle = 'rgba(255,250,230,0.95)'; bx.lineWidth = 3; bx.beginPath(); bx.arc(16, 16, 11, 0, 7); bx.stroke();
      this.bubbles = new THREE.Points(bg, new THREE.PointsMaterial({ size: 0.004, map: tex(bc), transparent: true, depthWrite: false, clippingPlanes: [this.pLiq], color: 0xfff0c8 }));
      this.bubbles.renderOrder = 4; this.g.add(this.bubbles);
      this.level = 1; this.foamAmt = 0.6;
      this._v = new THREE.Vector3();
    }
    setScale(s) { this.g.scale.setScalar(s); this.s = s; }
    // level 0..1, foam 0..1, called after the group's world matrix is up to date
    update(dt, level, foam, agitate) {
      this.level = level;
      this.g.updateMatrixWorld(true);
      const h = levelHeight(level);
      const show = level > 0.003;
      this.beer.visible = show; this.bubbles.visible = show;
      const fh = (level > 0.003 ? 0.008 + 0.016 * foam : 0.002) * Math.min(1, 0.35 + level * 3);
      this.foam.visible = level > -1;
      const surf = this._v.set(0, h, 0).applyMatrix4(this.g.matrixWorld).y;
      const sc = this.g.matrixWorld.elements[5] !== undefined ? new THREE.Vector3().setFromMatrixScale(this.g.matrixWorld).y : 1;
      this.pLiq.constant = show ? surf : -10;
      this.pFoamLo.constant = -(show ? surf : -10);
      this.pFoamHi.constant = show ? surf + fh * sc : (level > -1 ? this._v.set(0, GLASS_BASE + 0.002, 0).applyMatrix4(this.g.matrixWorld).y : -10);
      if (!show) { this.pFoamLo.constant = 10; } // empty: only a thin trace would remain, hide
      // bubbles rise in glass space
      const p = this.bubbles.geometry.attributes.position;
      for (let i = 0; i < this.bub.length; i++) {
        const b = this.bub[i];
        b.y += b.sp * dt * (1 + agitate * 3);
        if (b.y > h) { b.y = GLASS_BASE + 0.002; b.a = Math.random() * 6.3; b.r = Math.random(); }
        const rr = rInner(b.y) * 0.9 * Math.sqrt(b.r);
        p.setXYZ(i, Math.cos(b.a) * rr, b.y, Math.sin(b.a) * rr);
      }
      p.needsUpdate = true;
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
        this.grip.scale.set(this.hs, 1, 1);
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
          // free arm: hang / rest on the barrel / punch the air
          const rest = tmp.v8.set(arm.s * 0.3 * L.W / 1.16, 0.98 * L.height - s.slump * 0.08, 0.1 + s.breathHand * 0.12);
          const up = tmp.v9.set(arm.s * (0.38 + 0.03 * Math.sin(t * 6 + arm.s)), 2.0 * L.height + Math.sin(t * 9 + arm.s) * 0.04, 0.12);
          T = rest.lerp(up, s.arms);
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

  // the realistic mocap athlete as a drinker (src/athlete3d.js): idle mocap + IK arms, spine and head on top, expressions by morphs
  class AthleteDrinker {
    constructor(scene, look, kit, side, who) {
      this.look = look; this.side = side; this.hs = -side;
      const A = Rugby.Athlete;
      const rig = this.rig = A.create();
      const c = rig.shirtCanvas.getContext('2d');
      if (Rugby.Kit) Rugby.Kit.drawShirt(c, { main: kit.main, stripe: kit.hoop, text: '#ffffff' }, who === 1 ? 'hoops' : 'band', { name: who === 1 ? 'Jean-Mi' : 'Toi', num: look.num || 7 }, { short: who === 1 ? 'JM' : '7S' });
      else { c.fillStyle = kit.main; c.fillRect(0, 0, 512, 512); }
      rig.shirtTex.needsUpdate = true;
      rig.setKit({ shorts: '#26324a', socks: kit.main, stripe: kit.trim, boot: '#2a1d14', sole: '#d8d2c4' });
      const al = A.lookFor({ name: who === 1 ? 'Jean-Michel Larrieu' : 'Thomas Ramos', nat: 'FRA', pos: who === 1 ? 'PR' : 'FL' });
      if (who === 1) Object.assign(al, { skin: '#d9a07e', hair: '#8a4f2c', style: 'bald', beard: 'full', heavy: 1, african: 0, asian: 0, face: 0.9, nose: 0.8, height: 0.98, iris: '#5b3a20' });
      else Object.assign(al, { skin: '#e2ae8a', hair: '#24170f', style: 'short', beard: 'stubble', heavy: 0.25, african: 0, asian: 0, height: 1.0, iris: '#4f78a8' });
      rig.setLook(al);
      this.baseSkin = new THREE.Color(al.skin).convertSRGBToLinear();
      this.root = new THREE.Group(); this.root.add(rig.group); scene.add(this.root);
      rig.play('Idle_Loop', { loop: true, fade: 0.0001, at: Math.random() * 2 });
      rig.locomote(0, 0.016); rig.update(0.016);
      this.head = rig.bone.head;
      // mouth anchor in the head bone's space, from the eye positions of the rest pose
      rig.mesh.updateMatrixWorld(true);
      const E = Rugby.ATHLETE.eyes, mouth = new THREE.Vector3((E[0][0] + E[1][0]) / 2, (E[0][1] + E[1][1]) / 2 - 0.078, (E[0][2] + E[1][2]) / 2 + 0.035).multiplyScalar(al.height);
      this.mouthAnchor = new THREE.Object3D();
      this.head.add(this.mouthAnchor);
      this.mouthAnchor.position.copy(this.head.worldToLocal(mouth.applyMatrix4(rig.group.matrixWorld)));
      const b = rig.bone, wp = (o) => o.getWorldPosition(new THREE.Vector3());
      this.len = {};
      for (const k of ['L', 'R']) this.len[k] = [wp(b['upper_arm_' + k]).distanceTo(wp(b['forearm_' + k])), wp(b['forearm_' + k]).distanceTo(wp(b['hand_' + k]))];
      this.blinkT = 2 + Math.random() * 3; this.blink = 0;
      this._q = new THREE.Quaternion(); this._q2 = new THREE.Quaternion(); this._v = [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector3());
    }
    // rotate a bone (after the mixer) so that its child moves from `from` to `to` (world points), keeping the joint at its origin
    aim(bone, from, to) {
      const o = bone.getWorldPosition(this._v[0]);
      const d0 = this._v[1].subVectors(from, o).normalize(), d1 = this._v[2].subVectors(to, o).normalize();
      const q = this._q.setFromUnitVectors(d0, d1);
      const wq = bone.getWorldQuaternion(this._q2);
      const pq = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
      bone.quaternion.copy(pq.multiply(q.multiply(wq)));
      bone.updateMatrixWorld(true);
    }
    ik(k, T, pole) {
      const b = this.rig.bone, ua = b['upper_arm_' + k], fa = b['forearm_' + k], ha = b['hand_' + k];
      const [a, bl] = this.len[k];
      const S = ua.getWorldPosition(new THREE.Vector3());
      const d = new THREE.Vector3().subVectors(T, S);
      let dist = d.length(); const maxR = (a + bl) * 0.995;
      if (dist > maxR) { d.multiplyScalar(maxR / dist); dist = maxR; }
      dist = Math.max(dist, Math.abs(a - bl) + 0.01);
      const n = d.clone().normalize();
      const cosA = clamp((a * a + dist * dist - bl * bl) / (2 * a * dist), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
      const p = pole.clone().addScaledVector(n, -pole.dot(n)).normalize();
      const Ed = S.clone().addScaledVector(n, a * cosA).addScaledVector(p, a * sinA);
      this.aim(ua, fa.getWorldPosition(new THREE.Vector3()), Ed);
      this.aim(fa, ha.getWorldPosition(new THREE.Vector3()), S.clone().add(d));
    }
    pose(dt, t, s, glass, tableP, tmp) {
      const rig = this.rig, X = tmp.axX || (tmp.axX = new THREE.Vector3(1, 0, 0)), Y = tmp.axY || (tmp.axY = new THREE.Vector3(0, 1, 0)), Z = tmp.axZ || (tmp.axZ = new THREE.Vector3(0, 0, 1));
      rig.locomote(0, dt);
      rig.update(dt);
      // body: lean back to drink, slump when beaten, jolt on a hiccup, cough
      const back = -(0.05 + 0.32 * (s.tilt || 0) / 1.6) * s.drink - s.back * 0.08;
      rig.turn('spine_002', X, back * 0.5 + s.slump * 0.25 - s.jolt * 0.06);
      rig.turn('spine_003', X, back * 0.5 + s.slump * 0.2 + s.cough * Math.sin(t * 28) * 0.05);
      rig.turn('spine_003', Z, Math.sin(t * 0.5 + this.side) * 0.015 + s.arms * Math.sin(t * 7) * 0.04);
      const hb = -(0.1 + 0.55 * (s.tilt || 0) / 1.6) * s.drink;
      rig.turn('neck', X, hb * 0.45 + s.slump * 0.2 - s.arms * 0.15);
      rig.turn('head', X, hb * 0.55 + s.slump * 0.3 - s.jolt * 0.2 - s.arms * 0.15 + Math.sin(t * 26) * s.cough * 0.05);
      rig.turn('head', Y, -this.side * 0.35 * s.look * (1 - s.drink));
      // face: blinks, squint, mouth, smile when celebrating, flushed skin
      this.blinkT -= dt;
      if (this.blinkT < 0) { this.blink = 1; this.blinkT = 2.5 + Math.random() * 3; }
      this.blink = Math.max(0, this.blink - dt * 7);
      rig.express({ blink: Math.max(Math.sin(this.blink * Math.PI), s.squint * 0.75), open: clamp(s.mouth * 0.9 + s.gulp * 0.3, 0, 1), smile: s.arms * 0.8 + s.look * 0.05 });
      rig.U.uSkin.value.copy(this.baseSkin).lerp(tmp.redCol, s.red * 0.3);
      this.root.updateMatrixWorld(true);
      // glass: table -> chest -> mouth (same path as the drawn drinker)
      const chest = tmp.v1.set(this.hs * 0.12, 1.22 - s.slump * 0.12, 0.3).applyMatrix4(this.root.matrixWorld);
      const mouth = this.mouthAnchor.getWorldPosition(tmp.v2);
      const q = tmp.q1.setFromEuler(tmp.e.set(0, this.root.rotation.y, 0));
      const tiltQ = tmp.q2.setFromAxisAngle(tmp.ax.set(1, 0, 0), -s.tilt);
      const sc = glass.s || 1;
      const rimLocal = tmp.v3.set(0, GLASS_H * sc, -GLASS_PROFILE[GLASS_PROFILE.length - 1][0] * sc).applyQuaternion(tmp.q3.copy(q).multiply(tiltQ));
      const drinkP = tmp.v4.copy(mouth).sub(rimLocal).add(tmp.v5.set(0, 0, 0.006).applyQuaternion(q));
      const pos = tmp.v6.copy(tableP).lerp(chest, s.hold).lerp(drinkP, s.drink);
      if (s.slam) pos.y += s.slam;
      glass.g.position.copy(pos);
      glass.g.quaternion.copy(q).multiply(tiltQ);
      if (s.tableTilt) glass.g.quaternion.copy(q);
      glass.g.updateMatrixWorld(true);
      // arms: the holding hand wraps the glass from the outside; the other hangs, or punches the air
      const hold = this.hs > 0 ? 'L' : 'R', free = hold === 'L' ? 'R' : 'L';
      const rootQ = this.root.getWorldQuaternion(this._q);
      if (s.grip > 0.5) {
        const grip = tmp.v7.set(this.hs * 0.07, GLASS_H * sc * 0.45, 0.0).applyMatrix4(glass.g.matrixWorld);
        this.ik(hold, grip, new THREE.Vector3(this.hs * 0.8, -0.7, -0.3).applyQuaternion(rootQ).normalize());
      }
      if (s.arms > 0.02 || s.grip <= 0.5) {
        const fs = free === 'L' ? 1 : -1;
        for (const [k, sg] of s.grip > 0.5 ? [[free, fs]] : [['L', 1], ['R', -1]]) {
          const up = tmp.v8.set(sg * (0.36 + 0.03 * Math.sin(t * 6 + sg)), 2.0 + Math.sin(t * 9 + sg) * 0.04, 0.1).applyMatrix4(this.root.matrixWorld);
          const S = rig.bone['upper_arm_' + k].getWorldPosition(tmp.v9);
          const T = new THREE.Vector3().copy(S).lerp(up, 1);
          if (s.arms > 0.02) this.ik(k, T.lerp(rig.bone['hand_' + k].getWorldPosition(new THREE.Vector3()), 1 - s.arms), new THREE.Vector3(sg * 0.8, -0.4, -0.6).applyQuaternion(rootQ).normalize());
        }
      }
    }
  }

  // ------------------------------------------------------------------ HUD
  const HUD_HTML = (names, mode, diffLabel) => `
    <div class="pg-vignette"></div>
    <div class="pg-top">
      ${[0, 1].map((i) => `
      <div class="pg-card pg-p${i}">
        <div class="pg-head"><span class="pg-name">${names[i]}</span><span class="pg-pips"><i></i><i></i></span></div>
        <div class="pg-row"><label>Pinte</label><div class="pg-bar pg-beer"><b></b></div><span class="pg-val pg-beerv">100%</span></div>
        <div class="pg-row"><label>Rythme</label><div class="pg-gauge"><span class="pg-band"></span><span class="pg-hot"></span><span class="pg-bloat"></span><span class="pg-needle"></span></div><span class="pg-val pg-rt">—</span></div>
        <div class="pg-row"><label>Souffle</label><div class="pg-bar pg-breath"><b></b></div><span class="pg-val pg-brv"></span></div>
        <div class="pg-foot"><span class="pg-key">${mode === 'duo' ? (i ? 'ENTRÉE' : 'ESPACE') : (i ? diffLabel : 'ESPACE')}</span><span class="pg-x2">CUL SEC ×2</span></div>
      </div>`).join('')}
    </div>
    <div class="pg-mid"><div class="pg-round"></div><div class="pg-score"><b class="s0">0</b><span>–</span><b class="s1">0</b></div><div class="pg-sub"></div></div>
    <div class="pg-big"></div>
    <div class="pg-chant">CUL SEC ! CUL SEC !</div>
    <div class="pg-bubble pg-b0"></div><div class="pg-bubble pg-b1"></div>
    <div class="pg-panel hidden"></div>
    <div class="pg-hint"></div>
    <button class="pg-quit" type="button">ÉCHAP ✕</button>`;

  const DIFF_FR = { easy: 'FACILE', normal: 'NORMAL', hard: 'DIFFICILE' };

  // ------------------------------------------------------------------ game
  class PintGame3D {
    constructor(container, opts) {
      opts = opts || {};
      this.container = container;
      this.mode = opts.mode === 'duo' ? 'duo' : 'cpu';
      this.difficulty = opts.difficulty || 'normal';
      this.names = opts.names || (this.mode === 'duo' ? ['Joueur 1', 'Joueur 2'] : ['Toi', 'Jean-Mi']);
      this.colors = opts.colors || ['#2f6fe0', '#d8343a'];
      this.audio = opts.audio || null;
      this.onFinish = opts.onFinish || null;
      this.onQuit = opts.onQuit || null;
      this.dead = false;
      this.touch = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
      this.match = new Rugby.PintMatch();
      this.seed = (Math.random() * 1e9) >>> 0;
      this.sim = this._newSim();
      this.phase = 'intro'; this.phaseT = 0; this.time = 0;
      this.pending = [0, 0];
      this.shake = 0; this.excite = 0; this.chant = false;
      this.parts = [];
      this.finished = false;
      this.vis = [this._mkVis(), this._mkVis()];

      const gl = this.gl = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
      gl.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      gl.outputEncoding = THREE.sRGBEncoding;
      gl.toneMapping = THREE.ACESFilmicToneMapping;
      gl.toneMappingExposure = 1.08;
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
      const kits = [0, 1].map((i) => ({ main: this.colors[i], hoop: i ? '#141414' : '#14285a', trim: '#ffffff' }));
      this.pub = new Pub(scene, gl, this.colors);
      const realistic = !!(Rugby.Athlete && Rugby.Athlete.available() && Rugby.Athlete.isReady && Rugby.Athlete.isReady());
      this.drinkers = realistic ? [new AthleteDrinker(scene, LOOKS[0], kits[0], -1, 0), new AthleteDrinker(scene, LOOKS[1], kits[1], 1, 1)]
        : [new Drinker(scene, LOOKS[0], kits[0], -1), new Drinker(scene, LOOKS[1], kits[1], 1)];
      const place = [[-0.6, -0.42, 0.55], [0.6, -0.42, -0.55]];
      this.drinkers.forEach((d, i) => { d.root.position.set(place[i][0], 0, place[i][1]); d.root.rotation.y = place[i][2]; });
      this.glasses = [new Glass(scene), new Glass(scene)];
      this.tableP = [new THREE.Vector3(-0.17, this.pub.tableY, 0.1), new THREE.Vector3(0.17, this.pub.tableY, 0.1)];
      this._buildParticles();
      // hex colours were authored in sRGB: convert material colours to linear once (textures are already decoded)
      const seen = new Set();
      scene.traverse((o) => {
        for (const m of [].concat(o.material || [])) {
          if (seen.has(m)) continue; seen.add(m);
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
      this.camPos = new THREE.Vector3(0, 2.0, 8); this.camLook = new THREE.Vector3(0, 1.4, -0.6);

      // HUD
      const hud = this.hud = document.createElement('div');
      hud.className = 'pg-hud';
      hud.innerHTML = HUD_HTML(this.names.map((n) => String(n).replace(/[&<>"]/g, '')), this.mode, DIFF_FR[this.difficulty] || 'NORMAL');
      container.appendChild(hud);
      const q = (s) => hud.querySelector(s);
      this.el = {
        cards: [0, 1].map((i) => {
          const c = q('.pg-p' + i);
          return { c, beer: c.querySelector('.pg-beer b'), beerv: c.querySelector('.pg-beerv'), needle: c.querySelector('.pg-needle'), rt: c.querySelector('.pg-rt'),
            bloat: c.querySelector('.pg-bloat'), breath: c.querySelector('.pg-breath b'), brv: c.querySelector('.pg-brv'), pips: c.querySelectorAll('.pg-pips i'), gauge: c.querySelector('.pg-gauge') };
        }),
        round: q('.pg-round'), s0: q('.s0'), s1: q('.s1'), sub: q('.pg-sub'), big: q('.pg-big'), chant: q('.pg-chant'),
        bubbles: [q('.pg-b0'), q('.pg-b1')], panel: q('.pg-panel'), hint: q('.pg-hint'), quit: q('.pg-quit'),
      };
      // the sweet band and the hiccup zone on the gauges (0..14 taps/s)
      const GMAX = 14;
      for (const c of this.el.cards) {
        const band = c.c.querySelector('.pg-band'), hot = c.c.querySelector('.pg-hot');
        band.style.left = (TUNE.band[0] / GMAX * 100) + '%'; band.style.width = ((TUNE.band[1] - TUNE.band[0]) / GMAX * 100) + '%';
        hot.style.left = (TUNE.bloatOver / GMAX * 100) + '%'; hot.style.right = '0';
      }
      this.GMAX = GMAX;
      this.el.quit.addEventListener('click', (e) => { e.stopPropagation(); if (this.onQuit) this.onQuit(); });
      this._showPanel('intro');

      this._onKey = (e) => this._keydown(e);
      this._onPtr = (e) => this._pointer(e);
      this._onResize = () => this._resize();
      window.addEventListener('keydown', this._onKey, true);
      window.addEventListener('resize', this._onResize);
      container.addEventListener('pointerdown', this._onPtr);
      this._resize();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (!this.dead) this.pub.drawNeon(true); });

      this._last = 0;
      this._loop = (ts) => {
        if (this.dead) return;
        this.raf = requestAnimationFrame(this._loop);
        const dt = this._last ? Math.min(0.05, (ts - this._last) / 1000) : 0;
        this._last = ts;
        if (!this.frozen) { this.step(dt); this.render(); }
      };
      this.raf = requestAnimationFrame(this._loop);

      // debug hook (freezes the live loop once used, so stepping is deterministic): advance deterministically even when rAF is throttled
      const self = this;
      root.__pint = {
        game: self,
        step(sec, presses) {
          self.frozen = true;
          const n = Math.max(1, Math.round(sec * 60)), pr = presses || [0, 0];
          const acc = [0, 0];
          for (let k = 0; k < n; k++) {
            for (let i = 0; i < 2; i++) { const want = Math.round(pr[i] * (k + 1) / n); while (acc[i] < want) { self._press(i); acc[i]++; } }
            self.step(1 / 60);
          }
          self.render();
          return { phase: self.phase, level: self.sim.p.map((p) => +p.level.toFixed(3)), breath: self.sim.p.map((p) => +p.breath.toFixed(2)), score: self.match.score.slice(), round: self.match.round };
        },
        press(i) { self.frozen = true; self._press(i == null ? 0 : i); },
        resume() { self.frozen = false; },
        cam(x, y, z, lx, ly, lz) { self.debugCam = x == null ? null : [x, y, z, lx, ly, lz]; self.render(); },
      };
    }

    _newSim() {
      return new Rugby.PintSim({ mode: this.mode, difficulty: this.difficulty, seed: (this.seed = (this.seed * 1103515245 + 12345) >>> 0), size: this.match.def.size });
    }
    _mkVis() {
      return { hold: 0, drink: 0, tilt: 0, back: 0, slump: 0, jolt: 0, cough: 0, red: 0, mouth: 0, arms: 0, grip: 1, gulp: 0, look: 1, squint: 0, wide: 0, browUp: 0, pant: 0, breathHand: 0,
        slam: 0, foam: 0.6, level: 1, slammed: false, agitate: 0 };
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
    _buildParticles() {
      // beer drops / foam flecks
      const N = 160;
      this.dropGeo = new THREE.SphereGeometry(1, 8, 6);
      this.drops = new THREE.InstancedMesh(this.dropGeo, new THREE.MeshStandardMaterial({ color: 0xf0b040, emissive: 0x5a2a00, emissiveIntensity: 0.5, roughness: 0.15, transparent: true, opacity: 0.9 }), N);
      this.drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.drops.count = 0; this.drops.frustumCulled = false;
      this.scene.add(this.drops);
      this.dropList = [];
      // confetti
      const C = 320;
      this.conf = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.03, 0.018), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.6 }), C);
      this.conf.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.conf.count = 0; this.conf.frustumCulled = false;
      this.scene.add(this.conf);
      this.confList = [];
      this.confCols = [this.colors[0], '#ffffff', this.colors[1], '#f5c542', '#3fcf7a', '#ff7ab8'].map((c) => new THREE.Color(c));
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
      try {
        this.scene.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) for (const m of [].concat(o.material)) { for (const k in m) if (m[k] && m[k].isTexture) m[k].dispose(); m.dispose(); }
        });
        if (this.envTex) this.envTex.dispose();
        this.gl.dispose();
        if (this.gl.forceContextLoss) this.gl.forceContextLoss();
      } catch (e) { /* ignore */ }
      for (const el of [this.canvas, this.hud]) if (el && el.parentNode) el.parentNode.removeChild(el);
    }
    _snd(type) { try { if (this.audio && this.audio.play) this.audio.play(type); } catch (e) { /* ignore */ } }

    // ---------------------------------------------------------------- input
    _keydown(e) {
      if (this.dead) return;
      const c = e.code;
      if (c === 'Escape') { e.preventDefault(); if (this.onQuit) this.onQuit(); return; }
      if (c !== 'Space' && c !== 'Enter' && c !== 'NumpadEnter') return;
      e.preventDefault();
      if (e.repeat) return;
      if (c === 'Space') this._press(0);
      else this._press(this.mode === 'duo' ? 1 : -1);
    }
    _pointer(e) {
      if (this.dead || e.target === this.el.quit) return;
      e.preventDefault();
      const r = this.container.getBoundingClientRect();
      this._press(this.mode === 'duo' ? (e.clientX - r.left < r.width / 2 ? 0 : 1) : 0);
    }
    _press(i) {
      const ph = this.phase;
      if (ph === 'intro') { this._startCountdown(); return; }
      if (ph === 'roundEnd') { if (this.phaseT > 1.4) this._nextRound(); return; }
      if (ph === 'matchEnd') { if (this.phaseT > 1.4) { this.match.reset(); this.finished = false; this._startCountdown(); } return; }
      if (ph === 'drinking' && i >= 0) this.pending[i]++;
    }
    _startCountdown() {
      this.phase = 'countdown'; this.phaseT = 0; this.cdLast = -1;
      this.sim = this._newSim();
      this.pending = [0, 0];
      this.vis = [this._mkVis(), this._mkVis()];
      const s = [0.82, 1, 1.16][this.match.round] || 1;
      for (const g of this.glasses) g.setScale(s);
      this.confList.length = 0; this.dropList.length = 0;
      this.chant = false;
      this._showPanel(null);
    }
    _nextRound() { this.match.nextRound(); this._startCountdown(); }

    // ---------------------------------------------------------------- update
    step(dt) {
      if (this.dead) return;
      this.time += dt; this.phaseT += dt;
      const sim = this.sim;
      if (this.phase === 'countdown') {
        const n = Math.floor(this.phaseT / 0.75);
        if (n !== this.cdLast) {
          this.cdLast = n;
          if (n < 3) this._snd('countdown');
          else { this._snd('go'); this.phase = 'drinking'; this.phaseT = 0; this.pending = [0, 0]; this.excite = 0.6; }
        }
      } else if (this.phase === 'drinking') {
        const pr = this.pending; this.pending = [0, 0];
        sim.step(dt, pr);
        this._events();
        if (sim.over) this._roundOver();
      } else if (this.phase === 'roundEnd' || this.phase === 'matchEnd') {
        sim.step(dt, null); sim.drainEvents();
        if (this.phase === 'roundEnd' && this.phaseT > 6) this._nextRound();
      }
      this.excite = Math.max(0, this.excite - dt * 0.6);
      this.shake *= Math.exp(-7 * dt);
      this._updateVis(dt);
      this._updateParticles(dt);
      this.pub.update(dt, this.excite, this.chant && this.phase === 'drinking');
      this._camera(dt);
      this._updateHUD(dt);
    }
    _events() {
      for (const ev of this.sim.drainEvents()) {
        const v = this.vis[ev.p];
        if (ev.type === 'sip') {
          v.gulp = 1; v.agitate = 1;
          if (this.time - (v.sndT || -9) >= 1 / 10) { v.sndT = this.time; this._snd('gulp'); }
          if (ev.eff < 0.8 && Math.random() < 0.5) this._spill(ev.p, 2);
          else if (Math.random() < 0.08) this._spill(ev.p, 1);
        } else if (ev.type === 'hiccup') {
          v.jolt = 1; this._spill(ev.p, 14); this.shake = Math.max(this.shake, 0.6);
          this._bubble(ev.p, 'HIC !', 'hic'); this._snd('groan');
        } else if (ev.type === 'choke') {
          v.cough = 1; this._spill(ev.p, 10);
          this._bubble(ev.p, 'KOF KOF !', 'choke'); this._snd('groan');
        } else if (ev.type === 'culsec') {
          if (!this.chant) { this.chant = true; this._big('CUL SEC !', 1.1, 'gold'); this._snd('cheer'); }
          this.excite = Math.max(this.excite, 0.8);
        }
      }
    }
    _roundOver() {
      const sim = this.sim, w = sim.winner;
      const times = [sim.p[0].time, sim.p[1].time];
      this.match.record(w, times);
      this.match.results[this.match.results.length - 1].left = [sim.p[0].level, sim.p[1].level];
      this.lastTimes = times; this.lastWinner = w;
      this.phase = this.match.over ? 'matchEnd' : 'roundEnd'; this.phaseT = 0;
      this.chant = false;
      this.excite = 1; this._snd('burp'); this._snd('cheer');
      this._confetti(this.match.over ? 300 : 120);
      if (this.match.over && !this.finished) {
        this.finished = true;
        if (this.onFinish) { try { this.onFinish({ winner: this.match.winner, times, mode: this.mode, score: this.match.score.slice(), rounds: this.match.results.slice() }); } catch (e) { /* ignore */ } }
      }
      this._panelPending = this.match.over ? 2.2 : 1.8;
    }
    _updateVis(dt) {
      const sim = this.sim, ph = this.phase;
      for (let i = 0; i < 2; i++) {
        const v = this.vis[i], p = sim.p[i];
        const T = { hold: 0, drink: 0, tilt: 0, back: 0, slump: 0, mouth: 0, arms: 0, look: 1, squint: 0, wide: 0, browUp: 0, pant: 0, breathHand: 0, red: 0 };
        let grip = 1;
        const idle = sim.t - p.lastT;
        const lvl = p.level;
        const tilt = 0.5 + Math.pow(1 - lvl, 0.8) * 1.15;
        if (ph === 'intro') { T.hold = 0; T.look = 0.6 + 0.4 * Math.sin(this.time * 0.5 + i); }
        else if (ph === 'countdown') { T.hold = this.phaseT > 1.6 ? 0.35 : 0; T.look = 1; T.browUp = 0.4; }
        else if (ph === 'drinking') {
          if (p.choke > 0) { T.hold = 0.85; T.drink = 0; T.mouth = 0.8; T.squint = 0.8; T.pant = 1; T.breathHand = 1; }
          else if (p.hic > 0) { T.hold = 1; T.drink = 0.25; T.wide = 1; T.browUp = 1; T.mouth = 0.4; }
          else if (idle > 0.32 && !p.done) { T.hold = 1; T.drink = 0.15; T.mouth = 0.7; T.pant = 1 - p.breath; T.look = 1; T.breathHand = 0.5; } // catching breath
          else { T.hold = 1; T.drink = 1; T.tilt = tilt; T.mouth = 0.5; T.squint = 0.6 + 0.4 * (1 - p.breath); T.browUp = p.cul ? 0.6 : 0; T.look = 0; }
          if (!p.done && p.lastT < 0) { T.hold = 0.6; T.drink = 0; } // not started yet
          T.red = clamp(p.bloat * 0.7 + (1 - p.breath) * 0.5 + (1 - lvl) * 0.25 + (p.choke > 0 ? 0.6 : 0), 0, 1);
        } else { // roundEnd / matchEnd
          const won = sim.winner === i, k = this.phaseT;
          T.red = 0.35 + (1 - lvl) * 0.2;
          if (won) {
            // finish the glass, slam it, arms up
            if (k < 0.3) { T.hold = 1; T.drink = 1; T.tilt = 1.7; }
            else if (k < 0.55) { T.hold = 0.6; T.drink = 0; v.slamUp = 1; }
            else { T.hold = 0; T.drink = 0; }
            if (k > 0.55 && !v.slammed) { v.slammed = true; this.shake = Math.max(this.shake, 1); this._spill(i, 8, true); this._snd('clink'); }
            if (k > 0.75) { grip = 0; T.arms = 1; T.mouth = 0.9; T.browUp = 1; T.look = 0; }
          } else {
            T.hold = 0.75; T.drink = 0; T.slump = clamp(k / 1.2, 0, 1); T.mouth = 0.2; T.look = 0.2; T.squint = 0.3;
          }
        }
        const r = (ph === 'drinking') ? 14 : 6;
        v.hold = damp(v.hold, T.hold, ph === 'roundEnd' || ph === 'matchEnd' ? 16 : 8, dt);
        v.drink = damp(v.drink, T.drink, r, dt);
        v.tilt = damp(v.tilt, Math.max(T.tilt, v.drink > 0.3 ? tilt * 0.8 : 0), 8, dt);
        v.slump = damp(v.slump, T.slump, 3, dt);
        v.arms = damp(v.arms, T.arms, 6, dt);
        v.mouth = damp(v.mouth, T.mouth, 12, dt);
        v.look = damp(v.look, T.look, 4, dt);
        v.squint = damp(v.squint, T.squint, 10, dt);
        v.wide = damp(v.wide, T.wide, 10, dt);
        v.browUp = damp(v.browUp, T.browUp, 8, dt);
        v.pant = damp(v.pant, T.pant, 3, dt);
        v.breathHand = damp(v.breathHand, T.breathHand, 3, dt);
        v.red = damp(v.red, T.red, 2, dt);
        v.grip = grip;
        v.jolt = Math.max(0, v.jolt - dt * 3.5);
        v.cough = p.choke > 0 ? 1 : Math.max(0, v.cough - dt * 2);
        v.gulp = Math.max(0, v.gulp - dt * 7);
        v.agitate = Math.max(0, v.agitate - dt * 2);
        v.level = ph === 'intro' ? 1 : lvl;
        v.foam = damp(v.foam, ph === 'drinking' ? clamp(0.3 + p.foam * 0.7, 0, 1) : 0.7, 3, dt);
        v.slamUp = Math.max(0, (v.slamUp || 0) - dt * 4);
        v.slam = v.slamUp * 0.08;
      }
    }
    _spill(i, n, splash) {
      const d = this.drinkers[i];
      const src = splash ? this.glasses[i].g.position.clone().add(new THREE.Vector3(0, 0.1, 0)) : d.mouthAnchor.getWorldPosition(new THREE.Vector3());
      for (let k = 0; k < n && this.dropList.length < 160; k++) {
        const a = Math.random() * Math.PI * 2, sp = splash ? 0.6 + Math.random() * 0.9 : 0.15 + Math.random() * (n > 5 ? 0.9 : 0.25);
        this.dropList.push({ p: src.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.02, -0.01, 0.01)), v: new THREE.Vector3(Math.cos(a) * sp * 0.6, (splash ? 1.2 : 0.3) * Math.random() + (n > 5 ? 0.6 : -0.1), Math.abs(Math.sin(a)) * sp * 0.6 + 0.1),
          r: 0.003 + Math.random() * (n > 5 ? 0.006 : 0.004), life: 1.6 });
      }
    }
    _confetti(n) {
      for (let k = 0; k < n && this.confList.length < 320; k++) {
        this.confList.push({ p: new THREE.Vector3((Math.random() - 0.5) * 4.5, 3.3 + Math.random() * 1.5, -1.6 + Math.random() * 3.6), vy: -0.4 - Math.random() * 0.5,
          rx: Math.random() * 6, ry: Math.random() * 6, vr: (Math.random() - 0.5) * 12, ph: Math.random() * 6, c: (Math.random() * this.confCols.length) | 0 });
      }
    }
    _updateParticles(dt) {
      const m = this._m4, q = this._q, e = this._e, s = this._s;
      let n = 0;
      for (const d of this.dropList) {
        d.life -= dt;
        d.v.y -= 9.8 * dt; d.p.addScaledVector(d.v, dt);
        const floor = (Math.abs(d.p.x) < 0.42 && Math.abs(d.p.z) < 0.42) ? this.pub.tableY : 0.002;
        if (d.p.y < floor) { d.p.y = floor; d.v.set(0, 0, 0); d.flat = true; }
      }
      this.dropList = this.dropList.filter((d) => d.life > 0);
      for (const d of this.dropList) {
        const k = d.flat ? Math.min(1, d.life * 2) : 1;
        s.set(d.r * (d.flat ? 2.2 : 1) * k, d.r * (d.flat ? 0.25 : 1.3) * k, d.r * (d.flat ? 2.2 : 1) * k);
        m.compose(d.p, q.identity(), s); this.drops.setMatrixAt(n++, m);
      }
      this.drops.count = n; this.drops.instanceMatrix.needsUpdate = true;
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

    // ---------------------------------------------------------------- HUD helpers
    _big(text, dur, cls) { this.bigT = { text, t: 0, dur, cls: cls || '' }; }
    _bubble(i, text, cls) { this.bub = this.bub || [null, null]; this.bub[i] = { text, t: 0, cls }; }
    _showPanel(kind) {
      const el = this.el.panel;
      if (!kind) { el.classList.add('hidden'); this.panelKind = null; this.hud.classList.remove('panel-open'); return; }
      this.panelKind = kind;
      const n = this.names, esc = (s) => String(s).replace(/[&<>"]/g, '');
      const duo = this.mode === 'duo';
      let html = '';
      if (kind === 'intro') {
        html = `<div class="pg-kicker">${duo ? 'Duel à deux' : 'Défi au comptoir · ' + (DIFF_FR[this.difficulty] || 'NORMAL').toLowerCase()}</div>
          <h2>3ÈME MI-TEMPS</h2>
          <p class="pg-lead">${duo ? 'Deux joueurs, une seule pinte d\'honneur.' : `${esc(n[1])}, le pilier du club, te défie au bar.`} Au meilleur des <b>3 manches</b> : le demi, la pinte, puis la belle.</p>
          <ul class="pg-rules">
            <li><i class="r1"></i><span><b>Tape en rythme</b> : l'aiguille dans la <b class="gold">zone dorée</b> = tu bois le plus vite. Trop vite → <b class="red">hoquet</b>.</span></li>
            <li><i class="r2"></i><span><b>Souffle</b> : boire vide tes poumons. <b>Lâche la touche</b> un instant pour respirer, sinon tu t'étouffes.</span></li>
            <li><i class="r3"></i><span><b>Cul sec !</b> Dans les 20 % finaux, chaque gorgée en rythme compte <b>double</b>.</span></li>
          </ul>
          <div class="pg-keys">${duo ? '<span><kbd>ESPACE</kbd> J1 (ou touche à gauche)</span><span><kbd>ENTRÉE</kbd> J2 (ou touche à droite)</span>' : '<span><kbd>ESPACE</kbd> ou touche l\'écran pour boire</span>'}</div>
          <div class="pg-go">Appuie pour commencer</div>`;
      } else {
        const w = this.lastWinner, sc = this.match.score, res = this.match.results;
        const final = kind === 'matchEnd';
        const mw = this.match.winner;
        let title, cls = '';
        if (final) {
          if (duo) title = esc(n[mw]).toUpperCase() + ' GAGNE !';
          else { title = mw === 0 ? 'VICTOIRE !' : 'DÉFAITE…'; cls = mw === 0 ? 'win' : 'lose'; }
        } else title = !duo && w === 0 ? 'TU REMPORTES LA MANCHE !' : esc(n[w]).toUpperCase() + ' REMPORTE LA MANCHE';
        const rows = res.map((r) => {
          const d = ROUNDS[r.round];
          return `<tr><td>${d.name} <small>${d.vol}</small></td>${[0, 1].map((k) => `<td class="${r.winner === k ? 'w' : ''}">${r.times[k] != null ? r.times[k].toFixed(2) + ' s' : (r.left ? 'reste ' + Math.max(1, Math.round(r.left[k] * 100)) + ' %' : '—')}</td>`).join('')}</tr>`;
        }).join('');
        const next = !final ? ROUNDS[this.match.round + 1] : null;
        html = `<div class="pg-kicker">${final ? 'Fin du duel' : 'Manche ' + (this.match.round + 1) + ' / 3'}</div>
          <h2 class="${cls}">${title}</h2>
          <div class="pg-final"><span>${esc(n[0])}</span><b>${sc[0]}</b><i>–</i><b>${sc[1]}</b><span>${esc(n[1])}</span></div>
          <table class="pg-table"><tr><th></th><th>${esc(n[0])}</th><th>${esc(n[1])}</th></tr>${rows}</table>
          ${final ? (!duo ? `<div class="pg-reward">${mw === 0 ? '+15 crédits' : '+5 crédits pour l\'effort'}</div>` : '') : `<div class="pg-next">Prochaine manche : <b>${next.name}</b> · ${next.vol}${next.key === 'belle' ? ' — la décisive !' : ''}</div>`}
          <div class="pg-go">${final ? 'Espace : revanche · Échap : quitter' : 'Appuie pour continuer'}</div>`;
      }
      el.innerHTML = html;
      el.classList.toggle('pg-low', kind !== 'intro');
      el.classList.remove('hidden');
      this.hud.classList.toggle('panel-open', true);
    }
    _updateHUD(dt) {
      const sim = this.sim, ph = this.phase, el = this.el, G = this.GMAX;
      for (let i = 0; i < 2; i++) {
        const p = sim.p[i], c = el.cards[i];
        const lvl = ph === 'intro' ? 1 : p.level;
        c.beer.style.transform = `scaleX(${lvl.toFixed(3)})`;
        c.beerv.textContent = Math.round(lvl * 100) + '%';
        const r = Math.min(G, p.rate);
        c.needle.style.left = (r / G * 100).toFixed(2) + '%';
        const inBand = r >= TUNE.band[0] && r <= TUNE.band[1], fast = r > TUNE.band[1];
        let txt = '—', st = '';
        if (p.choke > 0) { txt = 'ÉTOUFFÉ'; st = 'bad'; }
        else if (p.hic > 0) { txt = 'HOQUET'; st = 'bad'; }
        else if (r > 0.5) { txt = inBand ? 'PARFAIT' : fast ? 'TROP VITE' : 'TROP LENT'; st = inBand ? 'good' : fast ? 'bad' : 'meh'; }
        if (c.rt.textContent !== txt) c.rt.textContent = txt;
        c.c.dataset.st = st;
        c.bloat.style.width = (p.bloat * (1 - TUNE.bloatOver / G) * 100).toFixed(1) + '%';
        c.breath.style.transform = `scaleX(${p.breath.toFixed(3)})`;
        const low = p.breath < 0.25 && ph === 'drinking';
        c.c.classList.toggle('low', low);
        c.brv.textContent = p.choke > 0 ? 'KOF !' : low ? 'RESPIRE !' : (sim.t - p.lastT > 0.3 && p.breath < 0.98 && ph === 'drinking' && p.lastT > 0 ? 'inspire…' : '');
        c.c.classList.toggle('cul', !!p.cul && ph === 'drinking');
        c.c.classList.toggle('won', (ph === 'roundEnd' || ph === 'matchEnd') && sim.winner === i);
        for (let k = 0; k < 2; k++) c.pips[k].classList.toggle('on', this.match.score[i] > k);
      }
      const d = this.match.def;
      el.round.textContent = `MANCHE ${this.match.round + 1} · ${d.name.toUpperCase()}`;
      el.sub.textContent = d.vol;
      el.s0.textContent = this.match.score[0]; el.s1.textContent = this.match.score[1];
      // countdown / big words
      let big = '', bigCls = '', bigScale = 1, bigOp = 0;
      if (ph === 'countdown') {
        const n = Math.floor(this.phaseT / 0.75), f = (this.phaseT % 0.75) / 0.75;
        big = ['3', '2', '1'][n] || ''; bigScale = 1.35 - 0.35 * smooth(f * 2); bigOp = 1 - smooth((f - 0.75) * 4);
      } else if (ph === 'drinking' && this.phaseT < 0.8) {
        big = 'BOIS !'; bigCls = 'gold'; bigScale = 0.8 + 0.3 * smooth(this.phaseT * 5); bigOp = 1 - smooth((this.phaseT - 0.55) * 4);
      } else if (this.bigT && this.bigT.t < this.bigT.dur) {
        this.bigT.t += dt; const f = this.bigT.t / this.bigT.dur;
        big = this.bigT.text; bigCls = this.bigT.cls; bigScale = 0.7 + 0.35 * smooth(f * 6); bigOp = 1 - smooth((f - 0.7) * 3.3);
      }
      if (el.big.textContent !== big) el.big.textContent = big;
      el.big.className = 'pg-big ' + bigCls;
      el.big.style.opacity = bigOp.toFixed(3);
      el.big.style.transform = `translate(-50%,-50%) scale(${bigScale.toFixed(3)})`;
      // chant
      const ch = this.chant && ph === 'drinking';
      el.chant.style.opacity = ch ? '1' : '0';
      el.chant.style.transform = `translateX(-50%) scale(${ch ? (1 + 0.08 * Math.max(0, Math.sin(this.time * Math.PI * 4))).toFixed(3) : 1})`;
      // speech bubbles near heads
      this.bub = this.bub || [null, null];
      for (let i = 0; i < 2; i++) {
        const b = this.bub[i], bel = el.bubbles[i];
        if (!b || b.t > 1.1) { bel.style.opacity = '0'; continue; }
        b.t += dt;
        const hp = this.drinkers[i].head.getWorldPosition(this.tmp.v1); hp.y += 0.08; hp.x += (i ? 0.3 : -0.3);
        this.camera.updateMatrixWorld(); hp.project(this.camera);
        const x = (hp.x * 0.5 + 0.5) * this.cw, y = (-hp.y * 0.5 + 0.5) * this.ch;
        if (bel.textContent !== b.text) bel.textContent = b.text;
        bel.className = 'pg-bubble ' + b.cls;
        bel.style.opacity = (1 - smooth((b.t - 0.8) * 3.3)).toFixed(3);
        bel.style.transform = `translate(${x.toFixed(1)}px,${(y - b.t * 30).toFixed(1)}px) translate(-50%,-100%) scale(${(0.6 + 0.4 * smooth(b.t * 8)).toFixed(3)})`;
      }
      // panels
      if (this._panelPending != null) { this._panelPending -= dt; if (this._panelPending <= 0) { this._panelPending = null; this._showPanel(this.phase === 'matchEnd' ? 'matchEnd' : 'roundEnd'); } }
      const go = el.panel.querySelector('.pg-go');
      if (go) go.style.opacity = (this.phase === 'intro' || this.phaseT > 1.4) ? (0.65 + 0.35 * Math.sin(this.time * 4)).toFixed(2) : '0.25';
      // hint line
      let hint = '';
      if (ph === 'drinking') {
        const p = sim.p[0];
        if (p.choke > 0) hint = 'Tu t\'étouffes ! Respire entre les gorgées.';
        else if (p.hic > 0) hint = 'Hoquet ! Tu tapais trop vite.';
        else if (p.breath < 0.25) hint = 'Plus de souffle : lâche la touche une seconde !';
        else if (p.cul) hint = 'CUL SEC : reste dans la zone dorée, chaque gorgée compte double !';
        else if (p.rate > TUNE.band[1]) hint = 'Trop vite : ralentis jusqu\'à la zone dorée.';
        else if (p.rate > 0.5 && p.rate < TUNE.band[0]) hint = 'Plus vite : vise la zone dorée.';
        else hint = this.touch ? (this.mode === 'duo' ? 'J1 : touche à gauche · J2 : à droite' : 'Tape l\'écran en rythme') : this.mode === 'duo' ? 'J1 : ESPACE · J2 : ENTRÉE' : 'Tape ESPACE en rythme';
      } else if (ph === 'countdown') hint = 'Prêts…';
      if (el.hint.textContent !== hint) el.hint.textContent = hint;
    }

    // ---------------------------------------------------------------- camera + render
    _resize() {
      const r = this.container.getBoundingClientRect();
      const w = Math.max(1, r.width | 0 || this.container.clientWidth || 800), h = Math.max(1, r.height | 0 || this.container.clientHeight || 450);
      if (w === this.cw && h === this.ch) return;
      this.cw = w; this.ch = h;
      this.gl.setSize(w, h, false);
      this.camera.aspect = w / h;
      // keep both drinkers in frame on narrow screens
      this.camera.fov = w / h < 1 ? 50 : w / h < 1.4 ? 38 : 30;
      this.camera.updateProjectionMatrix();
    }
    _camera(dt) {
      const ph = this.phase, t = this.time, cam = this.camera;
      const portrait = this.cw / this.ch < 1;
      let pos, look;
      const base = new THREE.Vector3(0, 1.52, portrait ? 4.6 : 3.25), baseLook = new THREE.Vector3(0, 1.36, -0.5);
      if (ph === 'intro') {
        const k = smooth(this.phaseT / 4);
        pos = new THREE.Vector3(Math.sin(t * 0.15) * 0.9, lerp(2.3, 1.7, k), lerp(7.6, 4.8, k));
        look = baseLook.clone();
      } else if (ph === 'countdown') {
        const k = smooth(this.phaseT / 2.25);
        pos = new THREE.Vector3(lerp(0.4, 0, k), lerp(1.7, base.y, k), lerp(4.8, base.z, k));
        look = baseLook;
      } else if (ph === 'drinking') {
        const cul = this.chant ? 1 : 0;
        this._cul = damp(this._cul || 0, cul, 1.5, dt);
        pos = base.clone().add(new THREE.Vector3(0, -0.03 * this._cul, -0.15 * smooth(this.phaseT / 10) - 0.3 * this._cul));
        look = baseLook.clone().add(new THREE.Vector3(0, 0.05 * this._cul, 0));
      } else {
        // push in on the winner
        const w = this.sim.winner, d = this.drinkers[w];
        const hp = d.head.getWorldPosition(new THREE.Vector3());
        const k = smooth((this.phaseT - 0.3) / 1.6);
        const target = new THREE.Vector3(hp.x * 0.5 + (w ? -0.35 : 0.35), hp.y - 0.05, 2.45);
        pos = base.clone().lerp(target, k);
        look = baseLook.clone().lerp(new THREE.Vector3(hp.x * 0.8, hp.y - 0.02, hp.z), k);
      }
      if (!this.camPos.isInit) { this.camPos.copy(pos); this.camLook.copy(look); this.camPos.isInit = true; }
      this.camPos.x = damp(this.camPos.x, pos.x, 3, dt); this.camPos.y = damp(this.camPos.y, pos.y, 3, dt); this.camPos.z = damp(this.camPos.z, pos.z, 3, dt);
      this.camLook.x = damp(this.camLook.x, look.x, 3, dt); this.camLook.y = damp(this.camLook.y, look.y, 3, dt); this.camLook.z = damp(this.camLook.z, look.z, 3, dt);
      // handheld sway + shake
      const sw = 0.012, sh = this.shake * 0.02;
      cam.position.set(this.camPos.x + Math.sin(t * 0.7) * sw + Math.sin(t * 1.9) * sw * 0.4 + (Math.random() - 0.5) * sh,
        this.camPos.y + Math.sin(t * 0.9 + 1) * sw * 0.7 + (Math.random() - 0.5) * sh, this.camPos.z);
      cam.lookAt(this.camLook.x + Math.sin(t * 0.5 + 2) * sw * 0.5, this.camLook.y + Math.sin(t * 0.8) * sw * 0.3, this.camLook.z);
      if (this.debugCam) { const c = this.debugCam; cam.position.set(c[0], c[1], c[2]); cam.lookAt(c[3], c[4], c[5]); }
    }
    render() {
      if (this.dead) return;
      this._resize();
      const dt = Math.min(0.05, Math.max(0, this.time - (this._rt || 0))); this._rt = this.time;
      for (let i = 0; i < 2; i++) {
        const v = this.vis[i], d = this.drinkers[i], g = this.glasses[i];
        d.pose(dt, this.time, v, g, this.tableP[i], this.tmp);
        g.update(dt, v.level, v.foam, v.agitate);
      }
      this.gl.render(this.scene, this.camera);
    }
  }

  // public constructor: 3D when possible, else the 2D fallback
  function PintGame(container, opts) {
    if (webglOK()) {
      try { return new PintGame3D(container, opts); } catch (e) {
        if (root.console) console.warn('3D pint game failed, using 2D', e);
        try { while (container.firstChild) container.removeChild(container.firstChild); } catch (e2) { /* ignore */ }
      }
    }
    return new Base2D(container, opts);
  }
  Rugby.PintGame = PintGame;
  Rugby.PintGame3D = PintGame3D;
})(typeof globalThis !== 'undefined' ? globalThis : window);
