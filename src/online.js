// ONLINE 1V1: the lobby screen (#online), and the sync glue for an online match and an online pub duel.
// Transport: src/net.js (Rugby.Net) — a reliable ordered JSON channel plus an unreliable unordered binary one.
//
// Match — HOST-AUTHORITATIVE. The host runs the real engine with two humans (new Game({humans: [0, 1]})): team 0 is
// the host, team 1 the guest.
//  · guest → host: the held input (stick, sprint, kick / drop held) as a 6-byte packet on the fast channel at a steady
//    30 Hz (and at once when it changes), one-shot presses (pass, sidestep, tackle…) on the reliable channel with a
//    sequence number (the host applies each once).
//  · host → guest, ~30 Hz: a binary snapshot on the fast channel (every player's and the ball's numeric fields,
//    quantised to 1/100 in Int16, ~1 KB), and on the reliable channel only what changed among the rest (strings,
//    flags, ruck / restart / conversion objects, scores, controlled players, prompts) plus the engine events.
//    A lost snapshot is simply skipped; nothing waits for it.
//  · the guest keeps a Game that never simulates: each frame it is set to the host's state `delay` behind (positions
//    interpolated; extrapolated for a moment when packets are late), `delay` adapting to the measured jitter. The
//    guest's own player is predicted from its own stick at once and pulled smoothly onto the host's position.
// Pub — the host runs the PintGame (duo mode). The guest's presses are timestamped and replayed on the host at the same
// spacing (a short jitter buffer keeps the rhythm); the host streams the PintSim state (fast channel, latest wins),
// the sim events and every phase change (reliable). Anything malformed is dropped, never thrown.
(function (root) {
  'use strict';
  const R = root.Rugby;
  const $ = (id) => document.getElementById(id);
  const tr = (f, e, v) => R.I18n.tr(f, e, v);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const now = () => performance.now() / 1000;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const seqNewer = (a, b) => ((a - b) & 0xffff) !== 0 && ((a - b) & 0xffff) < 0x8000;   // u16 sequence a after b

  // ======================================================================= match: encoding
  const P_SKIP = new Set(['id', 'team', 'slot', 'num', 'name', 'pos', 'nat', 'ovr', 'spd', 'str', 'tac', 'han', 'kic', 'end', 'st', 'decT', '_open', '_lane', 'hdx', 'hdy', 'offloadT']);
  const G_SKIP = new Set(['diffName', 'diff', 'halfLength', 'rand', 'autopilot', 'humanOn', 'versus', 'hT', 'hc', 'inp', 'knockout', 'weather', 'wet', 'wetK', 'advOk', 'assist',
    'timeScale', 'teamDefs', 'teams', 'stats', 'players', 'ball', 'events', 'firstKicker', 'tryReplayed', '_loose', '_sepBudget', 'time', 'stateT', 'clock']);
  const B_SKIP = new Set(['rolled']);
  const ONE_SHOT = ['passSmart', 'switch', 'passUp', 'passDown', 'dive', 'sidestep', 'fend', 'grubber', 'confirm'];
  const ONE_SHOT_OFF = { passSmart: false, switch: false, passUp: false, passDown: false, dive: false, sidestep: false, confirm: false, grubber: false, fend: false };
  const SNAP_HZ = 30, HDR = 24, NONE = -32768;
  const WRAP = { phase: 300, spin: 300 };            // ever-growing angles: sent modulo
  const LERP_P = ['x', 'y', 'vx', 'vy', 'phase', 'fx', 'fy'], LERP_B = ['x', 'y', 'z', 'spin'];
  const T_FAST = 1, T_IN = 2, T_PUB = 3;

  function q16(k, v) {
    if (typeof v !== 'number' || !isFinite(v)) return NONE;
    if (WRAP[k]) v = ((v % WRAP[k]) + WRAP[k]) % WRAP[k];
    const r = Math.round(v * 100);
    return r > 32767 ? 32767 : r < -32767 ? -32767 : r;
  }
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
  const pctl = (arr, f) => { if (!arr.length) return 0; const a = arr.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(a.length * f))]; };

  // ---------- small connection-quality badge (both sides, online matches only) ----------
  let badge = null;
  function badgeSet(info) {
    if (!info) { if (badge) { badge.remove(); badge = null; } return; }
    if (!badge) {
      badge = document.createElement('div'); badge.id = 'olNet'; badge.className = 'ol-net';
      document.body.appendChild(badge);
    }
    const q = info.bad ? 'bad' : info.fair ? 'fair' : 'good';
    badge.className = 'ol-net ' + q;
    badge.innerHTML = `<i></i><b>${info.ping != null ? Math.round(info.ping) + ' ms' : '—'}</b>${info.note ? `<span>${esc(info.note)}</span>` : ''}`;
    badge.title = info.title || '';
  }

  // ======================================================================= match: host
  class MatchHost {
    constructor(sess, game) {
      this.sess = sess; this.game = game;
      this.held = {}; this.once = {}; this.events = [];
      this.seq = 0; this.lastSnap = -1; this.ver = 0; this.pk = []; this.bk = []; this.pkSet = new Set(); this.bkSet = new Set();
      this.lastP = game.players.map(() => ({})); this.lastB = {}; this.lastX = {}; this.lastMisc = {};
      this.inSeq = -1; this.inOnce = 0; this.inGot = []; this.lastStats = 0; this.lastBadge = 0;
      this.off = [
        sess.onFast((buf) => this.onFast(buf)),
        sess.on('in1', (m) => this.onOnce(m)),
      ];
    }
    onFast(buf) {
      if (buf.byteLength < 6) return;
      const v = new DataView(buf);
      if (v.getUint8(0) !== T_IN) return;
      const s = v.getUint16(2);
      this.inGot.push(now());
      if (this.inSeq >= 0 && !seqNewer(s, this.inSeq)) return;   // late / duplicate: an older stick position
      this.inSeq = s;
      const bits = v.getUint8(1);
      this.held = { mx: v.getInt8(4) / 100, my: v.getInt8(5) / 100, sprint: !!(bits & 1), kickHeld: !!(bits & 2), dropHeld: !!(bits & 4) };
    }
    onOnce(m) {
      if (typeof m.s !== 'number' || m.s <= this.inOnce) return;   // each press once
      this.inOnce = m.s;
      if (m.h && typeof m.h === 'object') this.held = { mx: +m.h.mx || 0, my: +m.h.my || 0, sprint: !!m.h.sprint, kickHeld: !!m.h.kickHeld, dropHeld: !!m.h.dropHeld };
      if (Array.isArray(m.o)) for (const k of m.o) if (ONE_SHOT.includes(k)) this.once[k] = true;
      if (typeof m.c === 'number') this.once.convAt = m.c;
    }
    // team 1's input for a fixed sub-step: one-shot presses go to the first sub-step only
    input(first) {
      const h = this.held;
      const base = { mx: clamp(+h.mx || 0, -1, 1), my: clamp(+h.my || 0, -1, 1), sprint: !!h.sprint, kickHeld: !!h.kickHeld, dropHeld: !!h.dropHeld };
      if (!first) return Object.assign(base, ONE_SHOT_OFF);
      const r = Object.assign(base, this.once);
      this.once = {};
      return r;
    }
    queue(evs) { for (const e of evs) this.events.push(e); }
    // after the frame's sub-steps: at most SNAP_HZ snapshots a second, skipped while the channel is backed up
    tick() {
      const t = now();
      if (t - this.lastBadge > 0.5) this.badge(t);
      if (t - this.lastSnap < 1 / SNAP_HZ - 0.003) return;
      // every 5 s the reliable part goes out in full once more (self-healing if anything was ever dropped)
      if (t - (this.lastFull || 0) > 5) { this.lastFull = t; this.lastP = this.game.players.map(() => ({})); this.lastB = {}; this.lastX = {}; this.lastMisc = {}; }
      if (this.sess.buffered > 48000) return;   // congested: let it drain, the next snapshot supersedes this one
      this.lastSnap = t;
      try { this.snapshot(this.game, t); } catch (e) { console.error('online: snapshot', e); }
    }
    schema(g) {
      let grew = false;
      for (const p of g.players) for (const k of Object.keys(p)) if (!P_SKIP.has(k) && !this.pkSet.has(k) && typeof p[k] === 'number') { this.pkSet.add(k); this.pk.push(k); grew = true; }
      for (const k of Object.keys(g.ball)) if (!B_SKIP.has(k) && !this.bkSet.has(k) && typeof g.ball[k] === 'number') { this.bkSet.add(k); this.bk.push(k); grew = true; }
      if (grew || !this.ver) { this.ver = (this.ver % 255) + 1; this.sess.send({ t: 'sch', v: this.ver, pk: this.pk, bk: this.bk }); }
    }
    snapshot(g, t) {
      this.schema(g);
      const seq = this.seq = (this.seq + 1) & 0xffff;
      // ---- fast: numeric fields, binary
      const np = g.players.length, pk = this.pk, bk = this.bk;
      const buf = new ArrayBuffer(HDR + (np * pk.length + bk.length) * 2), v = new DataView(buf);
      v.setUint8(0, T_FAST); v.setUint8(1, this.ver); v.setUint16(2, seq);
      v.setFloat64(4, t); v.setFloat32(12, g.time); v.setFloat32(16, g.stateT); v.setFloat32(20, g.clock);
      let o = HDR;
      for (const p of g.players) for (const k of pk) { v.setInt16(o, q16(k, p[k])); o += 2; }
      for (const k of bk) { v.setInt16(o, q16(k, g.ball[k])); o += 2; }
      this.sess.sendFast(buf);
      // ---- reliable: what changed among the rest
      const d = {};
      const P = {};
      g.players.forEach((p, i) => {
        const last = this.lastP[i];
        let ch = null;
        for (const k of Object.keys(p)) {
          if (P_SKIP.has(k) || this.pkSet.has(k)) continue;
          const y = pack(p[k], g, 1), s = JSON.stringify(y === undefined ? null : y);
          if (last[k] !== s) { last[k] = s; (ch || (ch = {}))[k] = y === undefined ? null : y; }
        }
        if (ch) P[i] = ch;
      });
      if (Object.keys(P).length) d.P = P;
      const B = {};
      for (const k of Object.keys(g.ball)) {
        if (B_SKIP.has(k) || this.bkSet.has(k)) continue;
        const y = pack(g.ball[k], g, 1), s = JSON.stringify(y === undefined ? null : y);
        if (this.lastB[k] !== s) { this.lastB[k] = s; B[k] = y === undefined ? null : y; }
      }
      if (Object.keys(B).length) d.B = B;
      const X = {};
      for (const k of Object.keys(g)) {
        if (G_SKIP.has(k)) continue;
        const y = pack(g[k], g, 0); if (y === undefined) continue;
        const s = JSON.stringify(y);
        if (this.lastX[k] !== s) { this.lastX[k] = s; X[k] = y; }
      }
      if (Object.keys(X).length) d.X = X;
      const misc = {
        T: g.teams.map((tm) => ({ score: tm.score, tries: tm.tries, drops: tm.drops, dir: tm.dir })),
        C: g.hc.map((h) => (h.controlled ? h.controlled.id : -1)),
        S: g.hc.map((h) => (h.switchTo ? h.switchTo.id : -1)),
        Q: g.hc.map((h) => h.prompts.slice()),
      };
      for (const k of Object.keys(misc)) { const s = JSON.stringify(misc[k]); if (this.lastMisc[k] !== s) { this.lastMisc[k] = s; d[k] = misc[k]; } }
      if (this.events.length) { d.E = this.events.map((e) => pack(e, g, 0)); this.events = []; }
      if (t - this.lastStats > 1 || g.state === 'fulltime' || g.state === 'halftime') {
        const ST = { s: pack(g.stats, g, 0), p: g.players.map((p) => p.st) }, s = JSON.stringify(ST);
        if (this.lastMisc.ST !== s) { this.lastMisc.ST = s; d.ST = ST; }
        this.lastStats = t;
      }
      if (Object.keys(d).length) { d.t = 'ds'; d.n = seq; d.w = t; this.sess.send(d); }
    }
    badge(t) {
      this.lastBadge = t;
      this.inGot = this.inGot.filter((x) => t - x < 2);
      const rate = this.inGot.length / 2;   // the guest sends 30 Hz
      const ping = this.sess.rtt || null;
      const loss = clamp(1 - rate / SNAP_HZ, 0, 1);
      badgeSet({ ping, fair: ping > 90 || loss > 0.05, bad: ping > 180 || loss > 0.2, note: loss > 0.05 ? tr('pertes {p} %', 'loss {p}%', { p: Math.round(loss * 100) }) : '',
        title: tr('Ping vers l’invité · paquets reçus {r}/s', 'Ping to the guest · packets in {r}/s', { r: Math.round(rate) }) });
    }
    close() { for (const f of this.off) f(); badgeSet(null); }
  }

  // ======================================================================= match: guest
  class MatchGuest {
    constructor(sess, game) {
      this.sess = sess; this.game = game;
      game.hT = 1;   // `controlled`, prompts... read the guest's side
      this.schemas = {}; this.frames = []; this.dq = []; this.offs = []; this.jit = []; this.seqs = [];
      this.delay = 0.1; this.applied = -1; this.newest = 0; this.lastBadge = 0;
      this.inSeq = 0; this.onceSeq = 0; this.lastSend = 0; this.lastHeld = '';
      this.pred = { c: null, ox: 0, oy: 0, vx: 0, vy: 0 };
      this.metrics = { frames: 0, late: 0, extrap: 0 };
      this.off = [
        sess.onFast((buf) => this.onFast(buf)),
        sess.on('sch', (m) => { if (typeof m.v === 'number' && Array.isArray(m.pk) && Array.isArray(m.bk)) this.schemas[m.v] = { pk: m.pk, bk: m.bk, iP: Object.fromEntries(m.pk.map((k, i) => [k, i])), iB: Object.fromEntries(m.bk.map((k, i) => [k, i])) }; }),
        sess.on('ds', (m) => { if (typeof m.w === 'number') this.dq.push(m); }),
      ];
    }
    onFast(buf) {
      if (buf.byteLength < HDR) return;
      const v = new DataView(buf);
      if (v.getUint8(0) !== T_FAST) return;
      const sc = this.schemas[v.getUint8(1)];
      if (!sc) return;                                     // its schema is still on the way: skip this one
      const np = this.game.players.length, need = HDR + (np * sc.pk.length + sc.bk.length) * 2;
      if (buf.byteLength !== need) return;
      const w = v.getFloat64(4), recv = now();
      const f = { n: v.getUint16(2), w, recv, t: v.getFloat32(12), sT: v.getFloat32(16), cl: v.getFloat32(20), sc, P: new Int16Array(np * sc.pk.length), B: new Int16Array(sc.bk.length) };
      let o = HDR;
      for (let i = 0; i < f.P.length; i++) { f.P[i] = v.getInt16(o); o += 2; }
      for (let i = 0; i < f.B.length; i++) { f.B[i] = v.getInt16(o); o += 2; }
      // clock offset (host wall vs ours): the least-delayed packet of the last 5 s; jitter = how much later than that
      this.offs.push([recv, recv - w]);
      while (this.offs.length && recv - this.offs[0][0] > 5) this.offs.shift();
      let minOff = Infinity; for (const x of this.offs) if (x[1] < minOff) minOff = x[1];
      this.minOff = minOff;
      this.jit.push(recv - w - minOff); if (this.jit.length > 90) this.jit.shift();
      this.seqs.push(f.n); if (this.seqs.length > 120) this.seqs.shift();
      if (w > this.newest) this.newest = w;
      // keep the buffer sorted by host time (unordered channel)
      const fr = this.frames;
      let i = fr.length;
      while (i > 0 && fr[i - 1].w > w) i--;
      if (i > 0 && fr[i - 1].n === f.n) return;
      fr.splice(i, 0, f);
      if (fr.length > 90) fr.shift();
    }
    get ready() { return this.frames.length > 0; }
    // the target delay: snapshot spacing plus the 95th percentile of the arrival jitter
    targetDelay() { return clamp(pctl(this.jit, 0.95) + 1.25 / SNAP_HZ + 0.005, 0.045, 0.35); }
    // set the guest Game to the host's state `delay` ago, predict our own player; returns the events now due
    pull(dt, inp) {
      const g = this.game, fr = this.frames, out = [];
      if (!fr.length) return out;
      dt = Math.min(0.1, dt || 0);
      const tgt = this.targetDelay();
      this.delay += clamp(tgt - this.delay, -0.04 * dt, 0.5 * dt);   // grows fast, shrinks gently
      const rt = now() - this.minOff - this.delay;
      // discrete state and events up to the render point (reliable, in order)
      while (this.dq.length && this.dq[0].w <= rt) {
        const m = this.dq.shift();
        try { this.applyDiscrete(g, m, out); } catch (e) { console.error('online: bad delta', e); }
      }
      // numeric state: the two snapshots around the render point
      let i = fr.length - 1;
      while (i > 0 && fr[i].w > rt) i--;
      const a = fr[i], b = fr[i + 1] && fr[i + 1].w > a.w ? fr[i + 1] : null;
      if (a.w > rt && i === 0) { this.applyNum(g, a, null, 0, 0); return out; }   // render point before anything we have
      const u = b ? clamp((rt - a.w) / (b.w - a.w), 0, 1) : 0;
      const ext = b ? 0 : clamp(rt - a.w, 0, 0.2);                       // late: carry on along the velocities for a moment
      this.metrics.frames++; if (!b) { this.metrics.late++; if (ext > 0) this.metrics.extrap++; }
      this.applyNum(g, a, b, u, ext);
      while (fr.length > 3 && fr[1].w < rt - 0.5) fr.shift();
      this.predict(g, dt, inp);
      return out;
    }
    applyNum(g, a, b, u, ext) {
      const sc = a.sc, pk = sc.pk, n = pk.length, sb = b && b.sc === sc ? b : null, ts = g.timeScale || 1;
      for (let k = 0; k < g.players.length; k++) {
        const p = g.players[k], base = k * n;
        for (let j = 0; j < n; j++) { const r = a.P[base + j]; if (r === NONE) delete p[pk[j]]; else p[pk[j]] = r / 100; }
        if (sb) {
          for (const key of LERP_P) {
            const j = sc.iP[key]; if (j === undefined) continue;
            const ra = a.P[base + j], rb = sb.P[base + j];
            if (ra === NONE || rb === NONE) continue;
            const va = ra / 100, vb = rb / 100;
            if ((key === 'x' || key === 'y') && Math.abs(vb - va) > 4) continue;   // a placement, not a run
            if (key === 'phase' && Math.abs(vb - va) > 50) continue;               // wrapped
            p[key] = va + (vb - va) * u;
          }
        } else if (ext > 0 && !p.held) { p.x += (p.vx || 0) * ext * ts; p.y += (p.vy || 0) * ext * ts; }
      }
      const bl = g.ball, bk = sc.bk;
      for (let j = 0; j < bk.length; j++) { const r = a.B[j]; if (r === NONE) delete bl[bk[j]]; else bl[bk[j]] = r / 100; }
      if (sb) {
        const jx = sc.iB.x, jy = sc.iB.y;
        const jump = jx !== undefined && jy !== undefined && Math.hypot((sb.B[jx] - a.B[jx]) / 100, (sb.B[jy] - a.B[jy]) / 100) > 8;
        if (!jump) for (const key of LERP_B) { const j = sc.iB[key]; if (j === undefined || a.B[j] === NONE || sb.B[j] === NONE) continue; const va = a.B[j] / 100, vb = sb.B[j] / 100; if (key === 'spin' && Math.abs(vb - va) > 50) continue; bl[key] = va + (vb - va) * u; }
      } else if (ext > 0 && bl.state !== 'carried') { bl.x += (bl.vx || 0) * ext * ts; bl.y += (bl.vy || 0) * ext * ts; }
      const L = (x, y) => (sb ? x + (y - x) * u : x);
      g.time = L(a.t, sb ? sb.t : a.t) + (sb ? 0 : ext * ts);
      g.stateT = sb && sb.sT >= a.sT ? L(a.sT, sb.sT) : a.sT + (sb ? 0 : ext * ts);
      g.clock = sb && sb.cl >= a.cl ? L(a.cl, sb.cl) : a.cl;
    }
    applyDiscrete(g, m, out) {
      if (m.P) for (const i of Object.keys(m.P)) { const p = g.players[+i]; if (!p) continue; for (const k of Object.keys(m.P[i])) p[k] = unpack(m.P[i][k], g); }
      if (m.B) { const rolled = g.ball.rolled; for (const k of Object.keys(m.B)) g.ball[k] = unpack(m.B[k], g); g.ball.rolled = rolled || new Set(); }
      if (m.X) for (const k of Object.keys(m.X)) { if (G_SKIP.has(k)) continue; g[k] = merge(g[k], m.X[k], g); }
      if (Array.isArray(m.T)) m.T.forEach((t, i) => { if (g.teams[i] && t) Object.assign(g.teams[i], t); });
      if (Array.isArray(m.C)) m.C.forEach((id, t) => { g.hc[t].controlled = id >= 0 ? g.players[id] || null : null; });
      if (Array.isArray(m.S)) m.S.forEach((id, t) => { g.hc[t].switchTo = id >= 0 ? g.players[id] || null : null; });
      if (Array.isArray(m.Q)) m.Q.forEach((q, t) => { const h = g.hc[t].prompts; h.length = 0; if (Array.isArray(q)) for (const x of q) h.push(x); });
      if (m.ST && m.ST.s && Array.isArray(m.ST.p)) {
        unpack(m.ST.s, g).forEach((s, i) => { if (g.stats[i]) Object.assign(g.stats[i], s); });
        m.ST.p.forEach((s, i) => { if (g.players[i] && s) Object.assign(g.players[i].st, s); });
      }
      if (Array.isArray(m.E)) for (const e of m.E) if (e && typeof e.type === 'string') out.push(unpack(e, g));
    }
    // client-side prediction: our player answers our stick at once. `ox/oy` = how far ahead of the (delayed) host picture
    // we draw him; it builds up from the gap between our predicted velocity and the host's, and bleeds off so the two agree
    predict(g, dt, inp) {
      const pr = this.pred, c = g.hc[1].controlled, ts = g.timeScale || 1;
      if (!c) { pr.c = null; return; }
      if (c !== pr.c) { pr.c = c; pr.ox = pr.oy = 0; pr.vx = c.vx || 0; pr.vy = c.vy || 0; }
      const b = g.ball, receiving = b.state === 'air' && !b.kicked && b.target === c;
      const free = g.state === 'play' && !c.held && !(c.down > 0) && !(c.dive > 0) && !(c.step > 0) && !c.bind && !c.off && !receiving;
      let mx = (inp && inp.mx) || 0, my = (inp && inp.my) || 0;
      const m = Math.hypot(mx, my);
      let tx = c.vx || 0, ty = c.vy || 0;
      if (free && m > 0.1) {
        if (m > 1) { mx /= m; my /= m; }
        const sp = (inp.sprint && (c.stamina == null || c.stamina > 0.04) ? 9.2 : 7.0) * (c.spd || 1) * (b.carrier === c ? 0.97 : 1) * (0.88 + 0.12 * Math.min(1, (c.stamina == null ? 1 : c.stamina) / 0.45));
        tx = mx * sp; ty = my * sp;
      }
      const acc = (b.carrier === c ? 16 : 24) * dt * ts;
      const dx = tx - pr.vx, dy = ty - pr.vy, dm = Math.hypot(dx, dy);
      if (dm > acc) { pr.vx += dx / dm * acc; pr.vy += dy / dm * acc; } else { pr.vx = tx; pr.vy = ty; }
      if (free) { pr.ox += (pr.vx - (c.vx || 0)) * dt * ts; pr.oy += (pr.vy - (c.vy || 0)) * dt * ts; }
      const k = Math.exp(-dt * (free ? 0.9 : 6));
      pr.ox *= k; pr.oy *= k;
      const om = Math.hypot(pr.ox, pr.oy);
      if (om > 2.5) { pr.ox *= 2.5 / om; pr.oy *= 2.5 / om; }
      c.x += pr.ox; c.y += pr.oy;
      if (Math.hypot(pr.vx, pr.vy) > 0.5 && free && m > 0.1) { c.vx = pr.vx; c.vy = pr.vy; }
      if (b.carrier === c) { b.x += pr.ox; b.y += pr.oy; }
    }
    // our input to the host: the held state at a steady 30 Hz on the fast channel, one-shot presses reliably
    push(inp) {
      const t = now();
      const h = { mx: Math.round(clamp(inp.mx || 0, -1, 1) * 100) / 100, my: Math.round(clamp(inp.my || 0, -1, 1) * 100) / 100, sprint: !!inp.sprint, kickHeld: !!inp.kickHeld, dropHeld: !!inp.dropHeld };
      const hs = h.mx + ',' + h.my + ',' + (+h.sprint) + (+h.kickHeld) + (+h.dropHeld);
      if (hs !== this.lastHeld || t - this.lastSend >= 1 / SNAP_HZ) {
        const buf = new ArrayBuffer(6), v = new DataView(buf);
        this.inSeq = (this.inSeq + 1) & 0xffff;
        v.setUint8(0, T_IN); v.setUint8(1, (h.sprint ? 1 : 0) | (h.kickHeld ? 2 : 0) | (h.dropHeld ? 4 : 0)); v.setUint16(2, this.inSeq);
        v.setInt8(4, Math.round(h.mx * 100)); v.setInt8(5, Math.round(h.my * 100));
        this.sess.sendFast(buf);
        this.lastHeld = hs; this.lastSend = t;
      }
      const o = ONE_SHOT.filter((k) => inp[k]);
      if (o.length) {
        const m = { t: 'in1', s: ++this.onceSeq, o, h };
        if (inp.convAt != null && inp.confirm) m.c = inp.convAt;
        this.sess.send(m);
      }
      if (t - this.lastBadge > 0.5) this.badge(t);
    }
    badge(t) {
      this.lastBadge = t;
      const s = this.seqs;
      let loss = 0;
      if (s.length > 10) { let lo = s[0], hi = s[0]; for (const x of s) { if (seqNewer(x, hi)) hi = x; if (seqNewer(lo, x)) lo = x; } const span = ((hi - lo) & 0xffff) + 1; loss = clamp(1 - s.length / span, 0, 1); }
      const stale = this.newest ? now() - this.minOff - this.newest : 0;
      const ping = this.sess.rtt || null;
      badgeSet({ ping, fair: ping > 90 || loss > 0.04 || this.delay > 0.15, bad: ping > 180 || loss > 0.15 || stale > 0.5,
        note: stale > 0.5 ? tr('connexion instable', 'unstable link') : loss > 0.04 ? tr('pertes {p} %', 'loss {p}%', { p: Math.round(loss * 100) }) : '',
        title: tr('Ping · tampon {d} ms · pertes {l} %', 'Ping · buffer {d} ms · loss {l}%', { d: Math.round(this.delay * 1000), l: Math.round(loss * 100) }) });
    }
    close() { for (const f of this.off) f(); badgeSet(null); }
  }

  // ======================================================================= pub
  const PUB_DELAY = 0.06;   // s: jitter buffer for the guest's presses on the host
  const enc = new TextEncoder(), dec = new TextDecoder();
  function pubAttach(pg, role, sess, names) {
    if (!pg || !pg.sim || typeof pg._ready !== 'function') return false;
    const offs = [];
    let warned = false;
    const oops = (where, e) => { console.error('online pub: ' + where, e); if (!warned) { warned = true; R.UI.toast(tr('Petit souci réseau, la partie continue', 'Network hiccup, the game goes on')); } };
    pg.net = { role };
    pg.names = names.slice();
    // plates: nicknames, both drink with SPACE on their own machine
    pg._setPlates = function () {
      this.hud.setPlayers([
        { name: this.names[0], nick: role === 'host' ? tr('Toi · Espace', 'You · Space') : tr('Hôte · en ligne', 'Host · online'), color: this.colors[0] },
        { name: this.names[1], nick: role === 'guest' ? tr('Toi · Espace', 'You · Space') : tr('Invité · en ligne', 'Guest · online'), color: this.colors[1] },
      ]);
    };
    pg._setPlates();
    // one bad frame must never take the duel down: step / render errors are logged and skipped
    const step0 = pg.step.bind(pg), render0 = pg.render.bind(pg);
    pg.render = (...a) => { try { return render0(...a); } catch (e) { oops('render', e); } };
    const ownKey = function (e) {   // SPACE drinks (or moves the duel on), Escape leaves; nothing else
      if (this.dead) return null;
      const c = e.code;
      if (c === 'Escape') { e.preventDefault(); if (e.stopPropagation) e.stopPropagation(); this._back(true); return null; }
      if (c !== 'Space') return null;
      e.preventDefault(); if (e.repeat) return null;
      return true;
    };
    if (role === 'host') {
      let sched = [], out = [], last = 0, seqPub = 0, lastPress = 0;
      const offset = [];
      const wrapSim = (sim) => {
        const dr = sim.drainEvents.bind(sim);
        sim.drainEvents = () => { const e = dr(); for (const x of e) out.push(x); return e; };
        return sim;
      };
      wrapSim(pg.sim);
      const newSim = pg._newSim.bind(pg);
      pg._newSim = () => wrapSim(newSim());
      const setPhase = pg._setPhase.bind(pg);
      const sendPhase = () => {
        const s = pg.sim;
        sess.send({ t: 'pph', ph: pg.phase, round: pg.match.round, score: pg.match.score.slice(), results: pg.match.results.map((r) => ({ round: r.round, drink: r.drink, winner: r.winner, times: r.times })),
          fmt: pg.match.format, course: { bubbleAt: s.bubbleAt, shots: s.shots } });
      };
      pg._setPhase = (p) => { setPhase(p); sendPhase(); };
      offs.push(sess.on('preq', () => sendPhase()));
      offs.push(sess.on('pp', (m) => {
        if (typeof m.ts !== 'number' || typeof m.s !== 'number' || m.s <= lastPress) return;   // each press once
        lastPress = m.s;
        // map the guest's clock onto ours (least-delayed message wins), keep its spacing, add a small buffer
        const t = now();
        offset.push(t - m.ts); if (offset.length > 40) offset.shift();
        sched.push(Math.max(t, m.ts + Math.min(...offset) + PUB_DELAY));
      }));
      pg.step = (dt) => {
        try {
          const t = now();
          if (sched.length) { const due = sched.filter((x) => x <= t); if (due.length) { sched = sched.filter((x) => x > t); for (let k = 0; k < due.length; k++) pg._press(1); } }
          step0(dt);
          if (out.length) { sess.send({ t: 'pe', ev: out }); out = []; }
          if (t - last >= 1 / SNAP_HZ) {
            last = t;
            const s = pg.sim;
            const body = enc.encode(JSON.stringify({ ph: pg.phase, sim: { t: s.t, over: s.over, winner: s.winner, p: s.p } }));
            const buf = new Uint8Array(4 + body.length);
            buf[0] = T_PUB; seqPub = (seqPub + 1) & 0xffff; buf[2] = seqPub >> 8; buf[3] = seqPub & 255; buf.set(body, 4);
            sess.sendFast(buf.buffer);
          }
        } catch (e) { oops('host step', e); }
      };
      pg._keydown = function (e) { if (ownKey.call(this, e)) this._press(0); };
      pg._pointer = function (e) {
        if (this.dead) return;
        if (e.target && e.target.closest && (e.target.closest('.pq-panel') || e.target.closest('.pq-btn'))) return;
        e.preventDefault(); this._press(0);
      };
      // end of the duel: a press = rematch (never back to an in-game lobby)
      const press = pg._press.bind(pg);
      pg._press = (i) => { if (pg.phase === 'matchEnd') { if (pg.phaseT >= 1.6) pg._startMatch(); return; } press(i, false); };
      pg._panelClick = (e) => { const b = e.target.closest('[data-act]'); if (!b) return; e.stopPropagation(); if (b.dataset.act === 'quit' || b.dataset.act === 'lobby') pg._back(true); else pg._press(0); };
      sendPhase();
    } else {
      // guest: a mirror. The sim never runs here; each step takes the latest host state and its events
      let latest = null, latestN = -1, pressSeq = 0;
      const inbox = [];
      const mirror = (sim) => {
        sim.step = () => {
          const L = latest && latest.sim;
          if (L && Array.isArray(L.p) && L.p.length === 2) {
            if (typeof L.t === 'number') sim.t = L.t;
            sim.over = !!L.over; sim.winner = typeof L.winner === 'number' ? L.winner : -1;
            L.p.forEach((p, i) => { if (p && typeof p === 'object') for (const k of Object.keys(p)) if (p[k] !== null || sim.p[i][k] === null || typeof sim.p[i][k] === 'object') sim.p[i][k] = p[k]; });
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
      pg.step = (dt) => { try { step0(dt); } catch (e) { oops('guest step', e); } };
      offs.push(sess.onFast((buf) => {
        if (buf.byteLength < 5) return;
        const u = new Uint8Array(buf);
        if (u[0] !== T_PUB) return;
        const n = (u[2] << 8) | u[3];
        if (latestN >= 0 && !seqNewer(n, latestN)) return;   // older than what we show
        try { const m = JSON.parse(dec.decode(u.subarray(4))); if (m && m.sim) { latest = m; latestN = n; } } catch (e) { /* malformed: drop */ }
      }));
      offs.push(sess.on('pe', (m) => { if (Array.isArray(m.ev)) for (const e of m.ev) if (e && typeof e.type === 'string' && (e.p === 0 || e.p === 1)) inbox.push(e); }));
      offs.push(sess.on('pph', (m) => {
        try {
          if (m.ph === 'ready') {
            if (m.round === 0 && (pg.finished || pg.phase === 'matchEnd')) { pg.finished = false; pg.roundStats = []; pg.confList.length = 0; }
            if (Array.isArray(m.fmt)) pg.match.format = m.fmt.slice();
            pg.match.round = m.round | 0; if (Array.isArray(m.score)) pg.match.score = m.score.slice(); pg.match.results = Array.isArray(m.results) ? m.results.slice() : [];
            latest = null; inbox.length = 0;
            ready();
            if (m.course && pg.sim) { if (Array.isArray(m.course.bubbleAt)) pg.sim.bubbleAt = m.course.bubbleAt; if (Array.isArray(m.course.shots)) pg.sim.shots = m.course.shots; }
          } else if ((m.ph === 'countdown' || m.ph === 'drinking') && pg.phase === 'ready') {
            if (m.course && pg.sim) { if (Array.isArray(m.course.bubbleAt)) pg.sim.bubbleAt = m.course.bubbleAt; if (Array.isArray(m.course.shots)) pg.sim.shots = m.course.shots; }
            pg._countdown();
          }
        } catch (e) { oops('phase', e); }
      }));
      const send = () => sess.send({ t: 'pp', ts: now(), s: ++pressSeq });
      pg._keydown = function (e) { if (ownKey.call(this, e)) send(); };
      pg._pointer = function (e) {
        if (this.dead) return;
        if (e.target && e.target.closest && (e.target.closest('.pq-panel') || e.target.closest('.pq-btn'))) return;
        e.preventDefault(); send();
      };
      pg._press = () => {};
      pg._panelClick = (e) => { const b = e.target.closest('[data-act]'); if (!b) return; e.stopPropagation(); if (b.dataset.act === 'quit' || b.dataset.act === 'lobby') pg._back(true); else send(); };
      // the host may already be further on (a slow machine builds the bar late): ask where it is
      sess.send({ t: 'preq' });
    }
    const destroy = pg.destroy.bind(pg);
    pg.destroy = () => { for (const f of offs) f(); destroy(); };
    return true;
  }

  // ======================================================================= lobby screen
  const st = {
    view: 'home', sess: null, err: '', busy: false, mode: 'match', code: '',
    mine: null, theirs: null, league: 'top14', half: 120, speed: 0.75, weather: 'auto', format: 'classique',
    playing: null,
  };
  let ctx = null;
  const isHost = () => st.sess && st.sess.role === 'host';
  const nick = () => (R.Save.nickname || tr('Joueur', 'Player'));
  const modeName = (m) => (m === 'pint' ? tr('3ème mi-temps', 'Third half') : tr('Match', 'Match'));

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
  // the code as five boxes (host display and guest entry look the same)
  const boxes = (code, cur) => Array.from({ length: R.Net.CODE_LEN }, (_, i) => `<span class="ol-cb ${i === cur ? 'cur' : ''}">${esc((code || '')[i] || '')}</span>`).join('');
  function codeEntryHTML() {
    return `<label class="ol-codein" for="olCode"><input id="olCode" type="text" inputmode="text" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go"
      value="${esc(st.code)}" aria-label="${tr('Code du salon (5 caractères)', 'Lobby code (5 characters)')}"><span class="ol-cbs" aria-hidden="true">${boxes(st.code, Math.min(st.code.length, R.Net.CODE_LEN - 1))}</span></label>`;
  }
  function syncEntry() {
    const inp = $('olCode'); if (!inp) return;
    // a pasted whole code replaces what was there; typing on into a full code starts a new one
    const raw = R.Net.cleanCode(inp.value), N = R.Net.CODE_LEN, prev = st.code || '';
    let v = raw.slice(0, N);
    if (raw.length > prev.length && raw.startsWith(prev)) {
      const added = raw.slice(prev.length);
      if (added.length >= N) v = added.slice(0, N);
      else if (prev.length >= N) v = added;
    }
    if (v !== inp.value) inp.value = v;
    st.code = v;
    const bx = document.querySelector('.ol-codein .ol-cbs'); if (bx) bx.innerHTML = boxes(v, Math.min(v.length, R.Net.CODE_LEN - 1));
    const go = $('olJoinGo'); if (go) go.disabled = st.busy || v.length !== R.Net.CODE_LEN;
  }
  function render() {
    const body = $('olBody'); if (!body) return;
    const back = document.querySelector('#online .back'); if (back) back.dataset.go = st.mode === 'pint' ? 'pint' : 'hub';
    const v = st.view, err = st.err ? `<div class="ol-err" role="alert">${esc(st.err)}${st.errCode === 'broker' && R.Net.mode() !== 'local' ? ` <button class="link" data-ol="local">${tr('Tester en local', 'Test locally')}</button>` : ''}</div>` : '';
    const local = R.Net.mode() === 'local';
    if (v === 'home') {
      body.innerHTML = `<div class="ol-wrap">
        <div class="ol-head"><div class="ol-k">${tr('1 contre 1 · en ligne', '1 v 1 · online')} · <b>${modeName(st.mode)}</b>${local ? ` · <b>${tr('mode local', 'local mode')}</b>` : ''}</div></div>
        <div class="ol-cards">
          <form class="ol-card" id="olJoin" autocomplete="off"><h3>${tr('Rejoindre', 'Join')}</h3><p>${tr('Entre le code que ton adversaire t’a donné.', 'Type the code your opponent gave you.')}</p>
            ${codeEntryHTML()}
            <button class="btn" id="olJoinGo" type="submit" ${st.busy || st.code.length !== R.Net.CODE_LEN ? 'disabled' : ''}>${tr('Rejoindre', 'Join')}</button></form>
          <div class="ol-card"><h3>${tr('Créer un salon', 'Create a lobby')}</h3><p>${tr('Tu reçois un code de 5 caractères à donner à ton adversaire.', 'You get a 5-character code to give your opponent.')}</p>
            <button class="btn" data-ol="host" ${st.busy ? 'disabled' : ''}>${tr('Créer', 'Create')}</button></div>
        </div>${err}
        <p class="ol-foot">${local ? tr('Mode local : deux onglets du même navigateur.', 'Local mode: two tabs of the same browser.') + ` <button class="link" data-ol="p2p">${tr('Repasser en ligne', 'Back to online')}</button>` : tr('Connexion directe entre navigateurs (WebRTC). Ton pseudo : ', 'Direct browser-to-browser connection (WebRTC). Your nickname: ') + `<b>${esc(nick())}</b>`}</p></div>`;
      setTimeout(() => { const i = $('olCode'); if (i && R.UI.current === 'online' && st.view === 'home' && !(document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName))) i.focus({ preventScroll: true }); }, 30);
      return;
    }
    if (v === 'hosting') {
      const code = st.sess ? st.sess.code : '';
      body.innerHTML = `<div class="ol-wrap ol-wait">
        <div class="ol-k">${tr('Ton salon', 'Your lobby')} · ${modeName(st.mode)}</div>
        <div class="ol-codeshow" id="olCodeBig" data-ol-code="${esc(code)}" aria-label="${esc(code)}">${boxes(code, -1)}</div>
        <div class="ol-wait-row"><button class="btn alt" data-ol="copy" ${st.sess ? '' : 'disabled'}>${tr('Copier le code', 'Copy code')}</button><button class="btn alt" data-ol="cancel">${tr('Annuler', 'Cancel')}</button></div>
        <p class="ol-status"><i class="ol-dot"></i>${st.sess ? tr('En attente d’un adversaire…', 'Waiting for an opponent…') : tr('Ouverture du salon…', 'Opening the lobby…')}</p>${err}</div>`;
      return;
    }
    if (v === 'joining') {
      body.innerHTML = `<div class="ol-wrap ol-wait"><div class="ol-k">${tr('Connexion au salon', 'Joining lobby')}</div><div class="ol-codeshow">${boxes(st.code, -1)}</div>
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
      <div class="ol-bar"><div class="ol-k">${tr('Salon', 'Lobby')} <b class="ol-codesm">${esc(s.code)}</b> · ${modeName(st.mode)} · ${s.transport === 'local' ? tr('local', 'local') : 'P2P'}<span class="ol-ping">${s.rtt ? ` · ${Math.round(s.rtt)} ms` : ''}</span></div>
        <button class="btn alt ol-leave" data-ol="leave">${tr('Quitter le salon', 'Leave lobby')}</button></div>
      <div class="ol-vs">${sideHTML(pint ? tr('Hôte', 'Host') : tr('Hôte · attaque à droite', 'Host · attacks right'), hostName, hostTeam, host, pint)}
        <div class="ol-vs-x">VS</div>${sideHTML(pint ? tr('Invité', 'Guest') : tr('Invité · attaque à gauche', 'Guest · attacks left'), guestName, guestTeam, !host, pint)}</div>
      ${pint ? `<div class="ol-panel ol-wide"><h3>${tr('La tournée', 'The round')}${host ? '' : ` <small>${tr('(l’hôte décide)', '(the host decides)')}</small>`}</h3>${seg('format', Object.keys(R.PINT.FORMATS).map((k) => [k, R.PINT.FORMATS[k].name]), st.format, host)}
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
      st.mode = m.mode === 'pint' ? 'pint' : 'match';
      st.theirs = typeof m.team === 'string' && R.teamById(m.team) ? m.team : null;
      if ([120, 180, 300].includes(m.half)) st.half = m.half;
      if ([0.6, 0.75, 1].includes(m.speed)) st.speed = m.speed;
      if (['auto', 'clear', 'rain'].includes(m.weather)) st.weather = m.weather;
      if (R.PINT && R.PINT.FORMATS[m.format]) st.format = m.format;
      if (!st.playing && R.UI.current === 'online') render();
    });
    sess.on('pick', (m) => { st.theirs = typeof m.team === 'string' && R.teamById(m.team) ? m.team : null; if (R.UI.current === 'online' && !st.playing) render(); });
    sess.on('go', (m) => { try { startGame(m); } catch (e) { console.error('online: start', e); R.UI.toast(tr('Impossible de lancer la partie', 'Could not start the game')); } });
    sess.on('leave', () => {
      // the other side left the game: both back to the lobby
      if (st.playing) { st.playing = null; R.UI.toast(tr('Ton adversaire a quitté la partie', 'Your opponent left the game')); ctx.toMenu('online'); }
    });
    // ping shown in the lobby bar
    const iv = setInterval(() => { if (sess.closed) { clearInterval(iv); return; } if (R.UI.current === 'online' && !st.playing) { const el = document.querySelector('.ol-bar .ol-ping'); if (el) el.textContent = sess.rtt ? ` · ${Math.round(sess.rtt)} ms` : ''; } }, 1000);
  }

  async function doHost() {
    st.busy = true; setErr(''); st.view = 'hosting'; render();
    try {
      const pending = R.Net.host({ nick: nick(), onStatus: (s) => { if (s === 'connected') { st.view = 'lobby'; R.UI.toast(tr('{n} a rejoint le salon', '{n} joined the lobby', { n: st.sess.peerNick })); if (ctx) ctx.audio.play('coin'); syncLobby(); render(); } } });
      const sess = await pending;
      if (st.view !== 'hosting') { sess.close('closed'); return; }   // cancelled meanwhile
      wire(sess); render();
    } catch (e) { st.view = 'home'; setErr(e.code || 'broker'); } finally { st.busy = false; if (R.UI.current === 'online' && !st.playing) render(); }
  }
  async function doJoin(code) {
    code = R.Net.cleanCode(code).slice(0, R.Net.CODE_LEN); st.code = code;
    if (!R.Net.validCode(code)) { setErr('badcode'); render(); return; }
    st.busy = true; setErr(''); st.view = 'joining'; render();
    try {
      const sess = await R.Net.join(code, { nick: nick() });
      if (st.view !== 'joining') { sess.close('closed'); return; }
      wire(sess); st.view = 'lobby'; st.code = '';
      if (st.mine) sess.send({ t: 'pick', team: st.mine });
      if (ctx) ctx.audio.play('coin');
    } catch (e) { st.view = 'home'; setErr(e.code || 'connect'); } finally { st.busy = false; if (R.UI.current === 'online' && !st.playing) render(); }
  }
  function leave() { if (st.sess) { const s = st.sess; st.sess = null; s.close('closed'); } st.view = 'home'; st.theirs = null; }

  function startGame(m) {
    if (!ctx || !st.sess) return;
    st.sess.send({ t: 'busy', ms: 45000 });   // building the scene can freeze this page for seconds
    const host = isHost();
    if (m.kind === 'pint') {
      const format = R.PINT && R.PINT.FORMATS[m.format] ? m.format : 'classique';
      st.playing = 'pint';
      const names = host ? [nick(), st.sess.peerNick] : [st.sess.peerNick, nick()];
      ctx.startPint('online', 'normal', { format, online: { role: host ? 'host' : 'guest', sess: st.sess, names } });
      return;
    }
    const A = R.teamById(m.a), B = R.teamById(m.b);
    if (!A || !B) { R.UI.toast(tr('Équipe inconnue', 'Unknown team')); return; }
    const w = m.weather && typeof m.weather === 'object' ? m.weather : { kind: 'clear', intensity: 0 };
    st.playing = 'match';
    ctx.startMatch(A, B, { halfLength: [120, 180, 300].includes(m.half) ? m.half : 120, timeScale: [0.6, 0.75, 1].includes(m.speed) ? m.speed : 0.75, difficulty: 'normal',
      weather: w.kind === 'rain' ? 'rain' : 'clear', rainIntensity: clamp(+w.intensity || 0, 0, 1),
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
    else if (a === 'cancel' || a === 'leave') { leave(); setErr(''); render(); }
    else if (a === 'copy') { const c = st.sess && st.sess.code; if (c) { try { navigator.clipboard.writeText(c); } catch (er) { /* ignore */ } R.UI.toast(tr('Code copié : {c}', 'Code copied: {c}', { c })); } }
    else if (a === 'start') hostStart();
    else if (a === 'local') { R.Net.forceLocal = true; setErr(''); render(); }
    else if (a === 'p2p') { R.Net.forceLocal = false; try { const q = new URLSearchParams(location.search); if (q.get('net')) { q.delete('net'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '')); } } catch (er) { /* ignore */ } render(); }
  }

  R.Online = {
    MatchHost, MatchGuest, pubAttach, pack, unpack,
    get session() { return st.sess; },
    // open the lobby screen for a mode: 'match' (hub PLAY row) or 'pint' (the pub's opponent list)
    open(mode) { if (!st.sess && (mode === 'match' || mode === 'pint')) st.mode = mode; R.UI.show('online'); },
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
      body.addEventListener('submit', (e) => { if (e.target.id === 'olJoin') { e.preventDefault(); if (!st.busy) doJoin($('olCode').value); } });
      body.addEventListener('input', (e) => { if (e.target.id === 'olCode') syncEntry(); });
      // the code field owns its keys: nothing else on the page reacts while it is focused (Enter submits the form)
      body.addEventListener('keydown', (e) => { if (e.target.id === 'olCode') e.stopPropagation(); });
      // the hub's PLAY row "D" is the rugby match; the pub list's last line opens the lobby for the pub
      const hubTile = document.querySelector('#hub [data-go="online"]');
      if (hubTile) hubTile.addEventListener('click', () => { if (!st.sess) st.mode = 'match'; }, true);
      R.I18n.onChange(() => { if (R.UI.current === 'online') render(); });
      addEventListener('beforeunload', () => { if (st.sess) st.sess.close('closed'); });
    },
  });
})(globalThis);
