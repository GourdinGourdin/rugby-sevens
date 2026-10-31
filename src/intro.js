// Boot intro controller + the 2D fallback. The main intro is the three.js cut in src/intro3d.js (realistic athletes,
// night pitch at grass level); this file picks it once the deferred scripts are in, or falls back to the SVG cut below
// (no WebGL, athlete data not ready within a few seconds, ?intro2d).
// 2D cut: a one-shot ~7 s SVG tackle cinematic on #boot, on a daylight rugby pitch.
// Beats (action time): tracking shot of the runner sprinting along the 5 m line, ball in two hands then tucked (0-TC)
// → the tackler chops his feet, sinks his hips and drives in (2.3-TC) → contact: shoulder into the hips, arms wrap
// and lock round the thighs, slow-motion beat (TC) → the carrier's legs are held, his torso folds over the tackler's
// back and both go down together, the tackler onto his knees and under him (TC-TI) → hands hit the grass, the ball
// pops loose, tumbles and bounces (TI) → it rises into the SEVENS lockup.
// Bodies are joint-angle skeletons: each limb is a precomputed filled path and only its `transform` changes per frame.
// Feet are planted by a gait engine + two-bone IK (no sliding), the tackler's shoulder is pinned to the carrier's hips
// and his hands to the carrier's thighs (IK), the pair is grounded on its lowest point, and the carrier's torso rests
// on whatever it meets (the tackler's back, then the grass). The ball after the spill is a small rigid-body sim.
// Everything is a function of the clock (warped for the slow-motion), so the motion is frame-rate independent.
// ui.js calls Rugby.Intro.ready(cb) when loading is done: cb fires once the intro has finished (or been skipped).
// If loading outlasts the intro, the final frame idles with a light sweep + thin line.
// Debug: Rugby.Intro.seek(sec) freezes the playhead at a (real) time, resume() continues from the end.
(function () {
  'use strict';
  const R = (globalThis.Rugby = globalThis.Rugby || {});
  const boot = document.getElementById('boot');
  if (!boot) return;
  const ballSrc0 = boot.querySelector('.bt-ball > g');
  const ballMarkup0 = ballSrc0 ? ballSrc0.innerHTML : '';

  // ---------- controller: picks the 3D intro (src/intro3d.js) once the deferred scripts are in, else this 2D cut ----------
  // The page sits on a black frame until one of them starts. Skips: click / tap, or any key that isn't a bare
  // modifier (Cmd+Shift+4 and friends must not skip). ui.js calls Rugby.Intro.ready(cb) once loading is done.
  boot.classList.add('intro');
  const ctl = { boot, waiting: null, finished: false, revealed: false, skipped: false, impl: null, failed: false };
  function reveal() {
    if (ctl.revealed) return;
    ctl.revealed = true; off();
    const cb = ctl.waiting; ctl.waiting = null;
    if (cb) cb();
    // free the GPU once the boot screen has faded out
    setTimeout(() => { if (ctl.impl && ctl.impl.stop) ctl.impl.stop(); }, 900);
  }
  ctl.finish = () => { if (ctl.finished) return; ctl.finished = true; if (ctl.waiting) reveal(); else boot.classList.add('holding'); };
  ctl.fail = () => { if (ctl.failed || ctl.revealed) return; ctl.failed = true; ctl.impl = start2d(); if (ctl.skipped && ctl.impl) ctl.impl.skip(); };
  const skip = (e) => {
    if (e && e.type === 'keydown' && e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e && e.type === 'keydown' && (e.metaKey || e.ctrlKey || e.altKey || /^(Shift|Meta|Control|Alt|AltGraph|CapsLock|OS|Fn|Hyper|Super)$/.test(e.key))) return;
    if (ctl.skipped) return;
    ctl.skipped = true;
    if (ctl.impl) ctl.impl.skip();
    else if (ctl.waiting) { ctl.finished = true; reveal(); }   // still on the black frame and loading is done: straight to the hub
  };
  function off() { removeEventListener('keydown', skip, true); boot.removeEventListener('pointerdown', skip); }
  addEventListener('keydown', skip, true);
  boot.addEventListener('pointerdown', skip);
  R.Intro = {
    // ui.js calls this once loading is done; cb runs when the intro has played (or been skipped)
    ready(cb) { ctl.waiting = cb; if (ctl.finished || (ctl.skipped && !ctl.impl)) { ctl.finished = true; reveal(); } },
    seek(sec) { if (ctl.impl) ctl.impl.seek(sec); },
    resume() { if (ctl.impl) ctl.impl.resume(); },
    get done() { return ctl.finished; },
    get length() { return ctl.impl ? ctl.impl.length : 0; },
    get mode() { return ctl.impl ? ctl.impl.mode : 'wait'; },
  };
  function choose() {
    if (ctl.impl || ctl.revealed) return;
    let impl = null;
    // owner 2026-10-29: no scene, just the logo — the ball mark, then SEVENS right after
    try { impl = startLogo(); } catch (e) { console.warn('intro logo', e); impl = null; }
    if (impl) ctl.impl = impl; else ctl.fail();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', choose); else setTimeout(choose, 0);


  // ---------- logo-only intro: the gold ball mark scales in on navy, then SEVENS slides in beside it ----------
  function startLogo() {
    if (!R.Brand) return null;
    const el = document.createElement('div');
    el.className = 'intro-logo';
    el.innerHTML = `<span class="il-mark">${R.Brand.mark({ cls: 'sv-mark' })}</span>${R.Brand.wordmark({ cls: 'il-word' })}`;
    boot.appendChild(el);
    const LEN = 2.2;
    let timer = setTimeout(() => ctl.finish(), LEN * 1000);
    return {
      mode: 'logo', length: LEN,
      skip() { clearTimeout(timer); el.classList.add('il-end'); ctl.finish(); },
      stop() { clearTimeout(timer); el.remove(); },
      seek() {}, resume() {},
    };
  }

  // ---------- 2D fallback: SVG cut ----------
  function start2d() {
  const NS = 'http://www.w3.org/2000/svg';
  const G = 360, HZ = 108;                                   // action ground line, horizon (world px)
  const TC = 3.1, TI = TC + 0.6, END_A = 6.75;              // contact, ground impact, end (action time)
  const ballMarkup = ballMarkup0;

  // ---------- math ----------
  const lerp = (a, b, k) => a + (b - a) * k;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (k) => k * k * (3 - 2 * k);
  const smoother = (k) => k * k * k * (k * (6 * k - 15) + 10);
  const sm = (a, b, t) => ease(clamp((t - a) / (b - a), 0, 1));
  const S = Math.sin, C = Math.cos, PI = Math.PI, RAD = PI / 180;
  const mul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
  const Tm = (x, y) => [1, 0, 0, 1, x, y];
  const Rm = (deg) => { const r = deg * RAD, c = C(r), s = S(r); return [c, s, -s, c, 0, 0]; };
  const ap = (M, x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
  const inv = (M) => { const [a, b, c, d, e, f] = M, k = a * d - b * c; return [d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k]; };
  const mstr = (M) => `matrix(${M[0].toFixed(4)} ${M[1].toFixed(4)} ${M[2].toFixed(4)} ${M[3].toFixed(4)} ${M[4].toFixed(2)} ${M[5].toFixed(2)})`;
  const f1 = (v) => v.toFixed(1);
  function track(keys) {     // cubic Hermite: keys [t, v, slope?]; missing slopes = finite differences (0 at the ends)
    const n = keys.length;
    const m = keys.map((k, i) => k.length > 2 ? k[2] : (i === 0 || i === n - 1) ? 0 : (keys[i + 1][1] - keys[i - 1][1]) / (keys[i + 1][0] - keys[i - 1][0]));
    return (t) => {
      if (t <= keys[0][0]) return keys[0][1] + (keys[0].length > 2 ? m[0] * (t - keys[0][0]) : 0);
      if (t >= keys[n - 1][0]) return keys[n - 1][1];
      let i = 0; while (t > keys[i + 1][0]) i++;
      const [t0, p0] = keys[i], [t1, p1] = keys[i + 1], h = t1 - t0, u = (t - t0) / h, u2 = u * u, u3 = u2 * u;
      return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * h * m[i] + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * h * m[i + 1];
    };
  }
  const mix = (a, b, k) => { const o = Object.assign({}, a); for (const key in b) if (key in a) o[key] = lerp(a[key], b[key], k); return o; };
  // two-bone IK; angle 0 points down (+y), positive swings toward +x. bend +1 puts the joint on the + side (knee forward).
  function ik(dx, dy, L1, L2, bend) {
    const d0 = Math.hypot(dx, dy) || 1e-6, d = clamp(d0, Math.abs(L1 - L2) + 0.01, L1 + L2 - 0.01);
    const phi = Math.atan2(dx, dy), al = Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
    const a1 = phi + bend * al, ex = S(phi) * d, ey = C(phi) * d;
    return [a1 / RAD, Math.atan2(ex - L1 * S(a1), ey - L1 * C(a1)) / RAD];
  }
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  // ---------- slow motion: action time a runs at 40 % around the hit ----------
  const rate = (a) => 1 - 0.6 * sm(TC - 0.14, TC - 0.02, a) * (1 - sm(TC + 0.16, TC + 0.46, a));
  const WT = new Float64Array(Math.ceil(END_A * 1000) + 2);
  for (let i = 1; i < WT.length; i++) WT[i] = WT[i - 1] + 0.001 / rate((i - 0.5) * 0.001);
  const END = WT[Math.round(END_A * 1000)];
  const realAt = (a) => WT[Math.round(clamp(a, 0, END_A) * 1000)];
  function actionAt(t) {
    if (t >= END) return END_A;
    let lo = 0, hi = WT.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (WT[m] <= t) lo = m; else hi = m; }
    return (lo + (t - WT[lo]) / (WT[hi] - WT[lo])) * 0.001;
  }

  // ---------- figure geometry (local frames, segments along +y) ----------
  function limb(ax, ay, bx, by, ra, rb) {
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
    return `M${f1(ax + nx * ra)} ${f1(ay + ny * ra)}L${f1(bx + nx * rb)} ${f1(by + ny * rb)}A${rb} ${rb} 0 0 0 ${f1(bx - nx * rb)} ${f1(by - ny * rb)}L${f1(ax - nx * ra)} ${f1(ay - ny * ra)}A${ra} ${ra} 0 0 0 ${f1(ax + nx * ra)} ${f1(ay + ny * ra)}Z`;
  }
  const TORSO = (() => {   // broad chest, narrower waist, hip (0,0) → neck (0,-56), chest facing +x
    const pt = (t, s) => [s, -56 * t];
    const pts = [pt(-0.08, -14), pt(0.35, -12), pt(0.78, -19), pt(1.0, -12), pt(1.08, -4), pt(1.06, 9), pt(0.86, 17), pt(0.55, 15), pt(0.2, 12), pt(-0.08, 13)];
    let d = `M${pts[0][0]} ${f1(pts[0][1])}`;
    for (let i = 1; i <= pts.length; i++) { const a = pts[i - 1], b = pts[i % pts.length]; d += `Q${a[0]} ${f1(a[1])} ${f1((a[0] + b[0]) / 2)} ${f1((a[1] + b[1]) / 2)}`; }
    return d + 'Z';
  })();
  const SHAPE = {
    torso: TORSO,
    shorts: 'M-13.5 -2a13.5 13 0 1 0 27 0a13.5 13 0 1 0 -27 0Z',
    head: limb(0, 0, 0, -8, 7.5, 6.5) + 'M-9.5 -15a9.5 11 0 1 0 19 0a9.5 11 0 1 0 -19 0Z',
    upper: limb(0, 0, 0, 29, 7.5, 6), fore: limb(0, 0, 0, 26, 5.8, 4.5),
    thigh: limb(0, 0, 0, 42, 10.5, 8), shin: limb(0, 0, 0, 40, 7.5, 4.5), boot: limb(-3, 2, 11, 5, 5.5, 4),
  };
  const PROBES = [['footN', 11, 5, 4], ['footN', -3, 2, 5.5], ['footF', 11, 5, 4], ['footF', -3, 2, 5.5], ['shinN', 0, 0, 7.5], ['shinF', 0, 0, 7.5],
    ['shinN', 0, 22, 6], ['shinF', 0, 22, 6], ['torso', 0, 0, 13], ['torso', 0, -30, 15], ['torso', 0, -50, 16], ['head', 0, -15, 10.5]];
  const LEGP = PROBES.filter((p) => /^(foot|shin)/.test(p[0]));
  const lowest = (M, list) => { let lo = -1e9; for (const [part, x, y, r] of list) lo = Math.max(lo, ap(M[part], x, y)[1] + r); return lo; };
  function makeFigure(layers, col) {
    const el = {};
    const add = (g, name, shape, fill) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', SHAPE[shape]); p.setAttribute('fill', fill); g.appendChild(p); el[name] = p; };
    const [bodyG, farG, nearG] = layers;
    add(farG, 'upperF', 'upper', col.far); add(farG, 'foreF', 'fore', col.far);
    add(farG, 'thighF', 'thigh', col.far); add(farG, 'shinF', 'shin', col.far); add(farG, 'footF', 'boot', col.boot);
    add(bodyG, 'thighN', 'thigh', col.near); add(bodyG, 'shinN', 'shin', col.near); add(bodyG, 'footN', 'boot', col.boot);
    add(bodyG, 'head', 'head', col.near); add(bodyG, 'torso', 'torso', col.jersey); add(bodyG, 'shorts', 'shorts', col.shorts);
    add(nearG, 'upperN', 'upper', col.near); add(nearG, 'foreN', 'fore', col.near);
    return el;
  }
  // forward kinematics, root (hip) at (p.x, p.y). Angles in degrees, "forward" positive; limbs relative to the body axis.
  function pose(p, dir) {
    const B = mul(Tm(p.x, p.y), mul([dir, 0, 0, 1, 0, 0], Rm(p.rot || 0)));
    const M = { B };
    M.torso = mul(B, Rm(p.lean)); M.shorts = M.torso;
    M.head = mul(M.torso, mul(Tm(0, -56), Rm(p.head || 0)));
    const sp = ap(Rm(p.lean), 0, -50);
    for (const s of ['N', 'F']) {
      M['upper' + s] = mul(B, mul(Tm(sp[0], sp[1]), Rm(-p['u' + s])));
      M['fore' + s] = mul(M['upper' + s], mul(Tm(0, 29), Rm(-p['e' + s])));
      M['thigh' + s] = mul(B, Rm(-p['t' + s]));
      M['shin' + s] = mul(M['thigh' + s], mul(Tm(0, 42), Rm(p['k' + s])));
      M['foot' + s] = mul(M['shin' + s], mul(Tm(0, 40), Rm(p['t' + s] - p['k' + s] + (p['f' + s] || 0))));
    }
    return M;
  }
  const bodyM = (p, dir) => mul(Tm(p.x, p.y), mul([dir, 0, 0, 1, 0, 0], Rm(p.rot || 0)));
  function legIK(p, dir, s, ax, ay) { const L = ap(inv(bodyM(p, dir)), ax, ay), [a1, a2] = ik(L[0], L[1], 42, 40, 1); p['t' + s] = a1; p['k' + s] = a1 - a2; }
  function armIK(p, dir, s, hx, hy, bend) {
    const L = ap(inv(bodyM(p, dir)), hx, hy), sp = ap(Rm(p.lean), 0, -50), [a1, a2] = ik(L[0] - sp[0], L[1] - sp[1], 29, 26, bend);
    return [a1, a2 - a1];
  }
  const ankleOf = (dir, cx, h, f) => { const c = C(f * RAD), s = S(f * RAD); return [cx - dir * (c * 10 - s * 9), G - h - (s * 10 + c * 9)]; };

  // ---------- gait engine: footfalls from the hip's path, planted feet never slide ----------
  function makeGait(o) {   // o: {dir, t0, t1, x(a), rate(a), duty(a), ahead(a), lift(a), toe, at: [a, phase]}
    const dt = 1 / 600, n = Math.ceil((o.t1 - o.t0) / dt) + 2, PH = new Float64Array(n);
    for (let i = 1; i < n; i++) PH[i] = PH[i - 1] + o.rate(o.t0 + (i - 0.5) * dt) * dt;
    const raw = (a) => { const u = clamp((a - o.t0) / dt, 0, n - 1.0001), i = Math.floor(u); return lerp(PH[i], PH[i + 1], u - i); };
    const off = o.at[1] - raw(o.at[0]);
    for (let i = 0; i < n; i++) PH[i] += off;
    const phase = (a) => raw(a);
    const timeOf = (v) => {
      if (v <= PH[0]) return o.t0 - (PH[0] - v) / o.rate(o.t0);
      if (v >= PH[n - 1]) return o.t0 + (n - 1) * dt + (v - PH[n - 1]) / o.rate(o.t1);
      let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (PH[m] < v) lo = m; else hi = m; }
      return o.t0 + (lo + (v - PH[lo]) / (PH[hi] - PH[lo])) * dt;
    };
    const cache = new Map();
    const plant = (j, c) => { const k = c * 2 + j; if (!cache.has(k)) { const tp = timeOf(2 * c + j); cache.set(k, o.x(tp) + o.dir * o.ahead(tp)); } return cache.get(k); };
    return {
      phase,
      foot(a, j) {     // → [ball-of-foot x, height above the grass, foot pitch]
        const q = (phase(a) - j) / 2, c = Math.floor(q), u = q - c, D = o.duty(a);
        if (u < D) { const k = u / D; return [plant(j, c), 0, lerp(lerp(-5, 0, sm(0, 0.3, k)), o.toe, sm(0.45, 1, k))]; }
        const s = (u - D) / (1 - D);
        const x = lerp(plant(j, c), plant(j, c + 1), smoother(s));
        const h = o.lift(a) * Math.pow(S(PI * Math.pow(s, 0.8)), 1.5);
        return [x, h, lerp(o.toe, -5, sm(0.25, 0.92, s)) + 20 * S(PI * clamp(s / 0.6, 0, 1))];
      },
    };
  }

  // ---------- runner (faces right) ----------
  const VR = 440;
  const xR = (a) => 400 + VR * (a - TC);
  const RD = 0.33;
  const RG = makeGait({ dir: 1, t0: -0.5, t1: TC + 0.6, x: xR, rate: () => 4.1, duty: () => RD, ahead: () => 30, lift: () => 44, toe: 34, at: [TC, 18.12] });
  function runnerPre(a) {
    const ph = RG.phase(a), bob = C(2 * PI * (ph - RD)), sw = C(PI * ph);
    const p = { x: xR(a), y: G - 82 + 3 * bob, rot: 0, lean: 16 + 1.5 * bob, head: -12 + bob };
    const c1 = sm(1.55, 2.0, a), c2 = sm(1.7, 2.2, a);   // ball in two hands, then tucked under the near arm
    p.uN = lerp(40 + 5 * sw, -6 + 4 * sw, c1); p.eN = lerp(62, 120, c1);
    p.uF = lerp(32 + 5 * sw, 6 + 46 * sw, c2); p.eF = lerp(70, 84 - 16 * sw, c2);
    for (const [j, s] of [[0, 'N'], [1, 'F']]) {
      const [cx, h, f] = RG.foot(a, j), [ax, ay] = ankleOf(1, cx, h, f);
      legIK(p, 1, s, ax, ay); p['f' + s] = f;
    }
    return p;
  }

  // ---------- tackler (faces left): his shoulder must meet the carrier's hips at TC ----------
  const ANCHOR = [11, 20];                 // carrier body-frame point the tackler's shoulder drives into (front of the hips)
  const SHOULDER = [12, -52];              // tackler torso-frame contact point (top-front of the shoulder)
  const LEAN_C = 74;
  const RS = runnerPre(TC), A0 = ap(bodyM(RS, 1), ANCHOR[0], ANCHOR[1]);
  const offT = (lean, rot) => { const v = ap(Rm(lean), SHOULDER[0], SHOULDER[1]); return ap(mul([-1, 0, 0, 1, 0, 0], Rm(rot)), v[0], v[1]); };
  const oC = offT(LEAN_C, 0), xReq = A0[0] - oC[0], hReq = G - (A0[1] - oC[1]);
  const vT = (a) => lerp(lerp(330, 115, sm(2.25, 2.68, a)), 345, sm(2.78, TC, a));
  const XT = new Float64Array(Math.ceil((TC + 0.5) * 1000) + 2);   // x(a) from a = -0.5, integrated back from TC
  { const iC = Math.round((TC + 0.5) * 1000); XT[iC] = xReq; for (let i = iC - 1; i >= 0; i--) XT[i] = XT[i + 1] + 0.001 * vT((i + 0.5) * 0.001 - 0.5); }
  const xT = (a) => { if (a >= TC) return xReq - 345 * (a - TC); const u = (a + 0.5) * 1000, i = Math.max(0, Math.floor(u)); return lerp(XT[i], XT[i + 1], u - i); };
  const chop = (a) => sm(2.25, 2.6, a), drv = (a) => sm(2.8, 3.0, a);
  const TG = makeGait({
    dir: -1, t0: -0.5, t1: TC + 0.6, x: xT, toe: 30, at: [TC, 20.12],
    rate: (a) => lerp(lerp(4.0, 7.6, chop(a)), 5.0, drv(a)),
    duty: (a) => lerp(lerp(0.3, 0.4, chop(a)), 0.32, drv(a)),
    ahead: (a) => lerp(lerp(20, 9, chop(a)), 36, sm(2.82, 3.02, a)),
    lift: (a) => lerp(lerp(42, 15, chop(a)), 24, drv(a)),
  });
  const READY = { uN: 48, eN: 72, uF: 40, eF: 78 };
  function tacklerPre(a) {
    const ph = TG.phase(a), D = 0.3, bob = C(2 * PI * (ph - D)) * (1 - sm(2.6, 2.95, a)), sw = C(PI * ph);
    const p = { x: xT(a), y: G - lerp(lerp(85, 67, sm(2.25, 2.72, a)), hReq, sm(2.72, TC, a)) + 3.5 * bob, rot: 0 };
    p.lean = lerp(lerp(14, 34, sm(2.25, 2.72, a)), LEAN_C, sm(2.82, TC, a)) + 1.5 * bob;
    p.head = lerp(lerp(-10, -26, sm(2.25, 2.72, a)), -52, sm(2.82, TC, a));
    p.uN = -42 * sw; p.eN = 82 + 14 * sw; p.uF = 42 * sw; p.eF = 82 - 14 * sw;
    Object.assign(p, mix(p, READY, sm(2.35, 2.7, a)));
    const cb = 4 * S(2 * PI * ph) * chop(a) * (1 - drv(a));            // hands pumping on the chop steps
    p.uN += cb; p.uF -= cb;
    for (const [j, s] of [[0, 'N'], [1, 'F']]) {
      const [cx, h, f] = TG.foot(a, j), [ax, ay] = ankleOf(-1, cx, h, f);
      legIK(p, -1, s, ax, ay); p['f' + s] = f;
    }
    return p;
  }
  const TS = tacklerPre(TC);

  // ---------- after contact: the bound pair ----------
  const kx = track([[TC, 0, 150], [TC + 0.3, 30, 60], [TI, 42, 12], [TI + 0.45, 46, 0]]);     // momentum carries the knot on
  const rRot = track([[TC, 0, 150], [TC + 0.26, 40, 140], [TI - 0.04, 68, 60], [TI + 0.1, 74, 0], [TI + 0.26, 70.5], [TI + 0.5, 71.5]]);
  const BOUND1 = { tN: 6, kN: 18, fN: 26, tF: -2, kF: 26, fF: 30 };
  const BOUND2 = { tN: 16, kN: 66, fN: 42, tF: 2, kF: 84, fF: 46 };
  const KNEEL = { tN: 72, kN: 112, fN: 40, tF: 30, kF: 104, fF: 48, lean: 82, head: -34 };
  const REST = { tN: 92, kN: 146, fN: 60, tF: 66, kF: 150, fF: 64, lean: 94, head: -12 };
  const RTORSO = [['torso', 0, -28, 14], ['torso', 0, -48, 15], ['head', 0, -15, 10.5]];
  function segDist(px, py, ax, ay, bx, by) {
    const vx = bx - ax, vy = by - ay, k = clamp(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1);
    return Math.hypot(px - ax - vx * k, py - ay - vy * k);
  }
  function wrap(pT, MR, w) {            // tackler's hands locked behind the carrier's thighs
    const hn = ap(MR.thighN, -8, 26), hf = ap(MR.thighF, -6, 17);
    const [uN, eN] = armIK(pT, -1, 'N', hn[0], hn[1], -1), [uF, eF] = armIK(pT, -1, 'F', hf[0], hf[1], -1);
    pT.uN = lerp(pT.uN, uN, w); pT.eN = lerp(pT.eN, eN, w); pT.uF = lerp(pT.uF, uF, w); pT.eF = lerp(pT.eF, eF, w);
  }
  let dTC = null;
  function placePair(a, pR, pT) {      // knot K = carrier's hips = tackler's shoulder; ground the pair on its lowest point
    const K = [A0[0] + kx(a), A0[1]];
    const oR = ap(Rm(pR.rot), ANCHOR[0], ANCHOR[1]), oT = offT(pT.lean, pT.rot);
    pR.x = K[0] - oR[0]; pR.y = K[1] - oR[1]; pT.x = K[0] - oT[0]; pT.y = K[1] - oT[1];
    const lo = Math.max(lowest(pose(pT, -1), PROBES), lowest(pose(pR, 1), LEGP));
    return G - lo;
  }
  function post(a) {
    const u = a - TC;
    const pR = mix(mix(RS, BOUND1, sm(TC, TC + 0.16, a)), BOUND2, sm(TC + 0.12, TI + 0.1, a));
    pR.rot = rRot(a);
    pR.lean = lerp(lerp(RS.lean, 50, Math.sin(PI / 2 * clamp((a - TC) / 0.24, 0, 1))), 60, sm(TC + 0.24, TI, a));   // the upper body whips on
    pR.head = lerp(RS.head, -42, sm(TC, TC + 0.4, a)) + 14 * sm(TI - 0.02, TI + 0.12, a) * (1 - sm(TI + 0.2, TI + 0.6, a));
    const pT = mix(mix(TS, KNEEL, sm(TC + 0.02, TC + 0.34, a)), REST, sm(TC + 0.3, TI + 0.16, a));
    pT.lean = lerp(lerp(LEAN_C, KNEEL.lean, sm(TC + 0.02, TC + 0.34, a)), REST.lean, sm(TC + 0.3, TI + 0.16, a));
    pT.rot = 0;
    if (dTC === null) { dTC = 0; dTC = placePair(TC, mix(RS, {}, 0), mix(TS, {}, 0)); }
    const dY = placePair(a, pR, pT);
    const bounce = a > TI ? -2.6 * Math.exp(-(a - TI) * 9) * Math.abs(S((a - TI) * 17)) : 0;     // settle on impact
    const shift = dY - dTC * (1 - sm(TC, TC + 0.12, a)) + bounce;
    pR.y += shift; pT.y += shift;
    // the carrier's torso folds forward until it rests on the tackler's back or the grass
    let MT = pose(pT, -1);
    const cA = ap(MT.torso, 0, -4), cB = ap(MT.torso, 0, -36);
    const pen = (lean) => {
      pR.lean = lean; const M = pose(pR, 1); let worst = -1e9;
      for (const [part, x, y, r] of RTORSO) {
        const q = ap(M[part], x, y);
        worst = Math.max(worst, q[1] + r - G, part === 'torso' ? r + 11 - segDist(q[0], q[1], cA[0], cA[1], cB[0], cB[1]) : -1e9);
      }
      return worst;
    };
    const want = pR.lean;
    if (pen(want) > 0) {
      let lo = Math.min(want, 12), hi = want;
      for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (pen(m) > 0) hi = m; else lo = m; }
      pR.lean = lo;
    } else pR.lean = want;
    pR.lean -= a > TI ? 3 * Math.exp(-(a - TI) * 7) * Math.abs(S((a - TI) * 15)) : 0;
    let MR = pose(pR, 1);
    // carrier's arms: the free one reaches for the grass, the ball arm stays tucked until it hits the ground
    const sh = ap(MR.B, ...ap(Rm(pR.lean), 0, -50));
    const tuck = pR.lean - RS.lean;
    pR.uN += tuck * 0.9;
    const [uF, eF] = armIK(pR, 1, 'F', sh[0] + 30, G - 4, -1), wF = sm(TC + 0.08, TC + 0.42, a);
    pR.uF = lerp(pR.uF, uF, wF); pR.eF = lerp(pR.eF, eF, wF);
    const [uN, eN] = armIK(pR, 1, 'N', sh[0] + 18, G - 4, -1), wN = sm(TI - 0.14, TI, a);
    pR.uN = lerp(pR.uN, uN, wN); pR.eN = lerp(pR.eN, eN, wN);
    MR = pose(pR, 1);
    wrap(pT, MR, sm(TC - 0.12, TC + 0.04, a));
    MT = pose(pT, -1);
    return { pR, pT, MR, MT, K: [A0[0] + kx(a), 0] };
  }
  function scene(a) {
    if (a > TC) return post(a);
    const pR = runnerPre(a), pT = tacklerPre(a), MR = pose(pR, 1);
    wrap(pT, MR, sm(TC - 0.12, TC + 0.04, a));
    return { pR, pT, MR, MT: pose(pT, -1) };
  }

  // ---------- the ball: carried, then a tumbling rigid body after the spill ----------
  const BA = 13.5, BB = 7.2, GR = 900;
  const carryPos = (MR, a) => {
    const hn = ap(MR.foreN, 0, 26), hf = ap(MR.foreF, 0, 26), k = sm(1.55, 2.0, a), t = ap(MR.foreN, 4, 20);
    return [lerp((hn[0] + hf[0]) / 2 + 6, t[0], k), lerp((hn[1] + hf[1]) / 2 - 4, t[1] - 3, k)];
  };
  const carryRot = (MR, a) => lerp(-20 + 4 * S(8.2 * PI * a), Math.atan2(MR.torso[1], MR.torso[0]) / RAD - 28, sm(1.55, 2.0, a));
  let BS = null;
  function ballSim() {
    const p1 = carryPos(scene(TI).MR, TI), p0 = carryPos(scene(TI - 0.02).MR, TI - 0.02);
    let x = p1[0], y = p1[1], vx = 0.4 * (p1[0] - p0[0]) / 0.02 + 135, vy = -330, th = carryRot(scene(TI).MR, TI) - 34, w = 760;
    const hOf = (t) => Math.sqrt(BA * BA * S(t * RAD) ** 2 + BB * BB * C(t * RAD) ** 2);
    const out = [], dt = 1 / 600;
    for (let i = 0; i < 600 * 3; i++) {
      out.push(x, y, th);
      vy += GR * dt; x += vx * dt; y += vy * dt; th += w * dt;
      const h = hOf(th);
      if (y + h >= G) {
        y = G - h;
        const s2 = S(2 * th * RAD);
        if (vy > 70) {                                   // off-axis landings kick up and spin, flat ones skid
          vy = -vy * (0.36 + 0.3 * Math.abs(s2));
          w = 0.45 * w + 2.4 * vx * Math.sign(s2 || 1);
          vx *= 0.74;
        } else {                                         // rocking to rest on its side
          vy = 0; vx *= Math.pow(0.08, dt);
          w += (-900 * s2 - 7 * w) * dt;
        }
      }
    }
    BS = out;
  }
  const ballAt = (a) => {
    if (!BS) ballSim();
    const u = clamp((a - TI) * 600, 0, BS.length / 3 - 1.001), i = Math.floor(u), k = u - i;
    return [lerp(BS[3 * i], BS[3 * i + 3], k), lerp(BS[3 * i + 1], BS[3 * i + 4], k), lerp(BS[3 * i + 2], BS[3 * i + 5], k)];
  };

  // ---------- camera: a tracking shot with a little operator lag ----------
  const camLead = track([[0, 230], [1.5, 300], [2.25, 300], [TC, 40]]);
  const camTarget = (a) => a <= TC ? xR(a) + camLead(a) : A0[0] + kx(a) + 28;
  const CAM = new Float64Array(Math.ceil(END_A * 1000) + 2);
  { let c = camTarget(0), v = VR; const w = 7; for (let i = 0; i < CAM.length; i++) { CAM[i] = c; const tg = camTarget(i * 0.001); v += (w * w * (tg - c) - 2 * w * v) * 0.001; c += v * 0.001; } }
  const camX = (a) => CAM[Math.round(clamp(a, 0, END_A) * 1000)];
  const zoomAt = (a) => 0.86 + 0.12 * sm(0.2, 2.6, a) + 0.13 * sm(TC - 0.35, TC + 0.2, a) - 0.12 * sm(TI + 0.25, TI + 1.15, a);

  // ---------- pitch: perspective ground plane (depth D metres beyond the near touchline) ----------
  const PXM = 92;                                    // px per metre at the action's depth
  const sAt = (D) => 13 / (10 + D);                  // action runs 3 m in from touch (s = 1)
  const yAt = (s) => HZ + (G - HZ) * s;
  const X_TRY = 440 + 9 * PXM, STRIPE = 5 * PXM;
  const LINES_X = [[X_TRY, 0], [X_TRY + 10 * PXM, 0], [X_TRY - 22 * PXM, 0], [X_TRY - 5 * PXM, 1], [X_TRY - 32 * PXM, 1]];   // [x, dashed]
  const D_FAR = 70, S_BOARD = sAt(72.5), S_STAND = sAt(76);
  const quad = (pts) => 'M' + pts.map((q) => `${f1(q[0])} ${f1(q[1])}`).join('L') + 'Z';
  const gx = (X, s, cc) => cc + (X - cc) * s;
  function pitchPaths(cc) {
    let stripes = '', across = '', dashes = '';
    const s0 = sAt(-4), s1 = sAt(D_FAR + 2), y0 = yAt(s0), y1 = yAt(s1);
    const k0 = Math.floor((cc - 6200) / STRIPE), k1 = Math.ceil((cc + 6200) / STRIPE);
    for (let k = k0; k <= k1; k++) {
      if (k & 1) continue;
      const a = k * STRIPE, b = a + STRIPE;
      stripes += quad([[gx(a, s0, cc), y0], [gx(b, s0, cc), y0], [gx(b, s1, cc), y1], [gx(a, s1, cc), y1]]);
    }
    const W = 0.07 * PXM;
    for (const [X, dashed] of LINES_X) {
      const segs = dashed ? Array.from({ length: 14 }, (_, i) => [i * 5 + 1, i * 5 + 3]) : [[0, D_FAR]];
      for (const [d0, d1] of segs) {
        const sa = sAt(d0), sb = sAt(d1), ya = yAt(sa), yb = yAt(sb);
        across += quad([[gx(X - W, sa, cc), ya], [gx(X + W, sa, cc), ya], [gx(X + W, sb, cc), yb], [gx(X - W, sb, cc), yb]]);
      }
    }
    for (const D of [5, 15, 55, 65]) {                // broken lines parallel to touch
      const sa = sAt(D - 0.07), sb = sAt(D + 0.07), ya = yAt(sa), yb = yAt(sb), span = 700 / sb;
      const j0 = Math.floor((cc - span) / (5 * PXM)), j1 = Math.ceil((cc + span) / (5 * PXM));
      for (let j = j0; j <= j1; j++) {
        const a = j * 5 * PXM, b = a + 1.6 * PXM;
        dashes += quad([[gx(a, sa, cc), ya], [gx(b, sa, cc), ya], [gx(b, sb, cc), yb], [gx(a, sb, cc), yb]]);
      }
    }
    // posts on the try line, uprights at 32.2 and 37.8 m from touch, crossbar at 3 m
    let posts = '', pads = '';
    const up = [32.2, 37.8].map((D) => { const s = sAt(D); return [gx(X_TRY, s, cc), yAt(s), s]; });
    const bar = up.map(([x, y, s]) => [x, y - 3 * PXM * s]), bw = 0.11 * PXM;
    posts += quad([[bar[0][0], bar[0][1] - bw * up[0][2]], [bar[1][0], bar[1][1] - bw * up[1][2]], [bar[1][0], bar[1][1] + bw * up[1][2]], [bar[0][0], bar[0][1] + bw * up[0][2]]]);
    for (const [x, y, s] of up) {
      const w = 0.12 * PXM * s, pw = 0.24 * PXM * s;
      posts += quad([[x - w, y], [x + w, y], [x + w * 0.7, y - 16 * PXM * s], [x - w * 0.7, y - 16 * PXM * s]]);
      pads += quad([[x - pw, y], [x + pw, y], [x + pw * 0.9, y - 1.5 * PXM * s], [x - pw * 0.9, y - 1.5 * PXM * s]]);
    }
    return { stripes, across, dashes, posts, pads };
  }
  // static along-the-pitch lines (touchlines) and the stands, built once
  const band = (D, w) => { const ya = yAt(sAt(D - w)), yb = yAt(sAt(D + w)); return `<rect x="-9000" y="${f1(yb)}" width="18000" height="${f1(ya - yb)}"/>`; };
  let crowd = '';
  const CROWD_C = ['#F4EFE6', '#E8B64C', '#E5484D', '#3B6CFF', '#1B2A4D', '#C9A27A', '#8C5A3C', '#F4EFE6', '#111A2E', '#E5484D'];
  for (let i = 0; i < 46; i++) crowd += `<rect x="${f1(rnd() * 46)}" y="${f1((i % 3) * 5 + rnd() * 1.5)}" width="2.3" height="3.4" rx="1" fill="${CROWD_C[Math.floor(rnd() * CROWD_C.length)]}" opacity="${(0.55 + rnd() * 0.4).toFixed(2)}"/>`;
  const yBoard = yAt(S_BOARD), hBoard = 0.95 * PXM * S_BOARD, yStand = yAt(S_STAND);

  boot.classList.add('intro');
  boot.innerHTML = `
<svg class="in-stage" viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <defs>
    <linearGradient id="inSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5E93D6"/><stop offset="1" stop-color="#CFE0EF"/></linearGradient>
    <linearGradient id="inGrass" gradientUnits="userSpaceOnUse" x1="0" y1="${yAt(sAt(D_FAR))}" x2="0" y2="${yAt(sAt(-3))}"><stop offset="0" stop-color="#5E8F4A"/><stop offset=".35" stop-color="#3F7D35"/><stop offset="1" stop-color="#2C6328"/></linearGradient>
    <linearGradient id="inHaze" gradientUnits="userSpaceOnUse" x1="0" y1="${f1(yStand - 40)}" x2="0" y2="${f1(yAt(sAt(30)))}"><stop offset="0" stop-color="#DCE7EE" stop-opacity=".5"/><stop offset="1" stop-color="#DCE7EE" stop-opacity="0"/></linearGradient>
    <linearGradient id="inRoofSh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#05070C" stop-opacity=".78"/><stop offset="1" stop-color="#05070C" stop-opacity="0"/></linearGradient>
    <radialGradient id="inVig" cx=".5" cy=".55" r=".75"><stop offset=".55" stop-color="#05070C" stop-opacity="0"/><stop offset="1" stop-color="#05070C" stop-opacity=".45"/></radialGradient>
    <radialGradient id="inFlash" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#FFF8E6" stop-opacity=".9"/><stop offset=".4" stop-color="#FFF8E6" stop-opacity=".25"/><stop offset="1" stop-color="#FFF8E6" stop-opacity="0"/></radialGradient>
    <linearGradient id="inGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F5D58A"/><stop offset=".55" stop-color="#E8B64C"/><stop offset="1" stop-color="#9C7121"/></linearGradient>
    <linearGradient id="inSheen" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="120" y2="0"><stop offset="0" stop-color="#FFF8E6" stop-opacity="0"/><stop offset=".5" stop-color="#FFF8E6" stop-opacity=".9"/><stop offset="1" stop-color="#FFF8E6" stop-opacity="0"/></linearGradient>
    <pattern id="inCrowd" width="46" height="15" patternUnits="userSpaceOnUse"><rect width="46" height="15" fill="#1A2540"/>${crowd}<rect y="14" width="46" height="1" fill="#0A0E1A" opacity=".5"/></pattern>
    <pattern id="inAds" width="150" height="${f1(hBoard)}" patternUnits="userSpaceOnUse"><rect width="104" height="${f1(hBoard)}" fill="#111A2E"/><text x="12" y="${f1(hBoard * 0.76)}" font-family="Unbounded, sans-serif" font-weight="900" font-size="${f1(hBoard * 0.7)}" fill="#E8B64C" font-style="italic">SEVENS</text><rect x="104" width="46" height="${f1(hBoard)}" fill="#E5484D"/><text x="115" y="${f1(hBoard * 0.76)}" font-family="Unbounded, sans-serif" font-weight="900" font-size="${f1(hBoard * 0.7)}" fill="#F4EFE6">7s</text></pattern>
    <filter id="inRim" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="1.5" dy="-1.4" stdDeviation=".5" flood-color="#FFF1D2" flood-opacity=".85"/></filter>
    <filter id="inShade" x="-20%" y="-60%" width="140%" height="220%" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 .04  0 0 0 0 .12  0 0 0 0 .05  0 0 0 .5 0"/><feGaussianBlur stdDeviation="1.3"/></filter>
    <filter id="inSoft"><feGaussianBlur stdDeviation="3"/></filter>
  </defs>
  <rect x="-400" y="-300" width="1600" height="1050" fill="#2C6328"/>
  <g class="in-world">
    <rect x="-9000" y="-900" width="18000" height="${f1(yStand + 900)}" fill="url(#inSky)"/>
    <g class="in-stand">
      <path d="M-3000 ${f1(yStand - 84)}H3000V${f1(yStand - 70)}H-3000Z" fill="#111A2E"/><rect x="-3000" y="${f1(yStand - 86)}" width="6000" height="3" fill="#2A3554"/>
      <rect x="-3000" y="${f1(yStand - 72)}" width="6000" height="1.6" fill="#E8B64C" opacity=".6"/>
      <rect x="-3000" y="${f1(yStand - 70)}" width="6000" height="62" fill="url(#inCrowd)"/>
      <rect x="-3000" y="${f1(yStand - 70)}" width="6000" height="30" fill="url(#inRoofSh)"/>
      <rect x="-3000" y="${f1(yStand - 8)}" width="6000" height="${f1(yBoard - yStand + 12)}" fill="#111A2E"/>
    </g>
    <g class="in-boards"><rect x="-3000" y="${f1(yBoard - hBoard)}" width="6000" height="${f1(hBoard)}" fill="url(#inAds)"/></g>
    <rect x="-9000" y="${f1(yBoard)}" width="18000" height="1400" fill="url(#inGrass)"/>
    <path class="in-stripes" fill="#F4EFE6" opacity=".075"/>
    <rect x="-9000" y="${f1(yBoard)}" width="18000" height="${f1(yAt(sAt(30)) - yBoard)}" fill="url(#inHaze)"/>
    <g fill="#F4EFE6" opacity=".88">${band(0, 0.07)}${band(D_FAR, 0.07)}<path class="in-lines"/><path class="in-dashes"/></g>
    <g class="in-postsg"><path class="in-posts" fill="#F4EFE6"/><path class="in-pads" fill="#E5484D"/></g>
    <g filter="url(#inShade)"><use class="in-shadow" href="#inFigs"/></g>
    <ellipse class="in-ao" cx="0" cy="${G + 2}" rx="30" ry="5" fill="#0B1A0C" opacity=".32" filter="url(#inSoft)"/>
    <ellipse class="in-ao" cx="0" cy="${G + 2}" rx="30" ry="5" fill="#0B1A0C" opacity=".32" filter="url(#inSoft)"/>
    <ellipse class="in-bshadow" cx="0" cy="${G + 1}" rx="12" ry="3" fill="#0B1A0C" opacity=".4" filter="url(#inSoft)"/>
    <g id="inFigs">
      <g class="in-tacF" filter="url(#inRim)"></g>
      <g class="in-tac" filter="url(#inRim)"></g>
      <g class="in-run" filter="url(#inRim)"></g>
      <g class="in-tacN" filter="url(#inRim)"></g>
    </g>
    <circle class="in-ring" cx="0" cy="0" r="10" fill="url(#inFlash)" opacity="0"/>
    <ellipse class="in-dust" cx="0" cy="${G - 3}" rx="30" ry="7" fill="#E9E1C8" opacity="0" filter="url(#inSoft)"/>
    <g class="in-turf"></g>
  </g>
  <rect class="in-vig" x="-400" y="-300" width="1600" height="1050" fill="url(#inVig)"/>
  <rect class="in-dim" x="-400" y="-300" width="1600" height="1050" fill="#0A0E1A" opacity="0"/>
  <g class="in-logo" opacity="0">
    <text class="in-word" x="282" y="250" fill="url(#inGold)">SEVENS</text>
    <text class="in-word in-sheen" x="282" y="250" fill="url(#inSheen)">SEVENS</text>
  </g>
  <g class="in-ball"><g transform="translate(-50 -50)">${ballMarkup}</g></g>
</svg>
<div class="in-load"><i></i></div>`;

  const svg = boot.querySelector('svg');
  const q = (s) => svg.querySelector(s);
  const gBall = q('.in-ball'), gLogo = q('.in-logo'), ring = q('.in-ring'), dust = q('.in-dust'), dim = q('.in-dim');
  const world = q('.in-world'), sheenTxt = q('.in-sheen'), sheenGrad = q('#inSheen'), aos = svg.querySelectorAll('.in-ao'), bshadow = q('.in-bshadow');
  const stand = q('.in-stand'), boards = q('.in-boards');
  const pStripes = q('.in-stripes'), pLines = q('.in-lines'), pDashes = q('.in-dashes'), pPosts = q('.in-posts'), pPads = q('.in-pads');
  const figs = [q('.in-run'), q('.in-tac'), q('.in-tacF'), q('.in-tacN')];
  // sun high behind the far stand: shadows fall toward the camera and a little left
  q('.in-shadow').setAttribute('transform', mstr([1, 0, 0.3, -0.15, -0.3 * G, 1.15 * G]));
  const RUN = makeFigure([figs[0], figs[0], figs[0]], { far: '#0B1222', near: '#172340', boot: '#05070C', jersey: '#1F3268', shorts: '#F4EFE6' });
  const TAC = makeFigure([figs[1], figs[2], figs[3]], { far: '#3B1219', near: '#5C1D26', boot: '#05070C', jersey: '#C8383F', shorts: '#4A1820' });
  for (const k of ['footF', 'shinF', 'thighF', 'foreF', 'upperF']) figs[0].insertBefore(RUN[k], figs[0].firstChild);   // runner's far limbs behind
  const turf = [];
  for (let i = 0; i < 14; i++) {
    const c = document.createElementNS(NS, 'ellipse');
    c.setAttribute('rx', f1(1.2 + rnd() * 1.4)); c.setAttribute('ry', f1(0.9 + rnd() * 0.8));
    c.setAttribute('fill', i % 3 ? (i % 2 ? '#2E6A2B' : '#4C8A3E') : '#D9CFB0');
    q('.in-turf').appendChild(c);
    turf.push({ el: c, vx: -90 + rnd() * 260, vy: -120 - rnd() * 230, dx: -10 + rnd() * 20 });
  }
  const apply = (el, M) => { for (const k in el) el[k].setAttribute('transform', mstr(M[k])); };

  // ---------- frame ----------
  let t0 = performance.now(), frozen = null, finished = false, skipped = false, stopped = false;
  const tHit = realAt(TC), tImp = realAt(TI);
  function frame(t) {
    const a = actionAt(t), cc = camX(a), z = zoomAt(a);
    const h1 = t - tHit, h2 = t - tImp;
    const sx = h1 > 0 ? 4 * Math.exp(-h1 * 8) * S(h1 * 62) : 0;
    const sy = (h1 > 0 ? 3 * Math.exp(-h1 * 8) * S(h1 * 77 + 1) : 0) + (h2 > 0 ? 3 * Math.exp(-h2 * 10) * S(h2 * 70) : 0);
    const CM = mul(Tm(400 + sx, G + sy), mul([z, 0, 0, z, 0, 0], Tm(-cc, -G)));
    world.setAttribute('transform', mstr(CM));
    // pitch, stands, posts (parallax by depth)
    const P = pitchPaths(cc);
    pStripes.setAttribute('d', P.stripes); pLines.setAttribute('d', P.across); pDashes.setAttribute('d', P.dashes);
    pPosts.setAttribute('d', P.posts); pPads.setAttribute('d', P.pads);
    stand.setAttribute('transform', `translate(${f1(cc * (1 - S_STAND))} 0)`);
    boards.setAttribute('transform', `translate(${f1(cc * (1 - S_BOARD))} 0)`);
    // the players
    const sc = scene(a), MR = sc.MR, MT = sc.MT;
    apply(RUN, MR); apply(TAC, MT);
    [MR, MT].forEach((M, i) => {      // contact shadow under each body, spread by how low it is
      const lo = lowest(M, PROBES), hx = (M.thighN[4] + M.thighF[4]) / 2 - 8;
      aos[i].setAttribute('cx', f1(hx)); aos[i].setAttribute('rx', f1(26 + Math.max(0, 90 - (G - M.torso[5])) * 0.5));
      aos[i].setAttribute('opacity', (0.34 * Math.max(0, 1 - (G - lo) / 40)).toFixed(3));
    });
    // contact: a soft burst at the hips, then grass and dust where the hands hit
    const fk = a - TC, cp = sc.K ? [sc.K[0], A0[1]] : A0;
    ring.setAttribute('cx', f1(cp[0])); ring.setAttribute('cy', f1(cp[1]));
    ring.setAttribute('opacity', fk < 0 ? 0 : Math.max(0, 0.5 * (fk < 0.04 ? fk / 0.04 : 1 - (fk - 0.04) / 0.3)).toFixed(3));
    ring.setAttribute('r', f1(18 + Math.max(0, fk) * 150));
    const dk = a - TI, x0 = ballAt(TI)[0];
    dust.setAttribute('cx', f1(x0 + 6));
    dust.setAttribute('opacity', dk < 0 ? 0 : (0.4 * Math.max(0, 1 - dk / 0.7) * sm(0, 0.05, dk)).toFixed(3));
    dust.setAttribute('rx', f1(16 + Math.max(0, dk) * 70)); dust.setAttribute('ry', f1(5 + Math.max(0, dk) * 14));
    for (const p of turf) {
      const u = Math.max(0, dk), y = G - 4 + p.vy * u + 0.5 * GR * u * u;
      p.el.setAttribute('cx', f1(x0 + p.dx + p.vx * u)); p.el.setAttribute('cy', f1(Math.min(G, y)));
      p.el.setAttribute('opacity', dk <= 0 || y > G ? 0 : (0.9 * (1 - sm(0.3, 0.6, u))).toFixed(2));
    }
    // ball: two hands → tucked → pops loose on the ground impact, tumbles and bounces → rises into the lockup
    let bw, br, bo = 1;
    if (a < TI) { bw = carryPos(MR, a); br = carryRot(MR, a); bo = sm(0.15, 0.45, a); } else { const b = ballAt(a); bw = [b[0], b[1]]; br = b[2] + 34; }
    const bh = Math.max(0, G - bw[1]);
    bshadow.setAttribute('cx', f1(bw[0] - 0.3 * bh)); bshadow.setAttribute('cy', f1(G + 0.15 * bh + 1));
    bshadow.setAttribute('rx', f1(11 + bh * 0.05)); bshadow.setAttribute('opacity', (0.42 * Math.max(0.25, 1 - bh / 160) * (1 - sm(4.9, 5.3, a)) * bo).toFixed(3));
    const bs = ap(CM, bw[0], bw[1]), k = sm(4.95, 5.75, a);
    const bx = lerp(bs[0], 215, k), by = lerp(bs[1], 225, k) - 70 * S(PI * k), bsc = lerp(0.3 * z, 1.2, k), rot = lerp(br, 720, k);
    const settle = 1 + 0.06 * S(PI * clamp((a - 5.75) / 0.35, 0, 1));
    gBall.setAttribute('transform', `translate(${f1(bx)} ${f1(by)}) rotate(${f1(rot)}) scale(${(bsc * settle).toFixed(3)})`);
    gBall.setAttribute('opacity', bo.toFixed(2));
    gBall.style.filter = k > 0 ? `drop-shadow(0 6px 14px rgba(232,182,76,${(0.35 * k).toFixed(2)}))` : 'none';
    // open from black, close on navy for the lockup
    dim.setAttribute('opacity', Math.max(1 - sm(0, 0.55, a), 0.9 * sm(4.85, 5.6, a)).toFixed(3));
    const lk = sm(5.45, 5.95, a);
    gLogo.setAttribute('opacity', lk.toFixed(3));
    gLogo.setAttribute('transform', `translate(${f1((1 - lk) * 40)} 0) scale(${settle.toFixed(3)})`);
    gLogo.style.transformOrigin = '215px 225px';
    sheenAt(a < 5.95 ? -1 : clamp((a - 5.95) / 0.7, 0, 1));
  }
  function sheenAt(k) {  // k 0..1 sweeps the highlight across the word (k<0 hides it)
    sheenTxt.style.opacity = k < 0 || k >= 1 ? 0 : 1;
    const x = lerp(300, 720, k);
    sheenGrad.setAttribute('x1', x - 70); sheenGrad.setAttribute('x2', x + 70);
  }
  function tick(now) {
    if (frozen !== null || stopped) return;
    const t = skipped ? END : (now - t0) / 1000;
    if (t < END) { frame(t); requestAnimationFrame(tick); return; }
    frame(END);
    if (!finished) { finished = true; ctl.finish(); if (ctl.revealed) return; }
    // idle hold: light sweep every 2.2 s while loading finishes
    const ik2 = (((now - t0) / 1000 - END) % 2.2) / 1.1;
    sheenAt(ik2 <= 1 ? ik2 : -1);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  return {
    skip() { if (!skipped) { skipped = true; if (frozen === null) requestAnimationFrame(tick); } },
    seek(sec) { frozen = sec; frame(Math.min(sec, END)); },
    resume() { frozen = null; t0 = performance.now() - END * 1000; requestAnimationFrame(tick); },
    stop() { stopped = true; },
    get length() { return END; },
    mode: '2d',
  };
  }
})();
