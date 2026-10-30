// Frame-time benchmark across game modes (menu/hub, quick match, My Club, Top 14 season x3 back to back, training).
//   python3 -m http.server 8791 &   node tools/qa/perf.js [modes] [seconds]
// Env: GAME_URL (default http://localhost:8791/?nosw), SIZES (default 1440x900@2,1920x1080@1), VSYNC=1 keeps the
// browser's frame cap (default: uncapped, so a frame's delta is what it really costs), HEADED=1, OUT=json path.
// Per mode: rAF delta median / p95 / p99, frames over 16.7 ms and 8.3 ms, JS ms per frame in rAF callbacks,
// rAF callbacks per frame (a stray loop shows up here), long tasks, GC-like heap drops, WebGL contexts, draw calls.
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require(path.join(__dirname, '..', '..', '..', '..', '..', 'node_modules', 'playwright'))); }

const BASE = process.env.GAME_URL || 'http://localhost:8791/?nosw';
const MODES = (process.argv[2] || 'menu,quick,club,season,training').split(',');
const SECS = +(process.argv[3] || 30);
const SIZES = (process.env.SIZES || '1440x900@2,1920x1080@1').split(',').map((s) => { const m = /(\d+)x(\d+)(?:@([\d.]+))?/.exec(s); return { w: +m[1], h: +m[2], dsf: +(m[3] || 1) }; });

// injected before the game: wraps rAF to time every callback, counts WebGL contexts, watches long tasks
function instrument() {
  const P = { frames: [], long: [], heap: [], ctx: 0, live: 0 };
  window.__perf = P;
  const raf = window.requestAnimationFrame.bind(window);
  let cur = null;
  window.requestAnimationFrame = (cb) => raf((ts) => {
    if (!cur || cur.ts !== ts) { cur = { ts, js: 0, n: 0 }; P.frames.push(cur); }
    const t0 = performance.now();
    try { cb(ts); } finally { cur.js += performance.now() - t0; cur.n++; }
  });
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, o) {
    const had = this.__glctx;
    const c = gc.call(this, type, o);
    if (c && /webgl/.test(type) && !had) { this.__glctx = 1; P.ctx++; }
    return c;
  };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) P.long.push(e.duration); }).observe({ entryTypes: ['longtask'] }); } catch (e) { /* no longtask */ }
  setInterval(() => { if (performance.memory) P.heap.push(performance.memory.usedJSHeapSize); }, 50);
  try {
    const k = 'rugby7.save.v1', d = JSON.parse(localStorage.getItem(k) || '{}');
    localStorage.setItem(k, JSON.stringify(Object.assign({ credits: 2400 }, d, { welcomed: true, tutorialDone: true, sfxMuted: true, musicVol: 0, weather: 'clear', replays: true,
      daily: { last: new Date().toISOString().slice(0, 10), streak: 3 } })));
  } catch (e) { /* ignore */ }
}

const pct = (a, q) => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const r1 = (x) => Math.round(x * 10) / 10;

async function measure(p, secs) {
  await p.evaluate(() => { const P = __perf; P.frames = []; P.long = []; P.heap = []; P.lastN = 0; const g = __rugby.renderer.gl; if (g && g.info) { g.info.autoReset = false; g.info.reset(); } });
  const t0 = Date.now();
  let calls = 0, tris = 0, samples = 0;
  while (Date.now() - t0 < secs * 1000) {
    await p.waitForTimeout(1000);
    const i = await p.evaluate(() => { const g = __rugby.renderer.gl; const n = __perf.frames.length, r = g && g.info ? [g.info.render.calls, g.info.render.triangles, n - (__perf.lastN || 0)] : [0, 0, 1]; __perf.lastN = n; if (g && g.info) g.info.reset(); return r; });
    calls += i[0] / Math.max(1, i[2]); tris += i[1] / Math.max(1, i[2]); samples++;
  }
  const d = await p.evaluate(() => {
    const P = __perf, f = P.frames.slice(1);
    const dt = []; for (let i = 1; i < f.length; i++) dt.push(f[i].ts - f[i - 1].ts);
    let drops = 0; for (let i = 1; i < P.heap.length; i++) if (P.heap[i] < P.heap[i - 1] - 1e6) drops++;
    return { dt, js: f.map((x) => x.js), n: f.map((x) => x.n), long: P.long, drops, ctx: P.ctx, heap: P.heap.length ? P.heap[P.heap.length - 1] : 0, state: __rugby.game && __rugby.game.state, dpr: Math.round((__rugby.renderer.dpr || 1) * 100) / 100 };
  });
  return {
    frames: d.dt.length, fps: r1(1000 / (d.dt.reduce((a, b) => a + b, 0) / Math.max(1, d.dt.length))),
    med: r1(pct(d.dt, 0.5)), p95: r1(pct(d.dt, 0.95)), p99: r1(pct(d.dt, 0.99)), max: r1(pct(d.dt, 1)),
    over16: d.dt.filter((x) => x > 16.9).length, over33: d.dt.filter((x) => x > 33.4).length,
    jsMed: r1(pct(d.js, 0.5)), jsP95: r1(pct(d.js, 0.95)), cbPerFrame: r1(pct(d.n, 0.5)), cbMax: Math.max(0, ...d.n),
    longTasks: d.long.length, longMax: r1(Math.max(0, ...d.long)), heapDrops: d.drops, heapMB: r1(d.heap / 1e6), glCtx: d.ctx,
    calls: Math.round(calls / Math.max(1, samples)), ktris: Math.round(tris / Math.max(1, samples) / 1000), state: d.state, dpr: d.dpr,
  };
}

