// Rugby sevens engine: rules, physics and AI. No DOM access.
(function (root) {
  'use strict';

  const G = 9.8;
  const F = { L: 120, W: 70, TRY_LO: 10, TRY_HI: 110, MID: 60 };
  const SLOT_Y = [7, 17, 27, 35, 43, 53, 63];
  const KO_DEPTH = [24, 14, 11, 30, 11, 14, 24];
  const DIFF = {
    easy: { spd: 0.93, tackle: 0.7, intercept: 0.1, turnover: 0.02, react: 0.45, conv: 0.55 },
    normal: { spd: 1.0, tackle: 0.77, intercept: 0.18, turnover: 0.035, react: 0.33, conv: 0.7 },
    hard: { spd: 1.05, tackle: 0.9, intercept: 0.26, turnover: 0.06, react: 0.14, conv: 0.82 },
  };
  const BASE_SPEED = 7.0, SPRINT_SPEED = 9.2, ACC = 24;
  // balance knobs (tuned with tests/sim.js and tests/human.js)
  const TUNE = { mateTackle: 0.82, humanTackle: 0.88, lineStep: 1.5, breakSprint: 0.04 };

  // ---------- teams & ratings ----------
  const GENERIC = (prefix) => ['WG', 'SH', 'PR', 'HK', 'FL', 'FH', 'WG'].map((pos, i) => ({ name: `${prefix} ${i + 1}`, pos, ovr: 75, pac: [88, 75, 55, 60, 70, 74, 88][i], pow: [62, 60, 88, 82, 78, 62, 62][i], tac: 75, han: 75, kic: [55, 70, 40, 45, 50, 82, 55][i] }));
  const DEFAULT_TEAMS = [
    { id: 'blues', name: 'Blues', short: 'BLU', colors: { primary: '#2f6fe0', secondary: '#173f8f', shorts: '#f4f6fb', socks: '#2f6fe0', text: '#ffffff' }, players: GENERIC('Blue') },
    { id: 'reds', name: 'Reds', short: 'RED', colors: { primary: '#d8343a', secondary: '#7d1418', shorts: '#1c1c22', socks: '#d8343a', text: '#ffffff' }, players: GENERIC('Red') },
  ];
  const FWD = ['PR', 'HK', 'LK', 'FL', 'N8'];
  // pick a sevens line-up from a squad: slots 0/6 wings, 1 scrum-half, 2-4 forwards, 5 fly-half/centre
  function buildLineup(squad) {
    const pool = (squad || []).slice().sort((a, b) => (b.ovr || 0) - (a.ovr || 0));
    const take = (pred, score) => {
      const c = pool.filter(pred).sort((a, b) => (score ? score(b) - score(a) : 0));
      const p = c[0] || pool[0];
      if (p) pool.splice(pool.indexOf(p), 1);
      return p;
    };
    const out = new Array(7);
    out[2] = take((p) => FWD.includes(p.pos)); out[3] = take((p) => FWD.includes(p.pos)); out[4] = take((p) => FWD.includes(p.pos));
    out[1] = take((p) => p.pos === 'SH');
    out[5] = take((p) => p.pos === 'FH' || p.pos === 'CE', (p) => (p.pos === 'FH' ? 5 : 0) + p.ovr);
    out[0] = take((p) => ['WG', 'FB', 'CE'].includes(p.pos), (p) => p.pac);
    out[6] = take((p) => ['WG', 'FB', 'CE'].includes(p.pos), (p) => p.pac);
    const g = GENERIC('Sub');
    for (let i = 0; i < 7; i++) if (!out[i]) out[i] = g[i];
    return out;
  }
  function ratingsFor(r, slot) {
    const n = (v, d) => (typeof v === 'number' ? v : d);
    return {
      name: r.name, pos: r.pos, nat: r.nat, ovr: n(r.ovr, 75),
      spd: 0.85 + n(r.pac, 75) * 0.0025, str: 0.7 + n(r.pow, 75) * 0.0058,
      tac: n(r.tac, 75), han: n(r.han, 75), kic: n(r.kic, 60),
    };
  }

  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  class Game {
    constructor(o = {}) {
      this.diffName = o.difficulty || 'normal';
      this.diff = DIFF[this.diffName];
      this.halfLength = o.halfLength || 180;
      this.rand = rng(o.seed != null ? o.seed : Math.floor(Math.random() * 1e9));
      this.autopilot = !!o.autopilot;
      // physics runs at timeScale of real time; the match clock stays real-time
      this.timeScale = o.timeScale || 1;
      this.teamDefs = [o.teams && o.teams[0] || DEFAULT_TEAMS[0], o.teams && o.teams[1] || DEFAULT_TEAMS[1]];
      this.teams = this.teamDefs.map((t, i) => ({ name: t.short || t.name, fullName: t.name, score: 0, dir: i === 0 ? 1 : -1, tries: 0 }));
      const lineups = this.teamDefs.map((t) => buildLineup(t.players));
      this.stats = [0, 1].map(() => ({ tackles: 0, missed: 0, passes: 0, kicks: 0, turnovers: 0, possession: 0, breaks: 0, linebreaks: 0, penalties: 0, metres: 0 }));
      this.players = [];
      for (let t = 0; t < 2; t++) {
        for (let s = 0; s < 7; s++) {
          this.players.push({
            id: t * 7 + s, team: t, slot: s, num: s + 1, x: 0, y: 0, vx: 0, vy: 0,
            tx: 0, ty: 0, sprint: false, down: 0, cooldown: 0, dive: 0, stamina: 1,
            ...ratingsFor(lineups[t][s], s), phase: 0, fx: 1, fy: 0, decT: 0, kickCharge: 0, step: 0, stepCd: 0, juke: 0, offloadT: 0,
            hdx: 0, hdy: 0, svx: 0, svy: 0, fend: 0, fendCd: 0, bind: null,
            st: { tries: 0, tackles: 0, missed: 0, breaks: 0, metres: 0, passes: 0, offloads: 0, turnovers: 0 },
          });
        }
      }
      this.ball = {
        x: 60, y: 35, z: 0, vx: 0, vy: 0, vz: 0, state: 'dead', carrier: null, lastTeam: 0,
        target: null, kicked: false, noCatch: null, noCatchT: 0, rolled: new Set(), tx: 60, ty: 35, spin: 0,
      };
      this.half = 1;
      this.clock = 0;
      this.timeUp = false;
      this.time = 0;
      this.events = [];
      this.controlled = null;
      this.switchT = 0;
      this.lastPossTeam = -1;
      this.firstKicker = 0;
      this.state = 'kickoff';
      this.stateT = 0;
      this.startKickoff(this.firstKicker);
    }

    // ---------- helpers ----------
    ev(type, data = {}) { this.events.push(Object.assign({ type, t: this.time }, data)); }
    drainEvents() { const e = this.events; this.events = []; return e; }
    dir(team) { return this.teams[team].dir; }
    attackLine(team) { return this.dir(team) > 0 ? F.TRY_HI : F.TRY_LO; }
    ownLine(team) { return this.dir(team) > 0 ? F.TRY_LO : F.TRY_HI; }
    teamPlayers(team) { return this.players.filter((p) => p.team === team); }
    isHuman(p) { return !this.autopilot && p === this.controlled; }
    nearest(list, pt, filter) {
      let best = null, bd = 1e9;
      for (const p of list) {
        if (filter && !filter(p)) continue;
        const d = dist(p, pt);
        if (d < bd) { bd = d; best = p; }
      }
      return best;
    }
    possessionTeam() { return this.ball.carrier ? this.ball.carrier.team : this.ball.lastTeam; }
    gameMinutes() { return (this.half - 1) * 7 + Math.min(7, (this.clock / this.halfLength) * 7); } // sevens: two 7-minute halves

    place(p, x, y) { p.x = p.tx = x; p.y = p.ty = y; p.vx = p.vy = 0; p.down = 0; p.dive = 0; p.cooldown = 0; p.sprint = false; }

    // ---------- restarts ----------
    startKickoff(k) {
      this.state = 'kickoff';
      this.stateT = 0;
      this.kickoffTeam = k;
      this.lastPossTeam = -1;
      const dk = this.dir(k);
      for (const p of this.players) {
        if (p.team === k) {
          const x = p.slot === 3 ? F.MID - dk * 1.2 : F.MID - dk * (2 + Math.abs(p.slot - 3) * 0.7);
          this.place(p, x, SLOT_Y[p.slot]);
        } else {
          this.place(p, F.MID + dk * KO_DEPTH[p.slot], SLOT_Y[p.slot]);
        }
        p.fx = p.team === k ? dk : -dk; p.fy = 0;
      }
      Object.assign(this.ball, { x: F.MID, y: 35, z: 0, vx: 0, vy: 0, vz: 0, state: 'dead', carrier: null, target: null, lastTeam: k });
      this.setControlled(this.nearest(this.teamPlayers(0), this.ball));
      this.ev('whistle', { short: true });
    }

    doKickoff() {
      const k = this.kickoffTeam, dk = this.dir(k);
      const tx = F.MID + dk * (14 + this.rand() * 10), ty = 12 + this.rand() * 46;
      const b = this.ball, t = 2.7;
      Object.assign(b, { x: F.MID, y: 35, z: 0.2, state: 'air', kicked: true, target: null, lastTeam: k, carrier: null, tx, ty });
      b.vx = (tx - b.x) / t; b.vy = (ty - b.y) / t; b.vz = (G * t * t) / 2 / t;
      b.noCatch = null; b.noCatchT = 0; b.rolled = new Set();
      this.state = 'play';
      this.stateT = 0;
      this.stats[k].kicks++;
      this.ev('kick', { x: b.x, y: b.y, team: k });
    }

    startRuck(c) {
      const d = this.dir(c.team);
      const x = clamp(c.x, F.TRY_LO + 1.5, F.TRY_HI - 1.5), y = clamp(c.y, 3, 67);
      this.state = 'ruck';
      this.stateT = 0;
      const b = this.ball;
      Object.assign(b, { x, y, z: 0, vx: 0, vy: 0, vz: 0, state: 'dead', carrier: null, target: null, lastTeam: c.team });
      const sh = this.nearest(this.teamPlayers(c.team), { x: x - d, y }, (p) => p !== c && p.down <= 0);
      this.ruck = { x, y, team: c.team, tackled: c, sh: sh || c };
      if (this.timeUp) { this.endHalf(); return; }
      if (c.team === 0) this.setControlled(this.ruck.sh);
      else this.setControlled(this.nearest(this.teamPlayers(0), b, (p) => p.down <= 0) || this.controlled);
    }

    startRestart(team, x, y, kind) {
      if (this.timeUp) { this.endHalf(); return; }
      x = clamp(x, F.TRY_LO + 5, F.TRY_HI - 5);
      y = clamp(y, 4, 66);
      this.state = 'restart';
      this.stateT = 0;
      Object.assign(this.ball, { x, y, z: 0, vx: 0, vy: 0, vz: 0, state: 'dead', carrier: null, target: null, lastTeam: team });
      const d = this.dir(team);
      for (const p of this.players) { p.down = 0; p.dive = 0; p.bind = null; }
      // scrums and lineouts: the three forwards of each side form up at the mark
      const packs = [[], []];
      if (kind === 'SCRUM' || kind === 'LINEOUT') {
        for (let t = 0; t < 2; t++) packs[t] = this.teamPlayers(t).filter((p) => p.slot >= 2 && p.slot <= 4);
        for (const p of packs[0].concat(packs[1])) p.bind = kind === 'SCRUM' ? 'scrum' : 'lineout';
      }
      let rec;
      if (kind === 'LINEOUT') rec = packs[team][1];
      else rec = this.nearest(this.teamPlayers(team), { x, y }, (p) => !p.bind);
      this.restart = { team, x, y, kind, rec, packs, gap: kind === 'PENALTY' ? 10 : kind === 'SCRUM' ? 5 : 6 };
      this.setControlled(team === 0 ? rec : this.nearest(this.teamPlayers(0), { x, y }, (p) => !p.bind));
      this.ev('whistle', { short: true });
      this.ev('popup', { text: kind, team });
    }

    endHalf() {
      this.ball.state = 'dead';
      this.ball.carrier = null;
      if (this.half === 1) { this.state = 'halftime'; this.ev('whistle', { long: true }); this.ev('popup', { text: 'HALF TIME' }); }
      else { this.state = 'fulltime'; this.ev('whistle', { long: true }); this.ev('fulltime'); }
      this.stateT = 0;
    }

    startSecondHalf() {
      this.half = 2;
      this.clock = 0;
      this.timeUp = false;
      for (const t of this.teams) t.dir *= -1;
      for (const p of this.players) p.stamina = 1;
      this.startKickoff(1 - this.firstKicker);
    }

    scoreTry(c) {
      const t = this.teams[c.team];
      t.score += 5; t.tries++;
      this.state = 'try';
      this.stateT = 0;
      this.tryInfo = { team: c.team, x: c.x, y: clamp(c.y, 1, 69), scorer: c };
      Object.assign(this.ball, { x: c.x + this.dir(c.team) * 0.6, y: c.y, z: 0, vx: 0, vy: 0, vz: 0, state: 'dead', carrier: null });
      c.down = 1.2; c.st.tries++;
      this.ev('try', { team: c.team, x: c.x, y: c.y, name: c.name });
      this.ev('popup', { text: 'TRY!', team: c.team, big: true });
    }

    startConversion() {
      const { team, y } = this.tryInfo, d = this.dir(team), line = this.attackLine(team);
      const ky = clamp(y, 4, 66);
      const kx = line - d * (12 + Math.abs(ky - 35) * 0.12);
      const dx = Math.abs(line - kx);
      const ang = Math.abs(Math.atan2(ky - 32.2, dx) - Math.atan2(ky - 37.8, dx));
      const kicker = this.teamPlayers(team).reduce((a, b) => (b.kic > a.kic ? b : a));
      const zone = clamp((ang / 0.37) * 0.24 * (0.7 + kicker.kic / 200), 0.05, 0.32);
      this.state = 'conversion';
      this.stateT = 0;
      this.conv = { team, x: kx, y: ky, zone, marker: 0, phase: 'aim', result: null, human: team === 0 && !this.autopilot, ft: 0, sx: kx, sy: ky, gx: line, gy: 35 };
      this.conv.kicker = kicker;
      for (const p of this.players) {
        if (p === kicker) this.place(p, kx - d * 1.2, ky);
        else if (p.team === team) this.place(p, kx - d * (6 + this.rand() * 6), 10 + p.slot * 8 + this.rand() * 3);
        else this.place(p, line + d * (1.5 + this.rand() * 3), 24 + p.slot * 3.6);
        p.fx = p.team === team ? d : -d; p.fy = 0;
      }
      Object.assign(this.ball, { x: kx, y: ky, z: 0.3, state: 'dead', carrier: null });
    }

    afterConversion() {
      if (this.timeUp) { this.endHalf(); return; }
      // sevens law: the team that scored kicks off
      this.startKickoff(this.tryInfo.team);
    }

    // ---------- control ----------
    setControlled(p) {
      if (this.autopilot) { this.controlled = null; return; }
      if (p && p.team === 0) this.controlled = p;
    }

    updateControl(inp, dt = 1 / 120) {
      if (this.autopilot) return;
      const b = this.ball;
      if (b.carrier && b.carrier.team === 0) { this.controlled = b.carrier; return; }
      if (b.state === 'air' && b.target && b.target.team === 0) { this.controlled = b.target; return; }
      const mine = this.teamPlayers(0).filter((p) => p.down <= 0);
      const poss = this.possessionTeam();
      const ref = b.state === 'air' && b.kicked ? { x: b.tx, y: b.ty } : b;
      if (poss !== this.lastPossTeam) {
        this.lastPossTeam = poss;
        if (poss === 1 || b.state !== 'carried') this.controlled = this.nearest(mine, ref) || this.controlled;
      }
      if (inp.switch) {
        const sorted = mine.slice().sort((a, c) => dist(a, ref) - dist(c, ref));
        const next = sorted[0] === this.controlled ? sorted[1] : sorted[0];
        if (next) { this.controlled = next; this.ev('switch'); }
      }
      const c = this.controlled;
      if (!c || c.down > 1.0) { this.controlled = this.nearest(mine, ref) || c; return; }
      // auto-switch when clearly out of the play
      const best = this.nearest(mine, ref);
      if (best && best !== c && dist(c, ref) > 16 && dist(best, ref) < dist(c, ref) - 8) {
        this.switchT += dt;
        if (this.switchT > 0.6) { this.controlled = best; this.switchT = 0; }
      } else this.switchT = 0;
    }

    // ---------- main update ----------
    update(realDt, inp = {}) {
      const dt = realDt * this.timeScale;
      this.time += dt;
      this.stateT += dt;
      const s = this.state;
      if (s === 'kickoff' || s === 'play' || s === 'ruck' || s === 'restart') {
        this.clock += realDt;
        if (!this.timeUp && this.clock >= this.halfLength) { this.timeUp = true; this.ev('siren'); this.ev('popup', { text: 'TIME UP – NEXT STOPPAGE' }); }
      }
      if (this.passRead) this.passRead.t -= dt;
      for (const p of this.players) { if (p.cooldown > 0) p.cooldown -= dt; if (p.stepCd > 0) p.stepCd -= dt; if (p.juke > 0) p.juke -= dt; if (p.fend > 0) p.fend -= dt; if (p.fendCd > 0) p.fendCd -= dt; if (p.passAnim > 0) p.passAnim -= dt; }

      if (s === 'kickoff') {
        this.idleTargets();
        this.moveAll(dt, inp, true);
        if (this.stateT > 1.6) this.doKickoff();
      } else if (s === 'play') {
        this.playUpdate(dt, inp);
      } else if (s === 'ruck') {
        this.ruckUpdate(dt, inp);
      } else if (s === 'restart') {
        this.restartUpdate(dt, inp);
      } else if (s === 'try') {
        this.idleTargets(0.15);
        // team-mates run in to celebrate with the scorer
        const sc = this.tryInfo.scorer;
        for (const p of this.teamPlayers(sc.team)) if (p !== sc && this.stateT > 0.4) { p.tx = sc.x - this.dir(sc.team) * 1.5 + (p.slot - 3) * 0.7; p.ty = sc.y + (p.slot - 3) * 0.9; p.sprint = dist(p, sc) > 8; }
        this.moveAll(dt, {}, false);
        if (this.stateT > 2.4) this.startConversion();
      } else if (s === 'conversion') {
        this.convUpdate(dt, inp);
      } else if (s === 'halftime') {
        if (this.stateT > 2.5 && (inp.confirm || this.autopilot || this.stateT > 10)) this.startSecondHalf();
      }
    }

    playUpdate(dt, inp) {
      const poss = this.possessionTeam();
      this.stats[poss].possession += dt;
      this.updateControl(inp, dt);
      this.aiTargets(dt);
      this.humanActions(dt, inp);
      if (this.state !== 'play') return;
      const mc = this.ball.carrier, mx0 = mc ? mc.x : 0;
      this.moveAll(dt, inp, false);
      if (mc && this.ball.carrier === mc) { const gain = (mc.x - mx0) * this.dir(mc.team); mc.st.metres += gain; this.stats[mc.team].metres += gain; }
      this.updateBall(dt);
      if (this.state !== 'play') return;
      this.checkTackles();
      if (this.state !== 'play') return;
      this.checkLineBreak();
      this.checkBounds();
      if (this.state !== 'play') return;
      this.aiCarrier(dt);
      if (this.clock > this.halfLength + 40 && this.timeUp) this.endHalf();
    }

    // ---------- AI targets ----------
    idleTargets(slow = 1) {
      for (const p of this.players) { p.tx = p.x + p.vx * 0.3 * slow; p.ty = p.y + p.vy * 0.3 * slow; p.sprint = false; }
    }

    supportTargets(team, c, exclude) {
      // c: {x,y} reference (ball carrier or receiver point)
      const d = this.dir(team);
      const mates = this.teamPlayers(team).filter((p) => p !== c && !exclude.has(p) && p.down <= 0);
      mates.sort((a, b) => a.y - b.y);
      const n = mates.length;
      const nu = clamp(Math.round((n * c.y) / 70), 0, n);
      mates.forEach((p, i) => {
        const k = i < nu ? i - nu : i - nu + 1;
        const ty = clamp(c.y + k * 7.2, 2.5, 67.5);
        const depth = 2.0 + Math.abs(k) * 1.3;
        // stay out of our own in-goal where possible
        p.tx = clamp(c.x - d * depth, F.TRY_LO + 0.5, F.TRY_HI - 0.5);
        p.ty = ty;
        const behind = (c.x - p.x) * d;
        p.sprint = dist(p, { x: p.tx, y: p.ty }) > 6 || behind < 1.5;
      });
      return mates;
    }

    // time-optimal intercept point for a chaser of speed sp against a target at c moving with cv
    intercept(p, c, cv, sp) {
      const rx = c.x - p.x, ry = c.y - p.y;
      const a = cv.x * cv.x + cv.y * cv.y - sp * sp, b = 2 * (rx * cv.x + ry * cv.y), cc = rx * rx + ry * ry;
      let t = 1.5;
      if (Math.abs(a) < 1e-6) t = b < 0 ? -cc / b : 1.5;
      else {
        const disc = b * b - 4 * a * cc;
        if (disc >= 0) {
          const s = Math.sqrt(disc), t1 = (-b - s) / (2 * a), t2 = (-b + s) / (2 * a);
          t = Math.min(t1 > 0 ? t1 : 1e9, t2 > 0 ? t2 : 1e9);
          if (t > 1e8) t = 1.5;
        }
      }
      t = Math.min(t, 1.6);
      return { x: c.x + cv.x * t, y: c.y + cv.y * t, t };
    }

    defenceTargets(defTeam, c, cv, exclude) {
      // c: the attacking focus (carrier or catch point), cv: its velocity
      const attTeam = 1 - defTeam, d = this.dir(attTeam);
      const defs = this.teamPlayers(defTeam).filter((p) => p.down <= 0 && !exclude.has(p));
      const human = this.controlled && this.controlled.team === defTeam && !this.autopilot && !this.humanIdle ? this.controlled : null;
      const cand = defs.filter((p) => p !== human);
      const mult = defTeam === 1 ? this.diff.spd : 1;
      // rank chasers by how fast they can reach the carrier
      const eta = new Map(cand.map((p) => [p, this.intercept(p, c, cv, SPRINT_SPEED * p.spd * mult).t + (((p.x - c.x) * d < 0) ? 0.6 : 0)]));
      cand.sort((a, b) => eta.get(a) - eta.get(b));
      const rushers = [];
      if (cand[0]) rushers.push(cand[0]);
      if (cand[1] && dist(cand[1], c) < 10 && !(human && dist(human, c) < 4)) rushers.push(cand[1]);
      rushers.forEach((r, i) => {
        const dd = dist(r, c);
        if (dd < 2.5) {
          // close: go straight at the carrier with a short reaction lead
          r.tx = c.x + cv.x * 0.15; r.ty = c.y + cv.y * 0.15;
        } else {
          const ip = this.intercept(r, c, cv, SPRINT_SPEED * r.spd * mult);
          r.tx = ip.x; r.ty = ip.y;
          // the second chaser covers the inside / goal side instead of doubling up
          if (i === 1) { r.tx += d * 2.2; r.ty += Math.sign(35 - c.y || 1) * 1.5; }
        }
        r.sprint = true;
      });
      let markers = cand.filter((p) => !rushers.includes(p));
      // sweeper: the defender best placed to cover deep, while there is room behind the line
      const toLine = Math.abs(this.attackLine(attTeam) - c.x);
      if (toLine > 18 && markers.length > 2) {
        const spot = { x: c.x + d * Math.min(14, toLine - 4), y: c.y * 0.6 + 35 * 0.4 };
        const sw = this.nearest(markers, spot);
        sw.tx = spot.x; sw.ty = spot.y;
        sw.sprint = dist(sw, spot) > 6;
        markers = markers.filter((p) => p !== sw);
      }
      const atts = this.teamPlayers(attTeam).filter((p) => p !== c && p !== this.ball.carrier && p.down <= 0);
      atts.sort((a, b) => a.y - b.y);
      const ms = markers.slice().sort((a, b) => a.y - b.y);
      ms.forEach((m, i) => {
        const a = atts[Math.min(atts.length - 1, Math.round((i * (atts.length - 1)) / Math.max(1, ms.length - 1)))] || c;
        // hold a line just goal-side of the carrier, drifting toward the ball the closer the carrier gets
        const lineX = c.x + d * 2.5;
        let tx = a.x + d * 3.2;
        if ((tx - lineX) * d < 0) tx = lineX;
        // line speed: once set goal-side, step up to meet the attack instead of backpedalling
        const ahead = (m.x - c.x) * d;
        if (ahead > 2 && (tx - m.x) * d > 0) tx = m.x - d * Math.min(TUNE.lineStep, (ahead - 2) * 0.5);
        const lat = Math.abs(a.y - c.y);
        const pull = clamp(0.32 - lat / 40, 0.08, 0.32);
        m.tx = tx;
        m.ty = a.y + (c.y - a.y) * pull;
        const offside = (m.x - c.x) * d < 0; // on the wrong side of the ball
        m.sprint = offside || dist(m, { x: m.tx, y: m.ty }) > 6;
      });
    }

    aiTargets() {
      const b = this.ball;
      const exclude = new Set();
      if (b.state === 'carried') {
        const c = b.carrier;
        this.supportTargets(c.team, c, exclude);
        this.defenceTargets(1 - c.team, c, { x: c.svx, y: c.svy }, exclude);
      } else if (b.state === 'air' && !b.kicked && b.target) {
        const r = b.target;
        r.tx = b.tx; r.ty = b.ty; r.sprint = true;
        exclude.add(r);
        this.supportTargets(r.team, { x: b.tx, y: b.ty }, exclude);
        const pr = this.passRead;
        if (pr && pr.t > 0 && pr.team === 1 - r.team) this.defenceTargets(1 - r.team, pr, { x: pr.vx * 0.5, y: pr.vy * 0.5 }, new Set());
        else this.defenceTargets(1 - r.team, { x: b.tx, y: b.ty }, { x: r.vx, y: r.vy }, new Set());
      } else {
        // kick in flight or loose ball
        const pt = b.state === 'air' ? { x: b.tx, y: b.ty } : { x: b.x + b.vx * 0.35, y: b.y + b.vy * 0.35 };
        for (let t = 0; t < 2; t++) {
          const d = this.dir(t);
          const mine = this.teamPlayers(t).filter((p) => p.down <= 0);
          mine.sort((a, c) => dist(a, pt) - dist(c, pt));
          const chasers = b.state === 'air' ? (t !== b.lastTeam ? 2 : 1) : 2;
          mine.forEach((p, i) => {
            if (i < chasers) { p.tx = pt.x; p.ty = pt.y; p.sprint = true; return; }
            if (b.state === 'air' && t !== b.lastTeam) {
              // receiving side: form up behind the landing spot
              p.tx = pt.x - d * (6 + (i % 3) * 3);
              p.ty = clamp(pt.y + (SLOT_Y[p.slot] - 35) * 0.7, 3, 67);
            } else {
              p.tx = pt.x - d * (5 + (i % 2) * 3);
              p.ty = clamp(SLOT_Y[p.slot] * 0.6 + pt.y * 0.4, 3, 67);
            }
            p.sprint = dist(p, { x: p.tx, y: p.ty }) > 10;
          });
        }
      }
    }

    // ---------- human ----------
    humanActions(dt, inp) {
      const h = this.controlled;
      if (!h || this.autopilot) return;
      const b = this.ball;
      if (b.carrier === h) {
        if (inp.sidestep && h.stepCd <= 0) { this.sidestep(h, Math.sign(inp.my || 0) || this.awaySide(h)); return; }
        if (inp.fend && h.fendCd <= 0) this.handOff(h);
        if (h.offloadT > 0) h.offloadT -= dt;
        if (inp.passSmart) { const r = this.pickReceiver(h, 0, 'human'); if (r) { this.pass(h, r); return; } h.offloadT = 0.5; this.ev('nopass'); }
        if (inp.passUp) { const r = this.pickReceiver(h, -1, 'side'); if (r) { this.pass(h, r); return; } }
        if (inp.passDown) { const r = this.pickReceiver(h, 1, 'side'); if (r) { this.pass(h, r); return; } }
        if (!inp.kickHeld) h.kickArmed = true;
        if (inp.kickHeld && h.kickArmed) {
          h.kickCharge = Math.min(1, h.kickCharge + dt * 0.9);
        } else if (h.kickCharge > 0) {
          const pw = Math.max(0.15, h.kickCharge);
          h.kickCharge = 0;
          this.kick(h, pw, clamp(inp.my || 0, -1, 1) * this.dir(h.team) * 0 + clamp(inp.my || 0, -1, 1));
          return;
        }
      } else {
        h.kickCharge = 0;
        if (inp.dive && h.down <= 0 && h.dive <= 0 && h.cooldown <= 0) {
          let fx = inp.mx || 0, fy = inp.my || 0;
          const m = Math.hypot(fx, fy);
          if (m < 0.1) { fx = h.fx; fy = h.fy; } else { fx /= m; fy /= m; }
          h.vx = fx * 11; h.vy = fy * 11;
          h.dive = 0.38;
          this.ev('dive', { x: h.x, y: h.y });
        }
      }
    }

    // nearest opponent's side -> step the other way
    awaySide(p) {
      const o = this.nearest(this.teamPlayers(1 - p.team), p, (q) => q.down <= 0);
      return o && o.y > p.y ? -1 : 1;
    }

    sidestep(p, side) {
      const d = this.dir(p.team);
      p.vx = d * 6.5; p.vy = side * 7.5;
      p.step = 0.28; p.stepCd = 1.4; p.juke = 0.65;
      p.stamina = Math.max(0, p.stamina - 0.08);
      this.ev('sidestep', { x: p.x, y: p.y, team: p.team });
    }

    // hand-off: a stiff arm that beats front-on tacklers for a moment
    handOff(p) {
      p.fend = 0.45; p.fendCd = 1.6;
      p.stamina = Math.max(0, p.stamina - 0.06);
      this.ev('fend', { x: p.x, y: p.y, team: p.team });
    }

    // the carrier has nobody goal-side who can reach him: a clean line break (once per possession)
    checkLineBreak() {
      const c = this.ball.carrier;
      if (!c || c.lbDone) return;
      const d = this.dir(c.team), toTry = Math.abs(this.attackLine(c.team) - c.x);
      if (toTry < 12) return;
      const cover = this.players.some((o) => o.team !== c.team && o.down <= 0 && (o.x - c.x) * d > -1 && dist(o, c) < 11);
      if (cover) return;
      c.lbDone = true; c.st.breaks++;
      this.stats[c.team].linebreaks++;
      this.ev('linebreak', { x: c.x, y: c.y, team: c.team, name: c.name });
      this.ev('popup', { text: 'LINE BREAK!', team: c.team });
    }

    // ---------- movement ----------
    moveAll(dt, inp, frozen) {
      this.humanIdle = Math.hypot(inp.mx || 0, inp.my || 0) < 0.1 ? (this.idleT = (this.idleT || 0) + dt) > 0.25 : (this.idleT = 0, false);
      for (const p of this.players) {
        p.phase += Math.hypot(p.vx, p.vy) * dt * 1.6;
        if (p.down > 0) {
          p.down -= dt;
          const f = Math.exp(-7 * dt);
          p.vx *= f; p.vy *= f;
          p.x += p.vx * dt; p.y += p.vy * dt;
          continue;
        }
        if (p.step > 0) {
          p.step -= dt;
          p.x += p.vx * dt; p.y += p.vy * dt;
          p.svx += (p.vx - p.svx) * Math.min(1, dt * 2.5); p.svy += (p.vy - p.svy) * Math.min(1, dt * 2.5);
          continue;
        }
        if (p.dive > 0) {
          p.dive -= dt;
          p.x += p.vx * dt; p.y += p.vy * dt;
          if (p.dive <= 0) { p.down = 0.65; p.cooldown = 0.3; }
          continue;
        }
        let dvx = 0, dvy = 0;
        // with no stick input the controlled player is steered by the AI ("assist")
        // and a pass receiver runs onto the ball by himself while it is in the air
        const b = this.ball;
        const receiving = b.state === 'air' && !b.kicked && b.target === p;
        const human = this.isHuman(p) && !frozen && !receiving && !(this.humanIdle && b.carrier !== p);
        let mult = p.spd * (p.team === 1 ? this.diff.spd : 1);
        const bc = this.ball.carrier;
        if (bc === p) mult *= 0.95;
        else if (bc && bc.team !== p.team && !this.isHuman(p)) {
          // chase-down: a defender closing from behind finds a little extra
          const d = this.dir(bc.team), behind = (bc.x - p.x) * d;
          if (behind > 0 && dist(p, bc) < 8) mult *= 1.06;
        }
        if (p.stamina < 0.15) mult *= 0.9;
        let sprinting = false;
        if (human) {
          let mx = inp.mx || 0, my = inp.my || 0;
          const m = Math.hypot(mx, my);
          if (m > 1) { mx /= m; my /= m; }
          sprinting = !!inp.sprint && p.stamina > 0.04 && m > 0.1;
          const sp = (sprinting ? SPRINT_SPEED : BASE_SPEED) * mult;
          dvx = mx * sp; dvy = my * sp;
        } else if (!frozen) {
          const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy);
          if (d > 0.05) {
            sprinting = p.sprint && p.stamina > 0.1;
            let sp = (sprinting ? SPRINT_SPEED : BASE_SPEED) * mult;
            if (d < 1.8) sp *= d / 1.8;
            dvx = (dx / d) * sp; dvy = (dy / d) * sp;
          }
        }
        if (sprinting) p.stamina = Math.max(0, p.stamina - dt * (this.ball.carrier === p ? 0.24 : human ? 0.15 : 0.12));
        else p.stamina = Math.min(1, p.stamina + dt * 0.12);
        p.isSprinting = sprinting;
        const acc = this.ball.carrier === p ? (sprinting ? 13 : 18) : ACC; // ball carriers can't cut as sharply
        const ax = dvx - p.vx, ay = dvy - p.vy, am = Math.hypot(ax, ay), maxA = acc * dt;
        if (am > maxA) { p.vx += (ax / am) * maxA; p.vy += (ay / am) * maxA; } else { p.vx = dvx; p.vy = dvy; }
        p.x += p.vx * dt; p.y += p.vy * dt;
        // smoothed velocity: what defenders read, so jinking doesn't send them the wrong way every time
        const k = Math.min(1, dt * 2.5);
        p.svx += (p.vx - p.svx) * k; p.svy += (p.vy - p.svy) * k;
        const v = Math.hypot(p.vx, p.vy);
        if (v > 0.6) { p.fx = p.vx / v; p.fy = p.vy / v; }
        p.x = clamp(p.x, -3, F.L + 3);
        p.y = clamp(p.y, -4, F.W + 4);
      }
      // separation
      const ps = this.players;
      for (let i = 0; i < ps.length; i++) {
        for (let j = i + 1; j < ps.length; j++) {
          const a = ps[i], c = ps[j];
          if (a.down > 0 || c.down > 0) continue;
          const dx = c.x - a.x, dy = c.y - a.y, d2 = dx * dx + dy * dy;
          if (d2 < 0.81 && d2 > 1e-6) {
            const d = Math.sqrt(d2), push = (0.9 - d) / 2;
            a.x -= (dx / d) * push; a.y -= (dy / d) * push;
            c.x += (dx / d) * push; c.y += (dy / d) * push;
          }
        }
      }
    }

    // ---------- ball ----------
    updateBall(dt) {
      const b = this.ball;
      if (b.noCatchT > 0) b.noCatchT -= dt;
      if (b.state === 'carried') {
        const c = b.carrier;
        b.x = c.x + c.fx * 0.35; b.y = c.y + c.fy * 0.35; b.z = 1.0;
        return;
      }
      if (b.state !== 'air' && b.state !== 'loose') return;
      b.spin += dt * (b.state === 'air' ? 12 : Math.hypot(b.vx, b.vy) * 2);
      b.vz -= G * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      if (b.z <= 0) {
        b.z = 0;
        if (b.state === 'air') { b.state = 'loose'; b.target = null; this.ev('bounce', { x: b.x, y: b.y }); }
        if (b.vz < -1.5) {
          b.vz = -b.vz * 0.42;
          b.vx = b.vx * 0.55 + (this.rand() - 0.5) * 2.5;
          b.vy = b.vy * 0.55 + (this.rand() - 0.5) * 2.5;
        } else b.vz = 0;
      }
      if (b.z === 0) { const f = Math.exp(-2.2 * dt); b.vx *= f; b.vy *= f; }

      for (const p of this.players) {
        if (p.down > 0 || p.dive > 0 || p.step > 0 || (b.noCatchT > 0 && p === b.noCatch)) continue;
        const d = Math.hypot(p.x - b.x, p.y - b.y);
        if (b.state === 'air') {
          if (d > (p.team === b.lastTeam || b.kicked ? 1.3 : 0.95) || b.z > 2.6 || b.z < 0.15 || b.rolled.has(p.id)) continue;
          b.rolled.add(p.id);
          let prob;
          const sameTeam = p.team === b.lastTeam;
          if (sameTeam && !b.kicked && p !== b.target) { b.rolled.delete(p.id); continue; } // passes fly past other team-mates
          if (b.kicked) prob = sameTeam ? 0.3 : 0.9; // the kicking side can contest, but rarely wins it
          else {
            const press = this.players.some((o) => o.team !== p.team && o.down <= 0 && dist(o, p) < 1.6);
            prob = Math.min(0.995, (press ? 0.9 : 0.985) + (p.han - 75) * 0.002);
          }
          if (!sameTeam && !b.kicked) prob = p.team === 1 ? this.diff.intercept : (this.isHuman(p) ? 0.3 : 0.15);
          if (this.rand() < prob) { this.giveBall(p, sameTeam || b.kicked ? 'catch' : 'intercept'); return; }
          if (b.kicked && sameTeam) continue; // a failed contest by the chasers: ball runs on
          if (sameTeam || b.kicked) {
            // knock-on: scrum to the other side
            this.ev('popup', { text: 'KNOCK-ON!', team: p.team });
            this.ev('fumble', { x: b.x, y: b.y });
            this.startRestart(1 - p.team, b.x, b.y, 'SCRUM');
            return;
          }
        } else if (b.z < 0.7 && d < 0.95) {
          this.giveBall(p, 'pickup');
          return;
        }
      }
    }

    giveBall(p, how) {
      const b = this.ball;
      const prevTeam = b.lastTeam;
      b.state = 'carried'; b.carrier = p; b.target = null; b.kicked = false; b.rolled = new Set();
      b.noCatch = null; b.noCatchT = 0;
      b.lastTeam = p.team;
      p.kickCharge = 0; p.kickArmed = false; p.lbDone = false;
      if (p.team === 0) this.setControlled(p);
      if (prevTeam !== p.team || how === 'kickoff') this.ev('possession', { team: p.team });
      if (how === 'intercept' || (prevTeam !== p.team && how === 'pickup')) p.st.turnovers++;
      if (how === 'intercept') { this.stats[p.team].turnovers++; this.ev('popup', { text: 'INTERCEPT!', team: p.team }); this.ev('cheer', { team: p.team }); this.ev('intercept', { team: p.team, name: p.name }); }
      else if (prevTeam !== p.team && how === 'pickup') { this.stats[p.team].turnovers++; this.ev('popup', { text: 'TURNOVER!', team: p.team }); }
      this.ev('catch', { how, team: p.team });
    }

    pickReceiver(p, side, mode) {
      const d = this.dir(p.team);
      let best = null, bs = -1e9;
      const opps = this.teamPlayers(1 - p.team).filter((o) => o.down <= 0);
      for (const t of this.teamPlayers(p.team)) {
        if (t === p || t.down > 0) continue;
        const fwd = (t.x - p.x) * d;
        if (fwd > 0.8) continue;
        if ((t.x - this.ownLine(p.team)) * d < 0.5) continue; // never pass into our own in-goal
        const dd = dist(t, p);
        if (dd < 2.2 || dd > 25) continue;
        if (side && Math.sign(t.y - p.y) !== side) continue;
        let open = 20, lane = 20;
        for (const o of opps) {
          open = Math.min(open, dist(o, t));
          // distance from the opponent to the passing lane (segment p -> t)
          const vx = t.x - p.x, vy = t.y - p.y, L2 = vx * vx + vy * vy;
          const u = clamp(((o.x - p.x) * vx + (o.y - p.y) * vy) / L2, 0, 1);
          lane = Math.min(lane, Math.hypot(p.x + vx * u - o.x, p.y + vy * u - o.y));
        }
        let score;
        if (mode === 'side') score = -dd * 0.6 + Math.min(open, 6) * 0.35;
        else score = Math.min(open, 10) - dd * 0.18 - Math.max(0, fwd) * 0.5 - (lane < 2 ? (mode === 'side' ? 3 : 12) : 0);
        if (score > bs) { bs = score; best = t; best._open = open; best._lane = lane; }
      }
      return best;
    }

    pass(p, r) {
      const b = this.ball, d = this.dir(p.team);
      const dd = dist(p, r);
      const speed = 14 + dd * 0.35;
      let t = dd / speed;
      let ax = r.x + r.vx * t * 0.9, ay = r.y + r.vy * t * 0.9;
      // passes may not go forward
      if ((ax - p.x) * d > 0.2) ax = p.x + d * 0.2;
      // add a little inaccuracy, more for long passes
      ay += (this.rand() - 0.5) * dd * 0.04 * (1.75 - p.han / 100);
      const dist2 = Math.hypot(ax - p.x, ay - p.y);
      t = Math.max(0.2, dist2 / speed);
      Object.assign(b, { x: p.x, y: p.y, z: 1.2, state: 'air', carrier: null, target: r, kicked: false, lastTeam: p.team, tx: ax, ty: ay });
      b.vx = (ax - p.x) / t; b.vy = (ay - p.y) / t;
      b.vz = (1.05 - 1.2 + (G * t * t) / 2) / t;
      b.rolled = new Set();
      b.noCatch = p; b.noCatchT = 0.25;
      p.kickCharge = 0;
      // pass swing for the renderer: side the ball goes to, relative to facing
      p.passAnim = 0.35; p.passSide = Math.sign((ay - p.y) * p.fx - (ax - p.x) * p.fy) || 1;
      this.stats[p.team].passes++; p.st.passes++;
      // defenders keep reading the passer for a moment before switching to the receiver
      this.passRead = { x: p.x, y: p.y, vx: p.vx, vy: p.vy, t: 1 - p.team === 1 ? this.diff.react + 0.15 : 0.35, team: 1 - p.team };
      if (r.team === 0) this.setControlled(r);
      this.ev('pass', { team: p.team });
    }

    kick(p, power, lateral) {
      const b = this.ball, d = this.dir(p.team);
      const range = (14 + power * 38) * (0.85 + p.kic / 400);
      const ang = clamp(lateral, -1, 1) * 0.55;
      const tx = p.x + d * range * Math.cos(ang), ty = p.y + range * Math.sin(ang);
      const t = 1.3 + power * 1.6;
      Object.assign(b, { x: p.x + d * 0.4, y: p.y, z: 0.8, state: 'air', carrier: null, target: null, kicked: true, lastTeam: p.team, tx, ty });
      b.vx = (tx - b.x) / t; b.vy = (ty - b.y) / t; b.vz = (-0.8 + (G * t * t) / 2) / t;
      b.rolled = new Set();
      b.noCatch = p; b.noCatchT = 0.8;
      this.stats[p.team].kicks++;
      this.ev('kick', { x: p.x, y: p.y, team: p.team });
    }

    // ---------- contact ----------
    checkTackles() {
      const c = this.ball.carrier;
      if (!c) return;
      for (const p of this.players) {
        if (p.team === c.team || p.down > 0 || p.cooldown > 0) continue;
        const r = p.dive > 0 ? 1.75 : 1.15;
        if (dist(p, c) > r) continue;
        let base = p.team === 1 ? this.diff.tackle : this.isHuman(p) ? TUNE.humanTackle : TUNE.mateTackle;
        if (p.dive > 0) base += 0.12;
        // a well-timed sidestep leaves front-on tacklers grasping at air
        if (c.juke > 0 && (p.x - c.x) * this.dir(c.team) > -0.3) base -= 0.35 * Math.min(1, c.juke / 0.4);
        base += (p.str - c.str) * 0.25 + (p.tac - 75) * 0.004;
        if (c.isSprinting) base -= TUNE.breakSprint;
        const fended = c.fend > 0 && (p.x - c.x) * this.dir(c.team) > -0.3;
        if (fended) base -= 0.3 + (c.str - p.str) * 0.3;
        // tackles from behind are easier
        const d = this.dir(c.team);
        if ((p.x - c.x) * d < -0.3) base += 0.08;
        base = clamp(base, 0.2, 0.97);
        p.cooldown = 1.3;
        if (this.rand() < base) {
          const dived = p.dive > 0;
          c.down = 1.3; p.down = 0.9; p.dive = 0;
          this.stats[p.team].tackles++; p.st.tackles++;
          this.ev('tackle', { x: c.x, y: c.y, team: p.team, big: dived || Math.hypot(c.vx, c.vy) > 8, name: p.name, carrier: c.name });
          // offload in the tackle to a supporting team-mate
          const d2 = this.dir(c.team);
          const mate = this.nearest(this.teamPlayers(c.team), c, (q) => q !== c && q.down <= 0 && dist(q, c) < 3.2 && (q.x - c.x) * d2 < 0.5);
          if (mate && this.rand() < (this.isHuman(c) && c.offloadT > 0 ? 0.75 : 0.22)) {
            this.pass(c, mate);
            this.stats[c.team].passes--; c.st.passes--; c.st.offloads++; // counted as an offload instead
            this.ev('popup', { text: 'OFFLOAD!', team: c.team });
            return;
          }
          this.startRuck(c);
          return;
        }
        p.down = fended ? 1.1 : 0.75; p.dive = 0;
        c.vx *= fended ? 0.85 : 0.7; c.vy *= fended ? 0.85 : 0.7;
        this.stats[c.team].breaks++; p.st.missed++;
        this.stats[p.team].missed++;
        this.ev('break', { x: c.x, y: c.y, team: c.team, name: c.name, fend: fended });
        this.ev('popup', { text: fended ? 'HAND-OFF!' : 'BROKEN TACKLE!', team: c.team });
      }
    }

    checkBounds() {
      const b = this.ball;
      if (b.state === 'carried') {
        const c = b.carrier, d = this.dir(c.team);
        if ((d > 0 && c.x > F.TRY_HI) || (d < 0 && c.x < F.TRY_LO)) {
          if (c.y >= 0 && c.y <= F.W) { this.scoreTry(c); return; }
        }
        if (c.y < 0 || c.y > F.W) {
          this.ev('out');
          this.startRestart(1 - c.team, c.x, c.y < 0 ? 4 : 66, 'LINEOUT');
          return;
        }
        if (c.x < 0 || c.x > F.L) {
          // carried over own dead-ball line: 5m scrum to the attackers
          this.startRestart(1 - c.team, this.ownLine(c.team) + d * 5, c.y, 'SCRUM');
        }
        return;
      }
      if (b.state !== 'air' && b.state !== 'loose') return;
      if ((b.y < 0 || b.y > F.W) && (b.z < 3 || b.state === 'loose' || Math.abs(b.y - 35) > 37)) {
        this.ev('out');
        this.startRestart(1 - b.lastTeam, b.x, b.y < 0 ? 4 : 66, 'LINEOUT');
        return;
      }
      if (b.x < 0 || b.x > F.L) {
        this.ev('out');
        const defTeam = this.teams.findIndex((t) => (b.x < 0 ? t.dir > 0 : t.dir < 0));
        const d = this.dir(defTeam);
        if (b.lastTeam === defTeam) this.startRestart(1 - defTeam, this.ownLine(defTeam) + d * 5, b.y, 'SCRUM');
        else this.startRestart(defTeam, this.ownLine(defTeam) + d * 22, 35, '22 DROP-OUT');
      }
    }

    // ---------- AI carrier ----------
    aiCarrier(dt) {
      const c = this.ball.carrier;
      if (!c || this.isHuman(c)) return;
      const d = this.dir(c.team);
      const opps = this.teamPlayers(1 - c.team).filter((o) => o.down <= 0);
      let sy = 0, nd = 99;
      for (const o of opps) {
        const rx = o.x - c.x, ry = o.y - c.y, dd = Math.hypot(rx, ry);
        const ahead = rx * d;
        if (ahead > -0.5) nd = Math.min(nd, dd);
        if (ahead > -1 && dd < 10) {
          const w = (10 - dd) / 10;
          sy -= Math.sign(ry || (c.y < 35 ? -1 : 1)) * w * (0.9 - Math.min(0.6, ahead / 12));
        }
      }
      if (c.y < 7) sy += (7 - c.y) * 0.25;
      if (c.y > 63) sy -= (c.y - 63) * 0.25;
      const m = Math.hypot(1, sy);
      c.tx = c.x + (d / m) * 6; c.ty = c.y + (sy / m) * 6;
      c.sprint = c.stamina > 0.2 || nd < 5;

      c.decT -= dt;
      if (c.decT > 0) return;
      const react = c.team === 1 ? this.diff.react : 0.28;
      c.decT = 0.15 + react * this.rand();
      const toOwn = Math.abs(c.x - this.ownLine(c.team));
      const toTry = Math.abs(this.attackLine(c.team) - c.x);
      if (toOwn < 24 && nd < 8 && this.rand() < 0.55) { this.kick(c, 0.75 + this.rand() * 0.25, (35 - c.y) / 35 * 0.6); return; }
      if (toTry < 4) return; // just go for the line
      if (nd < 3 && c.fendCd <= 0 && c.str > 1.15 && this.rand() < 0.35) { this.handOff(c); return; }
      if (nd < 3 && c.stepCd <= 0 && this.rand() < (c.team === 1 ? 0.55 - this.diff.react : 0.3)) { this.sidestep(c, this.awaySide(c)); return; }
      const r = this.pickReceiver(c, 0, 'ai');
      if (!r || r._lane < 2) return;
      if (nd < 2.6 && r._open > 3 && this.rand() < 0.7) { this.pass(c, r); return; }
      if (nd < 6 && r._open > nd + 4 && this.rand() < 0.3) { this.pass(c, r); return; }
    }

    // ---------- set pieces ----------
    setPieceTargets(x, y, attTeam, sh, defGap, extra) {
      const d = this.dir(attTeam);
      const point = { x: x - d * 1.0, y };
      if (sh) { sh.tx = point.x; sh.ty = point.y; sh.sprint = dist(sh, point) > 3; }
      const ex = new Set(extra || []);
      if (sh) ex.add(sh);
      // attacking support lines off the scrum-half
      this.supportTargets(attTeam, sh ? { x: point.x, y: point.y, team: attTeam } : point, ex);
      for (const p of ex) if (p !== sh && p.down <= 0) { p.tx = x - d * 0.4; p.ty = y; p.sprint = false; }
      // defenders: onside line, two guards either side of the ruck, the rest spread across the attackers
      const atts = this.teamPlayers(attTeam).filter((p) => p !== sh && !p.bind);
      const ys = atts.map((p) => p.ty).sort((a, b) => Math.abs(a - y) - Math.abs(b - y));
      const defs = this.teamPlayers(1 - attTeam).filter((p) => !this.isHuman(p) && p.down <= 0 && !p.bind);
      const lineX = x + d * defGap;
      const slots = [clamp(y - 1.8, 1, 69), clamp(y + 1.8, 1, 69)].concat(ys.slice(0, Math.max(0, defs.length - 2)));
      if (defGap < 4 && defs.length > 3 && Math.abs(this.ownLine(1 - attTeam) - x) > 20) slots[slots.length - 1] = null; // sweeper
      const pool = defs.slice();
      for (const sy of slots) {
        if (!pool.length) break;
        const target = sy == null ? { x: x + d * 13, y: y * 0.6 + 14 } : { x: lineX, y: sy };
        const p = this.nearest(pool, target);
        pool.splice(pool.indexOf(p), 1);
        p.tx = target.x; p.ty = target.y;
        p.sprint = (p.x - x) * d < defGap - 0.5 || dist(p, target) > 8;
      }
      for (const p of pool) { p.tx = lineX; p.ty = y; }
    }

    // at set pieces the attacking side is positioned by the AI; a human defender may move but not offside
    setPieceMove(dt, inp, attTeam, x) {
      if (attTeam === 0) { this.idleT = 1; this.moveAll(dt, {}, false); return; }
      const h = this.controlled, d = this.dir(attTeam), gap = this.state === 'restart' ? this.restart.gap - 1 : 2.2;
      if (h && !this.autopilot && (h.x - x) * d < gap) {
        h.tx = x + d * (gap + 0.5); h.ty = h.y; h.sprint = true;
        this.idleT = 1; this.moveAll(dt, {}, false);
        return;
      }
      this.moveAll(dt, inp, false);
    }

    ruckUpdate(dt, inp) {
      const r = this.ruck, d = this.dir(r.team);
      this.updateControl(inp, dt);
      const supp = this.nearest(this.teamPlayers(r.team), r, (p) => p !== r.sh && p !== r.tackled && p.down <= 0);
      this.setPieceTargets(r.x, r.y, r.team, r.sh, 2.2, supp ? [supp] : []);
      this.setPieceMove(dt, inp, r.team, r.x);
      const shReady = dist(r.sh, { x: r.x - d, y: r.y }) < 2.2;
      if ((this.stateT > 0.85 && shReady) || this.stateT > 3.0) {
        if (this.timeUp && this.clock > this.halfLength + 25) { this.endHalf(); return; }
        const near = (team) => this.players.filter((p) => p.team === team && p !== r.tackled && p.down <= 0 && dist(p, r) < 3.5).length;
        const na = near(r.team), nd = near(1 - r.team);
        const base = r.team === 0 ? this.diff.turnover : 0.035;
        const prob = clamp(base + 0.025 * Math.max(0, nd - na), 0, 0.14);
        let receiver = r.sh;
        const pen = this.rand();
        if (pen < 0.03) {
          // penalty: defenders offside / not releasing (more often), or the attack holding on
          const toAtt = pen < 0.021, team = toAtt ? r.team : 1 - r.team;
          this.stats[team].penalties++;
          this.ev('penalty', { team, reason: toAtt ? 'OFFSIDE' : 'HOLDING ON' });
          this.startRestart(team, r.x, r.y, 'PENALTY');
          this.ev('popup', { text: `PENALTY — ${toAtt ? 'OFFSIDE' : 'HOLDING ON'}`, team });
          return;
        }
        if (this.rand() < prob) {
          receiver = this.nearest(this.teamPlayers(1 - r.team), r, (p) => p.down <= 0) || r.sh;
          this.stats[1 - r.team].turnovers++;
          this.ev('popup', { text: 'TURNOVER!', team: 1 - r.team });
          this.ev('cheer', { team: 1 - r.team });
        } else {
          for (const p of this.teamPlayers(1 - r.team)) p.cooldown = Math.max(p.cooldown, 0.2);
        }
        this.state = 'play';
        this.stateT = 0;
        this.giveBall(receiver, 'ruck');
      }
    }

    restartUpdate(dt, inp) {
      const r = this.restart, d = this.dir(r.team);
      this.updateControl(inp, dt);
      if (r.team === 0) this.setControlled(r.rec);
      else if (this.controlled && this.controlled.bind) this.setControlled(this.nearest(this.teamPlayers(0), r, (p) => !p.bind) || this.controlled);
      const packed = r.packs[0].concat(r.packs[1]);
      const lineout = r.kind === 'LINEOUT', scrum = r.kind === 'SCRUM';
      // the receiving point: behind the scrum, or the jumper in the lineout
      const rx = scrum ? r.x - d * 2.6 : r.x - d, ry = r.y;
      this.setPieceTargets(rx + d, ry, r.team, lineout ? null : r.rec, r.gap, packed);
      const side = r.y < 35 ? 1 : -1;
      for (let t = 0; t < 2; t++) {
        const td = t === r.team ? -d : d;
        r.packs[t].forEach((p, i) => {
          if (scrum) { p.tx = r.x + td * (0.7 + (i === 1 ? 0 : 0.35)); p.ty = r.y + (i - 1) * 0.8; }
          else { p.tx = r.x + td * 0.6; p.ty = r.y + side * (3 + i * 2.2); }
          p.sprint = dist(p, { x: p.tx, y: p.ty }) > 4;
        });
      }
      this.setPieceMove(dt, inp, r.team, r.x);
      for (const p of packed) {
        if (dist(p, { x: p.tx, y: p.ty }) > 0.8) continue;
        if (scrum) { p.fx = p.team === r.team ? d : -d; p.fy = 0; } else { p.fx = 0; p.fy = -side; }
      }
      const onside = this.teamPlayers(1 - r.team).every((p) => p.bind || (p.x - r.x) * d > Math.min(4, r.gap - 1));
      const ready = lineout ? r.packs[r.team].every((p) => dist(p, { x: p.tx, y: p.ty }) < 1.5) : dist(r.rec, { x: rx, y: ry }) < 2.5;
      if ((this.stateT > (packed.length ? 2.2 : 1.6) && onside && ready) || this.stateT > 4.5) {
        for (const p of this.teamPlayers(1 - r.team)) p.cooldown = Math.max(p.cooldown, p.bind ? 0.9 : 0.6);
        for (const p of packed) p.bind = null;
        this.state = 'play';
        this.stateT = 0;
        if (scrum) { this.ball.x = rx; this.ball.y = ry; }
        this.ev(lineout ? 'lineout' : scrum ? 'scrum' : 'restart', { team: r.team, x: r.x, y: r.y });
        this.giveBall(r.rec, 'restart');
      }
    }

    convUpdate(dt, inp) {
      const cv = this.conv, b = this.ball;
      this.idleTargets(0);
      this.moveAll(dt, {}, true);
      if (cv.phase === 'aim') {
        cv.marker = Math.sin(this.stateT * 2.7);
        const go = cv.human ? (inp.confirm && this.stateT > 0.4) || this.stateT > 9 : this.stateT > 1.6;
        if (go) {
          if (cv.human) cv.result = Math.abs(cv.marker) < cv.zone;
          else {
            const base = cv.team === 1 ? this.diff.conv : 0.7;
            cv.result = this.rand() < Math.min(0.97, base * (0.5 + (cv.zone / 0.3) * 0.5));
          }
          cv.phase = 'flight';
          cv.ft = 0;
          const miss = cv.result ? 0 : (cv.human ? Math.sign(cv.marker) || 1 : this.rand() < 0.5 ? -1 : 1) * (3.6 + this.rand() * 3);
          cv.gy = 35 + (cv.result ? (this.rand() - 0.5) * 2 : miss);
          b.state = 'anim';
          this.ev('kick', { x: cv.x, y: cv.y, team: cv.team });
        }
      } else if (cv.phase === 'flight') {
        cv.ft += dt;
        const T = 1.25, u = Math.min(1, cv.ft / T);
        const d = this.dir(cv.team);
        b.x = cv.sx + (cv.gx + d * 4 - cv.sx) * u;
        b.y = cv.sy + (cv.gy - cv.sy) * u;
        b.z = 0.3 + u * 4.2 + Math.sin(u * Math.PI) * 6;
        b.spin += dt * 14;
        if (u >= 1) {
          cv.phase = 'done';
          cv.ft = 0;
          if (cv.result) {
            this.teams[cv.team].score += 2;
            this.ev('popup', { text: 'CONVERSION GOOD!', team: cv.team });
            this.ev('cheer', { team: cv.team });
          } else {
            this.ev('popup', { text: 'WIDE!', team: cv.team });
            this.ev('groan');
          }
        }
      } else if (cv.phase === 'done') {
        cv.ft += dt;
        b.z = Math.max(0, b.z - dt * 6);
        if (cv.ft > 1.4) this.afterConversion();
      }
    }
  }

  const api = { Game, F, SLOT_Y, DIFF, TUNE, buildLineup, DEFAULT_TEAMS };
  root.Rugby = Object.assign(root.Rugby || {}, api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
