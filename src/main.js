// Input, match lifecycle, rewards, game loop. Menus live in ui.js.
(function () {
  'use strict';
  const R = globalThis.Rugby;
  const { Game, Renderer, Audio, UI, Save } = R;
  const canvas = document.getElementById('game');
  // 3D (three.js) when WebGL is available, else the 2D canvas renderer
  const renderer = R.Renderer3D ? R.Renderer3D.create(canvas, Renderer) : new Renderer(canvas);
  const audio = new Audio();
  const $ = (id) => document.getElementById(id);

  // mode: 'menu' (screens over an exhibition match), 'game' (a match), 'pint' (mini-game)
  let game = null, paused = false, mode = 'menu', endShown = false, lastMatch = null, pint = null, prevState = '', practice = false, endInfo = null;
  // presentation: try replays, commentary, pre-match line-up card
  const BC = R.Broadcast, replay = new BC.Replay(), comm = new BC.Commentary();
  let replaying = null, intro = false, slowmo = 0;
  let walkout = false; // tunnel walk-out cinematic (renderer.walkout) before the line-up card

  // ---------- input ----------
  const down = new Set(), pressed = new Set();
  const GAME_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyJ', 'KeyK', 'KeyL', 'KeyE', 'KeyF', 'KeyG', 'ShiftLeft', 'ShiftRight', 'Enter'];
  addEventListener('keydown', (e) => {
    audio.init();
    renderer.padMode = false;
    if (e.code === 'KeyM' && !e.repeat) toggleMute();
    if (mode !== 'game') return;
    if (GAME_KEYS.includes(e.code)) e.preventDefault();
    if (!e.repeat) pressed.add(e.code);
    down.add(e.code);
    if (walkout && !e.repeat) { skipWalkout(); pressed.clear(); return; }
    if (intro && (e.code === 'Space' || e.code === 'Enter') && !e.repeat) { closeIntro(); pressed.clear(); return; }
    if (replaying && (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') && !e.repeat) { stopReplay(); pressed.clear(); return; }
    if ((e.code === 'KeyP' || e.code === 'Escape') && !e.repeat) togglePause();
  });
  addEventListener('keyup', (e) => down.delete(e.code));
  canvas.addEventListener('pointerdown', () => { audio.init(); if (walkout) { skipWalkout(); return; } if (replaying) { stopReplay(); return; } if (mode === 'game') pressed.add('Enter'); });
  addEventListener('blur', () => down.clear());
  addEventListener('resize', () => renderer.resize());

  // touch: virtual stick (feeds stick vector) and buttons that press/release key codes
  const touch = { mx: 0, my: 0 };
  if ('ontouchstart' in window || navigator.maxTouchPoints > 0) {
    const stick = $('stick'), knob = $('knob');
    const moveStick = (e) => {
      const r = stick.getBoundingClientRect(), t = e.targetTouches[0];
      let dx = t.clientX - (r.left + r.width / 2), dy = t.clientY - (r.top + r.height / 2);
      const m = Math.hypot(dx, dy), max = r.width / 2;
      if (m > max) { dx *= max / m; dy *= max / m; }
      touch.mx = dx / max; touch.my = dy / max;
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      e.preventDefault();
    };
    stick.addEventListener('touchstart', (e) => { audio.init(); moveStick(e); }, { passive: false });
    stick.addEventListener('touchmove', moveStick, { passive: false });
    stick.addEventListener('touchend', () => { touch.mx = touch.my = 0; knob.style.transform = ''; });
    for (const btn of document.querySelectorAll('#touch button')) {
      const code = btn.dataset.k;
      btn.addEventListener('touchstart', (e) => { e.preventDefault(); audio.init(); pressed.add(code); down.add(code); btn.classList.add('on'); }, { passive: false });
      btn.addEventListener('touchend', (e) => { e.preventDefault(); down.delete(code); btn.classList.remove('on'); }, { passive: false });
    }
  }

  let padPrev = [];
  function readInput() {
    const k = (c) => down.has(c), p = (c) => pressed.has(c);
    let mx = (k('ArrowRight') || k('KeyD') ? 1 : 0) - (k('ArrowLeft') || k('KeyA') ? 1 : 0);
    let my = (k('ArrowDown') || k('KeyS') ? 1 : 0) - (k('ArrowUp') || k('KeyW') ? 1 : 0);
    if (touch.mx || touch.my) { mx = touch.mx; my = touch.my; }
    const inp = {
      mx, my,
      sprint: k('ShiftLeft') || k('ShiftRight'),
      passSmart: p('Space'), switch: p('Space'),
      passUp: p('KeyJ'), passDown: p('KeyK'),
      kickHeld: k('KeyL'), dive: p('KeyL'), sidestep: p('KeyE'), fend: p('KeyF'), grubber: p('KeyG'),
      confirm: p('Space') || p('Enter'),
    };
    // gamepad: left stick, A pass/switch, LB/RB directional pass, X kick/dive, B sidestep, triggers sprint, Start pause
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && Array.from(pads).find((g) => g);
    if (gp && mode === 'game') {
      const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
      if (Math.hypot(ax, ay) > 0.2) { inp.mx = ax; inp.my = ay; }
      const b = (i) => gp.buttons[i] && gp.buttons[i].pressed;
      const bp = (i) => b(i) && !padPrev[i];
      if (b(14)) inp.mx = -1; if (b(15)) inp.mx = 1; if (b(12)) inp.my = -1; if (b(13)) inp.my = 1;
      inp.sprint = inp.sprint || b(7) || b(6);
      if (bp(0)) { inp.passSmart = inp.switch = inp.confirm = true; }
      if (bp(4)) inp.passUp = true;
      if (bp(5)) inp.passDown = true;
      if (b(2)) inp.kickHeld = true;
      if (bp(2)) inp.dive = true;
      if (bp(1)) inp.sidestep = true;
      if (bp(3)) inp.fend = true;
      if (bp(10)) inp.grubber = true;
      if (gp.buttons.some((x) => x.pressed) || Math.hypot(ax, ay) > 0.3) renderer.padMode = true;
      if (bp(9)) togglePause();
      if (walkout && gp.buttons.some((x, i) => x.pressed && !padPrev[i])) skipWalkout();
      padPrev = gp.buttons.map((x) => x.pressed);
    }
    // rotated portrait camera: stick up = attack direction, stick right = across the pitch
    if (renderer.rotated) { const a = renderer.rotated, sx = inp.mx, sy = inp.my; inp.mx = -sy * a; inp.my = sx * a; }
    renderer.aimY = inp.my;
    return inp;
  }

  // ---------- sound settings ----------
  function toggleMute() {
    audio.setMuted(!audio.muted);
    Save.set('sfxMuted', audio.muted);
    if (UI.syncSettings) UI.syncSettings();
  }
  // sound/music controls live in the Settings screen (ui.js / settings.js)
  if (audio.setMusicVolume) audio.setMusicVolume(Save.data.musicVol);
  if (Save.data.sfxMuted) audio.setMuted(true);
  const music = (t) => audio.music && audio.music(t);

  // ---------- kit clash: give the away side a contrasting kit ----------
  const rgb = (h) => { const n = parseInt(h.replace('#', '').padEnd(6, '0').slice(0, 6), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const cdist = (a, b) => { const x = rgb(a), y = rgb(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
  function awayKit(home, away) {
    const hc = [home.colors.primary, home.colors.secondary || home.colors.primary];
    const gap = (c) => Math.min(...hc.map((h) => cdist(h, c)));
    if (gap(away.colors.primary) > 150) return away;
    // change strip: whichever candidate stands furthest from both home colours
    const cands = [away.colors.secondary, '#ffffff', '#16181d', '#13213f', '#b01c2e', '#f2c230', '#1f7a3a'].filter(Boolean);
    const alt = cands.reduce((a, c) => (gap(c) > gap(a) ? c : a));
    const trim = [away.colors.primary, '#ffffff', '#111111'].reduce((a, c) => (cdist(c, alt) > cdist(a, alt) ? c : a));
    return Object.assign({}, away, { colors: Object.assign({}, away.colors, { primary: alt, secondary: trim, socks: alt, shorts: cdist(alt, '#111111') > 200 ? '#111111' : '#ffffff' }) });
  }

  // ---------- match lifecycle ----------
  function startMatch(teamA, teamB, s, autopilot = false) {
    audio.init();
    lastMatch = { teamA, teamB, s, autopilot, onEnd: s.onEnd };
    practice = s.practice != null; endInfo = null;
    game = new Game({ teams: [teamA, awayKit(teamA, teamB)], difficulty: s.difficulty, halfLength: s.halfLength, timeScale: s.timeScale, autopilot, knockout: !!s.knockout, weather: autopilot ? 'clear' : s.weather || Save.data.weather || 'auto' });
    mode = 'game'; paused = false; endShown = false; prevState = '';
    UI.hideAll();
    for (const id of ['pause', 'end']) $(id).classList.add('hidden');
    $('touch').classList.toggle('hidden', autopilot);
    renderer.touchUI = !autopilot && getComputedStyle($('touch')).display !== 'none';
    renderer.popups = []; renderer.particles = [];
    renderer.cam.x = 60; renderer.cam.y = 35;
    renderer.popup(`${teamA.short} v ${teamB.short}`, null);
    music('match');
    if (audio.stinger) audio.stinger('kickoff');
    replay.reset(); replaying = null; renderer.replayCam = null; comm.next = 0;
    if (practice) R.Practice.attach(game, s.practice, { exit: (screen) => toMenu(screen), cheer: () => audio.play('coin'), coin: () => audio.play('coin') });
    else if (!autopilot) startWalkout();
  }

  // ---------- walk-out: both teams come out of the tunnel (renderer cinematic), then the line-up card ----------
  function startWalkout() {
    if (!renderer.walkout) { showIntro(); return; }
    walkout = true; paused = true;
    renderer.walkout(game, () => { if (!walkout) return; walkout = false; showIntro(); });
  }
  function skipWalkout() { if (walkout && renderer.walkoutEnd) renderer.walkoutEnd(); }

  function showIntro() {
    let el = $('intro');
    if (!el) { el = document.createElement('div'); el.id = 'intro'; el.className = 'overlay intro'; document.body.appendChild(el); }
    el.innerHTML = BC.introHTML(game);
    el.classList.remove('hidden');
    paused = true; intro = true;
    el.onclick = closeIntro;
  }
  function closeIntro() {
    if (!intro) return;
    intro = false;
    $('intro').classList.add('hidden');
    if (!Save.data.tutorialDone) $('help').classList.remove('hidden');
    else paused = false;
  }

  // instant replay of the last seconds before a try, then back to the match
  function startReplay() {
    const clip = replay.clip(game.time);
    if (!clip) return;
    replaying = { clip, t: clip.t0 };
    renderer.replayCam = { side: Math.random() < 0.5 ? -1 : 1 };
    renderer.snap = true;
  }
  function stopReplay() {
    replaying = null; renderer.replayCam = null; renderer.snap = true;
  }

  function toMenu(screen = 'hub') {
    if (pint) { pint.destroy(); pint = null; $('pintStage').classList.add('hidden'); }
    mode = 'menu'; paused = false; practice = false; if (R.Practice) R.Practice.stop();
    $('touch').classList.add('hidden');
    renderer.touchUI = false;
    for (const id of ['pause', 'end', 'help']) $(id).classList.add('hidden');
    if ($('intro')) $('intro').classList.add('hidden');
    intro = false; replaying = null; renderer.replayCam = null;
    if (walkout) { walkout = false; if (renderer.walkoutEnd) renderer.walkoutEnd(true); }
    // an exhibition match plays behind the menus
    const pool = R.ALL_TEAMS.length ? R.ALL_TEAMS : [null, null];
    const a = pool[Math.floor(Math.random() * pool.length)], b = pool.filter((t) => t !== a)[Math.floor(Math.random() * (pool.length - 1))];
    game = new Game({ autopilot: true, halfLength: 9999, timeScale: 0.75, teams: a && b ? [a, awayKit(a, b)] : undefined });
    UI.show(screen);
  }

  function togglePause() {
    if (!game || game.state === 'fulltime' || intro || walkout) return;
    paused = !paused;
    $('pause').classList.toggle('hidden', !paused);
  }

  function showEnd() {
    endShown = true;
    const g = game, s = g.stats;
    const [a, b] = [g.teams[0].score, g.teams[1].score];
    $('sA').textContent = a; $('sB').textContent = b;
    $('nA').textContent = g.teamDefs[0].short; $('nB').textContent = g.teamDefs[1].short;
    $('endTitle').textContent = g.autopilot ? 'FULL TIME' : a > b ? 'VICTORY!' : a < b ? 'DEFEAT' : 'DRAW';
    if (audio.stinger) audio.stinger(g.autopilot ? 'win' : a > b ? 'win' : a < b ? 'loss' : 'draw');
    // rewards
    const rw = $('reward');
    if (!g.autopilot) {
      const result = a > b ? 'win' : a < b ? 'loss' : 'draw';
      const r = R.matchReward({ won: a > b, draw: a === b, tries: g.teams[0].tries, difficulty: g.diffName });
      Save.record(result);
      Save.addCredits(r.total);
      rw.classList.remove('hidden');
      rw.innerHTML = `<div class="rw-total"><i class="coin"></i>+<span id="rwNum">0</span> credits</div>
        <div class="rw-parts">${r.parts.map((p) => `${p[0]} ${p[1]}`).join(' · ')}${r.mult !== 1 ? ` · ×${r.mult} ${g.diffName}` : ''} — balance ${Save.credits}</div>`;
      let n = 0; const step = Math.max(1, Math.round(r.total / 30));
      const tick = setInterval(() => { n = Math.min(r.total, n + step); const el = $('rwNum'); if (el) el.textContent = n; if (n >= r.total) clearInterval(tick); }, 30);
      setTimeout(() => audio.play('coin'), 400);
    } else rw.classList.add('hidden');
    // optional per-match hook (tournament): may override the title, add a note and turn "Play again" into "Continue"
    endInfo = null;
    if (!g.autopilot && lastMatch && lastMatch.onEnd) {
      try { endInfo = lastMatch.onEnd({ scores: [a, b], tries: [g.teams[0].tries, g.teams[1].tries], teams: g.teamDefs, game: g }) || null; } catch (err) { console.error(err); }
    }
    if (endInfo && endInfo.title) $('endTitle').textContent = endInfo.title;
    $('again').textContent = endInfo && endInfo.button || 'PLAY AGAIN';
    const note = $('endNote');
    note.classList.toggle('hidden', !(endInfo && endInfo.note));
    note.innerHTML = endInfo && endInfo.note || '';
    const tot = s[0].possession + s[1].possession || 1;
    const rows = [
      ['Tries', g.teams[0].tries, g.teams[1].tries],
      ['Possession', Math.round((s[0].possession / tot) * 100) + '%', Math.round((s[1].possession / tot) * 100) + '%'],
      ['Passes', s[0].passes, s[1].passes],
      ['Tackles made', s[0].tackles, s[1].tackles],
      ['Tackles missed', s[0].missed, s[1].missed],
      ['Metres gained', Math.round(Math.max(0, s[0].metres)), Math.round(Math.max(0, s[1].metres))],
      ['Line breaks', s[0].linebreaks, s[1].linebreaks],
      ['Broken tackles', s[0].breaks, s[1].breaks],
      ['Penalties won', s[0].penalties, s[1].penalties],
      ['Turnovers won', s[0].turnovers, s[1].turnovers],
    ];
    const c0 = g.teamDefs[0].colors.primary, c1 = g.teamDefs[1].colors.primary;
    $('stats').innerHTML = `<tr><td style="color:${c0}">${g.teamDefs[0].short}</td><td></td><td style="color:${c1}">${g.teamDefs[1].short}</td></tr>` +
      rows.map((r) => `<tr><td>${r[1]}</td><td>${r[0]}</td><td>${r[2]}</td></tr>`).join('');
    let pm = $('potm');
    if (!pm) { pm = document.createElement('div'); pm.id = 'potm'; $('stats').before(pm); }
    pm.innerHTML = BC.potmHTML(g);
    $('end').classList.remove('hidden');
  }

  $('resume').onclick = () => togglePause();
  $('quit').onclick = () => toMenu(practice ? 'training' : 'hub');
  $('again').onclick = () => { if (endInfo && endInfo.onContinue) endInfo.onContinue(); else if (lastMatch) startMatch(lastMatch.teamA, lastMatch.teamB, lastMatch.s, lastMatch.autopilot); };
  $('menuBtn').onclick = () => toMenu();
  $('demo').onclick = () => { const t = R.ALL_TEAMS; startMatch(t[0], t[t.length - 1], { difficulty: 'normal', halfLength: 120, timeScale: 0.75 }, true); };
  $('howto').onclick = () => $('help').classList.remove('hidden');
  $('pauseHelp').onclick = () => $('help').classList.remove('hidden');
  $('helpTrain').onclick = () => { $('help').classList.add('hidden'); toMenu('training'); };
  $('helpClose').onclick = () => {
    $('help').classList.add('hidden');
    if (mode === 'game' && !Save.data.tutorialDone) { Save.set('tutorialDone', true); paused = false; }
  };

  // ---------- 3ème mi-temps ----------
  function startPint(pmode, pdiff) {
    audio.init();
    if (!R.PintGame) { UI.toast('Mini-game not available'); return; }
    mode = 'pint';
    UI.hideAll();
    const stage = $('pintStage');
    stage.classList.remove('hidden');
    music('pint');
    pint = new R.PintGame(stage, {
      mode: pmode, difficulty: pdiff || 'normal', audio,
      names: pmode === 'cpu' ? ['Toi', 'Jean-Mi'] : ['Joueur 1', 'Joueur 2'],
      colors: ['#3B6CFF', '#E5484D'],
      onFinish(res) {
        if (pmode !== 'cpu') return;
        // the bar ladder pays per regular (first wins x2, achievements on top); 15/5 for the old 2D game
        const won = res.winner === 0, gain = res.reward != null ? res.reward : (won ? 15 : 5);
        Save.addCredits(gain);
        UI.toast(won ? `Santé ! +${gain} crédits` : `Perdu… +${gain} crédits pour l'effort`);
        audio.play('coin');
      },
      onQuit() { toMenu('pint'); },
    });
  }

  UI.init({ audio, startMatch, startPint, renderer, toMenu });

  // gamepad rumble, where the browser supports it
  function rumble(strength, ms) {
    try {
      const gp = navigator.getGamepads && Array.from(navigator.getGamepads()).find((g) => g && g.vibrationActuator);
      if (gp) gp.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength * 0.6 });
    } catch (e) { /* no rumble */ }
  }

  // ---------- events → sound/popups ----------
  function handleEvents() {
    for (const e of game.drainEvents()) {
      if (mode !== 'game') continue;
      if (e.type === 'popup') renderer.popup(e.text, e.team, e.big);
      if (e.type === 'tackle' && e.big && !game.autopilot) { slowmo = 0.32; rumble(0.8, 220); }
      if (e.type === 'tackle' && !e.big && !game.autopilot) rumble(0.35, 90);
      if (e.type === 'try' && !game.autopilot) rumble(e.team === 0 ? 0.6 : 0.3, 400);
      if (e.type === 'tackle') { renderer.shake = e.big ? 0.8 : 0.4; renderer.burst(e.x, e.y, 10, '#c9b48a'); }
      if (e.type === 'try') { renderer.shake = 1; renderer.burst(e.x, e.y, 40, game.teamDefs[e.team].colors.primary); if (renderer.celebrate) { const c = game.teamDefs[e.team].colors; renderer.celebrate(e.x, [c.primary, c.secondary || '#ffffff', '#ffffff']); } }
      if (e.type === 'break') renderer.burst(e.x, e.y, 6, '#ffffff');
      if (e.type === 'sidestep') renderer.burst(e.x, e.y, 5, '#d9f0c0');
      if (e.type === 'possession' && !game.autopilot) renderer.banner(e.team === 0 ? 'YOUR BALL — ATTACK!' : 'DEFEND!', e.team === 0 ? game.teamDefs[0].colors.primary : '#ff5a5f');
      if (e.type === 'nopass' && !game.autopilot) renderer.popup('NOBODY BEHIND YOU TO PASS TO', null);
      if (renderer.commentary && !game.autopilot && !practice && Save.data.commentary !== false) {
        const line = comm.line(e, game, game.time);
        if (line) renderer.commentary(line, e.team != null ? game.teamDefs[e.team].colors.primary : null);
      }
      audio.play(e.type, e);
    }
    if (mode === 'game' && game.state !== prevState) {
      if (game.state === 'halftime' && audio.stinger) audio.stinger('halftime');
      if (game.state === 'halftime' && renderer.commentary && !game.autopilot) renderer.commentary(`Half time: ${game.teamDefs[0].name} ${game.teams[0].score} – ${game.teams[1].score} ${game.teamDefs[1].name}`);
      prevState = game.state;
    }
    // crowd excitement: proximity of the ball to either try line
    const b = game.ball;
    const near = Math.max(0, 1 - Math.min(Math.abs(b.x - 10), Math.abs(b.x - 110)) / 30);
    audio.crowd(mode !== 'game' ? 0.08 : game.state === 'try' ? 1 : 0.15 + near * 0.6);
  }

  function hint() {
    const g = game;
    if (mode !== 'game' || g.autopilot || practice) return '';
    if (g.state === 'kickoff') return g.kickoffTeam === 0 ? 'Kick-off — chase the ball!' : 'Kick-off — get under the ball and catch it';
    if (g.state === 'ruck') return g.ruck.team === 0 ? 'Ruck — your scrum-half will pick the ball up' : 'Ruck — stay behind the dashed offside line';
    if (g.state !== 'play') return '';
    const c = g.controlled;
    if (g.ball.carrier && c === g.ball.carrier) return 'Run to the try line ▶ · SPACE pass · E sidestep · F hand-off · hold L kick · SHIFT sprint';
    if (g.ball.state === 'air' && g.ball.kicked) return 'Get under the ball (white circle) to catch it';
    if (g.possessionTeam() === 1) return 'Run into the ball carrier to tackle · L dive · SPACE switch player';
    return 'Support the attack · SPACE switch player';
  }

  // debug hook for automated playtesting: step the sim and render without rAF
  const ONE_SHOT_OFF = { passSmart: false, switch: false, passUp: false, passDown: false, dive: false, sidestep: false, confirm: false, grubber: false };
  window.__rugby = {
    get game() { return game; }, renderer, audio,
    step(sec, inp = {}) {
      if (walkout) { renderer.draw(game, sec, {}); return; }
      if (replaying) { replaying.t += sec * 0.6; if (replaying.t >= replaying.clip.t1) stopReplay(); else { renderer.draw(replay.proxy(game, replaying.clip, replaying.t), sec, {}); return; } }
      const n = Math.round(sec / STEP);
      for (let i = 0; i < n; i++) { game.update(STEP, i === 0 ? inp : Object.assign({}, inp, ONE_SHOT_OFF)); if (practice) R.Practice.tick(game, STEP); if (i % 2 === 0 && !game.autopilot) replay.record(game); }
      handleEvents();
      if (!game.autopilot && game.state === 'try' && game.stateT > 1.3 && !game.tryReplayed) { game.tryReplayed = true; startReplay(); }
      renderer.draw(game, sec, { hint: hint() });
    },
    get replaying() { return replaying; }, get walkout() { return walkout; },
    closeIntro: () => { skipWalkout(); closeIntro(); }, skipWalkout,
    startMatch, toMenu, startPint,
  };

  // ---------- loop ----------
  const STEP = 1 / 120;
  let last = performance.now(), acc = 0;
  toMenu();
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (mode === 'game' && replaying && !paused) {
      // playing back a try: the match itself is frozen meanwhile
      readInput(); pressed.clear();
      replaying.t += dt * 0.6;
      if (replaying.t >= replaying.clip.t1) stopReplay();
      else { renderer.draw(replay.proxy(game, replaying.clip, replaying.t), dt, {}); requestAnimationFrame(frame); return; }
    }
    if (mode !== 'pint') {
      const inp = mode === 'game' ? readInput() : {};
      if (!paused) {
        // big hits play out in a short slow-motion beat
        acc += slowmo > 0 ? dt * 0.3 : dt;
        slowmo = Math.max(0, slowmo - dt);
        let first = true;
        while (acc >= STEP) {
          // one-shot actions apply to the first sub-step only
          game.update(STEP, first ? inp : Object.assign({}, inp, ONE_SHOT_OFF));
          first = false;
          if (practice) R.Practice.tick(game, STEP);
          acc -= STEP;
        }
        // one-shot presses survive frames that ran no sub-step (high refresh rates)
        if (!first) pressed.clear();
        handleEvents();
        if (mode === 'game' && !game.autopilot) {
          replay.record(game);
          if (game.state === 'try' && game.stateT > 1.3 && !game.tryReplayed && !practice && Save.data.replays !== false) { game.tryReplayed = true; startReplay(); }
          if (game.state !== 'try') game.tryReplayed = false;
        }
      } else pressed.clear();
      renderer.menuMode = mode === 'menu';
      // lead: physics time not yet simulated, so the renderer can extrapolate between fixed steps
      renderer.draw(game, paused && !walkout ? 0 : dt, { hint: hint(), lead: paused ? 0 : acc * (slowmo > 0 ? 0.3 : 1) * (game.timeScale || 1) });
      if (mode === 'game' && game.state === 'fulltime' && !endShown && game.stateT > 1.5) showEnd();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
