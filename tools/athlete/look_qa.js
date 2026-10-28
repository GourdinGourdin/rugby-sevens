// Before/after QA renders for the athlete LOOK (faces, hair, bodies, kit) — the visual gate's eyeball half.
//
//   python3 -m http.server 8791 &      (serve the repo root)
//   node tools/athlete/look_qa.js --tag before|after [--out docs/qa/look] [--only heads,bodies,wide,match,close,portraits,pub]
//
// Writes <out>/<tag>-<scene>.jpg on the real GPU (Metal ANGLE; swiftshader crashes on Apple silicon):
//   heads      6 seeded looks, head-and-shoulders studio close-ups (skin tones, every hair style, beards)
//   bodies     the same 6 full length (lean wing .. heavy prop builds)
//   wide       the 6 lined up at broadcast size (~110 px tall) on grass in daylight: the distance test
//   match      a real match frame from the broadcast camera (tools/lab/match.html)
//   close      the same match from the low touchline close-up camera
//   portraits  card portraits + a hub hero render (src/portraits.js)
//   pub        the 3eme mi-temps pub duel (index.html -> startPint)
// Then: node tools/athlete/look_qa.js --sheet  -> <out>/compare.jpg (before | after, one row per scene).
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require(path.join(__dirname, '..', '..', 'node_modules', 'playwright'));

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('--base', 'http://127.0.0.1:8791/');
const OUT = path.resolve(arg('--out', path.join(__dirname, '..', '..', 'docs', 'qa', 'look')));
const TAG = arg('--tag', 'after');
const ONLY = (arg('--only', '') || '').split(',').filter(Boolean);
const want = (s) => !ONLY.length || ONLY.includes(s);
const SCENES = ['heads', 'bodies', 'wide', 'match', 'close', 'portraits', 'pub'];

// six looks that cover the range: skin tones, every hair style, beard kinds, lean .. heavy builds
const LOOKS = [
  { p: { name: 'Antoine Dupont', nat: 'FRA', pos: 'SH' }, o: { style: 'short', beard: 'stubble', heavy: 0.1 } },
  { p: { name: 'Semi Radradra', nat: 'FIJ', pos: 'CE' }, o: { style: 'afro', beard: 'clean', heavy: 0.35 } },
  { p: { name: 'Uini Atonio', nat: 'FRA', pos: 'PR' }, o: { style: 'bald', beard: 'full', heavy: 1.0 } },
  { p: { name: 'Siya Kolisi', nat: 'RSA', pos: 'FL' }, o: { style: 'cap', beard: 'stubble', heavy: 0.75 } },
  { p: { name: 'Kenki Fukuoka', nat: 'JPN', pos: 'WG' }, o: { style: 'medium', beard: 'clean', heavy: 0.0 } },
  { p: { name: 'Tadhg Furlong', nat: 'IRL', pos: 'PR' }, o: { style: 'buzz', beard: 'full', heavy: 0.9, hair: '#8a3c1c' } },
];
const KITS = [
  { main: '#c8102e', stripe: '#111111', shorts: '#111111', socks: '#c8102e' },
  { main: '#0a2a6b', stripe: '#ffffff', shorts: '#ffffff', socks: '#0a2a6b' },
  { main: '#f2f2f2', stripe: '#1a7a3a', shorts: '#0f3f20', socks: '#f2f2f2' },
];

