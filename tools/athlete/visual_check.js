// Visual QA gate for the athlete characters (the anti-"pixel monster" regression harness).
//
// Renders fixed, deterministic athlete scenes and one match frame in a real browser, then scores
// them for the two failure modes that ruined the 2026-10-27 AAA rebuild:
//   - texture corruption: isolated hue-outlier pixels (a wrong-colour speck amid a coherent area —
//     the mask bake wrote ~2300 of them and every player rendered as a glitchy pixel monster);
//   - runaway per-pixel noise: high-frequency energy, tracked so the skin/detail shaders stay
//     believable at broadcast distance instead of dissolving into shimmer.
//
// Usage: node tools/athlete/visual_check.js [--save DIR] [--swift] [--thresholds-only]
//   --swift        software GL (CI / no window); default is the real GPU in a headed browser
//   --save DIR     also writes the rendered PNGs there for eyeballing
// Exit code 1 if any scene exceeds its threshold.
//
// Re-baselining: when a deliberate art change moves a number, run with --save, look at the frames,
// then update THRESHOLDS with headroom (fail levels are ~1.5-2x the good baseline, not the baseline).
'use strict';
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const { chromium } = require(path.join(__dirname, '..', '..', 'node_modules', 'playwright'));

const THRESHOLDS = {
  // baselines re-tightened after the wave-1 skin rework (2026-10-27): studio 3-look outliers
  // ~1650 px summed and HF ~5.0 (remaining HF is real mesh edges, not shader noise); match
  // close-up band outliers ~1.3%. Fail levels hold ~1.4x headroom — tighten further as the
  // art improves, loosen only after eyeballing the saved frames.
  studioOutliers: 2000,     // isolated hue-outlier pixels summed over the 3-look scene
  studioHF: 6.0,             // mean |Laplacian| luma over the character band (noise trend)
  matchOutliersPct: 1.9,    // isolated hue-outlier fraction of the close-up player band, %
};;

// ---------- metrics (PNG decode + scoring, self-contained) ----------
function decodePng(buf) {
  let off = 8, w = 0, h = 0, idat = [], ct = 0;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (ct !== 6 && ct !== 2) throw new Error('unsupported PNG colour type ' + ct);
  const ch = ct === 6 ? 4 : 3, stride = w * ch;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const px = Buffer.alloc(w * h * ch);
  let pos = 0;
  for (let y = 0; y < h; y++) {
    const filter = raw[pos++];
    const line = raw.subarray(pos, pos + stride); pos += stride;
    const prev = (y - 1) * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? px[y * stride + x - ch] : 0;
      const b = y > 0 ? px[prev + x] : 0;
      const c = x >= ch && y > 0 ? px[prev + x - ch] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc) ? b : c; }
      px[y * stride + x] = v & 255;
    }
  }
  return { w, h, ch, px };
}
function hueClass(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d < 26) return mx > 190 ? 1 : mx > 100 ? 2 : mx > 40 ? 3 : 4;
  let hue = 0;
  if (mx === r) hue = ((g - b) / d) % 6; else if (mx === g) hue = (b - r) / d + 2; else hue = (r - g) / d + 4;
  return 10 + Math.floor((((hue * 60) + 360) % 360) / 30);
}
function score(buf, band) {
  const { w, h, ch, px } = decodePng(buf);
  const cls = Buffer.alloc(w * h);
  for (let i = 0; i < w * h; i++) cls[i] = hueClass(px[i * ch], px[i * ch + 1], px[i * ch + 2]);
  const x0 = Math.floor(w * (band ? band[0] : 0.15)), x1 = Math.floor(w * (band ? band[1] : 0.85));
  const y0 = Math.floor(h * (band ? band[2] : 0.15)), y1 = Math.floor(h * (band ? band[3] : 0.85));
  let outliers = 0, checked = 0;
  for (let y = y0 + 1; y < y1 - 1; y++) for (let x = x0 + 1; x < x1 - 1; x++) {
    const c = cls[y * w + x];
    const n = [cls[y * w + x - 1], cls[y * w + x + 1], cls[(y - 1) * w + x], cls[(y + 1) * w + x]];
    checked++;
    if (n.every((q) => q !== c) && n.some((q) => Math.abs((q % 10) - (c % 10)) >= 2 || Math.abs(q - c) > 6)) outliers++;
  }
  const lum = (x, y) => { const i = (y * w + x) * ch; return 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]; };
  let hf = 0, n = 0;
  for (let y = y0 + 1; y < y1 - 1; y++) for (let x = x0 + 1; x < x1 - 1; x++) {
    hf += Math.abs(4 * lum(x, y) - lum(x - 1, y) - lum(x + 1, y) - lum(x, y - 1) - lum(x, y + 1)); n++;
  }
  return { outliers, checked, hf: hf / Math.max(1, n) };
}

