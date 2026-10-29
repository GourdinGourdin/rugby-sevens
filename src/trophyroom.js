// TROPHY ROOM: the three.js scene behind the Trophées screen (src/achievements.js).
// A dark walnut-panelled room with four tall glass cabinets (navy velvet backs, glass shelves),
// high windows throwing warm god-rays with dust drifting in them. Every achievement is an object on
// a plinth with a brass plaque: lit gold/silver when earned, a dark silhouette (or an empty plinth for a
// secret) when not. Presentation only: it never reads or writes the save — achievements.js hands it
// the groups. Desktop: one WebGL context, created on first visit, looped only while the screen shows.
(function (root) {
  'use strict';
  const R = root.Rugby = root.Rugby || {};
  if (typeof THREE === 'undefined') return;

  // ------------------------------------------------------------------ helpers
  let SEED = 777;
  const rnd = () => { SEED = (SEED * 16807) % 2147483647; return (SEED - 1) / 2147483646; };
  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function tex(c, o) {
    o = o || {};
    const t = new THREE.CanvasTexture(c);
    if (o.color !== false) t.encoding = THREE.sRGBEncoding;
    if (o.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(o.repeat[0], o.repeat[1]); }
    t.anisotropy = 8;
    return t;
  }
  const V2 = (a) => a.map((p) => new THREE.Vector2(p[0], p[1]));
  const lathe = (pts, seg) => new THREE.LatheGeometry(V2(pts), seg || 40);
  function glowTex(rgb) {
    const c = canvas(128, 128), x = c.getContext('2d');
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, `rgba(${rgb},1)`); g.addColorStop(0.3, `rgba(${rgb},0.4)`); g.addColorStop(1, `rgba(${rgb},0)`);
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    return tex(c);
  }

  // ------------------------------------------------------------------ textures
  // vertical-grain walnut with raised panels (stiles, rails, bevelled fields); one tile = 2 x 2 panels
  function panelCanvas(S) {
    const c = canvas(S, S), x = c.getContext('2d');
    x.fillStyle = '#1f1008'; x.fillRect(0, 0, S, S);
    for (let i = 0; i < 900; i++) {
      const gx = rnd() * S, a = 0.03 + rnd() * 0.09;
      x.strokeStyle = rnd() < 0.55 ? `rgba(0,0,0,${a})` : `rgba(160,100,55,${a * 0.7})`;
      x.lineWidth = 0.6 + rnd() * 2.2;
      x.beginPath();
      for (let y = 0; y <= S; y += 24) { const xo = Math.sin(y / (70 + i % 40) + i) * 4; y ? x.lineTo(gx + xo, y) : x.moveTo(gx + xo, y); }
      x.stroke();
    }
    const st = S * 0.07, cell = S / 2;
    for (let r = 0; r < 2; r++) for (let q = 0; q < 2; q++) {
      const x0 = q * cell + st, y0 = r * cell + st, w = cell - st * 2, h = cell - st * 2, b = S * 0.03;
      x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(x0 - 3, y0 - 3, w + 6, 4); x.fillRect(x0 - 3, y0 - 3, 4, h + 6);   // groove shadow
      x.fillStyle = 'rgba(255,200,140,0.08)'; x.fillRect(x0, y0 + h, w + 3, 3); x.fillRect(x0 + w, y0, 3, h + 3);
      // bevels: lit top/left, dark bottom/right
      x.fillStyle = 'rgba(255,205,150,0.10)';
      x.beginPath(); x.moveTo(x0, y0); x.lineTo(x0 + w, y0); x.lineTo(x0 + w - b, y0 + b); x.lineTo(x0 + b, y0 + b); x.closePath(); x.fill();
      x.beginPath(); x.moveTo(x0, y0); x.lineTo(x0 + b, y0 + b); x.lineTo(x0 + b, y0 + h - b); x.lineTo(x0, y0 + h); x.closePath(); x.fill();
      x.fillStyle = 'rgba(0,0,0,0.28)';
      x.beginPath(); x.moveTo(x0, y0 + h); x.lineTo(x0 + b, y0 + h - b); x.lineTo(x0 + w - b, y0 + h - b); x.lineTo(x0 + w, y0 + h); x.closePath(); x.fill();
      x.beginPath(); x.moveTo(x0 + w, y0); x.lineTo(x0 + w, y0 + h); x.lineTo(x0 + w - b, y0 + h - b); x.lineTo(x0 + w - b, y0 + b); x.closePath(); x.fill();
      const g = x.createRadialGradient(x0 + w / 2, y0 + h / 2, 0, x0 + w / 2, y0 + h / 2, w * 0.7);
      g.addColorStop(0, 'rgba(120,70,35,0.10)'); g.addColorStop(1, 'rgba(0,0,0,0.12)');
      x.fillStyle = g; x.fillRect(x0 + b, y0 + b, w - 2 * b, h - 2 * b);
    }
    return c;
  }
  function plankCanvas(S) {
    const c = canvas(S, S), x = c.getContext('2d'), ph = S / 8;
    for (let row = 0; row < 8; row++) {
      let x0 = -rnd() * S;
      while (x0 < S) {
        const len = S * (0.5 + rnd() * 0.6), k = 0.7 + rnd() * 0.45;
        x.fillStyle = `rgb(${40 * k | 0},${23 * k | 0},${12 * k | 0})`; x.fillRect(x0, row * ph, len, ph);
        for (let i = 0; i < 40; i++) {
          const yy = row * ph + rnd() * ph, a = 0.04 + rnd() * 0.08;
          x.strokeStyle = rnd() < 0.5 ? `rgba(0,0,0,${a})` : `rgba(200,140,80,${a * 0.5})`; x.lineWidth = 0.6 + rnd() * 1.4;
          x.beginPath(); x.moveTo(x0, yy); x.bezierCurveTo(x0 + len * 0.3, yy + 3, x0 + len * 0.7, yy - 3, x0 + len, yy); x.stroke();
        }
        x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(x0, row * ph, 3, ph);
        x0 += len;
      }
      x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(0, row * ph, S, 3);
    }
    return c;
  }
  function velvetCanvas(S) {
    const c = canvas(S, S), x = c.getContext('2d'), img = x.createImageData(S, S), d = img.data;
    for (let i = 0; i < S * S; i++) {
      const n = (rnd() - 0.5) * 14, py = (i / S) | 0, v = 1 - 0.25 * Math.abs(py / S - 0.45);
      d[i * 4] = (34 + n) * v; d[i * 4 + 1] = (50 + n) * v; d[i * 4 + 2] = (92 + n * 1.2) * v; d[i * 4 + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    return c;
  }
  function windowCanvas() {
    const W = 512, H = 320, c = canvas(W, H), x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#fff4d8'); g.addColorStop(0.6, '#ffd890'); g.addColorStop(1, '#e8a95a');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = 'rgba(255,255,255,0.25)';
    for (let i = 0; i < 6; i++) { x.beginPath(); x.ellipse(rnd() * W, rnd() * H, 30 + rnd() * 60, 12 + rnd() * 20, 0, 0, 7); x.fill(); }
    x.fillStyle = '#1a0d05';
    const bars = 6, rows = 3;
    for (let i = 0; i <= bars; i++) x.fillRect(i * (W - 10) / bars, 0, 10, H);
    for (let j = 0; j <= rows; j++) x.fillRect(0, j * (H - 10) / rows, W, 10);
    return c;
  }
  // engraved brass sign: brushed gradient, bevel, letters cut in with a light lower lip
  function brassCanvas(W, H, left, right) {
    const c = canvas(W, H), x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#f6dc96'); g.addColorStop(0.35, '#d9a94e'); g.addColorStop(0.6, '#b4832e'); g.addColorStop(1, '#7a5520');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(${rnd() < 0.5 ? '255,240,200' : '60,35,10'},${0.04 + rnd() * 0.06})`; x.fillRect(rnd() * W, rnd() * H, 40 + rnd() * 200, 1); }
    x.strokeStyle = 'rgba(70,42,10,0.85)'; x.lineWidth = H * 0.05; x.strokeRect(H * 0.08, H * 0.08, W - H * 0.16, H - H * 0.16);
    x.strokeStyle = 'rgba(255,240,200,0.55)'; x.lineWidth = H * 0.02; x.strokeRect(H * 0.13, H * 0.13, W - H * 0.26, H - H * 0.26);
    for (const sx of [H * 0.32, W - H * 0.32]) {   // screws
      const sg = x.createRadialGradient(sx - 3, H / 2 - 3, 1, sx, H / 2, H * 0.11);
      sg.addColorStop(0, '#fff0c0'); sg.addColorStop(1, '#6a4818'); x.fillStyle = sg;
      x.beginPath(); x.arc(sx, H / 2, H * 0.1, 0, 7); x.fill();
      x.strokeStyle = 'rgba(50,30,8,0.9)'; x.lineWidth = 3; x.beginPath(); x.moveTo(sx - H * 0.07, H / 2 + 2); x.lineTo(sx + H * 0.07, H / 2 - 2); x.stroke();
    }
    const engrave = (s, px, align, font) => {
      x.font = font; x.textAlign = align; x.textBaseline = 'middle';
      x.fillStyle = 'rgba(255,245,215,0.7)'; x.fillText(s, px, H / 2 + 3);
      x.fillStyle = '#2b1a07'; x.fillText(s, px, H / 2);
    };
    const pad = H * 0.6;
    let fs = H * 0.42;
    x.font = `900 ${fs}px Unbounded, sans-serif`;
    const maxW = W - pad * 2 - (right ? H * 1.7 : 0);
    while (x.measureText(left).width > maxW && fs > 10) { fs -= 2; x.font = `900 ${fs}px Unbounded, sans-serif`; }
    engrave(left, right ? pad : W / 2, right ? 'left' : 'center', `900 ${fs}px Unbounded, sans-serif`);
    if (right) engrave(right, W - pad, 'right', `400 ${H * 0.62}px "Bebas Neue", sans-serif`);
    return c;
  }

  // ------------------------------------------------------------------ trophy shapes (metres, base at y = 0)
  function torusArc(R0, r, arc) { return new THREE.TorusGeometry(R0, r, 10, 28, arc); }
  function handles(g, mat, x, y, R0, r) {
    for (const s of [-1, 1]) {
      const h = new THREE.Mesh(torusArc(R0, r, Math.PI * 1.15), mat);
      h.position.set(s * x, y, 0); h.rotation.z = s > 0 ? -Math.PI * 0.57 : Math.PI * 0.43;
      g.add(h);
    }
  }
  const SHAPES = {
    // the grand two-handled cup with a lid
    cup(mat) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(lathe([[0, 0], [0.078, 0], [0.08, 0.012], [0.066, 0.02], [0.06, 0.03], [0.034, 0.05], [0.018, 0.07], [0.015, 0.095], [0.032, 0.105], [0.034, 0.112], [0.016, 0.122],
        [0.018, 0.14], [0.05, 0.158], [0.074, 0.19], [0.086, 0.235], [0.09, 0.27], [0.097, 0.28], [0.094, 0.29], [0.086, 0.3], [0.06, 0.322], [0.028, 0.336], [0.012, 0.345],
        [0.02, 0.356], [0.024, 0.37], [0.016, 0.384], [0, 0.39]]), mat));
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.083, 0.005, 8, 48), mat); band.rotation.x = Math.PI / 2; band.position.y = 0.215; g.add(band);
      handles(g, mat, 0.1, 0.235, 0.045, 0.0075);
      return g;
    },
    // the shield on its wooden mount (a nod to the Brennus)
    shield(mat, wood) {
      const g = new THREE.Group();
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.36, 0.03), wood); board.position.set(0, 0.2, -0.02); board.rotation.x = -0.12; g.add(board);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.12), wood); foot.position.y = 0.015; g.add(foot);
      // convex chased face: a shallow dome with raised rings, squashed to an oval
      const face = lathe([[0, 0.03], [0.03, 0.028], [0.034, 0.03], [0.038, 0.026], [0.07, 0.018], [0.074, 0.021], [0.078, 0.016], [0.105, 0.007], [0.118, 0.004], [0.12, 0]].reverse(), 64);
      const disc = new THREE.Mesh(face, mat); disc.rotation.x = Math.PI / 2 - 0.12; disc.position.set(0, 0.2, -0.004); disc.scale.set(1, 0.8, 1.3); g.add(disc);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.007, 8, 60), mat); rim.scale.set(1, 1.3, 1); rim.rotation.x = -0.12; rim.position.set(0, 0.2, 0.007); g.add(rim);
      const boss = new THREE.Mesh(new THREE.SphereGeometry(0.04, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat); boss.rotation.x = Math.PI / 2 - 0.12; boss.position.set(0, 0.2, 0.006); boss.scale.set(1, 0.35, 1.3); g.add(boss);
      for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; const st = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 8), mat); st.position.set(Math.cos(a) * 0.088, 0.2 + Math.sin(a) * 0.114, 0.01 - Math.sin(a) * 0.011); g.add(st); }
      return g;
    },
    // lidded beer stein
    stein(mat) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(lathe([[0, 0], [0.056, 0], [0.058, 0.01], [0.051, 0.018], [0.048, 0.03], [0.046, 0.15], [0.05, 0.156], [0.05, 0.166], [0.054, 0.17], [0.05, 0.186], [0.03, 0.2], [0.012, 0.205], [0.014, 0.216], [0, 0.222]]), mat));
      for (const y of [0.05, 0.12]) { const b = new THREE.Mesh(new THREE.TorusGeometry(0.0475, 0.004, 6, 40), mat); b.rotation.x = Math.PI / 2; b.position.y = y; g.add(b); }
      const h = new THREE.Mesh(torusArc(0.045, 0.008, Math.PI), mat); h.position.set(0.048, 0.1, 0); h.rotation.z = -Math.PI / 2; g.add(h);
      const lift = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.022, 0.012), mat); lift.position.set(0.055, 0.19, 0); lift.rotation.z = -0.5; g.add(lift);
      return g;
    },
    // open pewter tankard, glass bottom flare
    tankard(mat) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(lathe([[0, 0.012], [0.054, 0], [0.056, 0.012], [0.05, 0.022], [0.044, 0.04], [0.042, 0.15], [0.047, 0.16], [0.045, 0.165], [0.04, 0.158], [0.039, 0.04], [0, 0.03]]), mat));
      const h = new THREE.Mesh(torusArc(0.05, 0.009, Math.PI), mat); h.position.set(0.042, 0.095, 0); h.rotation.z = -Math.PI / 2; g.add(h);
      return g;
    },
    // a stemmed chalice
    goblet(mat) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(lathe([[0, 0], [0.05, 0], [0.05, 0.008], [0.03, 0.02], [0.01, 0.04], [0.008, 0.08], [0.02, 0.09], [0.01, 0.1], [0.02, 0.12], [0.05, 0.15], [0.06, 0.2], [0.064, 0.21], [0.056, 0.205], [0.048, 0.16], [0, 0.13]]), mat));
      return g;
    },
    // medal hanging from a ribbon on a little stand
    medal(mat, wood, ribbon) {
      const g = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.02, 0.07), wood); base.position.y = 0.01; g.add(base);
      for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.24, 8), mat); p.position.set(s * 0.055, 0.14, -0.015); g.add(p); }
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.12, 8), mat); bar.rotation.z = Math.PI / 2; bar.position.set(0, 0.255, -0.015); g.add(bar);
      const rib = new THREE.Shape(); rib.moveTo(-0.03, 0); rib.lineTo(0.03, 0); rib.lineTo(0.008, -0.11); rib.lineTo(-0.008, -0.11); rib.closePath();
      const rm = new THREE.Mesh(new THREE.ShapeGeometry(rib), ribbon); rm.position.set(0, 0.255, -0.01); g.add(rm);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.007, 40), mat); disc.rotation.x = Math.PI / 2; disc.position.set(0, 0.11, -0.004); g.add(disc);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.004, 6, 40), mat); rim.position.set(0, 0.11, 0); g.add(rim);
      const st = star(0.024, 0.01, 0.004); const sm = new THREE.Mesh(st, mat); sm.position.set(0, 0.11, 0.0); g.add(sm);
      return g;
    },
    // wooden shield-shaped plaque with a metal plate
    plaque(mat, wood) {
      const g = new THREE.Group();
      const s = new THREE.Shape();
      s.moveTo(-0.075, 0.2); s.lineTo(0.075, 0.2); s.lineTo(0.075, 0.08); s.quadraticCurveTo(0.07, 0.015, 0, 0); s.quadraticCurveTo(-0.07, 0.015, -0.075, 0.08); s.closePath();
      const b = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.018, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2 }), wood);
      b.position.set(0, 0.03, -0.03); b.rotation.x = -0.18; g.add(b);
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.004, 36), mat); plate.rotation.x = Math.PI / 2 - 0.18; plate.scale.set(1, 1, 1.25); plate.position.set(0, 0.155, -0.0); g.add(plate);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.003, 6, 40), mat); rim.scale.set(1, 1.25, 1); rim.rotation.x = -0.18; rim.position.set(0, 0.155, 0.002); g.add(rim);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.03, 0.08), wood); foot.position.y = 0.015; g.add(foot);
      return g;
    },
    // gold rugby ball on a fluted plinth
    ball(mat, wood, _r, stone) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(lathe([[0, 0], [0.05, 0], [0.05, 0.016], [0.04, 0.024], [0.032, 0.03], [0.03, 0.11], [0.04, 0.118], [0.046, 0.13], [0, 0.13]], 32), stone));
      const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), mat); ball.scale.set(0.072, 0.044, 0.044); ball.position.y = 0.172; ball.rotation.z = 0.35; g.add(ball);
      const seam = new THREE.Mesh(new THREE.TorusGeometry(1, 0.03, 6, 48), mat); seam.scale.set(0.072, 0.044, 0.044); seam.position.y = 0.172; seam.rotation.z = 0.35; g.add(seam);
      return g;
    },
    // star on a column
    column(mat, wood, _r, stone) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(lathe([[0, 0], [0.045, 0], [0.045, 0.014], [0.034, 0.022], [0.026, 0.03], [0.024, 0.15], [0.034, 0.158], [0.036, 0.168], [0, 0.168]], 32), stone));
      const s = new THREE.Mesh(star(0.052, 0.024, 0.014), mat); s.position.y = 0.226; g.add(s);
      return g;
    },
    // small cup on a square plinth
    mini(mat, wood, _r, stone) {
      const g = new THREE.Group();
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.08), stone); p.position.y = 0.025; g.add(p);
      const c = SHAPES.cup(mat); c.scale.setScalar(0.62); c.position.y = 0.05; g.add(c);
      return g;
    },
  };
  function star(R0, r, depth) {
    const s = new THREE.Shape();
    for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r : R0; i ? s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 1 });
    g.translate(0, 0, -depth / 2);
    return g;
  }

  // ------------------------------------------------------------------ god-ray shader
  const RAY = {
    uniforms: { uTime: { value: 0 }, uOp: { value: 0.16 }, uCol: { value: new THREE.Color(1.0, 0.78, 0.48) }, uSeed: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'uniform float uTime, uOp, uSeed; uniform vec3 uCol; varying vec2 vUv;',
      'void main(){',
      '  float e = smoothstep(0.0, 0.3, vUv.x) * smoothstep(1.0, 0.7, vUv.x);',
      '  float l = smoothstep(0.0, 0.06, vUv.y) * pow(1.0 - vUv.y, 1.6);',
      '  float s = 0.55 + 0.25 * sin(vUv.x * 31.0 + uSeed) + 0.2 * sin(vUv.x * 13.0 - uTime * 0.21 + uSeed * 2.0);',
      '  float f = 0.85 + 0.15 * sin(uTime * 0.37 + uSeed * 5.0);',
      '  gl_FragColor = vec4(uCol * e * l * s * f * uOp, 1.0);',
      '}',
    ].join('\n'),
  };
  const GRADE = {
    uniforms: { tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uTime; varying vec2 vUv;',
      'vec3 toSRGB(vec3 c) { c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }',
      'float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
      'void main() {',
      '  vec3 c = toSRGB(texture2D(tDiffuse, vUv).rgb);',
      '  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));',
      '  c = mix(vec3(l), c, 1.06); c = (c - 0.5) * 1.06 + 0.5;',
      '  c *= mix(vec3(0.92, 0.97, 1.08), vec3(1.05, 0.99, 0.9), smoothstep(0.1, 0.8, l));',
      '  vec2 d = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0) * 0.75;',
      '  c *= mix(1.0, smoothstep(1.05, 0.25, length(d)), 0.5);',
      '  c += (hash(vUv * uRes + fract(uTime * 7.31) * 91.7) - 0.5) * 0.018;',
      '  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);',
      '}',
    ].join('\n'),
  };

  // ------------------------------------------------------------------ the room
  const CAB = { W: 1.52, H: 2.62, D: 0.5, base: 0.44, gap: 0.16, z: -0.25 };
  const CAM = { pos: new THREE.Vector3(0, 1.72, 6.55), look: new THREE.Vector3(0, 1.86, 0), fov: 38 };

  class Room {
    constructor(container) {
      this.el = container; this.t = 0; this.running = false; this.slots = []; this.hover = null; this.pinned = null;
      this.mouse = new THREE.Vector2(0, 0); this.par = new THREE.Vector2(0, 0);
      this.onHover = null; this.onPick = null;
      const gl = this.gl = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
      gl.setPixelRatio(Math.min(2, root.devicePixelRatio || 1));
      gl.outputEncoding = THREE.sRGBEncoding;
      gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 0.9;
      const cv = this.canvas = gl.domElement;
      cv.className = 'tr-canvas';
      container.appendChild(cv);
      const scene = this.scene = new THREE.Scene();
      scene.background = new THREE.Color(0x0b0604);
      scene.fog = new THREE.Fog(0x120a05, 9, 18);
      this.camera = new THREE.PerspectiveCamera(CAM.fov, 1, 0.05, 40);
      SEED = 777;
      this.buildEnv();
      this.buildMaterials();
      this.buildRoomShell();
      this.buildLights();
      this.buildRays();
      this.buildMotes();
      this.cabs = [];
      this.itemRoot = new THREE.Group(); scene.add(this.itemRoot);
      this.buildPost();
      this.ray = new THREE.Raycaster();
      this.bindInput();
      this.resize();
    }

    buildEnv() {
      const env = new THREE.Scene();
      env.background = new THREE.Color(0x1a0c05);
      const lamp = (x, y, z, w, h, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m); };
      lamp(0, 4.8, 0, 4, 1.4, 0xffe2b0);
      lamp(-3, 3, -4.5, 2.4, 1.0, 0xffc880);
      lamp(3, 3, -4.5, 2.4, 1.0, 0xffc880);
      lamp(4.9, 1.6, 1.5, 1.4, 2.4, 0xffb060);
      lamp(-4.9, 1.6, 2.5, 1.4, 2.4, 0xffd090);
      lamp(0, 1.2, 4.9, 3, 1.2, 0x5a3418);
      lamp(0, -2, 0, 6, 6, 0x2a160a);
      const pm = new THREE.PMREMGenerator(this.gl);
      this.scene.environment = pm.fromScene(env, 0.03).texture;
      pm.dispose();
    }
    buildMaterials() {
      const pc = panelCanvas(1024);
      this.walnut = new THREE.MeshStandardMaterial({ map: tex(pc, { repeat: [1, 1] }), roughness: 0.6, metalness: 0, envMapIntensity: 0.3 });
      // cabinet wood: darker, lacquered
      const wc = canvas(256, 256), wx = wc.getContext('2d');
      wx.fillStyle = '#1e0f07'; wx.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 160; i++) { wx.strokeStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '150,90,45'},${0.05 + rnd() * 0.08})`; wx.lineWidth = 0.5 + rnd() * 1.5; const y = rnd() * 256; wx.beginPath(); wx.moveTo(0, y); wx.bezierCurveTo(80, y + 4, 170, y - 4, 256, y); wx.stroke(); }
      this.cabWood = new THREE.MeshStandardMaterial({ map: tex(wc), roughness: 0.34, metalness: 0, envMapIntensity: 0.45 });
      this.velvet = new THREE.MeshStandardMaterial({ map: tex(velvetCanvas(256)), roughness: 0.95, metalness: 0, envMapIntensity: 0.15 });
      this.glassShelf = new THREE.MeshStandardMaterial({ color: 0xcfe8e0, transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.1, envMapIntensity: 1.4, depthWrite: false });
      this.glass = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.05, roughness: 0.02, metalness: 0.2, envMapIntensity: 1.8, depthWrite: false });
      this.brass = new THREE.MeshStandardMaterial({ color: 0xd8a650, metalness: 1, roughness: 0.32 });
      this.brassDim = new THREE.MeshStandardMaterial({ color: 0x6a4f22, metalness: 1, roughness: 0.5, envMapIntensity: 0.5 });
      this.gold = new THREE.MeshStandardMaterial({ color: 0xf2c766, metalness: 1, roughness: 0.24, envMapIntensity: 1.5, emissive: 0x1a0d00, emissiveIntensity: 0.3 });
      this.silver = new THREE.MeshStandardMaterial({ color: 0xe2e6ec, metalness: 1, roughness: 0.18, envMapIntensity: 1.2, emissive: 0x101216, emissiveIntensity: 0.4 });
      this.pewter = new THREE.MeshStandardMaterial({ color: 0xaeb2b6, metalness: 1, roughness: 0.34, envMapIntensity: 1.1 });
      this.ghost = new THREE.MeshStandardMaterial({ color: 0x050608, metalness: 0.2, roughness: 0.7, envMapIntensity: 0.15 });
      this.stone = new THREE.MeshStandardMaterial({ color: 0x15161c, metalness: 0.1, roughness: 0.22, envMapIntensity: 0.9 });
      this.ribbons = [0xE5484D, 0x3B6CFF, 0xF4EFE6].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, side: THREE.DoubleSide }));
      this.ribbonGhost = new THREE.MeshStandardMaterial({ color: 0x050608, roughness: 0.8, side: THREE.DoubleSide });
      this.shadowTex = glowTex('0,0,0');
    }
    box(w, h, d, mat, x, y, z, parent) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); (parent || this.scene).add(m); return m;
    }
    buildRoomShell() {
      const s = this.scene;
      // back wall: raised walnut panels, a dado rail, high windows in a recess
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(16, 3.2), this.walnut.clone());
      wall.material.map = tex(panelCanvas(1024), { repeat: [8, 1.6] }); wall.position.set(0, 1.6, -0.8); s.add(wall);
      const upper = new THREE.Mesh(new THREE.PlaneGeometry(16, 3), new THREE.MeshStandardMaterial({ color: 0x1c0f07, roughness: 0.7, envMapIntensity: 0.4 }));
      upper.position.set(0, 4.69, -0.82); s.add(upper);
      this.box(16, 0.12, 0.08, this.cabWood, 0, 3.12, -0.76);   // cornice
      this.box(16, 0.04, 0.1, this.brassDim, 0, 3.19, -0.74);
      this.box(16, 0.18, 0.05, this.cabWood, 0, 0.09, -0.77);   // skirting
      // windows
      const wt = tex(windowCanvas());
      this.windows = [];
      for (const x of [-3.3, -1.1, 1.1, 3.3]) {
        const w = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.95), new THREE.MeshBasicMaterial({ map: wt, toneMapped: false, color: new THREE.Color(1.5, 1.22, 0.86) }));
        w.position.set(x, 3.78, -0.79); s.add(w); this.windows.push(w);
        this.box(1.66, 0.08, 0.14, this.cabWood, x, 3.27, -0.8); this.box(1.66, 0.08, 0.14, this.cabWood, x, 4.29, -0.8);
        for (const sx of [-1, 1]) this.box(0.08, 1.1, 0.14, this.cabWood, x + sx * 0.79, 3.78, -0.8);
      }
      // floor: dark polished planks
      const pc = plankCanvas(1024);
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 10), new THREE.MeshStandardMaterial({ map: tex(pc, { repeat: [4, 2.5] }), roughness: 0.42, metalness: 0, envMapIntensity: 0.35 }));
      floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, 4.2); s.add(floor);
      // light pools where the shafts land
      const pool = glowTex('255,200,130');
      this.pools = [];
      for (const [x, z, w] of [[-4.1, 2.6, 1.6], [-2.2, 2.9, 1.5], [-0.2, 3.1, 1.5], [1.8, 2.8, 1.3]]) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.55), new THREE.MeshBasicMaterial({ map: pool, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
        p.rotation.x = -Math.PI / 2; p.position.set(x, 0.005, z); s.add(p); this.pools.push(p);
      }
      // pilasters with brass capitals between and beside the cabinets
      const span = CAB.W * 4 + CAB.gap * 3;
      for (const x of [-span / 2 - 0.22, span / 2 + 0.22]) {
        this.box(0.26, 3.1, 0.14, this.cabWood, x, 1.55, -0.68);
        this.box(0.34, 0.08, 0.2, this.brass, x, 3.08, -0.66);
        this.box(0.34, 0.14, 0.2, this.cabWood, x, 0.07, -0.66);
      }
      // wall sconces outside the cabinets
      this.sconces = [];
      const glow = glowTex('255,214,150');
      for (const x of [-span / 2 - 0.95, span / 2 + 0.95]) {
        const g = new THREE.Group(); g.position.set(x, 2.25, -0.72); s.add(g);
        this.box(0.08, 0.16, 0.03, this.brass, 0, 0, 0, g);
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.18, 8), this.brass); arm.rotation.x = Math.PI / 2; arm.position.set(0, 0, 0.09); g.add(arm);
        const shade = new THREE.Mesh(lathe([[0.03, 0], [0.07, 0.12], [0.068, 0.125], [0.028, 0.004]], 24), new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffb060, emissiveIntensity: 1.6, roughness: 0.8, side: THREE.DoubleSide }));
        shade.position.set(0, 0.0, 0.18); g.add(shade);
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55, toneMapped: false }));
        sp.scale.set(0.9, 0.9, 1); sp.position.set(0, 0.06, 0.2); g.add(sp);
        const l = new THREE.PointLight(0xffb870, 0.9, 3.5, 2); l.position.set(0, 0.06, 0.3); g.add(l);
        this.sconces.push(g);
      }
    }
    buildLights() {
      this.scene.add(new THREE.HemisphereLight(0x6a4630, 0x0a0503, 0.18));
      const key = new THREE.DirectionalLight(0xffdcb0, 0.28); key.position.set(3, 5, 6); this.scene.add(key);
      const fill = new THREE.DirectionalLight(0x6f86c8, 0.12); fill.position.set(-5, 2, 4); this.scene.add(fill);
      // museum spot that follows the hovered piece
      const sp = this.spot = new THREE.SpotLight(0xfff0d0, 0, 6, 0.16, 0.6, 1.5);
      sp.position.set(0, 3.6, 2.6); this.scene.add(sp); this.scene.add(sp.target);
      this.spotK = 0;
      // warm halo on the velvet behind the hovered piece
      this.halo = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), new THREE.MeshBasicMaterial({ map: glowTex('255,200,120'), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      this.halo.renderOrder = 3; this.scene.add(this.halo);
    }
    buildRays() {
      this.rays = [];
      const cam = CAM.pos;
      const add = (ax, ay, az, bx, by, bz, wa, wb, op, seed) => {
        const A = new THREE.Vector3(ax, ay, az), B = new THREE.Vector3(bx, by, bz);
        const mid = A.clone().add(B).multiplyScalar(0.5), view = cam.clone().sub(mid).normalize();
        const side = new THREE.Vector3().subVectors(B, A).cross(view).normalize();
        const p = [A.clone().addScaledVector(side, -wa), A.clone().addScaledVector(side, wa), B.clone().addScaledVector(side, -wb), B.clone().addScaledVector(side, wb)];
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([].concat(...p.map((v) => [v.x, v.y, v.z])), 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
        g.setIndex([0, 2, 1, 1, 2, 3]);
        const m = new THREE.ShaderMaterial({ uniforms: THREE.UniformsUtils.clone(RAY.uniforms), vertexShader: RAY.vertexShader, fragmentShader: RAY.fragmentShader,
          transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
        m.uniforms.uOp.value = op; m.uniforms.uSeed.value = seed;
        const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 5; this.scene.add(mesh);
        this.rays.push({ mesh, A, B, wa, wb });
      };
      // shafts from each window, slanting down toward the front-left
      [-3.3, -1.1, 1.1, 3.3].forEach((x, i) => {
        add(x, 3.8, -0.7, x - 1.0, 0, 2.9, 0.6, 1.0, 0.12, i * 1.7);
        add(x + 0.3, 3.75, -0.6, x - 0.65, 0.2, 2.4, 0.2, 0.4, 0.11, i * 2.3 + 0.7);
        add(x - 0.4, 3.85, -0.6, x - 1.45, 0.1, 2.7, 0.16, 0.34, 0.08, i * 3.1 + 1.3);
      });
    }
    buildMotes() {
      const N = 520, pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
      this.motes = [];
      for (let i = 0; i < N; i++) {
        let x, y, z, k;
        if (rnd() < 0.75) {
          const r = this.rays[(rnd() * this.rays.length) | 0], t = 0.08 + rnd() * 0.85;
          const P = r.A.clone().lerp(r.B, t), w = (r.wa + (r.wb - r.wa) * t) * 0.8;
          x = P.x + (rnd() - 0.5) * w * 2; y = P.y + (rnd() - 0.5) * 0.3; z = P.z + (rnd() - 0.5) * w; k = 0.5 + rnd() * 0.5;
        } else { x = (rnd() - 0.5) * 9; y = 0.2 + rnd() * 3.8; z = -0.1 + rnd() * 3.5; k = 0.12 + rnd() * 0.15; }
        this.motes.push({ x, y, z, k, ph: rnd() * 7, am: 0.02 + rnd() * 0.06, sp: 0.2 + rnd() * 0.5 });
        pos.set([x, y, z], i * 3);
      }
      this.moteGeo = new THREE.BufferGeometry();
      this.moteGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      this.moteGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const pts = new THREE.Points(this.moteGeo, new THREE.PointsMaterial({ size: 0.022, map: glowTex('255,230,190'), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      pts.renderOrder = 6; this.scene.add(pts);
    }
    buildPost() {
      this.post = null;
      if (!(THREE.EffectComposer && THREE.RenderPass && THREE.ShaderPass && THREE.UnrealBloomPass) || /[?&]nopost\b/.test(root.location.search || '')) return;
      try {
        const gl = this.gl, gl2 = gl.capabilities.isWebGL2;
        const o = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, stencilBuffer: false };
        let rt;
        if (gl2 && THREE.WebGLMultisampleRenderTarget) { rt = new THREE.WebGLMultisampleRenderTarget(16, 16, o); rt.samples = 4; }
        else rt = new THREE.WebGLRenderTarget(16, 16, o);
        const comp = new THREE.EffectComposer(gl, rt);
        comp.addPass(new THREE.RenderPass(this.scene, this.camera));
        const bloom = new THREE.UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.6, 0.86);
        comp.addPass(bloom);
        const grade = new THREE.ShaderPass(GRADE); comp.addPass(grade);
        this.post = { comp, bloom, grade };
      } catch (e) { this.post = null; }
    }

    // ---------------------------------------------------------------- cabinets + items
    // groups: [{key, title, rows:[{id, name, done, hidden, shape, metal}]}] -> rebuild every cabinet
    setGroups(groups) {
      for (const c of this.cabs) { this.scene.remove(c.grp); c.grp.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.map && o.material.userData.own) o.material.map.dispose(); }); }
      this.cabs = []; this.slots = []; this.hover = null;
      const n = groups.length, span = CAB.W * n + CAB.gap * (n - 1);
      groups.forEach((g, i) => this.buildCabinet(g, -span / 2 + CAB.W / 2 + i * (CAB.W + CAB.gap)));
    }
    buildCabinet(gdef, cx) {
      const grp = new THREE.Group(); grp.position.set(cx, 0, CAB.z); this.scene.add(grp);
      const { W, H, D, base } = CAB, wood = this.cabWood;
      const b = (w, h, d, m, x, y, z) => this.box(w, h, d, m, x, y, z, grp);
      // carcass
      b(W + 0.08, base, D + 0.06, wood, 0, base / 2, 0);
      b(W + 0.12, 0.03, D + 0.1, this.brassDim, 0, base + 0.005, 0);
      for (const s of [-1, 1]) { b(0.07, 0.26, 0.012, this.brassDim, s * W * 0.25, base * 0.5, D / 2 + 0.035); }   // drawer pulls
      b(W * 0.92, 0.012, 0.01, this.brassDim, 0, base * 0.88, D / 2 + 0.032);
      for (const s of [-1, 1]) b(0.07, H - base, D, wood, s * (W / 2 - 0.035), (H + base) / 2, 0);
      b(W + 0.14, 0.1, D + 0.12, wood, 0, H + 0.05, 0);
      b(W + 0.2, 0.06, D + 0.16, wood, 0, H + 0.13, 0);
      b(W + 0.08, 0.2, D + 0.06, wood, 0, H + 0.26, 0);
      b(W + 0.22, 0.04, D + 0.18, this.brassDim, 0, H + 0.38, 0);
      const back = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.14, H - base), this.velvet); back.position.set(0, (H + base) / 2, -D / 2 + 0.01); grp.add(back);
      // engraved brass sign on the crown
      const sc = brassCanvas(1024, 150, gdef.title.toUpperCase(), `${gdef.got} / ${gdef.rows.length}`);
      const st = tex(sc); st.anisotropy = 8;
      const sm = new THREE.MeshStandardMaterial({ map: st, metalness: 0.75, roughness: 0.38, emissive: 0xffffff, emissiveMap: st, emissiveIntensity: 0.22 });
      sm.userData.own = true;
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.86, W * 0.86 * 150 / 1024), sm); sign.position.set(0, H + 0.26, D / 2 + 0.035); grp.add(sign);
      // interior: warm strip light at the top, shelves
      const strip = new THREE.Mesh(new THREE.BoxGeometry(W - 0.2, 0.015, 0.03), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.5, 1.8), toneMapped: false })); strip.position.set(0, H - 0.02, D / 2 - 0.06); grp.add(strip);
      const l1 = new THREE.PointLight(0xffd7a0, 1.6, 2.6, 1.6); l1.position.set(0, H - 0.12, 0.18); grp.add(l1);
      const l2 = new THREE.PointLight(0xffcf90, 0.9, 2.2, 1.6); l2.position.set(0, base + (H - base) * 0.38, 0.35); grp.add(l2);
      const tiers = gdef.key === 'silver' ? 2 : 4, tierH = (H - base) / tiers, inner = W - 0.16;
      for (let t = 1; t < tiers; t++) {
        const y = base + t * tierH;
        const sh = new THREE.Mesh(new THREE.BoxGeometry(inner, 0.012, D - 0.06), this.glassShelf); sh.position.set(0, y, 0); sh.renderOrder = 2; grp.add(sh);
        const edge = new THREE.Mesh(new THREE.BoxGeometry(inner, 0.014, 0.004), new THREE.MeshStandardMaterial({ color: 0x9fd6c4, roughness: 0.1, metalness: 0.2, emissive: 0x1a3028, transparent: true, opacity: 0.7 }));
        edge.position.set(0, y, (D - 0.06) / 2); grp.add(edge);
      }
      // glass doors with brass muntins and a soft glare streak
      const gz = D / 2 + 0.015;
      const door = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.07, H - base), this.glass); door.position.set(0, (H + base) / 2, gz); door.renderOrder = 8; grp.add(door);
      b(0.025, H - base, 0.02, wood, 0, (H + base) / 2, gz);
      b(W - 0.07, 0.025, 0.02, wood, 0, base + 0.012, gz); b(W - 0.07, 0.025, 0.02, wood, 0, H - 0.012, gz);
      for (const s of [-1, 1]) b(0.012, 0.09, 0.02, this.brass, s * 0.035, base + (H - base) * 0.5, gz + 0.015);
      const gl = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.1, H - base), new THREE.MeshBasicMaterial({ map: this.glareTex(), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      gl.position.set(0, (H + base) / 2, gz + 0.002); gl.renderOrder = 9; grp.add(gl);
      // items, spread over the tiers top-down
      const rows = gdef.rows, per = [];
      let left = rows.length;
      for (let t = 0; t < tiers; t++) { const k = Math.ceil(left / (tiers - t)); per.push(k); left -= k; }
      let idx = 0;
      per.forEach((k, t) => {
        const y = base + (tiers - 1 - t) * tierH + (t === tiers - 1 ? 0 : 0.006);
        for (let j = 0; j < k; j++, idx++) {
          const x = (j - (k - 1) / 2) * (inner / Math.max(k, 3)) * (k === 1 ? 0 : 1);
          this.buildSlot(grp, rows[idx], gdef, x, y + 0.006, tiers === 2 ? 2.1 : 1.3, cx);
        }
      });
      this.cabs.push({ grp, key: gdef.key });
    }
    glareTex() {
      if (this._glare) return this._glare;
      const c = canvas(256, 512), x = c.getContext('2d');
      x.translate(128, 256); x.rotate(-0.5);
      const g = x.createLinearGradient(-160, 0, 160, 0);
      g.addColorStop(0, 'rgba(255,230,190,0)'); g.addColorStop(0.42, 'rgba(255,230,190,0)'); g.addColorStop(0.47, 'rgba(255,235,200,0.22)'); g.addColorStop(0.5, 'rgba(255,235,200,0.05)');
      g.addColorStop(0.56, 'rgba(255,235,200,0.12)'); g.addColorStop(0.6, 'rgba(255,230,190,0)'); g.addColorStop(1, 'rgba(255,230,190,0)');
      x.fillStyle = g; x.fillRect(-300, -400, 600, 800);
      return (this._glare = tex(c));
    }
    buildSlot(grp, row, gdef, x, y, scale, cx) {
      const g = new THREE.Group(); g.position.set(x, y, -0.02); grp.add(g);
      const lit = row.done, secret = !row.done && row.hidden;
      // plinth with a brass plaque
      const pw = 0.17 * Math.min(scale, 1.6), ph = 0.045 * Math.min(scale, 1.4);
      const pl = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, 0.13 * Math.min(scale, 1.6)), this.stone); pl.position.y = ph / 2; g.add(pl);
      const plq = new THREE.Mesh(new THREE.BoxGeometry(pw * 0.6, ph * 0.5, 0.004), lit ? this.brass : this.brassDim); plq.position.set(0, ph / 2, 0.065 * Math.min(scale, 1.6) + 0.002); g.add(plq);
      // soft contact shadow on the shelf
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(0.3 * scale, 0.2 * scale), new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, opacity: 0.55, depthWrite: false }));
      sh.rotation.x = -Math.PI / 2; sh.position.y = 0.002; g.add(sh);
      let obj = null;
      if (!secret) {
        const mat = lit ? (row.metal === 'silver' ? this.silver : row.metal === 'pewter' ? this.pewter : this.gold) : this.ghost;
        const rib = lit ? this.ribbons[(row.ribbon || 0) % this.ribbons.length] : this.ribbonGhost;
        obj = (SHAPES[row.shape] || SHAPES.mini)(mat, lit ? this.cabWood : this.ghost, rib, lit ? this.stone : this.ghost);
        obj.scale.setScalar(scale); obj.position.y = ph; g.add(obj);
      }
      // invisible hit box
      const hb = new THREE.Mesh(new THREE.BoxGeometry(0.3 * Math.min(scale, 1.6), 0.36 * scale + ph, 0.2), new THREE.MeshBasicMaterial());
      hb.visible = false; hb.position.y = (0.36 * scale + ph) / 2; g.add(hb);
      const top = new THREE.Vector3(x + cx, y + ph + 0.34 * scale, CAB.z);
      const slot = { id: row.id, row, group: gdef.key, g, obj, hb, lit, scale, top, ph, spin: 0 };
      hb.userData.slot = slot;
      this.slots.push(slot);
    }

    // ---------------------------------------------------------------- input
    bindInput() {
      const cv = this.canvas;
      cv.addEventListener('pointermove', (e) => {
        const r = cv.getBoundingClientRect();
        this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        this.pick(false);
      });
      cv.addEventListener('pointerleave', () => { this.mouse.set(0, 0); if (!this.pinned) this.setHover(null); });
      cv.addEventListener('click', () => { const s = this.pick(true); this.pinned = s || null; if (this.onPick) this.onPick(s ? s.id : null); });
    }
    pick(click) {
      this.ray.setFromCamera(this.mouse, this.camera);
      const hits = this.ray.intersectObjects(this.slots.map((s) => s.hb), false);
      const s = hits.length ? hits[0].object.userData.slot : null;
      this.canvas.style.cursor = s ? 'pointer' : '';
      if (!click && !this.pinned) this.setHover(s);
      if (click) this.setHover(s);
      return s;
    }
    setHover(s) {
      if (this.hover === s) return;
      this.hover = s;
      if (s) { this.halo.position.set(s.top.x, s.top.y - 0.17 * s.scale, CAB.z - CAB.D / 2 + 0.02); this.halo.scale.setScalar(Math.min(s.scale, 1.6)); this.spot.target.position.copy(s.top).add(new THREE.Vector3(0, -0.15 * s.scale, 0)); this.spot.position.set(s.top.x + 0.4, s.top.y + 2.2, 2.4); }
      if (this.onHover) this.onHover(s ? s.id : null);
    }
    select(id) { const s = this.slots.find((x) => x.id === id) || null; this.pinned = s; this.setHover(s); return s; }
    // screen position (CSS px inside the container) of a slot's top
    project(id) {
      const s = this.slots.find((x) => x.id === id); if (!s) return null;
      const v = s.top.clone().project(this.camera), r = this.el.getBoundingClientRect();
      const b = new THREE.Vector3(s.top.x, s.top.y - 0.36 * s.scale - 0.05, s.top.z).project(this.camera);
      return { x: (v.x + 1) / 2 * r.width, y: (1 - v.y) / 2 * r.height, bottom: (1 - b.y) / 2 * r.height, w: r.width, h: r.height };
    }
    slotIds() { return this.slots.map((s) => s.id); }

    // ---------------------------------------------------------------- loop
    resize() {
      const w = this.el.clientWidth || root.innerWidth, h = this.el.clientHeight || root.innerHeight;
      this.gl.setSize(w, h, false);
      this.camera.aspect = w / h;
      // keep all four cabinets in frame on narrower windows
      const need = 7.6, vfov = 2 * Math.atan(need / 2 / CAM.pos.z / this.camera.aspect) * 180 / Math.PI;
      this.camera.fov = Math.max(CAM.fov, Math.min(60, vfov));
      this.camera.updateProjectionMatrix();
      if (this.post) {
        const pr = this.gl.getPixelRatio();
        this.post.comp.setSize(w, h); this.post.bloom.setSize(w * pr / 2, h * pr / 2);
        this.post.grade.uniforms.uRes.value.set(w * pr, h * pr);
      }
    }
    start() {
      if (this.running) return;
      this.running = true; this.last = performance.now();
      const loop = (now) => {
        if (!this.running) return;
        const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
        this.frame(dt);
        this.raf = requestAnimationFrame(loop);
      };
      this.raf = requestAnimationFrame(loop);
    }
    stop() { this.running = false; if (this.raf) cancelAnimationFrame(this.raf); }
    frame(dt) {
      this.t += dt;
      const t = this.t;
      // gentle parallax with the pointer
      this.par.lerp(this.mouse, Math.min(1, dt * 2.5));
      this.camera.position.set(CAM.pos.x + this.par.x * 0.22, CAM.pos.y + this.par.y * 0.1, CAM.pos.z);
      this.camera.lookAt(CAM.look);
      for (const r of this.rays) r.mesh.material.uniforms.uTime.value = t;
      // dust: slow drift, twinkles brighter inside the shafts
      const p = this.moteGeo.attributes.position, c = this.moteGeo.attributes.color;
      for (let i = 0; i < this.motes.length; i++) {
        const m = this.motes[i];
        p.setXYZ(i, m.x + Math.sin(t * m.sp + m.ph) * m.am * 2, m.y + Math.sin(t * m.sp * 0.7 + m.ph * 2) * m.am - ((t * 0.012 * m.sp) % 0.25), m.z + Math.cos(t * m.sp * 0.6 + m.ph) * m.am);
        const k = m.k * (0.6 + 0.4 * Math.sin(t * 1.7 + m.ph * 3));
        c.setXYZ(i, k, k * 0.86, k * 0.66);
      }
      p.needsUpdate = true; c.needsUpdate = true;
      // the hovered piece lifts a touch and turns; a museum spot fades onto it
      for (const s of this.slots) {
        const on = s === this.hover;
        s.lift = (s.lift || 0) + ((on ? 1 : 0) - (s.lift || 0)) * Math.min(1, dt * 8);
        if (s.obj) {
          s.obj.position.y = s.ph + s.lift * 0.012 * s.scale;
          if (on) s.spin += dt * 0.9; else s.spin *= 1 - Math.min(1, dt * 3);
          s.obj.rotation.y = Math.sin(s.spin) * 0.5;
        }
      }
      this.spotK += ((this.hover ? 1 : 0) - this.spotK) * Math.min(1, dt * 6);
      this.spot.intensity = this.spotK * 4;
      this.halo.material.opacity = this.spotK * (this.hover && this.hover.lit ? 0.55 : 0.3);
      if (this.post) { this.post.grade.uniforms.uTime.value = t; this.post.comp.render(dt); }
      else this.gl.render(this.scene, this.camera);
    }
  }

  R.TrophyRoom = {
    available() { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } },
    create(container) { return new Room(container); },
  };
})(globalThis);