const startPlay = async (p) => {
  await p.waitForFunction(() => __rugby.game && !__rugby.game.autopilot, null, { timeout: 20000 });
  await p.waitForTimeout(400);
  await p.evaluate(() => __rugby.closeIntro());
  await p.waitForTimeout(300);
  await p.evaluate(() => __rugby.closeIntro());
  await p.waitForTimeout(1500);
};
// run the current match to full time without rendering, then let the loop raise the end screen
const finish = async (p) => {
  await p.evaluate(() => { const g = __rugby.game; let n = 0; while (g.state !== 'fulltime' && n++ < 400000) g.update(1 / 120, {}); });
  await p.waitForFunction(() => !document.getElementById('end').classList.contains('hidden'), null, { timeout: 20000 });
  await p.waitForTimeout(2500);
};

(async () => {
  const GL_ARGS = (process.env.GL_ARGS || '--use-angle=metal,--enable-webgl,--ignore-gpu-blocklist,--enable-precise-memory-info').split(',');
  if (!process.env.VSYNC) GL_ARGS.push('--disable-gpu-vsync', '--disable-frame-rate-limit');
  const b = await chromium.launch({ args: GL_ARGS, headless: !process.env.HEADED });
  const all = [];
  for (const S of SIZES) {
    const ctx = await b.newContext({ viewport: { width: S.w, height: S.h }, deviceScaleFactor: S.dsf });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
    await p.addInitScript(instrument);
    await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await p.waitForFunction(() => window.Rugby && Rugby.Athlete && window.__rugby, null, { timeout: 120000 });
    await p.evaluate(() => Rugby.Athlete.ready && Rugby.Athlete.ready().catch(() => 0));
    await p.evaluate(() => { const b = document.getElementById('boot'); if (b) b.dispatchEvent(new Event('pointerdown')); });
    await p.waitForFunction(() => { const b = document.getElementById('boot'); return !b || b.classList.contains('done'); }, null, { timeout: 30000 }).catch(() => 0);
    await p.waitForTimeout(3000);
    await p.evaluate(() => Rugby.UI.ctx.renderer.setOptions({ quality: 'high' }));
    const tag = `${S.w}x${S.h}@${S.dsf}`;
    const rec = (mode, r) => { r.mode = mode; r.size = tag; all.push(r); console.log(tag.padEnd(14), mode.padEnd(10), JSON.stringify(r)); };
    for (const m of MODES) {
      if (m === 'menu') {
        await p.evaluate(() => __rugby.toMenu('hub'));
        await p.waitForTimeout(2000);
        rec('menu', await measure(p, SECS));
      } else if (m === 'quick') {
        await p.evaluate(() => { const U = Rugby.UI; U.show('teams'); U.ctx.startMatch(U.teamFor(Rugby.ALL_TEAMS[0].id), U.teamFor(Rugby.ALL_TEAMS[5].id), U.settings); });
        await startPlay(p);
        rec('quick', await measure(p, SECS));
        await finish(p);
        await p.evaluate(() => __rugby.toMenu('hub'));
      } else if (m === 'repeat') {
        // the same fixture four times in a row: frame time must stay flat
        for (let k = 1; k <= 4; k++) {
          await p.evaluate(() => { const U = Rugby.UI; U.ctx.startMatch(U.teamFor(Rugby.ALL_TEAMS[0].id), U.teamFor(Rugby.ALL_TEAMS[5].id), U.settings); });
          await startPlay(p);
          rec('repeat' + k, await measure(p, SECS));
          await finish(p);
          await p.evaluate(() => __rugby.toMenu('hub'));
          await p.waitForTimeout(1500);
        }
      } else if (m === 'club') {
        await p.evaluate(() => { const U = Rugby.UI; U.show('teams'); U.ctx.startMatch(U.teamFor('myclub'), U.teamFor(Rugby.ALL_TEAMS[3].id), U.settings); });
        await startPlay(p);
        rec('club', await measure(p, SECS));
        await p.evaluate(() => __rugby.toMenu('hub'));
      } else if (m === 'season') {
        await p.evaluate(() => { localStorage.removeItem('x'); Rugby.UI.show('season'); });
        await p.waitForTimeout(800);
        await p.evaluate(() => { const c = document.querySelector('#seasonBody [data-club]'); if (c) c.click(); });
        await p.waitForTimeout(300);
        await p.evaluate(() => { const s = document.getElementById('snStart'); if (s) s.click(); });
        await p.waitForTimeout(1500);
        for (let k = 1; k <= 3; k++) {
          await p.evaluate(() => document.getElementById('snPlay').click());
          await startPlay(p);
          rec('season' + k, await measure(p, SECS));
          await finish(p);
          rec('end' + k, await measure(p, 4));
          await p.evaluate(() => document.getElementById('again').click());
          await p.waitForTimeout(2500);
        }
        rec('season-menu', await measure(p, 8));
      } else if (m === 'training') {
        await p.evaluate(() => Rugby.UI.show('training'));
        await p.waitForTimeout(800);
        await p.evaluate(() => { const b = document.getElementById('trStart'); if (b) b.click(); });
        await p.waitForTimeout(3000);
        rec('training', await measure(p, SECS));
        await p.evaluate(() => __rugby.toMenu('hub'));
      }
      await p.waitForTimeout(1000);
    }
    await ctx.close();
  }
  await b.close();
  if (process.env.OUT) require('fs').writeFileSync(process.env.OUT, JSON.stringify(all));
})();
