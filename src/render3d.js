// three.js renderer: same public interface as the 2D Renderer in render.js
// (constructor(canvas), draw(g, dt, ui), popup, banner, burst, resize, cam, shake,
// popups, particles, menuMode, touchUI, aimY). Reads game state only.
// World mapping: engine x -> three x, engine y -> three z, height (ball.z) -> three y.
(function (root) {
  'use strict';
  const R = root.Rugby, THREE = root.THREE;
  const TX = (s) => (root.Rugby && root.Rugby.I18n ? root.Rugby.I18n.x(s) : s);
  if (!R || !THREE) return;
  const F = R.F;
  const DEG = Math.PI / 180;
  const DISPLAY = "'Bebas Neue', Impact, 'Arial Narrow', sans-serif";
  const BODY = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif";
  const SKIN = ['#f1c9a5', '#d9a47c', '#a86f4c', '#7a4a2c', '#e8b892', '#c48a62', '#8d5a3b'];
  const SKIN_ALL = ['#f6d3b5', '#f1c9a5', '#e8b88f', '#d9a479', '#c68b60', '#a86f48', '#8a5636', '#6b4027', '#4e2e1c'];
  const HAIR_ALL = ['#2a1a10', '#3b281c', '#5a3a22', '#7a5230', '#b07a3c', '#d6b06a', '#1a1414', '#8a3a1a'];
  const BOOTS = [['#15151a', '#f4f4f4'], ['#f4f4f4', '#15151a'], ['#ff4d2e', '#15151a'], ['#2ad1ff', '#f4f4f4'], ['#E8B64C', '#15151a'], ['#ffcf2e', '#15151a'], ['#1a1a1a', '#ff4d2e'], ['#e8e8ec', '#2f6fe0'], ['#ff2e8a', '#f4f4f4'], ['#15151a', '#E8B64C']];
  // jersey design per team: a few real ones, the rest a stable pick
  const PATTERNS = { racing: 'hoops', bayonne: 'band', clermont: 'band', toulon: 'yoke', bordeaux: 'chevron', larochelle: 'yoke', stadefrancais: 'chevron', pau: 'panels', castres: 'band', montpellier: 'sash', lyon: 'chevron', perpignan: 'hoops', vannes: 'panels', toulouse: 'panels', france: 'panels', 'new-zealand': 'panels', 'south-africa': 'yoke', ireland: 'panels', england: 'band', scotland: 'panels', australia: 'yoke', argentina: 'hoops', japan: 'hoops', fiji: 'chevron' };
  const patternOf = (def) => (def && (PATTERNS[def.id] || ['band', 'chevron', 'yoke', 'panels', 'hoops'][hashStr(def.id || def.name || '') % 5])) || 'band';
  const hashStr = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  // brand palette: ink / navy, gold accent, crimson, ivory, cobalt (info)
  const PAL = { ink: '#0A0E1A', navy: '#111A2E', gold: '#E8B64C', goldL: '#F5D58A', crimson: '#E5484D', ivory: '#F4EFE6', cobalt: '#3B6CFF' };
  const GOLD = PAL.gold;
  const PS = 1.22; // player scale (slightly larger than life for readability)
  const BS = 1.1; // ball scale (the lathe profile is real Size-5 proportions; slight oversize for readability)
  // post-processing scripts (vendor/three-post.js) are optional: without them the match renders directly
  const POST = !!(THREE.EffectComposer && THREE.RenderPass && THREE.ShaderPass && THREE.UnrealBloomPass);
  // drawing-buffer budget at high quality, in device pixels (resize)
  const HIGH_PX = 3.4e6;

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, k) => a + (b - a) * k;
  const ramp = (v, a, b) => clamp((v - a) / (b - a), 0, 1);
  const shade = (hex, k) => {
    const n = parseInt(String(hex).replace('#', '').padEnd(6, '0').slice(0, 6), 16);
    const f = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
    return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
  };
  // colours are authored in sRGB; the renderer works in linear space
  const lin = (css) => new THREE.Color(css).convertSRGBToLinear();
  const setLin = (c, css) => c.setStyle(css).convertSRGBToLinear();
  const FALLBACK = [
    { main: '#2f6fe0', dark: '#173f8f', light: '#9cc1ff', stripe: '#ffffff', shorts: '#f4f6fb', socks: '#2f6fe0', text: '#fff' },
    { main: '#d8343a', dark: '#7d1418', light: '#ffb0b0', stripe: '#ffffff', shorts: '#1c1c22', socks: '#d8343a', text: '#fff' },
  ];
  // same derivation (and cache) as kitOf in render.js
  function kitOf(g, t) {
    const d = g && g.teamDefs && g.teamDefs[t];
    if (!d) return FALLBACK[t];
    if (!d._kit) {
      const c = d.colors;
      d._kit = { main: c.primary, dark: shade(c.primary, 0.55), stripe: c.secondary || '#fff', shorts: c.shorts || '#1c1c22', socks: c.socks || c.primary, text: c.text || '#fff', light: shade(c.primary, 1.5) };
    }
    return d._kit;
  }
  const luminance = (css) => { const c = new THREE.Color(css); return c.r * 0.3 + c.g * 0.59 + c.b * 0.11; };
  // small seeded PRNG so the stadium dressing is the same every load
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function canvasTex(w, h, draw, linear) {
    const c = makeCanvas(w, h), ctx = c.getContext('2d');
    draw(ctx, w, h);
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = 4;
    if (!linear) t.encoding = THREE.sRGBEncoding;
    return t;
  }
  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, h / 2, w / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  // parallelogram (broadcast "slant" panels)
  function slant(ctx, x, y, w, h, k) {
    ctx.beginPath(); ctx.moveTo(x + k, y); ctx.lineTo(x + w + k, y); ctx.lineTo(x + w - k, y + h); ctx.lineTo(x - k, y + h); ctx.closePath();
  }
  // tiling value-noise fBm in [0,1] (size x size, wraps on both axes)
  function tileNoise(size, cells, octaves, rand) {
    const out = new Float32Array(size * size);
    let amp = 1, tot = 0;
    for (let o = 0; o < octaves; o++, cells *= 2, amp *= 0.5) {
      const lat = new Float32Array(cells * cells);
      for (let i = 0; i < lat.length; i++) lat[i] = rand();
      const k = cells / size;
      for (let y = 0; y < size; y++) {
        const fy = y * k, iy = Math.floor(fy), ty = fy - iy, sy = ty * ty * (3 - 2 * ty);
        const y0 = (iy % cells) * cells, y1 = ((iy + 1) % cells) * cells;
        for (let x = 0; x < size; x++) {
          const fx = x * k, ix = Math.floor(fx), tx = fx - ix, sx = tx * tx * (3 - 2 * tx);
          const x0 = ix % cells, x1 = (ix + 1) % cells;
          const a = lat[y0 + x0] + (lat[y0 + x1] - lat[y0 + x0]) * sx;
          const b = lat[y1 + x0] + (lat[y1 + x1] - lat[y1 + x0]) * sx;
          out[y * size + x] += (a + (b - a) * sy) * amp;
        }
      }
      tot += amp;
    }
    for (let i = 0; i < out.length; i++) out[i] /= tot;
    return out;
  }

  // merges many static meshes into one geometry per material (position, normal, uv, colour)
  class Merger {
    constructor() { this.parts = {}; this._c = new THREE.Color(); }
    add(key, geo, m4, color) {
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      if (m4) g.applyMatrix4(m4);
      if (color != null) {
        const c = this._c.set(color).convertSRGBToLinear(), n = g.attributes.position.count, a = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
        g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      }
      (this.parts[key] = this.parts[key] || []).push(g);
    }
    geometry(key) {
      const list = this.parts[key];
      if (!list || !list.length) return null;
      let n = 0;
      for (const g of list) n += g.attributes.position.count;
      const out = new THREE.BufferGeometry();
      for (const [name, size, def] of [['position', 3, 0], ['normal', 3, 0], ['uv', 2, 0], ['color', 3, 1]]) {
        if (!list.some((g) => g.attributes[name])) continue;
        const arr = new Float32Array(n * size);
        let o = 0;
        for (const g of list) {
          const a = g.attributes[name], c = g.attributes.position.count;
          if (a) arr.set(a.array.subarray(0, c * size), o); else arr.fill(def, o, o + c * size);
          o += c * size;
        }
        out.setAttribute(name, new THREE.BufferAttribute(arr, size));
      }
      out.computeBoundingSphere();
      return out;
    }
  }

  // ---------- skinned player body ----------
  // one mesh per player: every part is skinned to the rig's bones, colour comes from a per-vertex slot
  const SLOT = { skin: 0, shirt: 1, shorts: 2, socks: 3, boot: 4, hair: 5, stripe: 6, eye: 7, sole: 8, lip: 9 };
  const B = { pose: 0, hips: 1, torso: 2, chest: 3, head: 4, shL: 5, elL: 6, shR: 7, elR: 8, hpL: 9, knL: 10, hpR: 11, knR: 12, hair: 13, afro: 14, bun: 15, cap: 16, beard: 17 };
  const bw = (b0, b1, t) => (t <= 0 ? [b0, 1] : t >= 1 ? [b1, 1] : [b0, 1 - t, b1, t]);
  class BodyBuilder {
    constructor() { this.P = []; this.N = []; this.U = []; this.SI = []; this.SW = []; this.S = []; this.I = []; }
    vert(p, n, u, v, w, slot) {
      this.P.push(p.x, p.y, p.z); this.N.push(n.x, n.y, n.z); this.U.push(u, v);
      this.SI.push(w[0], w[2] || 0, 0, 0); this.SW.push(w[1], w[3] || 0, 0, 0); this.S.push(slot);
      return this.P.length / 3 - 1;
    }
    // rings: [y, rx, rz, cx, cz, slot] along local y of `frame`; ring i's slot colours the band i -> i+1
    tube(frame, rings, weight, opt = {}) {
      const seg = opt.seg || 14, vf = opt.v;
      const nm = new THREE.Matrix3().getNormalMatrix(frame);
      const p = new THREE.Vector3(), n = new THREE.Vector3();
      const rad = rings.map((r) => (r[1] + r[2]) / 2), cache = {};
      const asc = rings[rings.length - 1][0] > rings[0][0];
      const ring = (i, slot) => {
        const key = i + ':' + slot;
        if (cache[key] !== undefined) return cache[key];
        const [y, rx, rz, cx = 0, cz = 0] = rings[i];
        const ip = Math.max(0, i - 1), inx = Math.min(rings.length - 1, i + 1);
        const slope = (rad[inx] - rad[ip]) / ((rings[inx][0] - rings[ip][0]) || 1e-4);
        const pole = rx < 1e-4 && rz < 1e-4, w = weight(y), base = this.P.length / 3;
        for (let j = 0; j <= seg; j++) {
          const a = (j / seg) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a);
          p.set(cx + rx * s, y, cz + rz * c);
          if (pole) n.set(0, Math.sign(y - rings[i === 0 ? 1 : i - 1][0]), 0);
          else n.set(s * rad[i] / Math.max(rx, 1e-3), -slope, c * rad[i] / Math.max(rz, 1e-3)).normalize();
          p.applyMatrix4(frame); n.applyMatrix3(nm).normalize();
          this.vert(p, n, j / seg, vf ? vf(y) : 0, w, slot);
        }
        return (cache[key] = base);
      };
      for (let i = 0; i < rings.length - 1; i++) {
        const slot = rings[i][5] || 0, a = ring(i, slot), b = ring(i + 1, slot);
        for (let j = 0; j < seg; j++) {
          if (asc) this.I.push(a + j, a + j + 1, b + j, a + j + 1, b + j + 1, b + j);
          else this.I.push(a + j, b + j, a + j + 1, a + j + 1, b + j, b + j + 1);
        }
      }
    }
    addGeo(geo, frame, slot, weight) {
      const pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
      const nm = new THREE.Matrix3().getNormalMatrix(frame);
      const p = new THREE.Vector3(), n = new THREE.Vector3(), base = this.P.length / 3;
      for (let i = 0; i < pos.count; i++) {
        p.fromBufferAttribute(pos, i); n.fromBufferAttribute(nor, i);
        const w = typeof weight === 'function' ? weight(p) : weight;
        p.applyMatrix4(frame); n.applyMatrix3(nm).normalize();
        this.vert(p, n, uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0, w, slot);
      }
      if (geo.index) for (let i = 0; i < geo.index.count; i++) this.I.push(base + geo.index.getX(i));
      else for (let i = 0; i < pos.count; i++) this.I.push(base + i);
    }
    build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2));
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.SI, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.SW, 4));
      g.setAttribute('slot', new THREE.Float32BufferAttribute(this.S, 1));
      g.setIndex(this.I);
      g.computeBoundingSphere();
      return g;
    }
  }

  // bone hierarchy (same names and rest transforms the animation code drives)
  function makeBones() {
    const list = [];
    const mk = (parent, x, y, z) => { const b = new THREE.Bone(); b.position.set(x, y, z); if (parent) parent.add(b); list.push(b); return b; };
    const pose = mk(null, 0, 0, 0);
    const hips = mk(pose, 0, 0.95, 0);
    const torso = mk(hips, 0, 0, 0);
    const chest = mk(torso, 0, 0, 0);
    const head = mk(chest, 0, 0.86, 0);
    const arms = [], legs = [];
    for (const s of [-1, 1]) {
      const sh = mk(chest, 0, 0.6, s * 0.27); sh.rotation.x = -s * 0.1;
      const el = mk(sh, 0, -0.3, 0);
      arms.push({ sh, el });
    }
    for (const s of [-1, 1]) {
      const hp = mk(hips, 0, -0.07, s * 0.11);
      const kn = mk(hp, 0, -0.42, 0);
      legs.push({ hp, kn });
    }
    const hairB = { hair: mk(head, 0, 0, 0), afro: mk(head, 0, 0, 0), bun: mk(head, 0, 0, 0), cap: mk(head, 0, 0, 0), beard: mk(head, 0, 0, 0) };
    return { list, pose, hips, torso, chest, head, arms, legs, hairB };
  }

  function buildBodyGeometry() {
    const bones = makeBones();
    bones.pose.updateMatrixWorld(true);
    const W = (b) => b.matrixWorld.clone();
    const M4 = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
    const bb = new BodyBuilder();
    const S = SLOT;
    // torso + shorts + neck: one continuous surface, weights blend hips -> torso -> chest -> head
    const shirtV = (y) => 0.25 + 0.75 * ramp(y, 0.07, 0.7);
    bb.tube(W(bones.hips), [
      [-0.17, 0, 0, 0, 0, S.shorts], [-0.15, 0.07, 0.1, 0, 0, S.shorts], [-0.1, 0.125, 0.175, -0.005, 0, S.shorts],
      [-0.03, 0.15, 0.205, -0.012, 0, S.shorts], [0.04, 0.147, 0.204, -0.008, 0, S.shorts],
      [0.07, 0.145, 0.2, 0, 0, S.shirt], [0.074, 0.158, 0.213, 0, 0, S.shirt], [0.16, 0.148, 0.206, 0.006, 0, S.shirt],
      [0.3, 0.158, 0.228, 0.015, 0, S.shirt], [0.42, 0.172, 0.258, 0.025, 0, S.shirt], [0.52, 0.168, 0.282, 0.018, 0, S.shirt],
      [0.59, 0.15, 0.29, 0, 0, S.shirt], [0.645, 0.12, 0.25, -0.01, 0, S.shirt], [0.685, 0.095, 0.16, -0.01, 0, S.shirt],
      [0.7, 0.08, 0.1, 0, 0, S.stripe], [0.725, 0.068, 0.074, 0.008, 0, S.skin], [0.8, 0.058, 0.064, 0.012, 0, S.skin],
      [0.86, 0.05, 0.055, 0.01, 0, S.skin], [0.88, 0, 0, 0.01, 0, S.skin],
    ], (y) => (y < 0.22 ? bw(B.hips, B.torso, ramp(y, 0.02, 0.22)) : y < 0.72 ? bw(B.torso, B.chest, ramp(y, 0.22, 0.38)) : bw(B.chest, B.head, ramp(y, 0.74, 0.9) * 0.7)), { seg: 18, v: shirtV });
    // arms: deltoid, sleeve with cuff, bicep, elbow, forearm, hand
    const sleeveV = (y) => 0.25 * ramp(y, -0.12, 0.075);
    bones.arms.forEach((a, i) => {
      const sh = i === 0 ? B.shL : B.shR, el = i === 0 ? B.elL : B.elR;
      bb.tube(W(a.sh), [
        [0.075, 0, 0, 0, 0, S.shirt], [0.06, 0.06, 0.06, 0, 0, S.shirt], [0.02, 0.092, 0.098, 0, 0, S.shirt], [-0.05, 0.088, 0.092, 0, 0, S.shirt],
        [-0.115, 0.082, 0.083, 0, 0, S.stripe], [-0.14, 0.08, 0.08, 0, 0, S.skin], [-0.143, 0.066, 0.07, 0.008, 0, S.skin],
        [-0.2, 0.065, 0.066, 0.01, 0, S.skin], [-0.26, 0.054, 0.056, 0, 0, S.skin], [-0.3, 0.05, 0.05, -0.005, 0, S.skin],
        [-0.35, 0.053, 0.055, 0.004, 0, S.skin], [-0.42, 0.046, 0.047, 0.002, 0, S.skin], [-0.52, 0.034, 0.038, 0, 0, S.skin],
        [-0.545, 0.035, 0.038, 0, 0, S.skin], [-0.575, 0.05, 0.025, 0.006, 0, S.skin], [-0.625, 0.05, 0.026, 0.01, 0, S.skin],
        [-0.665, 0.036, 0.02, 0.012, 0, S.skin], [-0.685, 0, 0, 0.01, 0, S.skin],
      ], (y) => (y > 0 ? bw(sh, B.chest, ramp(y, 0, 0.075) * 0.35) : bw(sh, el, ramp(y, -0.25, -0.35))), { seg: 12, v: sleeveV });
    });
    // legs: loose shorts leg, quad, knee, sock band, calf, ankle
    bones.legs.forEach((l, i) => {
      const hp = i === 0 ? B.hpL : B.hpR, kn = i === 0 ? B.knL : B.knR;
      bb.tube(W(l.hp), [
        [0.07, 0, 0, 0, 0, S.shorts], [0.05, 0.08, 0.08, 0, 0, S.shorts], [0, 0.112, 0.108, 0, 0, S.shorts], [-0.1, 0.112, 0.108, 0.005, 0, S.shorts],
        [-0.19, 0.108, 0.104, 0.008, 0, S.shorts], [-0.193, 0.086, 0.082, 0.014, 0, S.skin], [-0.26, 0.083, 0.078, 0.016, 0, S.skin],
        [-0.33, 0.071, 0.066, 0.01, 0, S.skin], [-0.39, 0.058, 0.056, 0.004, 0, S.skin], [-0.42, 0.055, 0.052, 0.008, 0, S.skin],
        [-0.46, 0.052, 0.05, 0, 0, S.skin], [-0.5, 0.057, 0.051, -0.01, 0, S.stripe], [-0.53, 0.061, 0.053, -0.014, 0, S.socks],
        [-0.6, 0.058, 0.05, -0.014, 0, S.socks], [-0.7, 0.045, 0.04, -0.006, 0, S.socks], [-0.79, 0.037, 0.036, 0, 0, S.socks],
        [-0.81, 0.036, 0.035, 0, 0, S.socks], [-0.83, 0, 0, 0, 0, S.socks],
      ], (y) => bw(hp, kn, ramp(y, -0.36, -0.46)), { seg: 12 });
      // boot along the foot (tube axis rotated onto +x) with a contrasting sole
      bb.tube(W(l.kn).multiply(M4(0.045, -0.405, 0, 0, 0, -Math.PI / 2)), [
        [-0.075, 0, 0, 0, 0, S.boot], [-0.07, 0.035, 0.035, 0, 0, S.boot], [-0.03, 0.05, 0.045, -0.005, 0, S.boot], [0.04, 0.045, 0.048, 0, 0, S.boot],
        [0.12, 0.032, 0.046, 0.012, 0, S.boot], [0.18, 0.02, 0.035, 0.02, 0, S.boot], [0.2, 0, 0, 0.025, 0, S.boot],
      ], () => [kn, 1], { seg: 10 });
      bb.addGeo(new THREE.BoxGeometry(0.27, 0.016, 0.085), W(l.kn).multiply(M4(0.07, -0.452, 0)), S.sole, [kn, 1]);
      bb.addGeo(new THREE.BoxGeometry(0.1, 0.012, 0.092), W(l.kn).multiply(M4(0.02, -0.39, 0, 0, 0, 0.35)), S.sole, [kn, 1]);
    });
    // head and face
    const head = W(bones.head);
    bb.tube(head, [
      [-0.135, 0, 0, 0.03, 0, S.skin], [-0.125, 0.045, 0.04, 0.035, 0, S.skin], [-0.1, 0.075, 0.075, 0.025, 0, S.skin], [-0.05, 0.1, 0.098, 0.012, 0, S.skin],
      [0, 0.112, 0.106, 0.005, 0, S.skin], [0.05, 0.118, 0.11, 0, 0, S.skin], [0.1, 0.108, 0.1, -0.005, 0, S.skin], [0.14, 0.078, 0.072, -0.008, 0, S.skin],
      [0.165, 0.035, 0.032, -0.008, 0, S.skin], [0.172, 0, 0, -0.008, 0, S.skin],
    ], () => [B.head, 1], { seg: 16 });
    const sph = (r, ws = 8, hs = 6) => new THREE.SphereGeometry(r, ws, hs);
    const H = (geo, m, slot, bone = B.head) => bb.addGeo(geo, head.clone().multiply(m), slot, [bone, 1]);
    for (const s of [-1, 1]) {
      H(sph(0.017), M4(0.106, 0.03, s * 0.043), S.eye);
      H(new THREE.BoxGeometry(0.02, 0.012, 0.046), M4(0.113, 0.058, s * 0.044, s * 0.15, 0, 0), S.hair);
      H(sph(1, 8, 6), M4(-0.004, 0.02, s * 0.108, 0, 0, 0, 0.024, 0.042, 0.014), S.skin);
    }
    H(sph(1, 8, 6), M4(0.118, -0.005, 0, 0, 0, 0.25, 0.03, 0.044, 0.024), S.skin);
    H(new THREE.BoxGeometry(0.012, 0.009, 0.042), M4(0.109, -0.058, 0), S.lip);
    // hair styles, each on its own bone so it can be shown or hidden (scale 0)
    H(new THREE.SphereGeometry(0.127, 16, 9, 0, Math.PI * 2, 0, Math.PI * 0.5), M4(-0.012, 0.03, 0, 0, 0, 0.32), S.hair, B.hair);
    H(new THREE.SphereGeometry(0.163, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.6), M4(-0.02, 0.035, 0, 0, 0, 0.22), S.hair, B.afro);
    H(new THREE.SphereGeometry(0.127, 16, 9, 0, Math.PI * 2, 0, Math.PI * 0.5), M4(-0.012, 0.03, 0, 0, 0, 0.32), S.hair, B.bun);
    H(sph(0.052, 10, 8), M4(-0.125, 0.1, 0), S.hair, B.bun);
    H(new THREE.SphereGeometry(0.142, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), M4(-0.01, 0.01, 0, 0, 0, 0.3, 1, 1.05, 1), S.stripe, B.cap);
    H(new THREE.SphereGeometry(0.112, 14, 6, Math.PI * 0.5, Math.PI, Math.PI * 0.52, Math.PI * 0.4), M4(0.006, 0.0, 0, 0, 0, 0, 1.02, 1.1, 1.03), S.hair, B.beard);
    return bb.build();
  }

  // final colour pass: grading, lens vignette, edge chromatic aberration, film grain, linear -> sRGB
  const GRADE = {
    uniforms: {
      tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 },
      uSat: { value: 1.08 }, uCon: { value: 1.06 }, uVig: { value: 0.32 }, uCA: { value: 0.6 }, uGrain: { value: 0.018 },
      uLow: { value: new THREE.Vector3(0.97, 1.0, 1.05) }, uHigh: { value: new THREE.Vector3(1.03, 1.0, 0.96) },
    },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uTime, uSat, uCon, uVig, uCA, uGrain; uniform vec3 uLow, uHigh;',
      'varying vec2 vUv;',
      'vec3 toSRGB(vec3 c) { c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }',
      'float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
      'void main() {',
      '  vec2 d = vUv - 0.5; float r2 = dot(d, d);',
      '  vec2 off = d * r2 * uCA * 8.0 / uRes.x;',
      '  vec3 c = vec3(texture2D(tDiffuse, vUv - off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv + off).b);',
      '  c = toSRGB(c);',
      '  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));',
      '  c = mix(vec3(l), c, uSat);',
      '  c = (c - 0.5) * uCon + 0.5;',
      '  c *= mix(uLow, uHigh, smoothstep(0.15, 0.85, l));',
      '  vec2 dv = d * vec2(uRes.x / uRes.y, 1.0) * 0.82;',
      '  c *= mix(1.0, smoothstep(1.05, 0.25, length(dv)), uVig);',
      '  c += (hash(vUv * uRes + fract(uTime * 7.31) * 91.7) - 0.5) * uGrain;',
      '  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);',
      '}',
    ].join('\n'),
  };

  // depth of field for replays and cinematic cuts (the broadcast cam stays sharp): a half-res depth pre-pass gives the
  // circle of confusion, a 24-tap golden-angle disc gathers the colour. Foreground and background both defocus.
  const DOF = {
    uniforms: {
      tDiffuse: { value: null }, tDepth: { value: null }, uRes: { value: new THREE.Vector2(1, 1) },
      uNear: { value: 1 }, uFar: { value: 1600 }, uFocus: { value: 20 }, uAperture: { value: 0 }, uMaxBlur: { value: 9 },
    },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'uniform sampler2D tDiffuse, tDepth; uniform vec2 uRes; uniform float uNear, uFar, uFocus, uAperture, uMaxBlur;',
      'varying vec2 vUv;',
      'float viewZ(vec2 uv) { float d = texture2D(tDepth, uv).r; return uNear * uFar / ((uFar - uNear) * d - uFar); }',
      'float coc(vec2 uv) { float z = -viewZ(uv); return clamp(abs(z - uFocus) / max(z, 0.1) * uAperture, 0.0, 1.0) * uMaxBlur; }',
      'void main() {',
      '  vec4 base = texture2D(tDiffuse, vUv);',
      '  float c0 = coc(vUv);',
      '  if (c0 < 0.5) { gl_FragColor = base; return; }',
      '  vec3 acc = base.rgb; float wsum = 1.0;',
      '  for (int i = 1; i < 25; i++) {',
      '    float fi = float(i), r = sqrt(fi / 24.0) * c0, a = fi * 2.39996;',
      '    vec2 uv = vUv + vec2(cos(a), sin(a)) * r / uRes;',
      '    float ci = coc(uv);',
      // sharp pixels in front don't bleed into the blur behind them
      '    float w = smoothstep(r - 1.0, r + 0.5, max(ci, c0 * 0.35));',
      '    acc += texture2D(tDiffuse, uv).rgb * w; wsum += w;',
      '  }',
      '  gl_FragColor = vec4(acc / wsum, base.a);',
      '}',
    ].join('\n'),
  };

  // static shadow cascade: the stands, roofs and posts rendered once from the sun into a depth map that covers the whole bowl
  // (the real-time sun shadow map only covers ~84 m round the camera). Sampled by the pitch and by everything on it, so the
  // roof shadow line crosses the turf and players run in and out of it, the way a real afternoon broadcast looks.
  const STAD_VS = [
    'vec4 stadW = vec4(transformed, 1.0);',
    '#ifdef USE_INSTANCING',
    'stadW = instanceMatrix * stadW;',
    '#endif',
    'vStadPos = (modelMatrix * stadW).xyz;',
  ].join('\n');
  const STAD_FS = [
    'uniform sampler2D uStadDepth; uniform mat4 uStadMat; uniform float uStadK, uStadSun, uStadSoft;',
    'varying vec3 vStadPos;',
    'float stadShadow(vec3 wp) {',
    '  if (uStadK <= 0.0) return 1.0;',
    '  vec4 p = uStadMat * vec4(wp, 1.0); vec3 c = p.xyz / p.w * 0.5 + 0.5;',
    '  if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return 1.0;',
    '  float s = 0.0; float z = c.z - 0.0012;',
    '  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) s += step(z, texture2D(uStadDepth, c.xy + vec2(float(i), float(j)) * uStadSoft).r);',
    '  return mix(1.0, s / 9.0, uStadK);',
    '}',
  ].join('\n');

  const SKY_VS = 'varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }';
  const SKY_FS = [
    'uniform vec3 uTop, uHor, uGround, uSunDir, uSunCol, uCloudCol, uCloudShade; uniform float uCloud, uStars, uTime, uSunDisc;',
    'varying vec3 vDir;',
    'float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }',
    'float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }',
    'float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }',
    'void main() {',
    '  vec3 d = normalize(vDir); float y = d.y;',
    '  vec3 col = mix(uHor, uTop, pow(clamp(y, 0.0, 1.0), 0.5));',
    '  col = mix(col, uGround, smoothstep(0.0, -0.1, y));',
    '  float sd = max(dot(d, uSunDir), 0.0);',
    '  col += uSunCol * (pow(sd, 6.0) * 0.4 + pow(sd, 40.0) * 0.5 + smoothstep(0.9993, 0.9997, sd) * uSunDisc);',
    '  if (y > 0.0) {',
    '    vec2 cp = d.xz / (y + 0.15) * 1.4 + vec2(uTime * 0.01, uTime * 0.004);',
    '    float n = fbm(cp);',
    '    float c = smoothstep(1.0 - uCloud, 1.3 - uCloud * 0.7, n) * smoothstep(0.0, 0.2, y);',
    '    float lit = clamp(0.4 + 1.2 * (fbm(cp * 1.9 + 3.1) - 0.35), 0.0, 1.0);',
    '    vec3 cc = mix(uCloudShade, uCloudCol, lit) + uSunCol * pow(sd, 5.0) * 0.5;',
    '    col = mix(col, cc, c * 0.94);',
    '    vec2 sp = d.xz / (y + 0.35) * 140.0; vec2 cell = floor(sp);',
    '    float st = step(0.985, h21(cell)) * smoothstep(0.32, 0.0, length(fract(sp) - 0.5));',
    '    col += st * uStars * (1.0 - c) * smoothstep(0.08, 0.35, y) * (0.6 + 0.4 * sin(uTime * 2.0 + h21(cell + 7.0) * 40.0)) * vec3(0.9, 0.95, 1.0);',
    '  }',
    '  gl_FragColor = vec4(col, 1.0);',
    '  #include <tonemapping_fragment>',
    '  #include <encodings_fragment>',
    '}',
  ].join('\n');

  const QKEY = 'rugby7.gfx.quality';
  // phones and small tablets: coarse pointer and a small screen (or ?low / ?high to force it)
  function isPhoneClass() {
    try {
      if (/[?&]low\b/.test(root.location.search)) return true;
      if (/[?&]high\b/.test(root.location.search)) return false;
      const coarse = root.matchMedia && root.matchMedia('(pointer: coarse)').matches;
      const small = Math.min(root.screen.width, root.screen.height) < 820;
      return !!(coarse && small) || Math.min(root.innerWidth, root.innerHeight) < 420;
    } catch (e) { return false; }
  }

  function supported() {
    if (!THREE) return false;
    try { if (/[?&]2d\b/.test(root.location.search)) return false; } catch (e) { /* ignore */ }
    try {
      const c = document.createElement('canvas');
      return !!(c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl'));
    } catch (e) { return false; }
  }

  class Renderer3D {
    constructor(canvas) {
      this.cv = canvas;
      this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
      const gl = this.gl;
      gl.outputEncoding = THREE.sRGBEncoding;
      gl.toneMapping = THREE.ACESFilmicToneMapping;
      gl.toneMappingExposure = 1;
      gl.setClearColor(0x000000, 1);
      gl.shadowMap.enabled = true;
      gl.shadowMap.type = THREE.PCFSoftShadowMap;
      this.maxAniso = gl.capabilities.getMaxAnisotropy();
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(24, 1, 1, 1600);
      this.is3D = true;
      this.quality = 'high';

      // 2D HUD overlay (broadcast graphics) sits right above the WebGL canvas
      this.hud = document.createElement('canvas');
      this.hud.className = 'hud3d';
      Object.assign(this.hud.style, { position: 'fixed', left: '0', top: '0', pointerEvents: 'none' });
      canvas.insertAdjacentElement('afterend', this.hud);
      this.ctx = this.hud.getContext('2d');

      this.cam = { x: 60, y: 35, zoom: 1 };
      this.camV = { x: 0, y: 0 };
      this.shake = 0;
      this.waveT = 99;
      this.popups = [];
      this.particles = [];
      this.bannerState = null;
      this.aimY = 0;
      this.time = 0;
      this.camPos = new THREE.Vector3(60, 40, 100);
      this.camLook = new THREE.Vector3(60, 0, 35);
      this._v = new THREE.Vector3();
      this._v2 = new THREE.Vector3();
      this._v3 = new THREE.Vector3();
      this._v3b = new THREE.Vector3();
      this.snap = true;
      this.fontGen = 0;
      this.rimU = { value: new THREE.Color(0.25, 0.25, 0.28) };

      this.buildLights();
      this.buildSky();
      this.buildGround();
      const n0 = this.scene.children.length;
      this.buildPosts();
      this.buildStadium();
      // everything built so far past the ground casts into the static (stadium) shadow map: layer 2
      for (const o of this.scene.children.slice(n0)) o.traverse((m) => { if (m.isMesh && !m.isInstancedMesh && !(m.material && m.material.blending === THREE.AdditiveBlending)) m.layers.enable(2); });
      this.buildStadShadow();
      this.buildPlayers();
      this.buildFloodShadows();
      this.buildBall();
      this.buildMarkers();
      this.buildParticles();
      this.buildRain();
      this.buildWalkout();
      this.buildPost();
      // phones / small screens start on the light settings (see setOptions)
      this.autoLow = isPhoneClass();
      if (this.autoLow) this.applyQuality('low');
      this.resize();
      this.setTimeOfDay('day');
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { this.fontGen++; this.pitchKey = ''; this.drawAds(); this.screenKey = ''; });
    }

    static supported() { return supported(); }
    // try 3D, fall back to the 2D renderer when WebGL is missing or fails
    static create(canvas, Fallback) {
      if (supported()) {
        try { return new Renderer3D(canvas); } catch (e) { console.warn('3D renderer failed, using 2D', e); }
      }
      return new Fallback(canvas);
    }

    // player-facing options: camera preset and graphics quality.
    // 'low' = light athlete mesh (no hair shells), small hard shadow map, no post-processing, fewer crowd cards, capped pixel ratio.
    // On phones the saved default ('high') is ignored until the player picks a quality in Settings ('auto' = device default).
    setOptions(o = {}) {
      if (o.camera) this.camMode = o.camera;
      if (o.quality) {
        let q = o.quality === 'auto' ? (this.autoLow ? 'low' : 'high') : o.quality;
        if (this.autoLow && o.quality !== 'auto') {
          if (!this.qualityAsked) { this.qualityAsked = true; let st = null; try { st = localStorage.getItem(QKEY); } catch (e) { /* ignore */ } q = st || 'low'; }
          else { try { localStorage.setItem(QKEY, q); } catch (e) { /* ignore */ } }
        }
        this.applyQuality(q);
      }
    }
    applyQuality(q) {
      if (q === this.quality && this.qualityApplied) return;
      this.quality = q; this.qualityApplied = true; this.resK = 1;
      const low = q === 'low';
      this.gl.shadowMap.type = low ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
      const ms = low ? 1024 : 2048;
      if (this.sun.shadow.mapSize.x !== ms) { this.sun.shadow.mapSize.set(ms, ms); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
      // athletes: decimated mesh without hair shells
      if (this.athletes && R.Athlete.setLod) for (const r of this.rigs) if (r.ath) R.Athlete.setLod(r.ath, low);
      // crowd: the instance order is shuffled at build time, so a prefix is an even sample of the stands
      if (this.crowd) this.crowd.count = low ? Math.round(this.crowdN * 0.45) : this.crowdN;
      if (this.flags) { this.flags.count = low ? 16 : this.flagN; this.flagPoles.count = this.flags.count; }
      if (this.rain) { this.rain.geometry.setDrawRange(0, (low ? this.rainN * 0.4 : this.rainN) * 6); this.splash.count = low ? 160 : this.splashN; }
      for (const sh of this.shafts || []) sh.visible = this.shaftOn && !low;
      for (const m of this.people || []) m.castShadow = !low;
      this.scene.traverse((m) => { if (m.material) { const ms2 = Array.isArray(m.material) ? m.material : [m.material]; for (const x of ms2) x.needsUpdate = true; } });
      this.resize();
    }
    usePost() { return !!this.post && this.quality !== 'low'; }

    // re-size only when the 3D pixel ratio actually changes (adaptive resolution, menu dimming)
    refit() { if (Math.abs(this.pickDpr() - (this.dpr || 0)) > 1e-3) this.resize(); }
    pickDpr() {
      const low = this.quality === 'low';
      const native = root.devicePixelRatio || 1, px = Math.max(1, root.innerWidth * root.innerHeight);
      let dpr = Math.min(low ? 1.5 : 2, native);
      // low: cap the drawing buffer near 0.9 MP (a phone at dpr 3 would otherwise shade 3-4 MP per frame)
      if (low) dpr = Math.max(0.75, Math.min(dpr, Math.sqrt(900000 / px)));
      // high: a pixel budget instead of native retina. A 1440x900 window at dpr 2 is 5.2 MP of HDR, MSAA, bloom and
      // FXAA per frame (~40 fps on an M5); ~3.4 MP (dpr ~1.6 there) is indistinguishable after FXAA and holds 60+.
      // A 1080p screen at dpr 1 is under budget and stays native.
      else dpr = Math.max(Math.min(1, dpr), Math.min(dpr, Math.sqrt(HIGH_PX / px)));
      // adaptive resolution (see govern): scales the 3D buffer down when frames miss the display's refresh
      dpr = Math.max(Math.min(1, dpr), dpr * (this.resK || 1));
      // backdrop behind a blurred, darkened menu screen: nobody can see the detail, shade a quarter of it
      if (this.dimmed) dpr = Math.min(dpr, 1);
      return dpr;
    }
    resize() {
      const dpr = this.pickDpr(), native = root.devicePixelRatio || 1;
      this.dpr = dpr;
      // the 2D broadcast HUD stays at the screen's own pixel ratio so text is crisp
      this.hudDpr = Math.min(2, native);
      this.w = root.innerWidth; this.h = root.innerHeight;
      this.gl.setPixelRatio(dpr);
      this.gl.setSize(this.w, this.h, true);
      if (this.post) {
        this.post.comp.setPixelRatio(dpr);
        this.post.comp.setSize(this.w, this.h);
        this.post.grade.uniforms.uRes.value.set(this.w * dpr, this.h * dpr);
      }
      if (this.fxaa) {
        this.fxaa.enabled = this.quality !== 'low';
        this.fxaa.uniforms.resolution.value.set(1 / (this.w * dpr), 1 / (this.h * dpr));
      }
      this.hud.width = Math.floor(this.w * this.hudDpr); this.hud.height = Math.floor(this.h * this.hudDpr);
      this.hud.style.width = this.w + 'px'; this.hud.style.height = this.h + 'px';
      this.camera.aspect = this.w / this.h;
      // keep a constant horizontal field of view (~41°), derive the vertical one
      const hf = Math.tan(20.5 * DEG);
      this.baseFov = clamp(2 * Math.atan(hf / this.camera.aspect) / DEG, 14, 64);
      this.camera.fov = this.baseFov * (this.fovK || 1);
      this.camera.updateProjectionMatrix();
    }

    // HDR scene -> bloom -> grade (tone mapping happens in the materials, ACES filmic)
    buildPost() {
      this.post = null;
      if (!POST) return;
      try {
        const gl = this.gl, gl2 = gl.capabilities.isWebGL2;
        const opts = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, stencilBuffer: false };
        let rt;
        if (gl2 && THREE.WebGLMultisampleRenderTarget) {
          rt = new THREE.WebGLMultisampleRenderTarget(16, 16, opts);
          // 4x: with FXAA on top and a ~1.6 dpr buffer, 8x looked the same and cost a third of the frame
          try { const ctx = gl.getContext(); rt.samples = Math.min(4, ctx.getParameter(ctx.MAX_SAMPLES) || 4); } catch (e) { rt.samples = 4; }
        }
        else rt = new THREE.WebGLRenderTarget(16, 16, opts);
        const comp = new THREE.EffectComposer(gl, rt);
        // only the scene needs multisampling: the composer's second buffer (which only ever takes full-screen
        // post passes) is a plain target, and draw() points the scene at the multisampled one every frame
        if (rt.samples) {
          comp.renderTarget1.dispose();
          comp.renderTarget1 = new THREE.WebGLRenderTarget(16, 16, Object.assign({}, opts, { depthBuffer: false }));
          comp.renderTarget1.texture.name = 'EffectComposer.rt1';
          this.sceneRT = comp.renderTarget2;
        }
        comp.addPass(new THREE.RenderPass(this.scene, this.camera));
        const dof = new THREE.ShaderPass(DOF);
        dof.enabled = false;
        comp.addPass(dof);
        const bloom = new THREE.UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.6, 0.86);
        comp.addPass(bloom);
        const grade = new THREE.ShaderPass(GRADE);
        comp.addPass(grade);
        if (THREE.FXAAShader) {
          // final polish: catches shader/texture shimmer MSAA can't (kit canvases, crowd cards); enabled at high quality
          const fx = new THREE.ShaderPass(THREE.FXAAShader);
          fx.enabled = false;
          comp.addPass(fx);
          this.fxaa = fx;
        }
        this.post = { comp, bloom, grade, dof };
      } catch (e) { console.warn('post-processing off', e); this.post = null; }
    }

    // ================= scene construction =================
    buildLights() {
      this.hemi = new THREE.HemisphereLight(0xcfe2ff, 0x2f5a2a, 0.3);
      this.scene.add(this.hemi);
      const sun = new THREE.DirectionalLight(0xfff0d8, 2);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      const sc = sun.shadow.camera;
      sc.left = -42; sc.right = 42; sc.top = 42; sc.bottom = -42; sc.near = 20; sc.far = 320;
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.035;
      sun.shadow.radius = 2;
      this.scene.add(sun, sun.target);
      this.sun = sun;
      this.sunOffset = new THREE.Vector3(-60, 110, 50);
      // fill / second floodlight bank (no shadows): gives players a rim from behind
      const fill = new THREE.DirectionalLight(0xbcd0ff, 0.4);
      this.scene.add(fill, fill.target);
      this.fill = fill;
      this.fillOffset = new THREE.Vector3(80, 60, -70);
    }

    // ---- static shadow cascade (stands, roofs, posts): baked from the sun when the light changes ----
    buildStadShadow() {
      const size = 2048;
      const rt = new THREE.WebGLRenderTarget(size, size, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true, stencilBuffer: false });
      rt.depthTexture = new THREE.DepthTexture(size, size);
      rt.depthTexture.type = THREE.UnsignedIntType;
      this.stadRT = rt;
      this.stadCam = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 700);
      this.stadCam.layers.set(2);
      this.stadDepthMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
      this.stadU = {
        uStadDepth: { value: rt.depthTexture }, uStadMat: { value: new THREE.Matrix4() },
        uStadK: { value: 0 }, uStadSun: { value: 0.85 }, uStadSoft: { value: 1.4 / size },
      };
      this.stadPatched = -1;
    }
    bakeStadShadow() {
      if (!this.stadRT) return;
      const cam = this.stadCam, dir = this._v3.copy(this.sunOffset).normalize();
      cam.position.set(60, 0, 35).addScaledVector(dir, 350);
      cam.up.set(0, 1, 0); cam.lookAt(60, 0, 35); cam.updateMatrixWorld();
      // fit the frustum to the ground we see (pitch, run-off, the stands' front rows): casters are up the same light columns
      const inv = cam.matrixWorldInverse;
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const [x, z] of [[-14, -12], [134, -12], [-14, 82], [134, 82]]) {
        const v = this._v.set(x, 0, z).applyMatrix4(inv);
        x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
      }
      cam.left = x0; cam.right = x1; cam.bottom = y0; cam.top = y1; cam.near = 1; cam.far = 700;
      cam.updateProjectionMatrix();
      this.stadU.uStadMat.value.multiplyMatrices(cam.projectionMatrix, inv);
      const gl = this.gl, prevRT = gl.getRenderTarget(), prevOv = this.scene.overrideMaterial, prevBg = this.scene.background;
      const sm = gl.shadowMap.enabled;
      gl.shadowMap.enabled = false;
      this.scene.overrideMaterial = this.stadDepthMat;
      gl.setRenderTarget(this.stadRT); gl.clear(true, true, false);
      gl.render(this.scene, cam);
      gl.setRenderTarget(prevRT);
      this.scene.overrideMaterial = prevOv; this.scene.background = prevBg;
      gl.shadowMap.enabled = sm;
    }
    // add the static-cascade lookup to a lit material (chains any existing onBeforeCompile; the stands themselves are skipped)
    patchStad(mat) {
      if (!mat || mat.userData.stad || !(mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial)) return;
      mat.userData.stad = true;
      const prev = mat.onBeforeCompile, k0 = mat.customProgramCacheKey(), U = this.stadU;
      mat.onBeforeCompile = function (sh, r) {
        if (prev) prev.call(this, sh, r);
        Object.assign(sh.uniforms, U);
        sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying vec3 vStadPos;\nvoid main() {')
          .replace('#include <fog_vertex>', STAD_VS + '\n#include <fog_vertex>');
        sh.fragmentShader = sh.fragmentShader.replace('void main() {', STAD_FS + '\nvoid main() {')
          .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n{ float stS = stadShadow(vStadPos); reflectedLight.directDiffuse *= mix(1.0, stS, uStadSun); reflectedLight.directSpecular *= stS; }');
      };
      mat.customProgramCacheKey = () => k0 + '|stad1';
      mat.needsUpdate = true;
    }
    patchStadAll() {
      if (this.stadPatched === this.scene.children.length) return;
      this.stadPatched = this.scene.children.length;
      this.scene.traverse((m) => {
        if (!m.isMesh || m.layers.test(this.stadCam.layers)) return;
        for (const x of Array.isArray(m.material) ? m.material : [m.material]) this.patchStad(x);
      });
    }

    buildSky() {
      this.skyU = {
        uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() }, uCloudCol: { value: new THREE.Color() }, uCloudShade: { value: new THREE.Color() },
        uCloud: { value: 0.5 }, uStars: { value: 0 }, uTime: { value: 0 }, uSunDisc: { value: 0 },
      };
      const mat = new THREE.ShaderMaterial({ uniforms: this.skyU, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, fog: false });
      this.sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), mat);
      this.sky.frustumCulled = false; this.sky.renderOrder = -10;
      this.scene.add(this.sky);
      this.scene.fog = new THREE.Fog(0xb9cde6, 260, 900);
      // environment for reflections: the same sky, a dark bowl of stands, the pitch below, floodlights at night
      this.envScene = new THREE.Scene();
      this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(80, 32, 16), new THREE.ShaderMaterial({ uniforms: this.skyU, vertexShader: SKY_VS.replace('p.xyww', 'p'), fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false })));
      this.envStand = new THREE.Mesh(new THREE.CylinderGeometry(60, 45, 30, 32, 1, true), new THREE.MeshBasicMaterial({ color: 0x20242c, side: THREE.BackSide }));
      this.envStand.position.y = 4; this.envScene.add(this.envStand);
      this.envPitch = new THREE.Mesh(new THREE.CircleGeometry(45, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x2f5a28 }));
      this.envPitch.position.y = -6; this.envScene.add(this.envPitch);
      this.envLamps = new THREE.Group();
      const lampG = new THREE.SphereGeometry(4, 8, 6), lampM = new THREE.MeshBasicMaterial({ color: new THREE.Color(30, 30, 28) });
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const l = new THREE.Mesh(lampG, lampM); l.position.set(x * 40, 28, z * 32); this.envLamps.add(l); }
      this.envScene.add(this.envLamps);
      this.pmrem = new THREE.PMREMGenerator(this.gl);
    }

    // lighting presets: a match can be played by day, at dusk or under the floodlights
    setTimeOfDay(tod) {
      if (tod === this.tod) return;
      const P = {
        day: {
          top: '#2d64b4', hor: '#b9d0ea', ground: '#5d6a58', sunCol: [1.0, 0.92, 0.8], cloud: 0.5, cloudCol: '#ffffff', cloudShade: '#a9b6c8', stars: 0, disc: 6,
          sun: ['#fff3e0', 2.6], sunOff: [-62, 92, 84], fill: ['#c6d8ff', 0.45], fillOff: [70, 50, -80], hemi: ['#cfe2ff', '#3a5a2a', 0.45],
          fog: '#bccfe4', fogN: 300, fogF: 1100, exp: 0.82, env: 0.9, lamps: 1.0, glow: 0, shafts: 0, crowd: [1.0, 1.0, 0.97], rim: [0.06, 0.06, 0.07], bloom: [0.25, 0.9], led: 1.3, grass: [0.66, 0.7, 0.66],
          grade: { sat: 0.98, con: 1.08, low: [0.97, 1.0, 1.05], high: [1.04, 1.01, 0.95], vig: 0.26 },
        },
        dusk: {
          top: '#27306a', hor: '#f0965a', ground: '#3a3036', sunCol: [1.0, 0.55, 0.25], cloud: 0.55, cloudCol: '#ffb27a', cloudShade: '#5a4060', stars: 0.15, disc: 3,
          sun: ['#ffb070', 2.2], sunOff: [-110, 72, -90], fill: ['#dfe6ff', 0.8], fillOff: [-30, 90, 110], hemi: ['#ffc9a8', '#2a3a2a', 0.35],
          fog: '#7a5868', fogN: 220, fogF: 800, exp: 0.95, env: 0.9, lamps: 3.5, glow: 0.55, shafts: 0.035, crowd: [0.95, 0.78, 0.68], rim: [0.45, 0.28, 0.16], bloom: [0.4, 0.84], led: 1.6, grass: [0.78, 0.8, 0.74],
          grade: { sat: 1.12, con: 1.08, low: [0.95, 0.98, 1.08], high: [1.06, 1.0, 0.92], vig: 0.34 },
        },
        night: {
          top: '#02040c', hor: '#16223e', ground: '#0a0d14', sunCol: [0.0, 0.0, 0.0], cloud: 0.35, cloudCol: '#1d2638', cloudShade: '#0b0f18', stars: 1, disc: 0,
          sun: ['#f2f6ff', 2.5], sunOff: [-75, 105, 85], fill: ['#e6eeff', 1.15], fillOff: [85, 70, -80], hemi: ['#8fa6d6', '#1a2a1a', 0.18],
          fog: '#0a1022', fogN: 200, fogF: 700, exp: 1.0, env: 0.7, lamps: 8, glow: 1, shafts: 0.06, crowd: [0.55, 0.58, 0.68], rim: [0.3, 0.32, 0.38], bloom: [0.68, 0.78], led: 2.0, grass: [0.68, 0.74, 0.7],
          grade: { sat: 1.08, con: 1.15, low: [0.92, 0.97, 1.12], high: [1.04, 1.02, 0.97], vig: 0.38 },
        },
      }[tod];
      if (!P) return;
      this.tod = tod; this.todP = P;
      this.applyAtmos(true);
    }

    // rain intensity 0..1 from the game: game.wetK, else game.weather = {kind, wet, intensity}, else the old game.wet / 'rain'
    weatherOf(g) {
      if (!g) return 0;
      if (typeof g.wetK === 'number') return clamp(g.wetK, 0, 1);
      const w = g.weather;
      if (w && typeof w === 'object') return clamp(w.intensity != null ? +w.intensity || 0 : w.wet || w.kind === 'rain' ? 1 : 0, 0, 1);
      return g.wet || w === 'rain' ? 1 : 0;
    }

    // time of day blended with the weather (w = rain 0..1): overcast sky, low soft sun, mist, cooler grade
    applyAtmos(regenEnv) {
      const P = this.todP; if (!P) return;
      const w = this.wetK || 0, tod = this.tod, night = tod === 'night', dusk = tod === 'dusk';
      const mixC = (c, css, k) => c.lerp(lin(css), k);
      const U = this.skyU;
      setLin(U.uTop.value, P.top); mixC(U.uTop.value, night ? '#05070c' : dusk ? '#2a2c36' : '#56606e', w * 0.9);
      setLin(U.uHor.value, P.hor); mixC(U.uHor.value, night ? '#141a26' : dusk ? '#4e4a52' : '#8e97a3', w * 0.9);
      setLin(U.uGround.value, P.ground);
      U.uSunCol.value.setRGB(...P.sunCol).multiplyScalar(1 - 0.85 * w);
      U.uCloud.value = lerp(P.cloud, 1.0, w);
      setLin(U.uCloudCol.value, P.cloudCol); mixC(U.uCloudCol.value, night ? '#1a202c' : dusk ? '#6a6670' : '#a3abb6', w);
      setLin(U.uCloudShade.value, P.cloudShade); mixC(U.uCloudShade.value, night ? '#07090e' : dusk ? '#2c2a32' : '#4a525d', w);
      U.uStars.value = P.stars * (1 - w); U.uSunDisc.value = P.disc * (1 - w);
      // the sun sits lower and softer under cloud (at night the "sun" is the floodlight rig: barely changes)
      this.sunOffset.set(...P.sunOff);
      if (!night) this.sunOffset.y *= 1 - 0.38 * w;
      U.uSunDir.value.copy(this.sunOffset).normalize();
      setLin(this.sun.color, P.sun[0]); if (!night) mixC(this.sun.color, '#dfe6f0', w * 0.7);
      this.sun.intensity = P.sun[1] * (1 - (night ? 0.12 : 0.5) * w);
      this.sun.shadow.radius = 2 + w * 3;
      setLin(this.fill.color, P.fill[0]); this.fill.intensity = P.fill[1] * (1 + 0.25 * w); this.fillOffset.set(...P.fillOff);
      setLin(this.hemi.color, P.hemi[0]); mixC(this.hemi.color, '#c4ccd8', w * 0.6);
      setLin(this.hemi.groundColor, P.hemi[1]); this.hemi.intensity = P.hemi[2] * (1 + 0.6 * w);
      setLin(this.scene.fog.color, P.fog); mixC(this.scene.fog.color, night ? '#1a2130' : dusk ? '#4a4852' : '#8a939e', w * 0.85);
      this.scene.fog.near = P.fogN * (1 - 0.55 * w); this.scene.fog.far = P.fogF * (1 - 0.5 * w); // haze on the far stands, the turf stays green
      this.gl.toneMappingExposure = P.exp * (1 - (night ? 0 : 0.06) * w);
      this.rimU.value.setRGB(...P.rim);
      this.envIntensity = P.env * (1 + 0.35 * w);
      // floodlights: lamp heads, halos, flares and light shafts (rain makes the halos bigger and the shafts visible by day)
      if (this.lampMat) this.lampMat.color.setScalar(P.lamps * (1 + w * 0.5));
      if (this.roofLampMat) this.roofLampMat.color.setScalar(Math.max(1, P.lamps * 0.7));
      const glow = Math.min(1, P.glow + w * (night ? 0.2 : 0.45));
      for (const gl of this.floodGlows || []) { gl.material.opacity = glow; gl.visible = glow > 0; }
      const shafts = P.shafts + w * (night ? 0.11 : 0.07);
      this.shaftOn = shafts > 0;
      for (const sh of this.shafts || []) { sh.material.uniforms.uOp.value = shafts; sh.visible = this.shaftOn && this.quality !== 'low'; }
      if (this.crowdU) this.crowdU.uLight.value.setRGB(...P.crowd).multiplyScalar(1 - 0.18 * w);
      // under floodlights the bowl only gets spill light: the lit pitch is the brightest thing in the frame
      for (const m of this.standMats || []) m.color.setScalar(night ? 0.5 : dusk ? 0.85 : 1);
      this.floodShadowK = night ? 0.32 : dusk ? 0.1 : 0;
      if (this.ledMat) this.ledMat.color.setScalar(Math.min(P.led, 1.15));
      if (this.screenMat) this.screenMat.color.setScalar(P.led * 0.9);
      if (this.vipMat) this.vipMat.color.setScalar(tod === 'day' ? 0.6 + w * 0.5 : dusk ? 1.4 : 2.2);
      if (this.pitchU) { this.pitchU.uWet.value = w; this.pitchU.uLampK.value = night ? 1 : dusk ? 0.45 : 0; this.pitchU.uGrass.value.set(...(P.grass || [1, 1, 1])); }
      if (this.rainU) {
        // streak colour: lit by the sky by day, by the floodlights at night
        setLin(this.rainU.uColor.value, night ? '#cfd9ee' : dusk ? '#d8d2d0' : '#e4e9f0');
        this.rainU.uOp.value = (night ? 0.42 : dusk ? 0.36 : 0.3) * w;
      }
      this.envLamps.visible = tod !== 'day' || w > 0.3;
      setLin(this.envStand.material.color, tod === 'day' ? '#4a505c' : dusk ? '#2a2630' : '#10131a');
      setLin(this.envPitch.material.color, night ? '#1c3a1a' : '#2f5a28');
      if (this.post) {
        this.post.bloom.strength = P.bloom[0] * (1 + 0.35 * w); this.post.bloom.threshold = P.bloom[1] - 0.06 * w;
        const gu = this.post.grade.uniforms, G = P.grade;
        gu.uSat.value = G.sat * (1 - 0.16 * w); gu.uCon.value = G.con * (1 - 0.03 * w); gu.uVig.value = G.vig + 0.06 * w;
        gu.uLow.value.set(...G.low).lerp(this._v.set(0.93, 0.98, 1.08), w * 0.6); gu.uHigh.value.set(...G.high).lerp(this._v.set(0.98, 1.0, 1.03), w * 0.6);
      }
      // static shadow cascade: stands and roofs from the sun (not under floodlights; softer and fainter under cloud)
      if (this.stadU) {
        this.stadU.uStadK.value = night ? 0 : 1 - 0.75 * w;
        this.stadU.uStadSun.value = this.sun.intensity / (this.sun.intensity + this.fill.intensity);
        this.stadU.uStadSoft.value = (1.2 + 3 * w) / 2048;
      }
      // regenerate the reflection environment (only when the light really changed)
      if (regenEnv) {
        if (this.stadU && !night) this.bakeStadShadow();
        const old = this.envRT;
        this.envRT = this.quality === 'low' ? this.pmrem.fromScene(this.envScene, 0.02, 0.1, 200) : this.captureEnv() || this.pmrem.fromScene(this.envScene, 0.02, 0.1, 200);
        this.scene.environment = this.envRT.texture;
        if (old) old.dispose();
        this.envWet = w;
      }
      this.scene.traverse((m) => { if (m.material && m.material.isMeshStandardMaterial) m.material.envMapIntensity = (m.material.userData.envK || 1) * this.envIntensity * (m.material.userData.wetEnv ? 1 + w * m.material.userData.wetEnv : 1); });
    }

    // image-based light from the real stadium: a cube capture from above the centre spot (stands, crowd, roofs, floodlights, sky),
    // prefiltered with PMREM. Players, ball and weather are hidden during the capture. Linear HDR (no tone mapping) so the
    // floodlights stay bright in the reflections.
    captureEnv() {
      try {
        const gl = this.gl;
        if (!this.cubeRT) {
          this.cubeRT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, generateMipmaps: false, minFilter: THREE.LinearFilter });
          this.cubeCam = new THREE.CubeCamera(0.5, 1500, this.cubeRT);
          this.cubeCam.position.set(60, 8, 35);
        }
        const hide = [];
        const off = (o) => { if (o && o.visible) { o.visible = false; hide.push(o); } };
        for (const r of this.rigs || []) off(r.root);
        off(this.ballMesh); off(this.rain); off(this.splash); off(this.floodSh); off(this.tunnel);
        for (const sh of this.shafts || []) off(sh);
        this.sky.position.copy(this.cubeCam.position);
        this.cubeCam.updateMatrixWorld(true);
        const tm = gl.toneMapping, sm = gl.shadowMap.autoUpdate;
        gl.toneMapping = THREE.NoToneMapping; gl.shadowMap.autoUpdate = false;
        this.cubeCam.update(gl, this.scene);
        gl.toneMapping = tm; gl.shadowMap.autoUpdate = sm;
        for (const o of hide) o.visible = true;
        return this.pmrem.fromCubemap(this.cubeRT.texture);
      } catch (e) { console.warn('env capture failed', e); return null; }
    }

    buildGround() {
      const std = (o) => new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.95, metalness: 0 }, o));
      // big surround (outside the stadium) and the concrete apron around the stands
      const sur = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1200), std({ color: lin('#26402a') }));
      sur.rotation.x = -Math.PI / 2; sur.position.set(60, -0.05, 35);
      this.scene.add(sur);
      const apron = new THREE.Mesh(new THREE.PlaneGeometry(176, 118), std({ color: lin('#4a4f58'), roughness: 0.85 }));
      apron.rotation.x = -Math.PI / 2; apron.position.set(60, -0.03, 35); apron.receiveShadow = true;
      this.scene.add(apron);
      // run-off grass between the pitch texture and the boards
      const runoff = new THREE.Mesh(new THREE.PlaneGeometry(146, 94), std({ color: lin('#2f5a2c') }));
      runoff.rotation.x = -Math.PI / 2; runoff.position.set(60, -0.015, 35); runoff.receiveShadow = true;
      this.scene.add(runoff);
      // pitch: one big canvas texture (lines, tints, wear) + a shader for mowing, blade detail and patchiness
      this.PX0 = -9; this.PX1 = 129; this.PY0 = -8; this.PY1 = 78;
      this.pitchCanvas = makeCanvas(4096, 2560);
      this.pitchTex = new THREE.CanvasTexture(this.pitchCanvas);
      this.pitchTex.anisotropy = this.maxAniso;
      this.pitchTex.encoding = THREE.sRGBEncoding;
      // detail: R = fine grass grain, G = macro patches, B = medium clumps (tiling, linear data)
      const rand = rng(77), N = 256;
      const n1 = tileNoise(N, 64, 3, rand), n2 = tileNoise(N, 4, 4, rand), n3 = tileNoise(N, 16, 3, rand);
      const det = canvasTex(N, N, (ctx) => {
        const im = ctx.createImageData(N, N);
        for (let i = 0; i < N * N; i++) {
          const grain = clamp(n1[i] * 1.6 - 0.3 + (rand() - 0.5) * 0.45, 0, 1);
          im.data[i * 4] = grain * 255; im.data[i * 4 + 1] = n2[i] * 255; im.data[i * 4 + 2] = n3[i] * 255; im.data[i * 4 + 3] = 255;
        }
        ctx.putImageData(im, 0, 0);
      }, true);
      det.wrapS = det.wrapT = THREE.RepeatWrapping; det.anisotropy = this.maxAniso;
      this.pitchU = { uDetail: { value: det }, uMow: { value: 0.14 }, uWet: { value: 0 }, uGrass: { value: new THREE.Vector3(1, 1, 1) }, uLamp: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] }, uLampK: { value: 0 } };
      // match wear: ruck stains and dive marks accumulate here over the game (a small overlay texture, so a
      // stamp costs a tiny upload, never a full pitch redraw)
      this.wearCanvas = makeCanvas(512, 320);
      this.wearTex = new THREE.CanvasTexture(this.wearCanvas);
      this.wearTex.anisotropy = 4;
      this.pitchU.uWear = { value: this.wearTex };
      this.wearStamps = 0;
      const pm = std({ map: this.pitchTex, roughness: 0.88 });
      pm.userData.envK = 0.6; pm.userData.wetEnv = 1.6;
      pm.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, this.pitchU);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPW;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPW;\nuniform sampler2D uDetail;\nuniform sampler2D uWear;\nuniform float uMow, uWet, uLampK; uniform vec3 uLamp[4]; uniform vec3 uGrass;')
          .replace('#include <map_fragment>', [
            'vec4 texelColor = mapTexelToLinear(texture2D(map, vUv));',
            'float lineK = smoothstep(0.35, 0.7, min(texelColor.r, min(texelColor.g, texelColor.b)));',
            'vec3 dA = texture2D(uDetail, vPW.xz * 0.42).rgb;',
            'vec3 dB = texture2D(uDetail, vPW.xz * vec2(0.11, 0.13) + 0.37).rgb;',
            'float camD = length(cameraPosition - vPW);',
            'float nearK = 1.0 - smoothstep(30.0, 110.0, camD);',
            'float grain = mix(1.0, 0.7 + 0.6 * dA.r, 0.35 + 0.65 * nearK);',
            'float patchK = 0.86 + 0.28 * dB.g;',
            'vec3 V = normalize(cameraPosition - vPW);',
            // mowing bands: the edge is softened over a few cm near the lens and more with distance, so the stripes
            // don't crawl or alias as the camera pans (they used to be a hard floor() step)
            'float mPh = (vPW.x + 10.0) / 5.0, mFr = fract(mPh);',
            'float band = (mod(floor(mPh), 2.0) * 2.0 - 1.0) * smoothstep(0.0, 0.05 + camD * 0.0035, min(mFr, 1.0 - mFr) * 5.0);',
            'float mow = 1.0 + uMow * band * clamp(V.z * 1.4, -1.0, 1.0);',
            'float clump = 0.93 + 0.14 * dA.b;',
            'vec3 grass = texelColor.rgb * grain * patchK * mow * clump * uGrass;',
            'grass *= mix(vec3(1.0), vec3(1.06, 1.03, 0.85), smoothstep(0.55, 0.85, dB.b) * 0.5);',
            // scuffed turf where the match has been played (paint stays white; grass goes bare and muddy)
            'float wear = texture2D(uWear, vUv).r;',
            // (darker churned mud in the rain)
            'grass = mix(grass, grass * mix(vec3(0.72, 0.6, 0.42), vec3(0.6, 0.5, 0.36), uWet), min(wear, 0.85) * (1.0 - lineK * 0.8));',
            'diffuseColor.rgb *= mix(grass, texelColor.rgb * (0.9 + 0.1 * dA.r), lineK);',
            // rain: darker, glossier turf with standing water in the low patches
            'float puddle = uWet * smoothstep(0.62, 0.86, dB.g) * (1.0 - lineK * 0.6);',
            'diffuseColor.rgb *= mix(vec3(1.0), vec3(0.66, 0.72, 0.68), uWet) * (1.0 - 0.18 * puddle);',
          ].join('\n'))
          .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness - lineK * 0.15 + (dA.r - 0.5) * 0.1, 0.6 - 0.22 * puddle + (dA.r - 0.5) * 0.12, uWet);')
          .replace('#include <aomap_fragment>', [
            '#include <aomap_fragment>',
            'reflectedLight.directSpecular *= mix(1.0, 0.35, uWet);',
            // rain: the floodlights smear into long streaks on the wet turf (mirrored lamp positions)
            'vec3 lampGlow = vec3(0.0);',
            'if (uWet > 0.02 && uLampK > 0.02) {',
            '  for (int i = 0; i < 4; i++) {',
            '    vec3 mp = vec3(uLamp[i].x, -uLamp[i].y, uLamp[i].z);',
            '    vec3 dir = normalize(mp - cameraPosition);',
            '    if (dir.y > -0.05) continue;',
            '    float tt = -cameraPosition.y / dir.y;',
            '    vec3 hit = cameraPosition + dir * tt;',
            '    vec2 dl = normalize(uLamp[i].xz - hit.xz + vec2(0.001, 0.0));',
            '    vec2 d2 = vPW.xz - hit.xz;',
            '    float across = dot(d2, vec2(-dl.y, dl.x));',
            '    float along = dot(d2, dl);',
            '    lampGlow += vec3(1.0, 0.96, 0.86) * exp(-across * across * 0.45 - along * along * 0.015);',
            '  }',
            '  }',
                        // grass blades shadow each other: grazing-angle (Fresnel) sky reflection stays weak except on standing water
            'reflectedLight.indirectSpecular = min(reflectedLight.indirectSpecular * (0.3 + uWet * 0.25 + puddle * 1.6), vec3(0.05 + 0.17 * puddle)) + min(lampGlow * (puddle * 0.7 + uWet * 0.06) * uLampK, vec3(0.35));',
          ].join('\n'));
      };
      pm.customProgramCacheKey = () => 'rugby-pitch';
      const pitch = new THREE.Mesh(new THREE.PlaneGeometry(this.PX1 - this.PX0, this.PY1 - this.PY0), pm);
      pitch.rotation.x = -Math.PI / 2;
      pitch.position.set((this.PX0 + this.PX1) / 2, 0, (this.PY0 + this.PY1) / 2);
      pitch.receiveShadow = true;
      this.scene.add(pitch);
      this.pitchKey = '';
      // grass speckle drawn once and reused on every redraw (short blades, light and dark)
      const r2 = rng(5);
      this.grassNoise = makeCanvas(512, 512);
      const n = this.grassNoise.getContext('2d');
      for (let i = 0; i < 30000; i++) {
        const v = r2();
        n.fillStyle = v < 0.5 ? `rgba(0,18,0,${0.05 + r2() * 0.07})` : `rgba(235,255,190,${0.025 + r2() * 0.04})`;
        n.fillRect(r2() * 512, r2() * 512, 1 + r2() * 1.5, 1 + r2() * 3);
      }
      // white line paint: mostly opaque with a little grain where the grass shows through
      this.paint = makeCanvas(256, 256);
      const pc = this.paint.getContext('2d');
      pc.fillStyle = 'rgb(246,248,244)'; pc.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 2600; i++) { pc.fillStyle = `rgba(60,110,50,${0.15 + r2() * 0.35})`; pc.fillRect(r2() * 256, r2() * 256, 1 + r2() * 2, 1 + r2() * 2); }
    }

    // pitch wear over the match: every breakdown leaves a scuffed, muddy patch; tries get dive marks.
    // A tiny overlay canvas (512x320, R = wear) so a stamp is a cheap texture upload, not a pitch redraw.
    clearWear() {
      if (!this.wearCanvas) return;
      this.wearCanvas.getContext('2d').clearRect(0, 0, 512, 320);
      this.wearTex.needsUpdate = true;
      this.wearRuck = null; this.wearTry = 0; this.wearStamps = 0;
    }
    stampWear(x, y, a) {
      if (!this.wearCanvas) return;
      const ctx = this.wearCanvas.getContext('2d');
      const sx = 512 / (this.PX1 - this.PX0), sy = 320 / (this.PY1 - this.PY0);
      const rand = rng((Math.round(x * 7.3) ^ Math.round(y * 11.1)) + this.wearStamps * 97);
      const blot = (bx, by, r, k) => {
        const gr = ctx.createRadialGradient(bx, by, 0, bx, by, r);
        gr.addColorStop(0, `rgba(255,255,255,${k})`); gr.addColorStop(0.55, `rgba(255,255,255,${k * 0.5})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(bx, by, r, 0, Math.PI * 2); ctx.fill();
      };
      const cx = (x - this.PX0) * sx, cy = (y - this.PY0) * sy;
      blot(cx, cy, (1.4 + rand() * 0.8) * sx, a);
      for (let i = 0; i < 5; i++) blot(cx + (rand() - 0.5) * 3.4 * sx, cy + (rand() - 0.5) * 3.4 * sy, (0.3 + rand() * 0.5) * sx, a * (0.4 + rand() * 0.4));
      this.wearStamps++;
      this.wearTex.needsUpdate = true;
    }
    trackWear(g) {
      if (!this.wearCanvas) return;
      if (g.state === 'ruck' && g.ruck) this.wearRuck = { x: g.ruck.x, y: g.ruck.y };
      else if (this.wearRuck) { this.stampWear(this.wearRuck.x, this.wearRuck.y, 0.12); this.wearRuck = null; }
      if (g.state === 'try' && g.tryInfo) {
        if (!this.wearTry) { this.wearTry = 1; this.stampWear(g.tryInfo.scorer.x, g.tryInfo.scorer.y, 0.3); }
      } else this.wearTry = 0;
    }

    drawPitch(g) {
      const c = this.pitchCanvas, ctx = c.getContext('2d');
      const W = c.width, H = c.height;
      const sx = W / (this.PX1 - this.PX0), sy = H / (this.PY1 - this.PY0);
      const X = (x) => (x - this.PX0) * sx, Y = (y) => (y - this.PY0) * sy;
      const rand = rng(11);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#2b5d27'; ctx.fillRect(0, 0, W, H);
      // baked mowing (the shader adds the view-dependent part)
      for (let x = -10, i = 0; x < 130; x += 5, i++) {
        ctx.fillStyle = i % 2 ? 'rgba(220,255,190,0.06)' : 'rgba(0,30,10,0.08)';
        ctx.fillRect(X(x), 0, 5 * sx + 1, H);
      }
      for (let y = -10, i = 0; y < 80; y += 10, i++) if (i % 2) { ctx.fillStyle = 'rgba(255,255,255,0.022)'; ctx.fillRect(0, Y(y), W, 10 * sy); }
      ctx.fillStyle = ctx.createPattern(this.grassNoise, 'repeat');
      ctx.fillRect(0, 0, W, H);
      // wear where play concentrates: kick-off spot, in front of the posts, the 22s, scrum marks
      const wear = (x, y, rx, ry, a) => {
        ctx.save(); ctx.translate(X(x), Y(y)); ctx.scale(rx * sx, ry * sy);
        const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        gr.addColorStop(0, `rgba(128,112,66,${a})`); gr.addColorStop(0.55, `rgba(118,108,62,${a * 0.5})`); gr.addColorStop(1, 'rgba(118,108,62,0)');
        ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      };
      wear(F.MID, 35, 10, 7, 0.2);
      for (const [x, d] of [[F.TRY_LO, 1], [F.TRY_HI, -1]]) {
        wear(x + d * 2.5, 35, 5, 9, 0.28); wear(x - d * 3, 35, 3.5, 5, 0.2);
        wear(x + d * 22, 35, 4, 12, 0.1); wear(x + d * 5, 15, 3, 3, 0.14); wear(x + d * 5, 55, 3, 3, 0.14);
      }
      for (let i = 0; i < 70; i++) wear(F.TRY_LO + rand() * (F.TRY_HI - F.TRY_LO), 4 + rand() * 62, 0.6 + rand() * 1.6, 0.6 + rand() * 1.6, 0.06 + rand() * 0.1);
      ctx.globalAlpha = 0.6; ctx.fillStyle = ctx.createPattern(this.grassNoise, 'repeat'); ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
      // outside the field of play: slightly darker, less tended
      ctx.fillStyle = 'rgba(0,20,0,0.16)';
      ctx.fillRect(0, 0, W, Y(0)); ctx.fillRect(0, Y(F.W), W, H - Y(F.W));
      ctx.fillRect(0, Y(0), X(0), Y(F.W) - Y(0)); ctx.fillRect(X(F.L), Y(0), W - X(F.L), Y(F.W) - Y(0));
      // in-goal: mown on its own regime — slightly longer blades (softer stripes), drier towards the dead-ball line
      for (const [x0, x1] of [[this.PX0, F.TRY_LO], [F.TRY_HI, this.PX1]]) {
        ctx.fillStyle = 'rgba(64,102,48,0.4)'; ctx.fillRect(X(x0), Y(0), (x1 - x0) * sx, F.W * sy);
        const gr = ctx.createLinearGradient(X(x0), 0, X(x1), 0);
        const dryEnd = x1 === F.TRY_LO ? 0 : 1;
        gr.addColorStop(dryEnd, 'rgba(152,146,84,0.12)'); gr.addColorStop(1 - dryEnd, 'rgba(152,146,84,0)');
        ctx.fillStyle = gr; ctx.fillRect(X(x0), Y(0), (x1 - x0) * sx, F.W * sy);
        ctx.fillStyle = ctx.createPattern(this.grassNoise, 'repeat'); ctx.globalAlpha = 0.5;
        ctx.fillRect(X(x0), Y(0), (x1 - x0) * sx, F.W * sy); ctx.globalAlpha = 1;
      }
      // centre logo
      ctx.save();
      ctx.translate(X(F.MID), Y(35)); ctx.scale(1, sy / sx);
      ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 0.5 * sx;
      ctx.beginPath(); ctx.arc(0, 0, 7 * sx, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `400 ${Math.round(7.5 * sx)}px ${DISPLAY}`;
      ctx.fillText(TX('7s'), 0, 0.4 * sx);
      ctx.restore();
      // markings, painted (crisp line over a faint overspray halo — chalky edges, grass shows through)
      ctx.strokeStyle = ctx.createPattern(this.paint, 'repeat'); ctx.lineCap = 'butt';
      const lw = 0.12;
      const stroke2 = (w) => {
        ctx.lineWidth = w * 2.8; ctx.globalAlpha = 0.16; ctx.stroke();
        ctx.lineWidth = w; ctx.globalAlpha = 1; ctx.stroke();
        ctx.setLineDash([]);
      };
      const vline = (x, y0, y1, dash) => {
        ctx.setLineDash(dash ? dash.map((d) => d * sy) : []);
        ctx.beginPath(); ctx.moveTo(X(x), Y(y0)); ctx.lineTo(X(x), Y(y1)); stroke2(lw * sx);
      };
      const hline = (y, x0, x1, dash) => {
        ctx.setLineDash(dash ? dash.map((d) => d * sx) : []);
        ctx.beginPath(); ctx.moveTo(X(x0), Y(y)); ctx.lineTo(X(x1), Y(y)); stroke2(lw * sy);
      };
      const DOT = [0.8, 1.2], DASH5 = [5, 5]; // dotted 10 m lines; the groundskeeper's 5 m dashes
      hline(0, 0, F.L); hline(F.W, 0, F.L); // touchlines
      vline(0, 0, F.W); vline(F.L, 0, F.W); // touch-in-goal
      vline(F.TRY_LO, 0, F.W); vline(F.TRY_HI, 0, F.W); // try lines
      vline(F.MID, 0, F.W); // halfway
      vline(F.TRY_LO + 22, 0, F.W); vline(F.TRY_HI - 22, 0, F.W); // the 22s, solid
      vline(F.MID - 10, 0, F.W, DOT); vline(F.MID + 10, 0, F.W, DOT); // dotted 10 m lines
      vline(F.TRY_LO + 5, 0, F.W, DASH5); vline(F.TRY_HI - 5, 0, F.W, DASH5); // 5 m off the goal lines
      for (const y of [5, 15, F.W - 15, F.W - 5]) hline(y, F.TRY_LO, F.TRY_HI, DASH5); // the 5/15 m channels
      // cross ticks where the channel dash lines cross the 22s, the way a groundsman re-finds his marks
      ctx.lineWidth = 0.09 * sx;
      for (const x of [F.TRY_LO + 22, F.TRY_HI - 22]) for (const y of [5, 15, F.W - 15, F.W - 5]) {
        ctx.beginPath();
        ctx.moveTo(X(x) - 0.45 * sx, Y(y)); ctx.lineTo(X(x) + 0.45 * sx, Y(y));
        ctx.moveTo(X(x), Y(y) - 0.45 * sy); ctx.lineTo(X(x), Y(y) + 0.45 * sy);
        ctx.globalAlpha = 0.55; ctx.stroke(); ctx.globalAlpha = 1;
      }
      hline(35, F.MID - 0.5, F.MID + 0.5);
      // distance numbers painted near the touchlines (game-style readability)
      ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const [x, t] of [[F.TRY_LO + 22, '22'], [F.TRY_HI - 22, '22'], [F.MID - 10, '10'], [F.MID + 10, '10']]) {
        for (const y of [9.5, F.W - 9.5]) {
          ctx.save(); ctx.translate(X(x), Y(y)); ctx.scale(1, sy / sx);
          ctx.font = `400 ${Math.round(3.4 * sx)}px ${DISPLAY}`; ctx.fillText(t, 0, 0); ctx.restore();
        }
      }
      this.pitchTex.needsUpdate = true;
    }

    buildPosts() {
      this.posts = []; this.cornerFlags = [];
      const white = new THREE.MeshStandardMaterial({ color: lin('#f4f4f0'), roughness: 0.32, metalness: 0.05 });
      white.userData.envK = 0.5;
      const steel = new THREE.MeshStandardMaterial({ color: lin('#7d8492'), roughness: 0.42, metalness: 0.7 });
      steel.userData.envK = 0.9;
      // 3 m crossbar, 5.6 m between the uprights; stadium-height uprights (12 m) so the posts
      // read like a real ground from the broadcast camera, not a training-pitch set
      const POST_H = 12;
      const upr = new THREE.CylinderGeometry(0.11, 0.15, POST_H, 12);
      const bar = new THREE.CylinderGeometry(0.09, 0.09, 5.6, 12);
      const pad = new THREE.CylinderGeometry(0.42, 0.42, 2.1, 20);
      // gold crossbar pad, worn: grime streaks, scuffed straps, dustier towards the middle
      const barTex = canvasTex(512, 64, (ctx, w, h) => {
        const r2 = rng(31);
        ctx.fillStyle = '#E8B64C'; ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 260; i++) { ctx.fillStyle = `rgba(122,88,32,${0.04 + r2() * 0.09})`; ctx.fillRect(r2() * w, r2() * h, 2 + r2() * 16, 1 + r2() * 2); }
        for (let i = 0; i < 70; i++) { ctx.fillStyle = `rgba(255,242,214,${0.04 + r2() * 0.07})`; ctx.fillRect(r2() * w, r2() * h, 1 + r2() * 3, 1 + r2() * 2); }
        const gr = ctx.createLinearGradient(0, h, 0, 0); gr.addColorStop(0, 'rgba(70,52,20,0.3)'); gr.addColorStop(0.45, 'rgba(70,52,20,0)'); gr.addColorStop(1, 'rgba(255,250,236,0.12)');
        ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
        for (const u of [0.028, 0.5, 0.972]) { ctx.fillStyle = 'rgba(56,40,14,0.32)'; ctx.fillRect(u * w - 3, 0, 6, h); ctx.fillStyle = 'rgba(255,244,220,0.16)'; ctx.fillRect(u * w + 3, 0, 2, h); }
      });
      const barMat = new THREE.MeshStandardMaterial({ map: barTex, roughness: 0.62 });
      const barPad = new THREE.CylinderGeometry(0.2, 0.2, 5.66, 16);
      const flagMat = new THREE.MeshStandardMaterial({ color: lin('#E8B64C'), side: THREE.DoubleSide, roughness: 0.8 });
      flagMat.userData.envK = 0.6;
      // a stay strut between two points (base plates, raked stanchions)
      const strut = (grp, a, b, r) => {
        const d = b.clone().sub(a), L = d.length();
        const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L, 8), steel);
        m.position.copy(a.clone().add(b).multiplyScalar(0.5));
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
        m.castShadow = true; grp.add(m);
      };
      for (const x of [F.TRY_LO, F.TRY_HI]) {
        const grp = new THREE.Group();
        const padCanvas = makeCanvas(256, 128);
        const padTex = new THREE.CanvasTexture(padCanvas); padTex.encoding = THREE.sRGBEncoding; padTex.anisotropy = 4;
        const padMat = new THREE.MeshStandardMaterial({ map: padTex, roughness: 0.55 });
        for (const y of [32.2, 37.8]) {
          const u = new THREE.Mesh(upr, white); u.position.set(x, POST_H / 2, y); u.castShadow = true; grp.add(u);
          const p = new THREE.Mesh(pad, padMat); p.position.set(x, 1.05, y); p.castShadow = true; p.rotation.y = x < 60 ? Math.PI / 2 : -Math.PI / 2; grp.add(p);
          // base plate and a raked stanchion back to a ground anchor behind the dead-ball side
          const d = x < 60 ? -1 : 1;
          const bp = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.56, 0.1, 16), steel); bp.position.set(x, 0.05, y); bp.castShadow = true; grp.add(bp);
          // (no raked stay: real goal posts stand on their own)
          // a small flag on the top of each upright
          const fg = new THREE.PlaneGeometry(0.5, 0.35, 4, 1).translate(0.27, 0, 0);
          const f = new THREE.Mesh(fg, flagMat);
          f.position.set(x, POST_H - 0.18, y); grp.add(f);
          this.cornerFlags.push({ grp: f, fl: f, base: fg.attributes.position.array.slice(), fw: 0.5, ph: y * 2.1 + x, k: 0.45, top: true });
        }
        const b = new THREE.Mesh(bar, white); b.rotation.x = Math.PI / 2; b.position.set(x, 3, 35); b.castShadow = true; grp.add(b);
        const bp2 = new THREE.Mesh(barPad, barMat); bp2.rotation.x = Math.PI / 2; bp2.position.set(x, 3, 35); bp2.castShadow = true; grp.add(bp2);
        this.scene.add(grp);
        this.posts.push({ x, padMat, padCanvas, padTex });
      }
      // flag posts (law 1.9/1.10): a hinged pole at each corner of the playing area, plus
      // smaller posts in line with the 22s and halfway, two metres outside each touchline
      {
        const poleM = new THREE.MeshStandardMaterial({ color: lin('#e8e8ec'), roughness: 0.4, metalness: 0.3 });
        poleM.userData.envK = 0.9;
        const flagM = new THREE.MeshStandardMaterial({ color: lin('#E5484D'), side: THREE.DoubleSide, roughness: 0.8 });
        flagM.userData.envK = 0.6;
        const makeFlag = (cx, cz, opt = {}) => {
          const h = opt.h || 1.5, fw = opt.fw || 0.34, fh = opt.fh || 0.22;
          const grp = new THREE.Group();
          grp.position.set(cx, 0, cz);
          grp.rotation.y = Math.atan2(60 - cx, 35 - cz) + Math.PI * 0.5 + 0.6;
          const pl = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.02, h, 8), poleM); pl.position.y = h / 2; pl.castShadow = true; grp.add(pl);
          const fg = new THREE.PlaneGeometry(fw, fh, 4, 1).translate(fw / 2 + 0.02, 0, 0);
          const fl = new THREE.Mesh(fg, flagM); fl.position.y = h - fh / 2 - 0.02; grp.add(fl);
          this.scene.add(grp);
          this.cornerFlags.push({ grp, fl, base: fg.attributes.position.array.slice(), fw, ph: (cx * 7.31 + cz * 3.7) % 6.28, k: opt.k || 1 });
        };
        for (const [cx, cz] of [[F.TRY_LO, 0], [F.TRY_LO, F.W], [F.TRY_HI, 0], [F.TRY_HI, F.W], [0, 0], [0, F.W], [F.L, 0], [F.L, F.W]]) makeFlag(cx, cz);
        for (const x of [F.TRY_LO + 22, F.MID, F.TRY_HI - 22]) {
          makeFlag(x, -2, { h: 1.0, fw: 0.24, fh: 0.15, k: 0.7 });
          if (x === F.MID) this.tunnelFlag = this.cornerFlags[this.cornerFlags.length - 1].grp; // stands in the walk-out tunnel
          makeFlag(x, F.W + 2, { h: 1.0, fw: 0.24, fh: 0.15, k: 0.7 });
        }
      }
    }

    drawPad(post, kit) {
      const ctx = post.padCanvas.getContext('2d'), w = 256, h = 128;
      ctx.fillStyle = kit.main; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = kit.stripe; ctx.fillRect(0, 8, w, 6); ctx.fillRect(0, h - 14, w, 6);
      // padded straps with buckles, the way post pads are laced on
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      for (const y of [h * 0.3, h * 0.62]) {
        ctx.fillRect(0, y, w, 5);
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(0, y, w, 2);
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
      }
      ctx.fillStyle = luminance(kit.main) > 0.62 ? '#10141f' : '#ffffff';
      ctx.font = `400 64px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const cx of [w * 0.25, w * 0.75]) { ctx.save(); ctx.translate(cx, h / 2 + 3); ctx.scale(0.5, 1); ctx.fillText('RUGBY 7s', 0, 0); ctx.restore(); }
      post.padTex.needsUpdate = true;
    }

    buildStadium() {
      const S = this.scene, P = new Merger(), rand = rng(1234), MAIN = new Merger(), NEAR_ROOF = new Merger();
      let M = MAIN; // the near stand's roof goes in its own meshes: the gantry camera sits under it and hides it (layer 3)
      const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
      const mat4 = (x, y, z, ry = 0, rx = 0, rz = 0) => new THREE.Matrix4().compose(v3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), v3(1, 1, 1));
      const box = (key, w, h, d, m, color) => M.add(key, new THREE.BoxGeometry(w, h, d), m, color);
      const quad = (key, w, h, m, color) => M.add(key, new THREE.PlaneGeometry(w, h), m, color);
      const hquad = (key, w, d, m, color) => M.add(key, new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), m, color);
      // a beam between two points (local frame of m): a thin box stretched and turned onto the segment
      const beam = (key, m, a, b, t, color) => {
        const d = b.clone().sub(a), L = d.length();
        const q = new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), d.normalize());
        const mm = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, v3(1, 1, 1));
        M.add(key, new THREE.BoxGeometry(t, L, t), m.clone().multiply(mm), color);
      };
      const spots = [];
      // stepped terrace: treads carry the seat texture, risers are concrete; aisles with steps and handrails every 16 m,
      // vomitories (tunnel openings into the concourse) cut into the rows
      const terrace = (base, len, rows, rise, run, y0, z0, opt = {}) => {
        const aisles = [];
        for (let x = -len / 2 + 8; x < len / 2 - 2; x += 16) aisles.push(x);
        const voms = opt.vom || [], vr0 = opt.vr0 || 3, vr1 = opt.vr1 || 7, vw = 3.4;
        const seatTint = opt.tint || '#ffffff';
        for (let r = 0; r < rows; r++) {
          const y = y0 + r * rise, z = z0 - r * run;
          const cut = r >= vr0 && r < vr1 ? voms : [];
          // tread and riser, split around the vomitory openings
          let xa = -len / 2;
          const segs = [];
          for (const vx of cut.concat([len / 2 + vw / 2])) { const xb = vx - vw / 2; if (xb > xa + 0.01) segs.push([xa, xb]); xa = vx + vw / 2; }
          for (const [a, b] of segs) {
            const w = b - a, cx = (a + b) / 2;
            const tg = new THREE.PlaneGeometry(w, run).rotateX(-Math.PI / 2);
            const uv = tg.attributes.uv;
            for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) * w + a) / 0.72);
            M.add('seats', tg, base.clone().multiply(mat4(cx, y, z - run / 2)), seatTint);
            quad('mat', w, rise, base.clone().multiply(mat4(cx, y - rise / 2, z)), r % 2 ? '#3a404c' : '#434a57');
          }
          for (let x = -len / 2 + 0.45; x < len / 2 - 0.4; x += 0.72) {
            if (aisles.some((ax) => Math.abs(x - ax) < 1.2)) continue;
            if (cut.some((vx) => Math.abs(x - vx) < vw / 2 + 0.9)) continue;
            if (opt.skip && opt.skip(x, r)) continue;
            if (rand() < 0.07) continue; // a few empty seats
            const p = v3(x + (rand() - 0.5) * 0.12, y, z - run * 0.62).applyMatrix4(base);
            spots.push({ p, rot: base, row: r });
          }
        }
        // aisle stairs: two concrete steps per row, a handrail down the middle
        for (const ax of aisles) {
          if (voms.some((vx) => Math.abs(vx - ax) < 3)) continue;
          for (let r = 0; r < rows; r++) {
            const y = y0 + r * rise, z = z0 - r * run;
            hquad('mat', 1.25, run * 0.5, base.clone().multiply(mat4(ax, y + 0.005, z - run * 0.25)), '#7d838f');
            box('mat', 1.25, rise * 0.5, run * 0.5, base.clone().multiply(mat4(ax, y + rise * 0.25, z - run * 0.75)), '#8a909c');
          }
          const a = v3(ax, y0 + 0.95, z0 - run * 0.5), b = v3(ax, y0 + (rows - 1) * rise + 0.95, z0 - (rows - 0.5) * run);
          beam('metal', base, a, b, 0.05, '#c3c8d2');
          for (let r = 0; r < rows; r += 4) { const y = y0 + r * rise, z = z0 - (r + 0.5) * run; box('metal', 0.05, 0.95, 0.05, base.clone().multiply(mat4(ax, y + 0.48, z)), '#9aa0ab'); }
        }
        // vomitories: side walls, dark passage, a rail across the top
        for (const vx of voms) {
          const yb = y0 + vr0 * rise, yt = y0 + vr1 * rise, zf = z0 - vr0 * run, zb = z0 - vr1 * run, dep = zf - zb;
          hquad('mat', vw, dep, base.clone().multiply(mat4(vx, yb - rise + 0.01, (zf + zb) / 2)), '#2a2e36');
          for (const s of [-1, 1]) box('mat', 0.3, yt - yb + rise + 0.5, dep, base.clone().multiply(mat4(vx + s * (vw / 2 + 0.15), (yb + yt) / 2 - rise / 2 + 0.25, (zf + zb) / 2)), '#4d5463');
          quad('mat', vw, yt - yb + rise, base.clone().multiply(mat4(vx, (yb + yt) / 2 - rise / 2, zb + 0.02)), '#06080c');
          box('metal', vw + 0.6, 0.06, 0.06, base.clone().multiply(mat4(vx, yt + 0.95, zb + 0.1)), '#c3c8d2');
          box('mat', vw + 0.6, 0.5, 0.25, base.clone().multiply(mat4(vx, yt + 0.25, zb + 0.1)), '#E8B64C');
        }
        const top = y0 + rows * rise, back = z0 - rows * run;
        box('mat', len, top, 0.4, base.clone().multiply(mat4(0, top / 2, back - 0.2)), '#2a2e37');
        return { top, back };
      };
      const standBase = (cx, cz, rotY) => mat4(cx, 0, cz, rotY);
      // roof: sloped sheet, cantilever ribs, a lattice truss along the front edge carrying a row of lamp housings
      this.roofLamps = [];
      const roof = (base, len, y, zFront, zBack, lights) => {
        const depth = zFront - zBack, zc = (zFront + zBack) / 2, slope = -0.07;
        box('mat', len + 6, 0.4, depth, base.clone().multiply(mat4(0, y + 0.3, zc, 0, slope)), '#1c2029');
        // underside soffit (lighter, catches the floodlight spill)
        box('mat', len + 5.6, 0.08, depth - 0.6, base.clone().multiply(mat4(0, y - 0.05, zc, 0, slope)), '#3b414d');
        // structural ribs under the sheet: two longitudinal purlins the cantilever ribs land on
        for (const zp of [zFront - depth * 0.3, zBack + depth * 0.3]) box('metal', len + 4, 0.16, 0.22, base.clone().multiply(mat4(0, y - 0.24, zp, 0, slope)), '#2a2f3a');
        const half = len / 2 + 2.6, yb = y - 2.6, zt = zFront - 0.9;
        // front truss: top and bottom chords, verticals and alternating diagonals
        box('metal', half * 2, 0.32, 0.32, base.clone().multiply(mat4(0, y - 0.15, zt)), '#4a5160');
        box('metal', half * 2, 0.32, 0.32, base.clone().multiply(mat4(0, yb, zt)), '#4a5160');
        const step = 3.2;
        for (let x = -half, i = 0; x < half - 0.1; x += step, i++) {
          box('metal', 0.18, y - yb, 0.18, base.clone().multiply(mat4(x, (y + yb) / 2 - 0.08, zt)), '#3d4452');
          const a = v3(x, i % 2 ? yb : y - 0.15, zt), b = v3(Math.min(half, x + step), i % 2 ? y - 0.15 : yb, zt);
          beam('metal', base, a, b, 0.14, '#3d4452');
        }
        // cantilever ribs back to the columns, with tie rods
        for (let x = -len / 2; x <= len / 2 + 0.1; x += len / 12) {
          box('metal', 0.35, 1.2, depth, base.clone().multiply(mat4(x, y - 0.7, zc, 0, slope)), '#323844');
          box('metal', 0.55, y + 1.2, 0.55, base.clone().multiply(mat4(x, (y + 1.2) / 2, zBack + 0.5)), '#2a2f3a');
          beam('metal', base, v3(x, y + 1.2, zBack + 0.5), v3(x, y + 0.4, zFront - 0.5), 0.08, '#5a6170');
        }
        if (lights) {
          for (let x = -len / 2 + 2; x < len / 2 - 1; x += 4.2) {
            const m = base.clone().multiply(mat4(x, yb - 0.55, zt + 0.25, 0, 0.55));
            box('metal', 1.3, 0.7, 0.55, m.clone().multiply(mat4(0, 0, -0.2)), '#20242c');
            M.add('roofLamp', new THREE.PlaneGeometry(1.15, 0.55).rotateX(Math.PI / 2 - 0.0), m.clone().multiply(mat4(0, -0.36, -0.2)));
            this.roofLamps.push(v3(0, -0.6, 0).applyMatrix4(m));
          }
        }
        return depth;
      };
      // ---- main stand (far side): players' tunnel, lower tier, hospitality boxes, upper tier, roof with LED fascia ----
      this.fasciaMs = [];
      {
        const base = standBase(60, -8.6, 0), len = 152;
        const t1 = terrace(base, len, 13, 0.42, 0.85, 1.4, 0, { vom: [-44, -22, 22, 44], vr0: 4, vr1: 9, skip: (x, r) => Math.abs(x) < 4.2 && r < 6, tint: '#e9ecf4' });
        box('mat', len, 1.7, 0.35, base.clone().multiply(mat4(0, 0.85, 0.2)), '#11182a');
        // glass balustrade over the front wall: catches the sky and the floodlight spill
        M.add('glass', new THREE.PlaneGeometry(len - 2, 0.9), base.clone().multiply(mat4(0, 2.15, 0.28)));
        for (let xx = -len / 2 + 2; xx <= len / 2 - 1; xx += 7.6) box('metal', 0.07, 0.92, 0.07, base.clone().multiply(mat4(xx, 2.15, 0.26)), '#9aa0ab');
        box('metal', len, 0.07, 0.09, base.clone().multiply(mat4(0, 2.64, 0.27)), '#c3c8d2');
        // the players' tunnel: a block in front of the lower tier, dark mouth, gold trim
        box('mat', 7.2, 4.2, 3.0, base.clone().multiply(mat4(0, 2.1, 1.55)), '#1a2131');
        box('mat', 7.4, 0.35, 3.2, base.clone().multiply(mat4(0, 4.3, 1.6)), '#E8B64C');
        quad('mat', 4.6, 3.1, base.clone().multiply(mat4(0, 1.55, 3.06)), '#030406');
        for (const s of [-1, 1]) box('mat', 0.4, 3.3, 0.2, base.clone().multiply(mat4(s * 2.5, 1.65, 3.1)), '#E8B64C');
        this.tunnelMouth = v3(60, 0, -8.6 + 3.06);
        // hospitality level: glass boxes, an LED ribbon on the balcony
        const vipY = t1.top + 1.6;
        const vg = new THREE.PlaneGeometry(len, 2.6), vuv = vg.attributes.uv;
        for (let i = 0; i < vuv.count; i++) vuv.setX(i, vuv.getX(i) * len / 8);
        M.add('vip', vg, base.clone().multiply(mat4(0, vipY, t1.back - 0.6)));
        box('mat', len, 0.5, 1.4, base.clone().multiply(mat4(0, t1.top + 0.2, t1.back - 0.5)), '#d8dbe2');
        box('mat', len, 0.4, 1.4, base.clone().multiply(mat4(0, vipY + 1.5, t1.back - 0.5)), '#d8dbe2');
        this.fasciaMs.push([len, 0.75, mat4(0, t1.top - 0.2, t1.back + 0.2).premultiply(base)]);
        const t2 = terrace(base, len, 15, 0.56, 0.85, vipY + 1.9, t1.back - 1.3, { vom: [-33, 0, 33], vr0: 2, vr1: 6, tint: '#e9ecf4' });
        box('mat', len, t2.top + 6.6, 0.6, base.clone().multiply(mat4(0, (t2.top + 6.6) / 2, t2.back - 0.5)), '#20252f'); // back wall up to the roof (no sun slot)
        const ry = t2.top + 6;
        roof(base, len, ry, 3, t2.back - 1, true);
        this.fasciaMs.push([len + 6, 1.6, mat4(0, ry + 0.1, 3.05).premultiply(base)]);
        this.mainRoofY = ry;
      }
      // ---- near stand (behind the gantry camera): low, single tier, a small roof ----
      {
        const base = standBase(60, 78.6, Math.PI), len = 152;
        const t = terrace(base, len, 10, 0.42, 0.85, 1.4, 0, { vom: [-36, 0, 36], vr0: 3, vr1: 7, tint: '#e9ecf4' });
        box('mat', len, 1.7, 0.35, base.clone().multiply(mat4(0, 0.85, 0.2)), '#11182a');
        // glass balustrade over the front wall: catches the sky and the floodlight spill
        M.add('glass', new THREE.PlaneGeometry(len - 2, 0.9), base.clone().multiply(mat4(0, 2.15, 0.28)));
        for (let xx = -len / 2 + 2; xx <= len / 2 - 1; xx += 7.6) box('metal', 0.07, 0.92, 0.07, base.clone().multiply(mat4(xx, 2.15, 0.26)), '#9aa0ab');
        box('metal', len, 0.07, 0.09, base.clone().multiply(mat4(0, 2.64, 0.27)), '#c3c8d2');
        M = NEAR_ROOF;
        box('mat', len, t.top + 6, 0.6, base.clone().multiply(mat4(0, (t.top + 6) / 2, t.back - 0.3)), '#20252f');
        roof(base, len, t.top + 5.2, 1.5, t.back - 0.6, true); M = MAIN;
      }
      // ---- end stands with roofs and big screens ----
      this.screens = [];
      for (const [cx, rot] of [[-12.6, Math.PI / 2], [132.6, -Math.PI / 2]]) {
        const base = standBase(cx, 35, rot), len = 94;
        const t = terrace(base, len, 16, 0.5, 0.85, 1.4, 0, { vom: [-30, 30], vr0: 4, vr1: 9, tint: '#e9ecf4' });
        box('mat', len, 1.7, 0.35, base.clone().multiply(mat4(0, 0.85, 0.2)), '#11182a');
        // glass balustrade over the front wall: catches the sky and the floodlight spill
        M.add('glass', new THREE.PlaneGeometry(len - 2, 0.9), base.clone().multiply(mat4(0, 2.15, 0.28)));
        for (let xx = -len / 2 + 2; xx <= len / 2 - 1; xx += 7.6) box('metal', 0.07, 0.92, 0.07, base.clone().multiply(mat4(xx, 2.15, 0.26)), '#9aa0ab');
        box('metal', len, 0.07, 0.09, base.clone().multiply(mat4(0, 2.64, 0.27)), '#c3c8d2');
        box('mat', len, t.top + 6, 0.6, base.clone().multiply(mat4(0, (t.top + 6) / 2, t.back - 0.3)), '#20252f');
        roof(base, len, t.top + 5.5, 2, t.back - 0.6, true);
        this.fasciaMs.push([len + 6, 1.3, mat4(0, t.top + 5.55, 2.05).premultiply(base)]);
        // screen hangs under the roof's front edge, off-centre so it never hides the posts
        const sm = base.clone().multiply(mat4(-28, t.top + 1.0, 0.4));
        box('metal', 15.2, 7.2, 0.5, sm.clone().multiply(mat4(0, 0, -0.35)), '#15181f');
        this.screens.push(sm);
      }
      // corners: concrete blocks closed with a small upper terrace of seats facing the pitch
      for (const [x, z] of [[-12, -9], [132, -9], [-12, 79], [132, 79]]) {
        const bx = x + (x < 60 ? -6 : 6), bz = z + (z < 35 ? -6 : 6);
        box('mat', 14, 9, 14, mat4(bx, 4.5, bz), '#262b35');
        box('mat', 14.2, 0.3, 14.2, mat4(bx, 9.1, bz), '#E8B64C');
        terrace(standBase(bx, bz, Math.atan2(60 - bx, 35 - bz)), 16, 5, 0.5, 0.85, 9.25, 4, { tint: '#dfe4ee' });
      }

      // ---- floodlight pylons (corners): tapered four-leg lattice, bracing, catwalk, a tilted head of lamps ----
      this.floodGlows = []; this.shafts = []; this.floodHeads = [];
      const glowTex = this.radialTex('rgba(255,250,232,1)', 'rgba(255,250,232,0)');
      const streakTex = canvasTex(256, 32, (ctx, w, h) => {
        const gr = ctx.createLinearGradient(0, 0, w, 0);
        gr.addColorStop(0, 'rgba(160,190,255,0)'); gr.addColorStop(0.5, 'rgba(225,235,255,0.9)'); gr.addColorStop(1, 'rgba(160,190,255,0)');
        ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
        const g2 = ctx.createLinearGradient(0, 0, 0, h); g2.addColorStop(0, 'rgba(0,0,0,1)'); g2.addColorStop(0.5, 'rgba(0,0,0,0)'); g2.addColorStop(1, 'rgba(0,0,0,1)');
        ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = g2; ctx.fillRect(0, 0, w, h);
      });
      const shaftMat = () => new THREE.ShaderMaterial({
        uniforms: { uOp: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
        vertexShader: 'varying float vK; varying vec3 vN; varying vec3 vV; void main() { vK = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }',
        fragmentShader: 'uniform float uOp; varying float vK; varying vec3 vN; varying vec3 vV; void main() { float f = abs(dot(vN, vV)) * inversesqrt(max(dot(vN, vN) * dot(vV, vV), 1e-8)); float k = clamp(vK, 0.0, 1.0); float near = smoothstep(18.0, 55.0, length(vV)); gl_FragColor = vec4(vec3(1.0, 0.97, 0.9) * (uOp * k * sqrt(k) * f * f * near), 1.0); }' /* a low camera inside a cone saw its walls as huge slabs: fade the shaft out up close */,
      });
      const I = new THREE.Matrix4();
      for (const [x, z] of [[-26, -38], [146, -38], [-26, 108], [146, 108]]) {
        const H = 46, b0 = 2.0, b1 = 0.7;
        const at = (y) => b0 + (b1 - b0) * (y / H);
        const legs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
        for (const [sx, sz] of legs) beam('metal', I, v3(x + sx * b0, 0, z + sz * b0), v3(x + sx * b1, H, z + sz * b1), 0.32, '#5b6271');
        for (let y = 0, i = 0; y < H - 3; y += 3.6, i++) {
          const y2 = Math.min(H, y + 3.6), r0 = at(y), r2 = at(y2);
          for (let k = 0; k < 4; k++) {
            const [ax, az] = legs[k], [bx, bz] = legs[(k + 1) % 4];
            beam('metal', I, v3(x + ax * r0, y, z + az * r0), v3(x + bx * r2, y2, z + bz * r2), 0.1, '#6a7180');
            if (i % 2 === 0) beam('metal', I, v3(x + ax * r2, y2, z + az * r2), v3(x + bx * r2, y2, z + bz * r2), 0.1, '#6a7180');
          }
        }
        box('metal', 3.2, 0.8, 3.2, mat4(x, 0.4, z), '#3a3f4a');
        const head = new THREE.Object3D(); head.position.set(x, H + 2.2, z); head.lookAt(60, 0, 35); head.updateMatrix();
        const hm = head.matrix;
        box('metal', 10.4, 6.2, 0.7, hm.clone().multiply(mat4(0, 0, -0.45)), '#1d2129');
        box('metal', 11, 0.25, 1.6, hm.clone().multiply(mat4(0, -3.4, 0.2)), '#4a5160'); // catwalk
        box('metal', 11, 0.06, 0.06, hm.clone().multiply(mat4(0, -2.4, 0.95)), '#9aa0ab');
        for (let i = 0; i < 6; i++) box('metal', 10.4, 0.12, 0.5, hm.clone().multiply(mat4(0, -2.6 + i * 1.0 + 0.52, 0.18)), '#15181e'); // visors
        // a proper lamp bank: six individual emitters, each UV-mapped onto one bulb cell of the lamp texture
        for (let i = 0; i < 6; i++) {
          const col = i % 3, row = (i / 3) | 0, ix = col * 3 + 1, iy = row * 2 + 1;
          const g = new THREE.PlaneGeometry(2.9, 2.3);
          const uv = g.attributes.uv, cx = 14 + ix * 28.5, cy = 13 + iy * 25.5;
          const u0 = (cx - 12.5) / 256, u1 = (cx + 12.5) / 256, v1 = 1 - (cy - 11.5) / 128, v0 = 1 - (cy + 11.5) / 128;
          uv.setXY(0, u0, v1); uv.setXY(1, u1, v1); uv.setXY(2, u0, v0); uv.setXY(3, u1, v0);
          M.add('lamp', g, hm.clone().multiply(mat4((col - 1) * 3.5, row ? -1.45 : 1.45, -0.08)));
        }
        beam('metal', I, v3(x, H - 1, z), head.position.clone().add(v3(0, -3.2, 0)), 0.4, '#5b6271');
        // halo + anamorphic streak (lens flare), both fade with the time of day
        const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: lin('#fff6dc'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
        gl.position.copy(head.position); gl.scale.set(30, 30, 1); S.add(gl); this.floodGlows.push(gl);
        const st = new THREE.Sprite(new THREE.SpriteMaterial({ map: streakTex, color: lin('#cfe0ff'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
        st.position.copy(head.position); st.scale.set(70, 4, 1); S.add(st); this.floodGlows.push(st);
        // light shaft toward the pitch
        const target = v3(60 + (x < 60 ? -12 : 12), 0, 35 + (z < 35 ? -10 : 10)), L = head.position.distanceTo(target);
        const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 26, L, 24, 1, true).translate(0, -L / 2, 0), shaftMat());
        cone.position.copy(head.position);
        cone.quaternion.setFromUnitVectors(v3(0, -1, 0), target.clone().sub(head.position).normalize());
        cone.renderOrder = 8; cone.frustumCulled = false;
        S.add(cone); this.shafts.push(cone);
        this.floodHeads.push(head.position.clone());
      }
      // wet-turf reflections: the pitch shader mirrors these lamp positions in the rain
      if (this.pitchU) this.floodHeads.forEach((hp, i) => this.pitchU.uLamp.value[i].copy(hp));

      // ---- perimeter LED boards (tilted, emissive); a gap on the far side centred on the players' tunnel ----
      this.drawAds();
      const ledGeo = (len, u0) => { const g = new THREE.PlaneGeometry(len, 0.9); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, u0 + uv.getX(i) * len / 28.8); return g; };
      for (const [len, x, z, ry] of [[62, 26, -5.2, 0], [62, 94, -5.2, 0], [138, 60, 75.2, Math.PI], [80, -6, 35, Math.PI / 2], [80, 126, 35, -Math.PI / 2]]) {
        const m = mat4(x, 0.5, z, ry).multiply(mat4(0, 0, 0, 0, -0.18)); // yaw first, then lean back (the end boards used to roll along their length)
        M.add('led', ledGeo(len, x / 28.8), m);
        box('metal', len, 0.94, 0.36, m.clone().multiply(mat4(0, 0, -0.26)), '#14171d');
      }

      // ---- pitch-side: TV cameras, a dolly track, dugouts with seats, benches; people come from the athlete model (bakePeople) ----
      const tvCam = (x, z, ry, h) => {
        const m = mat4(x, 0, z, ry);
        for (let k = 0; k < 3; k++) { const a = k * 2.094; beam('metal', m, v3(Math.cos(a) * 0.45, 0, Math.sin(a) * 0.45), v3(0, h - 0.1, 0), 0.04, '#22252c'); }
        box('mat', 0.75, 0.42, 0.34, m.clone().multiply(mat4(0.05, h + 0.12, 0)), '#1a1c22');
        M.add('mat', new THREE.CylinderGeometry(0.13, 0.15, 0.7, 12).rotateZ(Math.PI / 2), m.clone().multiply(mat4(0.72, h + 0.12, 0)), '#121316');
        box('mat', 0.22, 0.16, 0.2, m.clone().multiply(mat4(-0.3, h + 0.42, 0.12)), '#2a2d35');
        box('mat', 0.3, 0.05, 0.3, m.clone().multiply(mat4(-0.2, h + 0.35, 0)), '#E5484D'); // tally light
      };
      this.tvCams = [];
      for (const [x, z, ry] of [[22, -3.6, -Math.PI / 2], [68, -3.4, -Math.PI / 2], [98, -3.6, -Math.PI / 2], [-4.2, 20, 0], [124.2, 50, Math.PI]]) { tvCam(x, z, ry, 1.45); this.tvCams.push([x, z, ry]); }
      // dolly track along the near touchline
      for (const dz of [-0.35, 0.35]) box('metal', 64, 0.06, 0.08, mat4(60, 0.04, 73.6 + dz), '#9aa0ab');
      for (let x = 29; x < 92; x += 1.2) box('mat', 0.12, 0.05, 1.0, mat4(x, 0.02, 73.6), '#3a3f4a');
      box('mat', 1.3, 0.35, 1.1, mat4(47, 0.25, 73.6), '#22252c');
      tvCam(47, 73.6, Math.PI / 2, 1.2);
      // dugouts on the near side: shell, bucket seats, canopy
      this.benches = [];
      for (const x of [42, 78]) {
        const m = mat4(x, 0, 76.9, Math.PI);
        box('mat', 7.4, 0.45, 1.3, m.clone().multiply(mat4(0, 0.22, 0)), '#2b3140');
        box('mat', 7.4, 1.6, 0.12, m.clone().multiply(mat4(0, 0.8, -0.7)), '#1d2333');
        for (let i = 0; i < 6; i++) {
          box('mat', 0.5, 0.08, 0.45, m.clone().multiply(mat4(-2.9 + i * 1.16, 0.5, -0.25)), i % 2 ? '#E8B64C' : '#1d2f63');
          box('mat', 0.5, 0.55, 0.08, m.clone().multiply(mat4(-2.9 + i * 1.16, 0.8, -0.5)), i % 2 ? '#E8B64C' : '#1d2f63');
        }
        M.add('glass', new THREE.CylinderGeometry(1.6, 1.6, 7.6, 16, 1, true, Math.PI / 2, Math.PI).rotateZ(Math.PI / 2), m.clone().multiply(mat4(0, 0.95, -0.1)));
        this.benches.push(x);
      }
      // simple stand-ins until the athlete-based people are baked (kept for the procedural fallback)
      const person = (x, z, ry, vest, kneel, lens) => {
        const m = mat4(x, 0, z, ry);
        const h = kneel ? 0.62 : 1.0;
        P.add('p', new THREE.BoxGeometry(0.34, 0.22, 0.3), m.clone().multiply(mat4(0, kneel ? 0.12 : 0.45, 0)), '#1c1f26');
        if (!kneel) for (const s of [-1, 1]) P.add('p', new THREE.BoxGeometry(0.12, 0.85, 0.13), m.clone().multiply(mat4(0, 0.42, s * 0.09)), '#1c1f26');
        else P.add('p', new THREE.BoxGeometry(0.5, 0.14, 0.32), m.clone().multiply(mat4(0.12, 0.08, 0)), '#1c1f26');
        P.add('p', new THREE.BoxGeometry(0.3, 0.52, 0.38), m.clone().multiply(mat4(0, h + 0.05, 0)), vest);
        P.add('p', new THREE.SphereGeometry(0.12, 8, 6), m.clone().multiply(mat4(0, h + 0.44, 0)), SKIN[(rand() * SKIN.length) | 0]);
        if (lens) {
          P.add('p', new THREE.BoxGeometry(0.18, 0.16, 0.14), m.clone().multiply(mat4(0.24, h + 0.4, 0)), '#111111');
          P.add('p', new THREE.CylinderGeometry(0.06, 0.07, 0.55, 8).rotateZ(Math.PI / 2), m.clone().multiply(mat4(0.58, h + 0.4, 0)), lens);
        }
      };
      // where everyone stands: [kind, x, z, facing (radians, three.js y-rotation of a +x-facing figure)]
      this.staff = [];
      for (const [x, d] of [[-2.6, 1], [122.6, -1]]) {
        for (let y = 6; y < 66; y += 3.2 + rand() * 2.5) {
          if (Math.abs(y - 35) < 5) continue;
          this.staff.push(['photo', x + (rand() - 0.5) * 0.6, y, d > 0 ? 0 : Math.PI]);
        }
      }
      // photographers kneeling along the far touchline (the camera side sees them all match)
      for (let x = 12; x < 116; x += 8 + rand() * 5) { const px = x + rand() * 2; if (rand() < 0.8 && Math.abs(px - 60) > 5.5) this.staff.push(['photo', px, -3.35, -Math.PI / 2]); } // never in the tunnel mouth (walk-out)
      // medics in crimson, waiting at the far touchline with a kit bag (off the tunnel line, which the walk-out uses)
      for (const x of [30, 54, 90]) this.staff.push(['medic', x, -3.4, -Math.PI / 2]);
      for (const [x, z, ry] of this.tvCams.slice(0, 3)) this.staff.push(['tv', x - 0.75, z, ry]);
      this.staff.push(['tv', 46.2, 73.6, Math.PI / 2]);
      for (const x of [14, 106]) for (const z of [-2.6, 72.8]) this.staff.push(['ballkid', x, z, z < 35 ? -Math.PI / 2 : Math.PI / 2]);
      // ball kids behind each set of posts, ready for the kicks
      this.staff.push(['ballkid', -4.2, 12, 0]); this.staff.push(['ballkid', -4.2, 58, 0]);
      this.staff.push(['ballkid', 124.2, 12, Math.PI]); this.staff.push(['ballkid', 124.2, 58, Math.PI]);
      for (const x of [42, 78]) {
        for (let i = 0; i < 6; i++) this.staff.push(['sub', x - 2.9 + i * 1.16, 77.15, Math.PI / 2, x]);
        for (let i = 0; i < 3; i++) this.staff.push(['coach', x - 4.8 - i * 0.9 + (x > 60 ? 9.8 : 0), 74.9 + (i % 2) * 0.6, Math.PI / 2 + (rand() - 0.5) * 0.8, x]);
      }
      this.staff.push(['official', 60, 74.6, Math.PI / 2]);
      for (let x = 8; x < 116; x += 13) this.staff.push(['steward', x + rand() * 3, -6.6, Math.PI / 2]);
      for (let x = 12; x < 116; x += 15) if (Math.abs(x - 42) > 6 && Math.abs(x - 78) > 6) this.staff.push(['steward', x + rand() * 3, 76.6, -Math.PI / 2]);
      for (const s of this.staff) {
        const [k, x, z, ry] = s;
        if (k === 'photo') person(x, z, ry, rand() < 0.7 ? '#ff7a1a' : '#ff9a1a', true, rand() < 0.7 ? '#e9e9e4' : '#151515');
        else if (k === 'tv') person(x, z, ry, '#1d2b4a', false, null);
        else if (k === 'ballkid') person(x, z, ry, '#E8B64C', false, null);
        else if (k === 'sub' || k === 'coach') person(x, z, ry, '#1f2a44', false, null);
        else person(x, z, ry, k === 'steward' ? '#ff7a1a' : k === 'medic' ? '#E5484D' : '#111111', false, null);
      }

      // ---- build the merged static meshes (a handful of draw calls for the whole bowl) ----
      const seatTex = canvasTex(64, 64, (ctx, w, h) => {
        ctx.fillStyle = '#3c4250'; ctx.fillRect(0, 0, w, h);
        // seat pan, backrest with a highlight, shadow under the lip
        ctx.fillStyle = '#16346e'; rr(ctx, 8, 6, w - 16, h * 0.46, 6); ctx.fill();
        ctx.fillStyle = '#2756b0'; rr(ctx, 11, 8, w - 22, h * 0.14, 4); ctx.fill();
        ctx.fillStyle = '#10285a'; rr(ctx, 9, h * 0.56, w - 18, h * 0.26, 5); ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(9, h * 0.82, w - 18, 4);
        ctx.fillStyle = '#cfd3db'; ctx.fillRect(w / 2 - 6, h * 0.5, 12, 3); // seat number plate
      });
      seatTex.wrapS = THREE.RepeatWrapping; seatTex.anisotropy = 4;
      const std = (o, envK, wetEnv) => { const m = new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.85, metalness: 0 }, o)); m.userData.envK = envK || 1; m.userData.wetEnv = wetEnv || 0; return m; };
      const vipTex = canvasTex(256, 128, (ctx, w, h) => {
        ctx.fillStyle = '#0e1420'; ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 4; i++) {
          const gr = ctx.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#ffe2b0'); gr.addColorStop(1, '#a87a50');
          ctx.fillStyle = gr; ctx.fillRect(i * 64 + 4, 8, 56, h - 22);
          ctx.fillStyle = 'rgba(30,30,40,0.7)'; ctx.fillRect(i * 64 + 4 + 18, 30, 8, h - 44); ctx.fillRect(i * 64 + 34, 40, 10, h - 54);
        }
        ctx.fillStyle = '#c9ccd4'; ctx.fillRect(0, h - 12, w, 12);
      });
      vipTex.wrapS = THREE.RepeatWrapping;
      this.ledMat = new THREE.MeshBasicMaterial({ map: this.adTex, color: new THREE.Color(1.1, 1.1, 1.1), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      // LED life: a bright refresh band sweeping faster than the ads plus faint scanlines
      this.ledU = { value: 0 };
      this.ledMat.onBeforeCompile = (sh) => {
        sh.uniforms.uLedT = this.ledU;
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uLedT;')
          .replace('#include <tonemapping_fragment>', [
            'float band = exp(-pow((fract(vUv.x - uLedT * 0.09) - 0.5) * 5.0, 2.0));',
            'gl_FragColor.rgb *= 0.95 + 0.18 * band;',
            '#include <tonemapping_fragment>',
          ].join('\n'));
      };
      this.ledMat.customProgramCacheKey = () => 'rugby-led';
      this.lampMat = new THREE.MeshBasicMaterial({ map: canvasTex(256, 128, (ctx, w, h) => {
        ctx.fillStyle = '#14171d'; ctx.fillRect(0, 0, w, h);
        for (let y = 0; y < 5; y++) for (let x = 0; x < 9; x++) {
          const cx = 14 + x * 28.5, cy = 13 + y * 25.5;
          ctx.fillStyle = '#2a2f3a'; rr(ctx, cx - 12, cy - 11, 24, 22, 4); ctx.fill();
          const gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, 10);
          gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.65, '#eef2ff'); gr.addColorStop(1, '#5a6070');
          ctx.fillStyle = gr; rr(ctx, cx - 10, cy - 9, 20, 18, 3); ctx.fill();
        }
      }), fog: false });
      this.roofLampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 2, 1.9), side: THREE.DoubleSide });
      this.vipMat = new THREE.MeshBasicMaterial({ map: vipTex, color: new THREE.Color(1, 1, 1) });
      const mats = {
        mat: std({ vertexColors: true, roughness: 0.82 }, 0.6, 0.8),
        metal: std({ vertexColors: true, roughness: 0.45, metalness: 0.6 }, 0.9, 0.5),
        seats: std({ map: seatTex, vertexColors: true, roughness: 0.55 }, 0.6, 1),
        glass: new THREE.MeshStandardMaterial({ color: lin('#9fc4e8'), roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }),
        led: this.ledMat, lamp: this.lampMat, roofLamp: this.roofLampMat, vip: this.vipMat,
      };
      this.standMats = [mats.mat, mats.metal, mats.seats];
      for (const MM of [MAIN, NEAR_ROOF]) {
        for (const key of Object.keys(MM.parts)) {
          const geo = MM.geometry(key);
          if (!geo) continue;
          const mesh = new THREE.Mesh(geo, mats[key]);
          mesh.matrixAutoUpdate = false;
          if (key === 'mat' || key === 'metal') mesh.receiveShadow = true;
          if (MM === NEAR_ROOF) mesh.layers.set(3);
          S.add(mesh);
        }
      }
      this.camera.layers.enable(3);
      const pg = P.geometry('p');
      this.boxPeople = new THREE.Mesh(pg, mats.mat); this.boxPeople.matrixAutoUpdate = false; S.add(this.boxPeople);
      // fascia ribbons (roof edges, main-stand balcony): scrolling LED
      const fmat = new THREE.MeshBasicMaterial({ map: this.fasciaTex(), color: new THREE.Color(1.4, 1.4, 1.4) });
      this.fascia = null;
      for (const [len, h, m] of this.fasciaMs) { const f = new THREE.Mesh(new THREE.PlaneGeometry(len, h), fmat); f.applyMatrix4(m); S.add(f); this.fascia = this.fascia || f; }
      // big screens (score, names) and the try-flash board texture
      this.screenCanvas = makeCanvas(512, 240);
      this.screenTex = new THREE.CanvasTexture(this.screenCanvas); this.screenTex.encoding = THREE.sRGBEncoding; this.screenTex.anisotropy = 4;
      this.screenMat = new THREE.MeshBasicMaterial({ map: this.screenTex, color: new THREE.Color(1.5, 1.5, 1.5) });
      for (const m of this.screens) { const s = new THREE.Mesh(new THREE.PlaneGeometry(14.4, 6.6), this.screenMat); s.applyMatrix4(m); S.add(s); }
      this.screenKey = '';

      // ---- crowd: instanced textured cards (one draw call), animated in the vertex shader ----
      this.crowdSpots = spots;
      this.buildCrowd(spots, rand);
      // ---- pitch-side people rendered from the athlete model, baked once into one static mesh ----
      // (deferred to the first drawn game when the mask decodes before kick-off, so ball kids can wear club colours)
      if (R.Athlete && R.Athlete.available()) {
        Promise.all([R.Athlete.ready(), R.Athlete.lod()]).then(() => {
          try { if (this.game || this.people) this.bakePeople(); else this.peopleWanted = true; }
          catch (e) { console.warn('pitch-side people failed', e); }
        }).catch(() => {});
      }
    }

    // the athlete mask decoded on the GPU (a 2D canvas would premultiply the alpha channel and wipe the region codes)
    maskPixelsGL() {
      const img = R.Athlete.isReady() && R.Athlete.maskTexture && R.Athlete.maskTexture();
      if (!img || !img.image) return null;
      const w = img.image.width, h = img.image.height;
      const rt = new THREE.WebGLRenderTarget(w, h, { format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
      const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
        uniforms: { t: { value: img } }, depthTest: false, depthWrite: false,
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: 'uniform sampler2D t; varying vec2 vUv; void main() { vec4 c = texture2D(t, vUv); gl_FragColor = vec4(c.r, c.g, c.a, 1.0); }',
      }));
      q.frustumCulled = false;
      const sc = new THREE.Scene(); sc.add(q);
      const gl = this.gl, prevRT = gl.getRenderTarget(), prevTM = gl.toneMapping, prevEnc = gl.outputEncoding;
      gl.toneMapping = THREE.NoToneMapping;
      gl.setRenderTarget(rt); gl.render(sc, this.camera);
      const data = new Uint8Array(w * h * 4);
      gl.readRenderTargetPixels(rt, 0, 0, w, h, data);
      gl.setRenderTarget(prevRT); gl.toneMapping = prevTM; gl.outputEncoding = prevEnc;
      rt.dispose(); q.geometry.dispose(); q.material.dispose();
      // rows come bottom-up, which matches texture v (flipY) directly
      return { w, h, data, glRows: true };
    }

    // Pitch-side people (photographers, TV crews, ball kids, subs, coaches, stewards) posed from the athlete model's
    // mocap and skinned once on the CPU into one static, vertex-coloured mesh (light LOD geometry, ~4k vertices each).
    bakePeople() {
      const A = R.Athlete, mp = this.maskPixelsGL(), geo = A.geometry(true);
      if (!mp || !geo || !this.staff) return;
      const rig = A.create();
      A.setLod(rig, true);
      const rand = rng(777), n = geo.attributes.position.count;
      const P0 = geo.attributes.position.array, N0 = geo.attributes.normal.array, UV = geo.attributes.uv.array, EX = geo.attributes.extra.array;
      const SI = geo.attributes.skinIndex.array, SW = geo.attributes.skinWeight.array, MO = geo.morphAttributes.position.map((a) => a.array);
      const IDX = geo.index.array;
      // per-vertex region from the mask: kind 0 -> R channel / 32 (0 skin, 1 shirt, 2 shorts, 3 socks, 4 boot, 5 sole, 6 trim, 7 lips)
      const reg = new Uint8Array(n), brow = new Uint8Array(n), scalp = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const px = Math.min(mp.w - 1, Math.floor(UV[i * 2] * mp.w)), py = Math.min(mp.h - 1, Math.floor(UV[i * 2 + 1] * mp.h));
        const o = (py * mp.w + px) * 4;
        reg[i] = mp.data[o] >> 5; brow[i] = mp.data[o + 1]; scalp[i] = mp.data[o + 2];
      }
      const ROLE = {
        photo: { clip: 'Crouch_Idle_Loop', t: 0.6, up: 'Pistol_Aim_Neutral', top: ['#ff7a1a', '#ff8c2a'], legs: '#1c1f26', cap: 0.3, heavy: -0.15 },
        tv: { clip: 'Idle_Loop', t: 0.4, up: 'Pistol_Idle_Loop', top: ['#111A2E', '#1d2b4a'], legs: '#15171c', cap: 0.5, heavy: 0 },
        ballkid: { clip: 'Idle_Loop', t: 1.2, top: ['#E8B64C'], legs: '#111A2E', cap: 0, heavy: -0.2 },
        sub: { clip: 'Sitting_Idle_Loop', t: 0.5, top: ['#111A2E', '#1a2440'], legs: '#0d1220', cap: 0, trim: '#E8B64C', heavy: 0.3 },
        coach: { clip: 'Idle_Talking_Loop', t: 0.8, top: ['#0A0E1A', '#1a2236'], legs: '#0A0E1A', cap: 0.25, heavy: 0.25 },
        official: { clip: 'Idle_Loop', t: 2.0, top: ['#E8B64C'], legs: '#0A0E1A', cap: 0, heavy: 0 },
        steward: { clip: 'Idle_Loop', t: 0.2, top: ['#ff7a1a'], legs: '#1c1f26', cap: 0.4, heavy: 0.1 },
        medic: { clip: 'Idle_Loop', t: 1.6, top: ['#E5484D'], legs: '#111A2E', cap: 0.15, heavy: 0.15 },
      };
      // the first game drawn dresses the club people: ball kids and sub tracksuits wear club colours
      const g0 = this.game, kits = g0 && g0.teamDefs ? [kitOf(g0, 0), kitOf(g0, 1)] : null;
      const NATS = ['FRA', 'FRA', 'FRA', 'ENG', 'NZL', 'FIJ', 'RSA', 'ARG', 'JPN', 'IRL'];
      const total = this.staff.length;
      const pos = new Float32Array(total * n * 3), nrm = new Float32Array(total * n * 3), col = new Float32Array(total * n * 3);
      const local = []; // per person: its triangle list (local vertex ids)
      const props = new Merger();
      const c = new THREE.Color(), cs = {}, L = (css) => (cs[css] || (cs[css] = lin(css)));
      const place = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), pv = new THREE.Vector3();
      const m = new Float32Array(16), bm = rig.mesh.bindMatrix.elements;
      const hl = new THREE.Vector3(), hr = new THREE.Vector3();
      this.staff.forEach((s, k) => {
        const [kind, x, z, ry] = s, role = ROLE[kind] || ROLE.coach;
        const look = A.lookFor({ name: 'Staff ' + k * 13 + kind, nat: NATS[(rand() * NATS.length) | 0], pos: kind === 'sub' ? (rand() < 0.5 ? 'FL' : 'CE') : 'CE' });
        const hat = rand() < role.cap;
        look.style = hat ? 'cap' : look.style === 'cap' ? 'short' : look.style;
        if (kind === 'ballkid') look.height = 0.86;
        rig.setLook(look);
        // builds vary by role (burly subs and coaches, slight ball kids) and a little per person
        const mj = rig.mesh.morphTargetInfluences;
        mj[2] = clamp(mj[2] + (role.heavy || 0) + (rand() - 0.5) * 0.3, 0, 1);
        rig.play(role.clip, { loop: true, fade: 0.0001, at: role.t + rand() * 0.5 });
        if (role.up) rig.layer(role.up, 1); else rig.layer(null);
        for (let i = 0; i < 4; i++) { rig.locomote(0, 0.05); rig.update(0.05); }
        rig.group.updateMatrixWorld(true);
        rig.mesh.skeleton.update();
        const BM = rig.mesh.skeleton.boneMatrices, MI = rig.mesh.morphTargetInfluences;
        // a stable look, the role's clothing (ball kids and subs in club colours when the teams are known)
        const home = s[4] === 78 ? 1 : 0;
        const topCss = kind === 'ballkid' ? (kits ? (k % 2 ? kits[home].main : kits[1 - home].main) : role.top[0]) : role.top[(rand() * role.top.length) | 0];
        const skin = L(look.skin), hair = L(look.hair), top = L(topCss), legs = L(role.legs);
        const trim = L(kind === 'sub' && kits ? kits[home].main : (role.trim || role.top[0]));
        const capCol = L(kind === 'steward' ? '#ff8c2a' : kind === 'medic' ? '#F4EFE6' : kind === 'photo' ? '#15171c' : '#111A2E');
        const sh = look.style, hairOn = sh === 'short' || sh === 'medium' || sh === 'afro';
        const buzz = sh !== 'bald';
        const kk = (kind === 'ballkid' ? 1.0 : 1.1);
        place.compose(sc.set(x, 0, z), q.setFromEuler(e.set(0, ry + Math.PI / 2, 0)), sc.clone().setScalar(kk));
        const pe = place.elements, base = k * n;
        for (let i = 0; i < n; i++) {
          // morphs (relative), bind matrix, then the blend of up to four bones
          let px = P0[i * 3], py = P0[i * 3 + 1], pz = P0[i * 3 + 2];
          for (let t = 0; t < 3; t++) { const w = MI[t]; if (w) { px += MO[t][i * 3] * w; py += MO[t][i * 3 + 1] * w; pz += MO[t][i * 3 + 2] * w; } }
          const bx = bm[0] * px + bm[4] * py + bm[8] * pz + bm[12], by = bm[1] * px + bm[5] * py + bm[9] * pz + bm[13], bz = bm[2] * px + bm[6] * py + bm[10] * pz + bm[14];
          m.fill(0);
          for (let j = 0; j < 4; j++) {
            const w = SW[i * 4 + j]; if (!w) continue;
            const o = SI[i * 4 + j] * 16;
            for (let r = 0; r < 16; r++) m[r] += BM[o + r] * w;
          }
          const wx = m[0] * bx + m[4] * by + m[8] * bz + m[12], wy = m[1] * bx + m[5] * by + m[9] * bz + m[13], wz = m[2] * bx + m[6] * by + m[10] * bz + m[14];
          const nx0 = N0[i * 3], ny0 = N0[i * 3 + 1], nz0 = N0[i * 3 + 2];
          const nx = m[0] * nx0 + m[4] * ny0 + m[8] * nz0, ny = m[1] * nx0 + m[5] * ny0 + m[9] * nz0, nz = m[2] * nx0 + m[6] * ny0 + m[10] * nz0;
          const o3 = (base + i) * 3;
          pos[o3] = pe[0] * wx + pe[4] * wy + pe[8] * wz + pe[12]; pos[o3 + 1] = pe[1] * wx + pe[5] * wy + pe[9] * wz + pe[13]; pos[o3 + 2] = pe[2] * wx + pe[6] * wy + pe[10] * wz + pe[14];
          const qx = pe[0] * nx + pe[4] * ny + pe[8] * nz, qy = pe[1] * nx + pe[5] * ny + pe[9] * nz, qz = pe[2] * nx + pe[6] * ny + pe[10] * nz;
          const ql = Math.hypot(qx, qy, qz) || 1;
          nrm[o3] = qx / ql; nrm[o3 + 1] = qy / ql; nrm[o3 + 2] = qz / ql;
          // colour
          const kd = Math.round(EX[i * 3 + 1]);
          if (kd === 0) {
            const r = reg[i];
            c.copy(r === 1 ? top : r === 2 || r === 3 ? legs : r === 4 || r === 5 ? L('#16171b') : r === 6 ? trim : skin);
            if (r === 7) c.multiplyScalar(0.75);
            if (r === 0 && brow[i] > 120) c.lerp(hair, 0.7);
            if (r === 0 && buzz && !hat && scalp[i] > 120) c.lerp(hair, 0.85);
          } else if (kd === 1) c.set(0x1a1310);
          else if (kd === 2) c.copy(hair);
          else if (kd === 3) c.copy(capCol);
          else c.copy(L('#16171b'));
          c.multiplyScalar(0.35 + 0.65 * EX[i * 3 + 2]);
          col[o3] = c.r; col[o3 + 1] = c.g; col[o3 + 2] = c.b;
        }
        const li = [];
        for (let t = 0; t < IDX.length; t += 3) {
          const a = IDX[t], b = IDX[t + 1], d = IDX[t + 2];
          const pa = Math.round(EX[a * 3]);
          if (pa === 1 && !hairOn) continue;
          if (pa === 4 && !hat) continue;
          li.push(a, b, d);
        }
        local.push({ li, chunk: z < 0 ? 0 : z > 70 ? 1 : x < 60 ? 2 : 3 });
        // props: stills cameras in the hands, bibs read from the colour
        if (kind === 'photo') {
          rig.bone.hand_L.getWorldPosition(hl); rig.bone.hand_R.getWorldPosition(hr);
          pv.copy(hl).add(hr).multiplyScalar(0.5).applyMatrix4(place);
          const cm = new THREE.Matrix4().compose(pv, q.setFromEuler(e.set(0, ry, 0)), sc.set(1, 1, 1));
          props.add('p', new THREE.BoxGeometry(0.16, 0.13, 0.13), cm, '#111111');
          props.add('p', new THREE.CylinderGeometry(0.05, 0.06, rand() < 0.5 ? 0.45 : 0.25, 8).rotateZ(Math.PI / 2).translate(0.25, 0, 0), cm, rand() < 0.6 ? '#e9e9e4' : '#151515');
        }
        if (kind === 'medic') {
          // kit bag on the ground beside them, crimson with an ivory cross
          const bm = new THREE.Matrix4().compose(pv.set(x + Math.cos(ry) * 0.62, 0.13, z - Math.sin(ry) * 0.62), q.setFromEuler(e.set(0, ry, 0)), sc.set(1, 1, 1));
          props.add('p', new THREE.BoxGeometry(0.36, 0.26, 0.24), bm, '#E5484D');
          props.add('p', new THREE.BoxGeometry(0.2, 0.05, 0.05), bm.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.14, 0)), '#F4EFE6');
          props.add('p', new THREE.BoxGeometry(0.05, 0.05, 0.2), bm.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.14, 0)), '#F4EFE6');
        }
      });
      rig.mixer.stopAllAction();
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0 });
      mat.userData.envK = 0.6;
      mat.envMapIntensity = 0.6 * (this.envIntensity || 1);
      // four meshes (far / near touchline, each dead-ball end) so the camera and the shadow pass can cull them
      this.people = [];
      for (let ch = 0; ch < 4; ch++) {
        const who = local.map((l, k) => [l, k]).filter(([l]) => l.chunk === ch);
        if (!who.length) continue;
        const P = new Float32Array(who.length * n * 3), N2 = new Float32Array(who.length * n * 3), C = new Float32Array(who.length * n * 3), ix = [];
        who.forEach(([l, k], j) => {
          P.set(pos.subarray(k * n * 3, (k + 1) * n * 3), j * n * 3); N2.set(nrm.subarray(k * n * 3, (k + 1) * n * 3), j * n * 3); C.set(col.subarray(k * n * 3, (k + 1) * n * 3), j * n * 3);
          for (const v of l.li) ix.push(j * n + v);
        });
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(P, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(N2, 3));
        g.setAttribute('color', new THREE.BufferAttribute(C, 3));
        g.setIndex(new THREE.BufferAttribute(new Uint32Array(ix), 1));
        g.computeBoundingSphere(); g.computeBoundingBox();
        const mesh = new THREE.Mesh(g, mat);
        mesh.castShadow = this.quality !== 'low'; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
        this.scene.add(mesh); this.people.push(mesh);
      }
      const pg = props.geometry('p');
      if (pg) { const pm = new THREE.Mesh(pg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.3 })); pm.matrixAutoUpdate = false; this.scene.add(pm); }
      if (this.boxPeople) this.boxPeople.visible = false;
    }

    // people atlas: 8 cells (4 calm poses + the same 4 cheering). Channels are masks: R shirt, G skin, B hair, black = trousers/shadow
    crowdAtlas() {
      return canvasTex(1024, 256, (ctx) => {
        const cell = (i, up) => {
          ctx.save(); ctx.translate(i * 128 + 64, 0);
          const v = i % 4;
          const shirt = '#ff0000', skin = '#00ff00', hair = '#0000ff', dark = '#000000';
          // legs / lap
          ctx.fillStyle = dark; rr(ctx, -30, 168, 60, 60, 12); ctx.fill();
          // torso
          ctx.fillStyle = shirt; rr(ctx, -34 - (v === 2 ? 4 : 0), 92, 68 + (v === 2 ? 8 : 0), 92, 22); ctx.fill();
          if (v === 1) { ctx.fillStyle = dark; ctx.fillRect(-34, 140, 68, 10); }
          if (v === 3) { ctx.fillStyle = hair; ctx.globalAlpha = 0.6; ctx.fillRect(-6, 96, 12, 80); ctx.globalAlpha = 1; } // scarf
          // arms
          ctx.strokeStyle = shirt; ctx.lineWidth = 18; ctx.lineCap = 'round';
          const arm = (s, ax, ay) => { ctx.beginPath(); ctx.moveTo(s * 28, 104); ctx.lineTo(ax, ay); ctx.stroke(); ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(ax, ay, 9, 0, Math.PI * 2); ctx.fill(); };
          if (up) {
            if (v === 0) { arm(-1, -46, 18); arm(1, 46, 18); }
            else if (v === 1) { arm(-1, -20, 16); arm(1, 22, 14); ctx.fillStyle = shirt; ctx.fillRect(-28, 4, 56, 14); }
            else if (v === 2) { arm(-1, -50, 40); arm(1, 30, 12); }
            else { arm(-1, -40, 26); arm(1, 40, 26); ctx.fillStyle = hair; ctx.fillRect(-44, 18, 88, 12); }
          } else {
            if (v === 0) { arm(-1, -34, 168); arm(1, 34, 168); }
            else if (v === 1) { arm(-1, -14, 150); arm(1, 14, 150); }
            else if (v === 2) { arm(-1, -40, 160); arm(1, 26, 70); }
            else { arm(-1, -30, 166); arm(1, 30, 166); }
          }
          // neck, head, hair
          ctx.fillStyle = skin; ctx.fillRect(-9, 76, 18, 20);
          ctx.beginPath(); ctx.ellipse(0, 58, 21, 25, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = hair;
          if (v === 1) { ctx.beginPath(); ctx.ellipse(0, 44, 24, 14, 0, Math.PI, 0); ctx.fill(); ctx.fillRect(-26, 42, 52, 6); } // cap
          else if (v === 2) { ctx.beginPath(); ctx.ellipse(0, 52, 23, 27, 0, Math.PI * 1.05, Math.PI * 1.95); ctx.fill(); ctx.fillRect(-22, 50, 8, 30); ctx.fillRect(14, 50, 8, 30); }
          else { ctx.beginPath(); ctx.ellipse(0, 50, 22, 22, 0, Math.PI, 0); ctx.fill(); }
          ctx.restore();
        };
        for (let i = 0; i < 4; i++) { cell(i, false); cell(i + 4, true); }
      }, true);
    }

    // people atlas rendered from the realistic athlete model: 8 cells (4 seated + 4 standing/cheering).
    // Channels hold shaded masks (R shirt, G skin, B hair + trousers), alpha = coverage; the crowd shader colours them per person.
    crowdAtlas3D() {
      const A = R.Athlete;
      if (!A || !A.available()) return null;
      const gl = this.gl, W = 1024, H = 256, CW = 128;
      const rts = [0, 1, 2].map(() => new THREE.WebGLRenderTarget(W, H, { format: THREE.RGBAFormat }));
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xffffff, 0x555555, 0.7));
      const key = new THREE.DirectionalLight(0xffffff, 1.25); key.position.set(0.8, 2.2, 2.4); scene.add(key);
      const cam = new THREE.OrthographicCamera(-0.55, 0.55, 2.0, -0.2, 0.1, 20);
      cam.position.set(0, 0, 6); cam.lookAt(0, 0, 0);
      const rig = A.create();
      scene.add(rig.group);
      const cells = [
        ['Sitting_Idle_Loop', 0.3, 'short'], ['Sitting_Talking_Loop', 0.9, 'medium'], ['Sitting_Idle_Loop', 1.1, 'bald'], ['Sitting_Talking_Loop', 2.2, 'afro'],
        ['Jump_Loop', 0.6, 'short'], ['Dance_Loop', 0.35, 'medium'], ['Idle_Torch_Loop', 0.6, 'buzz'], ['Jump_Loop', 1.6, 'afro'],
      ];
      const sc = rig.shirtCanvas.getContext('2d');
      const prevTM = gl.toneMapping, prevRT = gl.getRenderTarget(), prevClear = gl.getClearAlpha(), prevAuto = gl.autoClear;
      const prevCol = new THREE.Color(); gl.getClearColor(prevCol);
      gl.toneMapping = THREE.NoToneMapping;
      gl.setClearColor(0x000000, 0);
      const W1 = '#ffffff', B0 = '#000000';
      const passKits = [
        { shirt: W1, skin: B0, hair: B0, shorts: B0, trim: W1 },
        { shirt: B0, skin: W1, hair: B0, shorts: B0, trim: B0 },
        { shirt: B0, skin: B0, hair: W1, shorts: W1, trim: B0 },
      ];
      gl.autoClear = false;
      rts.forEach((rt) => { gl.setRenderTarget(rt); gl.clear(true, true, true); });
      cells.forEach(([clip, t, style], i) => {
        const look = A.lookFor({ name: 'Fan' + i * 7, nat: 'FRA' });
        look.style = style; look.beard = i % 3 === 0 ? 'stubble' : 'clean'; look.height = 1; look.heavy = (i % 4) * 0.25;
        rig.setLook(look);
        rig.play(clip, { loop: true, fade: 0.0001, at: t });
        for (let k = 0; k < 3; k++) { rig.locomote(0, 0.05); rig.update(0.05); }
        rig.over.a.time = t; rig.update(0);
        passKits.forEach((pk, pi) => {
          sc.fillStyle = pk.shirt; sc.fillRect(0, 0, 512, 512); rig.shirtTex.needsUpdate = true;
          rig.setKit({ shorts: pk.shorts, socks: pk.shorts, stripe: pk.trim, boot: B0, sole: B0 });
          setLin(rig.U.uSkin.value, pk.skin); setLin(rig.U.uHair.value, pk.hair);
          const rt = rts[pi];
          rt.viewport.set(i * CW, 0, CW, H); rt.scissor.set(i * CW, 0, CW, H); rt.scissorTest = true;
          gl.setRenderTarget(rt);
          gl.render(scene, cam);
        });
      });
      // combine the three passes into one RGBA atlas (mipmapped)
      const atlas = new THREE.WebGLRenderTarget(W, H, { format: THREE.RGBAFormat, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true });
      const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
        uniforms: { a: { value: rts[0].texture }, b: { value: rts[1].texture }, c: { value: rts[2].texture } },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: 'uniform sampler2D a, b, c; varying vec2 vUv; void main() { vec4 x = texture2D(a, vUv), y = texture2D(b, vUv), z = texture2D(c, vUv); gl_FragColor = vec4(x.r, y.r, z.r, max(x.a, max(y.a, z.a))); }',
        depthTest: false, depthWrite: false,
      }));
      q.frustumCulled = false;
      const qs = new THREE.Scene(); qs.add(q);
      gl.setRenderTarget(atlas); gl.clear(true, true, true); gl.render(qs, cam);
      gl.toneMapping = prevTM; gl.autoClear = prevAuto; gl.setClearColor(prevCol, prevClear); gl.setRenderTarget(prevRT);
      rts.forEach((rt) => rt.dispose()); q.geometry.dispose(); q.material.dispose();
      rig.mixer.stopAllAction();
      this.crowd3D = true; this.crowdRT = atlas;
      return atlas.texture;
    }

    buildCrowd(spots, rand) {
      // shuffle once (seeded) so any prefix of the instances is an even sample of the stands (quality 'low' draws ~45 %)
      for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = spots[i]; spots[i] = spots[j]; spots[j] = t; }
      const n = this.crowdN = spots.length;
      // drawn cartoon atlas first; swapped for people rendered from the athlete model once its textures are in
      const atlas = null;
      const geo = new THREE.PlaneGeometry(0.72, 1.44); geo.translate(0, 0.62, 0);
      const seed = new Float32Array(n);
      const mesh = new THREE.InstancedMesh(geo, null, n);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.18, 0, 0));
      spots.forEach((s, i) => {
        const k = 0.9 + rand() * 0.2;
        q.setFromRotationMatrix(s.rot).multiply(tilt);
        m4.compose(s.p, q, sc.set(k * (0.9 + rand() * 0.2), k, k));
        mesh.setMatrixAt(i, m4);
        mesh.setColorAt(i, new THREE.Color(1, 1, 1));
        seed[i] = rand();
      });
      geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 1));
      this.crowdU = {
        uT: { value: 0 }, uE: { value: 0.1 }, uWave: { value: 99 }, uAtlas: { value: atlas || this.crowdAtlas() }, uReal: { value: atlas ? 1 : 0 }, uLight: { value: new THREE.Color(1, 1, 1) },
        uSkinA: { value: lin('#f1c9a5') }, uSkinB: { value: lin('#5a3522') },
        // excitement is local: uHot/uHotE light up the rows near where the try was scored, uPocket/uPocketE the travelling support's section
        uHot: { value: 0 }, uHotE: { value: 0 }, uPocket: { value: 0 }, uPocketE: { value: 0 },
      };
      mesh.material = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]), fog: true,
        vertexShader: [
          'attribute float aSeed; uniform float uT, uE, uWave, uHot, uHotE, uPocket, uPocketE; varying vec2 vUv; varying vec3 vShirt; varying float vSeed, vCell, vShade;',
          '#include <fog_pars_vertex>',
          'void main() {',
          '  vUv = uv; vSeed = aSeed;',
          '  #ifdef USE_INSTANCING_COLOR', '  vShirt = instanceColor;', '  #else', '  vShirt = vec3(1.0);', '  #endif',
          '  vec2 ip = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz;',
          '  float ang = atan(ip.x - 60.0, ip.y - 35.0);',
          // the Mexican wave: a standing band sweeping round the bowl for a few seconds after a try
          '  float waveUp = 0.0;',
          '  if (uWave < 7.0) {',
          '    float front = mod(uWave * 1.15, 6.2831853) - 3.14159265;',
          '    float dd = abs(ang - front); dd = min(dd, 6.2831853 - dd);',
          '    waveUp = (1.0 - smoothstep(0.12, 0.55, dd)) * max(0.0, 1.0 - uWave / 7.0);',
          '  }',
          // excitement is local: the rows near the try jump hardest; when the away side scores only their pocket is up and the bowl stays seated
          '  float dh = abs(ang - uHot); dh = min(dh, 6.2831853 - dh);',
          '  float dp = abs(ang - uPocket); dp = min(dp, 6.2831853 - dp);',
          '  float e = max(max(uE, uHotE * (1.0 - smoothstep(0.35, 1.1, dh))), uPocketE * (1.0 - smoothstep(0.2, 0.48, dp)));',
          '  float up = max(step(fract(aSeed * 7.13), e * 1.15 - 0.05), waveUp);',
          '  vCell = floor(fract(aSeed * 3.71) * 4.0) + up * 4.0;',
          '  vec3 p = position; float ph = aSeed * 40.0;',
          '  p.y += max(0.0, sin(uT * (7.0 + aSeed * 3.0) + ph)) * e * 0.32 * up + sin(uT * 1.3 + ph) * (0.008 + 0.02 * e) + waveUp * 0.3;',
          '  p.x += sin(uT * 0.8 + ph) * (0.02 + 0.03 * e);',
          '  vShade = 0.85 + 0.3 * fract(aSeed * 17.3);',
          '  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0);',
          '  gl_Position = projectionMatrix * mvPosition;',
          '  #include <fog_vertex>',
          '}',
        ].join('\n'),
        fragmentShader: [
          'uniform sampler2D uAtlas; uniform vec3 uLight, uSkinA, uSkinB; uniform float uReal; varying vec2 vUv; varying vec3 vShirt; varying float vSeed, vCell, vShade;',
          '#include <fog_pars_fragment>',
          'void main() {',
          '  vec4 m = texture2D(uAtlas, vec2((vUv.x + vCell) / 8.0, vUv.y));',
          '  if (m.a < 0.5) discard;',
          '  vec3 skin = mix(uSkinA, uSkinB, pow(fract(vSeed * 13.7), 1.6));',
          '  vec3 hair = mix(vec3(0.012, 0.009, 0.006), vec3(0.2, 0.12, 0.05), fract(vSeed * 5.3) * fract(vSeed * 2.9));',
          '  vec3 col = vShirt * m.r + skin * m.g + hair * m.b + vec3(0.02, 0.022, 0.03) * max(0.0, 1.0 - m.r - m.g - m.b);',
          '  if (uReal > 0.5) col = vShirt * m.r + skin * m.g * 1.15 + hair * m.b * 1.6;',
          '  col *= uLight * vShade * mix(0.6 + 0.5 * vUv.y, 0.9 + 0.15 * vUv.y, uReal);',
          '  gl_FragColor = vec4(col, 1.0);',
          '  #include <tonemapping_fragment>',
          '  #include <encodings_fragment>',
          '  #include <fog_fragment>',
          '}',
        ].join('\n'),
      });
      Object.assign(mesh.material.uniforms, this.crowdU);
      mesh.frustumCulled = false;
      if (R.Athlete && R.Athlete.available()) {
        R.Athlete.ready().then(() => {
          let tex = null;
          try { tex = this.crowdAtlas3D(); } catch (e) { console.warn('3D crowd atlas failed', e); }
          if (!tex) return;
          // a 3D cell covers 1.1 x 2.2 m with the feet 0.2 m above its bottom edge; drawn at ~85 % scale
          // (grounded: the captured feet land ~0.01 m above the seat tread, not sunk into it)
          const g2 = new THREE.PlaneGeometry(0.93, 1.86); g2.translate(0, 0.93 - 0.17, 0);
          g2.setAttribute('aSeed', geo.getAttribute('aSeed'));
          mesh.geometry = g2; geo.dispose();
          this.crowdU.uAtlas.value = tex; this.crowdU.uReal.value = 1;
        }).catch(() => {});
      }
      this.scene.add(mesh);
      this.crowd = mesh; this.crowdSeed = seed;
      // flags waved in the crowd (team colours, set with the kits)
      const fn = 46, fgeo = new THREE.PlaneGeometry(1.5, 1.0, 8, 1); fgeo.translate(0.75, 0, 0);
      const flags = new THREE.InstancedMesh(fgeo, null, fn), fseed = new Float32Array(fn);
      for (let i = 0; i < fn; i++) {
        const s = spots[(rand() * spots.length) | 0];
        q.setFromRotationMatrix(s.rot);
        m4.compose(s.p.clone().add(new THREE.Vector3(0, 2.0, 0)), q, sc.set(1, 1, 1));
        flags.setMatrixAt(i, m4); flags.setColorAt(i, new THREE.Color(1, 1, 1)); fseed[i] = rand();
      }
      fgeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(fseed, 1));
      flags.material = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]), fog: true, side: THREE.DoubleSide,
        vertexShader: [
          'attribute float aSeed; uniform float uT, uE, uPocket, uPocketE; varying vec2 vUv; varying vec3 vCol; varying float vS;',
          '#include <fog_pars_vertex>',
          'void main() {',
          '  vUv = uv; vS = aSeed;',
          '  #ifdef USE_INSTANCING_COLOR', '  vCol = instanceColor;', '  #else', '  vCol = vec3(1.0);', '  #endif',
          // the travelling support's flags keep waving when only their pocket is up
          '  vec2 ip = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz;',
          '  float dp = abs(atan(ip.x - 60.0, ip.y - 35.0) - uPocket); dp = min(dp, 6.2831853 - dp);',
          '  float e = max(uE, uPocketE * (1.0 - smoothstep(0.2, 0.48, dp)));',
          '  vec3 p = position; float t = uT * (3.0 + e * 4.0) + aSeed * 20.0;',
          '  float sw = sin(t * 0.5) * (0.5 + e * 0.5);',
          '  p = vec3(p.x * cos(sw), p.y + p.x * sin(sw) * 0.4, p.z + p.x * sin(sw));',
          '  p.z += sin(uv.x * 5.0 - t * 2.0) * 0.18 * uv.x;',
          '  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0);',
          '  gl_Position = projectionMatrix * mvPosition;',
          '  #include <fog_vertex>',
          '}',
        ].join('\n'),
        fragmentShader: [
          'uniform vec3 uLight, uCol2; varying vec2 vUv; varying vec3 vCol; varying float vS;',
          '#include <fog_pars_fragment>',
          'void main() {',
          '  float band = step(0.36, vUv.y) * step(vUv.y, 0.64);',
          '  vec3 col = mix(vCol, uCol2, band * step(0.4, fract(vS * 9.1)));',
          '  col *= uLight * (0.75 + 0.25 * sin(vUv.x * 5.0 + vS * 20.0));',
          '  gl_FragColor = vec4(col, 1.0);',
          '  #include <tonemapping_fragment>',
          '  #include <encodings_fragment>',
          '  #include <fog_fragment>',
          '}',
        ].join('\n'),
      });
      this.flagCol2 = { value: new THREE.Color(1, 1, 1) };
      Object.assign(flags.material.uniforms, { uT: this.crowdU.uT, uE: this.crowdU.uE, uLight: this.crowdU.uLight, uCol2: this.flagCol2, uPocket: this.crowdU.uPocket, uPocketE: this.crowdU.uPocketE });
      flags.frustumCulled = false;
      this.scene.add(flags);
      this.flags = flags;
      // a pole for each flag
      const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.02, 0.02, 2.4, 4).translate(0, 1.0, 0), new THREE.MeshBasicMaterial({ color: lin('#222222') }), fn);
      for (let i = 0; i < fn; i++) { flags.getMatrixAt(i, m4); m4.multiply(new THREE.Matrix4().makeTranslation(0, -1.0, 0)); poles.setMatrixAt(i, m4); }
      poles.frustumCulled = false;
      this.scene.add(poles);
      this.flagN = fn; this.flagPoles = poles;
    }

    // crowd and flags wear the two teams' colours (home end louder), over brand-safe neutrals
    colorCrowd(g) {
      const rand = rng(99), c = new THREE.Color(), WHITE = lin('#ffffff'), BLACK = lin('#0a0c12');
      const k0 = kitOf(g, 0), k1 = kitOf(g, 1);
      // neutrals stay in the brand world: ivory, ink, cobalt, gold, crimson, greys
      const neutral = ['#F4EFE6', '#1d1d24', '#3B6CFF', '#8c8c99', '#E5484D', '#E8B64C', '#ffffff', '#2a3550', '#5aa1ff', '#111A2E'];
      const side = (k) => [k.main, k.main, k.stripe, shade(k.main, 0.72), k.dark, k.main];
      const home = side(k0), away = side(k1);
      for (let i = 0; i < this.crowdN; i++) {
        const r = rand();
        const list = r < 0.44 ? home : r < 0.7 ? away : neutral;
        setLin(c, list[(rand() * list.length) | 0]);
        // tonal jitter: the same club colour, a different garment in the wash
        c.lerp(rand() < 0.5 ? WHITE : BLACK, rand() * 0.22);
        this.crowd.setColorAt(i, c);
      }
      this.crowd.instanceColor.needsUpdate = true;
      for (let i = 0; i < this.flagN; i++) this.flags.setColorAt(i, setLin(c, i % 3 === 2 ? k1.main : k0.main));
      this.flags.instanceColor.needsUpdate = true;
      setLin(this.flagCol2.value, '#ffffff');
    }

    drawAds() {
      const BR = "'Unbounded', " + DISPLAY;
      // house brands in the palette: ink navy, champagne gold, crimson, ivory, cobalt
      const ads = [
        ['SEVENS', '#0A0E1A', '#E8B64C', 'mark'], ['3ÈME MI-TEMPS', '#E5484D', '#F4EFE6', ''], ['OFFLOAD', '#F4EFE6', '#0A0E1A', ''], ['COBALT BANK', '#3B6CFF', '#F4EFE6', ''],
        ['SEVENS', '#E8B64C', '#0A0E1A', 'mark'], ['GAINLINE', '#111A2E', '#F5D58A', ''], ['TRY TIME', '#E5484D', '#0A0E1A', ''], ['SIDESTEP', '#F4EFE6', '#3B6CFF', ''],
      ];
      const draw = (ctx, w, h) => {
        const seg = w / ads.length;
        ads.forEach(([t, bg, fg, kind], i) => {
          const x0 = i * seg;
          ctx.fillStyle = bg; ctx.fillRect(x0, 0, seg, h);
          ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fillRect(x0, 0, seg, h * 0.5);
          let tx = x0 + seg / 2;
          if (kind === 'mark') {
            // the ball-and-7 mark before the word
            const cx = x0 + seg * 0.22, cy = h / 2, r = h * 0.36;
            ctx.save(); ctx.translate(cx, cy); ctx.rotate(-36 * DEG);
            ctx.beginPath(); ctx.ellipse(0, 0, r * 1.35, r * 0.8, 0, 0, Math.PI * 2); ctx.fillStyle = fg; ctx.fill();
            ctx.restore();
            ctx.save(); ctx.translate(cx, cy); ctx.rotate(-36 * DEG); ctx.strokeStyle = bg; ctx.lineWidth = h * 0.05; ctx.beginPath(); ctx.ellipse(0, -r * 0.05, r * 1.1, r * 0.42, 0, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke(); ctx.restore(); // seam (new ball mark)
            tx = x0 + seg * 0.6;
          }
          ctx.fillStyle = fg; ctx.font = `900 ${Math.round(h * 0.46)}px ${BR}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.save(); ctx.translate(tx, h / 2 + 3); ctx.transform(1, 0, -0.14, 1, 0, 0); ctx.fillText(t, 0, 0, seg * (kind ? 0.62 : 0.86)); ctx.restore();
        });
      };
      if (!this.adTex) { this.adTex = canvasTex(4096, 128, draw); this.adTex.wrapS = THREE.RepeatWrapping; this.adTex.anisotropy = this.maxAniso; }
      else { const ctx = this.adTex.image.getContext('2d'); draw(ctx, 4096, 128); this.adTex.needsUpdate = true; }
    }

    // try celebration on the boards: the scoring team's colours flashing
    tryBoards(kit, name) {
      const key = kit.main + name + this.fontGen;
      if (this.tryAdKey === key) return;
      this.tryAdKey = key;
      const draw = (ctx, w, h) => {
        const seg = w / 8;
        for (let i = 0; i < 8; i++) {
          ctx.fillStyle = i % 2 ? kit.main : kit.stripe; ctx.fillRect(i * seg, 0, seg, h);
          ctx.fillStyle = i % 2 ? (luminance(kit.main) > 0.62 ? '#10141f' : '#ffffff') : kit.main;
          ctx.font = `400 96px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(i % 2 ? TX('TRY!') : String(name).toUpperCase(), i * seg + seg / 2, h / 2 + 5, seg - 20);
        }
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        
      };
      if (!this.tryAdTex) { this.tryAdTex = canvasTex(4096, 128, draw); this.tryAdTex.wrapS = THREE.RepeatWrapping; this.tryAdTex.anisotropy = this.maxAniso; }
      else { draw(this.tryAdTex.image.getContext('2d'), 4096, 128); this.tryAdTex.needsUpdate = true; }
    }

    drawScreen(g) {
      const key = `${g.teams[0].score}|${g.teams[1].score}|${g.teamDefs[0].id}|${g.teamDefs[1].id}|${g.half}|${this.fontGen}|${g.state === 'try'}`;
      if (key === this.screenKey) return;
      this.screenKey = key;
      const ctx = this.screenCanvas.getContext('2d'), w = 512, h = 240;
      const gr = ctx.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#0d1838'); gr.addColorStop(1, '#060b1c');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = GOLD; ctx.fillRect(0, 0, w, 34);
      ctx.fillStyle = '#0A0E1A'; ctx.font = `400 30px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(g.state === 'try' ? (TX('TRY!') === 'TRY!' ? 'T R Y !' : 'E S S A I !') : TX('RUGBY SEVENS ARENA'), w / 2, 19);
      for (const t of [0, 1]) {
        const k = kitOf(g, t), x = t === 0 ? 0 : w / 2;
        ctx.fillStyle = k.main; ctx.fillRect(x + 20, 58, 14, 120);
        ctx.fillStyle = '#ffffff'; ctx.font = `400 40px ${DISPLAY}`; ctx.textAlign = 'left';
        ctx.fillText(String(g.teams[t].name).toUpperCase(), x + 46, 82, w / 2 - 70);
        ctx.font = `400 104px ${DISPLAY}`;
        ctx.fillText(String(g.teams[t].score), x + 46, 150);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = `600 18px ${BODY}`; ctx.textAlign = 'center';
      ctx.fillText(g.half === 1 ? '1ST HALF' : '2ND HALF', w / 2, 212);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      for (let x = 0; x < w; x += 3) ctx.fillRect(x, 0, 1, h);
      this.screenTex.needsUpdate = true;
    }

    fasciaTex() {
      const t = canvasTex(2048, 64, (ctx, w, h) => {
        ctx.fillStyle = '#0f2350'; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#E8B64C'; ctx.fillRect(0, h - 6, w, 6);
        ctx.fillStyle = '#ffffff'; ctx.font = `400 46px ${DISPLAY}`; ctx.textBaseline = 'middle';
        const txt = 'RUGBY SEVENS ARENA    ★    ';
        ctx.textAlign = 'left';
        let x = 20; const tw = ctx.measureText(txt).width;
        while (x < w) { ctx.fillText(txt, x, h / 2); x += tw; }
      });
      t.wrapS = THREE.RepeatWrapping; t.repeat.x = 2;
      return t;
    }

    radialTex(inner, outer) {
      return canvasTex(128, 128, (ctx, w) => {
        const gr = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
        gr.addColorStop(0, inner); gr.addColorStop(1, outer);
        ctx.fillStyle = gr; ctx.fillRect(0, 0, w, w);
      });
    }

    // ---------- players ----------
    buildPlayers() {
      this.bodyGeo = buildBodyGeometry();
      this.blobTex = this.radialTex('rgba(0,0,0,0.62)', 'rgba(0,0,0,0)');
      this.blobGeo = new THREE.CircleGeometry(0.62, 20).rotateX(-Math.PI / 2);
      // one instanced contact shadow for all fourteen players (one draw call instead of fourteen)
      this.blobInst = new THREE.InstancedMesh(this.blobGeo, new THREE.MeshBasicMaterial({ map: this.blobTex, transparent: true, depthWrite: false, toneMapped: false }), 14);
      this.blobInst.frustumCulled = false; this.blobInst.renderOrder = 1;
      this._bm = new THREE.Matrix4(); this._bq = new THREE.Quaternion(); this._bv = new THREE.Vector3(); this._bs = new THREE.Vector3();
      this._bm.compose(this._bv.set(0, -10, 0), this._bq, this._bs.set(0, 0, 0));
      for (let i = 0; i < 14; i++) this.blobInst.setMatrixAt(i, this._bm);
      this.scene.add(this.blobInst);
      this.rigs = [];
      // realistic mocap athletes (src/athlete3d.js) when their data is loaded; the older procedural rig otherwise
      this.athletes = !!(R.Athlete && R.Athlete.available());
      for (let i = 0; i < 14; i++) {
        let r = null;
        if (this.athletes) { try { r = this.buildAthleteRig(); } catch (e) { console.warn('athlete rig failed, using the procedural one', e); this.athletes = false; } }
        this.rigs.push(r || this.buildRig());
      }
    }

    // floodlit nights: each player throws a faint shadow away from every pylon (the four-way shadow star of a night match);
    // the sun stand-in still casts the main real-time shadow. One instanced draw of soft elongated decals.
    buildFloodShadows() {
      const tex = canvasTex(128, 32, (ctx, w, h) => {
        const gr = ctx.createLinearGradient(0, 0, w, 0);
        gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
        ctx.globalCompositeOperation = 'destination-in';
        const v = ctx.createLinearGradient(0, 0, 0, h);
        v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(0.5, 'rgba(0,0,0,1)'); v.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = v; ctx.fillRect(0, 0, w, h);
      }, true);
      const geo = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0).rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0x000000, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, fog: false });
      this.floodPylons = [[-26, -38], [146, -38], [-26, 108], [146, 108]];
      this.floodSh = new THREE.InstancedMesh(geo, mat, 14 * 4);
      this.floodSh.frustumCulled = false; this.floodSh.renderOrder = 1; this.floodSh.visible = false;
      this.scene.add(this.floodSh);
      this.floodShadowK = 0;
    }
    updateFloodShadows(g) {
      const m = this.floodSh; if (!m) return;
      const k = this.floodShadowK * (1 - 0.5 * (this.wetK || 0));
      m.visible = k > 0.01 && this.quality !== 'low';
      if (!m.visible) return;
      m.material.opacity = k;
      const M4 = this._m4 || (this._m4 = new THREE.Matrix4()), q = this._q || (this._q = new THREE.Quaternion()), sc = this._sc || (this._sc = new THREE.Vector3()), up = this._up || (this._up = new THREE.Vector3(0, 1, 0));
      let n = 0;
      for (const p of g.players) {
        const r = this.rigs[p.id]; if (!r || !r.root.visible) continue;
        const x = r.root.position.x, z = r.root.position.z, tall = p.down > 0 || p.dive > 0 ? 0.6 : 1.9;
        for (const [lx, lz] of this.floodPylons) {
          const dx = x - lx, dz = z - lz, d = Math.hypot(dx, dz) || 1, L = tall * PS * d / 48;
          q.setFromAxisAngle(up, Math.atan2(-dz, dx));
          M4.compose(this._v3.set(x, 0.02, z), q, sc.set(L, 1, 0.62));
          m.setMatrixAt(n++, M4);
        }
      }
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
    }

    // standard PBR material; the per-vertex slot picks the colour/roughness (skin, kit, hair, boots...)
    makeBodyMat(map) {
      const cols = []; for (let i = 0; i < 10; i++) cols.push(new THREE.Color(1, 1, 1));
      const U = { uCol: { value: cols }, uRough: { value: [0.48, 0.74, 0.62, 0.85, 0.32, 0.65, 0.7, 0.2, 0.55, 0.5] }, uRim: this.rimU };
      const m = new THREE.MeshStandardMaterial({ map, roughness: 0.7, metalness: 0, skinning: true });
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, U);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float slot;\nvarying float vSlot;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSlot = slot;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uCol[10];\nuniform float uRough[10];\nuniform vec3 uRim;\nvarying float vSlot;')
          .replace('#include <map_fragment>', [
            'int sl = int(vSlot + 0.5);',
            'vec3 slotCol = uCol[0]; float slotRough = uRough[0];',
            'for (int k = 1; k < 10; k++) { if (k == sl) { slotCol = uCol[k]; slotRough = uRough[k]; } }',
            'if (sl == 1) slotCol = mapTexelToLinear(texture2D(map, vUv)).rgb;',
            'diffuseColor.rgb *= slotCol;',
          ].join('\n'))
          .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = slotRough;')
          .replace('#include <tonemapping_fragment>', [
            '{ float fr = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);',
            '  gl_FragColor.rgb += uRim * pow(fr, 3.0) * (sl == 1 || sl == 2 || sl == 3 ? (vec3(0.35) + slotCol) : vec3(0.45)); }',
            '#include <tonemapping_fragment>',
          ].join('\n'));
      };
      m.customProgramCacheKey = () => 'rugby-body';
      m.userData.U = U; m.userData.envK = 0.85;
      return m;
    }

    buildRig() {
      const bones = makeBones();
      const shirtCanvas = makeCanvas(512, 512);
      const shirtTex = new THREE.CanvasTexture(shirtCanvas);
      shirtTex.encoding = THREE.sRGBEncoding; shirtTex.anisotropy = 8;
      const mat = this.makeBodyMat(shirtTex);
      const mesh = new THREE.SkinnedMesh(this.bodyGeo, mat);
      mesh.add(bones.pose);
      mesh.updateMatrixWorld(true);
      mesh.bind(new THREE.Skeleton(bones.list));
      mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
      const rootG = new THREE.Group();
      rootG.add(mesh);
      const anchor = new THREE.Object3D(); anchor.position.set(0.3, 0.3, 0.0); bones.chest.add(anchor);
      rootG.scale.setScalar(PS);
      this.scene.add(rootG);
      const num = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
      num.scale.set(0.5, 0.5, 1); num.renderOrder = 20;
      this.scene.add(num);
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
      tag.renderOrder = 21; tag.visible = false;
      this.scene.add(tag);
      return {
        root: rootG, mesh, pose: bones.pose, hips: bones.hips, torso: bones.torso, chest: bones.chest, head: bones.head, arms: bones.arms, legs: bones.legs, hairB: bones.hairB,
        anchor, mat, U: mat.userData.U, shirtCanvas, shirtTex, num, tag, heading: 0, fall: 0, crouch: 0, kick: 0, lean: 0, twist: 0, look: 0, brake: 0, prevSp: 0, numKey: '', tagKey: '', shirtKey: '',
      };
    }

    buildAthleteRig() {
      const a = R.Athlete.create();
      a.U.uRim.value = this.rimU.value;
      a.mat.userData.envK = 0.9;
      const rootG = new THREE.Group(), tilt = new THREE.Group(), inner = new THREE.Group();
      inner.rotation.y = Math.PI / 2; // the model faces +z, the game's rigs face +x
      inner.add(a.group); tilt.add(inner); rootG.add(tilt);
      rootG.scale.setScalar(PS);
      this.scene.add(rootG);
      const num = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
      num.scale.set(0.5, 0.5, 1); num.renderOrder = 20;
      this.scene.add(num);
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
      tag.renderOrder = 21; tag.visible = false;
      this.scene.add(tag);
      return {
        ath: a, k2: this.equipAthlete(a), root: rootG, tilt, inner, U: a.U, shirtCanvas: a.shirtCanvas, shirtTex: a.shirtTex, num, tag,
        heading: 0, fall: 0, lean: 0, twist: 0, look: 0, kick: 0, vis: 0, lastX: undefined, lastZ: undefined, mode: '', upperMode: '', numKey: '', tagKey: '', shirtKey: '',
      };
    }

    // mocap + key-framed clips (src/data/athlete_clips2.js): swap the stylised Quaternius gaits for CMU walk/jog/run
    // cycles with their measured ground speeds, so the stride rate matches the ground speed (no skating feet)
    equipAthlete(a) {
      const X = R.ATHLETE_CLIPS2;
      if (!X) return false;
      X.equip(a);
      // owner 2026-10-28: the CMU gaits read as a frantic 'chicken run' — keep the original Quaternius walk/jog/sprint
      if (!R.MOCAP_GAITS) return true;
      ['M_Walk', 'M_Jog', 'M_Run'].forEach((n, k) => {
        const c = X.clips[n], i = k + 1;
        if (!c || !c.speed || !a.act[n + '@legs']) return;
        a.loco[i].a.stop(); a.armsA[i].a.stop();
        const la = a.act[n + '@legs'], aa = a.act[n + '@arms'];
        la.play(); la.setEffectiveWeight(0); aa.play(); aa.setEffectiveWeight(0);
        a.loco[i] = { a: la, speed: c.speed, dur: c.d, w: 0, off: 0 };
        a.armsA[i] = { a: aa, dur: c.d, off: 0 };
      });
      return true;
    }

    // foot locking: a planted foot stays where it touched down (two-bone leg IK pulls the ankle back onto its lock),
    // which removes the residual skate of blended gaits; released when lifted or stretched too far, eased out
    footLock(r, a, dt, on) {
      const T3 = THREE, L = r.flock || (r.flock = { L: { lk: null, ox: 0, oz: 0 }, R: { lk: null, ox: 0, oz: 0 } });
      const v = this._fl || (this._fl = { H: new T3.Vector3(), K: new T3.Vector3(), A: new T3.Vector3(), T: new T3.Vector3(), q: new T3.Quaternion(), q2: new T3.Quaternion(), u: new T3.Vector3(), w: new T3.Vector3(), n: new T3.Vector3() });
      const sc = PS * ((a.look && a.look.height) || 1), plantH = 0.105 * sc;
      r.root.updateMatrixWorld(true);
      for (const s of ['L', 'R']) {
        const f = L[s], th = a.bone['thigh_' + s], sh = a.bone['shin_' + s], ft = a.bone['foot_' + s];
        ft.getWorldPosition(v.A);
        if (on && v.A.y < plantH) {
          if (!f.lk) f.lk = { x: v.A.x + f.ox, z: v.A.z + f.oz };
          f.ox = f.lk.x - v.A.x; f.oz = f.lk.z - v.A.z;
          if (f.ox * f.ox + f.oz * f.oz > 0.04 * sc * sc) { f.lk = null; }
        } else {
          f.lk = null;
          const k = Math.max(0, 1 - dt * 9); f.ox *= k; f.oz *= k;
        }
        // the correction fades out as the foot lifts into its swing (continuous: no knee snap at release)
        const lift = clamp(1 - (v.A.y - plantH) / (0.12 * sc), 0, 1);
        if ((Math.abs(f.ox) + Math.abs(f.oz)) * lift < 0.002) continue;
        th.getWorldPosition(v.H); sh.getWorldPosition(v.K);
        v.T.set(v.A.x + f.ox * lift, v.A.y, v.A.z + f.oz * lift);
        const L1 = v.H.distanceTo(v.K), L2 = v.K.distanceTo(v.A);
        const d = Math.min(v.H.distanceTo(v.T), (L1 + L2) * 0.999);
        // knee plane: keep the current bend direction
        v.u.subVectors(v.T, v.H).normalize();
        v.n.subVectors(v.K, v.H); v.n.addScaledVector(v.u, -v.n.dot(v.u));
        // leg nearly straight: the knee plane is undefined — keep the last one (or the facing) instead of skipping a frame
        if (v.n.lengthSq() < 4e-4 * L1 * L1) { if (f.n) v.n.copy(f.n); else v.n.set(Math.cos(r.heading), 0, -Math.sin(r.heading)); v.n.addScaledVector(v.u, -v.n.dot(v.u)); }
        v.n.normalize();
        (f.n || (f.n = new T3.Vector3())).copy(v.n);
        const x = (d * d + L1 * L1 - L2 * L2) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - x * x));
        const K2 = v.w.copy(v.H).addScaledVector(v.u, x).addScaledVector(v.n, h);
        // thigh: swing its segment from the old knee onto the new one (world rotation, applied in the parent frame)
        const rot = (bone, from, to) => {
          v.q.setFromUnitVectors(from.normalize(), to.normalize());
          bone.getWorldQuaternion(v.q2); v.q2.premultiply(v.q);
          const pq = bone.parent.getWorldQuaternion(new T3.Quaternion());
          bone.quaternion.copy(pq.invert().multiply(v.q2));
          bone.updateMatrixWorld(true);
        };
        rot(th, v.K.clone().sub(v.H), K2.clone().sub(v.H));
        sh.getWorldPosition(v.K); ft.getWorldPosition(v.A);
        rot(sh, v.A.clone().sub(v.K), v.T.clone().sub(v.K));
      }
    }

    // mocap-driven animation: locomotion blend by visible ground speed, full-body states, upper-body layers, procedural touches
    animateAthlete(g, p, r, dt) {
      const a = r.ath, b = g.ball, K = !!r.k2;
      const X = this._axX || (this._axX = new THREE.Vector3(1, 0, 0)), Y = this._axY || (this._axY = new THREE.Vector3(0, 1, 0));
      // visible speed from the rendered position (works in slow motion and replays), in model metres
      const px = r.root.position.x, pz = r.root.position.z;
      if (r.lastX !== undefined && dt > 0) {
        const jump = Math.hypot(px - r.lastX, pz - r.lastZ);
        const v = jump > 6 ? 0 : jump / dt;
        r.vis += (Math.min(v, 11) - r.vis) * Math.min(1, dt * 9);
      }
      r.lastX = px; r.lastZ = pz;
      const scale = PS * ((a.look && a.look.height) || 1);
      const speed = r.vis / scale;
      const st = g.state, over = st === 'fulltime' || st === 'halftime';
      // the engine stops the clock with men still on the turf at the final whistle: they get up
      const down = p.down > 0 && !over;
      // full-body state
      const ct = g.contact;
      // poses that bind to something (ruck, scrum, lineout) only start once the man has arrived and slowed:
      // a forward 20 m away used to run in already crouched in the scrum bind
      const esp = Math.hypot(p.vx, p.vy), atSpot = p.tx == null || Math.hypot(p.x - p.tx, p.y - p.ty) < 1.0;
      const rd = st === 'ruck' && g.ruck ? Math.hypot(p.x - g.ruck.x, p.y - g.ruck.y) : 99;
      const wasRuck = r.mode === 'push' || r.mode === 'pushLow' || r.mode === 'jackal';
      const inRuck = st === 'ruck' && g.ruck && !down && p !== g.ruck.sh && (wasRuck ? rd < 3.8 && esp < 3.2 : rd < 3.4 && esp < 2.2);
      // a set-piece pose, once taken, holds until the restart is over (no flicker as the packs shuffle)
      if (st !== 'restart' || !p.bind) r.setLatch = false;
      else if (atSpot && esp < 1.6) r.setLatch = true;
      const setIn = !!r.setLatch;
      const scrum = p.bind === 'scrum' && st === 'restart' && setIn, lineout = p.bind === 'lineout' && st === 'restart' && setIn;
      const tr = st === 'try' ? g.tryInfo : null;
      const celebrate = tr && p.team === tr.team && !down && Math.hypot(p.x - tr.scorer.x, p.y - tr.scorer.y) < 5;
      const jackal = st === 'ruck' && g.ruck && g.ruck.def === 'jackal' && g.ruck.jackal === p && rd < 1.8 && (r.mode === 'jackal' || esp < 1.6);
      const carrying = b.carrier === p;
      if (p.dive > 0) { r.diveLatch = 0.55; r.diveBall = carrying; } else if (r.diveLatch > 0) r.diveLatch -= dt;
      const loThrow = lineout && b.state === 'air' && !b.kicked && b.target && b.target.team === p.team;
      const lo = st === 'restart' && g.restart ? g.restart.lo : null, thrower = !!lo && g.restart.thrower === p;
      // kicks: the strike plays as a one-shot full-body clip (approach step, plant, swing, follow-through)
      const convK = st === 'conversion' && g.conv && p === g.conv.kicker;
      const kickOn = (p.kickAnim > 0.3 && !(r.kickPrev > 0.3)) || (convK && g.conv.phase === 'flight' && g.conv.ft < 0.1 && !(r.kickT > 0))
        || (K && st === 'play' && b.kickType === 'kickoff' && g.stateT < 0.08 && b.state === 'air' && r.kickoffK && !(r.kickT > 0));
      r.kickPrev = p.kickAnim;
      if (kickOn && K && !down && !p.held) r.kickT = 0.62;
      else if (r.kickT > 0) r.kickT -= dt;
      // the kick-off taker: the kicking side's man closest to the ball on the halfway line
      if (st === 'kickoff') {
        let best = null, bd = 9;
        for (const o of g.players) if (o.team === g.kickoffTeam) { const d = Math.hypot(o.x - b.x, o.y - b.y); if (d < bd) { bd = d; best = o; } }
        r.kickoffK = best === p;
      } else if (st !== 'play') r.kickoffK = false;
      // final whistle: the winners celebrate, the losers stand hands on hips
      let result = '';
      if (over && st === 'fulltime' && g.stateT > 1.2 && speed < 0.8 && !down) {
        const me = g.teams[p.team].score, them = g.teams[1 - p.team].score;
        result = me > them ? 'cheer' : me < them ? 'dejected' : '';
      }
      let mode = '';
      if (p.held && !over) {
        if (ct && ct.c === p) mode = 'drive';                                    // the carrier grinding in the tackle
        else if (ct && (r.diveLatch > 0 || r.mode === 'dwrap') && ct.tk[0] === p) mode = 'dwrap';        // dove in: wrapping at leg height (sticks until released)
        else mode = 'wrap';
      }
      else if (down) {
        // fell with the momentum (forward) or was shoved / planted on the back
        const shove = b.carrier && b.carrier !== p && b.carrier.fend > 0 && Math.hypot(b.carrier.x - p.x, b.carrier.y - p.y) < 2.6;
        mode = p.fallFwd === false ? (shove ? 'stumble' : 'down') : 'fallF';
      }
      else if (p.dive > 0) mode = 'dive';
      else if (r.kickT > 0 && K) mode = 'kick';
      else if (jackal) mode = 'jackal';
      else if (inRuck) mode = Math.hypot(p.x - g.ruck.x, p.y - g.ruck.y) < 1.7 ? 'pushLow' : 'push';
      else if (scrum) mode = 'pushLow';
      else if (thrower && K) mode = lo && (lo.phase === 'throw' || lo.phase === 'done') ? 'loThrow' : 'loAim';
      else if (lineout) mode = loThrow && b.target === p ? 'loJump' : (loThrow && Math.hypot(p.x - b.target.x, p.y - b.target.y) < 2.35 ? 'loLift' : 'loReady');
      else if (celebrate) mode = p === tr.scorer ? 'score' : 'cheer';
      else if (result) mode = result;
      else if (K && tr && p.team !== tr.team && speed < 0.6 && p.id !== this.dejCap) mode = 'dejected';
      if (mode !== r.mode) {
        const prev = r.mode;
        if (K) {
          if (mode === 'down') a.play('Death01', { fade: 0.16, speed: 1.8 });
          else if (mode === 'stumble') { r.stagger = Math.max(r.stagger || 0, 0.9); a.play('Death01', { fade: 0.14, speed: 2.3 }); }
          // forward fall: the knees go, the body pitches over the ball onto the chest; the ball is placed back.
          // A man already flat (after a dive) stays in his landing; a tackler goes down still holding the legs
          else if (mode === 'fallF') {
            if (prev === 'dive' || prev === 'dwrap') { /* keep the dive's landing */ }
            else if (tr && p === tr.scorer) a.play('K_Dive', { fade: 0.1, at: 0.2, speed: 1.1 }); // the scorer goes over and grounds it at full stretch
            else if (prev === 'wrap' || r.tackler) a.play('K_TackleGround', { fade: 0.2 });
            else a.play('K_FallFwd', { fade: 0.14, speed: 1.15 });
          }
          else if (mode === 'dive') a.play(r.diveBall ? 'K_Dive' : 'K_DiveTackle', { fade: 0.08, at: 0.06 });
          else if (mode === 'dwrap') { if (prev !== 'dive') a.play('K_DiveTackle', { fade: 0.1, at: 0.4 }); }
          else if (mode === 'drive') {
            if (ct && ct.dominant) r.stagger = Math.max(r.stagger || 0, 1.15);
            a.play('K_Drive', { fade: 0.12, loop: true, at: (p.id * 0.13) % 0.6, speed: ct && ct.dominant ? 0.7 : 1.1 });
          }
          else if (mode === 'wrap') a.play('K_TackleWrap', { fade: 0.16, loop: true, at: (p.id * 0.17) % 0.7, speed: ct && ct.gang ? 1.2 : 1 });
          else if (mode === 'kick') a.play('M_Kick', { fade: 0.09, at: 0.36, speed: 1.1 }); // the ball leaves at once: boot meets it ~0.07 s in
          else if (mode === 'jackal') a.play('K_Jackal', { fade: 0.22, loop: true });
          else if (mode === 'pushLow' && scrum) a.play('K_Scrum', { fade: 0.3, loop: true, at: (p.id * 0.23) % 0.8 });
          else if (mode === 'pushLow' || mode === 'push') a.play('K_Ruck', { fade: 0.25, loop: true, at: (p.id * 0.29) % 0.9, speed: mode === 'push' ? 1.2 : 1 });
          else if (mode === 'loAim') a.play('K_LoThrow', { fade: 0.25, loop: true, at: 0.2, speed: 0.0001 });
          else if (mode === 'loThrow') a.play('K_LoThrow', { fade: 0.06, at: 0.5 });
          else if (mode === 'loReady') a.stop(0.3);
          else if (mode === 'loJump') a.play('K_LoJump', { fade: 0.14, loop: true });
          else if (mode === 'loLift') a.play('K_LoLift', { fade: 0.16, loop: true });
          else if (mode === 'score' || mode === 'cheer') a.play('K_Cheer', { fade: 0.3, loop: true, at: (p.id * 0.11) % 0.7, speed: 0.8 + (p.id % 3) * 0.12 });
          else if (mode === 'dejected') a.play('K_Dejected', { fade: 0.45, loop: true, at: (p.id * 0.37) % 2.4 });
          else {
            a.stop(prev === 'down' ? 0.45 : prev === 'push' || prev === 'pushLow' || prev === 'jackal' ? 0.35 : 0.25);
            // getting up: from the back, roll over onto the front; from the front, push up off the turf (CMU pop-up)
            // (fades long enough that the body travels into the get-up rather than snapping to its first frame)
            if (prev === 'down' || prev === 'stumble') { a.play('Roll', { fade: 0.26, loop: true, at: 0.5, speed: 1.35 }); r.getup = 0.6; }
            else if (prev === 'fallF' || prev === 'dwrap' || prev === 'dive') { a.play('M_GetUp', { fade: 0.22, at: 0.3, speed: 1.35 }); r.getup = 0.48; }
          }
        } else {
          if (mode === 'down') a.play('Death01', { fade: 0.14, speed: 1.8 });
          else if (mode === 'stumble') { r.stagger = Math.max(r.stagger || 0, 0.9); a.play('Death01', { fade: 0.09, speed: 2.3 }); }
          else if (mode === 'fallF') a.play('Swim_Fwd_Loop', { fade: prev === 'dive' ? 0.08 : 0.22, loop: true, at: 0.2, speed: 0.12 });
          else if (mode === 'dive') a.play('Swim_Fwd_Loop', { fade: 0.12, loop: true, at: 0.2, speed: 0.5 });
          else if (mode === 'drive') a.play('Push_Loop', { fade: 0.08, loop: true, at: (p.id * 0.29) % 1.5, speed: 1.5 });
          else if (mode === 'wrap') a.play('Push_Loop', { fade: 0.1, loop: true, at: (p.id * 0.37) % 2 });
          else if (mode === 'dwrap') a.play('Swim_Fwd_Loop', { fade: 0.1, loop: true, at: 0.25, speed: 0.4 });
          else if (mode === 'jackal') a.play('Fixing_Kneeling', { fade: 0.25, loop: true, at: 0.85, speed: 0.55 });
          else if (mode === 'pushLow') a.play('Crouch_Fwd_Loop', { fade: 0.25, loop: true, at: (p.id * 0.41) % 2, speed: 0.85 });
          else if (mode === 'push') a.play('Push_Loop', { fade: 0.25, loop: true, at: (p.id * 0.37) % 2 });
          else if (mode === 'loReady') a.play('Crouch_Idle_Loop', { fade: 0.3, loop: true, at: (p.id * 0.31) % 2.9 });
          else if (mode === 'loJump') a.play('Jump_Loop', { fade: 0.16, loop: true });
          else if (mode === 'loLift') a.play('Jump_Start', { fade: 0.2, loop: true, at: 0.32, speed: 0.0001 });
          else if (mode === 'score') a.play('Jump_Loop', { fade: 0.25, loop: true });
          else if (mode === 'cheer') a.play('Dance_Loop', { fade: 0.3, loop: true, at: p.id * 0.13 });
          else {
            a.stop(prev === 'down' ? 0.45 : 0.25);
            if (prev === 'down' || prev === 'stumble') { a.play('Roll', { fade: 0.12, loop: true, at: 0.5, speed: 1.35 }); r.getup = 0.55; }
            else if (prev === 'fallF' || prev === 'dwrap') { a.play('Crouch_Idle_Loop', { fade: 0.14, loop: true, at: 0.4, speed: 1.3 }); r.getup = 0.3; }
          }
        }
        if (mode === 'wrap' || mode === 'dwrap') r.tackler = 1; else if (mode !== 'fallF') r.tackler = 0;
        // faces: roar after a try, grimace on the ground, effort when sprinting
        a.express(mode === 'score' ? { open: 0.75, smile: 0.7, blink: 0 } : mode === 'cheer' ? { open: 0.45, smile: 0.8, blink: 0 } : mode === 'down' || mode === 'fallF' || mode === 'stumble' || mode === 'dwrap' ? { open: 0.35, smile: 0, blink: 0.6 } : mode === 'drive' || mode === 'wrap' ? { open: 0.5, smile: 0, blink: 0.3 } : mode === 'dejected' ? { open: 0, smile: 0, blink: 0.3 } : { open: 0, smile: 0, blink: 0 });
        r.mode = mode;
      }
      if (r.getup > 0) {
        r.getup -= dt;
        if (r.getup <= 0) {
          // only fade the get-up itself out (a mode change may have replaced the clip meanwhile)
          if (!mode && a.over && (a.over.name === 'Roll' || a.over.name === 'Crouch_Idle_Loop' || a.over.name === 'M_GetUp')) a.stop(0.3);
          r.getup = 0;
        }
      }
      // a finished one-shot kick or throw hands back to the legs
      if ((mode === '' || mode === 'loReady') && a.over && (a.over.name === 'M_Kick' || a.over.name === 'K_LoThrow') && a.over.target > 0) a.stop(0.25);
      if (!mode) {
        // idle life: a quick blink every few seconds (offset per player) and the resting smile
        const blink = ((this.time + (r.blinkOff || 0)) % 4.1) < 0.09 ? 1 : 0;
        a.express({ open: p.sprint && r.vis > 5 ? 0.25 : 0, blink, smile: tr && p.team !== tr.team ? 0 : (r.restSmile || 0) });
      }
      a.locomote(mode && mode !== 'loReady' ? 0 : speed, dt, { sprint: p.sprint });
      // upper-body layer
      const receiving = b.state === 'air' && !b.kicked && b.target === p && Math.hypot(b.x - p.x, b.y - p.y) < 7;
      const catching = b.state === 'air' && b.kicked && Math.hypot(b.tx - p.x, b.ty - p.y) < 2.5 && b.z > 1.2 && b.vz < 0;
      const holdKick = (carrying && ((p.kickCharge > 0) || (p.dropCharge > 0))) || (convK && g.conv.phase === 'aim') || (r.kickoffK && st === 'kickoff') || this.spHolder === p;
      let up = '';
      if (!mode) {
        if (p.fend > 0) up = 'fend';
        else if (p.passAnim > 0) up = 'pass';
        else if (holdKick && K) up = 'hold';
        else if (carrying) up = 'carry';
        else if (receiving || catching) up = 'catch';
      } else if (mode === 'dive' && carrying && !K) up = 'reach'; // arms locked out to ground the ball
      if (up !== r.upperMode) {
        if (up === 'fend') a.layer(K ? 'K_Fend' : 'Spell_Simple_Shoot', 1, K ? {} : { at: 0.18, speed: 0.0001 });
        else if (up === 'reach') a.layer('Reach', 1);
        else if (up === 'pass' && K) a.layer((p.passSide || 1) > 0 ? 'K_PassR' : 'K_PassL', 1, { once: true, at: 0.1 });
        else if (up === 'catch' && K) a.layer('K_Catch', 1);
        else if (up === 'hold') a.layer('K_KickHold', 1);
        else if (up === 'pass' || up === 'catch') a.layer('Pistol_Aim_Neutral', 1);
        else if (up === 'carry') a.layer('Pistol_Idle_Loop', 0.9);
        else a.layer(null);
        r.upperMode = up;
      }
      // the carry: two hands in traffic, the ball tucked one-handed at the hip in open field
      if (up === 'carry') {
        let near = 99;
        for (const o of g.players) { if (o.team === p.team || o.down > 0) continue; const d = Math.hypot(o.x - p.x, o.y - p.y); if (d < near) near = d; }
        const tuck = p.sprint && r.vis > 5 && near > 3.2 ? 1 : 0;
        r.tuckK = (r.tuckK || 0) + (tuck - (r.tuckK || 0)) * Math.min(1, dt * 5);
        if (r.tuckK > 0.5) a.layer('Tuck_R', 1); else a.layer('Pistol_Idle_Loop', 0.9);
      } else if (r.tuckK) r.tuckK = (r.tuckK || 0) * Math.max(0, 1 - dt * 6);
      a.update(dt);
      // procedural touches on top of the mocap
      if (!K) {
        // kick: swing the right leg (charge = wind back, negative = follow-through)
        let kc = p.kickCharge > 0 ? p.kickCharge : 0;
        if (p.kickAnim > 0) kc = p.kickAnim > 0.32 ? 0.9 : -1.4;
        if (convK) kc = g.conv.phase === 'aim' ? 0.35 : g.conv.ft < 0.5 ? -1.4 : 0;
        r.kick += (kc - r.kick) * Math.min(1, dt * (p.kickAnim > 0 ? 22 : 12));
        if (Math.abs(r.kick) > 0.02 && !mode) {
          a.turn('thigh_R', X, r.kick * 0.9);
          a.turn('shin_R', X, -Math.max(0, r.kick) * 1.3);
          a.turn('spine_002', X, -r.kick * 0.15);
        }
        // pass: shoulders swing toward the receiver
        let twist = 0;
        if (p.passAnim > 0) { const u = 1 - p.passAnim / 0.35; twist = (p.passSide || 1) * -0.75 * Math.sin(u * Math.PI); }
        r.twist += (twist - r.twist) * Math.min(1, dt * 16);
        if (Math.abs(r.twist) > 0.01) { a.turn('spine_002', Y, r.twist * 0.5); a.turn('spine_003', Y, r.twist * 0.5); }
      } else if (p.kickCharge > 0 && carrying && !mode) {
        // holding the kick button: the kicking leg cocks back a little, the eyes go to the ball
        const kc = Math.min(1, p.kickCharge);
        a.turn('thigh_R', X, kc * 0.45); a.turn('shin_R', X, kc * 0.6);
      }
      // the offload: the ball visibly leaves the hand as the carrier goes to ground
      if (p.passAnim > 0 && (mode === 'fallF' || mode === 'down' || mode === 'stumble' || mode === 'dwrap' || mode === 'drive')) {
        const u = 1 - p.passAnim / 0.35, sw = Math.sin(u * Math.PI);
        a.turn((p.passSide || 1) > 0 ? 'upper_arm_R' : 'upper_arm_L', X, -sw * 0.9);
      }
      // loose ball at boot height: everyone near it stoops for the pick-up
      if (!mode && !carrying && b.state === 'loose' && b.z < 0.45) {
        const bd = Math.hypot(b.x - p.x, b.y - p.y);
        r.bendK = (r.bendK || 0) + ((bd < 1.5 ? 1 - bd / 1.5 : 0) - (r.bendK || 0)) * Math.min(1, dt * 8);
      } else r.bendK = (r.bendK || 0) * Math.max(0, 1 - dt * 8);
      if (r.bendK > 0.03) {
        a.turn('spine_002', X, r.bendK * 0.5); a.turn('spine_003', X, r.bendK * 0.4);
        a.turn('neck', X, r.bendK * 0.25);
      }
      // head tracks the ball (smoothly released when a full-body clip takes over, no snap)
      const lookOn = (!mode || mode === 'loReady') && !carrying && !(tr && p.team !== tr.team);
      const wrapA = (x) => Math.atan2(Math.sin(x), Math.cos(x));
      const toBall = lookOn ? clamp(wrapA(Math.atan2(-(b.y - p.y), b.x - p.x) - r.heading), -1.1, 1.1) * 0.8 : 0;
      r.look += (toBall - r.look) * Math.min(1, dt * 6);
      if (Math.abs(r.look) > 0.005) { a.turn('head', Y, r.look * 0.7); a.turn('neck', Y, r.look * 0.3); }
      // ---- try reactions: the mob around the scorer, the long walk back ----
      if (tr) {
        const sc = tr.scorer;
        if (p.team === tr.team && !down) {
          // the first man in leaps at the scorer: a chest bump
          let near = p === sc ? 99 : Math.hypot(p.x - sc.x, p.y - sc.y);
          if (p === sc) for (const o of g.players) { if (o.team === p.team && o !== p && o.down <= 0) near = Math.min(near, Math.hypot(o.x - sc.x, o.y - sc.y)); }
          if (near < 1.7 && r.vis < 3.5 && !r.bumped) { r.bumped = 1; r.hopT = 0.45; }
          if (r.hopT > 0 && !K) {
            const arc = Math.sin(clamp(1 - r.hopT / 0.45, 0, 1) * Math.PI);
            a.turn('upper_arm_L', X, -1.5 - arc * 0.35); a.turn('upper_arm_R', X, -1.5 - arc * 0.35);
            a.turn('forearm_L', X, -0.35); a.turn('forearm_R', X, -0.35);
            a.turn('spine_002', X, arc * 0.15);
          } else if (celebrate && !K) {
            const wv = Math.sin(this.time * 7.5 + p.id * 1.9);
            const raise = p === sc ? 2.7 : 2.45;
            a.turn('upper_arm_L', X, -(raise + wv * 0.22)); a.turn('upper_arm_R', X, -(raise - wv * 0.22));
            a.turn('forearm_L', X, -0.15); a.turn('forearm_R', X, -0.15);
          }
        } else if (p.team !== tr.team && !down) {
          if (p.id === this.dejCap) {
            // the captain claps the effort, alone
            const cl = Math.max(0, Math.sin(this.time * 10 + 0.7));
            a.turn('upper_arm_L', X, -1.2); a.turn('upper_arm_R', X, -1.2);
            a.turn('forearm_L', X, -0.5 - cl * 0.55); a.turn('forearm_R', X, -0.5 - cl * 0.55);
          } else if (mode !== 'dejected') {
            // heads down on the walk back
            a.turn('head', X, 0.34); a.turn('neck', X, 0.2); a.turn('spine_002', X, 0.1);
          }
        }
      } else r.bumped = 0;
      // lineout lifters face their jumper and close in under him (the engine spaces the line out)
      if (mode === 'loLift' && b.target) {
        const dx = b.target.x - p.x, dy = b.target.y - p.y, d = Math.hypot(dx, dy) || 1;
        // turn and step in under him over a few frames (was set in one frame: a snap and a 1.5 m hop)
        r.liftK = Math.min(1, (r.liftK || 0) + dt * 5);
        const want = Math.atan2(-dy, dx), dh = Math.atan2(Math.sin(want - r.heading), Math.cos(want - r.heading));
        r.heading += clamp(dh * Math.min(1, dt * 12), -dt * 9, dt * 9); r.root.rotation.y = r.heading;
        const k = Math.max(0, d - 0.62) * r.liftK * r.liftK * (3 - 2 * r.liftK);
        r.root.position.x += (dx / d) * k; r.root.position.z += (dy / d) * k;
      } else r.liftK = 0;
      // lean into turns; sprint lean and the lean-back on a hard stop (model forward = root-local +x, so pitch is rotation.z)
      const lat = (-p.fy * p.vx + p.fx * p.vy) / 8;
      r.lean += (clamp(lat, -0.4, 0.4) * (p.step > 0 ? 1.2 : 0.5) * (mode ? 0 : 1) - r.lean) * Math.min(1, dt * 10);
      if (r.stagger > 0) r.stagger = Math.max(0, r.stagger - dt * 2.4);
      const acc = dt > 0 ? (speed - (r.prevSpeed || 0)) / dt : 0;
      r.prevSpeed = speed;
      r.brake = (r.brake || 0) + (clamp(-acc / 16, 0, 1) * (mode ? 0 : 1) - (r.brake || 0)) * Math.min(1, dt * 6);
      const pitch = (mode ? 0 : -clamp((speed - 4.5) / 5, 0, 1) * (K ? 0.16 : 0.11)) + r.brake * 0.16 + (r.stagger || 0) * (K && mode === 'drive' ? -0.25 : 0.3);
      r.pitch = (r.pitch || 0) + (pitch - (r.pitch || 0)) * Math.min(1, dt * 9);
      r.tilt.rotation.z = r.pitch;
      r.tilt.rotation.x = r.lean;
      r.fall += ((down || p.dive > 0 ? 1 : 0) - r.fall) * Math.min(1, dt * 10);
      // ---- ground contact and flight ----
      let y = 0;
      if (!K) {
        // the old prone clips (Swim) hold the body ~0.8 model units above the turf: drop the mesh onto the grass
        r.prone = (r.prone || 0) + ((mode === 'fallF' || mode === 'dwrap' ? 1 : 0) - (r.prone || 0)) * Math.min(1, dt * (mode === 'fallF' || mode === 'dwrap' ? 7 : 11));
        y = -r.prone * 0.8 * scale;
        if (mode === 'dive') { const u = 1 - clamp(p.dive / 0.38, 0, 1); y += Math.sin(clamp(u, 0, 1) * Math.PI) * 0.3 * scale - 0.22 * scale; }
      }
      if (mode === 'loJump') y = clamp(b.z - 2.0, 0, 1.4) * 0.5 * scale; // the lineout lift, following the ball
      // the chest-bump leap: both feet leave the turf for a beat
      if (r.hopT > 0) { r.hopT -= dt; y += Math.sin(clamp(1 - r.hopT / 0.45, 0, 1) * Math.PI) * 0.42 * scale; }
      r.root.position.y = y;
      if (K && R.FOOT_LOCK) this.footLock(r, a, dt, (!mode || mode === 'loReady' || mode === 'dejected') && !p.held && p.dive <= 0 && dt > 0 && !(r.hopT > 0));
    }

    // jersey texture per player. Torso: u wraps the body (front u=0.25, back u=0.75), v 0.25..1 hem..collar.
    // Sleeves use the bottom quarter. Name and number on the back, crest on the left chest.
    drawShirt(ctx, kit, pat, p, def) {
      const w = 512, H = 384, rand = rng(hashStr(kit.main + pat));
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = kit.main; ctx.fillRect(0, 0, w, 512);
      ctx.fillStyle = kit.stripe;
      if (pat === 'hoops') { for (let i = 0; i < 5; i++) ctx.fillRect(0, i * H / 5 + H / 10, w, H / 10); for (let i = 0; i < 2; i++) ctx.fillRect(0, H + 30 + i * 50, w, 22); }
      else if (pat === 'chevron') for (const cx of [w * 0.25, w * 0.75]) { ctx.beginPath(); ctx.moveTo(cx - w * 0.2, 0); ctx.lineTo(cx, H * 0.36); ctx.lineTo(cx + w * 0.2, 0); ctx.lineTo(cx + w * 0.14, 0); ctx.lineTo(cx, H * 0.25); ctx.lineTo(cx - w * 0.14, 0); ctx.fill(); }
      else if (pat === 'yoke') { ctx.fillRect(0, 0, w, H * 0.24); ctx.fillRect(0, H, w, 70); ctx.fillStyle = kit.main; for (let i = 0; i < 2; i++) ctx.fillRect(0, H * 0.24 + i * 7, w, 3); }
      else if (pat === 'sash') { ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, H); ctx.clip(); ctx.translate(w * 0.25, H / 2); ctx.rotate(-0.75); ctx.fillRect(-w, -H * 0.07, w * 2, H * 0.14); ctx.restore(); }
      else if (pat === 'panels') { ctx.fillRect(0, 0, w * 0.06, 512); ctx.fillRect(w * 0.44, 0, w * 0.12, 512); ctx.fillRect(w * 0.94, 0, w * 0.06, 512); }
      else { ctx.fillRect(0, H * 0.34, w, H * 0.1); ctx.fillStyle = kit.main; ctx.fillRect(0, H * 0.34 + 6, w, 3); ctx.fillRect(0, H * 0.44 - 9, w, 3); }
      // side seams and stitched hem
      ctx.fillStyle = 'rgba(0,0,0,0.18)'; for (const x of [0, w / 2, w - 2]) ctx.fillRect(x - 1, 0, 3, H);
      ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(0, H - 8, w, 3);
      // crest on the left chest
      const cx = 168, cy = 92, txt = luminance(kit.main) > 0.62 ? '#10141f' : '#ffffff';
      ctx.save(); ctx.translate(cx, cy); ctx.scale(0.68, 1);
      ctx.fillStyle = kit.stripe; ctx.beginPath(); ctx.moveTo(-22, -24); ctx.lineTo(22, -24); ctx.lineTo(22, 6); ctx.quadraticCurveTo(22, 22, 0, 30); ctx.quadraticCurveTo(-22, 22, -22, 6); ctx.closePath(); ctx.fill();
      ctx.fillStyle = kit.main; ctx.font = `400 26px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String((def && (def.short || def.name)) || '7s').slice(0, 3).toUpperCase(), 0, 2);
      ctx.restore();
      // small kit-maker mark on the right chest
      ctx.fillStyle = txt; ctx.globalAlpha = 0.85; ctx.save(); ctx.translate(92, 88); ctx.scale(0.68, 1); ctx.beginPath(); ctx.moveTo(-12, 4); ctx.lineTo(0, -8); ctx.lineTo(12, 4); ctx.lineTo(6, 4); ctx.lineTo(0, -2); ctx.lineTo(-6, 4); ctx.fill(); ctx.restore(); ctx.globalAlpha = 1;
      // name and number on the back (u = 0.75), with an outline so they read over any pattern
      const name = String(p.name || '').split(' ').slice(-1)[0].toUpperCase();
      ctx.save(); ctx.translate(384, 0); ctx.scale(0.66, 1);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.font = `400 40px ${DISPLAY}`;
      ctx.lineWidth = 6; ctx.strokeStyle = luminance(txt) > 0.5 ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.35)';
      ctx.strokeText(name, 0, 56, 230); ctx.fillStyle = txt; ctx.fillText(name, 0, 56, 230);
      ctx.font = `400 168px ${DISPLAY}`;
      ctx.lineWidth = 10; ctx.strokeText(String(p.num), 0, 170); ctx.fillText(String(p.num), 0, 170);
      ctx.restore();
      // fabric: vertical folds, mesh weave and a little wear
      for (let i = 0; i < 26; i++) {
        const x = rand() * w, gw = 10 + rand() * 30;
        const gr = ctx.createLinearGradient(x - gw, 0, x + gw, 0);
        gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, `rgba(0,0,0,${0.05 + rand() * 0.07})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = gr; ctx.fillRect(x - gw, H * (0.35 + rand() * 0.2), gw * 2, H);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.06)';
      for (let y = 0; y < 512; y += 3) ctx.fillRect(0, y, w, 1);
      for (let x = 0; x < w; x += 3) ctx.fillRect(x, 0, 1, 512);
      const gr = ctx.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(255,255,255,0.05)'); gr.addColorStop(1, 'rgba(0,0,0,0.12)');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, w, H);
    }

    numberTex(n, kit) {
      this.numCache = this.numCache || {};
      const key = `${n}|${kit.main}|${kit.text}|${this.fontGen}`;
      if (!this.numCache[key]) {
        this.numCache[key] = canvasTex(128, 128, (ctx, w) => {
          // compact marker: dark disc, team-colour ring, white number (broadcast style)
          ctx.beginPath(); ctx.arc(w / 2, w / 2, w / 2 - 10, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(10,13,20,0.82)'; ctx.fill();
          ctx.lineWidth = 10; ctx.strokeStyle = kit.main; ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.font = `400 70px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(String(n), w / 2, w / 2 + 5);
        });
      }
      return this.numCache[key];
    }

    tagTex(text, kit, gold) {
      this.tagCache = this.tagCache || {};
      const key = `${text}|${kit.main}|${gold}|${this.fontGen}`;
      if (!this.tagCache[key]) {
        const c = makeCanvas(512, 112), ctx = c.getContext('2d');
        ctx.font = `400 76px ${DISPLAY}`;
        const tw = Math.min(440, ctx.measureText(text).width);
        const W = tw + 70, x0 = (512 - W) / 2;
        ctx.fillStyle = 'rgba(8,12,24,0.88)'; slant(ctx, x0, 14, W, 74, 10); ctx.fill();
        ctx.fillStyle = kit.main; slant(ctx, x0, 14, 16, 74, 10); ctx.fill();
        if (gold) { ctx.fillStyle = GOLD; ctx.fillRect(x0 + 10, 84, W - 18, 6); }
        ctx.fillStyle = gold ? GOLD : '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(text, 256 + 8, 54, 440);
        const t = new THREE.CanvasTexture(c);
        t.encoding = THREE.sRGBEncoding;
        t.userData = { aspect: 512 / 112 };
        this.tagCache[key] = t;
      }
      return this.tagCache[key];
    }

    applyKits(g) {
      for (const p of g.players) {
        const r = this.rigs[p.id], k = kitOf(g, p.team), def = g.teamDefs[p.team];
        const pat = patternOf(def);
        const skey = `${k.main}|${k.stripe}|${pat}|${p.num}|${p.name}|${this.fontGen}`;
        if (r.shirtKey !== skey) { r.shirtKey = skey; this.drawShirt(r.shirtCanvas.getContext('2d'), k, pat, p, def); r.shirtTex.needsUpdate = true; }
        r.dirt = 0; if (r.U && r.U.uDirt) r.U.uDirt.value = 0;
        if (r.ath) {
          const hsh = hashStr(p.name || String(p.id)), bt = BOOTS[(hsh >>> 15) % BOOTS.length];
          r.ath.setKit({ shorts: k.shorts, socks: k.socks, stripe: k.stripe, boot: bt[0], sole: bt[1] });
          const look = R.Athlete.lookFor(p);
          // the build follows the role: props and heavy forwards visibly heavier, backs leaner
          const fwd = ['PR', 'HK', 'LK', 'FL', 'N8'].includes(p.pos);
          const pow = clamp(((p.str || 1) - 1) / 0.24, 0, 1);
          look.heavy = fwd ? clamp(0.5 + pow * 0.5, 0.5, 1) : pow * 0.35;
          // a little more face variety, still seeded from the name like the look
          look.face = clamp(look.face * 0.75 + ((hsh >>> 21) & 15) / 15 * 0.3, 0, 1);
          look.nose = clamp(look.nose + ((hsh >>> 4) % 9 - 4) * 0.1, -1, 1);
          r.ath.setLook(look);
          // resting expression, seeded per player: a rare grin, some half-smiles, most neutral
          const rs = (hsh >>> 7) & 7;
          r.restSmile = rs === 0 ? 0.35 : rs < 3 ? 0.12 : 0;
          r.blinkOff = ((hsh >>> 2) % 97) / 97 * 4;
          r.root.scale.setScalar(PS);
          r.numKey = ''; r.tagKey = '';
          continue;
        }
        const C = r.U.uCol.value;
        setLin(C[SLOT.stripe], k.stripe); setLin(C[SLOT.shorts], k.shorts); setLin(C[SLOT.socks], k.socks);
        // a stable look per player, seeded by name: skin, hair style/colour, beard, boots, scrum cap for some forwards
        const hsh = hashStr(p.name || String(p.id));
        const skin = SKIN_ALL[hsh % SKIN_ALL.length];
        setLin(C[SLOT.skin], skin); C[SLOT.lip].copy(C[SLOT.skin]).multiplyScalar(0.55); C[SLOT.lip].r *= 1.15;
        const dark = (hsh % SKIN_ALL.length) >= 5;
        setLin(C[SLOT.hair], dark ? '#141010' : HAIR_ALL[(hsh >>> 3) % HAIR_ALL.length]);
        setLin(C[SLOT.eye], '#120c0a');
        const bt = BOOTS[(hsh >>> 15) % BOOTS.length];
        setLin(C[SLOT.boot], bt[0]); setLin(C[SLOT.sole], bt[1]);
        const fwd = ['PR', 'HK', 'LK', 'FL', 'N8'].includes(p.pos);
        const style = fwd && (hsh >>> 5) % 4 === 0 ? 'cap' : dark && (hsh >>> 7) % 3 === 0 ? 'afro' : (hsh >>> 9) % 7 === 0 ? 'bun' : (hsh >>> 11) % 6 === 0 ? 'bald' : 'hair';
        const hb = r.hairB;
        hb.hair.scale.setScalar(style === 'hair' ? 1 : 0); hb.afro.scale.setScalar(style === 'afro' ? 1 : 0);
        hb.bun.scale.setScalar(style === 'bun' ? 1 : 0); hb.cap.scale.setScalar(style === 'cap' ? 1 : 0);
        hb.beard.scale.setScalar((hsh >>> 13) % 3 === 0 ? 1 : 0);
        // build: forwards bulkier, locks taller
        const bulk = clamp(0.92 + ((p.str || 1) - 1) * 0.7, 0.9, 1.14);
        r.chest.scale.set(bulk, 1, bulk);
        r.root.scale.setScalar(PS * (p.pos === 'LK' ? 1.06 : p.pos === 'SH' ? 0.95 : 1));
        r.numKey = ''; r.tagKey = '';
      }
      for (const post of this.posts) {
        const owner = g.teams.findIndex((t) => (post.x === F.TRY_LO ? t.dir > 0 : t.dir < 0));
        this.drawPad(post, kitOf(g, owner));
      }
      this.colorCrowd(g);
    }

    // ---------- ball ----------
    buildBall() {
      // four panels round the long axis; u = around, v = tip to tip
      const tex = canvasTex(512, 256, (ctx, w, h) => {
        const rand = rng(3);
        ctx.fillStyle = '#f3efe4'; ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 4; i++) {
          const x0 = (i * w) / 4;
          // panel graphic: a swoosh in navy/gold on alternate panels
          ctx.save(); ctx.beginPath(); ctx.rect(x0, 0, w / 4, h); ctx.clip();
          ctx.fillStyle = i % 2 ? '#1d4fd6' : '#0f2350';
          ctx.beginPath(); ctx.moveTo(x0, h * 0.18); ctx.quadraticCurveTo(x0 + w * 0.2, h * 0.3, x0 + w / 4, h * 0.14); ctx.lineTo(x0 + w / 4, h * 0.24); ctx.quadraticCurveTo(x0 + w * 0.18, h * 0.38, x0, h * 0.28); ctx.fill();
          ctx.beginPath(); ctx.moveTo(x0, h * 0.82); ctx.quadraticCurveTo(x0 + w * 0.2, h * 0.7, x0 + w / 4, h * 0.86); ctx.lineTo(x0 + w / 4, h * 0.76); ctx.quadraticCurveTo(x0 + w * 0.18, h * 0.62, x0, h * 0.72); ctx.fill();
          ctx.fillStyle = '#E8B64C'; ctx.fillRect(x0, h * 0.3, w / 4, h * 0.012); ctx.fillRect(x0, h * 0.69, w / 4, h * 0.012);
          ctx.restore();
          // seam
          ctx.fillStyle = 'rgba(70,55,35,0.55)'; ctx.fillRect(x0 - 1, 0, 3, h);
        }
        // logo along the length on two panels
        for (const [u, t] of [[0.375, 'SEVENS'], [0.875, 'RUGBY 7s']]) {
          ctx.save(); ctx.translate(u * w, h / 2); ctx.rotate(-Math.PI / 2);
          ctx.fillStyle = '#0f2350'; ctx.font = `400 34px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(t, 0, 0); ctx.restore();
        }
        // laces on one seam
        ctx.fillStyle = '#ffffff'; ctx.strokeStyle = 'rgba(90,80,60,0.6)'; ctx.lineWidth = 1;
        for (let i = 0; i < 7; i++) { const y = h * (0.38 + i * 0.04); ctx.fillRect(w * 0.235, y, w * 0.03, h * 0.016); ctx.strokeRect(w * 0.235, y, w * 0.03, h * 0.016); }
        // grip pimples
        for (let i = 0; i < 2500; i++) { ctx.fillStyle = `rgba(0,0,0,${rand() * 0.06})`; ctx.fillRect(rand() * w, rand() * h, 2, 2); }
      });
      const pts = [];
      for (let i = 0; i <= 28; i++) {
        const t = i / 28, a = t * Math.PI;
        pts.push(new THREE.Vector2(Math.max(0.0005, Math.pow(Math.sin(a), 0.82) * 0.095), -Math.cos(a) * 0.15));
      }
      const geo = new THREE.LatheGeometry(pts, 28);
      geo.rotateZ(-Math.PI / 2); // long axis along x
      geo.scale(BS, BS, BS);
      this.ballMesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42, metalness: 0 }));
      this.ballMesh.material.userData.envK = 1.3;
      this.ballMesh.castShadow = true;
      this.scene.add(this.ballMesh);
      // motion blur: a faint stretched ghost along the flight path
      this.ballGhost = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8), new THREE.MeshBasicMaterial({ color: lin('#f3efe4'), transparent: true, opacity: 0.22, depthWrite: false }));
      this.ballGhost.visible = false;
      this.scene.add(this.ballGhost);
      this.ballBlob = new THREE.Mesh(new THREE.CircleGeometry(0.4, 18).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.blobTex, transparent: true, depthWrite: false, toneMapped: false }));
      this.ballBlob.position.y = 0.02; this.ballBlob.renderOrder = 1;
      this.scene.add(this.ballBlob);
      this.ballQ = new THREE.Quaternion();
      this.ballE = new THREE.Euler(0, 0, 0, 'YZX');
    }

    // ---------- markers (control ring, pass target, kick arc, offside, try zone) ----------
    buildMarkers() {
      const S = this.scene;
      const basic = (o) => new THREE.MeshBasicMaterial(Object.assign({ transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }, o));
      const flat = (geo) => geo.rotateX(-Math.PI / 2);
      // controlled player: glow + ring + chevron
      this.ctrlGlow = new THREE.Mesh(flat(new THREE.CircleGeometry(1.7, 32)), basic({ map: this.radialTex('rgba(232,182,76,0.85)', 'rgba(232,182,76,0)'), blending: THREE.AdditiveBlending }));
      this.ctrlRing = new THREE.Mesh(flat(new THREE.RingGeometry(0.9, 1.12, 48)), basic({ color: 0xe8b64c }));
      this.ctrlArrow = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.55, 4), new THREE.MeshBasicMaterial({ color: 0xe8b64c, depthTest: false, transparent: true, toneMapped: false }));
      this.ctrlArrow.rotation.x = Math.PI;
      for (const m of [this.ctrlGlow, this.ctrlRing]) { m.renderOrder = 3; S.add(m); }
      this.ctrlArrow.renderOrder = 22; S.add(this.ctrlArrow);
      // the defender Space would switch to
      this.nextRing = new THREE.Mesh(flat(new THREE.RingGeometry(0.85, 0.98, 40)), basic({ color: 0xf4efe6, opacity: 0.4 }));
      this.nextRing.renderOrder = 3; S.add(this.nextRing);
      // pass target
      this.passRing = new THREE.Mesh(flat(new THREE.RingGeometry(0.75, 0.95, 40)), basic({ color: 0x6f93ff }));
      this.passRing.renderOrder = 3; S.add(this.passRing);
      const chevron = canvasTex(128, 64, (ctx, w, h) => {
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 12; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(w * 0.35, h * 0.18); ctx.lineTo(w * 0.62, h / 2); ctx.lineTo(w * 0.35, h * 0.82); ctx.stroke();
      });
      chevron.wrapS = THREE.RepeatWrapping;
      this.passStrip = this.makeStrip(chevron, 0.9, 0x6f93ff);
      // kick aim: dotted arc + landing ring
      const dot = this.radialTex('rgba(255,255,255,1)', 'rgba(255,255,255,0)');
      this.arcN = 30;
      const ag = new THREE.BufferGeometry();
      ag.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.arcN * 3), 3));
      this.kickArc = new THREE.Points(ag, new THREE.PointsMaterial({ size: 1.0, map: dot, color: 0xe8b64c, transparent: true, depthWrite: false, sizeAttenuation: true, toneMapped: false }));
      this.kickArc.frustumCulled = false; this.kickArc.renderOrder = 4;
      S.add(this.kickArc);
      this.landRing = new THREE.Mesh(flat(new THREE.RingGeometry(1.2, 1.45, 48)), basic({ color: 0xe8b64c }));
      this.landFill = new THREE.Mesh(flat(new THREE.CircleGeometry(1.2, 40)), basic({ color: 0xe8b64c, opacity: 0.18 }));
      for (const m of [this.landRing, this.landFill]) { m.renderOrder = 3; S.add(m); }
      // ruck disc + offside line + curtain
      this.ruckDisc = new THREE.Mesh(flat(new THREE.CircleGeometry(2.3, 32)), basic({ color: 0xffffff, opacity: 0.12 }));
      this.ruckDisc.renderOrder = 2; S.add(this.ruckDisc);
      const dash = canvasTex(64, 16, (ctx, w, h) => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w * 0.6, h); });
      dash.wrapS = THREE.RepeatWrapping;
      this.offStrip = this.makeStrip(dash, 0.22, 0xe5484d);
      const curtainTex = canvasTex(4, 64, (ctx, w, h) => {
        const gr = ctx.createLinearGradient(0, 0, 0, h);
        gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,0.75)');
        ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
      });
      this.offCurtain = new THREE.Mesh(new THREE.PlaneGeometry(1, 1.4).translate(0, 0.7, 0), basic({ map: curtainTex, color: 0xe5484d, blending: THREE.AdditiveBlending, opacity: 0.6 }));
      this.offCurtain.rotation.y = Math.PI / 2; this.offCurtain.renderOrder = 5;
      S.add(this.offCurtain);
      this.offLabel = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.labelTex(TX('OFFSIDE LINE'), '#E5484D'), transparent: true, depthTest: false, toneMapped: false }));
      this.offLabel.scale.set(4.4, 1.1, 1); this.offLabel.renderOrder = 23;
      S.add(this.offLabel);
      // try zone highlight for the human's target in-goal + try-line curtain
      const tz = canvasTex(256, 64, (ctx, w, h) => {
        const gr = ctx.createLinearGradient(0, 0, w, 0);
        gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0.05)');
        ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
      });
      this.tryZone = new THREE.Mesh(flat(new THREE.PlaneGeometry(10, 70)), basic({ map: tz, color: 0xe8b64c, blending: THREE.AdditiveBlending, opacity: 0.2 }));
      this.tryZone.position.y = 0.025; this.tryZone.renderOrder = 2;
      S.add(this.tryZone);
      this.tryCurtain = new THREE.Mesh(new THREE.PlaneGeometry(70, 2.2).translate(0, 1.1, 0), basic({ map: curtainTex, color: 0xe8b64c, blending: THREE.AdditiveBlending, opacity: 0 }));
      this.tryCurtain.rotation.y = Math.PI / 2; this.tryCurtain.position.z = 35; this.tryCurtain.renderOrder = 5;
      S.add(this.tryCurtain);
      // conversion aim line
      this.convStrip = this.makeStrip(dash, 0.18, 0xffffff);
    }

    makeStrip(tex, width, color) {
      const t = tex.clone(); t.needsUpdate = true; t.wrapS = THREE.RepeatWrapping;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, width).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, color, transparent: true, depthWrite: false, toneMapped: false }));
      m.renderOrder = 4; m.visible = false;
      this.scene.add(m);
      return m;
    }
    setStrip(m, x0, y0, x1, y1, period, flow) {
      const dx = x1 - x0, dy = y1 - y0, L = Math.max(0.01, Math.hypot(dx, dy));
      m.position.set((x0 + x1) / 2, 0.05, (y0 + y1) / 2);
      m.rotation.y = Math.atan2(-dy, dx);
      m.scale.x = L;
      m.material.map.repeat.x = L / period;
      m.material.map.offset.x = flow ? -this.time * flow : 0;
      m.visible = true;
    }

    labelTex(text, color) {
      return canvasTex(512, 128, (ctx) => {
        ctx.font = `400 84px ${DISPLAY}`;
        const tw = ctx.measureText(text).width + 60;
        ctx.fillStyle = 'rgba(8,12,24,0.8)'; rr(ctx, 256 - tw / 2, 16, tw, 96, 20); ctx.fill();
        ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(text, 256, 68);
      });
    }

    buildParticles() {
      this.PMAX = 400;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.PMAX * 3), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.PMAX * 3), 3));
      geo.setDrawRange(0, 0);
      this.partPts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.28, vertexColors: true, map: this.radialTex('rgba(255,255,255,1)', 'rgba(255,255,255,0.0)'), transparent: true, depthWrite: false }));
      this.partPts.frustumCulled = false;
      this.scene.add(this.partPts);
      this._pc = new THREE.Color();
      // ball trail: additive points that fade out behind a pass or kick
      this.TRAIL = 26;
      const tg = new THREE.BufferGeometry();
      tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.TRAIL * 3), 3));
      tg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.TRAIL * 3), 3));
      this.trailPts = new THREE.Points(tg, new THREE.PointsMaterial({ size: 0.34, vertexColors: true, map: this.radialTex('rgba(255,255,255,1)', 'rgba(255,255,255,0)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      this.trailPts.frustumCulled = false;
      this.scene.add(this.trailPts);
      this.trail = [];
      // fireworks: shells launched from behind the dead-ball line after a try
      this.FMAX = 900;
      const fg = new THREE.BufferGeometry();
      fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.FMAX * 3), 3));
      fg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.FMAX * 3), 3));
      this.fwPts = new THREE.Points(fg, new THREE.PointsMaterial({ size: 1.1, vertexColors: true, map: this.radialTex('rgba(255,255,255,1)', 'rgba(255,255,255,0)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      this.fwPts.frustumCulled = false;
      this.scene.add(this.fwPts);
      this.shells = []; this.sparks = [];
      // camera flashes in the stands: bright points that pop for a frame or two where the crowd is up
      this.FLASHMAX = 80;
      const flg = new THREE.BufferGeometry();
      flg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.FLASHMAX * 3), 3));
      flg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.FLASHMAX * 3), 3));
      this.flashPts = new THREE.Points(flg, new THREE.PointsMaterial({ size: 0.55, vertexColors: true, map: this.radialTex('rgba(255,255,255,1)', 'rgba(255,255,255,0)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      this.flashPts.frustumCulled = false;
      this.scene.add(this.flashPts);
      this.flashes = []; this.flashAcc = 0;
    }

    // ---------- rain: GPU-animated streaks in a world-aligned box that follows the camera, ripples on the turf ----------
    buildRain() {
      const N = this.rainN = 14000, rand = rng(4242);
      const seed = new Float32Array(N * 4 * 3), corner = new Float32Array(N * 4 * 2), idx = new Uint32Array(N * 6);
      for (let i = 0; i < N; i++) {
        const sx = rand(), sy = rand(), sz = rand();
        for (let k = 0; k < 4; k++) {
          seed.set([sx, sy, sz], (i * 4 + k) * 3);
          corner.set([k & 1 ? 1 : -1, k < 2 ? 0 : 1], (i * 4 + k) * 2);
        }
        idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(seed, 3)); // per-drop seed in the position slot
      geo.setAttribute('corner', new THREE.BufferAttribute(corner, 2));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      this.rainU = {
        uTime: { value: 0 }, uCenter: { value: new THREE.Vector3(60, 10, 50) }, uBox: { value: new THREE.Vector3(64, 34, 64) },
        uVel: { value: new THREE.Vector3(-2.2, -15, 1.4) }, uLen: { value: 0.95 }, uOp: { value: 0 }, uColor: { value: new THREE.Color(1, 1, 1) },
      };
      const mat = new THREE.ShaderMaterial({
        uniforms: this.rainU, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
        vertexShader: [
          'attribute vec2 corner; uniform float uTime, uLen; uniform vec3 uCenter, uBox, uVel; varying float vAlong, vSide, vFade;',
          'void main() {',
          '  vec3 sd = position;',
          '  float sp = 0.8 + 0.4 * fract(sd.x * 91.7 + sd.z * 13.1);',
          '  vec3 lo = uCenter - 0.5 * uBox;',
          '  vec3 p = mod(sd * uBox + uVel * sp * uTime - lo, uBox) + lo;',
          '  vec3 dir = normalize(uVel);',
          '  float L = uLen * (0.65 + 0.7 * fract(sd.y * 57.3));',
          '  p -= dir * L * corner.y;',
          '  vec3 toCam = cameraPosition - p; float dist = length(toCam);',
          '  vec3 side = normalize(cross(dir, toCam / dist));',
          '  p += side * corner.x * max(0.006, dist * 0.00085);',
          '  vAlong = corner.y; vSide = corner.x;',
          // fade out right at the lens, toward the edges of the box and below the turf
          '  vFade = smoothstep(3.0, 12.0, dist) * (1.0 - smoothstep(0.62, 0.98, length((p - uCenter) / (0.5 * uBox)))) * step(0.0, p.y);',
          '  vFade *= mix(1.0, 0.6, smoothstep(25.0, 70.0, dist));',
          // and under the players' tunnel roof (walk-out): the mouth stays dry
          '  float tun = (1.0 - smoothstep(2.5, 2.9, abs(p.x - 60.0))) * (1.0 - smoothstep(3.3, 3.7, p.y))',
          '    * (1.0 - smoothstep(-5.7, -5.4, p.z)) * (1.0 - smoothstep(-0.5, -0.2, p.z));',
          '  vFade *= 1.0 - tun;',
          '  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);',
          '}',
        ].join('\n'),
        fragmentShader: [
          'uniform vec3 uColor; uniform float uOp; varying float vAlong, vSide, vFade;',
          'void main() {',
          '  float a = (1.0 - vSide * vSide) * mix(1.0, 0.25, vAlong) * vFade * uOp;',
          '  if (a < 0.004) discard;',
          '  gl_FragColor = vec4(uColor, a);',
          '  #include <tonemapping_fragment>',
          '  #include <encodings_fragment>',
          '}',
        ].join('\n'),
      });
      this.rain = new THREE.Mesh(geo, mat);
      this.rain.frustumCulled = false; this.rain.renderOrder = 9; this.rain.visible = false;
      this.scene.add(this.rain);
      // ripples: flat instanced rings that pop up at random places around the play, re-seeded every cycle in the shader
      const SN = this.splashN = 520;
      const sgeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
      const ss = new Float32Array(SN); for (let i = 0; i < SN; i++) ss[i] = rand();
      sgeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(ss, 1));
      this.splashU = { uTime: this.rainU.uTime, uCenter: { value: new THREE.Vector3(60, 0, 35) }, uOp: { value: 0 }, uColor: this.rainU.uColor };
      const smat = new THREE.ShaderMaterial({
        uniforms: this.splashU, transparent: true, depthWrite: false, fog: false,
        vertexShader: [
          'attribute float aSeed; uniform float uTime; uniform vec3 uCenter; varying vec2 vUv; varying float vK;',
          'float h1(float n) { return fract(sin(n) * 43758.5453); }',
          'void main() {',
          '  float per = 0.55 + 0.35 * h1(aSeed * 71.0);',
          '  float t = uTime / per + aSeed * 13.0, cyc = floor(t); vK = fract(t);',
          '  vec2 off = vec2(h1(cyc * 1.37 + aSeed * 91.1), h1(cyc * 2.11 + aSeed * 47.3)) - 0.5;',
          '  vec3 c = vec3(uCenter.x + off.x * 70.0, 0.03, uCenter.z + off.y * 46.0);',
          '  c.x = clamp(c.x, -2.0, 122.0); c.z = clamp(c.z, -2.0, 72.0);',
          '  float sz = 0.08 + vK * 0.5;',
          '  vUv = uv;',
          '  gl_Position = projectionMatrix * viewMatrix * vec4(c + position * sz, 1.0);',
          '}',
        ].join('\n'),
        fragmentShader: [
          'uniform vec3 uColor; uniform float uOp; varying vec2 vUv; varying float vK;',
          'void main() {',
          '  float r = length(vUv - 0.5) * 2.0;',
          '  float ring = smoothstep(0.55, 0.85, r) * (1.0 - smoothstep(0.85, 1.0, r)) + (1.0 - smoothstep(0.0, 0.35, r)) * (1.0 - smoothstep(0.0, 0.25, vK)) * 1.5;',
          '  float a = ring * (1.0 - vK) * uOp;',
          '  if (a < 0.004) discard;',
          '  gl_FragColor = vec4(uColor, a);',
          '  #include <tonemapping_fragment>',
          '  #include <encodings_fragment>',
          '}',
        ].join('\n'),
      });
      this.splash = new THREE.InstancedMesh(sgeo, smat, SN);
      const m4 = new THREE.Matrix4(); for (let i = 0; i < SN; i++) this.splash.setMatrixAt(i, m4);
      this.splash.frustumCulled = false; this.splash.renderOrder = 2; this.splash.visible = false;
      this.scene.add(this.splash);
      this.wetK = 0;
    }

    updateRain(g, dt) {
      // follow the game's weather (eased, so an intensity change mid-match doesn't pop)
      const tgt = this.weatherOf(g.__base || g);
      if (Math.abs(tgt - this.wetK) > 0.001 || this.snapWeather) {
        this.wetK += clamp(tgt - this.wetK, -dt * 0.25, dt * 0.25);
        if (this.snapWeather) this.wetK = tgt;
        this.applyAtmos(Math.abs(this.wetK - (this.envWet || 0)) > 0.2 || (this.snapWeather && this.wetK !== this.envWet));
      }
      this.snapWeather = false;
      const w = this.wetK, on = w > 0.02;
      this.rain.visible = this.splash.visible = on;
      // athletes look soaked: darker, glossier kit and skin
      for (const r of this.rigs) if (r.U && r.U.uWet) r.U.uWet.value = w * 0.9;
      if (!on) return;
      this.rainU.uTime.value = this.time;
      // streak box: from just in front of the lens to beyond the look-at point
      const cp = this.camera.position, fw = this._v3.subVectors(this.camLook, cp);
      const D = fw.length(); fw.normalize();
      const k = Math.min(30, D * 0.55);
      this.rainU.uCenter.value.set(cp.x + fw.x * k, Math.max(10, cp.y + fw.y * k), cp.z + fw.z * k);
      this.rainU.uBox.value.set(clamp(D * 1.25, 30, 70), 34, clamp(D * 1.25, 30, 70));
      this.splashU.uCenter.value.set(this.camLook.x, 0, this.camLook.z);
      this.splashU.uOp.value = 0.6 * w;
      // spray kicked up by running players
      for (const p of g.players) {
        const sp = Math.hypot(p.vx, p.vy);
        if (sp > 3.5 && Math.random() < dt * sp * 1.6 * w && this.particles.length < this.PMAX - 8) {
          for (let i = 0; i < 3; i++) this.particles.push({ x: p.x - p.vx * 0.04 + (Math.random() - 0.5) * 0.4, y: p.y - p.vy * 0.04 + (Math.random() - 0.5) * 0.4, z: 0.05, vx: -p.vx * 0.12 + (Math.random() - 0.5) * 1.2, vy: -p.vy * 0.12 + (Math.random() - 0.5) * 1.2, vz: 1.2 + Math.random() * 1.6, life: 0.35 + Math.random() * 0.2, color: '#c9d6e6' });
        }
      }
    }

    // a player loses their footing on the wet turf: spray and a few clods (main.js may route the engine's 'slip' event here)
    slip(x, y) {
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * Math.PI * 2, s = 1 + Math.random() * 3;
        this.particles.push({ x, y, z: 0.1, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: 1.5 + Math.random() * 2.5, life: 0.5 + Math.random() * 0.3, color: i % 3 ? '#cad6e4' : '#5a4a32' });
      }
    }

    // try celebration: a volley of fireworks in the scoring team's colours behind the try line — tight, quick, punchy
    celebrate(x, colors) {
      const end = x > 60 ? 124 : -4;
      for (let i = 0; i < 9; i++) {
        this.shells.push({ x: end + (Math.random() - 0.5) * 11, y: 8 + i * 8 + Math.random() * 3, z: 2, vx: (60 - end) * 0.04, vy: (Math.random() - 0.5) * 2, vz: 21 + Math.random() * 7,
          delay: i * 0.13 + Math.random() * 0.18, color: colors[i % colors.length] });
      }
    }
    updateFireworks(dt) {
      for (const s of this.shells) {
        if ((s.delay -= dt) > 0) continue;
        s.vz -= 9.8 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
        this.sparks.push({ x: s.x, y: s.y, z: s.z, vx: 0, vy: 0, vz: -1, life: 0.25, max: 0.25, c: [3, 2.2, 1.2] });
        if (s.vz < 3) {
          s.dead = true;
          setLin(this._pc, s.color);
          const c = [(this._pc.r + 0.15) * 3, (this._pc.g + 0.15) * 3, (this._pc.b + 0.15) * 3];
          for (let i = 0; i < 70; i++) {
            const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, sp = 7 + Math.random() * 4, r = Math.sqrt(1 - u * u);
            this.sparks.push({ x: s.x, y: s.y, z: s.z, vx: r * Math.cos(a) * sp, vy: r * Math.sin(a) * sp, vz: u * sp, life: 1.3 + Math.random() * 0.5, max: 1.8, c });
          }
        }
      }
      this.shells = this.shells.filter((s) => !s.dead);
      this.sparks = this.sparks.filter((p) => (p.life -= dt) > 0);
      if (this.sparks.length > this.FMAX) this.sparks.splice(0, this.sparks.length - this.FMAX);
      const P = this.fwPts.geometry.attributes.position, C = this.fwPts.geometry.attributes.color;
      this.sparks.forEach((p, i) => {
        p.vz -= 3.5 * dt; const f = Math.exp(-1.6 * dt); p.vx *= f; p.vy *= f; p.vz *= f;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        const k = Math.min(1, p.life / p.max * 1.4);
        P.array[i * 3] = p.x; P.array[i * 3 + 1] = p.z; P.array[i * 3 + 2] = p.y;
        C.array[i * 3] = p.c[0] * k; C.array[i * 3 + 1] = p.c[1] * k; C.array[i * 3 + 2] = p.c[2] * k;
      });
      P.needsUpdate = true; C.needsUpdate = true;
      this.fwPts.geometry.setDrawRange(0, this.sparks.length);
    }

    updateTrail(g, pos) {
      const b = g.ball, flying = b.state === 'air' || (b.state === 'anim');
      if (flying) { this.trail.push([pos.x, pos.y, pos.z]); if (this.trail.length > this.TRAIL) this.trail.shift(); }
      else if (this.trail.length) this.trail.shift();
      const P = this.trailPts.geometry.attributes.position, C = this.trailPts.geometry.attributes.color, n = this.trail.length;
      const warm = b.kicked || b.state === 'anim';
      for (let i = 0; i < n; i++) {
        const t = this.trail[i], k = (i + 1) / n * 0.55;
        P.array[i * 3] = t[0]; P.array[i * 3 + 1] = t[1]; P.array[i * 3 + 2] = t[2];
        C.array[i * 3] = k; C.array[i * 3 + 1] = k * (warm ? 0.85 : 0.95); C.array[i * 3 + 2] = k * (warm ? 0.55 : 1);
      }
      P.needsUpdate = true; C.needsUpdate = true;
      this.trailPts.geometry.setDrawRange(0, n);
    }

    // ================= public API (same as 2D Renderer) =================
    popup(text, team, big) {
      text = TX(text);
      const same = this.popups.find((p) => p.text === text);
      if (same) { same.t = Math.min(same.t, 0.2); return; }
      this.popups.push({ text, team, big, t: 0 });
      const small = this.popups.filter((p) => !p.big);
      if (small.length > 2) this.popups.splice(this.popups.indexOf(small[0]), 1);
    }

    burst(x, y, n, color) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, s = 1 + Math.random() * 4;
        this.particles.push({ x, y, z: 0.2, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: 2 + Math.random() * 3, life: 0.6 + Math.random() * 0.5, color });
      }
    }

    banner(text, color) { this.bannerState = { text: TX(text), color, t: 0 }; }


    // adaptive resolution: the rAF interval tells the display's refresh (its fast decile) and whether frames keep up.
    // When over a quarter of ~1.5 s of frames miss it, the 3D buffer steps down 10 % (never under 70 % of the budget
    // or dpr 1); after a long calm stretch it steps back up, waiting longer each time a step up had to be undone.
    govern() {
      const now = performance.now(), d = this.govT ? now - this.govT : 0;
      this.govT = now;
      if (!(d > 0) || d > 250 || this.quality === 'low' || this.dimmed) return;
      const G = this.gov || (this.gov = { dts: new Float32Array(96), sort: new Float32Array(96), i: 0, calm: 0, need: 4, raised: false });
      G.dts[G.i++] = d;
      if (G.i < G.dts.length) return;
      G.i = 0;
      G.sort.set(G.dts); G.sort.sort();
      const vs = Math.min(G.sort[9], 1000 / 58), slow = vs * 1.45;
      let miss = 0;
      for (let k = 0; k < G.dts.length; k++) if (G.dts[k] > slow) miss++;
      const k0 = this.resK || 1;
      if (miss > G.dts.length * 0.25 && k0 > 0.7 + 1e-6) {
        this.resK = Math.max(0.7, k0 - 0.1);
        if (G.raised) G.need = Math.min(40, G.need * 2);
        G.calm = 0; G.raised = false;
        this.refit();
      } else if (miss < G.dts.length * 0.03 && k0 < 1) {
        if (++G.calm >= G.need) { G.calm = 0; G.raised = true; this.resK = Math.min(1, k0 + 0.1); this.refit(); }
      } else G.calm = 0;
    }

    draw(g, dt, ui) {
      this.govern();
      this.lead = ui && ui.lead > 0 && !(g.hitStop > 0) ? Math.min(ui.lead, 1 / 60) : 0;
      this.time += dt;
      const base = g.__base || g;
      if (base !== this.game) {
        this.game = base; this.applyKits(g); this.snap = true; this.pitchKey = '';
        this.clearWear();
        // each fixture gets its own light: day, dusk or floodlit night (stable for a pairing)
        const h = hashStr(`${g.teamDefs[0].id}|${g.teamDefs[1].id}`);
        this.setTimeOfDay(this.menuMode ? 'day' : this.forceTod || ['day', 'dusk', 'night'][h % 3]);
        this.snapWeather = true;
        if (this.walk && this.walk.game !== base) this.walkoutEnd();
        if (this.peopleWanted && !this.people) { this.peopleWanted = false; try { this.bakePeople(); } catch (e) { console.warn('pitch-side people failed', e); } }
      }
      const key = `${g.teamDefs[0].id}|${g.teamDefs[1].id}|${g.teams[0].dir}|${kitOf(g, 0).main}|${kitOf(g, 1).main}|${this.fontGen}`;
      if (key !== this.pitchKey) { this.pitchKey = key; this.drawPitch(g); this.applyKits(g); }
      this.trackWear(g);
      if (!(this.walk && this.updateWalk(g, dt))) {
        this.updateCamera(g, dt);
        this.updatePlayers(g, dt);
        this.updateBall(g, dt);
        this.updateMarkers(g, dt);
      }
      this.updateRain(g, dt);
      this.updateParticles(dt);
      this.updateFireworks(dt);
      this.updatePyro(g, dt);
      this.updateStadium(g, dt);
      this.updateFloodShadows(g);
      this.patchStadAll();
      this.sky.position.copy(this.camera.position);
      this.skyU.uTime.value = this.time;
      if (this.usePost()) {
        this.updateDof(dt);
        this.post.grade.uniforms.uTime.value = this.time;
        // the RenderPass draws into readBuffer: keep that the multisampled target whatever the pass swaps did last frame
        if (this.sceneRT) { const c = this.post.comp; c.readBuffer = this.sceneRT; c.writeBuffer = c.renderTarget1 === this.sceneRT ? c.renderTarget2 : c.renderTarget1; }
        this.post.comp.render(dt);
      } else this.gl.render(this.scene, this.camera);
      this.drawOverlay(g, dt, ui);
    }

    // depth of field: on for replays, kick-off / try cinematics and the walk-out, eased in and out; focus on what the camera looks at
    updateDof(dt) {
      const P = this.post, U = P.dof.uniforms;
      const want = this.replayCam || this.cine || this.walk ? 1 : 0;
      this.dofK = this.snap ? want : lerp(this.dofK || 0, want, 1 - Math.exp(-(dt || 0) * 4));
      if (this.dofK < 0.02) { P.dof.enabled = false; return; }
      const W = Math.max(2, Math.floor(this.w * this.dpr / 2)), H = Math.max(2, Math.floor(this.h * this.dpr / 2));
      if (!this.depthRT) {
        this.depthRT = new THREE.WebGLRenderTarget(W, H, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, stencilBuffer: false });
        this.depthRT.depthTexture = new THREE.DepthTexture(W, H); this.depthRT.depthTexture.type = THREE.UnsignedIntType;
      } else if (this.depthRT.width !== W || this.depthRT.height !== H) this.depthRT.setSize(W, H);
      // depth pre-pass of the opaque scene (transparent cards, sprites, rain and lines are skipped)
      const gl = this.gl, hidden = [];
      this.scene.traverseVisible((o) => {
        if (o.isSprite || o.isPoints || o.isLine || (o.material && !Array.isArray(o.material) && o.material.transparent)) { o.visible = false; hidden.push(o); }
      });
      const prevRT = gl.getRenderTarget(), sm = gl.shadowMap.autoUpdate;
      gl.shadowMap.autoUpdate = false;

      gl.setRenderTarget(this.depthRT); gl.clear(true, true, false);
      gl.render(this.scene, this.camera);

      gl.setRenderTarget(prevRT); gl.shadowMap.autoUpdate = sm;
      for (const o of hidden) o.visible = true;
      U.tDepth.value = this.depthRT.depthTexture;
      U.uNear.value = this.camera.near; U.uFar.value = this.camera.far;
      U.uFocus.value = this.camera.position.distanceTo(this.camLook);
      U.uAperture.value = (this.walk ? 1.4 : 1.1) * this.dofK;
      U.uRes.value.set(this.w * this.dpr, this.h * this.dpr);
      U.uMaxBlur.value = 0.008 * this.h * this.dpr;
      P.dof.enabled = true;
    }

    // ================= tunnel walk-out: pre-match cinematic (main.js plays it before the line-up card) =================
    buildWalkout() {
      const S = this.scene;
      // inflatable players' tunnel from the tunnel mouth (z -5.5), over the boards, to the touchline
      const zf = -5.5, zt = -0.4, L = zt - zf;
      const skin = canvasTex(1024, 512, (ctx, w, h) => {
        ctx.fillStyle = '#111A2E'; ctx.fillRect(0, 0, w, h);
        const gr = ctx.createLinearGradient(0, 0, w, 0);
        gr.addColorStop(0, 'rgba(0,0,0,0.35)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.08)'); gr.addColorStop(1, 'rgba(0,0,0,0.35)');
        ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#E8B64C'; ctx.fillRect(w * 0.47, 0, w * 0.06, h); ctx.fillRect(w * 0.06, 0, w * 0.02, h); ctx.fillRect(w * 0.92, 0, w * 0.02, h);
        ctx.fillStyle = '#E5484D'; ctx.fillRect(w * 0.455, 0, w * 0.008, h); ctx.fillRect(w * 0.537, 0, w * 0.008, h);
        for (const [u, rot] of [[0.24, -Math.PI / 2], [0.76, Math.PI / 2]]) {
          ctx.save(); ctx.translate(u * w, h / 2); ctx.rotate(rot);
          ctx.fillStyle = '#F4EFE6'; ctx.font = `900 150px 'Unbounded', ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.scale(-1, 1); ctx.transform(1, 0, -0.14, 1, 0, 0); ctx.fillText('SEVENS', 0, 0, h * 0.95);
          ctx.restore();
        }
      });
      const tm = new THREE.MeshStandardMaterial({ map: skin, roughness: 0.42, metalness: 0, side: THREE.DoubleSide });
      tm.userData.envK = 1.1;
      const grp = new THREE.Group();
      const shell = new THREE.CylinderGeometry(1, 1, L, 32, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).scale(2.5, 3.5, 1);
      const sm = new THREE.Mesh(shell, tm); sm.position.set(60, 0, (zf + zt) / 2); sm.castShadow = true; grp.add(sm);
      const gold = new THREE.MeshStandardMaterial({ color: lin('#E8B64C'), roughness: 0.35, metalness: 0.4 });
      gold.userData.envK = 1.2;
      for (let z = zf + 0.4, i = 0; z <= zt + 0.01; z += 0.85, i++) {
        const last = z > zt - 0.85;
        const rib = new THREE.Mesh(new THREE.TorusGeometry(1, last ? 0.07 : 0.035, 6, 32, Math.PI).scale(2.5 + (last ? 0.08 : 0.03), 3.5 + (last ? 0.08 : 0.03), 1), gold);
        rib.position.set(60, 0, last ? zt : z); grp.add(rib);
      }
      // warm spill inside the arch: the players walk out readable, faces lit, against the dark shell
      for (const [lx, ly, lz, li] of [[60, 3.0, -2.2, 0.95], [60, 2.7, -4.8, 0.6]]) {
        const tl = new THREE.PointLight(0xffd9a6, li, 15, 2);
        tl.position.set(lx, ly, lz);
        grp.add(tl);
      }
      grp.visible = false;
      S.add(grp);
      this.tunnel = grp;
      // pyro: flame jets either side of the tunnel, flares in the stands, smoke
      // flame: overlapping soft blobs tapering to a tip, white-hot at the nozzle
      const flameTex = canvasTex(128, 512, (ctx, w, h) => {
        ctx.globalCompositeOperation = 'lighter';
        const rnd = rng(17);
        for (let i = 0; i < 28; i++) {
          const u = i / 27, y = h * (0.93 - u * 0.82), r = w * 0.4 * Math.pow(1 - u, 0.65) + 3, x = w / 2 + (rnd() - 0.5) * w * 0.12 * u;
          const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
          const a = 0.16 * (1 - u * 0.6);
          gr.addColorStop(0, `rgba(255,${Math.round(235 - u * 90)},${Math.round(170 - u * 140)},${a})`);
          gr.addColorStop(0.5, `rgba(255,${Math.round(150 - u * 70)},40,${a * 0.6})`);
          gr.addColorStop(1, 'rgba(200,40,10,0)');
          ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
        }
      });
      const glowTex = this.radialTex('rgba(255,255,255,1)', 'rgba(255,255,255,0)');
      this.jets = [];
      const nozzle = new THREE.MeshStandardMaterial({ color: lin('#22252c'), roughness: 0.5, metalness: 0.6 });
      for (const [x, z] of [[55.4, -1.4], [64.6, -1.4], [50, -3.2], [70, -3.2]]) {
        const sprites = [];
        for (let i = 0; i < 3; i++) {
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, color: new THREE.Color(1.7, 1.3, 1.0), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
          sp.visible = false; sp.renderOrder = 10; S.add(sp); sprites.push(sp);
        }
        const nz = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.5, 10), nozzle); nz.position.set(x, 0.25, z); nz.visible = false; S.add(nz);
        this.jets.push({ x, z, sprites, nz, k: 0 });
      }
      this.flareSprites = [];
      this.flareK = 0;
      const spots = (this.crowdSpots || []).filter((s) => s.row < 7);
      const rand = rng(31);
      for (let i = 0; i < 30 && spots.length; i++) {
        const s = spots[(rand() * spots.length) | 0];
        const red = rand() < 0.75;
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: red ? new THREE.Color(4, 0.7, 0.45) : new THREE.Color(4, 2.4, 0.8), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
        sp.position.copy(s.p).add(new THREE.Vector3(0, 1.95, 0)); sp.visible = false; sp.renderOrder = 10;
        S.add(sp); this.flareSprites.push({ sp, red, seed: rand() });
      }
      // smoke: soft point sprites with per-particle size and colour
      const SM = this.SMOKE = 700;
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SM * 3), 3));
      sg.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(SM), 1));
      sg.setAttribute('aCol', new THREE.BufferAttribute(new Float32Array(SM * 4), 4));
      sg.setDrawRange(0, 0);
      const puff = canvasTex(128, 128, (ctx, w) => {
        const rnd = rng(9);
        for (let i = 0; i < 22; i++) {
          const x = w / 2 + (rnd() - 0.5) * w * 0.4, y = w / 2 + (rnd() - 0.5) * w * 0.4, r = w * (0.16 + rnd() * 0.18);
          const gr = ctx.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = gr; ctx.fillRect(0, 0, w, w);
        }
      });
      this.smokeU = { uTex: { value: puff }, uScale: { value: 400 } };
      this.smokePts = new THREE.Points(sg, new THREE.ShaderMaterial({
        uniforms: this.smokeU, transparent: true, depthWrite: false,
        vertexShader: 'attribute float aSize; attribute vec4 aCol; uniform float uScale; varying vec4 vCol; void main() { vCol = aCol; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSize * uScale / max(0.5, -mv.z); gl_Position = projectionMatrix * mv; }',
        fragmentShader: 'uniform sampler2D uTex; varying vec4 vCol; void main() { float a = texture2D(uTex, gl_PointCoord).a * vCol.a; if (a < 0.003) discard; gl_FragColor = vec4(vCol.rgb, a); \n#include <tonemapping_fragment>\n#include <encodings_fragment>\n}',
      }));
      this.smokePts.frustumCulled = false; this.smokePts.renderOrder = 11;
      S.add(this.smokePts);
      this.smoke = [];
    }

    // public: play the walk-out for this game, then call done() (also called when skipped with walkoutEnd())
    walkout(g, done) {
      if (this.walk) this.walkoutEnd(true);
      const base = g.__base || g;
      const W = { game: base, t: 0, T: 13, shot: -1, cut: 0, done, pl: [] };
      const fakeBall = { x: 60, y: 10, z: 0, vx: 0, vy: 0, vz: 0, state: 'dead', carrier: null, spin: 0 };
      const proxies = [];
      for (const team of [0, 1]) {
        const side = g.teams[team].dir > 0 ? -1 : 1;
        const cx = 60 + side * 0.85;
        const mine = g.players.filter((p) => p.team === team).sort((a, b) => a.num - b.num);
        mine.forEach((p, k) => {
          const pts = [[cx, -6.0 - k * 1.45], [cx, 0.6], [cx + side * (1.2 + k * 0.7), 3 + k * 0.35], [p.x, p.y]];
          const seg = []; let tot = 0;
          for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(l); tot += l; }
          const pr = Object.create(p);
          Object.assign(pr, { x: pts[0][0], y: pts[0][1], vx: 0, vy: 0, fx: 0, fy: 1, sprint: false, down: 0, dive: 0, held: null, bind: null, fend: 0, passAnim: 0, kickCharge: 0, kickAnim: 0, step: 0 });
          proxies.push(pr);
          W.pl.push({ p, pr, pts, seg, tot, walk: seg[0] + 1.2, s: 0, v: 0, face: g.teams[team].dir });
        });
      }
      W.fg = Object.create(g);
      Object.assign(W.fg, { state: 'walkout', ball: fakeBall, players: proxies, contact: null, ruck: null, conv: null, tryInfo: null, hitStop: 0, prompts: null });
      this.walk = W;
      this.tunnel.visible = true;
      if (this.tunnelFlag) this.tunnelFlag.visible = false;
      for (const j of this.jets) j.nz.visible = true;
      for (const r of this.rigs) r.lastX = undefined;
      this.snap = true;
    }

    walkoutEnd(silent) {
      const W = this.walk;
      if (!W) return;
      this.walk = null;
      this.tunnel.visible = false;
      if (this.tunnelFlag) this.tunnelFlag.visible = true;
      for (const j of this.jets) { j.nz.visible = false; j.k = 0; for (const s of j.sprites) s.visible = false; }
      this.cine = false; this.snap = true; this.fovK = 1;
      this.ballMesh.visible = true;
      for (const r of this.rigs) r.lastX = undefined;
      if (!silent && W.done) W.done();
    }

    placeCam(pos, look, fov) {
      const c = this.camera;
      if (Math.abs(c.fov - fov) > 0.01) { c.fov = fov; c.updateProjectionMatrix(); }
      this.fovK = fov / this.baseFov;
      c.position.copy(pos); c.lookAt(look);
      if (c.position.z > 74 && c.position.y > 8) c.layers.disable(3); else c.layers.enable(3);
      this.camPos.copy(pos); this.camLook.copy(look);
      const sx = Math.round(look.x / 0.5) * 0.5, sz = Math.round(look.z / 0.5) * 0.5;
      this.sun.target.position.set(sx, 0, sz); this.sun.position.copy(this.sun.target.position).add(this.sunOffset);
      this.fill.target.position.set(sx, 0, sz); this.fill.position.copy(this.fill.target.position).add(this.fillOffset);
    }

    updateWalk(g, dt) {
      const W = this.walk;
      W.t += dt;
      const t = W.t;
      if (t >= W.T) { this.walkoutEnd(); return false; }
      this.cine = true; this.lead = 0;
      // players: walk out of the tunnel in two columns, then jog to their kick-off spots
      for (const w of W.pl) {
        const left = w.tot - w.s;
        let vt = w.s < w.walk ? 1.9 : 5.0;
        if (left < 4) vt = Math.min(vt, left * 1.3);
        w.v += (vt - w.v) * Math.min(1, dt * 2.5);
        w.s = Math.min(w.tot, w.s + w.v * dt);
        let s = w.s, i = 0;
        while (i < w.seg.length - 1 && s > w.seg[i]) { s -= w.seg[i]; i++; }
        const a = w.pts[i], b = w.pts[i + 1], k = w.seg[i] > 0 ? Math.min(1, s / w.seg[i]) : 1;
        const dx = b[0] - a[0], dy = b[1] - a[1], dl = Math.hypot(dx, dy) || 1;
        const pr = w.pr;
        pr.x = a[0] + dx * k; pr.y = a[1] + dy * k;
        if (left > 0.05) { pr.fx = dx / dl; pr.fy = dy / dl; pr.vx = pr.fx * w.v; pr.vy = pr.fy * w.v; }
        else { pr.fx += (w.face - pr.fx) * Math.min(1, dt * 3); pr.fy *= 1 - Math.min(1, dt * 3); pr.vx = pr.vy = 0; }
      }
      const shot = t < 4.4 ? 0 : t < 8.6 ? 1 : 2;
      if (shot !== W.shot) {
        W.shot = shot; W.cut = t;
        if (shot === 2) {
          // fireworks over the roofs as the teams fan out
          const k0 = kitOf(g, 0), k1 = kitOf(g, 1), cols = [k0.main, k1.main, '#E8B64C', '#F4EFE6'];
          for (let i = 0; i < 10; i++) this.shells.push({ x: 20 + i * 9 + Math.random() * 4, y: -26 + Math.random() * 4, z: 24, vx: 0, vy: 2, vz: 16 + Math.random() * 5, delay: i * 0.22 + Math.random() * 0.2, color: cols[i % cols.length] });
        }
      }
      // the ball follows the camera so heads turn toward the lens
      const fb = W.fg.ball; fb.x = this.camPos.x; fb.y = this.camPos.z;
      this.updatePlayers(W.fg, dt);
      this.ballMesh.visible = this.ballBlob.visible = this.ballGhost.visible = false;
      this.trail.length = 0; this.trailPts.geometry.setDrawRange(0, 0);
      this.updateMarkers(W.fg, dt);
      // cameras: low at the tunnel mouth, a crane over the touchline, a wide sweep of the bowl
      const ease = (u) => u * u * (3 - 2 * u);
      const pos = this._v.set(0, 0, 0), look = this._v2.set(0, 0, 0);
      let fov = 30;
      if (shot === 0) {
        pos.set(62.4 - 0.22 * t, 1.2 + 0.05 * t, 5.0 + 0.32 * t); look.set(60, 1.55, -4.0 + 0.3 * t); fov = 30;
      } else if (shot === 1) {
        const u = ease((t - 4.4) / 4.2);
        pos.set(60 + lerp(-15, -4, u), lerp(2.4, 11, u), lerp(14, 19, u)); look.set(60 + lerp(-3, 1, u), lerp(1.6, 4, u), lerp(-1, -5, u)); fov = 40;
      } else {
        const u = ease((t - 8.6) / 4.4), a = lerp(-0.7, 0.1, u);
        pos.set(60 + Math.sin(a) * 52, lerp(30, 22, u), 30 + Math.cos(a) * 44); look.set(60 - Math.sin(a) * 10, 2, 24); fov = 44;
      }
      if (this.w < this.h) fov *= 1.5; // portrait: wider
      this.placeCam(pos, look, fov);
      return true;
    }

    updatePyro(g, dt) {
      const W = this.walk, t = W ? W.t : 0;
      // a try: two short punchy jet bursts around the mob moment — full for the home side, tamed down for the away
      const tT = !W && g.state === 'try' && g.tryInfo ? g.stateT : -1;
      const tryJet = (tT > 0.1 && tT < 0.7) || (tT > 1.35 && tT < 1.95);
      // jets fire in bursts during the walk-out
      const fire = (!!W && ((t > 0.9 && t < 2.1) || (t > 3.4 && t < 4.2) || (t > 6.4 && t < 7.5) || (t > 9.4 && t < 10.1))) || tryJet;
      const amp = fire ? (tryJet && g.tryInfo && g.tryInfo.team === 1 ? 0.7 : 1) : 0;
      for (const j of this.jets) {
        j.k += (amp - j.k) * Math.min(1, dt * (fire ? 18 : 7));
        const on = j.k > 0.02;
        j.sprites.forEach((sp, i) => {
          sp.visible = on;
          if (!on) return;
          const h = (5.2 + Math.random() * 1.6 - i * 1.1) * j.k, w = (1.05 + Math.random() * 0.3 - i * 0.15) * j.k;
          sp.scale.set(w, h, 1);
          sp.position.set(j.x + (Math.random() - 0.5) * 0.25 * i, 0.5 + h * 0.46, j.z + (Math.random() - 0.5) * 0.25 * i);
          sp.material.opacity = 0.75 + Math.random() * 0.25;
        });
        if (fire && dt > 0) {
          for (let i = 0; i < (tryJet ? 2 : 3); i++) this.sparks.push({ x: j.x, y: j.z, z: 1 + Math.random() * 3, vx: (Math.random() - 0.5) * 3, vy: (Math.random() - 0.5) * 3, vz: 5 + Math.random() * 6, life: 0.6 + Math.random() * 0.5, max: 1.1, c: [3, 1.5, 0.45] });
          // short bursts, no smokescreens
          if (Math.random() < dt * (tryJet ? 6 : 12)) this.smoke.push({ x: j.x, y: 5.5 * j.k, z: j.z, vx: (Math.random() - 0.5) * 0.6, vy: 1.6, vz: (Math.random() - 0.5) * 0.6, s: 1.6, gs: 2.2, a: 0.16, life: 2.4, max: 2.4, c: [0.62, 0.6, 0.6] });
        }
      }
      // flares in the stands: lit for the walk-out and after a try (half strength for an away try), then burn down
      if (W) this.flareK = Math.min(1, this.flareK + dt * (t > 1.2 ? 0.8 : 0));
      else this.flareK = Math.max(0, this.flareK - dt / 9);
      if (!W && g.state === 'try' && g.stateT < 0.2) this.flareK = Math.max(this.flareK, g.tryInfo && g.tryInfo.team === 1 ? 0.5 : 0.95);
      const fk = this.flareK;
      for (const f of this.flareSprites) {
        f.sp.visible = fk > 0.01;
        if (!f.sp.visible) continue;
        const fl = 0.7 + 0.3 * Math.sin(this.time * 23 + f.seed * 50) * Math.sin(this.time * 7.3 + f.seed * 9);
        f.sp.scale.setScalar((1.2 + 0.5 * fl) * fk);
        f.sp.material.opacity = fk * fl;
        if (dt > 0 && Math.random() < dt * 1.2 * fk) {
          const p = f.sp.position;
          this.smoke.push({ x: p.x, y: p.y + 0.3, z: p.z, vx: 0.5 + Math.random() * 0.4, vy: 0.9 + Math.random() * 0.5, vz: (Math.random() - 0.5) * 0.4, s: 0.9, gs: 1.4, a: 0.16, life: 3.5, max: 3.5, c: f.red ? [0.85, 0.36, 0.33] : [0.85, 0.66, 0.4] });
        }
      }
      // smoke update
      if (this.smoke.length > this.SMOKE) this.smoke.splice(0, this.smoke.length - this.SMOKE);
      const night = this.tod === 'night', L = night ? 0.55 : this.tod === 'dusk' ? 0.8 : 1;
      const P = this.smokePts.geometry.attributes.position, Sz = this.smokePts.geometry.attributes.aSize, C = this.smokePts.geometry.attributes.aCol;
      let n = 0;
      for (const s of this.smoke) {
        if ((s.life -= dt) <= 0) continue;
        s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; s.vy *= 1 - dt * 0.25; s.s += s.gs * dt;
        const u = 1 - s.life / s.max, a = s.a * Math.min(1, u * 6) * (1 - u);
        P.array[n * 3] = s.x; P.array[n * 3 + 1] = s.y; P.array[n * 3 + 2] = s.z;
        Sz.array[n] = s.s;
        C.array[n * 4] = s.c[0] * L; C.array[n * 4 + 1] = s.c[1] * L; C.array[n * 4 + 2] = s.c[2] * L; C.array[n * 4 + 3] = a;
        n++;
      }
      this.smoke = this.smoke.filter((s) => s.life > 0);
      this.smokePts.geometry.setDrawRange(0, n);
      P.needsUpdate = Sz.needsUpdate = C.needsUpdate = true;
      this.smokeU.uScale.value = (this.h * (this.dpr || 1)) / (2 * Math.tan((this.camera.fov * DEG) / 2));
    }

    // letterbox, cut dips, titles: the walk-out's broadcast graphics
    drawWalkOverlay(g) {
      const ctx = this.ctx, W = this.walk, t = W.t, w = this.w, h = this.h;
      const bar = Math.round(h * 0.085 * Math.min(1, t / 0.6));
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, bar); ctx.fillRect(0, h - bar, w, bar);
      const k0 = kitOf(g, 0), k1 = kitOf(g, 1), d0 = g.teamDefs[0], d1 = g.teamDefs[1];
      const sc = Math.min(1, w / 900);
      const fadeIn = (t0, d = 0.4) => clamp((t - t0) / d, 0, 1);
      ctx.save();
      if (W.shot === 0) {
        const a = fadeIn(0.5);
        ctx.globalAlpha = a;
        ctx.translate(22, bar + 18); ctx.scale(sc, sc);
        ctx.fillStyle = PAL.crimson; slant(ctx, 0, 0, 62, 26, 5); ctx.fill();
        ctx.fillStyle = PAL.ivory; ctx.font = `400 20px ${DISPLAY}`; ctx.textBaseline = 'middle'; ctx.fillText(TX('LIVE'), 14, 14);
        ctx.fillStyle = 'rgba(10,14,26,0.82)'; slant(ctx, 66, 0, 220, 26, 5); ctx.fill();
        ctx.fillStyle = PAL.ivory; ctx.fillText(TX('RUGBY SEVENS ARENA'), 82, 14);
      } else if (W.shot === 1) {
        const a = fadeIn(4.7, 0.35), x = 26 + (1 - a) * -40, y = h - bar - 96 * sc;
        ctx.globalAlpha = a;
        ctx.translate(x, y); ctx.scale(sc, sc);
        const tw = 300;
        ctx.fillStyle = 'rgba(10,14,26,0.9)'; slant(ctx, 0, 0, tw * 2 + 70, 64, 10); ctx.fill();
        ctx.fillStyle = k0.main; slant(ctx, 0, 0, 12, 64, 10); ctx.fill();
        ctx.fillStyle = k1.main; slant(ctx, tw * 2 + 58, 0, 12, 64, 10); ctx.fill();
        ctx.fillStyle = PAL.gold; ctx.fillRect(10, 60, tw * 2 + 50, 4);
        ctx.font = `400 40px ${DISPLAY}`; ctx.textBaseline = 'middle'; ctx.fillStyle = PAL.ivory;
        ctx.textAlign = 'right'; ctx.fillText(String(d0.name).toUpperCase(), tw + 6, 33, tw - 20);
        ctx.textAlign = 'center'; ctx.fillStyle = PAL.gold; ctx.fillText('v', tw + 35, 33);
        ctx.textAlign = 'left'; ctx.fillStyle = PAL.ivory; ctx.fillText(String(d1.name).toUpperCase(), tw + 64, 33, tw - 20);
        ctx.font = `600 13px ${BODY}`; ctx.fillStyle = 'rgba(244,239,230,0.7)'; ctx.textAlign = 'left';
        ctx.fillText(TX('THE TEAMS ARE OUT'), 14, -12);
      } else {
        const a = fadeIn(8.9, 0.5);
        ctx.globalAlpha = a;
        ctx.translate(w / 2, h * 0.42); ctx.scale(sc, sc);
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = PAL.gold; ctx.font = `600 15px ${BODY}`; ctx.fillText(TX('K I C K - O F F'), 0, -52);
        ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 18;
        ctx.fillStyle = PAL.ivory; ctx.font = `400 64px ${DISPLAY}`;
        ctx.fillText(`${String(d0.short || d0.name).toUpperCase()}  v  ${String(d1.short || d1.name).toUpperCase()}`, 0, 0, w / sc - 40);
        ctx.shadowBlur = 0;
        const wk = this.wetK || 0, tod = this.tod;
        const cond = `${TX(tod === 'night' ? 'Under the floodlights' : tod === 'dusk' ? 'Evening kick-off' : 'Afternoon kick-off')}${wk > 0.5 ? TX(' · Heavy rain') : wk > 0.02 ? TX(' · Showers') : ''}`;
        ctx.fillStyle = 'rgba(244,239,230,0.75)'; ctx.font = `500 16px ${BODY}`; ctx.fillText(cond, 0, 46);
        ctx.fillStyle = k0.main; ctx.fillRect(-120, 70, 116, 4); ctx.fillStyle = k1.main; ctx.fillRect(4, 70, 116, 4);
      }
      ctx.restore();
      // skip hint
      ctx.save(); ctx.globalAlpha = 0.65 * Math.min(1, t / 1.2);
      ctx.fillStyle = PAL.ivory; ctx.font = `500 ${this.w < 600 ? 11 : 13}px ${BODY}`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText(TX(this.touchUI ? 'Tap to skip' : 'Press any key to skip'), w - 22, h - bar / 2);
      ctx.restore();
      // dip on each cut, fade in at the start and out at the end — into the navy the line-up card sits on, so the handoff reads as one fade
      const dip = Math.max(t < 0.5 ? 1 - t / 0.5 : 0, W.cut > 0 ? 1 - (t - W.cut) / 0.28 : 0, (t - (W.T - 0.45)) / 0.45);
      if (dip > 0) { ctx.fillStyle = `rgba(5,8,15,${clamp(dip, 0, 1)})`; ctx.fillRect(0, 0, w, h); }
    }

    updateStadium(g, dt) {
      const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
      this.crowdU.uT.value = this.time;
      const tryOn = g.state === 'try';
      const U = this.crowdU;
      // the section angles follow the try: the end it was scored at, and the away support's pocket there
      if (tryOn && g.tryInfo && this.dejTry !== g.tryInfo) {
        this.dejTry = g.tryInfo;
        this.trySide = g.tryInfo.team;
        // the conceding captain (top-rated man on the pitch) claps his side off alone
        let best = null;
        for (const q of g.players) if (q.team !== g.tryInfo.team && !q.off && (!best || (q.ovr || 0) > (best.ovr || 0))) best = q;
        this.dejCap = best ? best.id : -1;
      }
      if (!tryOn) this.dejTry = null;
      if (tryOn && g.tryInfo) {
        const ang = Math.atan2(g.tryInfo.x - 60, g.tryInfo.y - 35);
        U.uHot.value = ang; U.uPocket.value = ang;
      }
      // team 0 is the human side: the home bowl erupts for them; an away try only lifts their pocket
      const side = tryOn && g.tryInfo ? g.tryInfo.team : g.state === 'conversion' && g.conv ? g.conv.team : this.trySide;
      const home = side !== 1;
      // the Mexican wave sweeps the stands for a few seconds after a home try; an away try gets none
      if (tryOn && home && this.waveT >= 50) this.waveT = 0;
      if (this.waveT < 50) this.waveT += dt;
      U.uWave.value = this.waveT;
      const convUp = g.state === 'conversion' && g.conv && g.conv.phase === 'done' && g.conv.result;
      const ex = this.walk ? 0.95 : tryOn ? (home ? 1 : 0.1) : this.flareK > 0.3 ? (home ? 0.5 : 0.18) : convUp ? (home ? 0.85 : 0.12) : g.state === 'play' && g.ball.carrier && Math.abs(g.ball.carrier.x - (g.dir(g.ball.carrier.team) > 0 ? F.TRY_HI : F.TRY_LO)) < 15 ? (g.ball.carrier.team === 0 ? 0.35 : 0.15) : 0.07;
      // eruptions snap up, the let-down eases away
      U.uE.value += (ex - U.uE.value) * Math.min(1, dt * (ex > U.uE.value ? 4.5 : 2.2));
      // the rows near the try jump hardest; the away pocket alone when they score
      const hotT = tryOn ? (home ? 1 : 0.3) : 0, pkT = tryOn && !home ? 0.85 : 0;
      U.uHotE.value += (hotT - U.uHotE.value) * Math.min(1, dt * 3);
      U.uPocketE.value += (pkT - U.uPocketE.value) * Math.min(1, dt * 3);
      // camera flashes: phones and compacts popping in the stands while they are up
      const eNow = U.uE.value;
      const rate = tryOn ? (home ? 44 : 10) : eNow > 0.55 ? (eNow - 0.55) * 28 : 0;
      const spots = this.crowdSpots;
      this.flashAcc += rate * dt;
      while (this.flashAcc >= 1 && spots && spots.length) {
        this.flashAcc -= 1;
        let s = null;
        for (let t = 0; t < 5; t++) {
          const c = spots[(Math.random() * spots.length) | 0];
          if (!tryOn) { s = c; break; }
          const da = Math.abs(wrap(Math.atan2(c.p.x - 60, c.p.y - 35) - U.uPocket.value));
          if (home ? da < 1.25 : da < 0.5) { s = c; break; }
        }
        if (s) this.flashes.push({ x: s.p.x, y: s.p.y + 0.9 + Math.random() * 0.5, z: s.p.z, t: 0, max: 0.09 + Math.random() * 0.09 });
      }
      const FP = this.flashPts.geometry.attributes.position, FC = this.flashPts.geometry.attributes.color;
      let fn = 0;
      for (const f of this.flashes) {
        f.t += dt;
        if (f.t > f.max) continue;
        FP.array[fn * 3] = f.x; FP.array[fn * 3 + 1] = f.y; FP.array[fn * 3 + 2] = f.z;
        const b = 5 * Math.max(0, 1 - f.t / f.max);
        FC.array[fn * 3] = b; FC.array[fn * 3 + 1] = b; FC.array[fn * 3 + 2] = b * 0.92;
        fn++;
      }
      this.flashes = this.flashes.filter((f) => f.t <= f.max);
      FP.needsUpdate = FC.needsUpdate = true;
      this.flashPts.geometry.setDrawRange(0, fn);
      // LED boards: scroll the ads; flash the scorers' colours during a try
      if (tryOn && g.tryInfo) {
        this.tryBoards(kitOf(g, g.tryInfo.team), g.teams[g.tryInfo.team].name);
        this.ledMat.map = this.tryAdTex;
        this.tryAdTex.offset.x = (this.time * 0.12) % 1;
      } else {
        this.ledMat.map = this.adTex;
        this.adTex.offset.x = (this.time * 0.02) % 1;
      }
      this.fascia.material.map.offset.x = (this.time * 0.015) % 1;
      this.drawScreen(g);
      if (this.ledU) this.ledU.value = this.time;
      // flag posts: hinged poles lean into the wind, the cloth ripples — rain brings faster, harder gusts
      if (this.cornerFlags) {
        const w = this.wetK || 0, t = this.time;
        const f = 1.7 + 3.4 * w, amp = (0.05 + 0.08 * w);
        for (const cf of this.cornerFlags) {
          const a = t * f + cf.ph;
          if (cf.top) cf.grp.rotation.z = Math.sin(a) * 0.28 * cf.k; // post-top pennants just spin on the pole
          else {
            cf.grp.rotation.z = Math.sin(a) * amp * cf.k;
            cf.grp.rotation.x = Math.cos(a * 0.72 + 1.3) * amp * 0.6 * cf.k;
          }
          const pos = cf.fl.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            const u = cf.base[i * 3] / cf.fw;
            pos.setZ(i, Math.sin(u * 4.5 - t * (7 + 7 * w) + cf.ph) * 0.05 * u * (0.55 + cf.k));
          }
          pos.needsUpdate = true;
        }
      }
      // flood flares: brighter when the lamp faces the camera, with a slow filament breathe
      if (this.floodGlows[0].visible) {
        const cp = this.camera.position;
        for (let i = 0; i < this.floodHeads.length; i++) {
          const hp = this.floodHeads[i], d = this._v3.set(60, 0, 35).sub(hp).normalize(), toCam = this._v.copy(cp).sub(hp).normalize();
          const k = clamp(d.dot(toCam), 0, 1);
          const br = 1 + 0.035 * Math.sin(this.time * 8.5 + i * 2.1);
          this.floodGlows[i * 2].scale.setScalar((18 + 26 * k) * br);
          this.floodGlows[i * 2 + 1].scale.set((40 + 80 * k * k) * br, (3 + 3 * k) * br, 1);
          this.floodGlows[i * 2 + 1].material.opacity = this.floodGlows[i * 2].material.opacity * k * k;
        }
      }
    }

    // ================= per-frame updates =================
    // ---------- replay camera ----------
    // Every shot frames the action: the ball, whoever carries it (or the pass receiver while it is in the air) and, in a try
    // replay, the scorer once he is near the ball. The framing centre follows a critically damped spring, the FOV is solved
    // each frame so all those points sit inside the central 60 % of the picture, and a shot that cannot do that (too close,
    // subject behind the lens, camera outside the bowl) hard-cuts to a safe broadcast follow cam. Cuts are clean (snap).
    replayPoints(g) {
      const b = g.ball, base = g.__base || g, pts = this._rpPts || (this._rpPts = []);
      pts.length = 0;
      const add = (x, h, y) => pts.push({ x, y: h, z: y }); // three.js axes: field x, height, field y
      const lead = b.carrier || null;
      add(b.x, clamp(b.z || 0, 0.3, 30), b.y);
      if (lead) add(lead.x, 1.0, lead.y);
      else if (b.target && b.state === 'air') add(b.target.x, 1.0, b.target.y);
      let sc = null;
      if ((base.state === 'try' || base.state === 'conversion') && base.tryInfo && base.tryInfo.scorer) {
        const i = base.players.indexOf(base.tryInfo.scorer);
        sc = i >= 0 ? g.players[i] : null;
      }
      if (sc && sc !== lead && Math.hypot(sc.x - b.x, sc.y - b.y) < 24) add(sc.x, 1.0, sc.y);
      let cx = 0, cy = 0, cz = 0;
      for (const p of pts) { cx += p.x; cy += p.y; cz += p.z; }
      cx /= pts.length; cy /= pts.length; cz /= pts.length;
      let spread = 0;
      for (const p of pts) spread = Math.max(spread, Math.hypot(p.x - cx, p.z - cz));
      return { pts, cx, cy: clamp(cy, 0.8, 4), cz, spread };
    }

    // the vertical tan(fov/2) that puts every point inside `frac` of the frame from camera `pos` looking at `look`;
    // Infinity when a point is behind (or too close to) the lens
    frameTan(pos, look, pts, frac) {
      const f = this._rf || (this._rf = new THREE.Vector3()), r = this._rr || (this._rr = new THREE.Vector3()), u = this._ru || (this._ru = new THREE.Vector3());
      f.copy(look).sub(pos).normalize();
      r.set(-f.z, 0, f.x).normalize(); // f × up
      u.crossVectors(r, f);
      const asp = this.camera.aspect || 1.6;
      let t = 0;
      for (const p of pts) {
        const dx = p.x - pos.x, dy = p.y - pos.y, dz = p.z - pos.z;
        const zv = dx * f.x + dy * f.y + dz * f.z;
        if (zv < 2) return Infinity;
        const xv = dx * r.x + dy * r.y + dz * r.z, yv = dx * u.x + dy * u.y + dz * u.z;
        t = Math.max(t, Math.abs(yv) / zv / frac, Math.abs(xv) / zv / frac / asp);
      }
      return t;
    }

    // true when the goal posts (padded uprights or the crossbar) stand between the lens and any of the points
    postsBlock(pos, pts) {
      for (const p of pts) {
        const dx = p.x - pos.x, dy = p.y - pos.y, dz = p.z - pos.z, l2 = dx * dx + dz * dz;
        for (const X of [10, 110]) {
          for (const Z of [32.2, 37.8]) {
            // closest approach of the sight line to the upright, in plan
            const t = l2 > 1e-6 ? clamp(((X - pos.x) * dx + (Z - pos.z) * dz) / l2, 0, 1) : 0;
            if (t <= 0.02 || t >= 0.98) continue;
            const ex = pos.x + dx * t - X, ez = pos.z + dz * t - Z, y = pos.y + dy * t, d = Math.hypot(ex, ez);
            if ((y < 2.3 && d < 0.75) || (y < 16 && d < 0.25)) return true;
            // close to the lens the padded upright fills a big slice of the frame even beside the sight line
            const near = t * Math.sqrt(l2 + dy * dy);
            if (near < 16 && y < 2.6 && d < 0.75 + near * 0.11) return true;
          }
          // the crossbar: where the line crosses the goal plane
          if (Math.abs(dx) > 1e-6) {
            const t = (X - pos.x) / dx;
            if (t > 0.02 && t < 0.98) {
              const y = pos.y + dy * t, z = pos.z + dz * t;
              if (Math.abs(y - 3) < 0.35 && z > 32 && z < 38) return true;
            }
          }
        }
      }
      return false;
    }

    // true when a player's body would stand right in front of the lens (a shirt filling half the replay)
    bodyBlock(g, pos, look) {
      const fx = look.x - pos.x, fz = look.z - pos.z, fl = Math.hypot(fx, fz) || 1;
      for (const p of g.players) {
        if (p.off) continue;
        const dx = p.x - pos.x, dz = p.y - pos.z, along = (dx * fx + dz * fz) / fl;
        if (along > -0.5 && along < 6 && Math.abs(dx * fz - dz * fx) / fl < 1.0 + along * 0.3) return true;
      }
      return false;
    }

    // camera position for one replay shot around the damped centre C; null when the shot can't be placed
    replayShotPos(kind, C, spread, ad, sd, out) {
      if (kind === 'side') {
        // low touchline tracking, a little behind the runner
        const dist = clamp(15 + spread * 1.1, 15, 32);
        let z = C.z + sd * dist;
        if (z > 75.5 || z < -5) z = C.z - sd * dist;
        if (z > 75.5 || z < -5) return null;
        return out.set(clamp(C.x - ad * dist * 0.3, -8, 128), 2.6, z);
      }
      if (kind === 'end') {
        // end-on from behind the dead-ball line: the runner coming at the lens
        const x = (ad > 0 ? 110 : 10) + ad * 11;
        if (Math.abs(x - C.x) < 10) return null;
        return out.set(x, 1.9, clamp(lerp(C.z, 35, 0.35) + sd * 3, 4, 66)); // under the bar
      }
      if (kind === 'high') {
        // spider-cam up behind the play
        return out.set(clamp(C.x - ad * (9 + spread * 0.5), -8, 128), 10 + spread * 0.25, clamp(C.z + sd * 3, -4, 74));
      }
      // 'wide': safe broadcast follow cam from above the near stand
      const L = 24 + spread * 1.4;
      return out.set(C.x - ad * 2, C.y + L * 0.47, C.z + L * 0.88);
    }

    replayCamera(g, dt, pos, look) {
      const rc = this.replayCam, base = g.__base || g;
      const ti = base.tryInfo && (base.state === 'try' || base.state === 'conversion') ? base.tryInfo : null;
      const b = g.ball, own = b.carrier ? b.carrier.team : b.lastTeam != null ? b.lastTeam : ti ? ti.team : 0;
      const ad = ti ? g.dir(ti.team) : g.dir(own) || 1, sd = rc.side || 1;
      const S = this.replayPoints(g);
      const SHOTS = ['side', 'end', 'high'];
      const MAXT = Math.tan(34 * DEG), MINF = 2.6; // widest lens; tightest framing (half-height in metres at the subject)
      let cut = false;
      if (rc.age == null) { rc.age = 0; rc.shotT = 0; rc.i = 0; rc.kind = null; }
      else { rc.age += dt; rc.shotT += dt; }
      // the subject's velocity (smoothed) feeds the spring forward, so a fast break isn't trailed by the lens
      const jump = !rc.C || Math.hypot(S.cx - rc.raw.x, S.cz - rc.raw.z) > 6; // the clip starting / a new clip
      if (!jump && dt > 0) {
        const k = 1 - Math.exp(-dt * 5);
        rc.vel.x += ((S.cx - rc.raw.x) / dt - rc.vel.x) * k;
        rc.vel.z += ((S.cz - rc.raw.z) / dt - rc.vel.z) * k;
      }
      rc.raw = { x: S.cx, z: S.cz };
      // a new angle every ~2.4 s, never in the last second of the clip
      if (jump || rc.force || rc.kind == null || (rc.shotT > 2.4 && !(rc.left != null && rc.left < 1.0))) {
        if (rc.kind != null && !jump) rc.i++;
        rc.kind = null; rc.shotT = 0; rc.force = false; cut = true;
      }
      if (cut) {
        if (jump) rc.vel = { x: 0, z: 0 };
        rc.C = { x: S.cx, y: S.cy, z: S.cz }; rc.V = { x: 0, y: 0, z: 0 }; rc.spread = S.spread; rc.tan = 0; rc.bad = 0;
        // first shot from the cycle that can frame the subject right now, else the safe follow cam
        for (let k = 0; k < SHOTS.length && rc.kind == null; k++) {
          const kind = SHOTS[(rc.i + k) % SHOTS.length];
          const p = this.replayShotPos(kind, rc.C, rc.spread, ad, sd, this._v3);
          if (p && this.frameTan(p, this._v3b.set(rc.C.x, rc.C.y, rc.C.z), S.pts, 0.6) < MAXT && !this.postsBlock(p, S.pts) && !this.bodyBlock(g, p, this._v3b)) rc.kind = kind;
        }
        if (rc.kind == null) rc.kind = 'wide';
        this.snap = true;
      } else if (dt > 0) {
        // critically damped follow of the framing centre (no jerks on passes), spread eased
        const om = 5, e = Math.exp(-om * dt), sp = Math.hypot(rc.vel.x, rc.vel.z), vk = sp > 12 ? 12 / sp : 1;
        for (const k of ['x', 'y', 'z']) {
          const t = k === 'x' ? S.cx + rc.vel.x * vk * 2 / om : k === 'y' ? S.cy : S.cz + rc.vel.z * vk * 2 / om;
          const x0 = rc.C[k] - t, v0 = rc.V[k];
          rc.C[k] = t + (x0 + (v0 + om * x0) * dt) * e;
          rc.V[k] = (v0 - om * (v0 + om * x0) * dt) * e;
        }
        rc.spread += (S.spread - rc.spread) * (1 - Math.exp(-dt * 2));
      }
      look.set(rc.C.x, rc.C.y, rc.C.z);
      let p = this.replayShotPos(rc.kind, rc.C, rc.spread, ad, sd, pos);
      let need = p ? this.frameTan(pos, look, S.pts, 0.6) : Infinity;
      // validation: a shot that loses the subject (out of frame, or the posts in the way) for more than a beat
      // cuts to the safe follow cam
      if (need >= MAXT || (p && rc.kind !== 'wide' && (this.postsBlock(pos, S.pts) || this.bodyBlock(g, pos, look)))) rc.bad += dt; else rc.bad = 0;
      // (the next angle that can frame it takes over at once, else the follow cam: one clean cut, no flicker)
      if (rc.kind !== 'wide' && rc.bad > 0.1) { rc.force = true; return this.replayCamera(g, 0, pos, look); }
      if (!p) {
        rc.kind = 'wide'; rc.bad = 0; rc.tan = 0; this.snap = true;
        p = this.replayShotPos('wide', rc.C, rc.spread, ad, sd, pos);
        need = this.frameTan(pos, look, S.pts, 0.6);
      }
      const dist = pos.distanceTo(look);
      need = Math.min(Math.max(need, MINF / dist), MAXT);
      // widen at once (nothing leaves the frame), tighten gently
      rc.tan = !rc.tan || need > rc.tan || this.snap ? need : rc.tan + (need - rc.tan) * (1 - Math.exp(-dt * 1.5));
      rc.shot = rc.kind;
      return 2 * Math.atan(rc.tan) / DEG;
    }

    updateCamera(g, dt) {
      const b = g.ball;
      let tx = b.x, ty = b.y;
      if (b.state === 'air') { const w = b.kicked ? 0.3 : 0.4; tx = b.x * (1 - w) + b.tx * w; ty = b.y * (1 - w) + b.ty * w; }
      if (b.carrier) tx += g.dir(g.possessionTeam()) * 5;
      if (g.state === 'ruck' && g.ruck) { tx = g.ruck.x + g.dir(g.ruck.team) * 4; ty = g.ruck.y; }
      if (this.focus) { tx = this.focus.x; ty = this.focus.y; } // debug: frame a player / point
      if (this.snap) { this.cam.x = tx; this.cam.y = ty; this.camV.x = this.camV.y = 0; }
      // critically damped follow: no jerks when the target jumps (passes, turnovers)
      if (dt > 0) {
        const om = 3.2, e = Math.exp(-om * dt);
        for (const [k, t] of [['x', tx], ['y', ty]]) {
          const x0 = this.cam[k] - t, v0 = this.camV[k];
          this.cam[k] = t + (x0 + (v0 + om * x0) * dt) * e;
          this.camV[k] = (v0 - om * (v0 + om * x0) * dt) * e;
        }
      }
      const zt = this.focus && this.focus.zoom ? this.focus.zoom : this.menuMode ? 0.82 : this.replayCam ? 1.75 : g.state === 'try' ? 1.32 : 1;
      this.cam.zoom += (zt - this.cam.zoom) * (1 - Math.exp(-dt * 1.6));
      this.shake = Math.max(0, this.shake - dt * 3);

      const portrait = this.w < this.h;
      const width = this.viewWidth();
      const D = width / (2 * Math.tan(20.5 * DEG));
      const halfW = width / 2;
      let cx = clamp(this.cam.x, -4 + halfW * 0.85, 124 - halfW * 0.85);
      if (halfW * 2 > 130) cx = 60;
      const cy = clamp(this.cam.y * 0.8 + 35 * 0.2, 6, 64) + (portrait ? 5 : 0); // portrait: keep play above the touch controls
      const preset = this.menuMode || this.replayCam ? null : this.camMode;
      // broadcast camera: the classic side-on elevated view (FIFA-style), tracking laterally above the near stand;
      // 'high' keeps the tactical top-down view
      const el = (portrait ? 40 : this.menuMode ? 26 : this.replayCam ? 15 : preset === 'close' ? 23 : preset === 'high' ? 45 : 30) * DEG;
      const look = this._v.set(cx, 0.6, cy);
      const pos = this._v2.set(cx, Math.sin(el) * D, cy + Math.cos(el) * D);
      let fovK = 1;
      // portrait (phones): camera behind our own try line, so we attack up the screen
      this.rotated = portrait && !this.menuMode && !this.replayCam ? (g.autopilot ? 1 : g.dir(0)) : 0;
      if (this.rotated) {
        const ad = this.rotated;
        const px = clamp(this.cam.x, 4, 116), py = clamp(this.cam.y, 10, 60);
        look.set(px + ad * 7, 0.6, py);
        pos.set(px + ad * 7 - ad * Math.cos(el) * D, Math.sin(el) * D, py);
      }
      const live = !this.menuMode && !this.replayCam && !g.autopilot;
      this.cine = false;
      let direct = false; // the shot is already smooth (springs / analytic paths): no extra position lag
      if (this.replayCam) {
        // replay: low touchline tracking, end-on from behind the dead-ball line, high spider-cam; every shot validated
        fovK = this.replayCamera(g, dt, pos, look) / this.baseFov;
        direct = true;
      } else if (live && g.state === 'kickoff' && g.stateT < 1.5) {
        // kick-off: low behind the kicker, the whole field waiting downfield
        const dk = g.dir(g.kickoffTeam);
        this.cine = true;
        look.set(F.MID + dk * 22, 1.6, 35);
        pos.set(F.MID - dk * 7.5, 2.3, 35 + 4.5);
        fovK = clamp(40 / this.baseFov, 0.6, 2.2);
      } else if (live && g.state === 'try' && g.tryInfo && g.stateT < 1.35) {
        // try: a low orbit round the scorer as the team arrives
        const sc = g.tryInfo.scorer, a = this.time * 0.45 + (sc.y > 35 ? 0.6 : -0.6);
        this.cine = true;
        look.set(sc.x, 1.0, sc.y);
        pos.set(sc.x + Math.cos(a) * 10 - g.dir(sc.team) * 4, 2.8, sc.y + Math.sin(a) * 6 + 7);
      }
      // conversion: one continuous move. Low behind the kicker while he lines it up; from the strike the camera rises and
      // tracks forward towards the posts (an analytic path in the time since the kick), the look locking onto the ball as it
      // goes, and it simply settles there as the ball drops behind the posts: no cut, no lag, no jump.
      if (g.state === 'conversion' && g.conv && !this.menuMode) {
        const cv = g.conv, d = g.dir(cv.team), bl = g.ball;
        if (this.convKey !== cv) { this.convKey = cv; this.snap = true; }
        const side = clamp((cv.y - 35) * 0.25, -6, 6);
        const p0x = cv.x - d * 8.5, p0y = 2.5, p0z = cv.y + side * 0.4 + 1.2;
        const l0x = cv.gx, l0y = 5.2, l0z = 35 + (cv.y - 35) * 0.1;
        pos.set(p0x, p0y, p0z); look.set(l0x, l0y, l0z);
        let fov = 48;
        if (cv.phase !== 'aim') {
          const tau = cv.kt != null ? cv.kt : cv.ft;
          const sm = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
          const e = sm(tau / 1.9);
          const p1x = cv.gx - d * 12, p1y = 7, p1z = lerp(cv.y, 35, 0.75) + (cv.y > 35 ? 3 : -3);
          pos.set(lerp(p0x, p1x, e), lerp(p0y, p1y, e), lerp(p0z, p1z, e));
          const w = sm(tau / 0.35) * 0.75;
          look.set(lerp(l0x, bl.x, w), lerp(l0y, Math.max(bl.z, 1), w), lerp(l0z, bl.y, w));
          fov = lerp(48, 40, e);
        }
        fovK = clamp(fov / this.baseFov, 0.5, 2.2);
        direct = true;
      } else this.convKey = null;
      // debug: free camera {pos:[x,y,z], look:[x,y,z], fov} in three.js coordinates
      if (this.debugCam) { pos.set(...this.debugCam.pos); look.set(...this.debugCam.look); fovK = (this.debugCam.fov || this.baseFov) / this.baseFov; this.snap = true; }
      // low cameras never end up inside the near stand; the high gantry sits under its roof, which it doesn't draw (layer 3)
      if (!this.debugCam && !this.rotated && pos.y < 8) pos.z = Math.min(pos.z, 75.5);
      // into and out of a cut-scene (kick-off, try) the director cuts: the camera used to swoop down from the
      // gantry to the turf and back up in ~0.5 s
      if (this.cine !== !!this._cineWas && !this.menuMode) this.snap = true;
      this._cineWas = this.cine;
      // a touch of operator drift so the shot never feels locked off
      const t = this.time, drift = this.debugCam || this.replayCam ? 0 : this.menuMode ? 0.5 : 0.18;
      pos.x += (Math.sin(t * 0.37) + Math.sin(t * 0.91 + 1.3) * 0.4) * drift;
      pos.y += Math.sin(t * 0.53 + 2.1) * drift * 0.6;
      look.x += Math.sin(t * 0.29 + 0.7) * drift * 0.5;
      this.fovK = direct ? fovK : lerp(this.fovK || 1, fovK, this.snap ? 1 : 1 - Math.exp(-dt * 3));
      if (Math.abs(this.camera.fov - this.baseFov * this.fovK) > 0.01) { this.camera.fov = this.baseFov * this.fovK; this.camera.updateProjectionMatrix(); }
      const kk = this.snap || direct ? 1 : 1 - Math.exp(-dt * 6);
      this.camPos.lerp(pos, kk); this.camLook.lerp(look, kk);
      this.snap = false;
      const c = this.camera;
      c.position.copy(this.camPos);
      // trauma shake: smooth noise, quadratic in the impact so small knocks stay subtle
      const tr = this.shake * this.shake;
      if (tr > 0.001) {
        const t2 = this.time * 29;
        c.position.add(this._v2.set((Math.sin(t2 * 1.3) + Math.sin(t2 * 2.7 + 1)) * 0.22 * tr, (Math.sin(t2 * 1.9 + 2) + Math.sin(t2 * 3.3)) * 0.18 * tr, Math.sin(t2 * 1.1 + 4) * 0.15 * tr));
      }
      c.lookAt(this.camLook);
      if (c.position.z > 74 && c.position.y > 8) c.layers.disable(3); else c.layers.enable(3);
      // keep the shadow frustum centred on what we see (snapped to texels so shadows don't shimmer)
      const sx = Math.round(this.camLook.x / 0.5) * 0.5, sz = Math.round(this.camLook.z / 0.5) * 0.5;
      this.sun.target.position.set(sx, 0, sz);
      this.sun.position.copy(this.sun.target.position).add(this.sunOffset);
      this.fill.target.position.set(sx, 0, sz);
      this.fill.position.copy(this.fill.target.position).add(this.fillOffset);
    }

    // who holds the dead ball at a set piece: the half-back waiting to feed the scrum, the hooker walking to the
    // touchline for the lineout throw (the ball used to lie alone on the grass for the whole formation)
    setPieceHolder(g) {
      const r = g.state === 'restart' ? g.restart : null, b = g.ball;
      if (!r || b.state !== 'dead' || b.carrier) { this.spHold = null; return null; }
      const key = `${r.kind}|${r.x}|${r.y}`;
      let p = null, near = 0;
      if (r.kind === 'SCRUM' && !r.sc && r.rec && !r.rec.off) { p = r.rec; near = 3.2; }
      else if (r.kind === 'LINEOUT' && (!r.lo || r.lo.phase === 'form') && !(r.quick && !r.quick.done) && r.thrower && !r.thrower.off) {
        p = r.thrower; near = 1.8;
        if (r.thrower.tx != null && Math.hypot(p.x - p.tx, p.y - p.ty) < 1.2) near = 99; // at his mark: the ball is brought to him
      }
      if (!p) { this.spHold = null; return null; }
      if (!(this.spHold && this.spHold.key === key && this.spHold.p === p)) {
        if (Math.hypot(p.x - b.x, p.y - b.y) > near) return null;
        // the ball is lobbed up into his hands from where it lay (no pop across the grass)
        this.spHold = { key, p, toss: this.ballMesh ? this.ballMesh.position.clone() : null, t: 0 };
      }
      return p;
    }

    updatePlayers(g, dt) {
      const b = g.ball, h = g.controlled, human = h && !g.autopilot;
      this.spHolder = this.replayCam ? null : this.setPieceHolder(g);
      const showLabels = !this.menuMode && !this.cine && !this.replayCam && g.state !== 'halftime' && g.state !== 'fulltime';
      const kr = 1 - Math.exp(-dt * 10);
      const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
      for (const p of g.players) {
        const r = this.rigs[p.id];
        const ld = p.down > 0 ? 0 : this.lead;
        // bodies never stand or lie inside each other: r.sepX/Z is a render-only offset solved from last frame's
        // body capsules (separateBodies, below)
        r.sepX = r.sepX || 0; r.sepZ = r.sepZ || 0;
        // engine snaps (the tackler set at arm's length on the carrier, a gang tackler bolted on, a placed
        // straggler): the jump is absorbed into an offset that eases out in ~0.2 s instead of a one-frame teleport
        const rep = !!this.replayCam;
        if (r.ex !== undefined && dt > 0 && r.eSt === g.state && r.eRep === rep) {
          const jx = p.x - r.ex, jy = p.y - r.ey, j = Math.hypot(jx, jy), sp = Math.hypot(p.vx, p.vy);
          if (j > Math.max(0.3, (sp + 2) * dt * 2.5) && j < 2.6) { const k = (j - sp * dt) / j; r.snapX = (r.snapX || 0) - jx * k; r.snapZ = (r.snapZ || 0) - jy * k; }
        }
        r.ex = p.x; r.ey = p.y; r.eSt = g.state; r.eRep = rep;
        if (r.snapX || r.snapZ) {
          const k = Math.exp(-dt * 11); r.snapX *= k; r.snapZ *= k;
          if (Math.abs(r.snapX) + Math.abs(r.snapZ) < 0.003) r.snapX = r.snapZ = 0;
        }
        r.root.position.set(p.x + p.vx * ld + r.sepX + (r.snapX || 0), 0, p.y + p.vy * ld + r.sepZ + (r.snapZ || 0));
        // the scrum: the engine parks the front rows 0.8 m apart and ~1.5 m off each other (heads a foot apart, nobody
        // touching). Once bound they close in shoulder to shoulder and interlock, the two lines offset by half a man so
        // the heads alternate; eased in and out, render-only
        const sr = g.state === 'restart' && g.restart && g.restart.kind === 'SCRUM' && p.bind === 'scrum' ? g.restart : null;
        const si = sr && sr.packs ? sr.packs[p.team].indexOf(p) : -1;
        const scOn = si >= 0 && r.mode === 'pushLow' && r.setLatch;
        if (scOn) {
          const td = p.team === sr.team ? -g.dir(sr.team) : g.dir(sr.team);
          r.scrumAt = { x: sr.x + td * 0.55, y: sr.y + (si - 1) * 0.58 + (p.team === 0 ? 0.145 : -0.145) };
        }
        r.scrumK = (r.scrumK || 0) + ((scOn ? 1 : 0) - (r.scrumK || 0)) * Math.min(1, dt * 4);
        if (r.scrumK > 0.002 && r.scrumAt) {
          const e = r.scrumK * r.scrumK * (3 - 2 * r.scrumK);
          r.root.position.x += (r.scrumAt.x - p.x) * e; r.root.position.z += (r.scrumAt.y - p.y) * e;
        } else r.scrumK = 0;
        // heading (smoothed, shortest way round)
        const target = Math.atan2(-p.fy, p.fx);
        const dh = wrap(target - r.heading);
        // smoothed, and never faster than ~2 turns a second (a flipped facing used to spin round in one frame)
        r.heading += clamp(dh * Math.min(1, dt * 14), -dt * 11, dt * 11);
        r.root.rotation.y = r.heading;
        const carrying = b.carrier === p;
        if (r.ath) this.animateAthlete(g, p, r, dt);
        else {
          const sp = Math.hypot(p.vx, p.vy);
          const run = clamp(sp / 7, 0, 1.25);
          const ph = p.phase * 2.2, s = Math.sin(ph), c2 = Math.cos(ph);
          // braking / accelerating (lean back when decelerating hard)
          if (dt > 0) { const acc = (sp - r.prevSp) / dt; r.brake += (clamp(-acc / 18, -0.6, 1) - r.brake) * Math.min(1, dt * 6); }
          r.prevSp = sp;
          // fall (tackled / diving), ruck crouch, kick wind-up
          const falling = p.down > 0 || p.dive > 0 ? 1 : 0;
          r.fall += (falling - r.fall) * Math.min(1, dt * (falling ? 14 : 5));
          const inRuck = g.state === 'ruck' && g.ruck && p.down <= 0 && Math.hypot(p.x - g.ruck.x, p.y - g.ruck.y) < 3.4 && p !== g.ruck.sh;
          const scrum = p.bind === 'scrum' && g.state === 'restart', lineout = p.bind === 'lineout' && g.state === 'restart';
          r.crouch += ((inRuck || scrum ? 1 : 0) - r.crouch) * kr;
          r.lift = (r.lift || 0) + ((lineout ? 1 : 0) - (r.lift || 0)) * kr;
          r.fend = (r.fend || 0) + ((p.fend > 0 ? 1 : 0) - (r.fend || 0)) * Math.min(1, dt * 18);
          let kc = p.kickCharge > 0 ? p.kickCharge : 0;
          // conversion kicker: wind-up while aiming, follow-through after the strike
          if (g.state === 'conversion' && g.conv && p === g.conv.kicker) kc = g.conv.phase === 'aim' ? 0.35 : g.conv.ft < 0.5 ? -1.4 : 0;
          r.kick += (kc - r.kick) * kr;
          const idle = clamp(1 - run * 3, 0, 1), breath = Math.sin(this.time * 2.1 + p.id * 1.7);
          // legs: stride with a high back-kick when sprinting, soft knees at rest
          const lAmp = (0.78 + (p.sprint ? 0.14 : 0)) * run, cr = r.crouch;
          r.legs[0].hp.rotation.z = s * lAmp + cr * 0.95 + idle * 0.04;
          r.legs[1].hp.rotation.z = -s * lAmp + cr * 0.95 - r.kick * 0.9 + idle * 0.04;
          r.legs[0].kn.rotation.z = -(0.15 + (1.1 + (p.sprint ? 0.35 : 0)) * Math.max(0, Math.sin(ph + 1.4))) * run - cr * 1.5 - idle * 0.1;
          r.legs[1].kn.rotation.z = -(0.15 + (1.1 + (p.sprint ? 0.35 : 0)) * Math.max(0, Math.sin(ph + 1.4 + Math.PI))) * run - cr * 1.5 - Math.max(0, r.kick) * 0.9 - idle * 0.1;
          // arms: counter-swing to the legs, elbows bent more at speed; slight hang and sway at rest
          const aAmp = (0.7 + (p.sprint ? 0.25 : 0)) * run;
          if (carrying) {
            r.arms[0].sh.rotation.z = 0.55 + s * 0.08 * run; r.arms[0].el.rotation.z = 1.5;
            r.arms[1].sh.rotation.z = 0.25 - s * 0.35 * run; r.arms[1].el.rotation.z = 1.1;
          } else {
            r.arms[0].sh.rotation.z = -s * aAmp + cr * 1.4 + idle * (0.08 + breath * 0.03);
            r.arms[1].sh.rotation.z = s * aAmp + cr * 1.4 + idle * (0.08 - breath * 0.03);
            r.arms[0].el.rotation.z = r.arms[1].el.rotation.z = 0.3 + (0.85 + (p.sprint ? 0.3 : 0)) * run + idle * 0.15;
          }
          // shoulders twist against the hips while running
          r.hips.rotation.y = s * 0.16 * run;
          let twist = -s * 0.2 * run;
          // passing: both arms sweep across the body toward the receiver; receiving: hands up for the ball
          if (p.passAnim > 0) {
            const u = 1 - p.passAnim / 0.35, sw = Math.sin(u * Math.PI);
            for (const a of r.arms) { a.sh.rotation.z = lerp(a.sh.rotation.z, 1.25, sw); a.el.rotation.z = lerp(a.el.rotation.z, 0.35, sw); }
            twist += (p.passSide || 1) * -0.55 * sw;
          }
          r.twist += (twist - r.twist) * Math.min(1, dt * 16);
          r.chest.rotation.y = r.twist;
          if (b.state === 'air' && !b.kicked && b.target === p && Math.hypot(b.x - p.x, b.y - p.y) < 7) {
            for (const a of r.arms) { a.sh.rotation.z = lerp(a.sh.rotation.z, 1.45, 0.85); a.el.rotation.z = lerp(a.el.rotation.z, 0.45, 0.85); }
          }
          if (b.state === 'air' && b.kicked && Math.hypot(b.tx - p.x, b.ty - p.y) < 2.2 && b.z > 1.5 && b.vz < 0) {
            for (const a of r.arms) { a.sh.rotation.z = lerp(a.sh.rotation.z, 2.6, 0.9); a.el.rotation.z = 0.5; }
          }
          // lineout: arms up for the throw; hand-off: stiff arm out front
          if (r.lift > 0.02) for (const a of r.arms) { a.sh.rotation.z = lerp(a.sh.rotation.z, 3.0, r.lift); a.el.rotation.z = lerp(a.el.rotation.z, 0.15, r.lift); }
          if (r.fend > 0.02) { r.arms[1].sh.rotation.z = lerp(r.arms[1].sh.rotation.z, 1.55, r.fend); r.arms[1].el.rotation.z = lerp(r.arms[1].el.rotation.z, 0.05, r.fend); }
          // try celebration: scorer and the nearest team-mates throw their arms up
          if (g.state === 'try' && g.tryInfo && p.team === g.tryInfo.team && p.down <= 0 && Math.hypot(p.x - g.tryInfo.scorer.x, p.y - g.tryInfo.scorer.y) < 4) {
            const wave = 2.6 + Math.sin(this.time * 9 + p.id) * 0.35;
            for (const a of r.arms) { a.sh.rotation.z = wave; a.el.rotation.z = 0.3; }
          }
          // the conceding side: the captain claps alone, the rest walk back heads down
          else if (g.state === 'try' && g.tryInfo && p.team !== g.tryInfo.team && p.down <= 0) {
            if (p.id === this.dejCap) {
              const cl = 0.5 + 0.5 * Math.sin(this.time * 10);
              r.arms[0].sh.rotation.z = lerp(r.arms[0].sh.rotation.z, 1.2, 0.8); r.arms[1].sh.rotation.z = lerp(r.arms[1].sh.rotation.z, 1.2, 0.8);
              r.arms[0].el.rotation.z = 0.45 + cl * 0.5; r.arms[1].el.rotation.z = 0.45 + cl * 0.5;
            } else r.head.rotation.z += 0.3;
          }
          // torso: lean into the run (more when sprinting), back when braking, bind low in rucks/scrums
          const leanT = -(0.12 * run + (p.sprint ? 0.14 : 0)) - cr * 0.95 + r.kick * 0.25 + r.brake * 0.22 * clamp(run * 2, 0, 1) + idle * breath * 0.015;
          r.torso.rotation.z += (leanT - r.torso.rotation.z) * kr;
          r.chest.scale.y = 1 + idle * breath * 0.012;
          const lat = (-p.fy * p.vx + p.fx * p.vy) / 8; // lateral velocity relative to facing
          r.lean += (clamp(lat, -0.45, 0.45) * (p.step > 0 ? 1.4 : 0.6) - r.lean) * kr;
          r.pose.rotation.x = r.lean;
          r.hips.position.y = 0.95 - cr * 0.3 - idle * 0.015;
          // head: eyes up, tracking the ball
          const toBall = wrap(Math.atan2(-(b.y - p.y), b.x - p.x) - r.heading);
          const lookT = carrying || r.fall > 0.3 ? 0 : clamp(toBall, -1.1, 1.1) * (b.carrier === p ? 0 : 0.8);
          r.look += (lookT - r.look) * Math.min(1, dt * 6);
          r.head.rotation.y = r.look - r.twist * 0.6;
          r.head.rotation.z = cr * 0.7 - leanT * 0.4;
          // falling: rotate the whole body forward about the feet; arms reach out, knees fold
          const f = r.fall;
          r.pose.rotation.z = -f * 1.42;
          r.pose.position.x = -f * 0.85;
          r.pose.position.y = f * 0.16 + (1 - f) * Math.abs(c2) * 0.07 * run;
          if (f > 0.05) {
            r.arms[0].sh.rotation.z = lerp(r.arms[0].sh.rotation.z, 2.8, f);
            r.arms[1].sh.rotation.z = lerp(r.arms[1].sh.rotation.z, 2.6, f);
            r.arms[0].el.rotation.z = lerp(r.arms[0].el.rotation.z, 0.2, f);
            r.arms[1].el.rotation.z = lerp(r.arms[1].el.rotation.z, 0.35, f);
            r.legs[0].kn.rotation.z = lerp(r.legs[0].kn.rotation.z, -0.5, f);
            r.legs[1].kn.rotation.z = lerp(r.legs[1].kn.rotation.z, -0.9, f);
          }
        }
        // going to ground: kit picks up mud (more in the rain) and the wet turf sprays
        const dn = p.down > 0 || p.dive > 0;
        if (dn && !r.wasDown && dt > 0) {
          const w = this.wetK || 0;
          r.dirt = Math.min(0.8, (r.dirt || 0) + 0.05 + 0.1 * w);
          if (r.U && r.U.uDirt) r.U.uDirt.value = r.dirt;
          if (w > 0.05) this.slip(p.x + p.fx * 0.6, p.y + p.fy * 0.6);
        }
        r.wasDown = dn;
        // contact shadow (ambient occlusion under the feet), one instance per player
        const f = r.fall;
        this._bv.set(p.x + (f > 0.5 ? p.fx * 0.3 : 0), 0.015, p.y + (f > 0.5 ? p.fy * 0.3 : 0));
        this.blobInst.setMatrixAt(p.id, this._bm.compose(this._bv, this._bq, this._bs.setScalar((0.9 + f * 0.7) * (r.root.scale.x / PS))));
        // labels
        const isCtrl = human && p === h;
        const named = showLabels && p.name && g.state !== 'conversion' && (isCtrl || carrying);
        const kit = kitOf(g, p.team);
        if (named) {
          const nm = String(p.name).split(' ').slice(-1)[0].toUpperCase();
          const tkey = `${nm}|${isCtrl}|${this.fontGen}|${kit.main}`;
          if (r.tagKey !== tkey) { r.tagKey = tkey; r.tag.material.map = this.tagTex(nm, kit, isCtrl); r.tag.material.needsUpdate = true; }
          r.tag.visible = true;
          r.tag.scale.set(2.9, 2.9 / 4.57, 1);
          r.tag.position.set(p.x, 2.75 - f * 1.6, p.y);
        } else r.tag.visible = false;
        const nkey = `${p.num}|${kit.main}|${this.fontGen}`;
        if (r.numKey !== nkey) { r.numKey = nkey; r.num.material.map = this.numberTex(p.num, kit); r.num.material.needsUpdate = true; }
        r.num.visible = showLabels && !named && !this.replayCam && !(g.state === 'conversion' && g.conv && p.team === g.conv.team);
        r.num.material.opacity = 0.9;
        r.num.position.set(p.x, 2.7 - f * 1.6, p.y);
      }
      this.blobInst.instanceMatrix.needsUpdate = true;
      this.separateBodies(g, dt);
    }

    // body-vs-body: torso capsules (hips to head; plus the legs for a man on the turf) from this frame's skeletons.
    // Overlapping pairs are pushed apart horizontally through r.sepX/Z for the next frame: tacklers stop sinking
    // into the carrier, bodies in a pile-up lie side by side, nobody stands inside a man on the ground.
    separateBodies(g, dt) {
      if (!(dt > 0)) return;
      const T3 = THREE, v = this._sb || (this._sb = { c1: new T3.Vector3(), c2: new T3.Vector3(), d1: new T3.Vector3(), d2: new T3.Vector3(), r: new T3.Vector3() });
      const close = (a0, a1, b0, b1, o1, o2) => {
        const d1 = v.d1.subVectors(a1, a0), d2 = v.d2.subVectors(b1, b0), r = v.r.subVectors(a0, b0);
        const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r), c = d1.dot(r), bb = d1.dot(d2), den = a * e - bb * bb;
        let s = a > 1e-9 && den > 1e-9 ? clamp((bb * f - c * e) / den, 0, 1) : 0;
        let t = e > 1e-9 ? (bb * s + f) / e : 0;
        if (t < 0) { t = 0; s = a > 1e-9 ? clamp(-c / a, 0, 1) : 0; } else if (t > 1) { t = 1; s = a > 1e-9 ? clamp((bb - c) / a, 0, 1) : 0; }
        o1.copy(a0).addScaledVector(d1, s); o2.copy(b0).addScaledVector(d2, t);
        return o1.distanceTo(o2);
      };
      const L = [];
      for (const p of g.players) {
        const r = this.rigs[p.id];
        if (!r || !r.ath || p.off || !r.root.visible) continue;
        const B = r.ath.bone, c = r.caps || (r.caps = { h: new T3.Vector3(), n: new T3.Vector3(), f: new T3.Vector3() });
        B.hips.getWorldPosition(c.h); B.head.getWorldPosition(c.n);
        const flat = p.down > 0 || p.dive > 0 || r.mode === 'fallF' || r.mode === 'dwrap' || r.mode === 'down';
        if (flat) { B.foot_L.getWorldPosition(c.f); B.foot_R.getWorldPosition(v.c1); c.f.add(v.c1).multiplyScalar(0.5); }
        // how readily this body gives way: the carrier in the tackle and men down hold their ground
        const w = r.mode === 'drive' ? 0.25 : flat ? 0.45 : r.mode === 'pushLow' ? 0.6 : 1;
        L.push({ p, r, c, flat, w, px: 0, pz: 0, sc: r.scrumK > 0.3 });
      }
      const R0 = 0.17, RL = 0.11;
      for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
        const A = L[i], Bq = L[j];
        const dx = A.r.root.position.x - Bq.r.root.position.x, dz = A.r.root.position.z - Bq.r.root.position.z;
        if (dx * dx + dz * dz > 9) continue;
        const ma = A.r.mode, mb = Bq.r.mode;
        if ((ma === 'loJump' && mb === 'loLift') || (mb === 'loJump' && ma === 'loLift')) continue; // the lift: hands on him
        if (A.sc && Bq.sc) continue; // a bound scrum is placed as one interlocked block (updatePlayers)
        let best = 9, need = 0, nx = 0, nz = 0;
        const test = (a0, a1, ra, b0, b1, rb) => {
          const d = close(a0, a1, b0, b1, v.c1, v.c2), lim = ra + rb;
          if (d < lim && lim - d > need) { need = lim - d; best = d; nx = v.c1.x - v.c2.x; nz = v.c1.z - v.c2.z; }
        };
        test(A.c.h, A.c.n, R0, Bq.c.h, Bq.c.n, R0);
        if (Bq.flat) test(A.c.h, A.c.n, R0, Bq.c.h, Bq.c.f, RL);
        if (A.flat) test(A.c.h, A.c.f, RL, Bq.c.h, Bq.c.n, R0);
        if (A.flat && Bq.flat) test(A.c.h, A.c.f, RL, Bq.c.h, Bq.c.f, RL);
        if (!need) continue;
        let m = Math.hypot(nx, nz);
        // stacked vertically (a body right on top of another): part them across the lower man's line
        if (m < 0.04 * Math.max(best, 0.05)) { nx = dx; nz = dz; m = Math.hypot(nx, nz); }
        if (m < 1e-4) { nx = Math.sin(A.r.heading); nz = Math.cos(A.r.heading); m = 1; }
        nx /= m; nz /= m;
        const sa = A.w / (A.w + Bq.w);
        A.px += nx * need * sa; A.pz += nz * need * sa;
        Bq.px -= nx * need * (1 - sa); Bq.pz -= nz * need * (1 - sa);
      }
      const decay = Math.min(1, dt * 2.5), cap = dt * 5;
      for (const e of L) {
        const r = e.r;
        let ax = e.px * 0.85 - r.sepX * decay, az = e.pz * 0.85 - r.sepZ * decay;
        const am = Math.hypot(ax, az);
        if (am > cap) { ax *= cap / am; az *= cap / am; }
        r.sepX = clamp(r.sepX + ax, -0.9, 0.9); r.sepZ = clamp(r.sepZ + az, -0.9, 0.9);
      }
    }

    // the ball's rendered position follows placeBall, but any jump it makes (the catch snapping it from the flight
    // into the hands, the release from the hands onto the flight path, the drop onto the boot, a pick-up) is
    // absorbed into an offset that eases out in ~0.1 s: the ball travels, it never pops
    updateBall(g, dt) {
      this.placeBall(g, dt);
      const m = this.ballMesh, b = g.ball;
      const off = this._ballOff || (this._ballOff = new THREE.Vector3()), last = this._ballLast || (this._ballLast = new THREE.Vector3());
      if (this._ballHas && dt > 0) {
        // compare the raw placements frame to frame (not the eased one, or the offset feeds itself)
        const jump = m.position.distanceTo(last), sp = Math.hypot(b.vx || 0, b.vy || 0, b.vz || 0);
        if (jump > Math.max(0.22, (sp + 3) * dt * 1.8) && jump < 4) off.add(last).sub(m.position);
        else if (jump >= 4) off.set(0, 0, 0);
      }
      last.copy(m.position); this._ballHas = true;
      if (dt > 0) off.multiplyScalar(Math.exp(-dt * 16));
      if (off.lengthSq() < 1e-6) off.set(0, 0, 0);
      m.position.add(off);
      if (m.position.y < 0.095 * BS) m.position.y = 0.095 * BS;
    }

    placeBall(g, dt) {
      const b = g.ball, m = this.ballMesh;
      this.ballGhost.visible = false;
      if (b.state === 'carried' && b.carrier) {
        const r = this.rigs[b.carrier.id], p = b.carrier;
        r.root.updateMatrixWorld(true);
        if (r.ath) {
          const tuck = (r.tuckK || 0) > 0.6;
          if (r.k2 && p.fend > 0) {
            // hand-off: the ball rides in the right hand while the left arm is locked out
            r.ath.bone.hand_R.getWorldPosition(m.position);
            m.position.x += Math.cos(r.heading) * 0.06; m.position.z -= Math.sin(r.heading) * 0.06;
          } else if (p.fend > 0 || tuck) {
            // one hand: the fend pushes with the left arm, the ball stays in the right hand; the open-field tuck
            // pins it at the hip (the Tuck_R arm layer holds it there). Anchored at the hip rather than the hand:
            // the layer blends against the pumping arms, and the ball must not wobble with them.
            const sc = PS * ((r.ath.look && r.ath.look.height) || 1);
            const fwd = this._v3.set(Math.cos(r.heading), 0, -Math.sin(r.heading));
            const right = this._v2.set(Math.sin(r.heading), 0, Math.cos(r.heading));
            const f = p.fend > 0 ? 0.42 : 0.16, s = p.fend > 0 ? 0.28 : 0.34, h = p.fend > 0 ? 0.98 : 0.62;
            m.position.copy(r.root.position)
              .addScaledVector(fwd, f * sc)
              .addScaledVector(right, s * sc);
            m.position.y += h * sc;
          } else {
            // two hands in traffic: between the palms, pushed a little forward of the chest
            r.ath.bone.hand_L.getWorldPosition(m.position); r.ath.bone.hand_R.getWorldPosition(this._v2);
            m.position.add(this._v2).multiplyScalar(0.5);
            m.position.x += Math.cos(r.heading) * 0.12; m.position.z -= Math.sin(r.heading) * 0.12;
          }
          m.rotation.set(0, r.heading, tuck && !(p.fend > 0) ? 0.3 : 0.45);
        } else { r.anchor.getWorldPosition(m.position); m.rotation.set(0, r.heading, 0.5); }
        this.ballBlob.visible = false;
        this.updateTrail(g, m.position);
        return;
      }
      // sevens conversions and kick-offs are drop kicks: while the kicker waits, the ball is held in his hands (no tee)
      let koK = null;
      if (g.state === 'kickoff' && b.state === 'dead') for (const q of g.players) if (this.rigs[q.id] && this.rigs[q.id].kickoffK) koK = q;
      const convHold = g.state === 'conversion' && g.conv && g.conv.kicker && b.state === 'dead' && g.conv.phase !== 'flight';
      if (convHold || koK || this.spHolder) {
        const kr = this.rigs[(koK || (convHold ? g.conv.kicker : this.spHolder)).id];
        kr.root.updateMatrixWorld(true);
        if (kr.ath) {
          kr.ath.bone.hand_L.getWorldPosition(m.position);
          kr.ath.bone.hand_R.getWorldPosition(this._v2);
          m.position.add(this._v2).multiplyScalar(0.5);
          m.position.x += Math.cos(kr.heading) * 0.1;
          m.position.z -= Math.sin(kr.heading) * 0.1;
        } else kr.anchor.getWorldPosition(m.position);
        m.position.y += 0.06;
        const ts = !convHold && !koK && this.spHold && this.spHold.toss;
        if (ts) {
          const dur = 0.42, u = clamp((this.spHold.t += dt) / dur, 0, 1), e = u * u * (3 - 2 * u);
          const arc = Math.sin(u * Math.PI) * clamp(ts.distanceTo(m.position) * 0.3, 0.2, 1.4);
          m.position.set(lerp(ts.x, m.position.x, e), lerp(ts.y, m.position.y, e) + arc, lerp(ts.z, m.position.z, e));
          if (u >= 1) this.spHold.toss = null;
        }
        // held nose-down for the drop: long axis pitched toward the boot
        // (a set-piece holder just carries it in both hands, nose forward)
        if (convHold || koK) m.rotation.set(0, kr.heading, 1.25, 'YZX'); else m.rotation.set(0, kr.heading, 0.35, 'YZX');
        this.ballBlob.visible = true;
        this.ballBlob.position.set(m.position.x, 0.02, m.position.z);
        this.ballBlob.scale.setScalar(0.8 * BS / 1.75);   // in step with the ball
        this.ballBlob.material.opacity = 0.45;
        this.updateTrail(g, m.position);
        return;
      }
      // the try: the ball stays pinned under the scorer's hands while he is down on it
      const tsr = g.state === 'try' && g.tryInfo && g.tryInfo.scorer && this.rigs[g.tryInfo.scorer.id];
      if (tsr && tsr.ath && tsr.k2 && (tsr.mode === 'fallF' || tsr.mode === 'dive')) {
        tsr.root.updateMatrixWorld(true);
        tsr.ath.bone.hand_L.getWorldPosition(m.position); tsr.ath.bone.hand_R.getWorldPosition(this._v2);
        m.position.add(this._v2).multiplyScalar(0.5);
        m.position.y = Math.max(0.095 * BS, m.position.y - 0.08);
        m.rotation.set(0, tsr.heading + Math.PI / 2, 0);
        this.ballBlob.visible = true; this.ballBlob.position.set(m.position.x, 0.02, m.position.z);
        this.updateTrail(g, m.position);
        return;
      }
      // the strike: for the first beat of the kick clip the ball drops onto the boot (the engine launches it at
      // once); when the boot has met it, it leaves along the flight, the jump eased out by updateBall
      if (b.state === 'air' && b.kicked) {
        let kr = null;
        for (const q of g.players) { const r = this.rigs[q.id]; if (r && r.ath && r.mode === 'kick' && r.kickT > 0.62 - 0.075 && Math.hypot(q.x - b.x, q.y - b.y) < 4) kr = r; }
        if (kr) {
          kr.root.updateMatrixWorld(true);
          kr.ath.bone.toe_R.getWorldPosition(m.position);
          m.position.x += Math.cos(kr.heading) * 0.1; m.position.z -= Math.sin(kr.heading) * 0.1;
          m.position.y = Math.max(m.position.y + 0.05, 0.095 * BS);
          m.rotation.set(0, kr.heading, 1.25, 'YZX');
          this.ballBlob.visible = true; this.ballBlob.position.set(m.position.x, 0.02, m.position.z);
          this.updateTrail(g, m.position);
          return;
        }
      }
      this.ballBlob.visible = true;
      const z = Math.max(0, b.z);
      const bl = b.state === 'air' || b.state === 'loose' ? this.lead : 0;
      m.position.set(b.x + b.vx * bl, z + (b.vz || 0) * bl + 0.095 * BS, b.y + b.vy * bl);
      const hs = Math.hypot(b.vx || 0, b.vy || 0) || 1;
      let hd = Math.atan2(-(b.vy || 0), b.vx || 0.0001);
      if (b.state === 'anim' && g.conv) hd = Math.atan2(-(g.conv.gy - g.conv.sy), g.conv.gx - g.conv.sx);
      if ((b.state === 'air' && b.kicked) || b.state === 'anim') {
        if (b.kickType === 'grubber') {
          // grubber: hammered into the turf, nose down, tumbling fast
          m.rotation.set(0, hd, -0.32 - b.spin * 1.15, 'YZX');
        } else {
          // punt / drop / kickoff: end over end about the axis across the flight path
          m.rotation.set(0, hd, -b.spin * 0.85, 'YZX');
        }
      } else if (b.state === 'air') {
        // spiral pass: the spin is about the long axis (innermost euler), the nose follows the flight path
        const pitch = clamp((b.vz || 0) / hs * 0.55, -0.3, 0.55) + 0.1;
        m.rotation.set(b.spin * 2.4, hd, pitch, 'YZX');
      } else if (b.state === 'loose') {
        // a loose ball rolls end-over-end along its travel, with a wobble as it slows
        m.rotation.set(0, hd, -b.spin * 1.35 + Math.sin(b.spin * 0.5) * 0.12, 'YZX');
      } else {
        // dead ball resting (ruck / restart)
        m.rotation.set(0, 0, 0, 'YZX');
        m.position.y = 0.095 * BS;
      }
      // motion blur ghost for fast flight
      const v = Math.hypot(b.vx || 0, b.vy || 0, b.vz || 0);
      if ((b.state === 'air' || b.state === 'anim') && v > 9) {
        const gh = this.ballGhost, L = Math.min(0.9, v * 0.028);
        gh.visible = true;
        gh.position.copy(m.position).add(this._v3.set(-(b.vx || 0), -(b.vz || 0), -(b.vy || 0)).normalize().multiplyScalar(L * 0.5));
        gh.lookAt(this._v.copy(m.position));
        gh.scale.set(0.12 * BS, 0.12 * BS, L + 0.15 * BS);
        gh.material.opacity = clamp((v - 9) / 20, 0, 0.28);
      }
      const sh = clamp(1 - z / 18, 0.35, 1);
      this.ballBlob.position.set(b.x, 0.02, b.y);
      this.ballBlob.scale.setScalar(sh * (1 + z * 0.04) * BS / 1.75);
      this.ballBlob.material.opacity = sh;
      this.updateTrail(g, m.position);
    }

    updateMarkers(g, dt) {
      const b = g.ball, h = g.controlled, human = h && !g.autopilot && !this.menuMode && !this.cine && !this.replayCam;
      const live = ['play', 'ruck', 'restart', 'kickoff'].includes(g.state);
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 6);
      // controlled player
      const showCtrl = human && live;
      for (const m of [this.ctrlGlow, this.ctrlRing, this.ctrlArrow]) m.visible = showCtrl;
      if (showCtrl) {
        this.ctrlRing.position.set(h.x, 0.04, h.y);
        this.ctrlRing.scale.setScalar(1 + pulse * 0.08);
        this.ctrlGlow.position.set(h.x, 0.03, h.y);
        this.ctrlGlow.material.opacity = 0.45 + pulse * 0.25;
        this.ctrlArrow.position.set(h.x, 3.45 + Math.sin(this.time * 5) * 0.12, h.y);
        this.ctrlArrow.rotation.y = this.time * 2;
      }
      // smart-pass target
      let rcv = null;
      if (human && g.state === 'play' && b.carrier === h) rcv = g.pickReceiver(h, 0, 'human');
      this.passRing.visible = !!rcv;
      if (rcv) {
        this.passRing.position.set(rcv.x, 0.045, rcv.y);
        this.passRing.scale.setScalar(1 + (1 - pulse) * 0.1);
        const dx = rcv.x - h.x, dy = rcv.y - h.y, L = Math.hypot(dx, dy) || 1;
        this.setStrip(this.passStrip, h.x + (dx / L) * 1.1, h.y + (dy / L) * 1.1, rcv.x - (dx / L) * 1.0, rcv.y - (dy / L) * 1.0, 1.1, 1.6);
        this.passStrip.material.opacity = 0.85;
      } else this.passStrip.visible = false;
      // kick aim (charging) or kick in the air
      let showArc = false, showLand = false, lx = 0, ly = 0, landCol = 0xe8b64c;
      if (human && g.state === 'play' && b.carrier === h && h.kickCharge > 0) {
        const pw = Math.max(0.15, h.kickCharge), d = g.dir(h.team);
        // the arc of the kick that would go now: chip (tap), punt / box (hold), cross-field (J/K while holding)
        let type = h.kickType || (h.kickCharge < 0.24 ? 'chip' : 'punt');
        if (type === 'punt' && h.fromRuck > 0 && h.slot === 1) type = 'box';
        const k = g.kickPlan ? g.kickPlan(h, pw, clamp(this.aimY || 0, -1, 1), type, h.kickSide) : { tx: h.x + d * 30, ty: h.y, t: 2, z0: 0.8 };
        lx = k.tx; ly = k.ty;
        const T = k.t, vz = (-k.z0 + (9.8 * T * T) / 2) / T;
        const x0 = h.x + d * 0.4, arr = this.kickArc.geometry.attributes.position.array;
        for (let i = 0; i < this.arcN; i++) {
          const u = (i + 1) / (this.arcN + 1), t = u * T;
          arr[i * 3] = x0 + (lx - x0) * u;
          arr[i * 3 + 1] = Math.max(0.1, k.z0 + vz * t - 4.9 * t * t);
          arr[i * 3 + 2] = h.y + (ly - h.y) * u;
        }
        this.kickLabel = type;
        this.kickArc.geometry.attributes.position.needsUpdate = true;
        showArc = showLand = true;
      } else if (b.state === 'air' && b.kicked && !this.menuMode && !this.replayCam && !this.cine) {
        lx = b.tx; ly = b.ty; showLand = true; landCol = 0xffffff;
      }
      this.kickArc.visible = showArc;
      if (!showArc) this.kickLabel = null;
      // next defender a switch would pick
      const nx = g.switchTo, showNext = human && g.state === 'play' && nx && nx !== h && b.carrier && b.carrier.team !== (this.hudMe || 0) && !nx.off;
      this.nextRing.visible = !!showNext;
      if (showNext) { this.nextRing.position.set(nx.x, 0.04, nx.y); this.nextRing.material.opacity = 0.35 + 0.2 * pulse; }
      this.landRing.visible = this.landFill.visible = showLand;
      if (showLand) {
        this.landRing.position.set(lx, 0.05, ly); this.landFill.position.set(lx, 0.045, ly);
        this.landRing.material.color.setHex(landCol); this.landFill.material.color.setHex(landCol);
        this.landRing.scale.setScalar(1 + pulse * 0.12);
      }
      // ruck / restart: offside line for the defending side
      let off = null;
      if (g.state === 'ruck' && g.ruck) off = { x: g.ruck.x + g.dir(g.ruck.team) * 2.2, y: g.ruck.y };
      else if (g.state === 'restart' && g.restart) off = { x: g.restart.x + g.dir(g.restart.team) * 5, y: g.restart.y };
      this.ruckDisc.visible = g.state === 'ruck' && !!g.ruck && !this.replayCam && !this.cine && !this.menuMode;
      if (this.ruckDisc.visible) this.ruckDisc.position.set(g.ruck.x, 0.03, g.ruck.y);
      const showOff = !!off && !this.menuMode && !this.replayCam && !this.cine;
      this.offStrip.visible = this.offCurtain.visible = this.offLabel.visible = showOff;
      if (showOff) {
        const y0 = 0, y1 = F.W;   // touchline to touchline
        this.setStrip(this.offStrip, off.x, y0, off.x, y1, 1.1, 0);
        this.offCurtain.position.set(off.x, 0, (y0 + y1) / 2);
        this.offCurtain.scale.x = y1 - y0;
        this.offCurtain.material.opacity = 0.35 + pulse * 0.2;
        this.offLabel.position.set(off.x, 2.2, Math.max(1.5, y0 + 1));
      }
      // try zone: highlight where the human scores
      const showTZ = !this.menuMode && !g.autopilot && live && !this.replayCam && !this.cine;
      this.tryZone.visible = this.tryCurtain.visible = showTZ;
      if (showTZ) {
        const me = this.hudMe || 0, d = g.dir(me), line = d > 0 ? F.TRY_HI : F.TRY_LO;
        this.tryZone.position.set(line + d * 5, 0.025, 35);
        this.tryZone.rotation.y = d > 0 ? 0 : Math.PI;
        const att = b.carrier && b.carrier.team === me;
        const near = att ? clamp(1 - Math.abs(line - b.carrier.x) / 30, 0, 1) : 0;
        this.tryZone.material.opacity = 0.12 + (att ? 0.1 + near * 0.25 : 0) * (0.7 + 0.3 * pulse);
        this.tryCurtain.position.x = line;
        this.tryCurtain.material.opacity = near * (0.5 + 0.3 * pulse);
        this.tryCurtain.visible = near > 0.01;
      }
      // conversion aim line
      if (g.state === 'conversion' && g.conv && g.conv.phase === 'aim' && !this.menuMode) {
        this.setStrip(this.convStrip, g.conv.x, g.conv.y, g.conv.gx, 35, 1.0, 0.8);
        this.convStrip.material.opacity = 0.5;
      } else this.convStrip.visible = false;
    }

    updateParticles(dt) {
      this.particles = this.particles.filter((p) => (p.life -= dt) > 0);
      const pos = this.partPts.geometry.attributes.position, col = this.partPts.geometry.attributes.color;
      const n = Math.min(this.PMAX, this.particles.length);
      for (let i = 0; i < n; i++) {
        const p = this.particles[i];
        p.vz -= 9.8 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z = Math.max(0, p.z + p.vz * dt);
        pos.array[i * 3] = p.x; pos.array[i * 3 + 1] = p.z + 0.05; pos.array[i * 3 + 2] = p.y;
        if (!p._c) { setLin(this._pc, p.color); p._c = [this._pc.r, this._pc.g, this._pc.b]; }
        col.array[i * 3] = p._c[0]; col.array[i * 3 + 1] = p._c[1]; col.array[i * 3 + 2] = p._c[2];
      }
      this.partPts.geometry.setDrawRange(0, n);
      pos.needsUpdate = true; col.needsUpdate = true;
    }

    // metres of pitch visible across the screen at the look-at point
    viewWidth() {
      const k = this.menuMode || this.replayCam ? 1 : this.camMode === 'close' ? 0.78 : this.camMode === 'high' ? 1.12 : 1;
      return (this.w < this.h ? 27 : this.w < 900 ? 34 : 37) * k / this.cam.zoom;
    }

    // world point -> overlay pixels
    project(x, y, z) {
      const v = this._v.set(x, z, y).project(this.camera);
      return { x: (v.x + 1) / 2 * this.w, y: (1 - v.y) / 2 * this.h, ok: v.z < 1 };
    }

    // ================= broadcast HUD (2D overlay) =================
    drawOverlay(g, dt, ui) {
      const ctx = this.ctx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.hud.width, this.hud.height);
      if (this.menuMode) return;
      ctx.setTransform(this.hudDpr, 0, 0, this.hudDpr, 0, 0);
      if (this.walk) { this.drawWalkOverlay(g); return; }
      // soft broadcast vignette
      if (!this.vig || this.vig.w !== this.w || this.vig.h !== this.h) {
        const gr = ctx.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.45, this.w / 2, this.h / 2, Math.hypot(this.w, this.h) * 0.62);
        gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,8,20,0.32)');
        this.vig = { w: this.w, h: this.h, gr };
      }
      if (!this.usePost()) { ctx.fillStyle = this.vig.gr; ctx.fillRect(0, 0, this.w, this.h); }
      // replays and cut-scenes are clean TV pictures: no stamina bar or minimap over them
      if (!this.replayCam && !this.cine) this.drawPlayerMeters(g);
      if (!this.replayCam) this.drawPrompts(g, dt);
      this.drawScoreBug(g);
      if (!this.replayCam && !this.cine && !(g.prompts && g.prompts.length && g.state === 'play')) this.drawHint(ui);
      this.drawCommentary(dt);
      if (this.replayCam) this.drawReplayBadge();
      this.drawBanner(dt);
      this.drawPopups(dt);
      if (!this.replayCam && !this.cine) this.drawMinimap(g);
      if (g.state === 'conversion') this.drawConversion(g);
      if (g.state === 'halftime') this.drawHalftime(g);
    }

    drawScoreBug(g) {
      const ctx = this.ctx, k0 = kitOf(g, 0), k1 = kitOf(g, 1);
      const sc = this.w < 560 ? Math.max(0.68, this.w / 560) : 1;
      ctx.save();
      ctx.translate(this.touchUI ? 10 : 18, this.touchUI ? 10 : 18); ctx.scale(sc, sc);
      const H = 40, poss = g.possessionTeam(), GAP = 4, R6 = 6;
      let x = 0;
      // one rounded navy plate behind everything; blocks sit inside it with even gaps (nothing overlaps)
      const W = 48 + GAP + (128 + GAP) * 2 + 86;
      ctx.fillStyle = 'rgba(10,14,26,0.9)'; rr(ctx, -4, -4, W + 8, H + 8, 10); ctx.fill();
      // logo: the gold rugby ball with its seam and stitches
      ctx.save(); ctx.translate(x + 24, H / 2); ctx.rotate(-34 * DEG);
      const bg = ctx.createLinearGradient(0, -10, 0, 10); bg.addColorStop(0, '#F5D58A'); bg.addColorStop(0.55, '#E8B64C'); bg.addColorStop(1, '#B8862A');
      ctx.beginPath(); ctx.ellipse(0, 0, 17, 10, 0, 0, Math.PI * 2); ctx.fillStyle = bg; ctx.fill();
      ctx.strokeStyle = '#0A0E1A'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.ellipse(0, 2, 13, 6.5, 0, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
      ctx.strokeStyle = '#F4EFE6'; ctx.lineWidth = 1;
      for (let k = -3; k <= 3; k++) { const a = Math.PI * 1.5 + k * 0.11, sx = Math.cos(a) * 13, sy = 2 + Math.sin(a) * 6.5; ctx.beginPath(); ctx.moveTo(sx, sy - 1.8); ctx.lineTo(sx, sy + 1.8); ctx.stroke(); }
      ctx.restore();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      x += 48 + GAP;
      const team = (t, k) => {
        // team block: colour bar, short code, possession pip, score tile — all inside 128 px
        ctx.fillStyle = 'rgba(23,32,54,0.95)'; rr(ctx, x, 0, 128, H, R6); ctx.fill();
        ctx.fillStyle = k.main; rr(ctx, x + 6, 8, 4, H - 16, 2); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.font = `400 26px ${DISPLAY}`; ctx.textAlign = 'left';
        const d = g.teamDefs[t], nm = (d && (d.short || d.abbr)) || g.teams[t].name;
        ctx.fillText(nm.toUpperCase().slice(0, 4), x + 17, H / 2 + 2, 52);
        if (poss === t && g.state === 'play' && !this.replayCam) {
          ctx.save(); ctx.translate(x + 76, H / 2); ctx.rotate(-0.5);
          ctx.fillStyle = '#F4EFE6'; ctx.beginPath(); ctx.ellipse(0, 0, 6, 3.8, 0, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = PAL.ivory; rr(ctx, x + 88, 4, 36, H - 8, 4); ctx.fill();
        ctx.fillStyle = '#0A0E1A'; ctx.font = `400 28px ${DISPLAY}`; ctx.textAlign = 'center';
        ctx.fillText(String(g.teams[t].score), x + 106, H / 2 + 2);
        // sin-binned players: a yellow card each, draining as the suspension runs out
        const binned = g.players.filter((p) => p.team === t && p.off > 0);
        binned.forEach((p, i) => {
          const cx = x + 58 + i * 10, kk = clamp(p.off / (g.halfLength * 2 / 7), 0, 1);
          ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(cx, 8, 7, 11);
          ctx.fillStyle = '#F2C230'; ctx.fillRect(cx, 8 + 11 * (1 - kk), 7, 11 * kk);
        });
        x += 128 + GAP;
      };
      team(0, k0); team(1, k1);
      // clock (tenths in the last minute of the half, like a real broadcast)
      const mins = g.gameMinutes(), mm = Math.floor(mins), ss = Math.floor((mins - mm) * 60);
      const halfLen = g.half <= 2 ? 7 : 5, elapsedHalf = (mins - (Math.ceil(mins / halfLen) - 1) * halfLen) % halfLen || (mm % halfLen === 0 && ss === 0 && g.clock > 0 ? halfLen : 0);
      const remain = halfLen - elapsedHalf;
      const clockText = remain < 1 && remain > 0 ? `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${Math.floor((mins * 10) % 10)}` : `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
      ctx.fillStyle = g.timeUp ? '#E5484D' : g.golden ? GOLD : 'rgba(23,32,54,0.95)'; rr(ctx, x, 0, 86, H, R6); ctx.fill();
      // the digits own the left of the block, the half / TIME tag the right: sized so they never touch
      ctx.fillStyle = '#ffffff'; ctx.font = `400 ${clockText.length > 5 ? 22 : 25}px ${DISPLAY}`; ctx.textAlign = 'center';
      ctx.fillText(clockText, x + 31, H / 2 + 2, 52);
      ctx.font = `800 8px ${BODY}`; ctx.fillStyle = g.timeUp ? '#ffd9d9' : g.golden ? PAL.ink : GOLD;
      ctx.fillText(TX(g.timeUp ? 'TIME' : g.golden ? 'GP' : g.half === 1 ? '1H' : '2H'), x + 72.5, H / 2 + 1, 23);
      x += 86;
      // momentum: a tug-of-war bar under the two teams, glowing for the side on a roll
      if (g.momentum) {
        const mx = 52, mw = 260, my = H + 8, mid = mx + mw / 2;
        ctx.fillStyle = 'rgba(10,14,26,0.85)'; ctx.fillRect(mx, my, mw, 4);
        const m0 = g.momentum[0], m1 = g.momentum[1];
        ctx.fillStyle = k0.main; ctx.fillRect(mid - (mw / 2) * m0, my, (mw / 2) * m0, 4);
        ctx.fillStyle = k1.main; ctx.fillRect(mid, my, (mw / 2) * m1, 4);
        ctx.fillStyle = PAL.ivory; ctx.fillRect(mid - 0.5, my - 1, 1, 6);
        for (const [t, m] of [[0, m0], [1, m1]]) {
          if (m < 0.8) continue;
          const a = 0.55 + 0.45 * Math.sin(this.time * 6);
          ctx.globalAlpha = a; ctx.fillStyle = GOLD;
          ctx.fillRect(t === 0 ? mid - (mw / 2) * m : mid, my - 1, (mw / 2) * m, 1);
          ctx.globalAlpha = 1;
        }
      }
      // attack direction strip under the bug
      if (!g.autopilot && !this.replayCam) {
        // hudMe: the side this screen plays (online guest = 1), hudNick: the player's nickname in front of the team
        const me = this.hudMe || 0, km = me ? k1 : k0, who = (this.hudNick ? String(this.hudNick).toUpperCase() + ' · ' : '') + g.teams[me].name;
        const d = g.dir(me), txt = this.rotated ? `${who} ATTACK  ▲` : d > 0 ? `${who} ATTACK  ▶▶` : `◀◀  ${who} ATTACK`;
        ctx.font = `400 19px ${DISPLAY}`;
        const tw = ctx.measureText(txt).width + 26;
        ctx.fillStyle = km.main; rr(ctx, 52, H + 16, tw, 24, 6); ctx.fill();
        ctx.fillStyle = luminance(km.main) > 0.62 ? '#0A0E1A' : '#ffffff'; ctx.textAlign = 'center';
        ctx.fillText(txt, 52 + tw / 2, H + 29);
      }
      ctx.restore();
    }

    // commentary lower-third: one line at a time, slides in from the left
    commentary(text, color) { this.comm = { text, color: color || GOLD, t: 0 }; }
    drawCommentary(dt) {
      const c = this.comm;
      if (!c) return;
      c.t += dt;
      const life = 3.6;
      if (c.t > life) { this.comm = null; return; }
      const ctx = this.ctx, inK = Math.min(1, c.t / 0.25), outK = Math.min(1, (life - c.t) / 0.35), k = Math.min(inK, outK);
      ctx.save();
      ctx.globalAlpha = k;
      ctx.font = `600 ${this.w < 600 ? 13 : 15}px ${BODY}`;
      const tw = Math.min(this.w - 60, ctx.measureText(c.text).width + 40);
      const X = 18 - (1 - inK) * 60, Y = this.h - (this.touchUI ? 200 : 104), H = 34;
      ctx.fillStyle = 'rgba(10,14,26,0.9)'; slant(ctx, X, Y, tw + 44, H, 8); ctx.fill();
      ctx.fillStyle = c.color; slant(ctx, X, Y, 34, H, 8); ctx.fill();
      ctx.fillStyle = luminance(c.color) > 0.6 ? '#0A0E1A' : '#fff';
      // clean drawn mic glyph (no emoji in the broadcast design)
      const mx = X + 17, my = Y + H / 2;
      ctx.save(); ctx.translate(mx, my); ctx.lineCap = 'round'; ctx.lineWidth = 1.6; ctx.strokeStyle = ctx.fillStyle;
      ctx.beginPath(); ctx.arc(0, -1, 3.4, Math.PI, 0); ctx.lineTo(3.4, 2.2); ctx.arc(0, 2.2, 3.4, 0, Math.PI, false); ctx.lineTo(-3.4, -1); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-5.2, 2.2); ctx.lineTo(5.2, 2.2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-1.8, 5.4); ctx.lineTo(1.8, 5.4); ctx.moveTo(0, 2.2); ctx.lineTo(0, 5.4); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#eef2fb'; ctx.font = `600 ${this.w < 600 ? 13 : 15}px ${BODY}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(c.text, X + 44, Y + H / 2 + 1, tw - 10);
      ctx.restore();
    }
    drawReplayBadge() {
      const ctx = this.ctx, X = this.w - 150, Y = 18;
      ctx.save();
      ctx.fillStyle = 'rgba(10,14,26,0.92)'; slant(ctx, X, Y, 132, 36, 7); ctx.fill();
      ctx.fillStyle = '#E5484D'; ctx.beginPath(); ctx.arc(X + 20, Y + 18, 6 + Math.sin(this.time * 6) * 1.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `400 24px ${DISPLAY}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(TX('REPLAY'), X + 34, Y + 19);
      ctx.font = `700 10px ${BODY}`; ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.textAlign = 'center';
      ctx.fillText(TX(this.touchUI ? 'TAP TO SKIP' : 'SPACE TO SKIP'), this.w / 2, this.h - 22);
      // letterbox bars for a cinematic feel
      ctx.fillStyle = 'rgba(0,0,0,0.85)';
      ctx.fillRect(0, 0, this.w, Math.max(0, 6)); ctx.fillRect(0, this.h - 6, this.w, 6);
      ctx.restore();
    }

    drawHint(ui) {
      if (!ui || !ui.hint || this.touchUI) return;
      const ctx = this.ctx, parts = ui.hint.split(' · ');
      ctx.save();
      ctx.textBaseline = 'middle';
      // measure: keycaps for key names
      const KEY = /^(SPACE|SHIFT|ESPACE|MAJ|[A-Z])$/;
      const segs = [];
      let total = 0;
      parts.forEach((p, i) => {
        const words = p.split(' ');
        for (const w of words) {
          const key = KEY.test(w);
          ctx.font = key ? `800 11px ${BODY}` : `600 13px ${BODY}`;
          const ww = ctx.measureText(w).width + (key ? 14 : 0);
          segs.push({ w, key, ww }); total += ww + 5;
        }
        if (i < parts.length - 1) { segs.push({ sep: true, ww: 14 }); total += 19; }
      });
      const H = 34, W = total + 28, X = (this.w - W) / 2, Y = this.h - H - 18;
      ctx.fillStyle = 'rgba(10,14,26,0.88)'; slant(ctx, X, Y, W, H, 8); ctx.fill();
      ctx.fillStyle = GOLD; slant(ctx, X - 2, Y, 6, H, 8); ctx.fill();
      let x = X + 16;
      for (const s of segs) {
        if (s.sep) { ctx.fillStyle = 'rgba(232,182,76,0.7)'; ctx.fillRect(x + 6, Y + 12, 2, H - 24); x += 19; continue; }
        if (s.key) {
          ctx.fillStyle = '#F4EFE6'; rr(ctx, x, Y + 8, s.ww, H - 16, 4); ctx.fill();
          ctx.fillStyle = '#0A0E1A'; ctx.font = `800 11px ${BODY}`; ctx.textAlign = 'center';
          ctx.fillText(s.w, x + s.ww / 2, Y + H / 2 + 1);
        } else {
          ctx.fillStyle = '#F4EFE6'; ctx.font = `600 13px ${BODY}`; ctx.textAlign = 'left';
          ctx.fillText(s.w, x, Y + H / 2 + 1);
        }
        x += s.ww + 5;
      }
      ctx.restore();
    }

    drawPlayerMeters(g) {
      const h = g.controlled;
      if (!h || g.autopilot || g.state !== 'play') return;
      const ctx = this.ctx, p = this.project(h.x, h.y, 0);
      if (!p.ok) return;
      const W = 46, X = p.x - W / 2, Y = p.y + 16;
      ctx.fillStyle = 'rgba(8,12,24,0.7)'; rr(ctx, X - 2, Y - 2, W + 4, 8, 4); ctx.fill();
      // the lighter track is the tank's ceiling: it shrinks as match fatigue builds
      ctx.fillStyle = 'rgba(244,239,230,0.16)'; rr(ctx, X, Y, Math.max(3, W * (h.maxSt == null ? 1 : h.maxSt)), 4, 2); ctx.fill();
      ctx.fillStyle = h.stamina > 0.3 ? '#E8B64C' : '#E5484D'; rr(ctx, X, Y, Math.max(3, W * h.stamina), 4, 2); ctx.fill();
      if (h.kickCharge > 0) {
        const KW = 120, KX = p.x - KW / 2, KY = Y + 12;
        ctx.fillStyle = 'rgba(8,12,24,0.85)'; slant(ctx, KX - 6, KY - 4, KW + 12, 22, 4); ctx.fill();
        const gr = ctx.createLinearGradient(KX, 0, KX + KW, 0);
        gr.addColorStop(0, '#E8B64C'); gr.addColorStop(0.6, '#E8B64C'); gr.addColorStop(1, '#E5484D');
        ctx.fillStyle = gr; ctx.fillRect(KX, KY, KW * h.kickCharge, 14);
        ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1; ctx.strokeRect(KX + 0.5, KY + 0.5, KW - 1, 13);
        ctx.fillStyle = '#fff'; ctx.font = `400 15px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(TX({ chip: 'CHIP', punt: 'PUNT', box: 'BOX KICK', cross: 'CROSS-FIELD KICK' }[this.kickLabel] || 'KICK POWER'), p.x, KY + 8);
      }
    }

    drawBanner(dt) {
      const b = this.bannerState;
      if (!b) return;
      b.t += dt;
      if (b.t > 1.8) { this.bannerState = null; return; }
      const ctx = this.ctx, inT = Math.min(1, b.t / 0.22), outT = Math.min(1, (1.8 - b.t) / 0.3);
      const e = 1 - Math.pow(1 - inT, 3);
      const y = this.h * 0.24, H = 50, W = Math.min(this.w - 40, 560);
      const X = (this.w - W) / 2 + (1 - e) * -this.w * 0.6;
      ctx.save();
      ctx.globalAlpha = Math.min(e, outT);
      ctx.fillStyle = 'rgba(10,14,26,0.9)'; slant(ctx, X, y, W, H, 16); ctx.fill();
      ctx.fillStyle = b.color; slant(ctx, X, y, 18, H, 16); ctx.fill();
      ctx.fillRect(X + 10, y + H - 4, W - 14, 4);
      ctx.fillStyle = '#fff'; ctx.font = `400 38px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(b.text, X + W / 2 + 8, y + H / 2 + 2);
      ctx.restore();
    }

    drawPopups(dt) {
      const ctx = this.ctx;
      this.popups = this.popups.filter((p) => (p.t += dt) < (p.big ? 2.4 : 1.4));
      let i = 0;
      for (const p of this.popups) {
        const life = p.big ? 2.4 : 1.4;
        const a = clamp(Math.min(p.t * 6, (life - p.t) * 3), 0, 1);
        const col = p.team == null || !this.game ? GOLD : kitOf(this.game, p.team).main;
        ctx.save();
        ctx.globalAlpha = a;
        if (p.big) {
          const scl = 1 + Math.max(0, 0.35 - p.t) * 2;
          const y = this.h * 0.36;
          // sweeping band
          const bw = Math.min(this.w, 900), sweep = Math.min(1, p.t * 4);
          ctx.fillStyle = col; ctx.globalAlpha = a * 0.92;
          slant(ctx, this.w / 2 - (bw / 2) * sweep, y - 48, bw * sweep, 96, 30); ctx.fill();
          ctx.fillStyle = 'rgba(10,14,26,0.55)';
          slant(ctx, this.w / 2 - (bw / 2) * sweep, y + 36, bw * sweep, 12, 4); ctx.fill();
          ctx.globalAlpha = a;
          ctx.translate(this.w / 2, y); ctx.scale(scl, scl); ctx.transform(1, 0, -0.12, 1, 0, 0);
          ctx.font = `400 ${this.w < 600 ? 92 : 128}px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(5,9,20,0.85)'; ctx.strokeText(p.text, 0, 6);
          ctx.fillStyle = GOLD; ctx.fillText(p.text, 0, 6);
        } else {
          ctx.font = `400 30px ${DISPLAY}`;
          const tw = ctx.measureText(p.text).width + 44, X = this.w / 2 - tw / 2, Y = (this.touchUI ? 70 : 96) + i * 46 - Math.min(0, -p.t) ;
          const slide = (1 - Math.min(1, p.t * 6)) * 30;
          ctx.translate(slide, 0);
          ctx.fillStyle = 'rgba(10,14,26,0.9)'; slant(ctx, X, Y, tw, 38, 8); ctx.fill();
          ctx.fillStyle = col; slant(ctx, X, Y, 10, 38, 8); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(p.text, X + tw / 2 + 4, Y + 21);
          i++;
        }
        ctx.restore();
      }
    }

    drawMinimap(g) {
      const ctx = this.ctx;
      const mw = Math.min(190, this.w * 0.26), mh = (mw * F.W) / F.L;
      const X = this.w - mw - 18, Y = this.touchUI ? 112 : this.h - mh - 18, k = mw / F.L;
      ctx.save();
      ctx.fillStyle = 'rgba(10,14,26,0.85)'; rr(ctx, X - 6, Y - 6, mw + 12, mh + 12, 8); ctx.fill();
      for (let i = 0; i < 12; i++) { ctx.fillStyle = i % 2 ? 'rgba(61,139,63,0.9)' : 'rgba(52,124,55,0.9)'; ctx.fillRect(X + i * 10 * k, Y, 10 * k + 0.5, mh); }
      for (const [x0, x1] of [[0, F.TRY_LO], [F.TRY_HI, F.L]]) {
        const owner = g.teams.findIndex((t) => (x0 === 0 ? t.dir > 0 : t.dir < 0));
        ctx.globalAlpha = 0.55; ctx.fillStyle = kitOf(g, owner).main; ctx.fillRect(X + x0 * k, Y, (x1 - x0) * k, mh); ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1;
      ctx.strokeRect(X + 0.5, Y + 0.5, mw - 1, mh - 1);
      ctx.beginPath();
      for (const x of [F.TRY_LO, F.MID, F.TRY_HI]) { ctx.moveTo(X + x * k, Y); ctx.lineTo(X + x * k, Y + mh); }
      ctx.stroke();
      for (const p of g.players) {
        const me = p === g.controlled && !g.autopilot;
        ctx.fillStyle = kitOf(g, p.team).main;
        ctx.beginPath(); ctx.arc(X + p.x * k, Y + p.y * k, me ? 3.6 : 2.6, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = me ? 2 : 0.8; ctx.strokeStyle = me ? GOLD : 'rgba(255,255,255,0.7)'; ctx.stroke();
      }
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(X + g.ball.x * k, Y + g.ball.y * k, 2.2, 0, Math.PI * 2); ctx.fill();
      // camera window
      const width = this.viewWidth();
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.strokeRect(X + (this.camLook.x - width / 2) * k, Y, width * k, mh);
      ctx.restore();
    }

    drawHalftime(g) {
      if (g.half >= 2) { this.drawGolden(g); return; }
      const ctx = this.ctx, W = Math.min(460, this.w - 32), H = 400, X = (this.w - W) / 2, Y = Math.max(20, this.h / 2 - H / 2);
      const k0 = kitOf(g, 0), k1 = kitOf(g, 1);
      ctx.save();
      ctx.fillStyle = GOLD; slant(ctx, X + 20, Y - 18, 160, 34, 8); ctx.fill();
      ctx.fillStyle = '#0A0E1A'; ctx.font = `400 26px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(TX('HALF TIME'), X + 100, Y);
      ctx.fillStyle = 'rgba(10,14,26,0.93)'; rr(ctx, X, Y + 16, W, H - 16, 10); ctx.fill();
      ctx.fillStyle = k0.main; ctx.fillRect(X, Y + 16, 10, H - 16);
      ctx.fillStyle = k1.main; ctx.fillRect(X + W - 10, Y + 16, 10, H - 16);
      ctx.font = `400 34px ${DISPLAY}`; ctx.fillStyle = '#fff';
      ctx.fillText(g.teams[0].name, X + W * 0.22, Y + 60); ctx.fillText(g.teams[1].name, X + W * 0.78, Y + 60);
      ctx.font = `400 70px ${DISPLAY}`;
      ctx.fillText(`${g.teams[0].score}  –  ${g.teams[1].score}`, this.w / 2, Y + 104);
      // first-half numbers, broadcast style: a bar per stat split in the two team colours
      const s = g.stats, poss = s[0].possession + s[1].possession || 1, terr = s[0].territory + s[1].territory || 1;
      const rows = [
        [TX('POSSESSION'), Math.round(s[0].possession / poss * 100), Math.round(s[1].possession / poss * 100), '%'],
        [TX('TERRITORY'), Math.round(s[0].territory / terr * 100), Math.round(s[1].territory / terr * 100), '%'],
        [TX('METRES'), Math.round(Math.max(0, s[0].metres)), Math.round(Math.max(0, s[1].metres)), ''],
        [TX('TACKLES'), s[0].tackles, s[1].tackles, ''],
        [TX('LINE BREAKS'), s[0].linebreaks, s[1].linebreaks, ''],
        [TX('OFFLOADS'), s[0].offloads, s[1].offloads, ''],
        [TX('TURNOVERS WON'), s[0].turnovers, s[1].turnovers, ''],
        [TX('PENALTIES CONCEDED'), s[0].conceded, s[1].conceded, ''],
      ];
      let ry = Y + 140;
      for (const [label, a, b, suf] of rows) {
        const tot = (a + b) || 1, bw = W - 120, bx = X + 60;
        ctx.font = `700 10px ${BODY}`; ctx.fillStyle = 'rgba(244,239,230,0.6)'; ctx.textAlign = 'center';
        ctx.fillText(label, this.w / 2, ry);
        ctx.font = `400 22px ${DISPLAY}`; ctx.fillStyle = PAL.ivory;
        ctx.textAlign = 'left'; ctx.fillText(a + suf, X + 22, ry + 12);
        ctx.textAlign = 'right'; ctx.fillText(b + suf, X + W - 22, ry + 12);
        ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(bx, ry + 9, bw, 6);
        ctx.fillStyle = k0.main; ctx.fillRect(bx, ry + 9, bw * a / tot - 1, 6);
        ctx.fillStyle = k1.main; ctx.fillRect(bx + bw * a / tot + 1, ry + 9, bw * b / tot - 1, 6);
        ry += 29;
      }
      ctx.font = `600 13px ${BODY}`; ctx.fillStyle = '#b9c4d8'; ctx.textAlign = 'center';
      ctx.fillText(TX(g.stateT > 2.5 ? (this.touchUI ? 'Tap to start the second half' : 'Press SPACE for the second half · ends swap') : 'Ends swap for the second half'), this.w / 2, Y + H - 18);
      ctx.restore();
    }

    // knockout level at the end of time: golden point card
    drawGolden(g) {
      const ctx = this.ctx, W = Math.min(480, this.w - 32), H = 180, X = (this.w - W) / 2, Y = this.h / 2 - H / 2;
      ctx.save();
      ctx.fillStyle = 'rgba(10,14,26,0.94)'; slant(ctx, X, Y, W, H, 14); ctx.fill();
      ctx.fillStyle = GOLD; slant(ctx, X, Y, W, 6, 2); ctx.fill(); slant(ctx, X, Y + H - 6, W, 6, 2); ctx.fill();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `400 58px ${DISPLAY}`; ctx.fillStyle = GOLD;
      ctx.fillText(TX('GOLDEN POINT'), this.w / 2, Y + 54);
      ctx.font = `400 30px ${DISPLAY}`; ctx.fillStyle = PAL.ivory;
      ctx.fillText(`${g.teams[0].name}  ${g.teams[0].score} – ${g.teams[1].score}  ${g.teams[1].name}`, this.w / 2, Y + 100);
      ctx.font = `600 13px ${BODY}`; ctx.fillStyle = '#b9c4d8';
      ctx.fillText(TX(g.stateT > 2.5 ? (this.touchUI ? 'Tap to kick off extra time' : 'Next score wins · press SPACE') : 'Next score wins'), this.w / 2, Y + 144);
      ctx.restore();
    }

    // context button prompts over the controlled player (keyboard, gamepad or touch glyphs)
    drawPrompts(g, dt) {
      const list = g.prompts || [];
      const h = g.controlled;
      this.promptA = (this.promptA || 0) + ((list.length && h && !g.autopilot ? 1 : 0) - (this.promptA || 0)) * Math.min(1, dt * 10);
      if (this.promptA < 0.02 || !h || !list.length || g.state === 'conversion') return;
      const pad = this.padMode;
      const d = g.dir(this.hudMe || 0), fwd = this.rotated ? '▲' : d > 0 ? '▶' : '◀';
      const KB = { pass: ['SPACE', 'Pass'], step: ['E', 'Step'], fend: ['F', 'Fend'], kick: ['L', 'Kick'], offload: ['SPACE', 'Offload'], drive: [fwd, 'Leg drive'],
        cross: ['J/K', 'Cross-kick'], crossSet: ['L', 'Let go'], dive: ['L', 'Dive'], switch: ['SPACE', 'Switch'], jackal: ['E', 'Jackal'], counter: ['F', 'Counter-ruck'],
        quick: ['SPACE', 'Quick ball'], secure: ['F', 'Secure'], tap: ['SPACE', 'Quick tap'], touch: ['L', 'Kick to touch'], strike: ['SPACE', 'Strike'] };
      const PAD = { SPACE: 'A', E: 'B', F: 'Y', L: 'X', 'J/K': 'LB/RB', G: 'L3' };
      const items = list.slice(0, 3).map((k) => { const v = KB[k] || [k, k]; return [pad ? PAD[v[0]] || TX('L-STICK') : TX(v[0]), TX(v[1])]; });
      const p = this.project(h.x, h.y, 3.35 - (this.rigs[h.id].fall || 0) * 1.6);
      if (!p.ok) return;
      const ctx = this.ctx;
      ctx.save();
      ctx.globalAlpha = this.promptA;
      ctx.textBaseline = 'middle';
      const parts = items.map(([key, label]) => {
        ctx.font = `800 11px ${BODY}`; const kw = Math.max(20, ctx.measureText(key).width + 12);
        ctx.font = `700 12px ${BODY}`; const lw = ctx.measureText(label).width;
        return { key, label, kw, lw, w: kw + lw + 16 };
      });
      const total = parts.reduce((a, q) => a + q.w, 0) + (parts.length - 1) * 6;
      let x = p.x - total / 2;
      const y = p.y - 34 - (1 - this.promptA) * 8;
      for (const q of parts) {
        ctx.fillStyle = 'rgba(10,14,26,0.82)'; rr(ctx, x, y - 12, q.w, 24, 7); ctx.fill();
        ctx.fillStyle = PAL.ivory; rr(ctx, x + 3, y - 9, q.kw, 18, 5); ctx.fill();
        ctx.fillStyle = PAL.ink; ctx.font = `800 11px ${BODY}`; ctx.textAlign = 'center';
        ctx.fillText(q.key, x + 3 + q.kw / 2, y + 1);
        ctx.fillStyle = PAL.ivory; ctx.font = `700 12px ${BODY}`; ctx.textAlign = 'left';
        ctx.fillText(q.label, x + q.kw + 9, y + 1);
        x += q.w + 6;
      }
      ctx.restore();
    }

    drawConversion(g) {
      const cv = g.conv, ctx = this.ctx;
      if (!cv || cv.phase !== 'aim') return;
      const W = Math.min(440, this.w - 60), X = (this.w - W) / 2, Y = this.touchUI ? 150 : 140;
      ctx.save();
      ctx.fillStyle = 'rgba(10,14,26,0.9)'; slant(ctx, X - 24, Y - 44, W + 48, 92, 12); ctx.fill();
      ctx.fillStyle = kitOf(g, cv.team).main; slant(ctx, X - 24, Y - 44, 12, 92, 12); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `400 24px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const kn = cv.kicker && cv.kicker.name ? String(cv.kicker.name).split(' ').slice(-1)[0].toUpperCase() : '';
      ctx.fillText(TX(cv.human ? 'CONVERSION — PRESS SPACE IN THE GREEN' : `${g.teams[cv.team].name} CONVERSION${kn ? ' · ' + kn : ''}`), this.w / 2, Y - 22);
      ctx.fillStyle = '#2a3142'; rr(ctx, X, Y, W, 20, 10); ctx.fill();
      const zw = (cv.zone * W) / 2;
      const gr = ctx.createLinearGradient(X + W / 2 - zw, 0, X + W / 2 + zw, 0);
      gr.addColorStop(0, '#B8862F'); gr.addColorStop(0.5, '#F5D58A'); gr.addColorStop(1, '#B8862F');
      ctx.fillStyle = gr; rr(ctx, X + W / 2 - zw, Y, zw * 2, 20, 6); ctx.fill();
      const mx = X + W / 2 + (cv.marker * W) / 2;
      ctx.fillStyle = GOLD; ctx.fillRect(mx - 3, Y - 7, 6, 34);
      ctx.restore();
    }
  }

  R.Renderer3D = Renderer3D;
  // kit helpers shared with the card portraits (src/portraits.js)
  R.Kit = { kitOf, patternOf, drawShirt: (ctx, kit, pat, p, def) => Renderer3D.prototype.drawShirt.call(null, ctx, kit, pat, p, def) };
})(globalThis);
