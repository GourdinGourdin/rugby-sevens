// Input, menus, game loop.
(function () {
  'use strict';
  const { Game, Renderer, Audio } = globalThis.Rugby;
  const canvas = document.getElementById('game');
  const renderer = new Renderer(canvas);
  const audio = new Audio();
  const $ = (id) => document.getElementById(id);

  let game = null, paused = false, mode = 'menu', settings = { difficulty: 'normal', halfLength: 180 };
  let endShown = false;

  // ---------- input ----------
  const down = new Set(), pressed = new Set();
  const GAME_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyJ', 'KeyK', 'KeyL', 'KeyE', 'ShiftLeft', 'ShiftRight', 'Enter'];
  addEventListener('keydown', (e) => {
    audio.init();
    if (GAME_KEYS.includes(e.code)) e.preventDefault();
    if (!e.repeat) pressed.add(e.code);
    down.add(e.code);
    if ((e.code === 'KeyP' || e.code === 'Escape') && mode === 'game' && !e.repeat) togglePause();
    if (e.code === 'KeyM' && !e.repeat) audio.setMuted(!audio.muted);
    if ((e.code === 'Enter' || e.code === 'Space') && mode === 'menu' && !e.repeat) startGame(false);
  });
  addEventListener('keyup', (e) => down.delete(e.code));
  canvas.addEventListener('pointerdown', () => { audio.init(); if (mode === 'game') pressed.add('Enter'); });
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
      kickHeld: k('KeyL'), dive: p('KeyL'), sidestep: p('KeyE'),
      confirm: p('Space') || p('Enter'),
    };
    // gamepad: left stick, A pass/switch, LB/RB directional pass, X kick/dive, RT sprint, Start pause
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && Array.from(pads).find((g) => g);
    if (gp) {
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
      if (bp(9) && mode === 'game') togglePause();
      if (bp(0) && mode === 'menu') startGame(false);
      padPrev = gp.buttons.map((x) => x.pressed);
    }
    renderer.aimY = inp.my;
    return inp;
  }

  // ---------- menus ----------
  function seg(id, key, parse) {
    $(id).addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      for (const x of $(id).children) x.classList.toggle('on', x === b);
      settings[key] = parse(b.dataset.v);
      audio.init(); audio.play('menu');
    });
  }
  seg('diff', 'difficulty', (v) => v);
  seg('len', 'halfLength', (v) => parseInt(v, 10));
  $('start').onclick = () => startGame(false);
  $('demo').onclick = () => startGame(true);
  $('resume').onclick = () => togglePause();
  $('quit').onclick = () => toMenu();
  $('again').onclick = () => startGame(game && game.autopilot);
  $('menuBtn').onclick = () => toMenu();

  function startGame(autopilot) {
    audio.init();
    game = new Game({ difficulty: settings.difficulty, halfLength: settings.halfLength, autopilot });
    mode = 'game'; paused = false; endShown = false;
    for (const id of ['menu', 'pause', 'end']) $(id).classList.add('hidden');
    $('touch').classList.toggle('hidden', autopilot);
    renderer.touchUI = !autopilot && getComputedStyle($('touch')).display !== 'none';
    renderer.popups = []; renderer.particles = [];
    renderer.cam.x = 60; renderer.cam.y = 35;
    renderer.popup(autopilot ? 'CPU v CPU' : 'KICK OFF!', null);
  }

  function toMenu() {
    mode = 'menu'; paused = false;
    $('touch').classList.add('hidden');
    renderer.touchUI = false;
    $('pause').classList.add('hidden'); $('end').classList.add('hidden'); $('menu').classList.remove('hidden');
    // background demo behind the menu
    game = new Game({ autopilot: true, halfLength: 9999 });
  }

  function togglePause() {
    if (!game || game.state === 'fulltime') return;
    paused = !paused;
    $('pause').classList.toggle('hidden', !paused);
  }

  function showEnd() {
    endShown = true;
    const g = game, s = g.stats;
    $('sB').textContent = g.teams[0].score; $('sR').textContent = g.teams[1].score;
    const [a, b] = [g.teams[0].score, g.teams[1].score];
    $('endTitle').textContent = g.autopilot ? 'FULL TIME' : a > b ? 'FULL TIME — YOU WIN!' : a < b ? 'FULL TIME — DEFEAT' : 'FULL TIME — DRAW';
    const tot = s[0].possession + s[1].possession || 1;
    const rows = [
      ['Tries', g.teams[0].tries, g.teams[1].tries],
      ['Possession', Math.round((s[0].possession / tot) * 100) + '%', Math.round((s[1].possession / tot) * 100) + '%'],
      ['Passes', s[0].passes, s[1].passes],
      ['Tackles made', s[0].tackles, s[1].tackles],
      ['Tackles missed', s[0].missed, s[1].missed],
      ['Line breaks', s[0].breaks, s[1].breaks],
      ['Turnovers won', s[0].turnovers, s[1].turnovers],
      ['Kicks', s[0].kicks, s[1].kicks],
    ];
    $('stats').innerHTML = `<tr><td style="color:#8fb8ff">BLUES</td><td></td><td style="color:#ff9a9a">REDS</td></tr>` +
      rows.map((r) => `<tr><td>${r[1]}</td><td>${r[0]}</td><td>${r[2]}</td></tr>`).join('');
    $('end').classList.remove('hidden');
  }

  // ---------- events → sound/popups ----------
  function handleEvents(dt) {
    for (const e of game.drainEvents()) {
      if (mode === 'menu') continue;
      if (e.type === 'popup') renderer.popup(e.text, e.team, e.big);
      if (e.type === 'tackle') { renderer.shake = e.big ? 0.8 : 0.4; renderer.burst(e.x, e.y, 10, '#c9b48a'); }
      if (e.type === 'try') { renderer.shake = 1; renderer.burst(e.x, e.y, 40, e.team === 0 ? '#8fb8ff' : '#ff9a9a'); }
      if (e.type === 'break') renderer.burst(e.x, e.y, 6, '#ffffff');
      if (e.type === 'sidestep') renderer.burst(e.x, e.y, 5, '#d9f0c0');
      audio.play(e.type, e);
    }
    // crowd excitement: proximity of the ball to either try line
    const b = game.ball;
    const near = Math.max(0, 1 - Math.min(Math.abs(b.x - 10), Math.abs(b.x - 110)) / 30);
    audio.crowd(mode === 'menu' ? 0.1 : game.state === 'try' ? 1 : near * 0.7);
  }

  function hint() {
    const g = game;
    if (mode !== 'game' || g.autopilot) return '';
    if (g.state === 'kickoff') return g.kickoffTeam === 0 ? 'Kick-off — chase the ball!' : 'Kick-off — get under the ball';
    if (g.state !== 'play') return '';
    const c = g.controlled;
    if (g.ball.carrier && c === g.ball.carrier) return 'SPACE pass · J/K pass up/down · E sidestep · hold L kick · SHIFT sprint';
    if (g.possessionTeam() === 1) return 'SPACE switch player · L dive tackle · SHIFT sprint';
    return 'SHIFT sprint · SPACE switch player';
  }

  // debug hook for automated playtesting: step the sim and render without rAF
  window.__rugby = {
    get game() { return game; }, renderer,
    step(sec, inp = {}) { const n = Math.round(sec / STEP); for (let i = 0; i < n; i++) game.update(STEP, i === 0 ? inp : Object.assign({}, inp, { passSmart: false, switch: false, passUp: false, passDown: false, dive: false, sidestep: false, confirm: false })); handleEvents(sec); renderer.draw(game, sec, { hint: hint() }); },
    start: startGame,
  };

  // ---------- loop ----------
  const STEP = 1 / 120;
  let last = performance.now(), acc = 0;
  toMenu();
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    const inp = readInput();
    if (!paused) {
      acc += dt;
      let first = true;
      while (acc >= STEP) {
        // one-shot actions apply to the first sub-step only
        game.update(STEP, first ? inp : Object.assign({}, inp, { passSmart: false, switch: false, passUp: false, passDown: false, dive: false, sidestep: false, confirm: false }));
        first = false;
        acc -= STEP;
      }
      // one-shot presses survive frames that ran no sub-step (high refresh rates)
      if (!first) pressed.clear();
      handleEvents(dt);
    } else pressed.clear();
    renderer.draw(game, paused ? 0 : dt, { hint: hint() });
    if (mode === 'game' && game.state === 'fulltime' && !endShown && game.stateT > 1.5) showEnd();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