// in-page: render the looks into one jpg (mode heads | bodies | wide)
const STUDIO = ([mode, LOOKS, KITS, yaw]) => {
  const R = window.Rugby, A = R.Athlete;
  document.body.innerHTML = '';
  return A.ready().then(() => {
    if (mode.startsWith('face')) { const ids = mode.slice(5).split('.').map(Number); LOOKS = ids.map((i) => LOOKS[i]); KITS = ids.map((i) => KITS[i % KITS.length]); mode = 'face'; }
    const n = LOOKS.length;
    const tw = mode === 'face' ? 640 : mode === 'heads' ? 320 : mode === 'bodies' ? 260 : 1100, th = mode === 'face' ? 640 : mode === 'heads' ? 360 : mode === 'bodies' ? 560 : 300;
    const W = mode === 'wide' ? tw : tw * n, H = th;
    const gl = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    gl.setPixelRatio(1); gl.setSize(W, H); gl.outputEncoding = THREE.sRGBEncoding; gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.shadowMap.enabled = true; gl.autoClear = false;
    document.body.appendChild(gl.domElement);
    const s = new THREE.Scene(); s.background = new THREE.Color(mode === 'wide' ? 0x9db8d6 : 0x59606c);
    s.add(new THREE.HemisphereLight(0xcfe0ff, 0x3a3020, mode === 'wide' ? 1.1 : 0.9));
    const key = new THREE.DirectionalLight(0xfff0dc, 2.2); key.position.set(2.5, 4, 3.5); key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -8, right: 8, top: 3, bottom: -1, near: 0.5, far: 20 }); key.shadow.bias = -0.0004; s.add(key);
    const rim = new THREE.DirectionalLight(0x9fc0ff, 1.2); rim.position.set(-3, 2.5, -3); s.add(rim);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: mode === 'wide' ? 0x1d4419 : 0x3b6d34, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; s.add(floor);
    const rigs = LOOKS.map((L, i) => {
      const rig = A.create(), kit = KITS[i % KITS.length];
      const c = rig.shirtCanvas.getContext('2d');
      if (R.Kit) R.Kit.drawShirt(c, Object.assign({ text: '#fff' }, kit), 'band', { name: L.p.name.split(' ').pop(), num: 9 + i }, { short: 'QA' });
      else { c.fillStyle = kit.main; c.fillRect(0, 0, 512, 512); c.fillStyle = kit.stripe; c.fillRect(0, 150, 512, 30); c.fillStyle = '#fff'; c.font = '160px Impact'; c.textAlign = 'center'; c.fillText(String(9 + i), 384, 300); }
      rig.shirtTex.needsUpdate = true;
      rig.setKit({ shorts: kit.shorts, socks: kit.socks, stripe: kit.stripe, boot: '#16161a', sole: '#f2f2f2' });
      const look = Object.assign(A.lookFor(L.p), L.o, { height: 1 });
      rig.setLook(look);
      rig.locomote(0, 1); for (let k = 0; k < 6; k++) { rig.locomote(0, 0.05); rig.update(0.05); }
      s.add(rig.group); rig.group.visible = false;
      return rig;
    });
    const cam = new THREE.PerspectiveCamera(30, tw / th, 0.02, 200);
    gl.setClearColor(s.background); gl.clear();
    if (mode === 'wide') {
      // broadcast-ish: high side camera, players ~110 px tall
      rigs.forEach((r, i) => { r.group.visible = true; r.group.position.set((i - 2.5) * 2.4, 0, 0); r.group.rotation.y = 0.35 - i * 0.12; });
      cam.fov = 9.5; cam.aspect = W / H; cam.position.set(0, 9, 34); cam.lookAt(0, 0.9, 0); cam.updateProjectionMatrix();
      gl.setViewport(0, 0, W, H); gl.render(s, cam);
    } else {
      rigs.forEach((r, i) => {
        rigs.forEach((q) => (q.group.visible = q === r));
        r.group.position.set(0, 0, 0); r.group.rotation.y = yaw == null ? 0.32 : yaw;
        if (mode === 'face') { cam.fov = 9; cam.position.set(0.1, 1.68, 1.75); cam.lookAt(0, 1.66, 0); }
        else if (mode === 'heads') { cam.fov = 14; cam.position.set(0.12, 1.66, 1.75); cam.lookAt(0, 1.62, 0); }
        else { cam.fov = 30; cam.position.set(0.2, 1.05, 4.4); cam.lookAt(0, 0.95, 0); }
        cam.aspect = tw / th; cam.updateProjectionMatrix();
        gl.setViewport(i * tw, 0, tw, th); gl.setScissor(i * tw, 0, tw, th); gl.setScissorTest(true);
        gl.clear(); gl.render(s, cam);
      });
    }
    return gl.domElement.toDataURL('image/jpeg', 0.88);
  });
};

