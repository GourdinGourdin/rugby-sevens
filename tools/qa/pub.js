// Pub (3ème mi-temps) visual QA: plays scripted duels with deterministic __pint.step frames and saves jpgs.
//   python3 -m http.server 8811 &   node tools/qa/pub.js [prefix] [scenario,...]
// Env: GAME_URL (default http://localhost:8811/?nosw), OUT (default docs/qa/pub), W/H viewport.
// Scenarios: intro, drink (6-frame strip), choke, result, extras, phone, duo, shots, girafe, lose, matchwin, flat.
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require(path.join(__dirname, '..', '..', '..', '..', '..', 'node_modules', 'playwright'))); }
const fs = require('fs');
const OUT = process.env.OUT || path.join(__dirname, '..', '..', 'docs', 'qa', 'pub');
const BASE = process.env.GAME_URL || 'http://localhost:8811/?nosw';
const PREFIX = process.argv[2] || 'shot';
const ONLY = (process.argv[3] || '').split(',').filter(Boolean);
const want = (n) => !ONLY.length || ONLY.includes(n);
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const GL_ARGS = (process.env.GL_ARGS || '--use-angle=metal,--enable-webgl,--ignore-gpu-blocklist').split(',');
  const b = await chromium.launch({ args: GL_ARGS });
  const open = async (w, h, url, mobile) => {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: !!mobile, hasTouch: !!mobile });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
    p.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });
    await p.addInitScript(() => { try { const k = 'rugby7.save.v1', d = JSON.parse(localStorage.getItem(k) || '{}');
      localStorage.setItem(k, JSON.stringify(Object.assign({ credits: 2400 }, d, { welcomed: true, tutorialDone: true, sfxMuted: true, musicVol: 0,
        pint: { tut: true, beaten: { kevin: { normal: 1 }, titi: { normal: 1 }, seb: { normal: 1 }, doc: { normal: 1 }, bernard: { normal: 1 } }, ach: {}, wins: 5, duels: 6, best: {} },
        daily: { last: new Date().toISOString().slice(0, 10), streak: 3 } }))); } catch (e) {} });
    await p.goto(url || BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await p.waitForFunction(() => window.Rugby && Rugby.Athlete && window.__rugby, null, { timeout: 120000 });
    await p.evaluate(() => Rugby.Athlete.ready && Rugby.Athlete.ready().catch(() => 0));
    // skip the boot intro (a click skips it), then wait for it to clear
    await p.evaluate(() => { const b = document.getElementById('boot'); if (b) b.dispatchEvent(new Event('pointerdown')); });
    await p.waitForFunction(() => { const b = document.getElementById('boot'); return !b || b.classList.contains('done'); }, null, { timeout: 20000 }).catch(() => console.log('boot intro still up'));
    await p.waitForTimeout(1500);
    return p;
  };
  const shot = (p, name) => p.screenshot({ path: path.join(OUT, `${PREFIX}-${name}.jpg`), type: 'jpeg', quality: 82 }).then(() => console.log('saved', `${PREFIX}-${name}.jpg`));
  const start = (p, opp, fmt, mode, diff) => p.evaluate(([o, f, m, df]) => { __rugby.startPint(m || 'cpu', df || 'normal', m === 'duo' ? { format: f } : { opponent: o, format: f }); }, [opp, fmt, mode, diff]);
  const step = (p, sec, pr) => p.evaluate(([s, r]) => __pint.step(s, r), [sec, pr || [0, 0]]);
  const key = (p, code) => p.evaluate((c) => __pint.key(c), code);
  // from versus to the start of drinking
  const toDrink = async (p, duo) => {
    if (!duo) { await step(p, 1.6); await key(p, 'Space'); }
    await step(p, 1.6); await key(p, 'Space'); // ready -> countdown
    await step(p, 2.3); // BOIS !
  };
  // a steady 6.5 taps/s for player 0 (in the band), the opponent per arg
  const drinkFor = (p, sec, opp) => step(p, sec, [Math.round(sec * 6.5), Math.round(sec * (opp == null ? 6 : opp))]);
  // drinks a whole round for player 0 with breathing pauses (wins against a slow opponent)
  const drinkRound = async (p, opp) => {
    for (let k = 0; k < 40; k++) {
      let r = await step(p, 0.9, [6, Math.round(0.9 * opp)]); if (r.phase !== 'drinking') return r;
      r = await step(p, 0.45, [0, Math.round(0.45 * opp)]); if (r.phase !== 'drinking') return r;
    }
  };

  const pD = await open(+process.env.W || 1280, +process.env.H || 800);
  if (want('intro')) {
    await start(pD, 'kevin');
    await step(pD, 0.3); await shot(pD, 'intro-versus-a');
    await step(pD, 1.4); await shot(pD, 'intro-versus-b');
    await key(pD, 'Space'); await step(pD, 1.6); await shot(pD, 'intro-ready');
    await key(pD, 'Space'); await step(pD, 1.2); await shot(pD, 'intro-countdown');
    await step(pD, 1.1); await shot(pD, 'intro-bois');
  }
  if (want('drink')) {
    await start(pD, 'titi'); await toDrink(pD);
    for (let k = 0; k < 6; k++) { await drinkFor(pD, k ? 0.55 : 0.25); await shot(pD, 'drink-' + k); }
  }
  if (want('choke')) {
    await start(pD, 'seb'); await toDrink(pD);
    await step(pD, 2.5, [30, 14]); await shot(pD, 'hiccup');
    for (let k = 0; k < 6; k++) { const r = await step(pD, 0.7, [5, 4]); if (r.phase !== 'drinking') break; }
    await shot(pD, 'choke');
  }
  if (want('result')) {
    await start(pD, 'kevin'); await toDrink(pD);
    await drinkRound(pD, 2);
    await step(pD, 0.3); await shot(pD, 'finish-a');
    await step(pD, 0.8); await shot(pD, 'finish-b');
    await step(pD, 1.0); await shot(pD, 'roundend-a');
    await step(pD, 2.0); await shot(pD, 'roundend-b');
  }
  if (want('lose')) {
    await start(pD, 'jeanmi', 'classique'); await toDrink(pD);
    for (let k = 0; k < 60; k++) { const r = await step(pD, 0.5, [1, 4]); if (r.phase !== 'drinking') break; }
    await step(pD, 1.4); await shot(pD, 'lose-roundend-a');
    await step(pD, 2.5); await shot(pD, 'lose-roundend-b');
  }
  if (want('matchwin')) {
    // a full three-round match in duo (both drinkers scripted: player 2 sips slowly), then the winner's hero shot
    await start(pD, null, 'classique', 'duo');
    for (let round = 0; round < 3; round++) {
      await toDrink(pD, true);
      await drinkRound(pD, 2);
      const r = await step(pD, 1.4);
      if (r.phase === 'matchEnd') break;
      await key(pD, 'Space'); await step(pD, 0.2);
    }
    await step(pD, 0.6); await shot(pD, 'matchend-a');
    await step(pD, 2.0); await shot(pD, 'matchend-b');
    await step(pD, 3.0); await shot(pD, 'matchend-c');
  }
  if (want('shots')) {
    await start(pD, 'seb', 'shooters'); await toDrink(pD);
    for (let k = 0; k < 8; k++) { await step(pD, 0.35, [1, 1]); if (k === 1 || k === 4) await shot(pD, 'shots-' + k); }
  }
  if (want('girafe')) {
    await start(pD, 'bernard', 'marathon'); await toDrink(pD);
    await drinkFor(pD, 2.0); await shot(pD, 'girafe-a');
    await drinkFor(pD, 3.0); await shot(pD, 'girafe-b');
  }
  if (want('duo')) {
    await start(pD, null, 'classique', 'duo'); await step(pD, 0.4); await shot(pD, 'duo-ready');
    await toDrink(pD, true); await drinkFor(pD, 1.5, 6.5); await shot(pD, 'duo-drink');
  }
  if (want('extras')) {
    await start(pD, 'doc'); await step(pD, 0.5);
    for (const [n, c] of [['l', [-2.0, 1.5, 1.4, -2.6, 1.15, -0.8]], ['r', [2.0, 1.5, 1.4, 2.6, 1.15, -0.8]], ['back', [0, 1.6, 1.6, 0, 1.1, -2.6]]]) {
      await pD.evaluate((cc) => __pint.cam(...cc), c); await shot(pD, 'extras-' + n);
    }
    await pD.evaluate(() => __pint.cam());
    // close-ups of the two drinkers' hands holding the glass
    await toDrink(pD); await drinkFor(pD, 0.8);
    await pD.evaluate(() => { const g = __pint.game.drinkers[0].rig.bone.hand_L.getWorldPosition(new THREE.Vector3()); __pint.cam(g.x + 0.25, g.y + 0.1, g.z + 0.55, g.x, g.y, g.z); });
    await shot(pD, 'hand-p0');
    await pD.evaluate(() => { const g = __pint.game.drinkers[1].rig.bone.hand_R.getWorldPosition(new THREE.Vector3()); __pint.cam(g.x - 0.25, g.y + 0.1, g.z + 0.55, g.x, g.y, g.z); });
    await shot(pD, 'hand-p1');
    await pD.evaluate(() => __pint.cam());
  }
  if (want('strip')) {
    // one whole drink, glass on the table to glass slammed down: reach, lift, chug, cul sec, last gulp, celebration
    await start(pD, 'kevin', null, null, 'easy'); await step(pD, 1.6); await key(pD, 'Space'); await step(pD, 1.6); await key(pD, 'Space');
    await step(pD, 1.2); await shot(pD, 'strip-0');
    await step(pD, 1.25); await shot(pD, 'strip-1');
    await step(pD, 1.2, [7, 0]); await shot(pD, 'strip-2');
    let r;
    for (let k = 0; k < 30; k++) { r = await step(pD, 0.3, [2, 0]); if (r.level[0] < 0.18 || r.phase !== 'drinking') break; }
    await shot(pD, 'strip-3');
    for (let k = 0; k < 30; k++) { r = await step(pD, 0.45, [3, 0]); if (r.phase !== 'drinking') break; if (k % 2) await step(pD, 0.4); }
    await step(pD, 0.2); await shot(pD, 'strip-4');
    await step(pD, 1.6); await shot(pD, 'strip-5');
  }
  if (want('crowd')) {
    // every regular at the bar from his front; then the pint holders mid-sip, then everybody cheering
    await start(pD, 'doc'); await step(pD, 2.0);
    const n = await pD.evaluate(() => __pint.game.crowd.list.length);
    const look = (i) => pD.evaluate((i) => {
      const g = __pint.game, c = g.crowd.list[i], p = c.rig.bone.spine_003.getWorldPosition(new THREE.Vector3()), ry = c.ry;
      g.hud.root.style.display = 'none';
      g.camera.position.set(p.x + Math.sin(ry) * 1.7, p.y + 0.15, p.z + Math.cos(ry) * 1.7); g.camera.lookAt(p.x, p.y - 0.1, p.z); g.camera.fov = 40; g.camera.updateProjectionMatrix();
      g.gl.render(g.scene, g.camera);
    }, i);
    const sheet = async (tag) => { for (let i = 0; i < n; i++) { await look(i); await shot(pD, `crowd-${tag}-${i}`); } };
    await sheet('idle');
    await pD.evaluate(() => { for (const c of __pint.game.crowd.list) if (c.glass) { c.sip = 1.6; c.sipT = 9; } });
    await step(pD, 0.7); await sheet('sip');
    await pD.evaluate(() => { __pint.game.excite = 1; }); await step(pD, 0.6); await sheet('cheer');
    await pD.evaluate(() => { __pint.game.hud.root.style.display = ''; });
  }
  if (want('grip')) {
    // lab: drinker 0 posed with a hand-made state, seen from fixed angles (front, side, top) — the grip itself
    await start(pD, 'kevin'); await step(pD, 0.5);
    for (const [name, st, kind] of [['chest', { hold: 1 }, 'pinte'], ['mouth', { hold: 1, drink: 1, tilt: 1.2 }, 'pinte'], ['girafe', { hold: 1, drink: 1, tilt: 1.5 }, 'girafe'], ['shot', { hold: 1, drink: 1, tilt: 2.1 }, 'shot'], ['arms', { arms: 1, grip: 0 }, null], ['chestpalm', { hold: 0.85, chest: 1 }, 'pinte'], ['face', { face: 1, hold: 0.75, slump: 0.6 }, 'pinte'], ['point', { point: 1, talk: 1 }, null]]) {
      const views = await pD.evaluate(([st, kind]) => {
        const g = __pint.game, d = g.drinkers[0], S = g.glassSets[0];
        for (const k of ['demi', 'pinte', 'girafe']) S[k].visible = k === kind; S.shots.forEach((x, i) => { x.visible = kind === 'shot' && i === 0; });
        const glass = kind === 'shot' ? S.shots[0] : kind ? S[kind] : null;
        const s = Object.assign(g._mkVis(), { look: 0, grip: 1 }, st);
        for (let i = 0; i < 90; i++) { d.pose(1 / 60, 10 + i / 60, s, glass, kind === 'shot' ? g.shotSlots[0][0] : g.tableP[0], g.tmp); if (glass) glass.update(1 / 60, 0.7, 0.6, 0, null, 0); }
        g.drinkers[1].root.visible = false;
        const h = glass ? glass.g.position.clone().add(new THREE.Vector3(0, glass.H * 0.5, 0)) : d.rig.bone.spine_003.getWorldPosition(new THREE.Vector3());
        return [h.x, h.y, h.z, glass ? 0.75 : 1.8];
      }, [st, kind]);
      const [hx, hy, hz, D] = views;
      for (const [vn, c] of [['front', [hx + 0.3 * D, hy + 0.1 * D, hz + D, hx, hy, hz]], ['side', [hx + D, hy + 0.1 * D, hz + 0.1 * D, hx, hy, hz]], ['back', [hx - 0.5 * D, hy + 0.5 * D, hz - 0.8 * D, hx, hy, hz]]]) {
        await pD.evaluate((c) => { const g = __pint.game; g.camera.position.set(c[0], c[1], c[2]); g.camera.lookAt(c[3], c[4], c[5]); g.camera.fov = 40; g.camera.updateProjectionMatrix(); g.hud.root.style.display = 'none'; g.gl.render(g.scene, g.camera); }, c);
        await shot(pD, `grip-${name}-${vn}`);
      }
    }
    await pD.evaluate(() => { __pint.game.hud.root.style.display = ''; __pint.game.drinkers[1].root.visible = true; });
  }
  if (want('phone')) {
    const pP = await open(390, 844, null, true);
    await start(pP, 'kevin', null, null, 'easy'); await step(pP, 1.6); await shot(pP, 'phone-versus');
    await key(pP, 'Space'); await step(pP, 1.6); await key(pP, 'Space'); await step(pP, 2.3);
    await drinkFor(pP, 1.5); await shot(pP, 'phone-drink');
    await drinkRound(pP, 2);
    await step(pP, 2.0); await shot(pP, 'phone-result');
    await key(pP, 'Space'); await step(pP, 0.2);
    for (let round = 1; round < 3; round++) {
      await toDrink(pP, true); await drinkRound(pP, 2);
      const r = await step(pP, 1.4); if (r.phase === 'matchEnd') break;
      await key(pP, 'Space'); await step(pP, 0.2);
    }
    await step(pP, 2.0); await shot(pP, 'phone-matchend');
  }
  if (want('flat')) {
    const pF = await open(1280, 800, BASE + '&2d');
    await start(pF, 'kevin'); await step(pF, 1.6); await key(pF, 'Space'); await step(pF, 1.6); await key(pF, 'Space'); await step(pF, 2.3);
    await drinkFor(pF, 1.5); await shot(pF, 'flat-drink');
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
