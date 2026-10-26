// three.js renderer: same public interface as the 2D Renderer in render.js
// (constructor(canvas), draw(g, dt, ui), popup, banner, burst, resize, cam, shake,
// popups, particles, menuMode, touchUI, aimY). Reads game state only.
// World mapping: engine x -> three x, engine y -> three z, height (ball.z) -> three y.
(function (root) {
  'use strict';
  const R = root.Rugby, THREE = root.THREE;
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
  const BS = 1.75; // ball scale
  // post-processing scripts (vendor/three-post.js) are optional: without them the match renders directly
  const POST = !!(THREE.EffectComposer && THREE.RenderPass && THREE.ShaderPass && THREE.UnrealBloomPass);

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
      this.snap = true;
      this.fontGen = 0;
      this.rimU = { value: new THREE.Color(0.25, 0.25, 0.28) };

      this.buildLights();
      this.buildSky();
      this.buildGround();
      this.buildPosts();
      this.buildStadium();
      this.buildPlayers();
      this.buildBall();
      this.buildMarkers();
      this.buildParticles();
      this.buildPost();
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

    // player-facing options: camera preset and graphics quality ('low' = no post-processing, no shadows)
    setOptions(o = {}) {
      if (o.camera) this.camMode = o.camera;
      if (o.quality && o.quality !== this.quality) {
        this.quality = o.quality;
        const low = o.quality === 'low';
        this.gl.shadowMap.enabled = !low;
        this.sun.castShadow = !low;
        this.scene.traverse((m) => { if (m.material) { const ms = Array.isArray(m.material) ? m.material : [m.material]; for (const x of ms) x.needsUpdate = true; } });
        this.resize();
      }
    }
    usePost() { return !!this.post && this.quality !== 'low'; }

    resize() {
      const low = this.quality === 'low';
      const dpr = Math.min(low ? 1 : this.post ? 1.5 : 2, root.devicePixelRatio || 1);
      this.dpr = dpr;
      this.w = root.innerWidth; this.h = root.innerHeight;
      this.gl.setPixelRatio(dpr);
      this.gl.setSize(this.w, this.h, true);
      if (this.post) {
        this.post.comp.setPixelRatio(dpr);
        this.post.comp.setSize(this.w, this.h);
        this.post.grade.uniforms.uRes.value.set(this.w * dpr, this.h * dpr);
      }
      this.hud.width = Math.floor(this.w * dpr); this.hud.height = Math.floor(this.h * dpr);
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
        if (gl2 && THREE.WebGLMultisampleRenderTarget) { rt = new THREE.WebGLMultisampleRenderTarget(16, 16, opts); rt.samples = 4; }
        else rt = new THREE.WebGLRenderTarget(16, 16, opts);
        const comp = new THREE.EffectComposer(gl, rt);
        comp.addPass(new THREE.RenderPass(this.scene, this.camera));
        const bloom = new THREE.UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.6, 0.86);
        comp.addPass(bloom);
        const grade = new THREE.ShaderPass(GRADE);
        comp.addPass(grade);
        if (!gl2 && THREE.FXAAShader) {
          const fx = new THREE.ShaderPass(THREE.FXAAShader);
          comp.addPass(fx);
          this.fxaa = fx;
        }
        this.post = { comp, bloom, grade };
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
          sun: ['#fff3e0', 2.6], sunOff: [-70, 120, 55], fill: ['#c6d8ff', 0.45], fillOff: [70, 50, -80], hemi: ['#cfe2ff', '#3a5a2a', 0.45],
          fog: '#bccfe4', fogN: 300, fogF: 1100, exp: 0.82, env: 0.9, lamps: 1.0, glow: 0, shafts: 0, crowd: [1.0, 1.0, 0.97], rim: [0.06, 0.06, 0.07], bloom: [0.25, 0.9], led: 1.3,
          grade: { sat: 1.1, con: 1.06, low: [0.98, 1.0, 1.04], high: [1.03, 1.0, 0.95], vig: 0.28 },
        },
        dusk: {
          top: '#27306a', hor: '#f0965a', ground: '#3a3036', sunCol: [1.0, 0.55, 0.25], cloud: 0.55, cloudCol: '#ffb27a', cloudShade: '#5a4060', stars: 0.15, disc: 3,
          sun: ['#ffb070', 2.2], sunOff: [-110, 42, -90], fill: ['#dfe6ff', 0.8], fillOff: [-30, 90, 110], hemi: ['#ffc9a8', '#2a3a2a', 0.35],
          fog: '#7a5868', fogN: 220, fogF: 800, exp: 0.95, env: 0.9, lamps: 3.5, glow: 0.55, shafts: 0.035, crowd: [0.95, 0.78, 0.68], rim: [0.45, 0.28, 0.16], bloom: [0.4, 0.84], led: 1.6,
          grade: { sat: 1.12, con: 1.08, low: [0.95, 0.98, 1.08], high: [1.06, 1.0, 0.92], vig: 0.34 },
        },
        night: {
          top: '#02040c', hor: '#16223e', ground: '#0a0d14', sunCol: [0.0, 0.0, 0.0], cloud: 0.35, cloudCol: '#1d2638', cloudShade: '#0b0f18', stars: 1, disc: 0,
          sun: ['#f2f6ff', 2.5], sunOff: [-75, 105, 85], fill: ['#e6eeff', 1.15], fillOff: [85, 70, -80], hemi: ['#8fa6d6', '#1a2a1a', 0.18],
          fog: '#0a1022', fogN: 200, fogF: 700, exp: 1.0, env: 0.7, lamps: 8, glow: 1, shafts: 0.06, crowd: [0.78, 0.8, 0.9], rim: [0.3, 0.32, 0.38], bloom: [0.55, 0.8], led: 2.0,
          grade: { sat: 1.12, con: 1.1, low: [0.94, 0.98, 1.1], high: [1.04, 1.02, 0.97], vig: 0.38 },
        },
      }[tod];
      if (!P) return;
      this.tod = tod;
      const U = this.skyU;
      setLin(U.uTop.value, P.top); setLin(U.uHor.value, P.hor); setLin(U.uGround.value, P.ground);
      U.uSunCol.value.setRGB(...P.sunCol); U.uCloud.value = P.cloud; setLin(U.uCloudCol.value, P.cloudCol); setLin(U.uCloudShade.value, P.cloudShade);
      U.uStars.value = P.stars; U.uSunDisc.value = P.disc;
      this.sunOffset.set(...P.sunOff); U.uSunDir.value.copy(this.sunOffset).normalize();
      setLin(this.sun.color, P.sun[0]); this.sun.intensity = P.sun[1];
      setLin(this.fill.color, P.fill[0]); this.fill.intensity = P.fill[1]; this.fillOffset.set(...P.fillOff);
      setLin(this.hemi.color, P.hemi[0]); setLin(this.hemi.groundColor, P.hemi[1]); this.hemi.intensity = P.hemi[2];
      setLin(this.scene.fog.color, P.fog); this.scene.fog.near = P.fogN; this.scene.fog.far = P.fogF;
      this.gl.toneMappingExposure = P.exp;
      this.rimU.value.setRGB(...P.rim);
      this.envIntensity = P.env;
      // floodlights: lamp heads, halos, flares and light shafts
      if (this.lampMat) this.lampMat.color.setScalar(P.lamps);
      if (this.roofLampMat) this.roofLampMat.color.setScalar(Math.max(1, P.lamps * 0.7));
      for (const gl of this.floodGlows || []) { gl.material.opacity = P.glow; gl.visible = P.glow > 0; }
      for (const sh of this.shafts || []) { sh.material.uniforms.uOp.value = P.shafts; sh.visible = P.shafts > 0; }
      if (this.crowdU) this.crowdU.uLight.value.setRGB(...P.crowd);
      if (this.ledMat) this.ledMat.color.setScalar(P.led);
      if (this.screenMat) this.screenMat.color.setScalar(P.led * 0.9);
      if (this.vipMat) this.vipMat.color.setScalar(tod === 'day' ? 0.6 : tod === 'dusk' ? 1.4 : 2.2);
      this.envLamps.visible = tod !== 'day';
      setLin(this.envStand.material.color, tod === 'day' ? '#4a505c' : tod === 'dusk' ? '#2a2630' : '#10131a');
      setLin(this.envPitch.material.color, tod === 'night' ? '#1c3a1a' : '#2f5a28');
      if (this.post) {
        this.post.bloom.strength = P.bloom[0]; this.post.bloom.threshold = P.bloom[1];
        const gu = this.post.grade.uniforms, G = P.grade;
        gu.uSat.value = G.sat; gu.uCon.value = G.con; gu.uVig.value = G.vig; gu.uLow.value.set(...G.low); gu.uHigh.value.set(...G.high);
      }
      // regenerate the reflection environment
      const old = this.envRT;
      this.envRT = this.pmrem.fromScene(this.envScene, 0.02, 0.1, 200);
      this.scene.environment = this.envRT.texture;
      if (old) old.dispose();
      this.scene.traverse((m) => { if (m.material && m.material.isMeshStandardMaterial) m.material.envMapIntensity = (m.material.userData.envK || 1) * this.envIntensity; });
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
      this.pitchU = { uDetail: { value: det }, uMow: { value: 0.11 } };
      const pm = std({ map: this.pitchTex, roughness: 0.88 });
      pm.userData.envK = 0.6;
      pm.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, this.pitchU);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPW;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPW;\nuniform sampler2D uDetail;\nuniform float uMow;')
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
            'float band = mod(floor((vPW.x + 10.0) / 5.0), 2.0) * 2.0 - 1.0;',
            'float mow = 1.0 + uMow * band * clamp(V.z * 1.4, -1.0, 1.0);',
            'float clump = 0.93 + 0.14 * dA.b;',
            'vec3 grass = texelColor.rgb * grain * patchK * mow * clump;',
            'grass *= mix(vec3(1.0), vec3(1.06, 1.03, 0.85), smoothstep(0.55, 0.85, dB.b) * 0.5);',
            'diffuseColor.rgb *= mix(grass, texelColor.rgb * (0.9 + 0.1 * dA.r), lineK);',
          ].join('\n'))
          .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness - lineK * 0.15 + (dA.r - 0.5) * 0.1;');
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

    drawPitch(g) {
      const c = this.pitchCanvas, ctx = c.getContext('2d');
      const W = c.width, H = c.height;
      const sx = W / (this.PX1 - this.PX0), sy = H / (this.PY1 - this.PY0);
      const X = (x) => (x - this.PX0) * sx, Y = (y) => (y - this.PY0) * sy;
      const rand = rng(11);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#2f6a2a'; ctx.fillRect(0, 0, W, H);
      // baked mowing (the shader adds the view-dependent part)
      for (let x = -10, i = 0; x < 130; x += 5, i++) {
        ctx.fillStyle = i % 2 ? 'rgba(220,255,170,0.05)' : 'rgba(0,30,0,0.06)';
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
      // in-goals tinted with the colour of the team defending them
      for (const [x0, x1] of [[0, F.TRY_LO], [F.TRY_HI, F.L]]) {
        const owner = g.teams.findIndex((t) => (x0 === 0 ? t.dir > 0 : t.dir < 0));
        const k = kitOf(g, owner);
        ctx.globalAlpha = 0.3; ctx.fillStyle = k.main;
        ctx.fillRect(X(x0), Y(0), (x1 - x0) * sx, F.W * sy);
        ctx.globalAlpha = 1;
        ctx.save();
        ctx.translate(X((x0 + x1) / 2), Y(35));
        ctx.rotate(x0 === 0 ? -Math.PI / 2 : Math.PI / 2);
        ctx.scale(sy / sx, 1); // compensate for the non-uniform canvas scale
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = `400 ${Math.round(6.4 * sx)}px ${DISPLAY}`;
        ctx.fillStyle = 'rgba(255,255,255,0.26)';
        ctx.fillText('TRY ZONE', 0, -2 * sx);
        ctx.font = `400 ${Math.round(3.2 * sx)}px ${DISPLAY}`;
        ctx.fillStyle = 'rgba(255,255,255,0.2)';
        const nm = (g.teamDefs[owner] && g.teamDefs[owner].name) || g.teams[owner].name;
        ctx.fillText(String(nm).toUpperCase(), 0, 3.2 * sx);
        ctx.restore();
      }
      // centre logo
      ctx.save();
      ctx.translate(X(F.MID), Y(35)); ctx.scale(1, sy / sx);
      ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 0.5 * sx;
      ctx.beginPath(); ctx.arc(0, 0, 7 * sx, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `400 ${Math.round(7.5 * sx)}px ${DISPLAY}`;
      ctx.fillText('7s', 0, 0.4 * sx);
      ctx.restore();
      // markings, painted (stroke with a grainy paint pattern)
      ctx.strokeStyle = ctx.createPattern(this.paint, 'repeat'); ctx.lineCap = 'butt';
      const lw = 0.12;
      const vline = (x, y0, y1, dash) => {
        ctx.lineWidth = lw * sx; ctx.setLineDash(dash ? [1 * sy, 1.3 * sy] : []);
        ctx.beginPath(); ctx.moveTo(X(x), Y(y0)); ctx.lineTo(X(x), Y(y1)); ctx.stroke();
      };
      const hline = (y, x0, x1, dash) => {
        ctx.lineWidth = lw * sy; ctx.setLineDash(dash ? [1 * sx, 1.3 * sx] : []);
        ctx.beginPath(); ctx.moveTo(X(x0), Y(y)); ctx.lineTo(X(x1), Y(y)); ctx.stroke();
      };
      hline(0, 0, F.L); hline(F.W, 0, F.L);
      vline(0, 0, F.W); vline(F.L, 0, F.W);
      vline(F.TRY_LO, 0, F.W); vline(F.TRY_HI, 0, F.W);
      vline(F.MID, 0, F.W);
      vline(F.TRY_LO + 22, 0, F.W); vline(F.TRY_HI - 22, 0, F.W);
      vline(F.MID - 10, 0, F.W, true); vline(F.MID + 10, 0, F.W, true);
      vline(F.TRY_LO + 5, 0, F.W, true); vline(F.TRY_HI - 5, 0, F.W, true);
      for (const y of [5, 15, F.W - 15, F.W - 5]) hline(y, F.TRY_LO, F.TRY_HI, true);
      ctx.setLineDash([]);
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
      this.posts = [];
      const white = new THREE.MeshStandardMaterial({ color: lin('#f4f4f0'), roughness: 0.32, metalness: 0.05 });
      const upr = new THREE.CylinderGeometry(0.09, 0.12, 13, 12);
      const bar = new THREE.CylinderGeometry(0.09, 0.09, 5.6, 12);
      const pad = new THREE.CylinderGeometry(0.42, 0.42, 2.1, 20);
      const flag = new THREE.PlaneGeometry(0.5, 0.35, 4, 1);
      const flagMat = new THREE.MeshStandardMaterial({ color: lin('#E8B64C'), side: THREE.DoubleSide, roughness: 0.8 });
      for (const x of [F.TRY_LO, F.TRY_HI]) {
        const grp = new THREE.Group();
        const padCanvas = makeCanvas(256, 128);
        const padTex = new THREE.CanvasTexture(padCanvas); padTex.encoding = THREE.sRGBEncoding; padTex.anisotropy = 4;
        const padMat = new THREE.MeshStandardMaterial({ map: padTex, roughness: 0.55 });
        for (const y of [32.2, 37.8]) {
          const u = new THREE.Mesh(upr, white); u.position.set(x, 6.5, y); u.castShadow = true; grp.add(u);
          const p = new THREE.Mesh(pad, padMat); p.position.set(x, 1.05, y); p.castShadow = true; p.rotation.y = x < 60 ? Math.PI / 2 : -Math.PI / 2; grp.add(p);
          const f = new THREE.Mesh(flag, flagMat);
          f.position.set(x + 0.25, 12.8, y); grp.add(f);
        }
        const b = new THREE.Mesh(bar, white); b.rotation.x = Math.PI / 2; b.position.set(x, 3, 35); b.castShadow = true; grp.add(b);
        this.scene.add(grp);
        this.posts.push({ x, padMat, padCanvas, padTex });
      }
    }

    drawPad(post, kit) {
      const ctx = post.padCanvas.getContext('2d'), w = 256, h = 128;
      ctx.fillStyle = kit.main; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = kit.stripe; ctx.fillRect(0, 8, w, 6); ctx.fillRect(0, h - 14, w, 6);
      ctx.fillStyle = luminance(kit.main) > 0.62 ? '#10141f' : '#ffffff';
      ctx.font = `400 64px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const cx of [w * 0.25, w * 0.75]) { ctx.save(); ctx.translate(cx, h / 2 + 3); ctx.scale(0.5, 1); ctx.fillText('RUGBY 7s', 0, 0); ctx.restore(); }
      post.padTex.needsUpdate = true;
    }

    buildStadium() {
      const S = this.scene, M = new Merger(), rand = rng(1234);
      const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
      const mat4 = (x, y, z, ry = 0, rx = 0, rz = 0) => new THREE.Matrix4().compose(v3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), v3(1, 1, 1));
      const box = (key, w, h, d, m, color) => M.add(key, new THREE.BoxGeometry(w, h, d), m, color);
      const quad = (key, w, h, m, color) => M.add(key, new THREE.PlaneGeometry(w, h), m, color);
      const spots = [];
      // stepped terrace: treads carry the seat texture, risers are concrete
      const terrace = (base, len, rows, rise, run, y0, z0) => {
        for (let r = 0; r < rows; r++) {
          const y = y0 + r * rise, z = z0 - r * run;
          const tg = new THREE.PlaneGeometry(len, run).rotateX(-Math.PI / 2);
          const uv = tg.attributes.uv;
          for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * len / 0.72);
          M.add('seats', tg, base.clone().multiply(mat4(0, y, z - run / 2)));
          quad('mat', len, rise, base.clone().multiply(mat4(0, y - rise / 2, z)), r % 2 ? '#3a404c' : '#434a57');
          for (let x = -len / 2 + 0.45; x < len / 2 - 0.4; x += 0.72) {
            if (Math.abs(((x + len / 2) % 16) - 8) < 0.7) continue; // aisles
            if (rand() < 0.07) continue; // a few empty seats
            const p = v3(x + (rand() - 0.5) * 0.12, y, z - run * 0.62).applyMatrix4(base);
            spots.push({ p, rot: base });
          }
        }
        const top = y0 + rows * rise, back = z0 - rows * run;
        // underside / back of the tier
        box('mat', len, top, 0.4, base.clone().multiply(mat4(0, top / 2, back - 0.2)), '#2a2e37');
        return { top, back };
      };
      const standBase = (cx, cz, rotY) => mat4(cx, 0, cz, rotY);
      const roof = (base, len, y, zFront, zBack, lights) => {
        const depth = zFront - zBack, zc = (zFront + zBack) / 2;
        box('mat', len + 6, 0.5, depth, base.clone().multiply(mat4(0, y, zc, 0, -0.07)), '#1c2029');
        // truss girders under the roof
        for (let x = -len / 2; x <= len / 2 + 0.1; x += len / 10) {
          box('metal', 0.35, 2.2, depth, base.clone().multiply(mat4(x, y - 1.2, zc, 0, -0.07)), '#323844');
          box('metal', 0.5, y, 0.5, base.clone().multiply(mat4(x, y / 2, zBack + 0.5)), '#2a2f3a');
        }
        box('metal', len + 6, 0.3, 0.3, base.clone().multiply(mat4(0, y - 2.2, zFront - 1)), '#323844');
        if (lights) M.add('roofLamp', new THREE.PlaneGeometry(len, 0.35).rotateX(Math.PI / 2), base.clone().multiply(mat4(0, y - 0.45, zFront - 1.6)));
        return depth;
      };
      // ---- main stand (far side): lower tier, hospitality boxes, upper tier, roof with LED fascia ----
      {
        const base = standBase(60, -8.6, 0), len = 152;
        const t1 = terrace(base, len, 13, 0.42, 0.85, 1.4, 0);
        box('mat', len, 1.7, 0.35, base.clone().multiply(mat4(0, 0.85, 0.2)), '#11182a');
        // hospitality level: glass boxes
        const vipY = t1.top + 1.6;
        const vg = new THREE.PlaneGeometry(len, 2.6), vuv = vg.attributes.uv;
        for (let i = 0; i < vuv.count; i++) vuv.setX(i, vuv.getX(i) * len / 8);
        M.add('vip', vg, base.clone().multiply(mat4(0, vipY, t1.back - 0.6)));
        box('mat', len, 0.5, 1.4, base.clone().multiply(mat4(0, t1.top + 0.2, t1.back - 0.5)), '#d8dbe2');
        box('mat', len, 0.4, 1.4, base.clone().multiply(mat4(0, vipY + 1.5, t1.back - 0.5)), '#d8dbe2');
        const t2 = terrace(base, len, 15, 0.56, 0.85, vipY + 1.9, t1.back - 1.3);
        box('mat', len, t2.top + 3, 0.6, base.clone().multiply(mat4(0, (t2.top + 3) / 2, t2.back - 0.5)), '#20252f');
        const ry = t2.top + 6;
        roof(base, len, ry, 3, t2.back - 1, true);
        this.fasciaM = mat4(0, ry - 0.4, 3.05).premultiply(base);
        this.mainRoofY = ry;
      }
      // ---- near stand (behind the gantry camera): low, single tier ----
      { const base = standBase(60, 78.6, Math.PI), len = 152; terrace(base, len, 10, 0.42, 0.85, 1.4, 0); box('mat', len, 1.7, 0.35, base.clone().multiply(mat4(0, 0.85, 0.2)), '#11182a'); }
      // ---- end stands with roofs and big screens ----
      this.screens = [];
      for (const [cx, rot] of [[-12.6, Math.PI / 2], [132.6, -Math.PI / 2]]) {
        const base = standBase(cx, 35, rot), len = 94;
        const t = terrace(base, len, 16, 0.5, 0.85, 1.4, 0);
        box('mat', len, 1.7, 0.35, base.clone().multiply(mat4(0, 0.85, 0.2)), '#11182a');
        box('mat', len, t.top + 2.5, 0.6, base.clone().multiply(mat4(0, (t.top + 2.5) / 2, t.back - 0.3)), '#20252f');
        roof(base, len, t.top + 5.5, 2, t.back - 0.6, true);
        // screen hangs under the roof's front edge, off-centre so it never hides the posts
        const sm = base.clone().multiply(mat4(-28, t.top + 1.2, 0.4));
        box('metal', 15.2, 7.2, 0.5, sm.clone().multiply(mat4(0, 0, -0.35)), '#15181f');
        this.screens.push(sm);
      }
      // corners: concrete blocks so the bowl reads as closed
      for (const [x, z] of [[-12, -9], [132, -9], [-12, 79], [132, 79]]) box('mat', 14, 9, 14, mat4(x + (x < 60 ? -6 : 6), 4.5, z + (z < 35 ? -6 : 6)), '#262b35');

      // ---- floodlight towers (corners): lattice mast, tilted head frame with lamp grid ----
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
        fragmentShader: 'uniform float uOp; varying float vK; varying vec3 vN; varying vec3 vV; void main() { float f = abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(vec3(1.0, 0.97, 0.9) * uOp * pow(vK, 1.5) * f * f, 1.0); }',
      });
      for (const [x, z] of [[-26, -38], [146, -38], [-26, 108], [146, 108]]) {
        const H = 46;
        M.add('metal', new THREE.CylinderGeometry(0.45, 1.1, H, 6), mat4(x, H / 2, z), '#3a404c');
        for (let y = 4; y < H - 2; y += 4) M.add('metal', new THREE.TorusGeometry(1.0 - y / H * 0.5, 0.06, 4, 6).rotateX(Math.PI / 2), mat4(x, y, z), '#4a5160');
        const head = new THREE.Object3D(); head.position.set(x, H + 1.5, z); head.lookAt(60, 0, 35); head.updateMatrix();
        box('metal', 9, 5.2, 0.6, head.matrix.clone().multiply(mat4(0, 0, -0.35)), '#1d2129');
        M.add('lamp', new THREE.PlaneGeometry(8.4, 4.6), head.matrix.clone().multiply(mat4(0, 0, 0.02)));
        // halo + anamorphic streak (lens flare), both fade with the time of day
        const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: lin('#fff6dc'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
        gl.position.copy(head.position).add(v3(0, 0, 0)); gl.scale.set(30, 30, 1); S.add(gl); this.floodGlows.push(gl);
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

      // ---- perimeter LED boards (tilted, emissive) ----
      this.drawAds();
      const ledGeo = (len) => { const g = new THREE.PlaneGeometry(len, 0.9); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * len / 40); return g; };
      for (const [len, x, z, ry] of [[138, 60, -5.2, 0], [138, 60, 75.2, Math.PI], [80, -6, 35, Math.PI / 2], [80, 126, 35, -Math.PI / 2]]) {
        const m = mat4(x, 0.5, z, ry, -0.18);
        M.add('led', ledGeo(len), m);
        box('metal', len, 0.95, 0.4, m.clone().multiply(mat4(0, 0, -0.22)), '#14171d');
      }

      // ---- pitch-side people: photographers behind the dead-ball lines, TV cameras, ball kids ----
      const person = (x, z, ry, vest, kneel, lens) => {
        const m = mat4(x, 0, z, ry);
        const h = kneel ? 0.62 : 1.0;
        box('mat', 0.34, 0.22, 0.3, m.clone().multiply(mat4(0, kneel ? 0.12 : 0.45, 0)), '#1c1f26');
        if (!kneel) for (const s of [-1, 1]) box('mat', 0.12, 0.85, 0.13, m.clone().multiply(mat4(0, 0.42, s * 0.09)), '#1c1f26');
        else box('mat', 0.5, 0.14, 0.32, m.clone().multiply(mat4(0.12, 0.08, 0)), '#1c1f26');
        box('mat', 0.3, 0.52, 0.38, m.clone().multiply(mat4(0, h + 0.05, 0)), vest);
        M.add('mat', new THREE.SphereGeometry(0.12, 8, 6), m.clone().multiply(mat4(0, h + 0.44, 0)), SKIN[(rand() * SKIN.length) | 0]);
        if (lens) {
          box('mat', 0.18, 0.16, 0.14, m.clone().multiply(mat4(0.24, h + 0.4, 0)), '#111111');
          M.add('mat', new THREE.CylinderGeometry(0.06, 0.07, 0.55, 8).rotateZ(Math.PI / 2), m.clone().multiply(mat4(0.58, h + 0.4, 0)), lens);
        }
      };
      for (const [x, d] of [[-2.6, 1], [122.6, -1]]) {
        for (let y = 6; y < 66; y += 3.2 + rand() * 2.5) {
          if (Math.abs(y - 35) < 5) continue;
          person(x + (rand() - 0.5) * 0.6, y, d > 0 ? 0 : Math.PI, rand() < 0.7 ? '#ff7a1a' : '#ff9a1a', true, rand() < 0.7 ? '#e9e9e4' : '#151515');
        }
      }
      for (const x of [25, 60, 95]) person(x, -3.4, -Math.PI / 2, '#1d2b4a', false, '#151515');
      for (const x of [14, 106]) for (const z of [-2.6, 72.8]) person(x, z, z < 35 ? -Math.PI / 2 : Math.PI / 2, '#E8B64C', false, null);
      // dugouts on the near side
      for (const x of [42, 78]) {
        const m = mat4(x, 0, 76.9, Math.PI);
        box('mat', 7, 0.45, 1.2, m.clone().multiply(mat4(0, 0.45, 0)), '#2b3140');
        M.add('glass', new THREE.CylinderGeometry(1.5, 1.5, 7.2, 16, 1, true, Math.PI / 2, Math.PI).rotateZ(Math.PI / 2), m.clone().multiply(mat4(0, 0.9, -0.1)));
        for (let i = 0; i < 6; i++) person(x - 2.8 + i * 1.1, 77.1, Math.PI / 2, i % 2 ? '#2b3a5a' : '#1f2a44', false, null);
      }

      // ---- build the merged static meshes (a handful of draw calls for the whole bowl) ----
      const seatTex = canvasTex(64, 64, (ctx, w, h) => {
        ctx.fillStyle = '#3c4250'; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#16346e'; rr(ctx, 8, 6, w - 16, h * 0.5, 6); ctx.fill();
        ctx.fillStyle = '#21479a'; rr(ctx, 10, 8, w - 20, h * 0.18, 4); ctx.fill();
        ctx.fillStyle = '#122a58'; ctx.fillRect(10, h * 0.6, w - 20, h * 0.22);
      });
      seatTex.wrapS = THREE.RepeatWrapping;
      const std = (o, envK) => { const m = new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.85, metalness: 0 }, o)); m.userData.envK = envK || 1; return m; };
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
      this.ledMat = new THREE.MeshBasicMaterial({ map: this.adTex, color: new THREE.Color(1.3, 1.3, 1.3) });
      this.lampMat = new THREE.MeshBasicMaterial({ map: canvasTex(128, 64, (ctx, w, h) => {
        ctx.fillStyle = '#20242c'; ctx.fillRect(0, 0, w, h);
        for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) {
          const gr = ctx.createRadialGradient(x * 16 + 8, y * 16 + 8, 0, x * 16 + 8, y * 16 + 8, 7);
          gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.7, '#e8eeff'); gr.addColorStop(1, '#3a4050');
          ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x * 16 + 8, y * 16 + 8, 7, 0, Math.PI * 2); ctx.fill();
        }
      }), fog: false });
      this.roofLampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 2, 1.9) });
      this.vipMat = new THREE.MeshBasicMaterial({ map: vipTex, color: new THREE.Color(1, 1, 1) });
      const mats = {
        mat: std({ vertexColors: true, roughness: 0.82 }, 0.6),
        metal: std({ vertexColors: true, roughness: 0.45, metalness: 0.6 }, 0.9),
        seats: std({ map: seatTex, roughness: 0.6 }, 0.6),
        glass: new THREE.MeshStandardMaterial({ color: lin('#9fc4e8'), roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }),
        led: this.ledMat, lamp: this.lampMat, roofLamp: this.roofLampMat, vip: this.vipMat,
      };
      for (const key of Object.keys(M.parts)) {
        const geo = M.geometry(key);
        if (!geo) continue;
        const mesh = new THREE.Mesh(geo, mats[key]);
        mesh.matrixAutoUpdate = false;
        if (key === 'mat' || key === 'metal') mesh.receiveShadow = true;
        S.add(mesh);
      }
      // roof fascia: scrolling LED ribbon
      const fas = new THREE.Mesh(new THREE.PlaneGeometry(158, 1.6), new THREE.MeshBasicMaterial({ map: this.fasciaTex(), color: new THREE.Color(1.4, 1.4, 1.4) }));
      fas.applyMatrix4(this.fasciaM); S.add(fas);
      this.fascia = fas;
      // big screens (score, names) and the try-flash board texture
      this.screenCanvas = makeCanvas(512, 240);
      this.screenTex = new THREE.CanvasTexture(this.screenCanvas); this.screenTex.encoding = THREE.sRGBEncoding; this.screenTex.anisotropy = 4;
      this.screenMat = new THREE.MeshBasicMaterial({ map: this.screenTex, color: new THREE.Color(1.5, 1.5, 1.5) });
      for (const m of this.screens) { const s = new THREE.Mesh(new THREE.PlaneGeometry(14.4, 6.6), this.screenMat); s.applyMatrix4(m); S.add(s); }
      this.screenKey = '';

      // ---- crowd: instanced textured cards (one draw call), animated in the vertex shader ----
      this.buildCrowd(spots, rand);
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
      const n = spots.length;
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
        uT: { value: 0 }, uE: { value: 0.1 }, uAtlas: { value: atlas || this.crowdAtlas() }, uReal: { value: atlas ? 1 : 0 }, uLight: { value: new THREE.Color(1, 1, 1) },
        uSkinA: { value: lin('#f1c9a5') }, uSkinB: { value: lin('#5a3522') },
      };
      mesh.material = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]), fog: true,
        vertexShader: [
          'attribute float aSeed; uniform float uT, uE; varying vec2 vUv; varying vec3 vShirt; varying float vSeed, vCell, vShade;',
          '#include <fog_pars_vertex>',
          'void main() {',
          '  vUv = uv; vSeed = aSeed;',
          '  #ifdef USE_INSTANCING_COLOR', '  vShirt = instanceColor;', '  #else', '  vShirt = vec3(1.0);', '  #endif',
          '  float up = step(fract(aSeed * 7.13), uE * 1.15 - 0.05);',
          '  vCell = floor(fract(aSeed * 3.71) * 4.0) + up * 4.0;',
          '  vec3 p = position; float ph = aSeed * 40.0;',
          '  p.y += max(0.0, sin(uT * (7.0 + aSeed * 3.0) + ph)) * uE * 0.32 * up + sin(uT * 1.3 + ph) * 0.012;',
          '  p.x += sin(uT * 0.8 + ph) * 0.025;',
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
          const g2 = new THREE.PlaneGeometry(0.93, 1.86); g2.translate(0, 0.93 - 0.17 - 0.3, 0);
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
          'attribute float aSeed; uniform float uT, uE; varying vec2 vUv; varying vec3 vCol; varying float vS;',
          '#include <fog_pars_vertex>',
          'void main() {',
          '  vUv = uv; vS = aSeed;',
          '  #ifdef USE_INSTANCING_COLOR', '  vCol = instanceColor;', '  #else', '  vCol = vec3(1.0);', '  #endif',
          '  vec3 p = position; float t = uT * (3.0 + uE * 4.0) + aSeed * 20.0;',
          '  float sw = sin(t * 0.5) * (0.5 + uE * 0.5);',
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
      Object.assign(flags.material.uniforms, { uT: this.crowdU.uT, uE: this.crowdU.uE, uLight: this.crowdU.uLight, uCol2: this.flagCol2 });
      flags.frustumCulled = false;
      this.scene.add(flags);
      this.flags = flags;
      // a pole for each flag
      const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.02, 0.02, 2.4, 4).translate(0, 1.0, 0), new THREE.MeshBasicMaterial({ color: lin('#222222') }), fn);
      for (let i = 0; i < fn; i++) { flags.getMatrixAt(i, m4); m4.multiply(new THREE.Matrix4().makeTranslation(0, -1.0, 0)); poles.setMatrixAt(i, m4); }
      poles.frustumCulled = false;
      this.scene.add(poles);
    }

    // crowd and flags wear the two teams' colours (home side louder)
    colorCrowd(g) {
      const rand = rng(99), c = new THREE.Color();
      const k0 = kitOf(g, 0), k1 = kitOf(g, 1);
      const neutral = ['#f2f2f2', '#1d1d24', '#5aa1ff', '#8c8c99', '#c8102e', '#13a35a', '#E8B64C', '#ffffff', '#2a3550'];
      for (let i = 0; i < this.crowd.count; i++) {
        const r = rand();
        const css = r < 0.42 ? (rand() < 0.8 ? k0.main : k0.stripe) : r < 0.68 ? (rand() < 0.8 ? k1.main : k1.stripe) : neutral[(rand() * neutral.length) | 0];
        this.crowd.setColorAt(i, setLin(c, css));
      }
      this.crowd.instanceColor.needsUpdate = true;
      for (let i = 0; i < this.flags.count; i++) this.flags.setColorAt(i, setLin(c, i % 3 === 2 ? k1.main : k0.main));
      this.flags.instanceColor.needsUpdate = true;
      setLin(this.flagCol2.value, '#ffffff');
    }

    drawAds() {
      const BR = "'Unbounded', " + DISPLAY;
      const ads = [
        ['SEVENS', '#0a0d14', '#E8B64C', 'mark'], ['3ÈME MI-TEMPS', '#c2410c', '#fff4e0', ''], ['OFFLOAD', '#f4f1ea', '#0a0d14', ''], ['RUGBY À 7', '#123a8c', '#ffffff', ''],
        ['SEVENS', '#E8B64C', '#0a0d14', 'mark'], ['GAINLINE', '#0f5132', '#e9ffe0', ''], ['TRY TIME', '#E8B64C', '#1a1205', ''], ['SIDESTEP', '#5a2ad1', '#ffffff', ''],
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
            ctx.save(); ctx.translate(cx, cy); ctx.fillStyle = bg; ctx.font = `900 ${Math.round(h * 0.62)}px ${BR}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('7', 2, 4); ctx.restore();
            tx = x0 + seg * 0.6;
          }
          ctx.fillStyle = fg; ctx.font = `900 ${Math.round(h * 0.46)}px ${BR}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.save(); ctx.translate(tx, h / 2 + 3); ctx.transform(1, 0, -0.14, 1, 0, 0); ctx.fillText(t, 0, 0, seg * (kind ? 0.62 : 0.86)); ctx.restore();
        });
      };
      if (!this.adTex) { this.adTex = canvasTex(2048, 128, draw); this.adTex.wrapS = THREE.RepeatWrapping; this.adTex.anisotropy = this.maxAniso; }
      else { const ctx = this.adTex.image.getContext('2d'); draw(ctx, 2048, 128); this.adTex.needsUpdate = true; }
    }

    // try celebration on the boards: the scoring team's colours flashing
    tryBoards(kit, name) {
      const key = kit.main + name + this.fontGen;
      if (this.tryAdKey === key) return;
      this.tryAdKey = key;
      const draw = (ctx, w, h) => {
        const seg = w / 4;
        for (let i = 0; i < 4; i++) {
          ctx.fillStyle = i % 2 ? kit.main : kit.stripe; ctx.fillRect(i * seg, 0, seg, h);
          ctx.fillStyle = i % 2 ? (luminance(kit.main) > 0.62 ? '#10141f' : '#ffffff') : kit.main;
          ctx.font = `400 96px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(i % 2 ? 'TRY!' : String(name).toUpperCase(), i * seg + seg / 2, h / 2 + 5, seg - 20);
        }
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        for (let x = 0; x < w; x += 4) ctx.fillRect(x, 0, 1, h);
      };
      if (!this.tryAdTex) { this.tryAdTex = canvasTex(2048, 128, draw); this.tryAdTex.wrapS = THREE.RepeatWrapping; }
      else { draw(this.tryAdTex.image.getContext('2d'), 2048, 128); this.tryAdTex.needsUpdate = true; }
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
      ctx.fillText(g.state === 'try' ? 'T R Y !' : 'RUGBY SEVENS ARENA', w / 2, 19);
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
      this.rigs = [];
      // realistic mocap athletes (src/athlete3d.js) when their data is loaded; the older procedural rig otherwise
      this.athletes = !!(R.Athlete && R.Athlete.available());
      for (let i = 0; i < 14; i++) {
        let r = null;
        if (this.athletes) { try { r = this.buildAthleteRig(); } catch (e) { console.warn('athlete rig failed, using the procedural one', e); this.athletes = false; } }
        this.rigs.push(r || this.buildRig());
      }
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
      const blob = new THREE.Mesh(this.blobGeo, new THREE.MeshBasicMaterial({ map: this.blobTex, transparent: true, depthWrite: false, toneMapped: false }));
      blob.position.y = 0.015; blob.renderOrder = 1;
      this.scene.add(blob);
      const num = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
      num.scale.set(0.5, 0.5, 1); num.renderOrder = 20;
      this.scene.add(num);
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
      tag.renderOrder = 21; tag.visible = false;
      this.scene.add(tag);
      return {
        root: rootG, mesh, pose: bones.pose, hips: bones.hips, torso: bones.torso, chest: bones.chest, head: bones.head, arms: bones.arms, legs: bones.legs, hairB: bones.hairB,
        anchor, mat, U: mat.userData.U, shirtCanvas, shirtTex, blob, num, tag, heading: 0, fall: 0, crouch: 0, kick: 0, lean: 0, twist: 0, look: 0, brake: 0, prevSp: 0, numKey: '', tagKey: '', shirtKey: '',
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
      const blob = new THREE.Mesh(this.blobGeo, new THREE.MeshBasicMaterial({ map: this.blobTex, transparent: true, depthWrite: false, toneMapped: false }));
      blob.position.y = 0.015; blob.renderOrder = 1;
      this.scene.add(blob);
      const num = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
      num.scale.set(0.5, 0.5, 1); num.renderOrder = 20;
      this.scene.add(num);
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
      tag.renderOrder = 21; tag.visible = false;
      this.scene.add(tag);
      return {
        ath: a, root: rootG, tilt, inner, U: a.U, shirtCanvas: a.shirtCanvas, shirtTex: a.shirtTex, blob, num, tag,
        heading: 0, fall: 0, lean: 0, twist: 0, look: 0, kick: 0, vis: 0, lastX: undefined, lastZ: undefined, mode: '', upperMode: '', numKey: '', tagKey: '', shirtKey: '',
      };
    }

    // mocap-driven animation: locomotion blend by visible ground speed, full-body states, upper-body layers, procedural touches
    animateAthlete(g, p, r, dt) {
      const a = r.ath, b = g.ball;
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
      // full-body state
      const inRuck = g.state === 'ruck' && g.ruck && p.down <= 0 && Math.hypot(p.x - g.ruck.x, p.y - g.ruck.y) < 3.4 && p !== g.ruck.sh;
      const scrum = p.bind === 'scrum' && g.state === 'restart', lineout = p.bind === 'lineout' && g.state === 'restart';
      const celebrate = g.state === 'try' && g.tryInfo && p.team === g.tryInfo.team && p.down <= 0 && Math.hypot(p.x - g.tryInfo.scorer.x, p.y - g.tryInfo.scorer.y) < 5;
      const ct = g.contact;
      const jackal = g.state === 'ruck' && g.ruck && g.ruck.def === 'jackal' && g.ruck.jackal === p && Math.hypot(p.x - g.ruck.x, p.y - g.ruck.y) < 1.8;
      let mode = '';
      if (p.held) mode = ct && ct.c === p ? 'drive' : 'wrap';
      else if (p.down > 0) mode = p.fallFwd === false ? 'down' : 'fallF';
      else if (p.dive > 0) mode = 'dive';
      else if (jackal) mode = 'jackal';
      else if (inRuck || scrum) mode = 'push';
      else if (lineout) mode = 'lineout';
      else if (celebrate) mode = p === g.tryInfo.scorer ? 'score' : 'cheer';
      if (mode !== r.mode) {
        if (mode === 'down') a.play('Death01', { fade: 0.12, speed: 1.6 });
        // forward fall: blend from the run into the prone dive pose, so the body pitches forward over the legs
        else if (mode === 'fallF') a.play('Swim_Fwd_Loop', { fade: r.mode === 'dive' ? 0.1 : 0.32, loop: true, at: 0.2, speed: 0.12 });
        else if (mode === 'drive' || mode === 'wrap') a.play('Push_Loop', { fade: 0.1, loop: true, at: (p.id * 0.29) % 1.5, speed: mode === 'drive' ? 1.5 : 1.1 });
        else if (mode === 'jackal') a.play('Crouch_Idle_Loop', { fade: 0.2, loop: true });
        else if (mode === 'dive') a.play('Swim_Fwd_Loop', { fade: 0.12, loop: true, at: 0.2, speed: 0.5 });
        else if (mode === 'push') a.play('Push_Loop', { fade: 0.25, loop: true, at: (p.id * 0.37) % 2 });
        else if (mode === 'lineout') a.play('Jump_Loop', { fade: 0.3, loop: true });
        else if (mode === 'score') a.play('Jump_Loop', { fade: 0.25, loop: true });
        else if (mode === 'cheer') a.play('Dance_Loop', { fade: 0.3, loop: true, at: p.id * 0.13 });
        else a.stop(r.mode === 'down' ? 0.45 : 0.25);
        // faces: roar after a try, grimace on the ground, effort when sprinting
        a.express(mode === 'score' ? { open: 0.75, smile: 0.7, blink: 0 } : mode === 'cheer' ? { open: 0.45, smile: 0.8, blink: 0 } : mode === 'down' || mode === 'fallF' ? { open: 0.35, smile: 0, blink: 0.6 } : mode === 'drive' || mode === 'wrap' ? { open: 0.5, smile: 0, blink: 0.3 } : { open: 0, smile: 0, blink: 0 });
        r.mode = mode;
      }
      if (!mode) a.express({ open: p.sprint && r.vis > 5 ? 0.25 : 0 });
      a.locomote(mode ? 0 : speed, dt, { sprint: p.sprint });
      // upper-body layer
      const carrying = b.carrier === p;
      const receiving = b.state === 'air' && !b.kicked && b.target === p && Math.hypot(b.x - p.x, b.y - p.y) < 7;
      const catching = b.state === 'air' && b.kicked && Math.hypot(b.tx - p.x, b.ty - p.y) < 2.5 && b.z > 1.2 && b.vz < 0;
      let up = '';
      if (!mode) {
        if (p.fend > 0) up = 'fend';
        else if (p.passAnim > 0) up = 'pass';
        else if (carrying) up = 'carry';
        else if (receiving || catching) up = 'catch';
      }
      if (up !== r.upperMode) {
        if (up === 'fend') a.layer('Spell_Simple_Shoot', 1, { at: 0.18, speed: 0.0001 });
        else if (up === 'pass' || up === 'catch') a.layer('Pistol_Aim_Neutral', 1);
        else if (up === 'carry') a.layer('Pistol_Idle_Loop', 0.9);
        else a.layer(null);
        r.upperMode = up;
      }
      a.update(dt);
      // procedural touches on top of the mocap
      // kick: swing the right leg (charge = wind back, negative = follow-through)
      let kc = p.kickCharge > 0 ? p.kickCharge : 0;
      if (p.kickAnim > 0) kc = p.kickAnim > 0.32 ? 0.9 : -1.4; // wind-up then the swing through
      if (g.state === 'conversion' && g.conv && p === g.conv.kicker) kc = g.conv.phase === 'aim' ? 0.35 : g.conv.ft < 0.5 ? -1.4 : 0;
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
      // head tracks the ball
      if (!mode && !carrying) {
        const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
        const toBall = wrap(Math.atan2(-(b.y - p.y), b.x - p.x) - r.heading);
        r.look += (clamp(toBall, -1.1, 1.1) * 0.8 - r.look) * Math.min(1, dt * 6);
        a.turn('head', Y, r.look * 0.7); a.turn('neck', Y, r.look * 0.3);
      }
      // lean into turns
      const lat = (-p.fy * p.vx + p.fx * p.vy) / 8;
      r.lean += (clamp(lat, -0.4, 0.4) * (p.step > 0 ? 1.2 : 0.5) * (mode ? 0 : 1) - r.lean) * Math.min(1, dt * 10);
      r.tilt.rotation.x = r.lean;
      r.fall += ((p.down > 0 || p.dive > 0 ? 1 : 0) - r.fall) * Math.min(1, dt * 10);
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
        if (r.ath) {
          const hsh = hashStr(p.name || String(p.id)), bt = BOOTS[(hsh >>> 15) % BOOTS.length];
          r.ath.setKit({ shorts: k.shorts, socks: k.socks, stripe: k.stripe, boot: bt[0], sole: bt[1] });
          r.ath.setLook(R.Athlete.lookFor(p));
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
      this.offLabel = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.labelTex('OFFSIDE LINE', '#E5484D'), transparent: true, depthTest: false, toneMapped: false }));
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
    }

    // try celebration: a volley of fireworks in the scoring team's colours behind the try line
    celebrate(x, colors) {
      const end = x > 60 ? 124 : -4;
      for (let i = 0; i < 7; i++) {
        this.shells.push({ x: end + (Math.random() - 0.5) * 6, y: 8 + i * 9 + Math.random() * 3, z: 2, vx: (60 - end) * 0.04, vy: (Math.random() - 0.5) * 2, vz: 20 + Math.random() * 6,
          delay: i * 0.18 + Math.random() * 0.25, color: colors[i % colors.length] });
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

    banner(text, color) { this.bannerState = { text, color, t: 0 }; }


    draw(g, dt, ui) {
      this.lead = ui && ui.lead > 0 && !(g.hitStop > 0) ? Math.min(ui.lead, 1 / 60) : 0;
      this.time += dt;
      const base = g.__base || g;
      if (base !== this.game) {
        this.game = base; this.applyKits(g); this.snap = true; this.pitchKey = '';
        // each fixture gets its own light: day, dusk or floodlit night (stable for a pairing)
        const h = hashStr(`${g.teamDefs[0].id}|${g.teamDefs[1].id}`);
        this.setTimeOfDay(this.menuMode ? 'dusk' : this.forceTod || ['day', 'dusk', 'night'][h % 3]);
      }
      const key = `${g.teamDefs[0].id}|${g.teamDefs[1].id}|${g.teams[0].dir}|${kitOf(g, 0).main}|${kitOf(g, 1).main}|${this.fontGen}`;
      if (key !== this.pitchKey) { this.pitchKey = key; this.drawPitch(g); this.applyKits(g); }
      this.updateCamera(g, dt);
      this.updatePlayers(g, dt);
      this.updateBall(g, dt);
      this.updateMarkers(g, dt);
      this.updateParticles(dt);
      this.updateFireworks(dt);
      this.updateStadium(g, dt);
      this.sky.position.copy(this.camera.position);
      this.skyU.uTime.value = this.time;
      if (this.usePost()) {
        this.post.grade.uniforms.uTime.value = this.time;
        this.post.comp.render(dt);
      } else this.gl.render(this.scene, this.camera);
      this.drawOverlay(g, dt, ui);
    }

    updateStadium(g, dt) {
      this.crowdU.uT.value = this.time;
      const tryOn = g.state === 'try';
      const ex = tryOn ? 1 : g.state === 'conversion' && g.conv && g.conv.phase === 'done' && g.conv.result ? 0.8 : g.state === 'play' && g.ball.carrier && Math.abs(g.ball.carrier.x - (g.dir(g.ball.carrier.team) > 0 ? F.TRY_HI : F.TRY_LO)) < 15 ? 0.35 : 0.07;
      this.crowdU.uE.value += (ex - this.crowdU.uE.value) * Math.min(1, dt * 3);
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
      // flood flares: brighter when the lamp faces the camera
      if (this.floodGlows[0].visible) {
        const cp = this.camera.position;
        for (let i = 0; i < this.floodHeads.length; i++) {
          const hp = this.floodHeads[i], d = this._v3.set(60, 0, 35).sub(hp).normalize(), toCam = this._v.copy(cp).sub(hp).normalize();
          const k = clamp(d.dot(toCam), 0, 1);
          this.floodGlows[i * 2].scale.setScalar(18 + 26 * k);
          this.floodGlows[i * 2 + 1].scale.set(40 + 80 * k * k, 3 + 3 * k, 1);
          this.floodGlows[i * 2 + 1].material.opacity = this.floodGlows[i * 2].material.opacity * k * k;
        }
      }
    }

    // ================= per-frame updates =================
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
      const el = (portrait ? 40 : this.menuMode ? 26 : this.replayCam ? 15 : preset === 'close' ? 23 : preset === 'high' ? 45 : 30) * DEG;
      const look = this._v.set(cx, 0.6, cy);
      const pos = this._v2.set(cx, Math.sin(el) * D, cy + Math.cos(el) * D);
      // portrait (phones): camera behind our own try line, so we attack up the screen
      this.rotated = portrait && !this.menuMode && !this.replayCam ? (g.autopilot ? 1 : g.dir(0)) : 0;
      if (this.rotated) {
        const ad = this.rotated;
        const px = clamp(this.cam.x, 4, 116), py = clamp(this.cam.y, 10, 60);
        look.set(px + ad * 7, 0.6, py);
        pos.set(px + ad * 7 - ad * Math.cos(el) * D, Math.sin(el) * D, py);
      }
      let fovK = 1;
      const live = !this.menuMode && !this.replayCam && !g.autopilot;
      this.cine = false;
      if (this.replayCam) {
        // replay: three cameras cut every couple of seconds: low touchline tracking, end-on telephoto, high spider-cam
        const rc = this.replayCam, ad = g.tryInfo ? g.dir(g.tryInfo.team) : 1, sd = rc.side || 1;
        if (rc.t0 == null) rc.t0 = this.time;
        const cut = Math.floor((this.time - rc.t0) / 2.4) % 3;
        if (cut !== rc.cut) { if (rc.cut != null) this.snap = true; rc.cut = cut; }
        if (cut === 0) {
          const a = Math.sin(this.time * 0.35) * 0.4 + sd * 0.5;
          look.set(this.cam.x, 0.9, this.cam.y);
          pos.set(this.cam.x + Math.sin(a) * D * 0.8 - ad * 3, Math.sin(el) * D * 0.6, this.cam.y + Math.cos(a) * D * 0.8);
        } else if (cut === 1) {
          const line = ad > 0 ? 126 : -6;
          look.set(this.cam.x, 1.1, this.cam.y);
          pos.set(line, 5.5, this.cam.y * 0.6 + 35 * 0.4 + sd * 6);
          fovK = clamp(Math.abs(line - this.cam.x) / 95, 0.28, 0.7);
        } else {
          look.set(this.cam.x + ad * 2, 0.4, this.cam.y);
          pos.set(this.cam.x - ad * 7, 13, this.cam.y + sd * 5);
        }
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
      // conversion: kicking-tee camera behind the kicker, looking at the posts
      if (g.state === 'conversion' && g.conv && !this.menuMode) {
        const cv = g.conv, d = g.dir(cv.team);
        const side = clamp((cv.y - 35) * 0.25, -6, 6);
        pos.set(cv.x - d * 8.5, 2.5, cv.y + side * 0.4 + 1.2);
        look.set(cv.gx, 5.2, 35 + (cv.y - 35) * 0.1);
        if (cv.phase === 'flight') {
          // rise with the ball and follow it to the posts
          const u = clamp(cv.ft / 1.25, 0, 1);
          pos.y = 2.5 + u * 3.5;
          look.set(lerp(look.x, g.ball.x, 0.55), lerp(5.2, g.ball.z, 0.55), lerp(look.z, g.ball.y, 0.55));
        } else if (cv.phase === 'done') {
          // reverse angle from behind the posts: the kicker's reaction
          if (!this.convRev) { this.convRev = true; this.snap = true; }
          pos.set(cv.gx + d * 16, 4.2, 35 + (cv.y > 35 ? -5 : 5));
          look.set(cv.x, 1.6, cv.y);
        }
        if (cv.phase !== 'done') this.convRev = false;
        fovK = clamp((cv.phase === 'done' ? 34 : 48) / this.baseFov, 0.5, 2.2);
      }
      // a touch of operator drift so the shot never feels locked off
      const t = this.time, drift = this.menuMode ? 0.5 : 0.18;
      pos.x += (Math.sin(t * 0.37) + Math.sin(t * 0.91 + 1.3) * 0.4) * drift;
      pos.y += Math.sin(t * 0.53 + 2.1) * drift * 0.6;
      look.x += Math.sin(t * 0.29 + 0.7) * drift * 0.5;
      this.fovK = lerp(this.fovK || 1, fovK, this.snap ? 1 : 1 - Math.exp(-dt * 3));
      if (Math.abs(this.camera.fov - this.baseFov * this.fovK) > 0.01) { this.camera.fov = this.baseFov * this.fovK; this.camera.updateProjectionMatrix(); }
      const kk = this.snap ? 1 : 1 - Math.exp(-dt * (g.state === 'conversion' ? 3 : 6));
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
      // keep the shadow frustum centred on what we see (snapped to texels so shadows don't shimmer)
      const sx = Math.round(this.camLook.x / 0.5) * 0.5, sz = Math.round(this.camLook.z / 0.5) * 0.5;
      this.sun.target.position.set(sx, 0, sz);
      this.sun.position.copy(this.sun.target.position).add(this.sunOffset);
      this.fill.target.position.set(sx, 0, sz);
      this.fill.position.copy(this.fill.target.position).add(this.fillOffset);
    }

    updatePlayers(g, dt) {
      const b = g.ball, h = g.controlled, human = h && !g.autopilot;
      const showLabels = !this.menuMode && !this.cine && !this.replayCam && g.state !== 'halftime' && g.state !== 'fulltime';
      const kr = 1 - Math.exp(-dt * 10);
      const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
      for (const p of g.players) {
        const r = this.rigs[p.id];
        const ld = p.down > 0 ? 0 : this.lead;
        r.root.position.set(p.x + p.vx * ld, 0, p.y + p.vy * ld);
        // heading (smoothed, shortest way round)
        const target = Math.atan2(-p.fy, p.fx);
        const dh = wrap(target - r.heading);
        r.heading += dh * Math.min(1, dt * 14);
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
        const f = r.fall;
        // contact shadow (ambient occlusion under the feet)
        r.blob.position.set(p.x + (f > 0.5 ? p.fx * 0.3 : 0), 0.015, p.y + (f > 0.5 ? p.fy * 0.3 : 0));
        r.blob.scale.setScalar((0.9 + f * 0.7) * (r.root.scale.x / PS));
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
    }

    updateBall(g, dt) {
      const b = g.ball, m = this.ballMesh;
      this.ballGhost.visible = false;
      if (b.state === 'carried' && b.carrier) {
        const r = this.rigs[b.carrier.id];
        r.root.updateMatrixWorld(true);
        if (r.ath) {
          // between the hands, pushed a little forward of the palms
          r.ath.bone.hand_L.getWorldPosition(m.position); r.ath.bone.hand_R.getWorldPosition(this._v2);
          m.position.add(this._v2).multiplyScalar(0.5);
          m.position.x += Math.cos(r.heading) * 0.12; m.position.z -= Math.sin(r.heading) * 0.12;
        } else r.anchor.getWorldPosition(m.position);
        m.rotation.set(0, r.heading, 0.5);
        this.ballBlob.visible = false;
        this.updateTrail(g, m.position);
        return;
      }
      this.ballBlob.visible = true;
      const z = Math.max(0, b.z);
      const bl = b.state === 'air' || b.state === 'loose' ? this.lead : 0;
      m.position.set(b.x + b.vx * bl, z + (b.vz || 0) * bl + 0.095 * BS, b.y + b.vy * bl);
      let hd = Math.atan2(-(b.vy || 0), b.vx || 0.0001);
      if (b.state === 'anim' && g.conv) hd = Math.atan2(-(g.conv.gy - g.conv.sy), g.conv.gx - g.conv.sx);
      if ((b.state === 'air' && b.kicked) || b.state === 'anim') {
        // end over end
        m.rotation.set(0, hd, -b.spin * 0.9, 'YZX');
      } else if (b.state === 'air') {
        // spiral pass: spin around the long axis, nose slightly up
        m.rotation.set(b.spin * 1.6, hd, 0.12, 'YZX');
      } else if (b.state === 'loose') {
        m.rotation.set(b.spin * 0.7, hd + b.spin * 0.3, Math.sin(b.spin) * 0.4, 'YZX');
      } else {
        // dead ball resting (ruck / restart / tee)
        m.rotation.set(0, 0, g.state === 'conversion' ? 1.2 : 0, 'YZX');
        m.position.y = g.state === 'conversion' ? 0.12 * BS + 0.05 : 0.095 * BS;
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
      this.ballBlob.scale.setScalar(sh * (1 + z * 0.04));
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
      } else if (b.state === 'air' && b.kicked && !this.menuMode) {
        lx = b.tx; ly = b.ty; showLand = true; landCol = 0xffffff;
      }
      this.kickArc.visible = showArc;
      if (!showArc) this.kickLabel = null;
      // next defender a switch would pick
      const nx = g.switchTo, showNext = human && g.state === 'play' && nx && nx !== h && b.carrier && b.carrier.team !== 0 && !nx.off;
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
      this.ruckDisc.visible = g.state === 'ruck' && !!g.ruck;
      if (this.ruckDisc.visible) this.ruckDisc.position.set(g.ruck.x, 0.03, g.ruck.y);
      const showOff = !!off && !this.menuMode && !this.replayCam && !this.cine;
      this.offStrip.visible = this.offCurtain.visible = this.offLabel.visible = showOff;
      if (showOff) {
        const y0 = Math.max(0, off.y - 22), y1 = Math.min(F.W, off.y + 22);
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
        const d = g.dir(0), line = d > 0 ? F.TRY_HI : F.TRY_LO;
        this.tryZone.position.set(line + d * 5, 0.025, 35);
        this.tryZone.rotation.y = d > 0 ? 0 : Math.PI;
        const att = b.carrier && b.carrier.team === 0;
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
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      // soft broadcast vignette
      if (!this.vig || this.vig.w !== this.w || this.vig.h !== this.h) {
        const gr = ctx.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.45, this.w / 2, this.h / 2, Math.hypot(this.w, this.h) * 0.62);
        gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,8,20,0.32)');
        this.vig = { w: this.w, h: this.h, gr };
      }
      if (!this.usePost()) { ctx.fillStyle = this.vig.gr; ctx.fillRect(0, 0, this.w, this.h); }
      this.drawPlayerMeters(g);
      if (!this.replayCam) this.drawPrompts(g, dt);
      this.drawScoreBug(g);
      if (!this.replayCam && !this.cine && !(g.prompts && g.prompts.length && g.state === 'play')) this.drawHint(ui);
      this.drawCommentary(dt);
      if (this.replayCam) this.drawReplayBadge();
      this.drawBanner(dt);
      this.drawPopups(dt);
      this.drawMinimap(g);
      if (g.state === 'conversion') this.drawConversion(g);
      if (g.state === 'halftime') this.drawHalftime(g);
    }

    drawScoreBug(g) {
      const ctx = this.ctx, k0 = kitOf(g, 0), k1 = kitOf(g, 1);
      const sc = this.w < 560 ? Math.max(0.68, this.w / 560) : 1;
      ctx.save();
      ctx.translate(this.touchUI ? 10 : 18, this.touchUI ? 10 : 18); ctx.scale(sc, sc);
      const H = 40, poss = g.possessionTeam();
      let x = 0;
      // logo block: the SEVENS mark (volt ball, italic 7) on ink
      ctx.fillStyle = '#0a0d14'; slant(ctx, x, 0, 46, H, 6); ctx.fill();
      ctx.save(); ctx.translate(x + 24, H / 2); ctx.rotate(-36 * DEG);
      ctx.beginPath(); ctx.ellipse(0, 0, 17, 10.5, 0, 0, Math.PI * 2); ctx.fillStyle = '#E8B64C'; ctx.fill(); ctx.clip();
      ctx.rotate(36 * DEG); ctx.fillStyle = '#0a0d14';
      ctx.beginPath(); ctx.moveTo(-15, -11); ctx.lineTo(16, -11); ctx.lineTo(13, -6); ctx.lineTo(-10, -6); ctx.fill();
      ctx.beginPath(); ctx.moveTo(10, -6); ctx.lineTo(16, -6); ctx.lineTo(3, 18); ctx.lineTo(-3, 18); ctx.fill();
      ctx.restore();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      x += 50;
      const team = (t, k) => {
        // colour chip, name, score
        ctx.fillStyle = 'rgba(10,14,26,0.92)'; slant(ctx, x, 0, 132, H, 6); ctx.fill();
        ctx.fillStyle = k.main; slant(ctx, x, 0, 12, H, 6); ctx.fill();
        ctx.fillStyle = k.stripe; ctx.fillRect(x + 3, H - 5, 10, 3);
        ctx.fillStyle = '#ffffff'; ctx.font = `400 28px ${DISPLAY}`; ctx.textAlign = 'left';
        ctx.fillText(g.teams[t].name, x + 22, H / 2 + 2);
        // possession pip
        if (poss === t && g.state === 'play') {
          ctx.save(); ctx.translate(x + 76, H / 2); ctx.rotate(-0.5);
          ctx.fillStyle = '#f4f0e4'; ctx.beginPath(); ctx.ellipse(0, 0, 7, 4.5, 0, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = PAL.ivory; slant(ctx, x + 88, 0, 44, H, 6); ctx.fill();
        ctx.fillStyle = '#0A0E1A'; ctx.font = `400 32px ${DISPLAY}`; ctx.textAlign = 'center';
        ctx.fillText(String(g.teams[t].score), x + 110, H / 2 + 2);
        // sin-binned players: a yellow card each, draining as the suspension runs out
        const binned = g.players.filter((p) => p.team === t && p.off > 0);
        binned.forEach((p, i) => {
          const cx = x + 62 + i * 11, k = clamp(p.off / (g.halfLength * 2 / 7), 0, 1);
          ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(cx, 7, 8, 12);
          ctx.fillStyle = '#F2C230'; ctx.fillRect(cx, 7 + 12 * (1 - k), 8, 12 * k);
        });
        x += 136;
      };
      team(0, k0); team(1, k1);
      // clock
      const mins = g.gameMinutes(), mm = Math.floor(mins), ss = Math.floor((mins - mm) * 60);
      ctx.fillStyle = g.timeUp ? '#E5484D' : g.golden ? GOLD : 'rgba(17,26,46,0.95)'; slant(ctx, x, 0, 92, H, 6); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.font = `400 28px ${DISPLAY}`; ctx.textAlign = 'center';
      ctx.fillText(`${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`, x + 38, H / 2 + 2);
      ctx.font = `800 10px ${BODY}`; ctx.fillStyle = g.timeUp ? '#ffd9d9' : g.golden ? PAL.ink : GOLD;
      ctx.fillText(g.timeUp ? 'TIME' : g.golden ? 'GP' : g.half === 1 ? '1H' : '2H', x + 76, H / 2 + 1);
      x += 96;
      // momentum: a tug-of-war bar under the two teams, glowing for the side on a roll
      if (g.momentum) {
        const mx = 50, mw = 268, my = H + 1, mid = mx + mw / 2;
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
      if (!g.autopilot) {
        const d = g.dir(0), txt = this.rotated ? `${g.teams[0].name} ATTACK  ▲` : d > 0 ? `${g.teams[0].name} ATTACK  ▶▶` : `◀◀  ${g.teams[0].name} ATTACK`;
        ctx.font = `400 19px ${DISPLAY}`;
        const tw = ctx.measureText(txt).width + 26;
        ctx.fillStyle = k0.main; slant(ctx, 50, H + 6, tw, 24, 5); ctx.fill();
        ctx.fillStyle = luminance(k0.main) > 0.62 ? '#0A0E1A' : '#ffffff'; ctx.textAlign = 'center';
        ctx.fillText(txt, 50 + tw / 2, H + 19);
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
      ctx.fillStyle = luminance(c.color) > 0.6 ? '#0A0E1A' : '#fff'; ctx.font = `400 18px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('🎙', X + 17, Y + H / 2 + 1);
      ctx.fillStyle = '#eef2fb'; ctx.font = `600 ${this.w < 600 ? 13 : 15}px ${BODY}`; ctx.textAlign = 'left';
      ctx.fillText(c.text, X + 44, Y + H / 2 + 1, tw - 10);
      ctx.restore();
    }
    drawReplayBadge() {
      const ctx = this.ctx, X = this.w - 150, Y = 18;
      ctx.save();
      ctx.fillStyle = 'rgba(10,14,26,0.92)'; slant(ctx, X, Y, 132, 36, 7); ctx.fill();
      ctx.fillStyle = '#E5484D'; ctx.beginPath(); ctx.arc(X + 20, Y + 18, 6 + Math.sin(this.time * 6) * 1.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `400 24px ${DISPLAY}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('REPLAY', X + 34, Y + 19);
      ctx.font = `700 10px ${BODY}`; ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.textAlign = 'center';
      ctx.fillText(this.touchUI ? 'TAP TO SKIP' : 'SPACE TO SKIP', this.w / 2, this.h - 22);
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
      const KEY = /^(SPACE|SHIFT|[A-Z])$/;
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
      ctx.fillStyle = h.stamina > 0.3 ? '#E8B64C' : '#E5484D'; rr(ctx, X, Y, Math.max(3, W * h.stamina), 4, 2); ctx.fill();
      if (h.kickCharge > 0) {
        const KW = 120, KX = p.x - KW / 2, KY = Y + 12;
        ctx.fillStyle = 'rgba(8,12,24,0.85)'; slant(ctx, KX - 6, KY - 4, KW + 12, 22, 4); ctx.fill();
        const gr = ctx.createLinearGradient(KX, 0, KX + KW, 0);
        gr.addColorStop(0, '#E8B64C'); gr.addColorStop(0.6, '#E8B64C'); gr.addColorStop(1, '#E5484D');
        ctx.fillStyle = gr; ctx.fillRect(KX, KY, KW * h.kickCharge, 14);
        ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1; ctx.strokeRect(KX + 0.5, KY + 0.5, KW - 1, 13);
        ctx.fillStyle = '#fff'; ctx.font = `400 15px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText({ chip: 'CHIP', punt: 'PUNT', box: 'BOX KICK', cross: 'CROSS-FIELD KICK' }[this.kickLabel] || 'KICK POWER', p.x, KY + 8);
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
      ctx.fillText('HALF TIME', X + 100, Y);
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
        ['POSSESSION', Math.round(s[0].possession / poss * 100), Math.round(s[1].possession / poss * 100), '%'],
        ['TERRITORY', Math.round(s[0].territory / terr * 100), Math.round(s[1].territory / terr * 100), '%'],
        ['METRES', Math.round(Math.max(0, s[0].metres)), Math.round(Math.max(0, s[1].metres)), ''],
        ['TACKLES', s[0].tackles, s[1].tackles, ''],
        ['LINE BREAKS', s[0].linebreaks, s[1].linebreaks, ''],
        ['OFFLOADS', s[0].offloads, s[1].offloads, ''],
        ['TURNOVERS WON', s[0].turnovers, s[1].turnovers, ''],
        ['PENALTIES CONCEDED', s[0].conceded, s[1].conceded, ''],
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
      ctx.fillText(g.stateT > 2.5 ? (this.touchUI ? 'Tap to start the second half' : 'Press SPACE for the second half · ends swap') : 'Ends swap for the second half', this.w / 2, Y + H - 18);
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
      ctx.fillText('GOLDEN POINT', this.w / 2, Y + 54);
      ctx.font = `400 30px ${DISPLAY}`; ctx.fillStyle = PAL.ivory;
      ctx.fillText(`${g.teams[0].name}  ${g.teams[0].score} – ${g.teams[1].score}  ${g.teams[1].name}`, this.w / 2, Y + 100);
      ctx.font = `600 13px ${BODY}`; ctx.fillStyle = '#b9c4d8';
      ctx.fillText(g.stateT > 2.5 ? (this.touchUI ? 'Tap to kick off extra time' : 'Next score wins · press SPACE') : 'Next score wins', this.w / 2, Y + 144);
      ctx.restore();
    }

    // context button prompts over the controlled player (keyboard, gamepad or touch glyphs)
    drawPrompts(g, dt) {
      const list = g.prompts || [];
      const h = g.controlled;
      this.promptA = (this.promptA || 0) + ((list.length && h && !g.autopilot ? 1 : 0) - (this.promptA || 0)) * Math.min(1, dt * 10);
      if (this.promptA < 0.02 || !h || !list.length || g.state === 'conversion') return;
      const pad = this.padMode;
      const d = g.dir(0), fwd = this.rotated ? '▲' : d > 0 ? '▶' : '◀';
      const KB = { pass: ['SPACE', 'Pass'], step: ['E', 'Step'], fend: ['F', 'Fend'], kick: ['L', 'Kick'], offload: ['SPACE', 'Offload'], drive: [fwd, 'Leg drive'],
        cross: ['J/K', 'Cross-kick'], crossSet: ['L', 'Let go'], dive: ['L', 'Dive'], switch: ['SPACE', 'Switch'], jackal: ['E', 'Jackal'], counter: ['F', 'Counter-ruck'],
        quick: ['SPACE', 'Quick ball'], secure: ['F', 'Secure'], tap: ['SPACE', 'Quick tap'], touch: ['L', 'Kick to touch'], strike: ['SPACE', 'Strike'] };
      const PAD = { SPACE: 'A', E: 'B', F: 'Y', L: 'X', 'J/K': 'LB/RB', G: 'L3' };
      const items = list.slice(0, 3).map((k) => { const v = KB[k] || [k, k]; return [pad ? PAD[v[0]] || 'L-STICK' : v[0], v[1]]; });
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
      ctx.fillText(cv.human ? 'CONVERSION — PRESS SPACE IN THE GREEN' : `${g.teams[cv.team].name} CONVERSION${kn ? ' · ' + kn : ''}`, this.w / 2, Y - 22);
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