async function run() {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ args: ['--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist'] });
  const save = (name, dataUrl) => { const f = path.join(OUT, `${TAG}-${name}.jpg`); fs.writeFileSync(f, Buffer.from(dataUrl.split(',')[1], 'base64')); console.log('wrote', f); };
  const page = async (url, w = 1280, h = 720, wait = 3000) => {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    p.on('pageerror', (e) => console.error('[pageerror]', e.message.slice(0, 300)));
    await p.addInitScript(() => {
      let s = 987654321; Math.random = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
      // a fixed match seed: the renderer's own Math.random use depends on asset-decode timing, so seeding Math.random
      // alone does not give the same match frame from run to run
      const Rg = window.Rugby = window.Rugby || {};
      Object.defineProperty(Rg, 'Game', { configurable: true, get() { return this.__G; }, set(G) { this.__G = class extends G { constructor(o) { super(Object.assign({ seed: 4242 }, o)); } }; } });
      try { const k = 'rugby7.save.v1', d = JSON.parse(localStorage.getItem(k) || '{}');
        localStorage.setItem(k, JSON.stringify(Object.assign({ credits: 2400 }, d, { welcomed: true, tutorialDone: true, sfxMuted: true, musicVol: 0, daily: { last: new Date().toISOString().slice(0, 10), streak: 3 } }))); } catch (e) {}
    });
    await p.goto(BASE + url, { waitUntil: 'domcontentloaded', timeout: 150000 });
    await p.waitForTimeout(wait);
    return p;
  };
  const faces = ONLY.filter((s) => s.startsWith('face'));
  for (const mode of ['heads', 'bodies', 'wide', ...faces]) {
    if (!want(mode)) continue;
    const p = await page('tools/lab/portrait.html?ids=none', 1600, 800, 2500);
    save(mode.replace(/\./g, '-'), await p.evaluate(STUDIO, [mode, LOOKS, KITS, arg('--yaw') != null ? +arg('--yaw') : null]));
    await p.close();
  }
  if (want('match') || want('close')) {
    const p = await page('tools/lab/match.html?a=0&b=3&t=14&still&tod=day', 1280, 720, 6000);
    if (want('match')) save('match', await p.evaluate(() => { __lab.step(0.2); return __lab.shot(1280, 0.9); }));
    if (want('close')) save('close', await p.evaluate(() => { __lab.closeUp(true); for (let i = 0; i < 4; i++) __lab.step(1 / 60); return __lab.shot(1280, 0.9); }));
    await p.close();
  }
  if (want('portraits')) {
    const p = await page('tools/lab/portrait.html?ids=none', 1600, 800, 2500);
    const url = await p.evaluate(async () => {
      const R = window.Rugby; await R.Athlete.ready();
      const ids = ['antoine-dupont', 'uini-atonio', 'semi-radradra', 'siya-kolisi'].filter((id) => R.cardById(id));
      const imgs = ids.map((id) => R.Portraits._render(R.cardById(id)));
      const hero = R.Portraits.hero({ name: 'Sevens Hero', nat: 'FRA', pos: 'CE', pose: 'Idle_Loop', yaw: -0.35, w: 600, h: 800 });
      const load = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
      const L = await Promise.all(imgs.concat([hero]).filter(Boolean).map(load));
      const c = document.createElement('canvas'); c.width = 1500; c.height = 500; const x = c.getContext('2d');
      x.fillStyle = '#111A2E'; x.fillRect(0, 0, c.width, c.height);
      let px = 0;
      L.forEach((im) => { if (!im) return; const h = 500, w = Math.round(im.width * h / im.height); x.drawImage(im, px, 0, w, h); px += w + 4; });
      return c.toDataURL('image/jpeg', 0.88);
    });
    save('portraits', url);
    await p.close();
  }
  if (want('pub')) {
    const p = await page('?nosw', 1280, 720, 9000);
    await p.evaluate(() => __rugby.startPint('cpu', 'normal', { opponent: 'kevin' }));
    await p.waitForTimeout(3000);
    await p.evaluate(() => { if (window.__pint) { __pint.key && __pint.key('Space'); __pint.step(3, [1, 1]); __pint.step(1.5, [1, 1]); } });
    await p.waitForTimeout(800);
    save('pub', 'data:image/jpeg;base64,' + (await p.screenshot({ type: 'jpeg', quality: 85 })).toString('base64'));
    await p.close();
  }
  await b.close();
}

// before | after contact sheet, one row per scene, scaled to a common row height
async function sheet() {
  const b = await chromium.launch({ args: ['--use-angle=metal'] });
  const p = await b.newPage();
  const rows = SCENES.filter((s) => fs.existsSync(path.join(OUT, `before-${s}.jpg`)) && fs.existsSync(path.join(OUT, `after-${s}.jpg`)))
    .map((s) => [s, ...['before', 'after'].map((t) => 'data:image/jpeg;base64,' + fs.readFileSync(path.join(OUT, `${t}-${s}.jpg`)).toString('base64'))]);
  const url = await p.evaluate(async (rows) => {
    const load = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = src; });
    const W = 2400, half = W / 2 - 6;
    const imgs = await Promise.all(rows.map(async ([n, a, bb]) => [n, await load(a), await load(bb)]));
    const hs = imgs.map(([, a]) => Math.round(a.height * half / a.width));
    const c = document.createElement('canvas'); c.width = W; c.height = hs.reduce((s, h) => s + h + 34, 0);
    const x = c.getContext('2d'); x.fillStyle = '#0A0E1A'; x.fillRect(0, 0, c.width, c.height);
    let y = 0;
    imgs.forEach(([n, a, bb], i) => {
      x.fillStyle = '#E8B64C'; x.font = 'bold 22px sans-serif'; x.fillText(n + ' — before', 8, y + 24); x.fillText(n + ' — after', W / 2 + 8, y + 24);
      y += 32; x.drawImage(a, 0, y, half, hs[i]); x.drawImage(bb, W / 2 + 6, y, half, hs[i]); y += hs[i] + 2;
    });
    return c.toDataURL('image/jpeg', 0.8);
  }, rows);
  fs.writeFileSync(path.join(OUT, 'compare.jpg'), Buffer.from(url.split(',')[1], 'base64'));
  console.log('wrote', path.join(OUT, 'compare.jpg'));
  await b.close();
}

(process.argv.includes('--sheet') ? sheet() : run()).catch((e) => { console.error('FAIL', e); process.exit(1); });
