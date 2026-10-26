// Frame-time probe for the match with 14 athletes: runs an AI v AI match with the real rAF loop and reports
// fps, the slowest frames and the share of the frame spent in athlete animation (CPU).
//   NODE_PATH=<playwright node_modules> GPU=1 node tools/athlete/perf.js [seconds] [quality]
const { chromium } = require('playwright');
const BASE = process.env.GAME_URL || 'http://localhost:8793/';
const SEC = +(process.argv[2] || 8), Q = process.argv[3] || 'high';
(async () => {
  const gpu = process.env.GPU ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] : ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'];
  const b = await chromium.launch({ args: gpu });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.addInitScript(() => { try { const k = 'rugby7.save.v1', d = JSON.parse(localStorage.getItem(k) || '{}'); localStorage.setItem(k, JSON.stringify(Object.assign({}, d, { sfxMuted: true, musicMuted: true, welcomed: true, daily: { last: new Date().toISOString().slice(0, 10), streak: 3 } }))); } catch (e) {} });
  await p.goto(BASE + 'index.html?nosw', { waitUntil: 'domcontentloaded', timeout: 180000 });
  await p.waitForFunction(() => window.__rugby && Rugby.Athlete && Rugby.Athlete.isReady(), null, { timeout: 180000 });
  const res = await p.evaluate(async ([sec, q]) => {
    const T = Rugby.ALL_TEAMS;
    __rugby.renderer.setOptions({ quality: q });
    __rugby.startMatch(T[0], T[1], { difficulty: 'normal', halfLength: 180, timeScale: 1, weather: 'clear' }, true);
    const R = __rugby.renderer;
    let anim = 0, draw = 0;
    const up = R.updatePlayers.bind(R), dr = R.draw.bind(R);
    R.updatePlayers = (g, dt) => { const t = performance.now(); up(g, dt); anim += performance.now() - t; };
    R.draw = (g, dt, ui) => { const t = performance.now(); dr(g, dt, ui); draw += performance.now() - t; };
    await new Promise((ok) => setTimeout(ok, 1500));
    anim = draw = 0;
    const fr = []; let last = performance.now(), run = true;
    const tick = () => { const n = performance.now(); fr.push(n - last); last = n; if (run) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    await new Promise((ok) => setTimeout(ok, sec * 1000));
    run = false;
    fr.sort((a, b) => a - b);
    const n = fr.length;
    return { frames: n, fps: +(n / sec).toFixed(1), p50: +fr[n >> 1].toFixed(1), p95: +fr[Math.floor(n * 0.95)].toFixed(1), max: +fr[n - 1].toFixed(1), animMsPerFrame: +(anim / n).toFixed(2), drawMsPerFrame: +(draw / n).toFixed(2) };
  }, [SEC, Q]);
  console.log(JSON.stringify(res));
  await b.close();
})();