// ---------- scenes (in-page, deterministic) ----------
const STUDIO = `(look) => {
  document.body.innerHTML = '';
  const R = window.Rugby;
  return R.Athlete.ready().then(() => {
    const rig = R.Athlete.create();
    rig.setLook(R.Athlete.lookFor(look));
    rig.setKit({ shorts: '#111111', socks: '#c8102e', stripe: '#ffffff', boot: '#16161a', sole: '#f2f2f2', cap: '#E5484D' });
    const c = rig.shirtCanvas.getContext('2d');
    c.fillStyle = '#c8102e'; c.fillRect(0, 0, 512, 512); c.fillStyle = '#ffffff';
    c.font = '160px Impact'; c.textAlign = 'center'; c.fillText('8', 384, 300);
    rig.shirtTex.needsUpdate = true;
    rig.locomote(0, 1); for (let k = 0; k < 6; k++) rig.update(0.05);
    const s = new THREE.Scene(); s.background = new THREE.Color(0x8090a0);
    s.add(new THREE.HemisphereLight(0xcfe0ff, 0x3a3020, 1.0));
    const key = new THREE.DirectionalLight(0xfff0dc, 2.2); key.position.set(1.5, 3, 2.5); s.add(key);
    const rim = new THREE.DirectionalLight(0x9fc0ff, 1.0); rim.position.set(-2, 2.5, -3); s.add(rim);
    s.add(rig.group);
    const r2 = new THREE.WebGLRenderer({ antialias: true });
    r2.setSize(460, 560); r2.outputEncoding = THREE.sRGBEncoding; r2.toneMapping = THREE.ACESFilmicToneMapping;
    document.body.appendChild(r2.domElement);
    const cam = new THREE.PerspectiveCamera(30, 460 / 560, 0.02, 50);
    cam.position.set(0.15, 1.05, 2.3); cam.lookAt(0, 1.0, 0);
    rig.group.rotation.y = 0.3;
    r2.render(s, cam);
  });
}`;

async function run() {
  const swift = process.argv.includes('--swift');
  const saveDirIdx = process.argv.indexOf('--save');
  const saveDir = saveDirIdx > 0 ? process.argv[argvSave(saveDirIdx)] : null;
  function argvSave(i) { return i + 1; }
  const url = (() => {
    try { return new URL('tools/lab/athlete.html?n=1', process.env.VC_BASE || 'http://localhost:8765/').href; }
    catch (e) { return 'http://localhost:8765/tools/lab/athlete.html?n=1'; }
  })();
  const browser = await chromium.launch(swift
    ? { args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox'] }
    : { headless: false, args: ['--window-position=32000,32000'] });
  const results = [];
  const looks = [
    ['dupont', { name: 'Antoine Dupont', nat: 'FRA', pos: 'SH' }],
    ['radradra', { name: 'Semi Radradra', nat: 'FIJ', pos: 'CE' }],
    ['atonio', { name: 'Uini Atonio', nat: 'FRA', pos: 'PR' }],
  ];
  let studioOutliers = 0, studioHF = 0;
  for (const [id, look] of looks) {
    const page = await browser.newPage({ viewport: { width: 460, height: 560 } });
    page.on('pageerror', (e) => { console.error('[pageerror]', e.message.slice(0, 300)); process.exitCode = 1; });
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForTimeout(3500);
    await page.evaluate(eval(STUDIO), look);
    await page.waitForTimeout(800);
    const shot = await page.screenshot();
    if (saveDir) fs.writeFileSync(path.join(saveDir, 'studio-' + id + '.png'), shot);
    const s = score(shot);
    studioOutliers += s.outliers; studioHF = Math.max(studioHF, s.hf);
    results.push(['studio:' + id, s.outliers, s.hf.toFixed(2)]);
    await page.close();
  }
  // match broadcast close-up: deterministic via a seeded Math.random and fixed sim steps
  const mpage = await browser.newPage({ viewport: { width: 1100, height: 640 } });
  await mpage.addInitScript(() => { let s = 123456789; Math.random = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; });
  mpage.on('pageerror', (e) => { console.error('[pageerror]', e.message.slice(0, 300)); process.exitCode = 1; });
  await mpage.goto(url.replace('athlete.html', 'match.html') + '?a=17&b=18', { waitUntil: 'domcontentloaded', timeout: 150000 });
  await mpage.waitForTimeout(5000);
  await mpage.evaluate(() => { window.__lab.step(6); window.__lab.closeUp(true); });
  await mpage.waitForTimeout(1500);
  const mshot = await mpage.screenshot();
  if (saveDir) fs.writeFileSync(path.join(saveDir, 'match-close.png'), mshot);
  const m = score(mshot, [0.32, 0.68, 0.30, 0.85]);
  results.push(['match:close', m.outliers, ((100 * m.outliers) / m.checked).toFixed(3) + '%/px-hf ' + m.hf.toFixed(1)]);
  await mpage.close();
  await browser.close();

  console.log('\nscene                outliers   metric');
  for (const [name, a, b] of results) console.log(name.padEnd(20), String(a).padStart(7), '  ', b);
  const fail = [];
  if (studioOutliers > THRESHOLDS.studioOutliers) fail.push(`studio outliers ${studioOutliers} > ${THRESHOLDS.studioOutliers}`);
  if (studioHF > THRESHOLDS.studioHF) fail.push(`studio HF ${studioHF.toFixed(2)} > ${THRESHOLDS.studioHF}`);
  if ((100 * m.outliers) / m.checked > THRESHOLDS.matchOutliersPct) fail.push(`match outliers ${(100 * m.outliers / m.checked).toFixed(2)}% > ${THRESHOLDS.matchOutliersPct}%`);
  console.log('\nsum studio outliers:', studioOutliers, '| max HF:', studioHF.toFixed(2), '| match band outliers:', (100 * m.outliers / m.checked).toFixed(3) + '%');
  if (fail.length) { console.log('FAIL:', fail.join('; ')); process.exit(1); }
  console.log('PASS: characters render clean (no corruption, noise within trend)');
}
run().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
