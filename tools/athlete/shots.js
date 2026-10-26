// Athlete before/after captures: lab close-ups + match moments framed by a close orbit camera, plus frame strips
// (a few consecutive frames side by side) to judge the animation. Serve the repo first:
//   python3 -m http.server 8793 &  NODE_PATH=<playwright node_modules> node tools/athlete/shots.js <tag> [only]
// Writes docs/athletes/<tag>-*.jpg. Uses the debug hooks (rAF is disabled, the game is stepped by hand).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const BASE = process.env.GAME_URL || 'http://localhost:8793/';
const TAG = process.argv[2] || 'shot', ONLY = process.argv[3] || '';
const OUT = path.join(__dirname, '..', '..', 'docs', 'athletes');
fs.mkdirSync(OUT, { recursive: true });
const want = (k) => !ONLY || ONLY.split(',').includes(k);

(async () => {
  const gpu = process.env.GPU ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'];
  const b = await chromium.launch({ args: gpu, headless: true });
  const save = async (p, name, clip) => { await p.screenshot({ path: path.join(OUT, `${TAG}-${name}.jpg`), type: 'jpeg', quality: 78, clip, timeout: 180000 }); console.log('saved', name); };

  // ---- lab: line-up, face close-up, a running pose
  const labs = [
    ['lineup', 'tools/lab/athlete.html?n=5&cam=wide', 1200, 700],
    ['faces', 'tools/lab/athlete.html?n=3&cam=head', 1200, 600],
    ['face', 'tools/lab/athlete.html?n=1&cam=head&name=Antoine%20Dupont', 700, 700],
    ['run', 'tools/lab/athlete.html?n=3&clip=loco&speed=7&t=0.3&cam=side', 1000, 700],
  ];
  for (const [name, url, w, h] of labs) {
    if (!want(name)) continue;
    const p = await b.newPage({ viewport: { width: w, height: h } });
    p.on('pageerror', (e) => console.log('pageerror', e.message));
    await p.goto(BASE + url, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await p.waitForFunction(() => window.done, null, { timeout: 180000 });
    await save(p, name);
    await p.close();
  }

  // ---- match moments
  if (!ONLY || ONLY.split(',').some((k) => k.startsWith('m-') || k === 'match')) {
    const p = await b.newPage({ viewport: { width: 960, height: 600 } });
    p.on('pageerror', (e) => console.log('pageerror', e.message));
    p.on('console', (m) => { if (m.type() === 'error' || m.text().startsWith('[shots]')) console.log(m.text()); });
    await p.addInitScript(() => {
      window.requestAnimationFrame = () => 0;
      try { const k = 'rugby7.save.v1', d = JSON.parse(localStorage.getItem(k) || '{}'); localStorage.setItem(k, JSON.stringify(Object.assign({}, d, { sfxMuted: true, musicMuted: true, welcomed: true, daily: { last: new Date().toISOString().slice(0, 10), streak: 3 } }))); } catch (e) {}
    });
    await p.goto(BASE + 'index.html?nosw', { waitUntil: 'domcontentloaded', timeout: 180000 });
    await p.waitForFunction(() => window.__rugby && window.Rugby && Rugby.Athlete && Rugby.Athlete.isReady(), null, { timeout: 180000 });
    await p.evaluate(() => {
      const T = Rugby.ALL_TEAMS, a = T.find((t) => /france/i.test(t.name)) || T[0], c = T.find((t) => /fiji|new zealand/i.test(t.name)) || T[1];
      const st = document.createElement('style'); st.textContent = '#boot,.boot,#intro,.overlay,.hud-dom{display:none!important}'; document.head.appendChild(st);
      __rugby.startMatch(a, c, { difficulty: 'normal', halfLength: 180, timeScale: 1, weather: 'clear' }, true);
      const R = __rugby.renderer;
      R.forceTod = 'day';
      // close orbit camera on window.__shot = {p, yaw, dist, h}
      const orig = R.updateCamera.bind(R);
      R.updateCamera = function (g, dt) {
        orig(g, dt);
        const s = window.__shot; if (!s || !s.p) return;
        const P = s.p, yaw = s.yaw != null ? s.yaw : 0.9, d = s.dist || 5.5;
        const c = this.camera, x = P.x + P.vx * (this.lead || 0), z = P.y + P.vy * (this.lead || 0);
        c.position.set(x + Math.cos(yaw) * d, s.h || 1.6, z + Math.sin(yaw) * d);
        c.fov = s.fov || 30; c.updateProjectionMatrix();
        c.lookAt(x, s.ly || 0.9, z);
      };
      window.__find = (kind) => {
        const g = __rugby.game, b = g.ball;
        if (kind === 'carry') return b.carrier && Math.hypot(b.carrier.vx, b.carrier.vy) > 5 && g.state === 'play' ? b.carrier : null;
        if (kind === 'pass') return g.players.find((q) => q.passAnim > 0.3);
        if (kind === 'tackle') return g.players.find((q) => q.dive > 0 || (q.down > 0 && b.carrier === null && g.state === 'play'));
        if (kind === 'held') return g.players.find((q) => q.held);
        if (kind === 'try') return g.state === 'try' && g.tryInfo && g.stateT < 0.05 ? g.tryInfo.scorer : null;
        if (kind === 'conv') return g.state === 'conversion' && g.conv ? g.conv.kicker : null;
        if (kind === 'ruck') return g.state === 'ruck' && g.ruck ? g.players.find((q) => q.down <= 0 && Math.hypot(q.x - g.ruck.x, q.y - g.ruck.y) < 2.5) : null;
        return null;
      };
    });
    // frame strips: grab N frames at dt apart once a moment is found, then tile them
    const moments = [['carry', 8, 1 / 15, 1.1], ['pass', 6, 1 / 20, 0.6], ['tackle', 8, 1 / 12, 1.4], ['held', 6, 1 / 10, 0.4], ['ruck', 1, 0, 0.7], ['try', 10, 1 / 8, 2.2], ['conv', 8, 0.25, -2.6]];
    for (const [kind, n, fdt, yaw] of moments) {
      if (!want('m-' + kind) && !want('match')) continue;
      let found = false;
      for (let i = 0; i < 2400 && !found; i++) {
        found = await p.evaluate((k) => { __rugby.step(1 / 60, {}); const q = __find(k); if (q) { window.__shot = { p: q, yaw: undefined }; return true; } return false; }, kind);
      }
      if (!found) { console.log('[shots] no', kind); continue; }
      const frames = [];
      for (let f = 0; f < n; f++) {
        await p.evaluate(([y]) => { window.__shot.yaw = y + (window.__shot.p.fx < 0 ? Math.PI : 0); __rugby.step(1 / 60, {}); }, [yaw]);
        frames.push(await p.screenshot({ type: 'jpeg', quality: 80, clip: { x: 300, y: 80, width: 360, height: 440 }, timeout: 180000 }));
        if (fdt) await p.evaluate((d) => { const s = Math.max(1, Math.round(d * 60)); for (let i = 0; i < s - 1; i++) __rugby.step(1 / 60, {}); }, fdt);
      }
      // tile the frames into one strip
      const strip = await p.evaluate((imgs) => new Promise((ok) => {
        const c = document.createElement('canvas'); const w = 240, h = 293; c.width = w * Math.min(imgs.length, 5); c.height = h * Math.ceil(imgs.length / 5);
        const x = c.getContext('2d'); let k = 0;
        imgs.forEach((src, i) => { const im = new Image(); im.onload = () => { x.drawImage(im, (i % 5) * w, Math.floor(i / 5) * h, w, h); if (++k === imgs.length) ok(c.toDataURL('image/jpeg', 0.8)); }; im.src = 'data:image/jpeg;base64,' + src; });
      }), frames.map((f) => f.toString('base64')));
      fs.writeFileSync(path.join(OUT, `${TAG}-m-${kind}.jpg`), Buffer.from(strip.split(',')[1], 'base64'));
      console.log('saved m-' + kind);
    }
    // timing of the athlete update (CPU side) for 14 players
    const perf = await p.evaluate(() => {
      const R = __rugby.renderer, g = __rugby.game; window.__shot = null;
      const t0 = performance.now(); for (let i = 0; i < 60; i++) R.updatePlayers(g, 1 / 60); const t1 = performance.now();
      return { updatePlayersMs: +((t1 - t0) / 60).toFixed(2) };
    });
    console.log('[shots] perf', JSON.stringify(perf));
    await p.close();
  }
  await b.close();
})();
