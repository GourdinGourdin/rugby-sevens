// Boot intro: a one-shot ~4.3 s SVG tackle cinematic on #boot (runner sprints in, tackler drives low into the
// thighs, impact flash, ball squirts up in slow motion and becomes the SEVENS lockup with a gold sheen).
// Bodies are filled, tapered silhouettes posed procedurally per frame (navy with a gold / crimson rim light).
// Loaded synchronously right after #boot so it starts before the heavy deferred scripts; time-based, so it never
// runs longer than its length. ui.js calls Rugby.Intro.ready(cb) when loading is done: cb fires once the intro has
// finished (or been skipped). If loading outlasts the intro, the final frame idles with a light sweep + thin line.
// Debug: Rugby.Intro.seek(sec) freezes the playhead at a time.
(function () {
  'use strict';
  const R = (globalThis.Rugby = globalThis.Rugby || {});
  const boot = document.getElementById('boot');
  if (!boot) return;
  const END = 4.3, IMP = 1.5, NS = 'http://www.w3.org/2000/svg';
  const ballSrc = boot.querySelector('.bt-ball > g');
  const ballMarkup = ballSrc ? ballSrc.innerHTML : '';

  boot.classList.add('intro');
  boot.innerHTML = `
<svg class="in-stage" viewBox="0 0 800 450" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
  <defs>
    <radialGradient id="inFlood" cx=".5" cy="0" r="1"><stop offset="0" stop-color="#F4EFE6" stop-opacity=".22"/><stop offset=".6" stop-color="#3B6CFF" stop-opacity=".05"/><stop offset="1" stop-color="#0A0E1A" stop-opacity="0"/></radialGradient>
    <linearGradient id="inPitch" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#111A2E"/><stop offset="1" stop-color="#05070C"/></linearGradient>
    <linearGradient id="inLine" x1="0" x2="1"><stop offset="0" stop-color="#F4EFE6" stop-opacity="0"/><stop offset=".5" stop-color="#F4EFE6" stop-opacity=".55"/><stop offset="1" stop-color="#F4EFE6" stop-opacity="0"/></linearGradient>
    <radialGradient id="inFlash" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#FFF8E6"/><stop offset=".35" stop-color="#E8B64C" stop-opacity=".6"/><stop offset="1" stop-color="#E8B64C" stop-opacity="0"/></radialGradient>
    <linearGradient id="inGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F5D58A"/><stop offset=".55" stop-color="#E8B64C"/><stop offset="1" stop-color="#9C7121"/></linearGradient>
    <linearGradient id="inSheen" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="120" y2="0"><stop offset="0" stop-color="#FFF8E6" stop-opacity="0"/><stop offset=".5" stop-color="#FFF8E6" stop-opacity=".9"/><stop offset="1" stop-color="#FFF8E6" stop-opacity="0"/></linearGradient>
    <filter id="inRimG" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="2.2" dy="-1.2" stdDeviation=".6" flood-color="#E8B64C" flood-opacity=".95"/></filter>
    <filter id="inRimC" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="-2.2" dy="-1.2" stdDeviation=".6" flood-color="#E5484D" flood-opacity=".95"/></filter>
    <filter id="inBlur"><feGaussianBlur stdDeviation="3"/></filter>
  </defs>
  <rect width="800" height="450" fill="#05070C"/>
  <g class="in-world">
    <rect y="0" width="800" height="360" fill="url(#inFlood)"/>
    <path d="M150 0L320 360H480L650 0Z" fill="#F4EFE6" opacity=".035"/>
    <rect y="360" width="800" height="90" fill="url(#inPitch)"/>
    <rect x="0" y="359.5" width="800" height="1.5" fill="url(#inLine)"/>
    <g fill="#F4EFE6" opacity=".5"><circle cx="90" cy="40" r="2"/><circle cx="104" cy="40" r="2"/><circle cx="118" cy="40" r="2"/><circle cx="682" cy="40" r="2"/><circle cx="696" cy="40" r="2"/><circle cx="710" cy="40" r="2"/></g>
    <ellipse class="in-shadow" cx="0" cy="362" rx="60" ry="5" fill="#000" opacity=".5" filter="url(#inBlur)"/>
    <g class="in-tac" filter="url(#inRimC)"></g>
    <g class="in-run" filter="url(#inRimG)"></g>
  </g>
  <circle class="in-flash" cx="0" cy="0" r="160" fill="url(#inFlash)" opacity="0"/>
  <g class="in-logo" opacity="0">
    <text class="in-word" x="282" y="250" fill="url(#inGold)">SEVENS</text>
    <text class="in-word in-sheen" x="282" y="250" fill="url(#inSheen)">SEVENS</text>
  </g>
  <g class="in-ball" filter="drop-shadow(0 6px 14px rgba(232,182,76,.35))"><g transform="translate(-50 -50)">${ballMarkup}</g></g>
</svg>
<div class="in-load"><i></i></div>`;

  const svg = boot.querySelector('svg');
  const q = (s) => svg.querySelector(s);
  const gRun = q('.in-run'), gTac = q('.in-tac'), gBall = q('.in-ball'), gLogo = q('.in-logo'), flash = q('.in-flash');
  const world = q('.in-world'), shadow = q('.in-shadow'), sheenTxt = q('.in-sheen'), sheenGrad = q('#inSheen');
  const FAR = '#0B1222', NEAR = '#16213B', JERSEY_R = '#1B2A4D', JERSEY_T = '#3A1A26';

  // ---------- geometry ----------
  const P = (x, y) => ({ x, y });
  const add = (a, ang, len) => P(a.x + Math.sin(ang) * len, a.y + Math.cos(ang) * len);   // ang 0 = down, + = forward
  const lerp = (a, b, k) => a + (b - a) * k;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (k) => k * k * (3 - 2 * k);
  // tapered capsule from a (radius ra) to b (radius rb)
  function limb(a, b, ra, rb) {
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
    const f = (v) => v.toFixed(1);
    return `M${f(a.x + nx * ra)} ${f(a.y + ny * ra)}L${f(b.x + nx * rb)} ${f(b.y + ny * rb)}A${rb} ${rb} 0 0 0 ${f(b.x - nx * rb)} ${f(b.y - ny * rb)}L${f(a.x - nx * ra)} ${f(a.y - ny * ra)}A${ra} ${ra} 0 0 0 ${f(a.x + nx * ra)} ${f(a.y + ny * ra)}Z`;
  }
  // torso: broad chest, narrower waist, built along the spine hip→neck
  function torso(hip, neck, fwd) {
    const dx = neck.x - hip.x, dy = neck.y - hip.y, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L, nx = -uy * fwd, ny = ux * fwd;
    const pt = (t, s) => P(hip.x + dx * t + nx * s, hip.y + dy * t + ny * s);
    const pts = [pt(-0.08, -14), pt(0.35, -12), pt(0.78, -19), pt(1.0, -12), pt(1.08, -4), pt(1.06, 9), pt(0.86, 17), pt(0.55, 15), pt(0.2, 12), pt(-0.08, 13)];
    let d = `M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 1; i <= pts.length; i++) { const a = pts[i - 1], b = pts[i % pts.length]; d += `Q${a.x.toFixed(1)} ${a.y.toFixed(1)} ${((a.x + b.x) / 2).toFixed(1)} ${((a.y + b.y) / 2).toFixed(1)}`; }
    return d + 'Z';
  }
  function boot_(ankle, dir) { // boot: heel + toe
    return limb(P(ankle.x - 3 * dir, ankle.y + 2), P(ankle.x + 11 * dir, ankle.y + 5), 5.5, 4);
  }

  // pose: a set of angles; build joints facing dir (+1 right, -1 left), feet planted at ground y=0 locally
  // {lean, legs:[[thigh, knee],[thigh, knee]], arms:[[upper, fore],[upper, fore]], head}
  function joints(p) {
    const hip = P(0, 0);
    const neck = add(hip, Math.PI - p.lean, 56);          // spine points up, leaning forward
    const head = add(neck, Math.PI - p.lean - (p.head || 0), 15);
    const sh = add(neck, p.lean, 5);
    const legs = p.legs.map(([t, k]) => { const kn = add(hip, t, 42); const an = add(kn, t - k, 40); return { kn, an }; });
    const arms = p.arms.map(([u, f]) => { const el = add(sh, u, 29); const ha = add(el, u + f, 26); return { el, ha }; });
    let lo = -1e9; legs.forEach((l) => { lo = Math.max(lo, l.an.y + 8); });
    const off = p.ground === false ? 0 : -lo;
    return { hip, neck, head, sh, legs, arms, off };
  }
  function figure(g, p, x, y, dir, jersey, extra) {
    const j = joints(p), sx = dir;
    const T = (v) => P(v.x * sx, v.y);
    const far = [], near = [];
    const leg = (l, out) => { out.push(limb(T(j.hip), T(l.kn), 10.5, 8)); out.push(limb(T(l.kn), T(l.an), 7.5, 4.5)); out.push(boot_(T(l.an), sx)); };
    const arm = (a, out) => { out.push(limb(T(j.sh), T(a.el), 7.5, 6)); out.push(limb(T(a.el), T(a.ha), 5.8, 4.5)); };
    leg(j.legs[1], far); arm(j.arms[1], far);
    leg(j.legs[0], near);
    const body = torso(T(j.hip), T(j.neck), sx);
    const hd = T(j.head), nk = T(j.neck);
    const neckL = limb(nk, P((nk.x + hd.x) / 2, (nk.y + hd.y) / 2), 7.5, 6.5);
    const hp = T(j.hip), shorts = `M${hp.x - 13} ${hp.y}a13 13 0 1 0 26 0a13 13 0 1 0 -26 0Z`;
    const nearArm = []; arm(j.arms[0], nearArm);
    g.setAttribute('transform', `translate(${x.toFixed(1)} ${(y + j.off).toFixed(1)})${extra || ''}`);
    g.innerHTML =
      `<path d="${far.join('')}" fill="${FAR}"/>` +
      `<path d="${near.join('')}" fill="${NEAR}"/>` +
      `<path d="${shorts}" fill="${NEAR}"/>` +
      `<path d="${neckL}" fill="${NEAR}"/><ellipse cx="${hd.x.toFixed(1)}" cy="${hd.y.toFixed(1)}" rx="9.5" ry="11" fill="${NEAR}"/>` +
      `<path d="${body}" fill="${jersey}"/>` +
      `<path d="${nearArm.join('')}" fill="${NEAR}"/>`;
    return { j, T, x, y: y + j.off };
  }
  const runPose = (ph, lean) => ({
    lean,
    legs: [[0.75 * Math.sin(ph) + 0.1, 0.35 + 0.95 * (0.5 + 0.5 * Math.cos(ph + 0.9))], [0.75 * Math.sin(ph + Math.PI) + 0.1, 0.35 + 0.95 * (0.5 + 0.5 * Math.cos(ph + Math.PI + 0.9))]],
    arms: [[-0.7 * Math.sin(ph), 1.5], [-0.7 * Math.sin(ph + Math.PI), 1.5]],
  });
  const mixPose = (a, b, k) => ({
    lean: lerp(a.lean, b.lean, k), head: lerp(a.head || 0, b.head || 0, k),
    legs: a.legs.map((l, i) => [lerp(l[0], b.legs[i][0], k), lerp(l[1], b.legs[i][1], k)]),
    arms: a.arms.map((l, i) => [lerp(l[0], b.arms[i][0], k), lerp(l[1], b.arms[i][1], k)]),
  });
  const DIVE = { lean: 1.35, head: -0.5, legs: [[-0.75, 0.25], [-0.95, 0.45]], arms: [[2.6, 0.15], [2.4, 0.3]] };
  const WRAP = { lean: 1.45, head: -0.6, legs: [[-1.1, 0.2], [-1.25, 0.35]], arms: [[2.2, 1.2], [2.0, 1.3]] };

  // ---------- timeline ----------
  let t0 = performance.now(), frozen = null, finished = false, revealed = false, waiting = null, skipped = false;
  function frame(t) {
    const fade = clamp(t / 0.5, 0, 1);
    world.style.opacity = (fade * (1 - 0.75 * ease(clamp((t - 2.4) / 0.8, 0, 1)))).toFixed(3);
    // slow-motion warp after the impact
    const s = t < IMP ? t : IMP + (t - IMP) * 0.32;
    // runner: sprint from the left, ball cradled; flipped over the tackle after impact
    const rx = s < IMP ? lerp(-90, 380, clamp((s - 0.15) / (IMP - 0.15), 0, 1)) : 380 + (s - IMP) * 70;
    const ph = s * 15.5;
    let rp = runPose(ph, 0.32); rp.arms[0] = [0.35, 2.15];
    let rExtra = '';
    if (s >= IMP) {
      const k = ease(clamp((s - IMP) / 0.35, 0, 1));
      rp = mixPose(rp, { lean: 0.6, head: 0.4, legs: [[0.1, 0.4], [-0.2, 0.6]], arms: [[1.4, 0.6], [2.4, 0.4]] }, k);
      rExtra = ` rotate(${(k * 62).toFixed(1)} 0 -10)`;
    }
    const figOp = (1 - ease(clamp((t - 2.3) / 0.7, 0, 1))).toFixed(3); gRun.style.opacity = gTac.style.opacity = shadow.style.opacity = figOp;
    const run = figure(gRun, rp, rx, 360, 1, JERSEY_R, rExtra);
    // tackler: enters from the right, drops and drives low into the thighs
    let tx, tp;
    if (s < 1.15) { tx = lerp(900, 520, clamp((s - 0.45) / 0.7, 0, 1)); tp = runPose(s * 15 + 1, 0.45); }
    else if (s < IMP) { const k = ease((s - 1.15) / (IMP - 1.15)); tx = lerp(520, 432, k); tp = mixPose(runPose(s * 15 + 1, 0.45), DIVE, k); }
    else { const k = ease(clamp((s - IMP) / 0.3, 0, 1)); tx = 432 - (s - IMP) * 50; tp = mixPose(DIVE, WRAP, k); }
    figure(gTac, tp, tx, 360, -1, JERSEY_T, s > 1.3 ? ` rotate(${(-lerp(0, 8, clamp((s - 1.3) / 0.3, 0, 1))).toFixed(1)} 0 0)` : '');
    shadow.setAttribute('cx', ((rx + tx) / 2).toFixed(1)); shadow.setAttribute('rx', (80 + Math.abs(tx - rx) * 0.3).toFixed(1));
    // flash
    const fk = t - IMP;
    flash.setAttribute('cx', 410); flash.setAttribute('cy', 300);
    flash.setAttribute('opacity', fk < 0 ? 0 : Math.max(0, (fk < 0.06 ? fk / 0.06 : 1 - (fk - 0.06) / 0.45)).toFixed(3));
    flash.setAttribute('r', (120 + Math.max(0, fk) * 260).toFixed(0));
    // ball: in the near hand → squirts up, spinning slowly → flies to the lockup slot
    let bx, by, sc, rot, bo = 1;
    if (t < IMP) {
      const a = run.j.arms[0].ha, h = run.T(a); bx = run.x + h.x + 4; by = run.y + h.y - 6; sc = 0.3; rot = -20;
      bo = clamp((t - 0.2) / 0.3, 0, 1);
    } else if (t < 2.65) {
      const k = (t - IMP) / (2.65 - IMP);
      bx = lerp(418, 400, k); by = 300 - 150 * Math.sin(k * Math.PI * 0.62); sc = lerp(0.3, 0.75, k); rot = -20 + k * 280;
    } else {
      const k = ease(clamp((t - 2.65) / 0.6, 0, 1));
      bx = lerp(400, 215, k); by = lerp(300 - 150 * Math.sin(Math.PI * 0.62), 225, k); sc = lerp(0.75, 1.2, k); rot = 260 + k * 100;
    }
    const settle = t > 3.25 ? 1 + 0.06 * Math.sin(clamp((t - 3.25) / 0.35, 0, 1) * Math.PI) : 1;
    gBall.setAttribute('transform', `translate(${bx.toFixed(1)} ${by.toFixed(1)}) rotate(${rot.toFixed(1)}) scale(${(sc * settle).toFixed(3)})`);
    gBall.setAttribute('opacity', bo.toFixed(2));
    // lockup: wordmark slides in, locks, sheen
    const lk = ease(clamp((t - 3.0) / 0.45, 0, 1));
    gLogo.setAttribute('opacity', lk.toFixed(3));
    gLogo.setAttribute('transform', `translate(${((1 - lk) * 40).toFixed(1)} 0) scale(${settle.toFixed(3)})`);
    gLogo.style.transformOrigin = '215px 225px';
    sheenAt(t < 3.45 ? -1 : clamp((t - 3.45) / 0.7, 0, 1));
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
  const skip = () => { if (!skipped) { skipped = true; if (frozen === null) requestAnimationFrame(tick); } };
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
