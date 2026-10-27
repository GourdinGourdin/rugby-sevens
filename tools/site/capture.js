// Captures the website imagery from the running game (serve the worktree root first):
//   python3 -m http.server 8798 &  node tools/site/capture.js
// Writes assets/site/*.jpg|webp and rebuilds assets/site/og.jpg (1200x630) from the best action shot.
// Env: SHOTS=a.jpg,b.jpg  only capture the listed shots ('og.jpg' rebuilds the og image)
//      ONLY_MATCH=1       match shots only
// The save is pre-seeded in the page (credits, welcomed, daily, sound muted) so no pop-up fires.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, '..', '..', 'assets', 'site');
const BASE = process.env.GAME_URL || 'http://localhost:8798/?nosw';
const SHOTS = (process.env.SHOTS || '').split(',').map((s) => s.trim()).filter(Boolean);
const want = (name) => !SHOTS.length || SHOTS.includes(name);
const sleep = (p, ms) => p.waitForTimeout(ms);

(async () => {
  // swiftshader crashes the renderer on this machine (Apple silicon); the real GPU works. Override with GL_ARGS.
  const GL_ARGS = (process.env.GL_ARGS || '--use-angle=metal,--enable-webgl,--ignore-gpu-blocklist').split(',');
  const b = await chromium.launch({ args: GL_ARGS });
  const page = async (w = 1600, h = 900) => {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    // skip the welcome gift / daily reward pop-ups, mute everything (sfx defaults OFF, music 0)
    await p.addInitScript(() => { try { const k = 'rugby7.save.v1', d = JSON.parse(localStorage.getItem(k) || '{}');
      localStorage.setItem(k, JSON.stringify(Object.assign({ credits: 2400 }, d, { welcomed: true, tutorialDone: true, sfxMuted: true, musicVol: 0, daily: { last: new Date().toISOString().slice(0, 10), streak: 3 } }))); } catch (e) {} });
    await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await sleep(p, 9000);
    return p;
  };
  // the 3D athlete (portraits, hub heroes, pub ladder) hydrates asynchronously
  const waitReady = async (p, ms = 20000) => {
    for (let i = 0; i < ms / 500; i++) {
      if (await p.evaluate(() => !!(window.Rugby && Rugby.Portraits && Rugby.Portraits.supported() && Rugby.Athlete.isReady()))) return true;
      await sleep(p, 500);
    }
    return false;
  };
  // hub tiles fade their 3D hero renders in when ready
  const waitHeroes = async (p, ms = 12000) => {
    for (let i = 0; i < ms / 400; i++) {
      const [ready, all] = await p.evaluate(() => [document.querySelectorAll('#hub img.tile-hero.ready').length, document.querySelectorAll('#hub img.tile-hero').length]);
      if (all && ready >= all) return true;
      await sleep(p, 400);
    }
    return false;
  };
  const save = (p, name, o = {}) => p.screenshot(Object.assign({ timeout: 120000, path: path.join(OUT, name), type: name.endsWith('.png') ? 'png' : 'jpeg' }, name.endsWith('.png') ? {} : { quality: 84 }, o));

  // ---------------------------------------------------------------- hub, store, pack opening
  if (!process.env.ONLY_MATCH && (want('hub.jpg') || want('hub-phone.jpg') || want('store.jpg') || want('walkout.jpg') || want('hero-sprint.webp'))) {
    if (want('hub.jpg') || want('hero-sprint.webp')) {
      const p = await page();
      await waitReady(p);
      // hero renders (transparent WebP from the portrait renderer)
      if (want('hero-sprint.webp')) {
        const heroes = await p.evaluate(() => {
          const H = Rugby.Portraits.hero;
          return {
            sprint: H({ pose: 'Sprint_Loop', t: 0.18, yaw: -0.75, ball: true, name: 'Hero Sprint', nat: 'FIJ', pos: 'WG', style: 'short', w: 900, h: 1200, num: 7 }),
            captain: H({ pose: 'Idle_Loop', t: 0.6, yaw: -0.3, name: 'Club Captain', nat: 'FRA', pos: 'FL', style: 'short', beard: 'stubble', w: 700, h: 1050, kit: { main: '#c8102e', stripe: '#111111', shorts: '#111111', socks: '#c8102e' }, pattern: 'hoops' }),
            prop: H({ pose: 'Push_Loop', t: 1.1, yaw: -1.2, name: 'Jean Prop', nat: 'GEO', pos: 'PR', style: 'cap', w: 800, h: 900, zoom: 1.0, kit: { main: '#0a2a6b', stripe: '#ffffff', shorts: '#ffffff', socks: '#0a2a6b' } }),
          };
        });
        for (const [k, url] of Object.entries(heroes)) if (url) fs.writeFileSync(path.join(OUT, `hero-${k}.${url.startsWith('data:image/webp') ? 'webp' : 'png'}`), Buffer.from(url.split(',')[1], 'base64'));
      }
      if (want('hub.jpg')) { // the hub with the current tiles (Play, Packs, Season, Cup, My Club, Défis, Trophées, Training, 3ème mi-temps)
        await waitHeroes(p);
        await save(p, 'hub.jpg', { animations: 'disabled' });
      }
      await p.close();
    }
    if (want('hub-phone.jpg')) { // phone-width hub (390x844): the bento collapses to a single column
      const p = await page(390, 844);
      await waitReady(p);
      await waitHeroes(p);
      await save(p, 'hub-phone.jpg', { animations: 'disabled' });
      await p.close();
    }
    if (want('store.jpg') || want('walkout.jpg')) {
      const p = await page();
      await waitReady(p);
      await p.evaluate(() => document.querySelector('.tile-packs').click()); await sleep(p, 2500);
      if (want('store.jpg')) await save(p, 'store.jpg', { animations: 'disabled' });
      if (want('walkout.jpg')) {
        // icon pack: a guaranteed legend, so the walkout fires
        await p.evaluate(() => { Rugby.Save.addCredits(10000); document.querySelectorAll('.ps-thumb')[3].click(); }); await sleep(p, 800);
        await p.evaluate(() => document.querySelector('.ps-buy').click()); await sleep(p, 1500);
        for (let i = 0; i < 16; i++) {
          await p.mouse.click(260, 800); await sleep(p, 1400); // bottom-left of the overlay: never lands on the flippable card
          const hero = await p.evaluate(() => !!document.querySelector('.po-stage.has-hero'));
          if (hero) { await sleep(p, 2500); await save(p, 'walkout.jpg', { animations: 'disabled' }); break; }
        }
      }
      await p.close();
    }
  }

  // ---------------------------------------------------------------- matches
  // broadcast day, close camera at dusk, night — plus a try celebration and a phone-width match
  const startMatch = (p, autopilot, cam, tod) => p.evaluate(([ap, cam2, tod2]) => {
    const T = Rugby.ALL_TEAMS;
    __rugby.startMatch(T[0], T[3], { difficulty: 'normal', halfLength: 300, timeScale: 0.75 }, ap);
    __rugby.closeIntro();
    __rugby.renderer.setOptions({ camera: cam2 });
    __rugby.renderer.setTimeOfDay(tod2);
  }, [autopilot, cam, tod]);
  const hideOverlays = (p) => p.evaluate(() => {
    __rugby.closeIntro(); // the walk-out cinematic calls back into the intro asynchronously — close it twice
    for (const id of ['intro', 'help']) { const el = document.getElementById(id); if (el) el.classList.add('hidden'); }
  });
  for (const [name, cam, tod, t] of [
    ['match-day.jpg', 'broadcast', 'day', 9],
    ['match-close.jpg', 'close', 'dusk', 14],
    ['match-night.jpg', 'broadcast', 'night', 8],
    ['match-phone.jpg', 'broadcast', 'dusk', 8],
  ].filter((x) => want(x[0]))) {
    const p = await page(...(name === 'match-phone.jpg' ? [390, 844] : [1600, 900]));
    await startMatch(p, false, cam, tod);
    await sleep(p, 800); await hideOverlays(p); await sleep(p, 300); await hideOverlays(p);
    for (let i = 0; i < t; i++) await p.evaluate(() => { for (let k = 0; k < 10; k++) __rugby.step(0.1, {}); });
    await sleep(p, 600);
    await save(p, name, { animations: 'disabled' });
    await p.close();
  }
  // a try celebration: fireworks in the scoring team's colours, the TRY board, arms up (autoplay, so no HUD hints)
  if (want('try.jpg')) {
    const p = await page(1600, 900);
    await startMatch(p, true, 'close', 'day');
    await sleep(p, 600); await hideOverlays(p);
    let got = false;
    for (let i = 0; i < 2400 && !got; i++) {
      const st = await p.evaluate(() => { __rugby.step(0.1, {}); const g = __rugby.game; return g && g.state === 'try' ? +g.stateT.toFixed(2) : -1; });
      if (st >= 0.4 && st <= 0.9) { await sleep(p, 250); got = true; }
    }
    if (got) await save(p, 'try.jpg', { animations: 'disabled' });
    else console.log('try.jpg skipped: no try in time');
    await p.close();
  }

  // ---------------------------------------------------------------- pub ladder + pint duel
  if (!process.env.ONLY_MATCH && (want('pub.jpg') || want('pint.jpg'))) {
    const p = await page();
    await waitReady(p);
    await p.evaluate(() => document.querySelector('.tile-pint').click()); await sleep(p, 1200);
    // the ladder renders one 3D portrait per frame — wait for them all
    for (let i = 0; i < 30; i++) {
      const done = await p.evaluate(() => { const a = document.querySelectorAll('#pint img[data-pub-pic]'), b = document.querySelectorAll('#pint img[data-pub-pic].ready'); return a.length && a.length === b.length; });
      if (done) break;
      await sleep(p, 500);
    }
    await sleep(p, 500);
    if (want('pub.jpg')) await save(p, 'pub.jpg', { animations: 'disabled' });
    if (want('pint.jpg')) {
      await p.evaluate(() => __rugby.startPint('cpu', 'normal', { opponent: 'kevin' })); await sleep(p, 2500);
      await p.evaluate(() => { window.__pint.key('Space'); __pint.step(3, [1, 1]); __pint.step(2.2, [1, 1]); }); await sleep(p, 600);
      await save(p, 'pint.jpg', { animations: 'disabled' });
    }
    await p.close();
  }

  // ---------------------------------------------------------------- og.jpg (1200x630): best action shot, center-cropped 40:21 + navy scrim
  if (want('og.jpg')) {
    const src = fs.existsSync(path.join(OUT, 'try.jpg')) ? 'try.jpg' : 'match-close.jpg';
    const p = await b.newPage({ viewport: { width: 400, height: 300 } });
    await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
    const data = await p.evaluate(async (f) => {
      const img = new Image();
      img.src = f;
      await new Promise((ok, ko) => { img.onload = ok; img.onerror = ko; });
      const W = 1200, H = 630, c = document.createElement('canvas'); c.width = W; c.height = H;
      const g = c.getContext('2d');
      const s = Math.max(W / img.width, H / img.height); // cover-crop to 40:21, centered
      g.drawImage(img, (W - img.width * s) / 2, (H - img.height * s) / 2, img.width * s, img.height * s);
      const grad = g.createLinearGradient(0, 0, W * .85, 0); // navy scrim, heavier on the left where the text sits
      grad.addColorStop(0, 'rgba(10,14,26,.88)'); grad.addColorStop(.45, 'rgba(10,14,26,.45)'); grad.addColorStop(1, 'rgba(10,14,26,0)');
      g.fillStyle = grad; g.fillRect(0, 0, W, H);
      const bot = g.createLinearGradient(0, H * .55, 0, H);
      bot.addColorStop(0, 'rgba(10,14,26,0)'); bot.addColorStop(1, 'rgba(10,14,26,.55)');
      g.fillStyle = bot; g.fillRect(0, 0, W, H);
      return c.toDataURL('image/jpeg', 0.86).split(',')[1];
    }, new URL(`/assets/site/${src}`, BASE).href);
    fs.writeFileSync(path.join(OUT, 'og.jpg'), Buffer.from(data, 'base64'));
    console.log(`og.jpg built from ${src}`);
    await p.close();
  }

  await b.close();
  console.log('done');
})().catch((e) => { console.error(e); process.exit(1); });
