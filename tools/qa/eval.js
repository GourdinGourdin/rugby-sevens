// Debug helper: opens the game, starts a pub duel and evaluates a JS snippet file in the page.
//   node tools/qa/eval.js snippet.js [opponent]   (prints the snippet's return value as JSON)
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require(path.join(__dirname, '..', '..', '..', '..', '..', 'node_modules', 'playwright'))); }
const fs = require('fs');
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await p.addInitScript(() => { try { localStorage.setItem('rugby7.save.v1', JSON.stringify({ credits: 2400, welcomed: true, tutorialDone: true, sfxMuted: true, musicVol: 0, pint: { tut: true, beaten: {}, ach: {}, wins: 0, duels: 0, best: {} } })); } catch (e) {} });
  await p.goto(process.env.GAME_URL || 'http://localhost:8811/?nosw', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.Rugby && Rugby.Athlete && window.__rugby, null, { timeout: 120000 });
  await p.evaluate(() => Rugby.Athlete.ready());
  await p.evaluate((o) => __rugby.startPint('cpu', 'normal', { opponent: o }), process.argv[3] || 'kevin');
  await p.waitForTimeout(500);
  const r = await p.evaluate(fs.readFileSync(process.argv[2], 'utf8'));
  console.log(JSON.stringify(r, null, 1));
  await b.close();
})();
