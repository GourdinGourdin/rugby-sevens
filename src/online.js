// ONLINE 1V1: the lobby screen (#online), and the sync glue for an online match and an online pub duel.
// Transport: src/net.js (Rugby.Net). Local only for now (not deployed).
//
// Match — HOST-AUTHORITATIVE. The host runs the real engine with two humans (new Game({humans: [0, 1]})): team 0 is
// the host, team 1 the guest. The guest sends its input (held state + one-shot presses) every frame it changes and
// at least at 30 Hz; the host feeds it to the engine as team 1's input. The host streams compact snapshots at 30 Hz
// (every player's dynamic fields, the ball, the game state objects — ruck, restart, conversion... — scores, clock,
// both sides' controlled player / prompts, and the engine events since the last one). The guest keeps a Game of its
// own that never simulates: each frame it is set to the snapshot ~100 ms behind the host (positions interpolated),
// drawn by the same renderer and broadcast camera, and the events are played (sounds, popups, commentary) as their
// snapshot comes up. The guest Game reads `controlled` from team 1's context (game.hT = 1).
//
// Pub — the host runs the PintGame (duo mode) with both drinkers' presses: the guest's are timestamped on its clock
// and replayed on the host's at the same spacing (a fixed jitter buffer keeps the rhythm intact); the host streams
// the PintSim state and events at 30 Hz plus every phase change; the guest's PintGame mirrors them.
(function (root) {
  'use strict';
  const R = root.Rugby;
  const $ = (id) => document.getElementById(id);
  const tr = (f, e, v) => R.I18n.tr(f, e, v);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const now = () => performance.now() / 1000;

  // ======================================================================= match snapshots
  const P_SKIP = new Set(['id', 'team', 'slot', 'num', 'name', 'pos', 'nat', 'ovr', 'spd', 'str', 'tac', 'han', 'kic', 'st', 'decT', '_open', '_lane', 'hdx', 'hdy', 'offloadT']);
  const G_SKIP = new Set(['diffName', 'diff', 'halfLength', 'rand', 'autopilot', 'humanOn', 'versus', 'hT', 'hc', 'inp', 'knockout', 'weather', 'wet', 'wetK', 'advOk', 'assist',
    'timeScale', 'teamDefs', 'teams', 'stats', 'players', 'ball', 'events', 'firstKicker', 'tryReplayed', '_loose']);
  const P_LERP = ['x', 'y', 'vx', 'vy', 'phase'];
  const B_LERP = ['x', 'y', 'z', 'spin'];
  const ONE_SHOT = ['passSmart', 'switch', 'passUp', 'passDown', 'dive', 'sidestep', 'fend', 'grubber', 'confirm'];
  const ONE_SHOT_OFF = { passSmart: false, switch: false, passUp: false, passDown: false, dive: false, sidestep: false, confirm: false, grubber: false, fend: false };
  const SNAP_HZ = 30, DELAY = 0.1;

  const num = (v) => (Number.isInteger(v) ? v : isFinite(v) ? Math.round(v * 1000) / 1000 : null);
  // plain data out of engine objects: players become {$p: id}, Sets and functions are dropped
  function pack(v, g, d) {
    if (v == null) return v;
    const t = typeof v;
    if (t === 'number') return num(v);
    if (t === 'string' || t === 'boolean') return v;
    if (t !== 'object' || d > 5 || v instanceof Set || v instanceof Map) return undefined;
    if (typeof v.id === 'number' && g.players[v.id] === v) return { $p: v.id };
    if (Array.isArray(v)) return v.map((x) => { const y = pack(x, g, d + 1); return y === undefined ? null : y; });
    const o = {};
    for (const k of Object.keys(v)) { const y = pack(v[k], g, d + 1); if (y !== undefined) o[k] = y; }
    return o;
  }
  const isPlain = (v) => v && typeof v === 'object' && !Array.isArray(v) && v.$p === undefined;
  function unpack(v, g) {
    if (v == null || typeof v !== 'object') return v;
    if (v.$p !== undefined) return g.players[v.$p] || null;
    if (Array.isArray(v)) return v.map((x) => unpack(x, g));
    const o = {};
    for (const k of Object.keys(v)) o[k] = unpack(v[k], g);
    return o;
  }
  // merge into the existing object so the renderer keeps the same ruck / restart objects while they last
  function merge(target, v, g) {
    if (!isPlain(v)) return unpack(v, g);
    if (!target || typeof target !== 'object' || Array.isArray(target) || target instanceof Set || (typeof target.id === 'number' && g.players[target.id] === target)) target = {};
    for (const k of Object.keys(target)) if (!(k in v)) delete target[k];
    for (const k of Object.keys(v)) target[k] = merge(target[k], v[k], g);
    return target;
  }

  class MatchHost {
    constructor(sess, game) {
      this.sess = sess; this.game = game;
      this.held = {}; this.once = {}; this.events = []; this.seq = 0; this.lastSnap = -1; this.pk = []; this.pkStr = '';
      this.offs = [];
      this.off = [
        sess.on('in', (m) => this.onInput(m)),
      ];
    }
    onInput(m) {
      if (m.h) this.held = m.h;
      if (m.o) for (const k of m.o) if (ONE_SHOT.includes(k)) this.once[k] = true;
      if (m.c != null) this.once.convAt = +m.c;
    }
    // team 1's input for a fixed sub-step: one-shot presses go to the first sub-step only
    input(first) {
      const h = this.held;
      const base = { mx: +h.mx || 0, my: +h.my || 0, sprint: !!h.sprint, kickHeld: !!h.kickHeld, dropHeld: !!h.dropHeld };
      if (!first) return Object.assign(base, ONE_SHOT_OFF);
      const r = Object.assign(base, this.once);
      this.once = {};
      return r;
    }
    queue(evs) { for (const e of evs) this.events.push(e); }
    // after the frame's sub-steps: a snapshot at ~30 Hz (always on a state change)
    tick(force) {
      const g = this.game, t = now();
      if (!force && t - this.lastSnap < 1 / SNAP_HZ - 0.002 && g.state === this.lastState) return;
      this.lastSnap = t; this.lastState = g.state;
      this.sess.send(this.snapshot(g, t));
    }
    snapshot(g, t) {
      const keys = new Set(this.pk);
      for (const p of g.players) for (const k of Object.keys(p)) if (!P_SKIP.has(k)) keys.add(k);
      const pk = [...keys], pkStr = pk.join(',');
      const s = { t: 'sn', n: ++this.seq, w: t };
      if (pkStr !== this.pkStr) { this.pk = pk; this.pkStr = pkStr; s.pk = pk; }
      s.P = g.players.map((p) => this.pk.map((k) => { const y = pack(p[k], g, 1); return y === undefined ? null : y; }));
      const ball = {};
      for (const k of Object.keys(g.ball)) if (k !== 'rolled') ball[k] = g.ball[k];
      s.B = pack(ball, g, 0);
      const X = {};
      for (const k of Object.keys(g)) if (!G_SKIP.has(k)) { const y = pack(g[k], g, 0); if (y !== undefined) X[k] = y; }
      s.X = X;
      s.T = g.teams.map((tm) => ({ score: tm.score, tries: tm.tries, drops: tm.drops, dir: tm.dir }));
      s.C = g.hc.map((h) => (h.controlled ? h.controlled.id : -1));
      s.S = g.hc.map((h) => (h.switchTo ? h.switchTo.id : -1));
      s.Q = g.hc.map((h) => h.prompts.slice());
      if (this.events.length) { s.E = this.events.map((e) => pack(e, g, 0)); this.events = []; }
      if (this.seq % 15 === 1 || g.state === 'fulltime' || g.state === 'halftime') s.ST = { s: pack(g.stats, g, 0), p: g.players.map((p) => p.st) };
      return s;
    }
    close() { for (const f of this.off) f(); }
  }

  class MatchGuest {
    constructor(sess, game) {
      this.sess = sess; this.game = game;
      game.hT = 1;   // `controlled`, prompts... read the guest's side
      this.buf = []; this.pk = []; this.fired = 0; this.offs = []; this.applied = -1;
      this.lastSend = 0; this.lastHeld = '';
      this.off = [sess.on('sn', (m) => this.onSnap(m))];
    }
    onSnap(m) {
      if (m.pk) this.pk = m.pk;
      m.keys = this.pk;
      m.recv = now();
      // clock offset: host wall time vs ours, the least delayed packet of the last few seconds
      this.offs.push(m.recv - m.w);
      if (this.offs.length > 90) this.offs.shift();
      this.buf.push(m);
      while (this.buf.length > 60) this.buf.shift();
    }
    get ready() { return this.buf.length > 0; }
    // set the guest Game to the host's state DELAY s ago; returns the events now due
    pull() {
      const g = this.game, buf = this.buf;
      if (!buf.length) return [];
      const off = Math.min(...this.offs), rt = now() - off - DELAY;
      let i = buf.length - 1;
      while (i > 0 && buf[i].w > rt) i--;
      const a = buf[i], b = buf[i + 1] || null;
      const u = b ? Math.max(0, Math.min(1, (rt - a.w) / Math.max(1e-3, b.w - a.w))) : 0;
      if (this.applied !== a.n) { this.applyFull(g, a); this.applied = a.n; }
      // positions between the two snapshots (never across a jump: kick-off line-ups, set-piece placements)
      if (b) {
        for (let k = 0; k < g.players.length; k++) {
          const p = g.players[k], pa = a.P[k], pb = b.P[k];
          for (const key of P_LERP) {
            const ia = a.keys.indexOf(key), ib = b.keys.indexOf(key);
            if (ia < 0 || ib < 0) continue;
            const va = pa[ia], vb = pb[ib];
            if (typeof va !== 'number' || typeof vb !== 'number') continue;
            if ((key === 'x' || key === 'y') && Math.abs(vb - va) > 4) continue;
            p[key] = va + (vb - va) * u;
          }
        }
        const ba = a.B, bb = b.B, bl = g.ball;
        if (Math.hypot((bb.x || 0) - (ba.x || 0), (bb.y || 0) - (ba.y || 0)) < 8) for (const key of B_LERP) if (typeof ba[key] === 'number' && typeof bb[key] === 'number') bl[key] = ba[key] + (bb[key] - ba[key]) * u;
        if (typeof a.X.stateT === 'number' && typeof b.X.stateT === 'number' && b.X.stateT >= a.X.stateT) g.stateT = a.X.stateT + (b.X.stateT - a.X.stateT) * u;
        if (typeof a.X.time === 'number' && typeof b.X.time === 'number') g.time = a.X.time + (b.X.time - a.X.time) * u;
      }
      // drop what is behind us (keep one before the render point)
      while (buf.length > 2 && buf[1].w <= rt) buf.shift();
      // events of every snapshot up to the render point
      const out = [];
      for (const s of this.buf) {
        if (s.n > a.n) break;
        if (s.n <= this.fired) continue;
        this.fired = s.n;
        if (s.E) for (const e of s.E) out.push(unpack(e, g));
      }
      return out;
    }
    applyFull(g, s) {
      const keys = s.keys;
      for (let k = 0; k < g.players.length; k++) {
        const p = g.players[k], row = s.P[k];
        for (let j = 0; j < keys.length; j++) p[keys[j]] = unpack(row[j], g);
      }
      const rolled = g.ball.rolled;
      merge(g.ball, s.B, g);
      g.ball.rolled = rolled || new Set();
      for (const k of Object.keys(s.X)) g[k] = merge(g[k], s.X[k], g);
      s.T.forEach((t, i) => Object.assign(g.teams[i], t));
      for (let t = 0; t < 2; t++) {
        const h = g.hc[t];
        h.controlled = s.C[t] >= 0 ? g.players[s.C[t]] : null;
        h.switchTo = s.S[t] >= 0 ? g.players[s.S[t]] : null;
        h.prompts.length = 0; for (const q of s.Q[t]) h.prompts.push(q);
      }
      if (s.ST) {
        unpack(s.ST.s, g).forEach((st, i) => Object.assign(g.stats[i], st));
        s.ST.p.forEach((st, i) => Object.assign(g.players[i].st, st));
      }
    }
    // the guest's input to the host: held state on change (and at 30 Hz), one-shot presses as they happen
    push(inp) {
      const h = { mx: Math.round((inp.mx || 0) * 100) / 100, my: Math.round((inp.my || 0) * 100) / 100, sprint: !!inp.sprint, kickHeld: !!inp.kickHeld, dropHeld: !!inp.dropHeld };
      const o = ONE_SHOT.filter((k) => inp[k]);
      const hs = JSON.stringify(h), t = now();
      if (!o.length && hs === this.lastHeld && t - this.lastSend < 1 / SNAP_HZ) return;
      const m = { t: 'in', h };
      if (o.length) m.o = o;
      if (inp.convAt != null && inp.confirm) m.c = inp.convAt;
      this.sess.send(m);
      this.lastHeld = hs; this.lastSend = t;
    }
    close() { for (const f of this.off) f(); }
  }

  // ======================================================================= pub
  const PUB_DELAY = 0.06;   // s: jitter buffer for the guest's presses on the host
  function pubAttach(pg, role, sess, names) {
    if (!pg || !pg.sim || typeof pg._ready !== 'function') return false;
    const offs = [];
    pg.net = { role };
    pg.names = names.slice();
    // plates: nicknames, both drink with SPACE (or ENTER, or a click) on their own machine
    pg._setPlates = function () {
      this.hud.setPlayers([
        { name: this.names[0], nick: role === 'host' ? tr('Toi · Espace', 'You · Space') : tr('Hôte · en ligne', 'Host · online'), color: this.colors[0] },
        { name: this.names[1], nick: role === 'guest' ? tr('Toi · Espace', 'You · Space') : tr('Invité · en ligne', 'Guest · online'), color: this.colors[1] },
      ]);
    };
    pg._setPlates();
    const me = role === 'host' ? 0 : 1;
    if (role === 'host') {
      let sched = [];          // guest presses: host time to apply them
      const offset = [];
      const wrapSim = (sim) => {
        const dr = sim.drainEvents.bind(sim);
        sim.drainEvents = () => { const e = dr(); for (const x of e) out.push(x); return e; };
        return sim;
      };
      let out = [];
      wrapSim(pg.sim);
      const newSim = pg._newSim.bind(pg);
      pg._newSim = () => wrapSim(newSim());
      const setPhase = pg._setPhase.bind(pg);
      const sendPhase = () => sess.send({ t: 'pph', ph: pg.phase, round: pg.match.round, score: pg.match.score.slice(), results: pg.match.results.map((r) => ({ round: r.round, drink: r.drink, winner: r.winner, times: r.times })), fmt: pg.match.format });
      pg._setPhase = (p) => { setPhase(p); sendPhase(); };
      offs.push(sess.on('pp', (m) => {
        // map the guest's clock onto ours (least-delayed message wins), keep its spacing, add a small buffer
        const t = now();
        offset.push(t - m.ts); if (offset.length > 40) offset.shift();
        const at = Math.max(t, m.ts + Math.min(...offset) + PUB_DELAY);
        sched.push(at);
      }));
      const step = pg.step.bind(pg);
      let last = 0;
      pg.step = (dt) => {
        const t = now();
        if (sched.length) { const due = sched.filter((x) => x <= t); sched = sched.filter((x) => x > t); for (let k = 0; k < due.length; k++) pg._press(1); }
        step(dt);
        if (t - last >= 1 / SNAP_HZ) {
          last = t;
          const s = pg.sim;
          sess.send({ t: 'ps', ph: pg.phase, sim: { t: s.t, over: s.over, winner: s.winner, p: s.p, bubbleAt: s.bubbleAt, shots: s.shots }, ev: out });
          out = [];
        }
      };
      // only the host's own key: player 0 (the guest's arrive over the wire)
      pg._keydown = function (e) {
        if (this.dead) return;
        const c = e.code;
        if (c === 'Escape') { e.preventDefault(); if (e.stopPropagation) e.stopPropagation(); this._back(true); return; }
        if (c !== 'Space' && c !== 'Enter' && c !== 'NumpadEnter') return;
        e.preventDefault(); if (e.repeat) return;
        this._press(0);
      };
      pg._pointer = function (e) {
        if (this.dead) return;
        if (e.target && e.target.closest && (e.target.closest('.pq-panel') || e.target.closest('.pq-btn'))) return;
        e.preventDefault(); this._press(0);
      };
      // end of the duel: a press = rematch (never back to an in-game lobby)
      const press = pg._press.bind(pg);
      pg._press = (i, enter) => { if (pg.phase === 'matchEnd') { if (pg.phaseT >= 1.6) pg._startMatch(); return; } press(i, false); };
      sendPhase();
    } else {
      // guest: a mirror. The sim never runs here; each step takes the latest host state and its events
      let latest = null;
      const inbox = [];
      const mirror = (sim) => {
        sim.step = () => {
          if (latest) {
            const L = latest.sim;
            sim.t = L.t; sim.over = L.over; sim.winner = L.winner;
            sim.bubbleAt = L.bubbleAt || sim.bubbleAt; sim.shots = L.shots || sim.shots;
            L.p.forEach((p, i) => Object.assign(sim.p[i], p));
          }
          while (inbox.length) sim.events.push(inbox.shift());
        };
        return sim;
      };
      mirror(pg.sim);
      const newSim = pg._newSim.bind(pg);
      pg._newSim = () => mirror(newSim());
      pg._nextRound = () => {};   // the host moves the duel on
      const ready = pg._ready.bind(pg);
      offs.push(sess.on('ps', (m) => { latest = m; if (m.ev) for (const e of m.ev) inbox.push(e); }));
      offs.push(sess.on('pph', (m) => {
        if (m.ph === 'ready') {
          if (m.round === 0 && (pg.finished || pg.phase === 'matchEnd')) { pg.finished = false; pg.roundStats = []; pg.confList.length = 0; }
          if (m.fmt) pg.match.format = m.fmt.slice();
          pg.match.round = m.round; pg.match.score = m.score.slice(); pg.match.results = (m.results || []).slice();
          latest = null; inbox.length = 0;
          ready();
        } else if (m.ph === 'countdown' && pg.phase !== 'countdown') pg._countdown();
      }));
      const send = () => sess.send({ t: 'pp', ts: now() });
      pg._keydown = function (e) {
        if (this.dead) return;
        const c = e.code;
        if (c === 'Escape') { e.preventDefault(); if (e.stopPropagation) e.stopPropagation(); this._back(true); return; }
        if (c !== 'Space' && c !== 'Enter' && c !== 'NumpadEnter') return;
        e.preventDefault(); if (e.repeat) return;
        send();
      };
      pg._pointer = function (e) {
        if (this.dead) return;
        if (e.target && e.target.closest && (e.target.closest('.pq-panel') || e.target.closest('.pq-btn'))) return;
        e.preventDefault(); send();
      };
      pg._press = () => {};
      pg._panelClick = (e) => { const b = e.target.closest('[data-act]'); if (!b) return; e.stopPropagation(); if (b.dataset.act === 'quit' || b.dataset.act === 'lobby') pg._back(true); else send(); };
    }
    // the panel buttons of the duel's end: rematch / leave
    if (role === 'host') pg._panelClick = (e) => { const b = e.target.closest('[data-act]'); if (!b) return; e.stopPropagation(); if (b.dataset.act === 'quit' || b.dataset.act === 'lobby') pg._back(true); else pg._press(0); };
    void me;
    const destroy = pg.destroy.bind(pg);
    pg.destroy = () => { for (const f of offs) f(); destroy(); };
    return true;
  }

  // ======================================================================= lobby screen
  const st = {
    view: 'home', sess: null, err: '', busy: false, mode: 'match', code: '',
    mine: null, theirs: null, league: 'top14', half: 120, speed: 0.75, weather: 'auto', format: 'classique',
    playing: null, wantLocal: false,
  };
  let ctx = null;
  const isHost = () => st.sess && st.sess.role === 'host';
  const nick = () => (R.Save.nickname || tr('Joueur', 'Player'));

  function setErr(code) { st.err = code ? R.Net.reason(code) : ''; st.errCode = code || ''; }
  function teamTile(t, sel) {
    return `<button class="ol-team ${sel ? 'on' : ''}" data-ol-team="${t.id}" style="--c1:${t.colors.primary}" title="${esc(t.name)}">${R.Cards.crest(t)}<span>${esc(t.short || t.name)}</span><em>${t.rating}</em></button>`;
  }
  function sideHTML(label, name, teamId, you, pint) {
    const t = teamId && R.teamById(teamId);
    const team = pint ? '' : `<div class="ol-side-t">${t ? `${R.Cards.crest(t)}<b>${esc(t.name)}</b><em>${t.rating}</em>` : `<i>${tr('Choisit son équipe…', 'Picking a team…')}</i>`}</div>`;
    return `<div class="ol-side ${you ? 'you' : ''}" style="--c1:${t ? t.colors.primary : pint ? (you ? '#3B6CFF' : '#E5484D') : '#3B6CFF'}">
      <div class="ol-side-k">${label}${you ? ` · ${tr('toi', 'you')}` : ''}</div><div class="ol-side-n">${esc(name)}</div>${team}</div>`;
  }
  function seg(key, opts, v, enabled) {
    return `<div class="seg ol-seg" data-ol-seg="${key}">${opts.map((o) => `<button ${enabled ? '' : 'disabled'} class="${String(o[0]) === String(v) ? 'on' : ''}" data-v="${o[0]}">${o[1]}</button>`).join('')}</div>`;
  }
  function render() {
    const body = $('olBody'); if (!body) return;
    const v = st.view, err = st.err ? `<div class="ol-err" role="alert">${esc(st.err)}${st.errCode === 'broker' && R.Net.mode() !== 'local' ? ` <button class="link" data-ol="local">${tr('Tester en local', 'Test locally')}</button>` : ''}</div>` : '';
    const local = R.Net.mode() === 'local';
    if (v === 'home') {
      body.innerHTML = `<div class="ol-wrap">
        <div class="ol-head"><div class="ol-k">${tr('1 contre 1 · en ligne', '1 v 1 · online')}${local ? ` · <b>${tr('mode local', 'local mode')}</b>` : ''}</div>
          <div class="ol-modes">${seg('mode', [['match', tr('Match', 'Match')], ['pint', tr('3ème mi-temps', 'Third half')]], st.mode, true)}</div></div>
        <div class="ol-cards">
          <div class="ol-card"><h3>${tr('Créer un salon', 'Create a lobby')}</h3><p>${tr('Tu reçois un code de 5 caractères à donner à ton adversaire.', 'You get a 5-character code to give your opponent.')}</p>
            <button class="btn" data-ol="host" ${st.busy ? 'disabled' : ''}>${tr('Créer', 'Create')}</button></div>
          <form class="ol-card" id="olJoin" autocomplete="off"><h3>${tr('Rejoindre', 'Join')}</h3><p>${tr('Entre le code du salon de ton adversaire.', 'Enter your opponent’s lobby code.')}</p>
            <div class="ol-join"><input id="olCode" spellcheck="false" autocapitalize="characters" placeholder="CODE" value="${esc(st.code)}" aria-label="${tr('Code du salon', 'Lobby code')}"><button class="btn" type="submit" ${st.busy ? 'disabled' : ''}>${tr('Rejoindre', 'Join')}</button></div></form>
        </div>${err}
        <p class="ol-foot">${local ? tr('Mode local : deux onglets du même navigateur.', 'Local mode: two tabs of the same browser.') + ` <button class="link" data-ol="p2p">${tr('Repasser en ligne', 'Back to online')}</button>` : tr('Connexion directe entre navigateurs (WebRTC). Ton pseudo : ', 'Direct browser-to-browser connection (WebRTC). Your nickname: ') + `<b>${esc(nick())}</b>`}</p></div>`;
      return;
    }
    if (v === 'hosting') {
      body.innerHTML = `<div class="ol-wrap ol-wait">
        <div class="ol-k">${tr('Ton salon', 'Your lobby')} · ${st.mode === 'pint' ? tr('3ème mi-temps', 'Third half') : tr('Match', 'Match')}</div>
        <div class="ol-code" id="olCodeBig">${st.sess ? esc(st.sess.code) : '·····'}</div>
        <div class="ol-wait-row"><button class="btn alt" data-ol="copy" ${st.sess ? '' : 'disabled'}>${tr('Copier le code', 'Copy code')}</button><button class="btn alt" data-ol="cancel">${tr('Annuler', 'Cancel')}</button></div>
        <p class="ol-status"><i class="ol-dot"></i>${st.sess ? tr('En attente d’un adversaire…', 'Waiting for an opponent…') : tr('Ouverture du salon…', 'Opening the lobby…')}</p>${err}</div>`;
      return;
    }
    if (v === 'joining') {
      body.innerHTML = `<div class="ol-wrap ol-wait"><div class="ol-k">${tr('Connexion au salon', 'Joining lobby')}</div><div class="ol-code">${esc(st.code)}</div>
        <p class="ol-status"><i class="ol-dot"></i>${tr('Connexion…', 'Connecting…')}</p><div class="ol-wait-row"><button class="btn alt" data-ol="cancel">${tr('Annuler', 'Cancel')}</button></div>${err}</div>`;
      return;
    }
    // connected lobby
    const host = isHost(), s = st.sess;
    const hostName = host ? nick() : s.peerNick, guestName = host ? s.peerNick : nick();
    const hostTeam = host ? st.mine : st.theirs, guestTeam = host ? st.theirs : st.mine;
    const pint = st.mode === 'pint';
    const list = R.ALL_TEAMS.filter((t) => t.league === st.league).sort((a, b) => (st.league === 'intl' ? (a.rank || 99) - (b.rank || 99) : b.rating - a.rating));
    const ready = pint || (st.mine && st.theirs);
    body.innerHTML = `<div class="ol-lobby">
      <div class="ol-bar"><div class="ol-k">${tr('Salon', 'Lobby')} <b class="ol-codesm">${esc(s.code)}</b> · ${s.transport === 'local' ? tr('local', 'local') : 'P2P'}${s.rtt ? ` · ${Math.round(s.rtt)} ms` : ''}</div>
        <div class="ol-modes">${seg('mode', [['match', tr('Match', 'Match')], ['pint', tr('3ème mi-temps', 'Third half')]], st.mode, host)}</div>
        <button class="btn alt ol-leave" data-ol="leave">${tr('Quitter le salon', 'Leave lobby')}</button></div>
      <div class="ol-vs">${sideHTML(pint ? tr('Hôte', 'Host') : tr('Hôte · attaque à droite', 'Host · attacks right'), hostName, hostTeam, host, pint)}
        <div class="ol-vs-x">VS</div>${sideHTML(pint ? tr('Invité', 'Guest') : tr('Invité · attaque à gauche', 'Guest · attacks left'), guestName, guestTeam, !host, pint)}</div>
      ${pint ? `<div class="ol-panel ol-wide"><h3>${tr('La tournée', 'The round')}</h3>${seg('format', Object.keys(R.PINT.FORMATS).map((k) => [k, R.PINT.FORMATS[k].name]), st.format, host)}
          <p class="ol-note">${tr('Au meilleur des 3 manches. Chacun boit avec ESPACE sur son ordinateur.', 'Best of 3 rounds. Each drinks with SPACE on their own computer.')}</p></div>`
        : `<div class="ol-panel"><h3>${tr('Ton équipe', 'Your team')}</h3>
          <div class="tabs ol-tabs"><button data-ol-league="top14" class="${st.league === 'top14' ? 'on' : ''}">Top 14</button><button data-ol-league="intl" class="${st.league === 'intl' ? 'on' : ''}">Nations</button></div>
          <div class="ol-grid">${list.map((t) => teamTile(t, t.id === st.mine)).join('')}</div></div>
        <div class="ol-panel ol-set"><h3>${tr('Réglages du match', 'Match settings')}${host ? '' : ` <small>${tr('(l’hôte décide)', '(the host decides)')}</small>`}</h3>
          <div class="ol-opt"><span>${tr('Mi-temps', 'Half')}</span>${seg('half', [[120, '2 min'], [180, '3 min'], [300, '5 min']], st.half, host)}</div>
          <div class="ol-opt"><span>${tr('Vitesse', 'Speed')}</span>${seg('speed', [[0.6, tr('Lent', 'Slow')], [0.75, 'Normal'], [1, tr('Rapide', 'Fast')]], st.speed, host)}</div>
          <div class="ol-opt"><span>${tr('Météo', 'Weather')}</span>${seg('weather', [['auto', 'Auto'], ['clear', tr('Sec', 'Dry')], ['rain', tr('Pluie', 'Rain')]], st.weather, host)}</div>
          <p class="ol-note">${tr('Match amical : pas de crédits ni de bilan.', 'Friendly: no credits, no record.')}</p></div>`}
      <div class="ol-go">${err}${host ? `<button class="btn" data-ol="start" ${ready ? '' : 'disabled'}>${pint ? tr('TRINQUER', 'CHEERS') : tr('COUP D’ENVOI', 'KICK OFF')}</button>` : `<p class="ol-status"><i class="ol-dot"></i>${tr('L’hôte lance la partie', 'The host starts the game')}</p>`}</div></div>`;
  }

  // host: the lobby state to the guest
  function syncLobby() {
    if (!isHost()) return;
    st.sess.send({ t: 'lb', mode: st.mode, team: st.mine, half: st.half, speed: st.speed, weather: st.weather, format: st.format });
  }
  function wire(sess) {
    st.sess = sess; st.theirs = null;
    sess.onClose((why) => {
      if (st.sess !== sess) return;
      st.sess = null; st.view = 'home'; st.theirs = null;
      setErr(why === 'closed' ? '' : why);
      if (st.playing) { const p = st.playing; st.playing = null; if (ctx) ctx.toMenu('online'); if (p && why !== 'closed') R.UI.toast(R.Net.reason(why)); }
      else if (R.UI.current === 'online') render();
    });
    sess.on('lb', (m) => {
      st.mode = m.mode === 'pint' ? 'pint' : 'match'; st.theirs = m.team || null;
      st.half = m.half; st.speed = m.speed; st.weather = m.weather; st.format = m.format;
      if (!st.playing && R.UI.current === 'online') render();
    });
    sess.on('pick', (m) => { st.theirs = R.teamById(m.team) ? m.team : null; if (R.UI.current === 'online' && !st.playing) render(); });
    sess.on('go', (m) => startGame(m));
    sess.on('leave', () => {
      // the other side left the game: both back to the lobby
      if (st.playing) { st.playing = null; R.UI.toast(tr('Ton adversaire a quitté la partie', 'Your opponent left the game')); ctx.toMenu('online'); }
    });
    // ping shown in the lobby bar
    let lastRtt = 0;
    const iv = setInterval(() => { if (sess.closed) { clearInterval(iv); return; } if (R.UI.current === 'online' && !st.playing && Math.abs(sess.rtt - lastRtt) > 8) { lastRtt = sess.rtt; const el = document.querySelector('.ol-bar .ol-k'); if (el) render(); } }, 2000);
  }

  async function doHost() {
    st.busy = true; setErr(''); st.view = 'hosting'; render();
    try {
      const pending = R.Net.host({ nick: nick(), onStatus: (s) => { if (s === 'connected') { st.view = 'lobby'; R.UI.toast(tr('{n} a rejoint le salon', '{n} joined the lobby', { n: st.sess.peerNick })); if (ctx) ctx.audio.play('coin'); syncLobby(); render(); } } });
      const sess = await pending;
      if (st.view !== 'hosting') { sess.close('closed'); return; }   // cancelled meanwhile
      wire(sess); render();
    } catch (e) { st.view = 'home'; setErr(e.code || 'broker'); render(); } finally { st.busy = false; if (R.UI.current === 'online' && !st.playing) render(); }
  }
  async function doJoin(code) {
    code = R.Net.cleanCode(code); st.code = code;
    if (!R.Net.validCode(code)) { setErr('badcode'); render(); return; }
    st.busy = true; setErr(''); st.view = 'joining'; render();
    try {
      const sess = await R.Net.join(code, { nick: nick() });
      if (st.view !== 'joining') { sess.close('closed'); return; }
      wire(sess); st.view = 'lobby';
      if (st.mine) sess.send({ t: 'pick', team: st.mine });
      if (ctx) ctx.audio.play('coin');
      render();
    } catch (e) { st.view = 'home'; setErr(e.code || 'connect'); render(); } finally { st.busy = false; if (R.UI.current === 'online' && !st.playing) render(); }
  }
  function leave() { if (st.sess) { const s = st.sess; st.sess = null; s.close('closed'); } st.view = 'home'; st.theirs = null; }

  function startGame(m) {
    if (!ctx) return;
    const host = isHost();
    if (m.kind === 'pint') {
      st.playing = 'pint';
      const names = host ? [nick(), st.sess.peerNick] : [st.sess.peerNick, nick()];
      ctx.startPint('online', 'normal', { format: m.format, online: { role: host ? 'host' : 'guest', sess: st.sess, names } });
      return;
    }
    const A = R.teamById(m.a), B = R.teamById(m.b);
    if (!A || !B) { R.UI.toast(tr('Équipe inconnue', 'Unknown team')); return; }
    st.playing = 'match';
    ctx.startMatch(A, B, { halfLength: m.half, timeScale: m.speed, difficulty: 'normal', weather: m.weather.kind, rainIntensity: m.weather.intensity,
      online: { role: host ? 'host' : 'guest', sess: st.sess, names: host ? [nick(), st.sess.peerNick] : [st.sess.peerNick, nick()] } });
  }
  function hostStart() {
    if (!isHost()) return;
    let m;
    if (st.mode === 'pint') m = { t: 'go', kind: 'pint', format: st.format };
    else {
      if (!st.mine || !st.theirs) return;
      const rain = st.weather === 'rain' || (st.weather === 'auto' && Math.random() < 0.2);
      m = { t: 'go', kind: 'match', a: st.mine, b: st.theirs, half: st.half, speed: st.speed, weather: { kind: rain ? 'rain' : 'clear', intensity: rain ? 0.55 + Math.random() * 0.45 : 0 } };
    }
    st.sess.send(m);
    startGame(m);
  }

  function click(e) {
    const b = e.target.closest('[data-ol],[data-ol-team],[data-ol-league],[data-ol-seg] button');
    if (!b || b.disabled) return;
    ctx.audio.init(); ctx.audio.play('menu');
    if (b.dataset.olTeam) { st.mine = b.dataset.olTeam; if (st.sess) { if (isHost()) syncLobby(); else st.sess.send({ t: 'pick', team: st.mine }); } render(); return; }
    if (b.dataset.olLeague) { st.league = b.dataset.olLeague; render(); return; }
    const sg = b.closest('[data-ol-seg]');
    if (sg) {
      const k = sg.dataset.olSeg, raw = b.dataset.v;
      if (st.sess && !isHost()) return;
      st[k] = k === 'half' ? parseInt(raw, 10) : k === 'speed' ? parseFloat(raw) : raw;
      syncLobby(); render(); return;
    }
    const a = b.dataset.ol;
    if (a === 'host') doHost();
    else if (a === 'cancel') { leave(); setErr(''); render(); }
    else if (a === 'leave') { leave(); setErr(''); render(); }
    else if (a === 'copy') { const c = st.sess && st.sess.code; if (c) { try { navigator.clipboard.writeText(c); } catch (er) { /* ignore */ } R.UI.toast(tr('Code copié : {c}', 'Code copied: {c}', { c })); } }
    else if (a === 'start') hostStart();
    else if (a === 'local') { R.Net.forceLocal = true; setErr(''); render(); }
    else if (a === 'p2p') { R.Net.forceLocal = false; try { const q = new URLSearchParams(location.search); if (q.get('net')) { q.delete('net'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '')); } } catch (er) { /* ignore */ } render(); }
  }

  R.Online = {
    MatchHost, MatchGuest, pubAttach, pack, unpack,
    get session() { return st.sess; },
    // open the lobby screen with a mode preset ('match' | 'pint')
    open(mode) { if (mode && !st.sess) st.mode = mode; R.UI.show('online'); },
    // a match / duel ended or was quit: back to the lobby (the connection stays up)
    ended(notify) { if (notify && st.sess) st.sess.send({ t: 'leave' }); st.playing = null; },
    get playing() { return st.playing; },
    left() { if (!st.playing) leave(); },
  };

  R.UI.register('online', {
    render() { if (!st.sess && st.view !== 'hosting' && st.view !== 'joining') st.view = 'home'; render(); },
    init(c) {
      ctx = c;
      const body = $('olBody');
      body.addEventListener('click', click);
      body.addEventListener('submit', (e) => { if (e.target.id === 'olJoin') { e.preventDefault(); doJoin($('olCode').value); } });
      body.addEventListener('input', (e) => { if (e.target.id === 'olCode') { const v = R.Net.cleanCode(e.target.value).slice(0, 5); if (v !== e.target.value) e.target.value = v; st.code = v; } });
      R.I18n.onChange(() => { if (R.UI.current === 'online') render(); });
      addEventListener('beforeunload', () => { if (st.sess) st.sess.close('closed'); });
    },
  });
})(globalThis);
