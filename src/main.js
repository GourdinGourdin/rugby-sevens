// Input, match lifecycle, rewards, game loop. Menus live in ui.js.
(function () {
  'use strict';
  const R = globalThis.Rugby;
  const tr = (f, e, v) => R.I18n.tr(f, e, v), DN = (d) => R.I18n.diff(d);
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
  // broadcast moments beyond tries: a big hit, dive-tackle spill, intercept, 50:22, mark or breakdown
  // steal is flagged as it happens, then cut in once at the next break in play
  let pending = null, possMark = null, possReplayed = false, momentReplays = 0, replayN = 0;
  // online 1v1 (src/online.js): { role: 'host'|'guest', sess, names: [team 0, team 1] } and its sync link
  // (host: R.Online.MatchHost feeds the guest's input to team 1 and streams snapshots; guest: R.Online.MatchGuest mirrors them)
  let online = null, net = null;
  const ME = () => (online && online.role === 'guest' ? 1 : 0);   // the side this screen plays

  // ---------- input ----------
  const down = new Set(), pressed = new Set();
  // conversion strike: the game time of the meter on screen when the key went down (the engine judges that, not a later sub-step)
  let convAt = null;
  const markConv = () => { const cv = game && game.state === 'conversion' && game.conv; if (cv && cv.human && cv.phase === 'aim' && convAt == null) convAt = game.stateT; };
  const GAME_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyJ', 'KeyK', 'KeyL', 'KeyE', 'KeyF', 'KeyG', 'KeyH', 'ShiftLeft', 'ShiftRight', 'Enter'];
  addEventListener('keydown', (e) => {
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;   // typing a nickname / lobby code
    audio.init();
    renderer.padMode = false;
    if (e.code === 'KeyM' && !e.repeat) toggleMute();
    if (mode !== 'game') return;
    if (GAME_KEYS.includes(e.code)) e.preventDefault();
    if (!e.repeat) { pressed.add(e.code); if ((e.code === 'Space' || e.code === 'Enter') && !replaying) markConv(); }
    down.add(e.code);
    if (walkout && !e.repeat) { skipWalkout(); pressed.clear(); return; }
    if (intro && (e.code === 'Space' || e.code === 'Enter') && !e.repeat) { closeIntro(); pressed.clear(); return; }
    if (replaying && (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') && !e.repeat) { stopReplay(); pressed.clear(); return; }
    if ((e.code === 'KeyP' || e.code === 'Escape') && !e.repeat) togglePause();
  });
  addEventListener('keyup', (e) => down.delete(e.code));
  canvas.addEventListener('pointerdown', () => { audio.init(); if (walkout) { skipWalkout(); return; } if (replaying) { stopReplay(); return; } if (mode === 'game') { pressed.add('Enter'); markConv(); } });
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
      btn.addEventListener('touchstart', (e) => { e.preventDefault(); audio.init(); pressed.add(code); if (code === 'Space') markConv(); down.add(code); btn.classList.add('on'); }, { passive: false });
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
      kickHeld: k('KeyL'), dive: p('KeyL'), sidestep: p('KeyE'), fend: p('KeyF'), grubber: p('KeyG'), dropHeld: k('KeyH'),
      confirm: p('Space') || p('Enter'),
    };
    if (!game || game.state !== 'conversion') convAt = null;
    // gamepad: left stick, A pass/switch, LB/RB directional pass, X kick/dive, B sidestep, RT sprint, LT drop goal (hold), Start pause
    // (lineouts: LB front · A middle · RB back)
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && Array.from(pads).find((g) => g);
    if (gp && mode === 'game') {
      const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
      if (Math.hypot(ax, ay) > 0.2) { inp.mx = ax; inp.my = ay; }
      const b = (i) => gp.buttons[i] && gp.buttons[i].pressed;
      const bp = (i) => b(i) && !padPrev[i];
      if (b(14)) inp.mx = -1; if (b(15)) inp.mx = 1; if (b(12)) inp.my = -1; if (b(13)) inp.my = 1;
      inp.sprint = inp.sprint || b(7);
      if (b(6)) inp.dropHeld = true;
      if (bp(0)) { inp.passSmart = inp.switch = inp.confirm = true; markConv(); }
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
    if (inp.confirm && convAt != null) inp.convAt = convAt;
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
    // _kit: null — the renderers cache the derived kit on the team object; the copy must not inherit the home strip's cache
    return Object.assign({}, away, { _kit: null, colors: Object.assign({}, away.colors, { primary: alt, secondary: trim, socks: alt, shorts: cdist(alt, '#111111') > 200 ? '#111111' : '#ffffff' }) });
  }

  // ---------- match lifecycle ----------
  function startMatch(teamA, teamB, s, autopilot = false) {
    audio.init();
    if (net) { net.close(); net = null; }
    online = s.online || null;
    lastMatch = { teamA, teamB, s, autopilot, onEnd: online ? null : s.onEnd };
    practice = s.practice != null; endInfo = null;
    game = new Game({ teams: [teamA, awayKit(teamA, teamB)], difficulty: s.difficulty, halfLength: s.halfLength, timeScale: s.timeScale, autopilot, knockout: !!s.knockout, advantage: !practice,
      weather: autopilot ? 'clear' : s.weather || Save.data.weather || 'auto', rainIntensity: s.rainIntensity, humans: online ? [0, 1] : undefined });
    if (online) net = online.role === 'host' ? new R.Online.MatchHost(online.sess, game) : new R.Online.MatchGuest(online.sess, game);
    mode = 'game'; paused = false; endShown = false; prevState = '';
    UI.hideAll();
    for (const id of ['pause', 'end']) $(id).classList.add('hidden');
    $('touch').classList.toggle('hidden', autopilot);
    renderer.touchUI = !autopilot && getComputedStyle($('touch')).display !== 'none';
    renderer.popups = []; renderer.particles = [];
    renderer.hudNick = autopilot || practice ? null : online ? online.names[ME()] : Save.nickname; renderer.hudMe = ME();
    renderer.cam.x = 60; renderer.cam.y = 35;
    renderer.popup(online ? `${online.names[0]} v ${online.names[1]}` : `${teamA.short} v ${teamB.short}`, null);
    music('match');
    if (audio.stinger) audio.stinger('kickoff');
    replay.reset(); replaying = null; renderer.replayCam = null; comm.next = 0;
    pending = null; possMark = null; possReplayed = false; momentReplays = 0;
    if (practice) R.Practice.attach(game, s.practice, { exit: (screen) => toMenu(screen), cheer: () => audio.play('coin'), coin: () => audio.play('coin') });
    else if (online) { /* online: straight to the kick-off on both screens (no walk-out, line-up card or replays) */ }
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

  // instant replay: a clip from the rolling buffer, played back at 0.6x (a try takes the last 5 s;
  // a flagged moment takes a tight window around it, with a 0.3x dip on the impact frame)
  function startReplay(clip, impact) {
    if (!clip) return;
    replaying = { clip, t: clip.t0, impact: impact != null ? impact : null };
    renderer.replayCam = { side: replayN++ % 2 ? -1 : 1 }; // alternate the low touchline angle per replay
    renderer.snap = true;
  }
  function stopReplay() {
    replaying = null; renderer.replayCam = null; renderer.snap = true;
  }
  const replayRate = (rp) => rp.impact != null && Math.abs(rp.t - rp.impact) < 0.3 ? 0.3 : 0.6;

  // ---------- moment replays ----------
  // the moments a broadcast cuts back to: big hits, dive-tackle spills, intercepts, 50:22s, marks and
  // breakdown steals. Flagged as they happen, shown once at the next break in play.
  function markMoment(e) {
    if (pending || possReplayed || game.autopilot || practice || online || Save.data.replays === false) return;
    if (momentReplays >= 2 && !tightLate()) return;
    const dip = (e.type === 'tackle' && e.big) || (e.type === 'spill' && e.kind === 'dive');
    if (!dip && e.type !== 'intercept' && e.type !== 'fifty22' && e.type !== 'mark' && e.type !== 'steal' && e.type !== 'jackal' && e.type !== 'scrumsteal') return;
    pending = { t: e.t, dip };
  }
  function tightLate() {
    const g = game;
    return g.half >= 2 && Math.abs(g.teams[0].score - g.teams[1].score) <= 5 &&
      (g.timeUp || g.periodLen() - g.clock < g.periodLen() * 0.2);
  }
  function firePending() {
    const g = game;
    if (!g) return;
    // one moment per possession (a restart or a change of team on the ball starts a new one)
    const r = g.restart;
    const key = g.state === 'restart' && r ? 'r' + r.team + r.kind : 'p' + g.possessionTeam();
    if (key !== possMark) { possMark = key; possReplayed = false; }
    if (!pending || g.autopilot || replaying || intro || walkout) return; // the live loop only calls this unpaused
    if (possReplayed || momentReplays >= 2 && !tightLate()) { pending = null; return; }
    if (g.time - pending.t > 7) { pending = null; return; } // the rolling buffer has moved on
    if (g.time - pending.t < 0.8) return; // let a beat of aftermath play out first
    if (g.state !== 'restart' || !r) {
      // tries own their own replay; the show goes on without one at kicks and dead ends
      if (g.state !== 'play' && g.state !== 'ruck' && g.state !== 'kickoff') pending = null;
      return;
    }
    if (r.quick && !r.quick.done) return; // quick throw-in window: the player stays live
    if (r.sc) return; // scrum feed window: the player stays live
    const mom = pending;
    pending = null; possReplayed = true; momentReplays++;
    startReplay(replay.clip(mom.t + 1.2, 2.8), mom.dip ? mom.t : null);
  }

  function toMenu(screen = 'hub') {
    if (pint) { pint.destroy(); pint = null; $('pintStage').classList.add('hidden'); }
    if (net) { net.close(); net = null; }
    if (online || (R.Online && R.Online.playing)) { online = null; if (R.Online) R.Online.ended(false); }
    renderer.hudMe = 0;
    mode = 'menu'; paused = false; practice = false; if (R.Practice) R.Practice.stop();
    $('touch').classList.add('hidden');
    renderer.touchUI = false;
    for (const id of ['pause', 'end', 'help']) $(id).classList.add('hidden');
    if ($('intro')) $('intro').classList.add('hidden');
    intro = false; replaying = null; renderer.replayCam = null; pending = null;
    if (walkout) { walkout = false; if (renderer.walkoutEnd) renderer.walkoutEnd(true); }
    // an exhibition match plays behind the menus
    const pool = R.ALL_TEAMS.length ? R.ALL_TEAMS : [null, null];
    const a = pool[Math.floor(Math.random() * pool.length)], b = pool.filter((t) => t !== a)[Math.floor(Math.random() * (pool.length - 1))];
    game = new Game({ autopilot: true, weather: 'clear', halfLength: 9999, timeScale: 0.75, teams: a && b ? [a, awayKit(a, b)] : undefined });
    UI.show(screen);
  }

  function togglePause() {
    if (!game || game.state === 'fulltime' || intro || walkout) return;
    // online: the menu opens but the match runs on (no pause for one side only)
    if (online) {
      const open = $('pause').classList.contains('hidden');
      if (open) renderPause();
      $('pause').classList.toggle('hidden', !open);
      if (open) setTimeout(() => { const b = $('resume'); if (b) b.focus({ preventScroll: true }); }, 30);
      return;
    }
    paused = !paused;
    if (paused) renderPause();
    $('pause').classList.toggle('hidden', !paused);
    if (paused) setTimeout(() => { const b = $('resume'); if (b) b.focus({ preventScroll: true }); }, 30);
  }

  // ---------- shared bits for the pause and full-time screens ----------
  const escH = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const lum = (h) => { const [r, g2, b] = rgb(h); return (0.2126 * r + 0.7152 * g2 + 0.0722 * b) / 255; };
  // a team colour that reads on the navy panels
  const ink = (t) => { const c = t.colors || {}; const p = c.primary || '#888'; return lum(p) > 0.16 ? p : lum(c.secondary || '#fff') > 0.16 ? c.secondary : '#F4EFE6'; };
  const crestOf = (t) => (R.Cards ? R.Cards.crest(t) : '');
  function clock(g) {
    const m = typeof g.gameMinutes === 'function' ? g.gameMinutes() : g.gameMinutes;
    return typeof m === 'number' && isFinite(m) ? `${Math.floor(m)}'` : '';
  }

  // live facts of the match in progress, in the shape progress.js objectives read
  function liveFacts(g) {
    const s = g.stats[0], sc = [g.teams[0].score, g.teams[1].score];
    return { win: sc[0] > sc[1], draw: sc[0] === sc[1], diff: g.diffName, tries: g.teams[0].tries, against: g.teams[1].tries, margin: sc[0] - sc[1],
      tackles: s.tackles || 0, passes: s.passes || 0, breaks: s.linebreaks || 0, offloads: s.offloads || 0, club: g.teamDefs[0].id === 'myclub', cup: false, season: false };
  }
  function objectivesHTML(g) {
    const P = R.Progress;
    if (!P || !P.prog || practice) return '';
    const p = P.prog(), live = liveFacts(g), ctxt = lastMatch && lastMatch.s && lastMatch.s.onEnd ? true : false;
    if (ctxt) { try { const C = R.Cup, st = C && C.load(); const f = st && C.nextMatch(st); live.cup = !!(f && g.teamDefs.some((t) => t.id === f.a)); } catch (e) { /* ignore */ } try { const S = R.Season, st = S && S.load(); const f = st && S.nextMatch(st); live.season = !!(f && g.teamDefs.some((t) => t.id === f.a)); } catch (e) { /* ignore */ } }
    const items = p.obj.map((o) => {
      const od = P.POOL.find((x) => x.id === o.id); if (!od) return '';
      const done = o.claimed || o.v >= od.n;
      const add = done || !od.m ? 0 : Math.max(0, od.m(live) || 0);
      const now = Math.min(od.n, o.v + add), pct = now / od.n, base = o.v / od.n;
      const state = done ? (o.claimed ? tr('Récupéré', 'Claimed') : tr('Rempli · à récupérer sur l’accueil', 'Complete · claim on the hub')) : od.n > 1 ? `${now} / ${od.n}${add ? ` <em>${tr('+{a} ce match', '+{a} this match', { a: add })}</em>` : ''}` : add ? `<em>${tr('En bonne voie ce match', 'On track this match')}</em>` : tr('À faire', 'To do');
      return `<li class="${done ? 'done' : add ? 'live' : ''}"><div class="pz-ot">${escH(od.t)}</div>
        <div class="pz-ob"><i style="width:${(base * 100).toFixed(0)}%"></i><u style="left:${(base * 100).toFixed(0)}%;width:${((pct - base) * 100).toFixed(0)}%"></u></div>
        <div class="pz-or"><span>${state}</span><span class="pz-rw"><i class="coin"></i>${od.c} · ${od.xp} XP</span></div></li>`;
    }).join('');
    return `<h3>${tr('Objectifs du jour', 'Daily objectives')}</h3><ul class="pz-objs">${items}</ul>`;
  }
  function statLine(g) {
    const s = g.stats;
    const rows = [[tr('Essais', 'Tries'), g.teams[0].tries, g.teams[1].tries], [tr('Plaquages', 'Tackles'), s[0].tackles, s[1].tackles], [tr('Franchissements', 'Line breaks'), s[0].linebreaks, s[1].linebreaks]];
    return `<ul class="pz-mini">${rows.map((r) => `<li><b>${r[1]}</b><span>${r[0]}</span><b>${r[2]}</b></li>`).join('')}</ul>`;
  }
  function renderPause() {
    const g = game; if (!g) return;
    const A = g.teamDefs[0], B = g.teamDefs[1];
    const comp = online ? tr('En ligne · 1 contre 1', 'Online · 1 v 1') : lastMatch && lastMatch.s && lastMatch.s.onEnd ? (R.Season && R.Season.load() && R.Season.nextMatch(R.Season.load()) && g.teamDefs.some((t) => t.id === R.Season.nextMatch(R.Season.load()).a) ? tr('Saison Top 14', 'Top 14 Season') : tr('Coupe Sevens', 'Sevens Cup')) : practice ? tr('Entraînement', 'Training') : tr('Match rapide', 'Quick match');
    $('pauseScore').innerHTML = `<div class="pz-comp">${comp} · ${escH(DN(g.diffName))}${clock(g) ? ` · ${clock(g)}` : ''}</div>
      <div class="pz-sb"><span class="pz-t" style="--c:${ink(A)}">${crestOf(A)}<b>${escH(A.short || A.name)}</b></span><span class="pz-n">${g.teams[0].score}<i>–</i>${g.teams[1].score}</span><span class="pz-t r" style="--c:${ink(B)}"><b>${escH(B.short || B.name)}</b>${crestOf(B)}</span></div>
      ${practice ? '' : statLine(g)}`;
    $('pauseNote').textContent = online ? tr('Match en ligne : le jeu continue pendant ce menu. Quitter ramène les deux joueurs au salon.', 'Online match: play goes on behind this menu. Quitting takes both players back to the lobby.') : practice ? tr('Quitter te ramène à la liste des ateliers.', 'Quitting returns you to the drill list.') : lastMatch && lastMatch.s && lastMatch.s.onEnd ? tr('Si tu quittes, ce match reste à jouer : tu pourras le disputer plus tard.', 'If you quit, this fixture stays unplayed: you can play it later.') : tr('Quitter met fin au match sans résultat.', 'Quitting ends the match without a result.');
    const side = $('pauseSide');
    side.innerHTML = (online ? '' : objectivesHTML(g)) + (practice ? '' : `<div class="pz-keys"><h3>${tr('Commandes', 'Controls')}</h3><p>${tr('<kbd>Espace</kbd> passe / changer · <kbd>E</kbd> crochet · <kbd>F</kbd> raffut · maintenir <kbd>L</kbd> jeu au pied · <kbd>L</kbd> plaquage plongé · maintenir <kbd>H</kbd> drop · <kbd>Maj</kbd> sprint · touche <kbd>J</kbd>/<kbd>Espace</kbd>/<kbd>K</kbd> devant / milieu / fond', '<kbd>Space</kbd> pass / switch · <kbd>E</kbd> sidestep · <kbd>F</kbd> hand-off · hold <kbd>L</kbd> kick · <kbd>L</kbd> dive tackle · hold <kbd>H</kbd> drop goal · <kbd>Shift</kbd> sprint · lineout <kbd>J</kbd>/<kbd>Space</kbd>/<kbd>K</kbd> front / middle / back')}</p></div>`);
    side.classList.toggle('hidden', !side.innerHTML.trim());
  }

  // ---------- full-time screen ----------
  function potmCard(g) {
    const p = BC.playerOfMatch(g);
    if (!p) return '';
    const s = p.st || {}, t = g.teamDefs[p.team], c = t.colors || {};
    let url = null;
    try {
      if (R.Portraits && R.Portraits.hero) url = R.Portraits.hero({ pose: 'Idle_Loop', t: 0.9, yaw: -0.3, name: p.name, nat: p.nat, pos: p.pos, w: 420, h: 600, zoom: 1.02, num: p.num || 7,
        kit: { main: c.primary, stripe: c.secondary || '#fff', shorts: c.shorts || '#1c1c22', socks: c.socks || c.primary }, team: t, smile: 0.4 });
    } catch (e) { url = null; }
    const chips = [[s.tries || 0, tr('Essais', 'Tries')], [Math.round(Math.max(0, s.metres || 0)), tr('Mètres', 'Metres')], [s.tackles || 0, tr('Plaquages', 'Tackles')], [s.breaks || 0, tr('Franchiss.', 'Breaks')], [s.offloads || 0, tr('Passes ap. contact', 'Offloads')], [s.turnovers || 0, tr('Récupérations', 'Turnovers')]]
      .filter((x, i) => i < 3 || x[0] > 0).slice(0, 4);
    const card = R.cardById && R.slug && (R.cardById(R.slug(p.name)) || R.cardById('icon-' + R.slug(p.name)));
    return `<div class="pm-art" style="--c:${ink(t)}">${url ? `<img class="pm-img" src="${url}" alt="">` : `<div class="pm-ph">${crestOf(t)}</div>`}<span class="pm-num">${p.num || ''}</span></div>
      <div class="pm-info"><div class="pm-k"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7.1L12 17.3 5.8 21l1.6-7.1L2 9.2l7.1-.6z" fill="currentColor"/></svg>${tr('Homme du match', 'Player of the match')}</div>
        <div class="pm-n">${escH(p.name)}</div>
        <div class="pm-t">${crestOf(t)}<span>${escH(t.name)} · ${escH(R.Cards && R.Cards.posAbbr ? R.Cards.posAbbr(p.pos) : p.pos)}${card ? ` · ${card.ovr} ${tr('GÉN', 'OVR')}` : ''}</span></div>
        <ul class="pm-chips">${chips.map((x) => `<li><b>${x[0]}</b><span>${x[1]}</span></li>`).join('')}</ul></div>`;
  }
  function statsHTML(g) {
    const s = g.stats, tot = s[0].possession + s[1].possession || 1, terr = (s[0].territory || 0) + (s[1].territory || 0) || 1;
    const pc = (v, t) => Math.round((v / t) * 100);
    const rows = [
      [tr('Possession', 'Possession'), pc(s[0].possession, tot), pc(s[1].possession, tot), '%'],
      ['Territory', pc(s[0].territory || 0, terr), pc(s[1].territory || 0, terr), '%'],
      [tr('Essais', 'Tries'), g.teams[0].tries, g.teams[1].tries],
      [tr('Mètres gagnés', 'Metres gained'), Math.round(Math.max(0, s[0].metres)), Math.round(Math.max(0, s[1].metres))],
      [tr('Passes', 'Passes'), s[0].passes, s[1].passes],
      [tr('Franchissements', 'Line breaks'), s[0].linebreaks, s[1].linebreaks],
      [tr('Plaquages réussis', 'Tackles made'), s[0].tackles, s[1].tackles],
      [tr('Plaquages manqués', 'Tackles missed'), s[0].missed, s[1].missed],
      [tr('Ballons récupérés', 'Turnovers won'), s[0].turnovers, s[1].turnovers],
      [tr('Pénalités obtenues', 'Penalties won'), s[0].penalties, s[1].penalties],
    ].filter((r) => r[0] !== 'Territory' || (s[0].territory || s[1].territory)).map((r) => (r[0] === 'Territory' ? [tr('Occupation', 'Territory')].concat(r.slice(1)) : r));
    const A = g.teamDefs[0], B = g.teamDefs[1];
    return `<div class="fs-head"><span style="--c:${ink(A)}">${crestOf(A)}${escH(A.short || A.name)}</span><span class="r" style="--c:${ink(B)}">${escH(B.short || B.name)}${crestOf(B)}</span></div>
      <ul class="fs-rows" style="--ca:${ink(A)};--cb:${ink(B)}">${rows.map((r, i) => {
        const a = +r[1] || 0, b = +r[2] || 0, sum = a + b || 1;
        return `<li style="--i:${i}"><div class="fs-l"><b class="${a > b ? 'hi' : ''}">${a}${r[3] || ''}</b><span>${r[0]}</span><b class="${b > a ? 'hi' : ''}">${b}${r[3] || ''}</b></div>
          <div class="fs-bar"><i class="a" style="--v:${(a / sum).toFixed(3)}"></i><i class="b" style="--v:${(b / sum).toFixed(3)}"></i></div></li>`;
      }).join('')}</ul>`;
  }

  function showEnd() {
    endShown = true;
    const g = game;
    const [a, b] = [g.teams[0].score, g.teams[1].score];
    const A = g.teamDefs[0], B = g.teamDefs[1];
    const M = ME(), mine = g.teams[M].score, theirs = g.teams[1 - M].score;
    const result = mine > theirs ? 'win' : mine < theirs ? 'loss' : 'draw';
    const title = g.autopilot ? tr('FIN DU MATCH', 'FULL TIME') : result === 'win' ? tr('VICTOIRE', 'VICTORY') : result === 'loss' ? tr('DÉFAITE', 'DEFEAT') : tr('MATCH NUL', 'DRAW');
    $('ft').className = 'ft ' + (g.autopilot ? 'r-exh' : 'r-' + result);
    $('endKicker').textContent = online ? `${tr('Fin du match', 'Full time')} · ${tr('En ligne · amical', 'Online · friendly')}` : `${tr('Fin du match', 'Full time')} · ${practice ? tr('Entraînement', 'Training') : g.autopilot ? tr('Exhibition', 'Exhibition') : tr('Match rapide', 'Quick match')} · ${DN(g.diffName)}`;
    $('endTitle').textContent = title;
    $('endScore').innerHTML = `<div class="fts-t" style="--c:${ink(A)}">${crestOf(A)}<div><b>${escH(A.name)}</b><small>${g.autopilot ? '' : online ? escH(online.names[0]) : escH(Save.nickname || tr('Toi', 'You'))}</small></div></div>
      <div class="fts-n"><b class="${a >= b ? 'w' : ''}">${a}</b><i>–</i><b class="${b >= a ? 'w' : ''}">${b}</b><small>${[0, 1].map((k) => { const n = g.teams[k].tries; return n === 1 ? tr('1 essai', '1 try') : tr('{n} essais', '{n} tries', { n }); }).join(' · ')}</small></div>
      <div class="fts-t r" style="--c:${ink(B)}">${crestOf(B)}<div><b>${escH(B.name)}</b><small>${g.autopilot ? '' : online ? escH(online.names[1]) : tr('Adversaire', 'Opponent')}</small></div></div>`;
    if (audio.stinger) audio.stinger(g.autopilot ? 'win' : result);
    // rewards
    const rw = $('reward');
    rw.innerHTML = '';
    if (online) {
      // online friendlies pay nothing and leave the record alone (no farming two tabs against each other)
      rw.classList.remove('hidden');
      rw.innerHTML = `<div class="rw-head"><span>${tr('Match amical en ligne', 'Online friendly')}</span></div><ul class="rw-list"><li><span>${tr('Pas de crédits ni de bilan pour les matchs en ligne', 'No credits or record for online matches')}</span></li></ul>`;
    } else if (!g.autopilot) {
      const r = R.matchReward({ won: a > b, draw: a === b, tries: g.teams[0].tries, difficulty: g.diffName });
      Save.record(result);
      Save.addCredits(r.total);
      // per-match bests (the honours board reads these: achievements.js)
      const rec = Save.data.records || {};
      if (g.teams[0].tries > (rec.tries || 0)) rec.tries = g.teams[0].tries;
      if (result === 'win') {
        if (a - b > (rec.bestMargin || 0)) rec.bestMargin = a - b;
        if (g.wet) rec.rainWins = (rec.rainWins || 0) + 1;
      }
      Save.set('records', rec);
      rw.classList.remove('hidden');
      rw.innerHTML = `<div class="rw-head"><span>${tr('Récompenses du match', 'Match rewards')}</span><b class="rw-total"><i class="coin"></i>+<span id="rwNum">0</span></b></div>
        <ul class="rw-list">${r.parts.map((p) => `<li><span>${escH(p[0])}</span><b>+${p[1]}</b></li>`).join('')}${r.mult !== 1 ? `<li class="mult"><span>${escH(tr('Difficulté {d}', '{d} difficulty', { d: DN(g.diffName) }))}</span><b>×${r.mult}</b></li>` : ''}</ul>
        <div class="rw-bal">${tr('Solde', 'Balance')} <i class="coin"></i><b>${Save.credits}</b></div>`;
      let n = 0; const step = Math.max(1, Math.round(r.total / 30));
      const tick = setInterval(() => { n = Math.min(r.total, n + step); const el = $('rwNum'); if (el) el.textContent = n; if (n >= r.total) clearInterval(tick); }, 30);
      setTimeout(() => audio.play('coin'), 400);
    } else rw.classList.add('hidden');
    // My Club: training XP for the seven who played (upgrade.js)
    const trn = $('endTrain'); trn.innerHTML = '';
    if (!g.autopilot && !online && R.Upgrade && A.id === 'myclub') {
      const got = R.Upgrade.awardMatch(g);
      if (got.length) {
        const ready = got.filter((x) => x.ready).length;
        trn.innerHTML = `<div class="tx-box"><div class="tx-head"><span>${tr('Entraînement de l’effectif', 'Squad training')}</span><b>+${got.reduce((s2, x) => s2 + x.xp, 0)} XP</b></div>
          <ul class="tx-list">${got.map((x) => `<li class="${x.ready ? 'ready' : ''}"><span>${escH(R.Cards ? R.Cards.surnameOf(x.name) : x.name)}</span><i><u style="--v:${Math.min(1, x.total / x.need).toFixed(3)}"></u></i><b>+${x.xp}</b></li>`).join('')}</ul>
          ${ready ? `<div class="tx-ready">${ready > 1 ? tr('{n} cartes prêtes à monter de niveau dans Mon club', '{n} cards ready to level up in My Club', { n: ready }) : tr('1 carte prête à monter de niveau dans Mon club', '1 card ready to level up in My Club')}</div>` : ''}</div>`;
      }
    }
    // optional per-match hook (tournament / season): may override the title, add a note and turn "Play again" into "Continue"
    endInfo = null;
    if (!g.autopilot && !online && lastMatch && lastMatch.onEnd) {
      try { endInfo = lastMatch.onEnd({ scores: [a, b], tries: [g.teams[0].tries, g.teams[1].tries], teams: g.teamDefs, game: g }) || null; } catch (err) { console.error(err); }
    }
    if (endInfo && endInfo.title) $('endTitle').textContent = endInfo.title;
    if (endInfo && endInfo.note) { const m = /<div class="en-stage">([^<]*)<\/div>/.exec(endInfo.note); if (m) $('endKicker').innerHTML = tr('Fin du match', 'Full time') + ' · ' + m[1]; }
    $('again').textContent = online ? tr('RETOUR AU SALON', 'BACK TO LOBBY') : endInfo && endInfo.button || tr('REJOUER', 'PLAY AGAIN');
    const note = $('endNote');
    const noteBody = endInfo && endInfo.note ? endInfo.note.replace(/<div class="en-stage">[^<]*<\/div>/, '') : '';
    note.classList.toggle('hidden', !noteBody);
    note.innerHTML = noteBody;
    $('stats').innerHTML = statsHTML(g);
    $('potm').innerHTML = potmCard(g);
    const end = $('end');
    end.classList.remove('hidden', 'go'); void end.offsetWidth;
    requestAnimationFrame(() => end.classList.add('go'));
    end.scrollTop = 0;
  }

  $('resume').onclick = () => togglePause();
  $('quit').onclick = () => { if (online) { if (R.Online) R.Online.ended(true); toMenu('online'); return; } toMenu(practice ? 'training' : 'hub'); };
  $('again').onclick = () => { if (online) { toMenu('online'); return; } if (endInfo && endInfo.onContinue) endInfo.onContinue(); else if (lastMatch) startMatch(lastMatch.teamA, lastMatch.teamB, lastMatch.s, lastMatch.autopilot); };
  $('menuBtn').onclick = () => { if (online && R.Online && R.Online.session) R.Online.session.close('closed'); toMenu(); };
  $('demo').onclick = () => { const t = R.ALL_TEAMS; startMatch(t[0], t[t.length - 1], { difficulty: 'normal', halfLength: 120, timeScale: 0.75 }, true); };
  $('howto').onclick = () => $('help').classList.remove('hidden');
  $('pauseHelp').onclick = () => $('help').classList.remove('hidden');
  $('helpTrain').onclick = () => { $('help').classList.add('hidden'); toMenu('training'); };
  $('helpClose').onclick = () => {
    $('help').classList.add('hidden');
    if (mode === 'game' && !Save.data.tutorialDone) { Save.set('tutorialDone', true); paused = false; }
  };

  // ---------- 3ème mi-temps ----------
  // pmode 'cpu' (v a bar regular) or 'duo'; o: { opponent: regular id, format: FORMATS key } from the pub screen (src/pintui.js)
  function startPint(pmode, pdiff, o) {
    o = o || {};
    audio.init();
    if (!R.PintGame) { UI.toast(tr('Mini-jeu indisponible', 'Mini-game not available')); return; }
    if (pint) { pint.destroy(); pint = null; }
    mode = 'pint';
    UI.hideAll();
    const stage = $('pintStage');
    stage.classList.remove('hidden');
    music('pint');
    const reg = pmode === 'cpu' && R.PINT ? R.PINT.regular(o.opponent || '') : null;
    const on = o.online || null;   // online duel: { role, sess, names } (src/online.js)
    pint = new R.PintGame(stage, {
      mode: on ? 'duo' : pmode, online: !!on, difficulty: pdiff || 'normal', audio, external: !!on || !!o.opponent || pmode === 'duo' && !!o.format,
      opponent: o.opponent, format: o.format,
      names: on ? on.names : pmode === 'cpu' ? [Save.nickname || tr('Toi', 'You'), reg ? reg.name : 'Jean-Mi'] : [tr('Joueur 1', 'Player 1'), tr('Joueur 2', 'Player 2')],
      colors: ['#3B6CFF', '#E5484D'],
      onFinish(res) {
        if (pmode !== 'cpu') return;
        // the bar ladder pays per regular (first wins x2, achievements on top); 15/5 for the old 2D game
        const won = res.winner === 0, gain = res.reward != null ? res.reward : (won ? 15 : 5);
        Save.addCredits(gain);
        audio.play('coin');
      },
      onQuit() { if (on) { if (R.Online) R.Online.ended(true); toMenu('online'); } else toMenu('pint'); },
    });
    if (on && !(R.Online && R.Online.pubAttach(pint, on.role, on.sess, on.names))) {
      UI.toast(tr('Le bar en ligne demande WebGL', 'The online bar needs WebGL'));
      if (R.Online) R.Online.ended(true);
      toMenu('online');
    }
  }

  UI.init({ audio, startMatch, startPint, renderer, toMenu });
  // set-piece / drop-goal HUD (lineout call and read, drop-goal power bar): its buttons press keys like the touch pad
  if (R.SetHUD) R.SetHUD.init({ press: (code) => { audio.init(); if (mode === 'game') { pressed.add(code); if (code === 'Space') markConv(); } } });
  const setHud = () => { if (R.SetHUD) R.SetHUD.update(game, { me: ME(), hidden: mode !== 'game' || paused || !!replaying || intro, pad: renderer.padMode, touch: renderer.touchUI, rotated: !!renderer.rotated }); };

  // gamepad rumble, where the browser supports it
  function rumble(strength, ms) {
    try {
      const gp = navigator.getGamepads && Array.from(navigator.getGamepads()).find((g) => g && g.vibrationActuator);
      if (gp) gp.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength * 0.6 });
    } catch (e) { /* no rumble */ }
  }

  // ---------- events → sound/popups ----------
  function handleEvents(list) {
    if (!list) list = game.drainEvents();
    if (net && online && online.role === 'host') net.queue(list);
    const M = ME();
    for (const e of list) {
      if (mode !== 'game') continue;
      markMoment(e);
      if (e.type === 'popup') renderer.popup(e.text, e.team, e.big);
      if (e.type === 'tackle' && e.big && !game.autopilot) { if (!online) slowmo = 0.32; rumble(0.8, 220); }
      if (e.type === 'tackle' && !e.big && !game.autopilot) rumble(0.35, 90);
      if (e.type === 'try' && !game.autopilot) rumble(e.team === M ? 0.6 : 0.3, 400);
      if (e.type === 'tackle') { renderer.shake = e.big ? 0.8 : 0.4; renderer.burst(e.x, e.y, 10, '#c9b48a'); }
      if (e.type === 'try') { renderer.shake = 1; renderer.burst(e.x, e.y, 40, game.teamDefs[e.team].colors.primary); if (renderer.celebrate) { const c = game.teamDefs[e.team].colors; renderer.celebrate(e.x, [c.primary, c.secondary || '#ffffff', '#ffffff']); } }
      if (e.type === 'break') renderer.burst(e.x, e.y, 6, '#ffffff');
      if (e.type === 'dropgoal') {
        renderer.shake = 0.7; renderer.burst(e.x, e.y, 30, game.teamDefs[e.team].colors.primary);
        if (!game.autopilot) rumble(e.team === M ? 0.6 : 0.3, 350);
        if (renderer.celebrate && e.team === M && !game.autopilot) { const c = game.teamDefs[e.team].colors; renderer.celebrate(e.x, [c.primary, c.secondary || '#ffffff', '#ffffff']); }
      }
      if (e.type === 'chargedown' && !game.autopilot) { renderer.shake = 0.5; rumble(0.5, 160); }
      if (e.type === 'directtouch' && !game.autopilot) renderer.banner(tr('DIRECT EN TOUCHE — touche au point du coup de pied', 'OUT ON THE FULL — lineout back where it was kicked'), '#E5484D');
      if (e.type === 'fifty22' && !game.autopilot) renderer.banner(e.team === M ? '50:22 — YOUR THROW!' : '50:22 — THEIR THROW', e.team === M ? game.teamDefs[M].colors.primary : '#E5484D');
      if (e.type === 'sidestep') renderer.burst(e.x, e.y, 5, '#d9f0c0');
      if (e.type === 'possession' && !game.autopilot) renderer.banner(e.team === M ? 'YOUR BALL — ATTACK!' : 'DEFEND!', e.team === M ? game.teamDefs[M].colors.primary : '#ff5a5f');
      if (e.type === 'nopass' && !game.autopilot && (e.team == null || e.team === M)) renderer.popup('NOBODY BEHIND YOU TO PASS TO', null);
      if (renderer.commentary && !game.autopilot && !practice && Save.data.commentary !== false) {
        const line = comm.line(e, game, game.time);
        if (line) renderer.commentary(line, e.team != null ? game.teamDefs[e.team].colors.primary : null);
      }
      audio.play(e.type, e);
    }
    if (mode === 'game' && game.state !== prevState) {
      if (game.state === 'halftime' && audio.stinger) audio.stinger('halftime');
      if (game.state === 'halftime' && renderer.commentary && !game.autopilot) renderer.commentary(`${tr('Mi-temps', 'Half time')} : ${game.teamDefs[0].name} ${game.teams[0].score} – ${game.teams[1].score} ${game.teamDefs[1].name}`);
      prevState = game.state;
    }
    // crowd excitement: proximity of the ball to either try line
    const b = game.ball;
    const near = Math.max(0, 1 - Math.min(Math.abs(b.x - 10), Math.abs(b.x - 110)) / 30);
    audio.crowd(mode !== 'game' ? 0 : game.state === 'try' ? 1 : 0.15 + near * 0.6);
  }

  function hint() {
    const g = game, M = ME();
    if (mode !== 'game' || g.autopilot || practice) return '';
    if (g.state === 'kickoff') return g.kickoffTeam === M ? tr('Coup d’envoi — suis le ballon !', 'Kick-off — chase the ball!') : tr('Coup d’envoi — place-toi sous le ballon et attrape-le', 'Kick-off — get under the ball and catch it');
    if (g.state === 'ruck') return g.ruck.team === M ? tr('Ruck — ton demi de mêlée va ramasser le ballon', 'Ruck — your scrum-half will pick the ball up') : tr('Ruck — reste derrière la ligne de hors-jeu en pointillés', 'Ruck — stay behind the dashed offside line');
    if (g.state === 'restart' && g.restart && g.restart.kind === 'LINEOUT') return g.restart.lo && g.restart.lo.phase !== 'form' ? '' : g.restart.team === M ? tr('Touche — annonce un sauteur : J devant · ESPACE milieu · K fond', 'Lineout — call a jumper: J front · SPACE middle · K back') : tr('Leur touche — devine le sauteur : J devant · ESPACE milieu · K fond', 'Their lineout — guess the jumper: J front · SPACE middle · K back');
    if (g.state === 'dropgoal') return '';
    if (g.state !== 'play') return '';
    const c = g.controlled;
    if (g.ball.carrier && c === g.ball.carrier) return tr('Fonce vers l’en-but ▶ · ESPACE passe · E crochet · F raffut · maintenir L pied · maintenir H drop · MAJ sprint', 'Run to the try line ▶ · SPACE pass · E sidestep · F hand-off · hold L kick · hold H drop goal · SHIFT sprint');
    if (g.ball.state === 'air' && g.ball.kicked) return tr('Place-toi sous le ballon (cercle blanc) pour l’attraper', 'Get under the ball (white circle) to catch it');
    if (g.possessionTeam() !== M) return tr('Fonce sur le porteur pour plaquer · L plongeon · ESPACE changer de joueur', 'Run into the ball carrier to tackle · L dive · SPACE switch player');
    return tr('Soutiens l’attaque · ESPACE changer de joueur', 'Support the attack · SPACE switch player');
  }

  // debug hook for automated playtesting: step the sim and render without rAF
  const ONE_SHOT_OFF = { passSmart: false, switch: false, passUp: false, passDown: false, dive: false, sidestep: false, confirm: false, grubber: false };
  window.__rugby = {
    get game() { return game; }, renderer, audio,
    step(sec, inp = {}) {
      if (walkout) { renderer.draw(game, sec, {}); return; }
      if (replaying) { replaying.t += sec * replayRate(replaying); if (replaying.t >= replaying.clip.t1) stopReplay(); else { renderer.replayCam.left = (replaying.clip.t1 - replaying.t) / replayRate(replaying); renderer.draw(replay.proxy(game, replaying.clip, replaying.t), sec, {}); return; } }
      const n = Math.round(sec / STEP);
      for (let i = 0; i < n; i++) { game.update(STEP, i === 0 ? inp : Object.assign({}, inp, ONE_SHOT_OFF)); if (practice) R.Practice.tick(game, STEP); if (i % 2 === 0 && !game.autopilot) replay.record(game); }
      handleEvents();
      if (!game.autopilot && game.state === 'try' && game.stateT > 1.3 && !game.tryReplayed) { game.tryReplayed = true; startReplay(replay.clip(game.time)); }
      if (!game.autopilot) firePending();
      renderer.draw(game, sec, { hint: hint() });
      setHud();
    },
    get replaying() { return replaying; }, get walkout() { return walkout; },
    closeIntro: () => { skipWalkout(); closeIntro(); }, skipWalkout,
    startMatch, toMenu, startPint,
  };

  // ---------- loop ----------
  const STEP = 1 / 120;
  const COVERED = new Set(['pint', 'achievements', 'challenges']);
  const pauseEl = $('pause'), endEl = $('end');
  let last = performance.now(), acc = 0, recAt = -1;
  toMenu();
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (mode === 'game' && replaying && !paused) {
      // playing back a try: the match itself is frozen meanwhile
      readInput(); pressed.clear();
      replaying.t += dt * replayRate(replaying);
      if (replaying.t >= replaying.clip.t1) stopReplay();
      else { renderer.replayCam.left = (replaying.clip.t1 - replaying.t) / replayRate(replaying); renderer.draw(replay.proxy(game, replaying.clip, replaying.t), dt, {}); requestAnimationFrame(frame); return; }
    }
    // menu screens that cover the whole window (pub ladder, trophy and challenge rooms run their own 3D) hide the
    // exhibition match completely: don't simulate or draw it. Blurred, darkened screens get a cheap backdrop.
    const scr = mode === 'menu' && UI.current, scrEl = scr && COVERED.has(scr) && $(scr), covered = !!scrEl && !scrEl.classList.contains('hidden');
    // (the pause menu and full-time screen are blurred overlays over a frozen match too)
    const dim = mode === 'menu' ? !!scr && scr !== 'hub' : mode === 'game' && (!pauseEl.classList.contains('hidden') || !endEl.classList.contains('hidden'));
    if (renderer.dimmed !== dim) { renderer.dimmed = dim; if (renderer.refit) renderer.refit(); }
    if (covered) { last = now; requestAnimationFrame(frame); return; }
    if (mode !== 'pint') {
      const inp = mode === 'game' ? readInput() : {};
      if (mode === 'game' && online && online.role === 'guest' && net) {
        // online guest: nothing is simulated here — send the input, mirror the host's snapshots, play their events
        const evs = net.pull(dt, inp);   // the host's state (our own player predicted from this input)
        net.push(inp); pressed.clear(); convAt = null;
        handleEvents(evs);
        renderer.menuMode = false;
        renderer.draw(game, dt, { hint: net.ready ? hint() : tr('Connexion au match…', 'Joining the match…'), lead: 0 });
        setHud();
        if (game.state === 'fulltime' && !endShown && game.stateT > 1.5) showEnd();
        requestAnimationFrame(frame); return;
      }
      if (!paused) {
        // big hits play out in a short slow-motion beat
        acc += slowmo > 0 ? dt * 0.3 : dt;
        slowmo = Math.max(0, slowmo - dt);
        let first = true;
        while (acc >= STEP) {
          // one-shot actions apply to the first sub-step only
          game.update(STEP, first ? inp : Object.assign({}, inp, ONE_SHOT_OFF), net ? net.input(first) : undefined);
          first = false;
          if (practice) R.Practice.tick(game, STEP);
          acc -= STEP;
        }
        // one-shot presses survive frames that ran no sub-step (high refresh rates)
        if (!first) { pressed.clear(); convAt = null; }
        handleEvents();
        if (net && online && online.role === 'host') net.tick();
        if (mode === 'game' && !game.autopilot && !online) {
          // the rolling replay buffer samples at ~60 Hz whatever the refresh rate (the proxy interpolates between)
          if (game.time - recAt >= 1 / 61 || game.time < recAt) { recAt = game.time; replay.record(game); }
          if (game.state === 'try' && game.stateT > 1.3 && !game.tryReplayed && !practice && Save.data.replays !== false) { game.tryReplayed = true; startReplay(replay.clip(game.time)); }
          if (game.state !== 'try') game.tryReplayed = false;
          firePending();
        }
      } else pressed.clear();
      renderer.menuMode = mode === 'menu';
      // lead: physics time not yet simulated, so the renderer can extrapolate between fixed steps
      renderer.draw(game, paused && !walkout ? 0 : dt, { hint: hint(), lead: paused ? 0 : acc * (slowmo > 0 ? 0.3 : 1) * (game.timeScale || 1) });
      setHud();
      if (mode === 'game' && game.state === 'fulltime' && !endShown && game.stateT > 1.5) showEnd();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
