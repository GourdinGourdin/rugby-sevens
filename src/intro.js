// Boot intro: a one-shot ~6.8 s SVG tackle cinematic on #boot.
// Beats: establishing shot (0-0.9) → runner sprint at 4 strides/s, ball in two hands then tucked (0.4-3.3) → tackler
// chop steps, sinks his hips, eyes up, drives in (2.0-3.3) → contact: shoulder into the thigh, both arms wrap the legs,
// leg drive, camera shake (3.3) → the bound runner topples forward, hip then shoulder, the tackler goes down with him
// (3.3-4.2) → the ball spills on the ground impact and bounces once (4.15-4.9) → it rises into the SEVENS lockup.
// Bodies are joint-angle skeletons: each limb is a precomputed filled path and only its `transform` matrix changes
// per frame (no path rebuilds, no layout reads). Channels are cubic Hermite tracks / smoothstep blends of a smooth
// procedural gait, sampled from the rAF clock, so the motion is frame-rate independent.
// ui.js calls Rugby.Intro.ready(cb) when loading is done: cb fires once the intro has finished (or been skipped).
// If loading outlasts the intro, the final frame idles with a light sweep + thin line.
// Debug: Rugby.Intro.seek(sec) freezes the playhead at a time, resume() continues from the end.
(function () {
  'use strict';
  const R = (globalThis.Rugby = globalThis.Rugby || {});
  const boot = document.getElementById('boot');
  if (!boot) return;
  const END = 6.8, TC = 3.3, TI = 4.15, G = 360, NS = 'http://www.w3.org/2000/svg';
  const ballSrc = boot.querySelector('.bt-ball > g');
  const ballMarkup = ballSrc ? ballSrc.innerHTML : '';
  let stripes = '';
  for (let x = -1600; x < 1800; x += 140) stripes += `<rect x="${x}" y="${G}" width="70" height="90" fill="#F4EFE6" opacity=".025"/><rect x="${x + 68}" y="${G + 1}" width="3" height="5" fill="#F4EFE6" opacity=".18"/>`;

  boot.classList.add('intro');
  boot.innerHTML = `
<svg class="in-stage" viewBox="0 0 800 450" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
  <defs>
    <radialGradient id="inFlood" cx=".5" cy="0" r="1"><stop offset="0" stop-color="#F4EFE6" stop-opacity=".22"/><stop offset=".6" stop-color="#3B6CFF" stop-opacity=".05"/><stop offset="1" stop-color="#0A0E1A" stop-opacity="0"/></radialGradient>
    <linearGradient id="inPitch" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#111A2E"/><stop offset="1" stop-color="#05070C"/></linearGradient>
    <radialGradient id="inFlash" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#FFF8E6"/><stop offset=".35" stop-color="#E8B64C" stop-opacity=".6"/><stop offset="1" stop-color="#E8B64C" stop-opacity="0"/></radialGradient>
    <linearGradient id="inGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F5D58A"/><stop offset=".55" stop-color="#E8B64C"/><stop offset="1" stop-color="#9C7121"/></linearGradient>
    <linearGradient id="inSheen" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="120" y2="0"><stop offset="0" stop-color="#FFF8E6" stop-opacity="0"/><stop offset=".5" stop-color="#FFF8E6" stop-opacity=".9"/><stop offset="1" stop-color="#FFF8E6" stop-opacity="0"/></linearGradient>
    <filter id="inRimG" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="2.2" dy="-1.2" stdDeviation=".6" flood-color="#E8B64C" flood-opacity=".95"/></filter>
    <filter id="inRimC" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="-2.2" dy="-1.2" stdDeviation=".6" flood-color="#E5484D" flood-opacity=".95"/></filter>
    <filter id="inBlur"><feGaussianBlur stdDeviation="3"/></filter>
  </defs>
  <rect width="800" height="450" fill="#05070C"/>
  <g class="in-bg">
    <rect x="-200" y="0" width="1200" height="${G}" fill="url(#inFlood)"/>
    <path d="M150 0L320 ${G}H480L650 0Z" fill="#F4EFE6" opacity=".035"/>
    <g fill="#F4EFE6" opacity=".5"><circle cx="90" cy="40" r="2"/><circle cx="104" cy="40" r="2"/><circle cx="118" cy="40" r="2"/><circle cx="682" cy="40" r="2"/><circle cx="696" cy="40" r="2"/><circle cx="710" cy="40" r="2"/></g>
  </g>
  <g class="in-world">
    <rect x="-1600" y="${G}" width="3400" height="200" fill="url(#inPitch)"/>
    ${stripes}
    <rect x="-1600" y="${G - 0.5}" width="3400" height="1.5" fill="#F4EFE6" opacity=".35"/>
    <ellipse class="in-shadow" cx="0" cy="${G + 2}" rx="60" ry="5" fill="#000" opacity=".5" filter="url(#inBlur)"/>
    <g class="in-tacF" filter="url(#inRimC)"></g>
    <g class="in-tac" filter="url(#inRimC)"></g>
    <g class="in-run" filter="url(#inRimG)"></g>
    <g class="in-tacN" filter="url(#inRimC)"></g>
    <ellipse class="in-dust" cx="0" cy="${G - 2}" rx="40" ry="8" fill="#F4EFE6" opacity="0" filter="url(#inBlur)"/>
  </g>
  <circle class="in-flash" cx="0" cy="0" r="80" fill="url(#inFlash)" opacity="0"/>
  <g class="in-logo" opacity="0">
    <text class="in-word" x="282" y="250" fill="url(#inGold)">SEVENS</text>
    <text class="in-word in-sheen" x="282" y="250" fill="url(#inSheen)">SEVENS</text>
  </g>
  <g class="in-ball" filter="drop-shadow(0 6px 14px rgba(232,182,76,.35))"><g transform="translate(-50 -50)">${ballMarkup}</g></g>
</svg>
<div class="in-load"><i></i></div>`;

  const svg = boot.querySelector('svg');
  const q = (s) => svg.querySelector(s);
  const gBall = q('.in-ball'), gLogo = q('.in-logo'), flash = q('.in-flash'), dust = q('.in-dust'), bg = q('.in-bg');
  const world = q('.in-world'), shadow = q('.in-shadow'), sheenTxt = q('.in-sheen'), sheenGrad = q('#inSheen');
  const figs = [q('.in-run'), q('.in-tac'), q('.in-tacF'), q('.in-tacN')];
  const FAR = '#0B1222', NEAR = '#16213B', JERSEY_R = '#1B2A4D', JERSEY_T = '#3A1A26';

  // ---------- math ----------
  const lerp = (a, b, k) => a + (b - a) * k;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (k) => k * k * (3 - 2 * k);
  const sm = (a, b, t) => ease(clamp((t - a) / (b - a), 0, 1));
  const S = Math.sin, PI = Math.PI;
  // 2D affine matrices [a b c d e f] (SVG order)
  const mul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
  const Tm = (x, y) => [1, 0, 0, 1, x, y];
  const Rm = (deg) => { const r = deg * PI / 180, c = Math.cos(r), s = Math.sin(r); return [c, s, -s, c, 0, 0]; };
  const ap = (M, x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
  const mstr = (M) => `matrix(${M[0].toFixed(4)} ${M[1].toFixed(4)} ${M[2].toFixed(4)} ${M[3].toFixed(4)} ${M[4].toFixed(2)} ${M[5].toFixed(2)})`;
  // cubic Hermite track: keys [t, v, slope?]; missing slopes are finite differences (0 at the ends = ease in/out)
  function track(keys) {
    const n = keys.length;
    const m = keys.map((k, i) => k.length > 2 ? k[2] : (i === 0 || i === n - 1) ? 0 : (keys[i + 1][1] - keys[i - 1][1]) / (keys[i + 1][0] - keys[i - 1][0]));
    return (t) => {
      if (t <= keys[0][0]) return keys[0][1];
      if (t >= keys[n - 1][0]) return keys[n - 1][1];
      let i = 0; while (t > keys[i + 1][0]) i++;
      const [t0, p0] = keys[i], [t1, p1] = keys[i + 1], h = t1 - t0, u = (t - t0) / h, u2 = u * u, u3 = u2 * u;
      return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * h * m[i] + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * h * m[i + 1];
    };
  }
  const mix = (a, b, k) => { const o = {}; for (const key in a) o[key] = key in b ? lerp(a[key], b[key], k) : a[key]; return o; };

  // ---------- precomputed limb shapes (local frames, segment along +y) ----------
  function limb(ax, ay, bx, by, ra, rb) {
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L, f = (v) => v.toFixed(1);
    return `M${f(ax + nx * ra)} ${f(ay + ny * ra)}L${f(bx + nx * rb)} ${f(by + ny * rb)}A${rb} ${rb} 0 0 0 ${f(bx - nx * rb)} ${f(by - ny * rb)}L${f(ax - nx * ra)} ${f(ay - ny * ra)}A${ra} ${ra} 0 0 0 ${f(ax + nx * ra)} ${f(ay + ny * ra)}Z`;
  }
  const TORSO = (() => {   // broad chest, narrower waist, hip (0,0) → neck (0,-56), chest facing +x
    const pt = (t, s) => [s, -56 * t];
    const pts = [pt(-0.08, -14), pt(0.35, -12), pt(0.78, -19), pt(1.0, -12), pt(1.08, -4), pt(1.06, 9), pt(0.86, 17), pt(0.55, 15), pt(0.2, 12), pt(-0.08, 13)];
    let d = `M${pts[0][0]} ${pts[0][1].toFixed(1)}`;
    for (let i = 1; i <= pts.length; i++) { const a = pts[i - 1], b = pts[i % pts.length]; d += `Q${a[0]} ${a[1].toFixed(1)} ${((a[0] + b[0]) / 2).toFixed(1)} ${((a[1] + b[1]) / 2).toFixed(1)}`; }
    return d + 'Z';
  })();
  const SHAPE = {
    torso: TORSO,
    shorts: 'M-13 0a13 13 0 1 0 26 0a13 13 0 1 0 -26 0Z',
    head: limb(0, 0, 0, -8, 7.5, 6.5) + 'M-9.5 -15a9.5 11 0 1 0 19 0a9.5 11 0 1 0 -19 0Z',
    upper: limb(0, 0, 0, 29, 7.5, 6), fore: limb(0, 0, 0, 26, 5.8, 4.5),
    thigh: limb(0, 0, 0, 42, 10.5, 8), shin: limb(0, 0, 0, 40, 7.5, 4.5), boot: limb(-3, 2, 11, 5, 5.5, 4),
  };
  // contact probes for grounding: [part, x, y, radius]
  const PROBES = [['footN', 11, 5, 4], ['footN', -3, 2, 5.5], ['footF', 11, 5, 4], ['footF', -3, 2, 5.5], ['shinN', 0, 0, 8], ['shinF', 0, 0, 8],
    ['torso', 0, 0, 13], ['torso', 0, -30, 15], ['torso', 0, -50, 16], ['head', 0, -15, 11], ['foreN', 0, 26, 4.5], ['foreF', 0, 26, 4.5], ['foreN', 0, 0, 6], ['foreF', 0, 0, 6]];

  // a figure: paths created once; per frame only the transform matrices change
  function makeFigure(layers, jersey) {
    const el = {};
    const add = (g, name, shape, fill) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', SHAPE[shape]); p.setAttribute('fill', fill); g.appendChild(p); el[name] = p; };
    const [bodyG, farG, nearG] = layers;
    add(farG, 'upperF', 'upper', FAR); add(farG, 'foreF', 'fore', FAR);
    add(farG, 'thighF', 'thigh', FAR); add(farG, 'shinF', 'shin', FAR); add(farG, 'footF', 'boot', FAR);
    add(bodyG, 'thighN', 'thigh', NEAR); add(bodyG, 'shinN', 'shin', NEAR); add(bodyG, 'footN', 'boot', NEAR);
    add(bodyG, 'shorts', 'shorts', NEAR); add(bodyG, 'head', 'head', NEAR); add(bodyG, 'torso', 'torso', jersey);
    add(nearG, 'upperN', 'upper', NEAR); add(nearG, 'foreN', 'fore', NEAR);
    return el;
  }
  // forward kinematics. Angles in degrees, "forward" positive; limb angles are relative to the body's vertical.
  // p: {x, rot, lift, lean, head, tN, kN, fN, tF, kF, fF, uN, eN, uF, eF}; dir +1 faces right, -1 faces left.
  function pose(p, dir) {
    const B = mul([dir, 0, 0, 1, 0, 0], Rm(p.rot || 0));
    const M = {};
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
    let lo = -1e9;
    for (const [part, x, y, r] of PROBES) lo = Math.max(lo, ap(M[part], x, y)[1] + r);
    const T = Tm(p.x, G - lo - (p.lift || 0));
    for (const k in M) M[k] = mul(T, M[k]);
    return M;
  }
  function apply(el, M) { for (const k in el) el[k].setAttribute('transform', mstr(M[k])); }

  // smooth procedural gait: ph = leg phase (rad), A = stride amplitude
  function gait(ph, A) {
    const flex = (a) => { const c = 0.5 + 0.5 * Math.cos(a + 0.6); return c * c; };
    return {
      tN: 8 + 42 * A * S(ph), kN: 12 + 95 * A * flex(ph) + (1 - A) * 18, fN: -12 * A * S(ph),
      tF: 8 + 42 * A * S(ph + PI), kF: 12 + 95 * A * flex(ph + PI) + (1 - A) * 18, fF: -12 * A * S(ph + PI),
      uN: -35 * A * S(ph), eN: 90, uF: 35 * A * S(ph), eF: 90,
      lean: 14 + 1.5 * S(2 * ph), head: -4,
    };
  }

  // ---------- runner (faces right) ----------
  const VR = 330;                                      // sprint speed (px/s); 4 footfalls/s → leg phase 4π t
  const rX = track([[TC, 400, 165], [TC + 0.85, 468, 40], [TC + 1.2, 474, 0]]);
  const rRot = track([[TC, 0, 25], [TC + 0.3, 13], [TC + 0.58, 45], [TI, 84, 140], [TI + 0.09, 91, 0], [TI + 0.22, 86], [TI + 0.5, 88]]);
  const BOUND = { tN: 4, kN: 14, fN: 0, tF: -3, kF: 18, fF: 0 };
  function runner(t) {
    const ph = 4 * PI * Math.min(t, TC);
    let p = gait(ph, 1);
    const s2 = S(2 * ph);
    // ball in two hands, then tucked under the near arm (near arm leads, far arm follows)
    const c1 = sm(1.6, 2.05, t), c2 = sm(1.75, 2.25, t);
    p.uN = lerp(40 + 4 * s2, -8 + 3 * s2, c1); p.eN = lerp(62, 118, c1);
    p.uF = lerp(32 + 4 * s2, p.uF, c2); p.eF = lerp(70, 90, c2);
    p.x = t < TC ? 400 - VR * (TC - t) : rX(t);
    p.rot = 0;
    if (t > TC) {
      p = mix(p, BOUND, sm(TC, TC + 0.16, t));         // legs bound by the wrap
      p.rot = rRot(t);
      p.lean += 12 * sm(TC, TC + 0.3, t) - 14 * sm(TI, TI + 0.2, t);    // upper body keeps travelling, then flattens
      p.head = lerp(-4, -28, sm(TC, TC + 0.4, t)) + 18 * sm(TI, TI + 0.15, t);
      const br = sm(TC + 0.1, TC + 0.55, t);           // far arm reaches out to break the fall
      p.uF = lerp(p.uF, 75, br); p.eF = lerp(p.eF, 12, br);
      const fl = sm(TI - 0.02, TI + 0.18, t);          // ball knocked loose: near arm flings open
      p.uN = lerp(p.uN, 88, fl); p.eN = lerp(p.eN, 22, fl);
    }
    return p;
  }

  // ---------- tackler (faces left) ----------
  const tX = track([[2.65, 555, -260], [3.05, 513, -70], [TC, 488, -150], [3.65, 480, -10], [4.2, 492, 40], [4.6, 495, 0]]);
  const tRot = track([[3.6, 0], [3.95, 9, 40], [4.2, 22, 10], [4.45, 26], [4.8, 23]]);
  const DRIVE = { lean: 66, head: -46, tN: 62, kN: 78, fN: 10, tF: -32, kF: 14, fF: 22, uN: 85, eN: 15, uF: 90, eF: 22 };
  const PRONE = { lean: 68, head: -62, tN: -64, kN: 22, fN: 30, tF: -58, kF: 30, fF: 30 };
  function tackler(t) {
    const ph = t < 2.65 ? 4 * PI * t + 1.3 : 4 * PI * 2.65 + 1.3 + 7 * PI * (t - 2.65);     // chop steps at 7/s
    let p = gait(ph, lerp(1, 0.35, sm(2.5, 2.8, t)));
    const rd = sm(2.6, 2.9, t);                        // arms up, ready to tackle
    p.uN = lerp(p.uN, 35, rd); p.eN = lerp(p.eN, 75, rd); p.uF = lerp(p.uF, 30, rd); p.eF = lerp(p.eF, 80, rd);
    const sk = sm(2.65, 3.05, t);                      // sink the hips, eyes on the target
    p.lean += 18 * sk; p.tN += 30 * sk; p.tF += 30 * sk; p.kN += 50 * sk; p.kF += 50 * sk; p.head -= 14 * sk;
    p = mix(p, DRIVE, sm(3.02, TC, t));               // drive in low, rear leg pushing
    if (t > TC) {
      const ld = (1 - sm(3.55, 3.8, t)) * sm(TC, TC + 0.05, t), w = 7 * PI * (t - TC);   // leg drive
      p.tN += 14 * ld * S(w); p.tF -= 14 * ld * S(w); p.kN += 10 * ld * S(w + 1); p.kF += 10 * ld * S(w + 1 + PI);
      const wN = sm(TC, TC + 0.14, t), wF = sm(TC + 0.04, TC + 0.2, t);                     // arms close round the legs
      p.uN = lerp(p.uN, 72, wN); p.eN = lerp(p.eN, 112, wN); p.uF = lerp(p.uF, 80, wF); p.eF = lerp(p.eF, 116, wF);
      p = mix(p, PRONE, sm(3.6, 4.25, t));             // to ground with him, then a little roll
    }
    p.x = t < 2.65 ? 555 + 260 * (2.65 - t) : tX(t);
    p.rot = tRot(t);
    return p;
  }

  // ---------- figures, camera ----------
  const RUN = makeFigure([figs[0], figs[0], figs[0]], JERSEY_R);
  const TAC = makeFigure([figs[1], figs[2], figs[3]], JERSEY_T);
  for (const k of ['footF', 'shinF', 'thighF', 'foreF', 'upperF']) figs[0].insertBefore(RUN[k], figs[0].firstChild);   // runner's far limbs behind
  function camera(t) {
    const follow = 400 - VR * Math.max(0, TC - t) - 160;
    let cx = lerp(-552, follow, sm(0.75, 1.4, t));
    cx = lerp(cx, 40, sm(1.9, 3.2, t));
    const z = lerp(0.9, 1, sm(0.3, 2.6, t)) + 0.08 * sm(3.0, 3.6, t) - 0.08 * sm(4.6, 5.6, t);
    const a = t - TC, b = t - TI;
    const sx = a > 0 ? 6 * Math.exp(-a * 9) * S(a * 70) : 0, sy = (a > 0 ? 4 * Math.exp(-a * 9) * S(a * 83 + 1) : 0) + (b > 0 ? 3.5 * Math.exp(-b * 10) * S(b * 75) : 0);
    return { M: mul(Tm(400 + sx, G + sy), mul([z, 0, 0, z, 0, 0], Tm(-400 - cx, -G))), z, cx };
  }
  // ball physics after the spill (world space): knocked forward/up, one bounce
  const GR = 900, BG = G - 9;
  let spill = null;
  function ballWorld(t) {
    if (!spill) {
      const M = pose(runner(TI), 1), h = ap(M.foreN, 0, 26);
      const y0 = Math.min(h[1], BG), vx = 170, vy = -300, tb = (-vy + Math.sqrt(vy * vy + 2 * GR * (BG - y0))) / GR;
      spill = { x0: h[0], y0, vx, vy, tb, xb: h[0] + vx * tb, vy2: -0.45 * (vy + GR * tb), vx2: 0.6 * vx };
    }
    const s = spill, u = t - TI;
    if (u < s.tb) return [s.x0 + s.vx * u, s.y0 + s.vy * u + 0.5 * GR * u * u, -20 + 540 * u];
    const v = u - s.tb, y = Math.min(BG, BG + s.vy2 * v + 0.5 * GR * v * v);
    return [s.xb + s.vx2 * v, y, -20 + 540 * s.tb - 300 * v];
  }

  // ---------- timeline ----------
  let t0 = performance.now(), frozen = null, finished = false, revealed = false, waiting = null, skipped = false;
  function frame(t) {
    const cam = camera(t), C = cam.M, z = cam.z;
    world.setAttribute('transform', mstr(C));
    bg.setAttribute('transform', `translate(${(-cam.cx * 0.12).toFixed(1)} 0)`);
    bg.style.opacity = (0.3 + 0.7 * sm(0, 0.9, t)).toFixed(3);
    world.style.opacity = (sm(0, 0.6, t) * (1 - 0.75 * sm(5.0, 5.8, t))).toFixed(3);
    const figOp = (1 - sm(5.0, 5.7, t)).toFixed(3);
    for (const g of figs) g.style.opacity = figOp;
    shadow.style.opacity = figOp;
    const MR = pose(runner(t), 1), MT = pose(tackler(t), -1);
    apply(RUN, MR); apply(TAC, MT);
    shadow.setAttribute('cx', ((MR.torso[4] + MT.torso[4]) / 2).toFixed(1));
    shadow.setAttribute('rx', (60 + Math.abs(MT.torso[4] - MR.torso[4]) * 0.6).toFixed(1));
    // contact burst at the thigh
    const fk = t - TC, cp = ap(C, 405, 300);
    flash.setAttribute('cx', cp[0].toFixed(1)); flash.setAttribute('cy', cp[1].toFixed(1));
    flash.setAttribute('opacity', fk < 0 ? 0 : Math.max(0, 0.55 * (fk < 0.05 ? fk / 0.05 : 1 - (fk - 0.05) / 0.4)).toFixed(3));
    flash.setAttribute('r', (50 + Math.max(0, fk) * 160).toFixed(0));
    // ground-impact dust
    const dk = t - TI;
    dust.setAttribute('cx', (MR.torso[4] + 20).toFixed(1));
    dust.setAttribute('opacity', dk < 0 ? 0 : (0.22 * Math.max(0, 1 - dk / 0.6)).toFixed(3));
    dust.setAttribute('rx', (30 + Math.max(0, dk) * 120).toFixed(1));
    // ball: two hands → tucked → spills on the ground impact, bounces → rises into the lockup
    let bx, by, sc, rot, bo = 1;
    if (t < TI) {
      const hn = ap(MR.foreN, 0, 26), hf = ap(MR.foreF, 0, 26), k = sm(1.6, 2.05, t);
      [bx, by] = ap(C, lerp((hn[0] + hf[0]) / 2 + 6, hn[0] + 3, k), lerp((hn[1] + hf[1]) / 2 - 4, hn[1] - 5, k));
      sc = 0.3 * z; rot = -20 + 4 * S(8 * PI * t); bo = sm(0.3, 0.6, t);
    } else {
      const b = ballWorld(t), s = ap(C, b[0], b[1]), k = sm(4.85, 5.7, t);
      bx = lerp(s[0], 215, k); by = lerp(s[1], 225, k) - 70 * S(PI * k); sc = lerp(0.3 * z, 1.2, k); rot = lerp(b[2], 720, k);
    }
    const settle = 1 + 0.06 * S(PI * clamp((t - 5.7) / 0.35, 0, 1));
    gBall.setAttribute('transform', `translate(${bx.toFixed(1)} ${by.toFixed(1)}) rotate(${rot.toFixed(1)}) scale(${(sc * settle).toFixed(3)})`);
    gBall.setAttribute('opacity', bo.toFixed(2));
    // lockup: wordmark slides in, locks, sheen
    const lk = sm(5.45, 5.95, t);
    gLogo.setAttribute('opacity', lk.toFixed(3));
    gLogo.setAttribute('transform', `translate(${((1 - lk) * 40).toFixed(1)} 0) scale(${settle.toFixed(3)})`);
    gLogo.style.transformOrigin = '215px 225px';
    sheenAt(t < 5.95 ? -1 : clamp((t - 5.95) / 0.7, 0, 1));
  }
  function sheenAt(k) {  // k 0..1 sweeps the highlight across the word (k<0 hides it)
    sheenTxt.style.opacity = k < 0 || k >= 1 ? 0 : 1;
    const x = lerp(300, 720, k);
    sheenGrad.setAttribute('x1', x - 70); sheenGrad.setAttribute('x2', x + 70);
  }
  function tick(now) {
    if (frozen !== null || revealed) return;
    const t = skipped ? END : (now - t0) / 1000;
    if (t < END) { frame(t); requestAnimationFrame(tick); return; }
    frame(END);
    if (!finished) { finished = true; if (waiting) return reveal(); boot.classList.add('holding'); }
    // idle hold: light sweep every 2.2 s while loading finishes
    const ik = (((now - t0) / 1000 - END) % 2.2) / 1.1;
    sheenAt(ik <= 1 ? ik : -1);
    requestAnimationFrame(tick);
  }
  function reveal() {
    off(); revealed = true;
    const cb = waiting; waiting = null; if (cb) cb();
  }
  const skip = (e) => { if (e && e.type === 'keydown' && (e.metaKey || e.ctrlKey || e.altKey || /^(Shift|Meta|Control|Alt|CapsLock)$/.test(e.key))) return; if (!skipped) { skipped = true; if (frozen === null) requestAnimationFrame(tick); } };
  function off() { removeEventListener('keydown', skip, true); boot.removeEventListener('pointerdown', skip); }
  addEventListener('keydown', skip, true);
  boot.addEventListener('pointerdown', skip);
  requestAnimationFrame(tick);

  R.Intro = {
    // ui.js calls this once loading is done; cb runs when the intro has played (or been skipped)
    ready(cb) { waiting = cb; if (finished && frozen === null) reveal(); },
    seek(sec) { frozen = sec; frame(Math.min(sec, END)); },
    resume() { frozen = null; t0 = performance.now() - END * 1000; requestAnimationFrame(tick); },
    get done() { return finished; },
  };
})();
