// Captures the website imagery from the running game (serve the repo on :8765 first):
//   python3 -m http.server 8765 &  node tools/site/capture.js
// Writes assets/site/*.jpg|png. Needs playwright (+ a WebGL-capable Chromium).
const { chromium } = require('playwright');
const path = require('path');
const OUT = path.join(__dirname, '..', '..', 'assets', 'site');
const URL = process.env.GAME_URL || 'http://localhost:8765/';
const sleep = (p, ms) => p.waitForTimeout(ms);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
  const page = async (w = 1600, h = 900) => { const p = await b.newPage({ viewport: { width: w, height: h } });
    // skip the welcome gift / daily reward pop-ups
    await p.addInitScript(() => { try { const k = 'rugby7.save.v1', d = JSON.parse(localStorage.getItem(k) || '{}'); localStorage.setItem(k, JSON.stringify(Object.assign({ credits: 2400 }, d, { welcomed: true, daily: { last: new Date().toISOString().slice(0, 10), streak: 3 } }))); } catch (e) {} }); await p.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 }); await sleep(p, 5000); return p; };
  const save = (p, name, o = {}) => p.screenshot(Object.assign({ timeout: 120000, path: path.join(OUT, name), type: name.endsWith('.png') ? 'png' : 'jpeg' }, name.endsWith('.png') ? {} : { quality: 84 }, o));

  let p;
  if (!process.env.ONLY_MATCH) {
  // hero renders (transparent PNG from the portrait renderer)
  p = await page();
  const heroes = await p.evaluate(() => {
    const H = Rugby.Portraits.hero;
    return {
      sprint: H({ pose: 'Sprint_Loop', t: 0.18, yaw: -0.75, ball: true, name: 'Hero Sprint', nat: 'FIJ', pos: 'WG', style: 'short', w: 900, h: 1200, num: 7 }),
      captain: H({ pose: 'Idle_Loop', t: 0.6, yaw: -0.3, name: 'Club Captain', nat: 'FRA', pos: 'FL', style: 'short', beard: 'stubble', w: 700, h: 1050, kit: { main: '#c8102e', stripe: '#111111', shorts: '#111111', socks: '#c8102e' }, pattern: 'hoops' }),
      prop: H({ pose: 'Push_Loop', t: 1.1, yaw: -1.2, name: 'Jean Prop', nat: 'GEO', pos: 'PR', style: 'cap', w: 800, h: 900, zoom: 1.0, kit: { main: '#0a2a6b', stripe: '#ffffff', shorts: '#ffffff', socks: '#0a2a6b' } }),
    };
  });
  for (const [k, url] of Object.entries(heroes)) if (url) require('fs').writeFileSync(path.join(OUT, `hero-${k}.${url.startsWith('data:image/webp') ? 'webp' : 'png'}`), Buffer.from(url.split(',')[1], 'base64'));
  await save(p, 'hub.jpg');
  // pack store + walkout
  await p.evaluate(() => document.querySelector('.tile-packs').click()); await sleep(p, 2500);
  await save(p, 'store.jpg');
  await p.evaluate(() => { Rugby.Save.addCredits(10000); document.querySelectorAll('.ps-thumb')[3].click(); }); await sleep(p, 800);
  await p.evaluate(() => document.querySelector('.ps-buy').click()); await sleep(p, 1500);
  for (let i = 0; i < 12; i++) {
    await p.mouse.click(800, 450); await sleep(p, 1400);
    const hero = await p.evaluate(() => !!document.querySelector('.po-stage.has-hero'));
    if (hero) { await sleep(p, 2500); await save(p, 'walkout.jpg', { animations: 'disabled' }); break; }
  }
  await p.close();
  }
  // matches: broadcast day, close camera at dusk, night
  for (const [name, cam, tod, t] of [['match-day.jpg', 'broadcast', 'day', 9], ['match-close.jpg', 'close', 'dusk', 14], ['match-night.jpg', 'broadcast', 'night', 8]].filter((x) => !process.env.SHOTS || process.env.SHOTS.split(',').includes(x[0]))) {
    p = await page();
    await p.evaluate(([cam, tod]) => { const T = Rugby.ALL_TEAMS; __rugby.startMatch(T[0], T[3], {}); try { __rugby.closeIntro(); } catch (e) {} document.getElementById('help').classList.add('hidden'); __rugby.renderer.setOptions({ camera: cam }); __rugby.renderer.setTimeOfDay(tod); }, [cam, tod]);
    await sleep(p, 800);
    for (let i = 0; i < t; i++) await p.evaluate(() => { for (let k = 0; k < 10; k++) __rugby.step(0.1, {}); });
    await sleep(p, 600);
    await save(p, name, { animations: 'disabled' });
    await p.close();
  }
  // pub ladder screen + pint duel
  if (!process.env.SHOTS || process.env.SHOTS.includes('pint')) {
  p = await page();
  await p.evaluate(() => document.querySelector('.tile-pint').click()); await sleep(p, 1200);
  await p.evaluate(() => Rugby.UI.show('pint')); await sleep(p, 3500); // let the 3D regular portraits render
  await save(p, 'pub.jpg', { animations: 'disabled' });
  await p.evaluate(() => __rugby.startPint('cpu', 'normal', { opponent: 'kevin' })); await sleep(p, 2500);
  await p.evaluate(() => { window.__pint.key('Space'); __pint.step(3, [1, 1]); __pint.step(2.2, [1, 1]); }); await sleep(p, 600);
  await save(p, 'pint.jpg', { animations: 'disabled' });
  await p.close();
  }
  await b.close();
  console.log('done');
})();
