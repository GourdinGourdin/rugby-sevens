// Rugby sevens engine: rules, physics and AI. No DOM access.
(function (root) {
  'use strict';

  const G = 9.8;
  const F = { L: 120, W: 70, TRY_LO: 10, TRY_HI: 110, MID: 60 };
  const SLOT_Y = [7, 17, 27, 35, 43, 53, 63];
  const KO_DEPTH = [24, 14, 11, 30, 11, 14, 24];
  // per-difficulty opponent: speed, tackle success, intercepts, breakdown steals, decision delay, goal kicking,
  // jackal / blitz appetite, line speed and discipline (chance of conceding at a ruck); set pieces and drop goals:
  // loRead (how often the lineout defence reads the call), loCrooked (crooked lineout throws), dropErr (drop-goal
  // strike error, x the kicker's own spread)
  const DIFF = {
    easy: { spd: 0.93, tackle: 0.7, intercept: 0.1, turnover: 0.02, react: 0.45, conv: 0.55, jackal: 0.05, blitz: 0.08, lineSpeed: 0.6, offload: 0.12, kickIQ: 0.4, loRead: 0.2, loCrooked: 0.07, dropErr: 1.3 },
    normal: { spd: 1.0, tackle: 0.68, intercept: 0.13, turnover: 0.035, react: 0.40, conv: 0.7, jackal: 0.14, blitz: 0.3, lineSpeed: 0.9, offload: 0.15, kickIQ: 1, loRead: 0.3, loCrooked: 0.045, dropErr: 1 },
    hard: { spd: 1.05, tackle: 0.9, intercept: 0.26, turnover: 0.06, react: 0.14, conv: 0.82, jackal: 0.26, blitz: 0.5, lineSpeed: 1.45, offload: 0.32, kickIQ: 1.5, loRead: 0.42, loCrooked: 0.03, dropErr: 0.85 },
  };
  const BASE_SPEED = 7.0, SPRINT_SPEED = 9.2, ACC = 24;
  // balance knobs (tuned with tests/sim.js and tests/human.js)
  const TUNE = {
    convGrace: 0.06,   // conversion meter: s of game time back from the key press that still count (display latency)
    convFlight: 1.25,  // conversion: s from the boot to 4 m past the posts
    mateTackle: 0.75, humanTackle: 0.88, lineStep: 1.5, breakSprint: 0.04,
    contact: 0.5,      // seconds a tackle takes from first contact to the ground (leg drive, offload window)
    offloadWin: 0.32,  // the first part of the contact where the arms are still free
    buffer: 0.2,       // one-shot inputs are remembered this long (game seconds)
    hitStop: 0.06,     // real seconds the simulation freezes on a big hit
    momentum: 0.5,     // above this the team gets a lift
    carrierSpeed: 0.97, // ball in hand costs a little top speed
    chaseBoost: 1.0,    // a defender closing from behind (1 = no extra; >1 made every line break get run down)
    // stamina has two layers, like a real match. The short tank (p.stamina) empties in a flat-out sprint and refills while
    // easing off: from fresh, a wing (endurance ~1.1) runs ~85 m flat out, a prop (~0.65) ~45 m. Match fatigue (p.fat, 0..1)
    // builds with the clock and with every sprint, lowers the tank's ceiling (p.maxSt), slows the refill and a touch of top
    // speed; half time takes some of it back. Endurance p.end comes from position, pace and size (ratingsFor).
    sprintDrain: 0.10,  // tank per second of flat-out running at endurance 1
    carrierDrain: 1.12, // a ball carrier sprinting burns this much more
    humanDrain: 1.0,    // the human's sprint is held at will (the AI eases off): keeps normal difficulty even
    recover: 0.22,      // tank refill per second standing / walking; running (not sprinting) refills at recoverRun of it
    recoverRun: 0.6,
    recoverEarly: 1.0,  // fresh legs: the refill is (1 + recoverEarly) times faster at kick-off, fading to x1 by full time
    fatClock: 0.12,     // match fatigue per half from the clock alone, at endurance 1
    fatWork: 0.0016,    // match fatigue per second of sprinting, at endurance 1 (normalised to a 3-minute half at 0.75)
    fatCap: 0.5,        // the tank's ceiling at full fatigue: 1 - fatCap
    fatSpeed: 0.05,     // top speed lost at full fatigue
    aiPassDist: 3.5,    // AI carriers move the ball on when the nearest defender is this close
    clearKick: 0.2,     // chance per decision of a clearing kick under pressure near the own line (sevens sides mostly run it)
    slip: 0.08,         // wet pitch: slip rate per second of hard cutting at full speed (scaled by rain intensity)
    stepSlip: 0.02,     // wet pitch: chance a sidestep goes from under the player (scaled by rain intensity)
    contactSpill: 0.025, // wet ball: chance per tackle (x handling factor) that it is jolted loose forward
    offloadOpen: 2.8,   // an AI offload needs at least this much grass on the receiver to be worth the risk
    popDist: 7.5,       // the defence must be at least this far away for the quick pop pass off the ruck
    dropRate: 1 / 0.9,  // drop goal: power-bar fill per second while the button is held (over-hit past 1)
    dropMax: 1.12,      // the bar tops out here and the kick goes by itself (hooked wide)
    dropRange: 46,      // metres to the posts beyond which a drop goal cannot carry
    dropOpp: 0.01,      // AI: chance per decision of an opportunist drop goal in easy range (otherwise late / golden point only)
    fifty22: 0.012,     // AI: chance per decision of a 50:22 attempt from its own half
    diveSpill: 0.2,     // a dive tackle jolts the ball loose (legal spill, live ball): base chance in normal conditions
    aiDive: 0.6,        // AI chasers: per-second chance to launch a covering dive tackle from beyond arm's reach
    scrumWheel: 0.05,   // scrums: chance the scrum wheels on the feed (slower ball, no reset)
    gate: 1.5,          // the offside gate at a ruck: metres either side of the ball arrivals must use
    offBeat: 0.45,      // seconds a player caught offside is out of the play: he must retire behind the ball
    quickThrow: 2.6,    // seconds the quick throw-in window stays open at touch before the lineout forms
    markPress: 7,       // a mark is only worth claiming with the chase this close (m)
    heldUp: 0.16,       // a carrier driven over the line in contact: chance the tackler holds him up (x2.5 gang tackle, x2 dominant)
  };
  // goal posts: 5.6 m apart, crossbar at 3 m
  const POST_HALF = 2.8, BAR = 3.0;
  const BUF_KEYS = ['passSmart', 'passUp', 'passDown', 'sidestep', 'fend', 'grubber'];

  // ---------- teams & ratings ----------
  const GENERIC = (prefix) => ['WG', 'SH', 'PR', 'HK', 'FL', 'FH', 'WG'].map((pos, i) => ({ name: `${prefix} ${i + 1}`, pos, ovr: 75, pac: [88, 75, 55, 60, 70, 74, 88][i], pow: [62, 60, 88, 82, 78, 62, 62][i], tac: 75, han: 75, kic: [55, 70, 40, 45, 50, 82, 55][i] }));
  const DEFAULT_TEAMS = [
    { id: 'blues', name: 'Blues', short: 'BLU', colors: { primary: '#2f6fe0', secondary: '#173f8f', shorts: '#f4f6fb', socks: '#2f6fe0', text: '#ffffff' }, players: GENERIC('Blue') },
    { id: 'reds', name: 'Reds', short: 'RED', colors: { primary: '#d8343a', secondary: '#7d1418', shorts: '#1c1c22', socks: '#d8343a', text: '#ffffff' }, players: GENERIC('Red') },
  ];
  const FWD = ['PR', 'HK', 'LK', 'FL', 'N8'];
  // pick a sevens line-up from a squad: slots 0/6 wings, 1 scrum-half, 2-4 forwards, 5 fly-half/centre
  // `fixed` (optional): 7 player objects by slot (a squad builder's choice); empty slots are filled from the rest
  function buildLineup(squad, fixed) {
    if (Array.isArray(fixed) && fixed.length === 7) {
      const chosen = fixed.filter(Boolean);
      const auto = buildLineup((squad || []).filter((p) => !chosen.includes(p) && !chosen.some((c) => c && p && c.name === p.name)));
      return fixed.map((p, i) => p || auto[i]);
    }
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
  const POS_END = { PR: 0.74, HK: 0.8, LK: 0.8, FL: 0.92, N8: 0.88, SH: 1.08, FH: 1.0, CE: 1.0, WG: 1.04, FB: 1.04 };
  const POS_END_SLOT = [1.04, 1.08, 0.82, 0.82, 0.82, 1.0, 1.04];
  function ratingsFor(r, slot) {
    const n = (v, d) => (typeof v === 'number' ? v : d);
    return {
      name: r.name, pos: r.pos, nat: r.nat, ovr: n(r.ovr, 75),
      spd: 0.85 + n(r.pac, 75) * 0.0025, str: 0.7 + n(r.pow, 75) * 0.0058,
      tac: n(r.tac, 75), han: n(r.han, 75), kic: n(r.kic, 60),
      // endurance: front rows tire first, half-backs and outside backs last; quick legs help, a big frame costs
      end: clamp((POS_END[r.pos] || POS_END_SLOT[slot] || 0.95) + (n(r.pac, 75) - 75) * 0.004 - (n(r.pow, 75) - 75) * 0.003, 0.6, 1.2),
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

  const HUMAN_CTX = ['controlled', 'buf', 'humanIdle', 'idleT', 'switchT', 'lastPossTeam', 'switchTo', 'autoSwitchFor', 'prompts'];
  class Game {
    constructor(o = {}) {
      this.diffName = o.difficulty || 'normal';
      this.diff = DIFF[this.diffName];
      this.halfLength = o.halfLength || 180;
      this.rand = rng(o.seed != null ? o.seed : Math.floor(Math.random() * 1e9));
      this.autopilot = !!o.autopilot;
      // human control: o.humans = team indices with a human on the stick (default [0]: team 1 is the CPU).
      // [0, 1] = two humans (online 1v1): both sides symmetric (no CPU difficulty on either), team 1's input
      // is the third argument of update(). Each human side has its own context (controlled player, input buffer,
      // idle/switch timers, prompts) in this.hc[t]; this.hT says which one `this.controlled` etc. read.
      const hs = Array.isArray(o.humans) ? o.humans : [0];
      this.humanOn = [!this.autopilot && hs.includes(0), !this.autopilot && hs.includes(1)];
      this.versus = this.humanOn[0] && this.humanOn[1];
      this.hT = 0;
      this.hc = [0, 1].map(() => ({ controlled: null, buf: {}, humanIdle: false, idleT: 0, switchT: 0, lastPossTeam: -1, switchTo: null, autoSwitchFor: null, prompts: [] }));
      this.inp = [{}, {}];
      // knockout matches cannot end level: golden-point extra time
      this.knockout = !!o.knockout;
      // weather (auto: roughly one match in five is played in the rain). In the wet the ball is slippery (knock-ons,
      // spilled pick-ups, the odd ball jolted loose in contact), footing is poor (a touch slower, rare slips on sharp
      // cuts), the ball skids on low off the turf, and kicks and passes lose a little length and pace.
      // game.weather = { kind: 'rain'|'clear', wet, intensity 0..1 }; game.wet mirrors weather.wet.
      const rain = o.weather === 'rain' || (o.weather === 'auto' && this.rand() < 0.2);
      const intensity = rain ? clamp(typeof o.rainIntensity === 'number' ? o.rainIntensity : 0.55 + this.rand() * 0.45, 0, 1) : 0;
      this.weather = { kind: rain ? 'rain' : 'clear', wet: rain, intensity, toString() { return this.kind; } };
      this.wet = rain;
      this.wetK = intensity; // shorthand used by the physics: 0 when dry
      this.golden = false;
      // the referee plays advantage after a knock-on (off in the training drills: o.advantage === false)
      this.advOk = o.advantage !== false;
      this.adv = null;
      // player-assist: auto-switch to the best defender when the opponents pass
      this.assist = o.assist !== false;
      this.momentum = [0, 0];
      this.pens = [0, 0];          // penalties conceded this half (discipline -> warning -> yellow card)
      this.warned = [false, false];
      this.cards = [0, 0];
      this.defStyle = ['drift', 'drift'];
      this.buf = {};
      this.contact = null;
      this.hitStop = 0;
      this.prompts = [];
      // play tempo: how the last ruck went (slow ball lets the defence compress; a won kick starts a counter)
      this.tempo = { team: -1, slow: false };
      this.counter = null;
      // physics runs at timeScale of real time; the match clock stays real-time
      this.timeScale = o.timeScale || 1;
      this.teamDefs = [o.teams && o.teams[0] || DEFAULT_TEAMS[0], o.teams && o.teams[1] || DEFAULT_TEAMS[1]];
      this.teams = this.teamDefs.map((t, i) => ({ name: t.short || t.name, fullName: t.name, score: 0, dir: i === 0 ? 1 : -1, tries: 0, drops: 0 }));
      const lineups = this.teamDefs.map((t) => buildLineup(t.players, t.lineup));
      this.stats = [0, 1].map(() => ({ tackles: 0, missed: 0, passes: 0, kicks: 0, turnovers: 0, possession: 0, breaks: 0, linebreaks: 0, penalties: 0, metres: 0, offloads: 0, conceded: 0, yellows: 0, territory: 0, drops: 0, dropAtt: 0, fifty22: 0, lineouts: 0, lineoutsWon: 0, lineoutSteals: 0, marks: 0, quickthrows: 0 }));
      this.players = [];
      for (let t = 0; t < 2; t++) {
        for (let s = 0; s < 7; s++) {
          this.players.push({
            id: t * 7 + s, team: t, slot: s, num: s + 1, x: 0, y: 0, vx: 0, vy: 0,
            tx: 0, ty: 0, sprint: false, down: 0, cooldown: 0, dive: 0, stamina: 1,
            ...ratingsFor(lineups[t][s], s), phase: 0, fx: 1, fy: 0, decT: 0, kickCharge: 0, step: 0, stepCd: 0, juke: 0, offloadT: 0,
            hdx: 0, hdy: 0, svx: 0, svy: 0, fend: 0, fendCd: 0, bind: null, calls: 0,
            off: 0, held: false, maxSt: 1, fat: 0, kickType: '', kickSide: 0, offside: 0,
            dropCharge: 0, dropSet: 0, dropArmed: false,
            st: { tries: 0, tackles: 0, missed: 0, breaks: 0, metres: 0, passes: 0, offloads: 0, turnovers: 0, kicks: 0, drops: 0 },
          });
        }
      }
      this.ball = {
        x: 60, y: 35, z: 0, vx: 0, vy: 0, vz: 0, state: 'dead', carrier: null, lastTeam: 0,
        target: null, kicked: false, noCatch: null, noCatchT: 0, rolled: new Set(), tx: 60, ty: 35, spin: 0,
        deadKick: false,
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
    // a knock-on: scrum to the other side. `wet` marks one the slippery ball caused (a dry-day catch that slipped through)
    // In open play the referee plays advantage when the other side can use the loose ball (see advantageOn / advUpdate)
    knockOn(team, x, y, cause, wet) {
      this.ev('popup', { text: 'KNOCK-ON!', team, wet: !!wet });
      this.ev('fumble', { x, y, team, wet: !!wet });
      this.ev('knockon', { x, y, team, cause, wet: !!wet });
      const a = this.adv;
      // a knock-on by the side already playing advantage: back to the first offence (their scrum either way)
      if (a) { this.advBack(); return; }
      if (cause !== 'lineout' && this.state === 'play' && this.advantageOn(team, x, y)) {
        this.playAdvantage(team, x, y, cause);
        return;
      }
      this.startRestart(1 - team, x, y, 'SCRUM');
    }

    // ---------- advantage ----------
    // After a knock-on the referee lets play run when the non-offending side is better placed to use the ball:
    // the ball rolls on loose, they may run onto it. Clean ball for a couple of seconds (or real ground, or a phase
    // through a ruck, a kick, a try) = advantage over and play on; nothing gained (the offenders get it back, it
    // dies, goes out, or nobody gathers it within ~3 s) = back for the scrum at the mark. game.adv is read by tests
    // and the presentation: {team (the side playing it), x, y, t, has}. Events: advantage, advantageover, advantageback.
    advantageOn(team, x, y) {
      if (!this.advOk || x < F.TRY_LO + 3 || x > F.TRY_HI - 3 || y < 3 || y > F.W - 3) return false;
      const near = (t) => { const q = this.nearest(this.teamPlayers(t), { x, y }, (p) => p.down <= 0 && !p.held); return q ? dist(q, { x, y }) : 99; };
      const nOpp = near(1 - team), nOwn = near(team);
      return nOpp < 7 && nOpp < nOwn + 1.5;
    }
    playAdvantage(team, x, y, cause) {
      const b = this.ball, d = this.dir(team), opp = 1 - team;
      this.contact = null;
      // knocked on: the ball goes forward out of the hands and runs loose
      Object.assign(b, {
        x, y, z: 0.4, vx: d * (1.5 + this.rand() * 2), vy: (this.rand() - 0.5) * 2.4, vz: 0.8,
        state: 'loose', carrier: null, target: null, kicked: false, kickType: '', penTouch: -1, drop: null, kickFrom: null, bounced: false, deadKick: false, lastTeam: team,
      });
      b.rolled = new Set(); b.noCatch = null; b.noCatchT = 0;
      this.tempo = { team: -1, slow: false };
      this.adv = { team: opp, x, y, t: 0, has: false, t0: 0, x0: 0, cause };
      this.ev('advantage', { team: opp, x, y, cause });
      this.ev('popup', { text: 'ADVANTAGE', team: opp });
    }
    // nothing gained: the referee brings it back for the scrum at the knock-on
    advBack() {
      const a = this.adv;
      if (!a) return;
      this.adv = null;
      this.ev('advantageback', { team: a.team, x: a.x, y: a.y });
      this.startRestart(a.team, a.x, a.y, 'SCRUM');
    }
    advOver() {
      const a = this.adv;
      if (!a) return;
      this.adv = null;
      this.ev('advantageover', { team: a.team });
      if (this.state === 'play') this.ev('popup', { text: 'ADVANTAGE OVER', team: a.team });
    }
    advUpdate(dt) {
      const a = this.adv, b = this.ball;
      if (!a || this.state !== 'play') return;
      a.t += dt;
      if (!a.has) {
        if (b.state === 'carried' && b.carrier.team === a.team) { a.has = true; a.t0 = a.t; a.x0 = b.carrier.x; }
        else if (a.t > 3.2) this.advBack();
        return;
      }
      const c = b.carrier;
      const gain = c && c.team === a.team ? (c.x - a.x0) * this.dir(a.team) : 0;
      if (a.t - a.t0 > 2.6 || gain > 10 || (b.state === 'air' && b.kicked && b.lastTeam === a.team)) this.advOver();
    }
    // how much harder the wet makes a handling task for this player (0 dry; bigger for poor hands)
    slick(p, k = 1) { return this.wetK * k * (1.45 - p.han / 100); }
    dir(team) { return this.teams[team].dir; }
    attackLine(team) { return this.dir(team) > 0 ? F.TRY_HI : F.TRY_LO; }
    ownLine(team) { return this.dir(team) > 0 ? F.TRY_LO : F.TRY_HI; }
    // players on the field (a sin-binned player is not)
    teamPlayers(team) { return this.players.filter((p) => p.team === team && !p.off); }
    isHuman(p) { return this.humanOn[p.team] && p === this.hc[p.team].controlled; }
    // a side steered by the CPU with the difficulty's handicaps (team 1 unless both sides are human)
    cpu(t) { return t === 1 && !this.versus; }
    // run fn(team, input) in each human side's context (this.controlled & co. then read that side)
    forHumans(fn) {
      for (let t = 0; t < 2; t++) {
        if (!this.humanOn[t]) continue;
        this.hT = t;
        try { fn(t, this.inp[t] || {}); } finally { this.hT = 0; }
      }
    }
    // per-team inputs for a call made with the live input (team 0's): the live pair, else the same object for both
    liveIns(inp) { return inp === this.inp[0] ? [this.inp[0], this.inp[1]] : [inp, inp]; }
    consumeT(t, ...keys) { const B = this.hc[t].buf; for (const k of keys) B[k] = 0; }
    // the length of the current period: two halves, then shorter golden-point periods
    periodLen() { return this.half <= 2 ? this.halfLength : Math.max(30, this.halfLength * 5 / 7); }
    // 0..1 lift for a team on a roll
    momK(team) { return clamp((this.momentum[team] - TUNE.momentum) / (1 - TUNE.momentum), 0, 1); }
    bump(team, amt) {
      if (team == null || team < 0) return;
      const m = this.momentum, was = m[team];
      m[team] = clamp(m[team] + amt, 0, 1);
      m[1 - team] = Math.max(0, m[1 - team] - amt * 0.6);
      if (was < 0.8 && m[team] >= 0.8) { this.ev('momentum', { team }); this.ev('popup', { text: 'MOMENTUM!', team }); }
    }
    // one-shot inputs survive a few frames, so a press slightly early still counts
    bufferInput(inp, dt) {
      const B = this.buf, out = Object.assign({}, inp);
      for (const k of BUF_KEYS) {
        if (inp[k]) B[k] = TUNE.buffer;
        else if (B[k] > 0) B[k] -= dt;
        if (B[k] > 0) out[k] = true;
      }
      return out;
    }
    consume(...keys) { for (const k of keys) this.buf[k] = 0; }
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
    // sevens: two 7-minute halves, then 5-minute golden-point periods
    gameMinutes() {
      if (this.half <= 2) return (this.half - 1) * 7 + Math.min(7, (this.clock / this.halfLength) * 7);
      return 14 + (this.half - 3) * 5 + Math.min(5, (this.clock / this.periodLen()) * 5);
    }

    place(p, x, y) { p.x = p.tx = x; p.y = p.ty = y; p.vx = p.vy = 0; p.down = 0; p.dive = 0; p.cooldown = 0; p.sprint = false; p.held = false; p.step = 0; }
    // the sin bin: the bench in front of the near stand
    benchSpot(p) { return { x: F.MID + (p.team === 0 ? -9 : 9) + (p.slot - 3) * 0.9, y: F.W + 3.4 }; }
    placeBenched() { for (const p of this.players) if (p.off) { const s = this.benchSpot(p); this.place(p, s.x, s.y); p.fx = 0; p.fy = -1; } }

    // ---------- restarts ----------
    startKickoff(k) {
      this.state = 'kickoff';
      this.stateT = 0;
      this.kickoffTeam = k;
      for (const h of this.hc) h.lastPossTeam = -1;
      this.adv = null;
      const dk = this.dir(k);
      for (const p of this.players) {
        p.offside = 0; p.kOff = false;
        if (p.team === k) {
          const x = p.slot === 3 ? F.MID - dk * 1.2 : F.MID - dk * (2 + Math.abs(p.slot - 3) * 0.7);
          this.place(p, x, SLOT_Y[p.slot]);
        } else {
          this.place(p, F.MID + dk * KO_DEPTH[p.slot], SLOT_Y[p.slot]);
        }
        p.fx = p.team === k ? dk : -dk; p.fy = 0;
      }
      this.placeBenched();
      this.contact = null;
      Object.assign(this.ball, { x: F.MID, y: 35, z: 0, vx: 0, vy: 0, vz: 0, state: 'dead', carrier: null, target: null, lastTeam: k, penTouch: -1, kickType: '', deadKick: false });
      for (let t = 0; t < 2; t++) if (this.humanOn[t]) this.setControlled(this.nearest(this.teamPlayers(t), this.ball));
      this.ev('whistle', { short: true });
      this.ev('kickoffset', { team: k });
    }

    doKickoff() {
      const k = this.kickoffTeam, dk = this.dir(k);
      const tx = F.MID + dk * (14 + this.rand() * 10), ty = 12 + this.rand() * 46;
      const b = this.ball, t = 2.7;
      Object.assign(b, { x: F.MID, y: 35, z: 0.2, state: 'air', kicked: true, target: null, lastTeam: k, carrier: null, tx, ty, kickType: 'kickoff', penTouch: -1, kickFrom: null, bounced: false, drop: null });
      b.vx = (tx - b.x) / t; b.vy = (ty - b.y) / t; b.vz = (G * t * t) / 2 / t;
      b.noCatch = null; b.noCatchT = 0; b.rolled = new Set();
      this.setDefStyle();
      this.state = 'play';
      this.stateT = 0;
      this.stats[k].kicks++;
      this.ev('kick', { x: b.x, y: b.y, team: k });
    }

    startRuck(c) {
      const d = this.dir(c.team);
      const x = clamp(c.x, F.TRY_LO + 1.5, F.TRY_HI - 1.5), y = clamp(c.y, 3, 67);
      if (this.adv) this.advOver(); // a phase through the tackle: they have had their advantage
      this.state = 'ruck';
      this.stateT = 0;
      const b = this.ball;
      Object.assign(b, { x, y, z: 0, vx: 0, vy: 0, vz: 0, state: 'dead', carrier: null, target: null, lastTeam: c.team });
      // the offside gate at the tackle: everyone must win their own side of the ball. A defender caught
      // on the wrong side, or an attacker past the tail of the ruck, may not make a play on the ball for
      // a beat and must retire behind it (in the tackle itself, within arm's reach, the contest is fair)
      for (const p of this.players) {
        if (p.off || p === c || p.down > 0 || p.held || p.offside > 0 || Math.hypot(p.x - x, p.y - y) < 1.4) continue;
        if (p.team === c.team) {
          if ((p.x - x) * d > 0.5) { p.offside = TUNE.offBeat; this.ev('offside', { team: p.team, id: p.id, name: p.name, x: p.x, y: p.y, kind: 'tail' }); }
        } else if ((p.x - x) * d < -0.4) { p.offside = TUNE.offBeat; this.ev('offside', { team: p.team, id: p.id, name: p.name, x: p.x, y: p.y, kind: 'gate' }); }
      }
      const sh = this.nearest(this.teamPlayers(c.team), { x: x - d, y }, (p) => p !== c && p.down <= 0 && p.offside <= 0) || this.nearest(this.teamPlayers(c.team), { x: x - d, y }, (p) => p !== c && p.down <= 0);
      for (const p of this.players) p.held = false;
      this.contact = null;
      // breakdown contest: the defence may jackal (one player over the ball) or counter-ruck (two drive over it);
      // the attack may secure it (an extra body) or play quick ball. Human choices come from input in the first moments.
      this.ruck = { x, y, team: c.team, tackled: c, sh: sh || c, def: null, att: null, jackal: null, window: 0.9 };
      // after the hooter a tackle is not a stoppage: the ball is still live, play goes on until it is dead
      for (let t = 0; t < 2; t++) {
        if (!this.humanOn[t]) continue;
        if (c.team === t) this.setControlled(this.ruck.sh);
        else this.setControlled(this.nearest(this.teamPlayers(t), b, (p) => p.down <= 0) || this.hc[t].controlled);
      }
      this.aiBreakdown();
    }

    // the opponents (and both sides in autopilot) pick a breakdown option when the ruck forms
    aiBreakdown() {
      const r = this.ruck;
      const defTeam = 1 - r.team, defHuman = this.humanOn[defTeam], attHuman = this.humanOn[r.team];
      const near = (team, rad) => this.players.filter((p) => p.team === team && !p.off && p.down <= 0 && p !== r.tackled && dist(p, r) < rad).length;
      if (!defHuman) {
        const jk = this.cpu(defTeam) ? this.diff.jackal : 0.12;
        // an isolated carrier (no support in close) invites the counter-ruck
        const iso = near(r.team, 4) <= 1;
        const u = this.rand();
        // arrivals must use the gate: behind the ball, inside the tackle's width
        const cands = this.teamPlayers(defTeam).filter((p) => p.down <= 0 && p.offside <= 0 && p !== r.tackled);
        const byDist = (a, b) => dist(a, r) - dist(b, r);
        const through = cands.filter((p) => Math.abs(p.y - r.y) <= TUNE.gate + 0.6).sort(byDist)[0] || null;
        if (through && dist(through, r) < 3 && u < jk) { r.def = 'jackal'; r.jackal = through; }
        else {
          // nobody home through the gate: a defender arriving from the side is offside at the ruck.
          // At the ruck penalty cadence the whistle goes; otherwise he may not make a play for a beat
          // and the defensive shape has to come from somewhere else
          const side = !through && (cands.filter((p) => Math.abs(p.y - r.y) > TUNE.gate + 0.6).sort(byDist)[0] || null);
          if (side && dist(side, r) < 2.6 && u < jk + 0.08) {
            if (this.rand() < 0.3) { this.concede(defTeam, 'NOT THROUGH THE GATE', r.x, r.y, side); return; }
            side.offside = TUNE.offBeat;
            this.ev('offside', { team: side.team, id: side.id, name: side.name, x: side.x, y: side.y, kind: 'gate' });
          } else if (near(defTeam, 4) >= 2 && u < jk + 0.06 + (iso ? 0.08 : 0)) r.def = 'counter';
        }
      }
      if (!attHuman) {
        const threat = near(defTeam, 3.5) > near(r.team, 3.5);
        r.att = threat && this.rand() < 0.35 ? 'secure' : null;
      }
      if (r.def === 'jackal' && r.jackal) this.ev('jackal', { team: defTeam, name: r.jackal.name });
    }

    // a human breakdown choice (E jackal / F counter-ruck in defence; F secure / SPACE quick ball in attack)
    humanBreakdown(inp) {
      const r = this.ruck;
      const T = this.hT;
      if (this.autopilot || this.stateT > r.window) return;
      if (r.team !== T && !r.def) {
        if (inp.sidestep) {
          const c = this.controlled && dist(this.controlled, r) < 3.6 && this.controlled.down <= 0 ? this.controlled : this.nearest(this.teamPlayers(T), r, (p) => p.down <= 0);
          if (c && dist(c, r) < 4.2) {
            // the gate: arriving from the side is a penalty in a real match — here the attempt is refused
            if (Math.abs(c.y - r.y) > TUNE.gate + 0.5 || c.offside > 0) this.ev('popup', { text: 'NOT THROUGH THE GATE', team: T });
            else { r.def = 'jackal'; r.jackal = c; c.tx = r.x; c.ty = r.y; this.ev('jackal', { team: T, name: c.name }); this.ev('popup', { text: 'JACKAL!', team: T }); }
          }
          else this.ev('popup', { text: 'TOO FAR TO JACKAL', team: T });
          this.consume('sidestep');
        } else if (inp.fend) {
          r.def = 'counter'; this.ev('popup', { text: 'COUNTER-RUCK!', team: T }); this.ev('counter', { team: T });
          this.consume('fend');
        }
      } else if (r.team === T && !r.att) {
        if (inp.fend) { r.att = 'secure'; this.ev('popup', { text: 'BALL SECURED', team: T }); this.consume('fend'); }
        else if (inp.passSmart && this.stateT > 0.12) { r.att = 'quick'; this.ev('popup', { text: 'QUICK BALL!', team: T }); this.consume('passSmart'); }
      }
    }

    startRestart(team, x, y, kind, info) {
      // advantage being played: a restart to the side playing it once they have had the ball (or a penalty to them) stands;
      // anything else (they lost it, it went dead before they could use it) goes back to the scrum at the knock-on
      if (this.adv) {
        const a = this.adv;
        this.adv = null;
        if (team === a.team && (a.has || kind === 'PENALTY')) this.ev('advantageover', { team: a.team });
        else { this.ev('advantageback', { team: a.team, x: a.x, y: a.y }); team = a.team; x = a.x; y = a.y; kind = 'SCRUM'; info = undefined; }
      }
      // after the hooter the half ends at the next dead ball — except a penalty, which must still be taken
      // (and the lineout from a penalty kicked to touch is still thrown in)
      if (this.timeUp && kind !== 'PENALTY' && !(info && info.penTouch)) { this.endHalf(); return; }
      // the goal-line drop-out is taken from the try line itself (1 m in), every other restart at least 5 m out
      const gl = kind === 'GOAL-LINE DROP-OUT';
      x = gl ? clamp(x, F.TRY_LO + 1, F.TRY_HI - 1) : clamp(x, F.TRY_LO + 5, F.TRY_HI - 5);
      y = clamp(y, 4, 66);
      this.state = 'restart';
      this.stateT = 0;
      Object.assign(this.ball, { x, y, z: 0, vx: 0, vy: 0, vz: 0, state: 'dead', carrier: null, target: null, lastTeam: team, penTouch: -1, kickType: '', deadKick: false });
      const d = this.dir(team);
      this.contact = null;
      for (const p of this.players) { p.down = 0; p.dive = 0; p.bind = null; p.held = false; p.step = 0; p.offside = 0; p.kOff = false; }
      // scrums and lineouts: the three forwards of each side form up at the mark
      const packs = [[], []];
      if (kind === 'SCRUM') for (let t = 0; t < 2; t++) packs[t] = this.teamPlayers(t).filter((p) => p.slot >= 2 && p.slot <= 4);
      else if (kind === 'LINEOUT') {
        // sevens: any three can make up a lineout. The forwards take it when they are anywhere near; a forward
        // stranded on the far side of the field is replaced by whoever is closer, so nobody has to be magicked
        // 40 m across to the mark (the throwing side's man nearest the touch mark is kept back to throw)
        const touch = { x, y: y < 35 ? 0 : F.W };
        for (let t = 0; t < 2; t++) {
          let pool = this.teamPlayers(t);
          if (t === team) { const th = this.nearest(pool, touch); pool = pool.filter((p) => p !== th); }
          const cost = (p) => dist(p, { x, y }) - (p.slot >= 2 && p.slot <= 4 ? 14 : 0);
          packs[t] = pool.sort((a, b) => cost(a) - cost(b)).slice(0, 3)
            .sort((a, b) => Math.abs(a.y - touch.y) - Math.abs(b.y - touch.y)); // front to back, so nobody crosses
        }
      }
      for (const p of packs[0].concat(packs[1])) p.bind = kind === 'SCRUM' ? 'scrum' : 'lineout';
      let rec;
      if (kind === 'LINEOUT') rec = packs[team][1] || packs[team][0];
      // the 22 drop-out is a drop kick: the best boot on the park takes it
      if ((kind === '22 DROP-OUT' || kind === 'GOAL-LINE DROP-OUT') && !rec) rec = this.teamPlayers(team).reduce((a, c) => (c.kic > a.kic ? c : a), this.teamPlayers(team)[0] || null);
      if (!rec) rec = this.nearest(this.teamPlayers(team), { x, y }, (p) => !p.bind);
      this.restart = { team, x, y, kind, rec, packs, gap: kind === 'PENALTY' ? 10 : kind === 'SCRUM' ? 5 : 6, choice: null, lo: null, thrower: null };
      // the lineout throw is taken from touch by the back nearest the mark
      if (kind === 'LINEOUT' && packs[team].length) this.restart.thrower = this.nearest(this.teamPlayers(team), { x, y: y < 35 ? 0 : F.W }, (p) => !p.bind);
      // a kick into touch: before the lineout forms, a small window for a quick throw-in — the nearest
      // man to the ball at the touchline can sling it straight back in (a carry into touch gets none)
      if (kind === 'LINEOUT' && info && info.fromKick) {
        const qt = this.nearest(this.teamPlayers(team), { x, y }, (p) => p.down <= 0);
        this.restart.quick = { t: TUNE.quickThrow, thrower: qt, decided: false, aiTake: false, done: false };
      }
      for (let t = 0; t < 2; t++) if (this.humanOn[t]) this.setControlled(team === t ? rec : this.nearest(this.teamPlayers(t), { x, y }, (p) => !p.bind));
      this.ev('whistle', { short: true });
      if (kind !== 'PENALTY') this.ev('popup', { text: kind, team });
    }

    // a penalty against `team` (the offenders); repeated offences bring a warning, then a yellow card
    concede(team, reason, x, y, culprit) {
      const to = 1 - team;
      this.stats[to].penalties++; this.stats[team].conceded++;
      this.pens[team]++;
      this.bump(to, 0.12);
      this.ev('penalty', { team: to, reason });
      this.startRestart(to, x, y, 'PENALTY');
      this.ev('popup', { text: `PENALTY — ${reason}`, team: to });
      if (this.pens[team] >= 4 && this.warned[team]) this.yellow(team, culprit);
      else if (this.pens[team] >= 3 && !this.warned[team]) {
        this.warned[team] = true;
        this.ev('warning', { team });
        this.ev('popup', { text: 'FINAL WARNING', team });
      }
    }

    // yellow card: the offender spends 2 minutes of sevens time (2/7 of a half) in the sin bin
    yellow(team, culprit) {
      const onField = this.teamPlayers(team);
      if (onField.length <= 5) return;
      let p = culprit && !culprit.off && culprit.team === team ? culprit : null;
      if (!p) p = this.nearest(onField, this.ball);
      if (!p) return;
      if (this.hc[p.team].controlled === p) this.hc[p.team].controlled = null;
      p.off = this.halfLength * 2 / 7;
      p.held = false; p.down = 0; p.bind = null;
      this.cards[team]++; this.stats[team].yellows++;
      this.pens[team] = 2;
      const s = this.benchSpot(p); this.place(p, s.x, s.y);
      this.ev('yellow', { team, name: p.name, id: p.id });
      this.ev('popup', { text: `YELLOW CARD — ${String(p.name).split(' ').slice(-1)[0].toUpperCase()}`, team: 1 - team });
      if (this.humanOn[team]) this.setControlled(this.nearest(this.teamPlayers(team), this.ball));
    }

    endHalf() {
      this.adv = null;
      this.ball.state = 'dead';
      this.ball.carrier = null;
      this.contact = null;
      for (const p of this.players) p.held = false;
      const level = this.teams[0].score === this.teams[1].score;
      if (this.half === 1 || (this.half >= 2 && this.knockout && level)) {
        this.state = 'halftime'; this.ev('whistle', { long: true });
        if (this.half === 1) this.ev('popup', { text: 'HALF TIME' });
        else { this.ev('popup', { text: 'LEVEL — GOLDEN POINT', big: true }); this.ev('golden'); }
      } else { this.state = 'fulltime'; this.ev('whistle', { long: true }); this.ev('fulltime'); }
      this.stateT = 0;
    }

    // a fresh period: clock, ends, a breather for the legs, discipline slate wiped at half time
    newPeriod() {
      this.clock = 0;
      this.timeUp = false;
      for (const t of this.teams) t.dir *= -1;
      for (const p of this.players) { p.fat *= 0.75; p.maxSt = 1 - TUNE.fatCap * p.fat; p.stamina = p.maxSt; }
    }
    startSecondHalf() {
      this.half = 2;
      this.newPeriod();
      this.pens = [0, 0]; this.warned = [false, false];
      this.startKickoff(1 - this.firstKicker);
    }
    // knockouts level after 14 minutes: 5-minute periods, the first score wins
    startExtraTime() {
      this.half++;
      this.golden = true;
      this.newPeriod();
      this.startKickoff(this.rand() < 0.5 ? 0 : 1);
      this.ev('popup', { text: 'GOLDEN POINT — NEXT SCORE WINS', big: false });
    }

    scoreTry(c) {
      const t = this.teams[c.team];
      t.score += 5; t.tries++;
      this.adv = null;
      this.state = 'try';
      this.stateT = 0;
      this.tryInfo = { team: c.team, x: c.x, y: clamp(c.y, 1, 69), scorer: c };
      Object.assign(this.ball, { x: c.x + this.dir(c.team) * 0.6, y: c.y, z: 0, vx: 0, vy: 0, vz: 0, state: 'dead', carrier: null });
      this.contact = null;
      for (const p of this.players) p.held = false;
      c.down = 1.2; c.st.tries++;
      this.bump(c.team, 0.35);
      this.ev('try', { team: c.team, x: c.x, y: c.y, name: c.name, golden: this.golden });
      this.ev('popup', { text: this.golden ? 'GOLDEN POINT!' : 'TRY!', team: c.team, big: true });
    }

    startConversion() {
      const { team, y } = this.tryInfo, d = this.dir(team), line = this.attackLine(team);
      const ky = clamp(y, 4, 66);
      const kx = line - d * (12 + Math.abs(ky - 35) * 0.12);
      const dx = Math.abs(line - kx);
      const ang = Math.abs(Math.atan2(ky - 32.2, dx) - Math.atan2(ky - 37.8, dx));
      const kicker = this.teamPlayers(team).reduce((a, b) => (b.kic > a.kic ? b : a));
      const zone = clamp((ang / 0.37) * 0.24 * (0.7 + kicker.kic / 200) * (1 - 0.15 * this.wetK), 0.05, 0.32);
      this.state = 'conversion';
      this.stateT = 0;
      // sevens conversions are drop kicks (style: 'drop'): no tee, the kicker drops it onto his boot
      this.conv = { team, x: kx, y: ky, zone, marker: 0, phase: 'aim', result: null, human: this.humanOn[team], ft: 0, sx: kx, sy: ky, gx: line, gy: 35, style: 'drop' };
      this.conv.kicker = kicker;
      for (const p of this.players) {
        if (p === kicker) this.place(p, kx - d * 1.2, ky);
        else if (p.team === team) this.place(p, kx - d * (6 + this.rand() * 6), 10 + p.slot * 8 + this.rand() * 3);
        else this.place(p, line + d * (1.5 + this.rand() * 3), 24 + p.slot * 3.6);
        p.fx = p.team === team ? d : -d; p.fy = 0;
      }
      this.placeBenched();
      Object.assign(this.ball, { x: kx, y: ky, z: 0.3, state: 'dead', carrier: null });
    }

    afterConversion() {
      if (this.timeUp) { this.endHalf(); return; }
      // sevens law: the team that scored kicks off
      this.startKickoff(this.tryInfo.team);
    }

    // ---------- control ----------
    setControlled(p) {
      if (p && this.humanOn[p.team]) this.hc[p.team].controlled = p;
    }

    updateControl(inp, dt = 1 / 120) {
      if (this.autopilot) return;
      const b = this.ball, T = this.hT, O = 1 - T;
      if (b.carrier && b.carrier.team === T) { this.controlled = b.carrier; return; }
      if (b.state === 'air' && b.target && b.target.team === T) { this.controlled = b.target; return; }
      const mine = this.teamPlayers(T).filter((p) => p.down <= 0);
      const poss = this.possessionTeam();
      const ref = b.state === 'air' && b.kicked ? { x: b.tx, y: b.ty } : b;
      if (poss !== this.lastPossTeam) {
        this.lastPossTeam = poss;
        if (poss === O || b.state !== 'carried') this.controlled = this.nearest(mine, ref) || this.controlled;
      }
      this.switchTo = this.switchCandidate(mine, ref);
      if (inp.switch && this.state === 'play' || inp.switch && poss === O) {
        const next = this.switchTo;
        if (next) { this.controlled = next; this.ev('switch'); this.consume('passSmart'); this.switchTo = this.switchCandidate(mine, ref); }
      }
      const c = this.controlled;
      if (!c || c.down > 1.0 || c.off) { this.controlled = this.nearest(mine, ref) || c; return; }
      // assist: when the opponents pass, hand control to the defender best placed for the catcher
      if (this.assist && b.state === 'air' && !b.kicked && b.target && b.target.team === O && this.state === 'play' && this.autoSwitchFor !== b.target) {
        this.autoSwitchFor = b.target;
        const tgt = { x: b.tx, y: b.ty }, best = this.switchCandidate(mine, tgt, true);
        if (best && best !== c && dist(c, tgt) > 9 && dist(best, tgt) < dist(c, tgt) - 4) { this.controlled = best; this.ev('switch', { auto: true }); }
      }
      // auto-switch when clearly out of the play
      const best = this.nearest(mine, ref);
      if (best && best !== c && dist(c, ref) > 16 && dist(best, ref) < dist(c, ref) - 8) {
        this.switchT += dt;
        if (this.switchT > 0.6) { this.controlled = best; this.switchT = 0; }
      } else this.switchT = 0;
    }

    // the defender a switch would pick: quickest to the ball, goal-side defenders preferred over chasers from behind
    switchCandidate(mine, ref, includeCurrent) {
      const b = this.ball, c = b.carrier;
      const cv = c ? { x: c.svx, y: c.svy } : { x: 0, y: 0 };
      const dAtt = c ? this.dir(c.team) : 0;
      let best = null, bs = 1e9;
      for (const p of mine) {
        if (p === this.controlled && !includeCurrent) continue;
        let s;
        if (c && c.team !== this.hT) {
          s = this.intercept(p, c, cv, SPRINT_SPEED * p.spd).t;
          if ((p.x - c.x) * dAtt < -0.5) s += 0.7; // behind the carrier: a chase, not a tackle
        } else s = dist(p, ref) / SPRINT_SPEED;
        if (s < bs) { bs = s; best = p; }
      }
      return best;
    }

    // ---------- main update ----------
    update(realDt, inp = {}, inp1 = {}) {
      const dt = realDt * this.timeScale;
      let in1 = {};
      if (this.humanOn[1]) { this.hT = 1; in1 = this.bufferInput(inp1 || {}, dt); this.hT = 0; }
      inp = this.bufferInput(inp, dt);
      this.inp = [inp, in1];
      // hit-stop: the world holds its breath for a few frames on a big impact (inputs stay buffered)
      if (this.hitStop > 0) { this.hitStop -= realDt; return; }
      this.time += dt;
      this.stateT += dt;
      const s = this.state;
      if (s === 'kickoff' || s === 'play' || s === 'ruck' || s === 'restart') {
        this.clock += realDt;
        if (!this.timeUp && this.clock >= this.periodLen()) { this.timeUp = true; this.ev('siren'); this.ev('popup', { text: 'TIME UP – NEXT STOPPAGE' }); }
        // sin bin: the clock runs down the suspension
        for (const p of this.players) {
          if (p.off > 0 && (p.off -= realDt) <= 0) {
            p.off = 0; // he jogs back on from the bench (no jump to the touchline)
            this.ev('return', { team: p.team, name: p.name }); this.ev('popup', { text: `${String(p.name).split(' ').slice(-1)[0].toUpperCase()} IS BACK ON`, team: p.team });
          }
        }
        for (let t = 0; t < 2; t++) this.momentum[t] = Math.max(0, this.momentum[t] - realDt * 0.01);
        const bx = this.ball.x;
        for (let t = 0; t < 2; t++) if ((bx - F.MID) * this.dir(t) > 0) this.stats[t].territory += realDt;
      }
      if (this.passRead) this.passRead.t -= dt;
      if (this.counter && (this.counter.t -= dt) <= 0) this.counter = null;
      for (const p of this.players) { if (p.cooldown > 0) p.cooldown -= dt; if (p.stepCd > 0) p.stepCd -= dt; if (p.juke > 0) p.juke -= dt; if (p.fend > 0) p.fend -= dt; if (p.fendCd > 0) p.fendCd -= dt; if (p.passAnim > 0) p.passAnim -= dt; if (p.kickAnim > 0) p.kickAnim -= dt; if (p.fromRuck > 0) p.fromRuck -= dt; if (p.calls > 0) p.calls -= dt; if (p.offside > 0) p.offside -= dt; }

      if (s === 'kickoff') {
        this.idleTargets();
        this.moveAll(dt, this.liveIns(inp), true);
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
        if (this.stateT > 2.4) {
          // golden point: the try wins it, no conversion
          if (this.golden) { this.state = 'fulltime'; this.stateT = 0; this.ev('whistle', { long: true }); this.ev('fulltime'); }
          else this.startConversion();
        }
      } else if (s === 'dropgoal') {
        // the ball sails on over the dead-ball area while the scorers celebrate; the team that scored kicks off
        this.idleTargets(0.15);
        const di = this.dropInfo, sc = di.kicker;
        for (const p of this.teamPlayers(di.team)) if (p !== sc && this.stateT > 0.5 && dist(p, sc) < 25) { p.tx = sc.x - this.dir(di.team) * 1.5 + (p.slot - 3) * 0.7; p.ty = sc.y + (p.slot - 3) * 0.9; p.sprint = false; }
        this.moveAll(dt, {}, false);
        this.deadBallFly(dt);
        if (this.stateT > 2.6) {
          if (this.golden) { this.state = 'fulltime'; this.stateT = 0; this.ev('whistle', { long: true }); this.ev('fulltime'); }
          else if (this.timeUp) this.endHalf();
          else this.startKickoff(di.team);
        }
      } else if (s === 'conversion') {
        this.convUpdate(dt, inp);
      } else if (s === 'halftime') {
        if (this.stateT > 2.5 && (inp.confirm || in1.confirm || this.autopilot || this.stateT > 10)) { if (this.half === 1) this.startSecondHalf(); else this.startExtraTime(); }
      }
      this.forHumans(() => this.updatePrompts());
    }

    playUpdate(dt, inp) {
      const poss = this.possessionTeam();
      this.stats[poss].possession += dt;
      this.forHumans((t, i) => this.updateControl(i, dt));
      this.aiTargets(dt);
      this.forHumans((t, i) => { if (this.state === 'play') this.humanActions(dt, i); });
      if (this.state !== 'play') return;
      const mc = this.ball.carrier, mx0 = mc ? mc.x : 0;
      this.slipped = null;
      this.moveAll(dt, this.liveIns(inp), false);
      if (this.slipped && this.ball.carrier === this.slipped && !this.contact) { this.startRuck(this.slipped); return; }
      if (mc && this.ball.carrier === mc && !this.contact) {
        const gain = (mc.x - mx0) * this.dir(mc.team); mc.st.metres += gain; this.stats[mc.team].metres += gain;
        if (gain > 0) this.bump(mc.team, gain * 0.0012);
      }
      if (this.contact) { this.contactUpdate(dt, inp); if (this.state !== 'play') return; }
      this.updateBall(dt);
      if (this.state !== 'play') return;
      this.advUpdate(dt);
      if (this.state !== 'play') return;
      this.kickOnside();
      this.aiDiveTackle(dt);
      this.checkTackles();
      if (this.state !== 'play') return;
      this.checkLineBreak();
      this.checkBounds();
      if (this.state !== 'play') return;
      this.aiCarrier(dt);
      if (this.clock > this.periodLen() + 40 && this.timeUp) this.endHalf();
    }

    // what the human can do right now (the renderer shows these as button prompts over the player)
    updatePrompts() {
      const out = this.prompts; out.length = 0;
      const h = this.controlled;
      if (this.autopilot || !h || h.off) return;
      const b = this.ball, s = this.state;
      if (s === 'play') {
        if (b.carrier === h) {
          if (this.contact && this.contact.c === h) { if (this.contact.t < this.contact.offT) out.push('offload'); out.push('drive'); return; }
          if (h.kickCharge > 0) { out.push(h.kickType === 'cross' ? 'crossSet' : 'cross'); return; }
          const opp = this.nearest(this.teamPlayers(1 - h.team), h, (o) => o.down <= 0);
          const nd = opp ? dist(opp, h) : 99;
          if (nd < 5.5) { if (h.stepCd <= 0) out.push('step'); if (h.fendCd <= 0) out.push('fend'); }
          if (this.pickReceiver(h, 0, 'human')) out.push('pass');
          if (nd > 4 || out.length < 2) out.push('kick');
        } else if (b.carrier && b.carrier.team !== h.team) {
          if (dist(h, b.carrier) < 4.5) out.push('dive');
          out.push('switch');
        } else if (b.state === 'loose' || (b.state === 'air' && b.kicked)) out.push('switch');
      } else if (s === 'ruck' && this.ruck && this.stateT < this.ruck.window) {
        if (this.ruck.team !== this.hT && !this.ruck.def) out.push('jackal', 'counter');
        else if (this.ruck.team === this.hT && !this.ruck.att) out.push('quick', 'secure');
      } else if (s === 'restart' && this.restart) {
        if (this.restart.kind === 'PENALTY' && this.restart.team === this.hT && !this.restart.choice) out.push('tap', 'touch');
        else if (this.restart.team === this.hT && this.quickWindow(this.restart)) out.push('pass');
      } else if (s === 'conversion' && this.conv && this.conv.human && this.conv.phase === 'aim') out.push('strike');
    }

    // ---------- AI targets ----------
    idleTargets(slow = 1) {
      for (const p of this.players) { p.tx = p.x + p.vx * 0.3 * slow; p.ty = p.y + p.vy * 0.3 * slow; p.sprint = false; }
    }

    // attacking shape around the ball: a blind-side winger holding width, an inside support runner on the carrier's
    // shoulder (the offload option), a flat decoy runner, then the open-side line spreading to the touchline with depth.
    // On a clean break the shape collapses into support lines on the carrier's shoulders; a won kick (counter) fans
    // the runners wider and deeper. The best-placed runner calls for the ball (p.calls) and passers favour him.
    supportTargets(team, c, exclude) {
      // c: {x,y} reference (ball carrier or receiver point)
      const d = this.dir(team);
      const mates = this.teamPlayers(team).filter((p) => p !== c && !exclude.has(p) && p.down <= 0 && !p.held);
      if (!mates.length) return mates;
      const open = c.y < 35 ? 1 : -1;               // the side with more pitch
      const blindW = open > 0 ? c.y : F.W - c.y;    // metres to the blind-side touchline
      const edge = open > 0 ? F.W - 4 : 4;
      const set = (p, x, y) => {
        p.tx = clamp(x, F.TRY_LO + 0.5, F.TRY_HI - 0.5);
        p.ty = clamp(y, 2.5, 67.5);
        const behind = (c.x - p.x) * d;
        p.sprint = dist(p, { x: p.tx, y: p.ty }) > 6 || behind < 1.5;
      };
      // clean line break: two runners stay in depth on the carrier's inside and outside shoulder at angles
      // that keep them in the play (the offload and the wide pass), the rest trail in toward the posts
      if (c.lbDone) {
        mates.sort((a, b) => dist(a, c) - dist(b, c));
        if (mates[0]) set(mates[0], c.x - d * 3.0, c.y - open * 3.2);
        if (mates[1]) set(mates[1], c.x - d * 5.0, c.y + open * 6.5);
        for (let k = 2; k < mates.length; k++) set(mates[k], c.x - d * (8 + (k - 2) * 2.5), 35 + (c.y - 35) * 0.3 + (k % 2 ? 3 : -3));
        for (const p of mates) p.sprint = true;
        return mates;
      }
      // counter-attack off a won kick: spread wider and run onto the ball from depth
      const ctr = this.counter && this.counter.team === team && this.counter.t > 0;
      // order from the blind touchline across to the open one
      mates.sort((a, b) => (a.y - b.y) * open);
      const n = mates.length;
      let i = 0;
      // blind-side width when there is real space there
      if (blindW > 16 && n >= 5) { set(mates[0], c.x - d * 6, c.y - open * Math.min(blindW - 5, 14)); i = 1; }
      // inside support runner: the offload option, tight on the carrier's inside shoulder
      if (i < n) { set(mates[i], c.x - d * (ctr ? 3.0 : 2.3), c.y - open * 2.4); i++; }
      // decoy: a flat hard line just outside the carrier, then the rest spread wider and deeper
      const rest = n - i;
      const span = Math.max(8, Math.abs(edge - c.y) - 2);
      const gap = ctr ? clamp(span / Math.max(1, rest), 7, 12) : clamp(span / Math.max(1, rest), 5.5, 10.5);
      for (let k = 0; k < rest; k++) {
        const p = mates[i + k];
        const decoy = k === 0 && rest >= 3;
        const depth = decoy ? 1.4 : (ctr ? 4.0 : 2.6) + k * 1.15;
        set(p, c.x - d * depth, c.y + open * (decoy ? 4.6 : 4.6 + gap * k));
        if (decoy) p.sprint = true;
      }
      // the runner with the most grass calls for the ball (passers favour him; the renderer can show it)
      let caller = null, cs = -1e9;
      for (const p of mates) {
        const o = this.nearest(this.teamPlayers(1 - team), p, (q) => q.down <= 0);
        const sc = (o ? dist(o, p) : 30) + (Math.abs(p.y - c.y) > 8 ? 2 : 0);
        if (sc > cs) { cs = sc; caller = p; }
      }
      if (caller) caller.calls = 0.9;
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
      const hd = this.hc[defTeam], human = this.humanOn[defTeam] && hd.controlled && !hd.humanIdle ? hd.controlled : null;
      const cand = defs.filter((p) => p !== human);
      const mult = this.cpu(defTeam) ? this.diff.spd : 1;
      // slow ball from the last ruck: the defence smells it, rushes up and compresses
      const slowBall = this.tempo && this.tempo.team === attTeam && this.tempo.slow;
      // rank chasers by how fast they can reach the carrier
      const eta = new Map(cand.map((p) => [p, this.intercept(p, c, cv, SPRINT_SPEED * p.spd * mult).t + (((p.x - c.x) * d < 0) ? 0.6 : 0)]));
      cand.sort((a, b) => eta.get(a) - eta.get(b));
      const rushers = [];
      if (cand[0]) rushers.push(cand[0]);
      if (cand[1] && dist(cand[1], c) < 10 && !(human && dist(human, c) < 4)) rushers.push(cand[1]);
      if (slowBall && cand[2] && dist(cand[2], c) < 7) rushers.push(cand[2]); // an extra man over the ball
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
      // cover: on a clean break the deepest marker tracks the carrier's run line instead of holding a static spot
      const toLine = Math.abs(this.attackLine(attTeam) - c.x);
      const brk = c.lbDone === true;
      if (markers.length > 1 && (brk || toLine > 18)) {
        let spot;
        if (brk) {
          const post = 35 + (c.y - 35) * 0.35; // the run bends toward the posts
          spot = { x: c.x + cv.x * 1.1 + d * 1.5, y: c.y + cv.y * 1.1 + (post - c.y) * 0.3 };
        } else spot = { x: c.x + d * Math.min(14, toLine - 4), y: c.y * 0.6 + 35 * 0.4 };
        const sw = this.nearest(markers, spot);
        sw.tx = clamp(spot.x, -2, F.L + 2); sw.ty = clamp(spot.y, 0, F.W);
        sw.sprint = true;
        markers = markers.filter((p) => p !== sw);
      }
      const atts = this.teamPlayers(attTeam).filter((p) => p !== c && p !== this.ball.carrier && p.down <= 0);
      atts.sort((a, b) => a.y - b.y);
      const ms = markers.slice().sort((a, b) => a.y - b.y);
      // drift: hold a line and slide out with the ball, showing the attack the touchline;
      // blitz: rush up flat and fast on your man to smother the play before it gets wide
      const blitz = this.defStyle[defTeam] === 'blitz';
      const ls = (this.cpu(defTeam) ? this.diff.lineSpeed : 1) * (blitz ? 1.9 : 1) * (slowBall ? 1.35 : 1) * TUNE.lineStep;
      // overlap: more attackers than defenders out wide — slide, don't rush, keep the last man home
      const overlap = atts.length > ms.length;
      const widest = atts.length && Math.abs(atts[atts.length - 1].y - c.y) >= Math.abs(atts[0].y - c.y) ? atts[atts.length - 1] : atts[0];
      ms.forEach((m, i) => {
        const a = atts[Math.min(atts.length - 1, Math.round((i * (atts.length - 1)) / Math.max(1, ms.length - 1)))] || c;
        // hold a line just goal-side of the carrier, drifting toward the ball the closer the carrier gets
        const lineX = c.x + d * (blitz ? 1.8 : 2.5);
        let tx = a.x + d * (blitz ? 1.9 : 3.2);
        if ((tx - lineX) * d < 0) tx = lineX;
        // line speed: once set goal-side, step up to meet the attack instead of backpedalling
        const ahead = (m.x - c.x) * d;
        if (ahead > 2 && (tx - m.x) * d > 0) tx = m.x - d * Math.min(ls, (ahead - 2) * 0.5);
        const lat = Math.abs(a.y - c.y);
        const pull = blitz ? 0.1 : clamp(0.32 - lat / 40, 0.08, 0.32);
        // a decoy running a hard flat line holds his marker: no drifting off a man at full tilt
        const hold = !blitz && a.sprint && lat > 3 ? 0.45 : 1;
        m.tx = tx;
        if (overlap && a === widest && ms.length > 1) m.tx -= d * 2.0; // the last man slides and stays home
        // drift shades the attacker's outside shoulder
        const out = Math.sign(a.y - c.y) || 0;
        m.ty = a.y + (c.y - a.y) * pull * hold + (blitz ? -out * 0.4 : out * 0.7 * (overlap ? 1.6 : 1));
        const offside = (m.x - c.x) * d < 0; // on the wrong side of the ball
        m.sprint = offside || dist(m, { x: m.tx, y: m.ty }) > 6 || (blitz && ahead > 3 && dist(m, c) < 16);
      });
    }

    // each phase the defence chooses how to defend: drift (default) or a blitz, more likely near their own line
    setDefStyle() {
      for (let t = 0; t < 2; t++) {
        const toOwn = Math.abs(this.ball.x - this.ownLine(t));
        let p = this.cpu(t) ? this.diff.blitz : 0.25;
        if (toOwn < 25) p += 0.2;
        const was = this.defStyle[t];
        this.defStyle[t] = this.rand() < p ? 'blitz' : 'drift';
        if (this.defStyle[t] === 'blitz' && was !== 'blitz' && this.possessionTeam() !== t) this.ev('blitz', { team: t });
      }
    }

    // players caught offside are out of the play for a beat: they turn and retire behind the ball
    // before they may take part again (the flag itself stops tackles, catches and steals)
    offsideRetreat() {
      const b = this.ball;
      for (const p of this.players) {
        if (p.offside <= 0 || p.off || p.down > 0 || p.held || this.isHuman(p)) continue;
        p.tx = b.x - this.dir(p.team) * 5;
        p.ty = clamp(p.y + (b.y - p.y) * 0.3, 2, 68);
        p.sprint = true;
      }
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
      this.offsideRetreat();
    }

    // ---------- human ----------
    humanActions(dt, inp) {
      const h = this.controlled;
      if (!h || this.autopilot) return;
      const b = this.ball;
      if (b.carrier === h) {
        if (h.held) return; // in contact: offload / leg drive are handled by contactUpdate
        // drop goal: hold H (pad LT) to swing the boot, the power bar fills; let go inside the window to split the posts
        if (!inp.dropHeld) h.dropArmed = true;
        if (inp.dropHeld && h.dropArmed && h.kickCharge <= 0) {
          if (h.dropCharge <= 0) {
            const o = this.dropOdds(h);
            if (!o.inRange) { h.dropArmed = false; this.ev('popup', { text: 'OUT OF DROP-GOAL RANGE', team: h.team }); }
            else this.ev('dropset', { team: h.team, name: h.name, range: Math.round(o.range) });
          }
          if (h.dropArmed) {
            h.dropCharge += dt * TUNE.dropRate;
            if (h.dropCharge >= TUNE.dropMax) this.dropGoal(h, TUNE.dropMax);
            return;
          }
        } else if (h.dropCharge > 0) { this.dropGoal(h, h.dropCharge); return; }
        // kicking: hold L for a punt (stick aims), tap L for a chip, J/K while holding for a cross-field kick, G grubber
        if (!inp.kickHeld) h.kickArmed = true;
        if (inp.grubber) { this.consume('grubber'); h.kickCharge = 0; this.kick(h, 0.5, clamp(inp.my || 0, -1, 1), 'grubber'); return; }
        if (inp.kickHeld && h.kickArmed) {
          h.kickCharge = Math.min(1, h.kickCharge + dt * 0.9);
          if (inp.passUp || inp.passDown) { h.kickType = 'cross'; h.kickSide = inp.passUp ? -1 : 1; this.consume('passUp', 'passDown'); }
          return;
        } else if (h.kickCharge > 0) {
          const pw = h.kickCharge;
          h.kickCharge = 0;
          let type = h.kickType || (pw < 0.24 ? 'chip' : 'punt');
          if (type === 'punt' && h.fromRuck > 0 && h.slot === 1) type = 'box';
          this.kick(h, Math.max(0.15, pw), clamp(inp.my || 0, -1, 1), type, h.kickSide);
          h.kickType = ''; h.kickSide = 0;
          return;
        }
        if (inp.sidestep && h.stepCd <= 0) { this.consume('sidestep'); this.sidestep(h, Math.sign(inp.my || 0) || this.awaySide(h)); return; }
        if (inp.fend && h.fendCd <= 0) { this.consume('fend'); this.handOff(h); }
        if (inp.passSmart) {
          this.consume('passSmart');
          const r = this.pickReceiver(h, 0, 'human');
          if (r) { this.pass(h, r); return; }
          this.ev('nopass', { team: h.team });
        }
        if (inp.passUp) { this.consume('passUp'); const r = this.pickReceiver(h, -1, 'side'); if (r) { this.pass(h, r); return; } }
        if (inp.passDown) { this.consume('passDown'); const r = this.pickReceiver(h, 1, 'side'); if (r) { this.pass(h, r); return; } }
      } else {
        h.kickCharge = 0; h.kickType = ''; h.dropCharge = 0;
        // a buffered pass press is only kept while the ball is on its way to us
        if (!(b.state === 'air' && b.target === h)) this.consume('passSmart', 'passUp', 'passDown', 'sidestep', 'fend', 'grubber');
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
      if (this.wet && this.rand() < TUNE.stepSlip * this.wetK) { p.stepCd = 1.4; this.slip(p); return; }
      p.vx = d * 6.5; p.vy = side * 7.5;
      p.step = 0.28; p.stepCd = 1.4; p.juke = 0.65;
      p.stamina = Math.max(0, p.stamina - 0.08 / p.end);
      this.ev('sidestep', { x: p.x, y: p.y, team: p.team });
    }

    // hand-off: a stiff arm that beats front-on tacklers for a moment
    handOff(p) {
      p.fend = 0.45; p.fendCd = 1.6;
      p.stamina = Math.max(0, p.stamina - 0.06 / p.end);
      this.ev('fend', { x: p.x, y: p.y, team: p.team });
    }

    // wet pitch: the feet go from under a player cutting hard. A carrier who slips goes to ground and the ball is
    // recycled at a ruck (handled after the movement step); anyone else is out of the play for a moment
    slip(p) {
      p.down = 0.55 + this.rand() * 0.3; p.vx *= 0.45; p.vy *= 0.45; p.dive = 0; p.step = 0; p.fallFwd = false;
      const carrier = this.ball.carrier === p;
      if (carrier) this.slipped = p;
      this.ev('slip', { x: p.x, y: p.y, team: p.team, id: p.id, name: p.name, carrier });
      if (carrier) this.ev('popup', { text: 'SLIPPED!', team: p.team });
    }

    // the carrier has nobody goal-side who can reach him: a clean line break (once per possession)
    checkLineBreak() {
      const c = this.ball.carrier;
      if (!c || c.lbDone || this.contact) return;
      const d = this.dir(c.team), toTry = Math.abs(this.attackLine(c.team) - c.x);
      if (toTry < 12) return;
      const cover = this.players.some((o) => o.team !== c.team && !o.off && o.down <= 0 && (o.x - c.x) * d > -1 && dist(o, c) < 11);
      if (cover) return;
      c.lbDone = true; c.st.breaks++;
      this.stats[c.team].linebreaks++;
      this.bump(c.team, 0.18);
      this.ev('linebreak', { x: c.x, y: c.y, team: c.team, name: c.name });
      this.ev('popup', { text: 'LINE BREAK!', team: c.team });
    }

    // ---------- movement ----------
    // ins: [team 0 input, team 1 input] (a single object = the same for both sides)
    moveAll(dt, ins, frozen) {
      if (!Array.isArray(ins)) ins = [ins, ins];
      for (let t = 0; t < 2; t++) {
        const h = this.hc[t], i = ins[t] || {};
        h.humanIdle = Math.hypot(i.mx || 0, i.my || 0) < 0.1 ? (h.idleT = (h.idleT || 0) + dt) > 0.25 : (h.idleT = 0, false);
      }
      for (const p of this.players) {
        p.phase += Math.hypot(p.vx, p.vy) * dt * 1.6;
        if (p.off) { p.vx = p.vy = 0; continue; }
        if (p.held) continue; // locked in a tackle: moved by contactUpdate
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
          if (p.dive <= 0) { p.down = 0.65; p.cooldown = 0.3; p.fallFwd = true; }
          continue;
        }
        let dvx = 0, dvy = 0;
        // with no stick input the controlled player is steered by the AI ("assist")
        // and a pass receiver runs onto the ball by himself while it is in the air
        const b = this.ball;
        const receiving = b.state === 'air' && !b.kicked && b.target === p;
        const human = this.isHuman(p) && !frozen && !receiving && !(this.hc[p.team].humanIdle && b.carrier !== p);
        let mult = p.spd * (this.cpu(p.team) ? this.diff.spd : 1);
        const bc = this.ball.carrier;
        if (bc === p) mult *= TUNE.carrierSpeed * (p.dropCharge > 0 || p.dropSet > 0 ? 0.45 : 1); // setting up a drop goal
        else if (bc && bc.team !== p.team && !this.isHuman(p)) {
          // chase-down: a defender closing from behind finds a little extra
          const d = this.dir(bc.team), behind = (bc.x - p.x) * d;
          if (behind > 0 && dist(p, bc) < 8) mult *= TUNE.chaseBoost;
        }
        // tired legs: below 45 % stamina the top speed drops (up to 12 %); a team on a roll finds a little extra
        mult *= 0.88 + 0.12 * Math.min(1, p.stamina / 0.45);
        mult *= 1 - TUNE.fatSpeed * p.fat;
        mult *= 1 + 0.03 * this.momK(p.team);
        mult *= 1 - 0.03 * this.wetK; // heavy going on a wet pitch
        let sprinting = false;
        if (human) {
          const inp = ins[p.team] || {};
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
        // stamina (see TUNE.sprintDrain): the tank drains flat out (carriers most) and refills easing off; match
        // fatigue builds with the clock and the sprints, lowers the ceiling and slows the refill
        const halfK = 135 / (this.halfLength * this.timeScale);
        const fresh = 1 + TUNE.recoverEarly * (1 - clamp(this.gameMinutes() / 14, 0, 1));
        p.fat = Math.min(0.9, p.fat + dt * halfK * (TUNE.fatClock / 135 + (sprinting ? TUNE.fatWork : 0)) / p.end);
        p.maxSt = 1 - TUNE.fatCap * p.fat;
        if (sprinting) p.stamina = Math.max(0, p.stamina - dt * TUNE.sprintDrain / p.end * (this.ball.carrier === p ? TUNE.carrierDrain : 1) * (human ? TUNE.humanDrain : 1) * (1 + 0.35 * p.fat));
        else {
          const v = Math.hypot(p.vx, p.vy);
          p.stamina = Math.min(p.maxSt, p.stamina + dt * TUNE.recover * (v < 3.5 ? 1 : TUNE.recoverRun) * fresh * (0.75 + 0.25 * p.end) * (1 - 0.45 * p.fat));
        }
        if (p.stamina > p.maxSt) p.stamina = p.maxSt;
        p.isSprinting = sprinting;
        const acc = (this.ball.carrier === p ? (sprinting ? 13 : 18) : ACC) * (1 - 0.12 * this.wetK); // ball carriers can't cut as sharply
        const ax = dvx - p.vx, ay = dvy - p.vy, am = Math.hypot(ax, ay), maxA = acc * dt;
        // wet pitch: planting a foot to cut hard at speed can go wrong (rare)
        if (this.wet && !frozen && this.state === 'play' && am > 4) {
          const v0 = Math.hypot(p.vx, p.vy), dm = Math.hypot(dvx, dvy);
          if (v0 > 5.5 && dm > 1 && (p.vx * dvx + p.vy * dvy) / (v0 * dm) < 0.2 && this.rand() < TUNE.slip * this.wetK * (v0 / SPRINT_SPEED) * dt) { this.slip(p); continue; }
        }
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
      // each body has one push budget per step, so a pile-up of three can't add the pushes up into a jump
      const ps = this.players, budget = this._sepBudget || (this._sepBudget = new Array(ps.length));
      budget.fill(dt * 14);
      for (let i = 0; i < ps.length; i++) {
        for (let j = i + 1; j < ps.length; j++) {
          const a = ps[i], c = ps[j];
          if (a.down > 0 || c.down > 0 || a.off || c.off || a.held || c.held) continue;
          const dx = c.x - a.x, dy = c.y - a.y, d2 = dx * dx + dy * dy;
          if (d2 < 0.81 && d2 > 1e-6) {
            // eased apart (capped per step) rather than kicked half a metre in a single frame
            const d = Math.sqrt(d2), push = Math.min((0.9 - d) / 2, budget[a.id], budget[c.id]);
            if (push <= 0) continue;
            budget[a.id] -= push; budget[c.id] -= push;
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
      const hs = Math.hypot(b.vx, b.vy);
      b.spin += dt * (b.state === 'air' ? (b.kickType === 'grubber' ? 16 : 12) : hs * 2);
      b.vz -= G * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      if (b.z <= 0) {
        b.z = 0;
        if (b.state === 'air') {
          b.state = 'loose'; b.target = null; this.ev('bounce', { x: b.x, y: b.y, v: -b.vz });
          // 50:22: the kick must bounce in the field of play before it finds touch
          if (b.x >= F.TRY_LO && b.x <= F.TRY_HI && b.y >= 0 && b.y <= F.W) b.bounced = true;
        }
        if (b.vz < -1.2) {
          // an oval ball: it can sit up on its point, skid on its belly or kick off sideways
          const u = this.rand();
          let up, keep, dev;
          if (u < 0.25) { up = 0.6; keep = 0.42; dev = 1.1; }        // lands on the point: pops up, dies, deflects
          else if (u < 0.6) { up = 0.22; keep = 0.86; dev = 0.25; }  // flat on the belly: skids on
          else { up = 0.4; keep = 0.62; dev = 0.65; }
          // a wet pitch: the ball sits up less and skids on
          const w = this.wetK;
          b.vz = -b.vz * up * (1 - 0.4 * w);
          keep += (1 - keep) * 0.3 * w;
          const ang = (this.rand() - 0.5) * dev, ca = Math.cos(ang), sa = Math.sin(ang);
          const vx = b.vx * keep, vy = b.vy * keep;
          b.vx = vx * ca - vy * sa; b.vy = vx * sa + vy * ca;
          b.hop = u < 0.25 ? 1 : 0;
        } else b.vz = 0;
      }
      if (b.z === 0) {
        const f = Math.exp(-(b.kickType === 'grubber' ? 1.1 : 2.2) * (1 - 0.35 * this.wetK) * dt); b.vx *= f; b.vy *= f;
        // rolling end over end, a running ball takes odd little hops (lower ones on a wet pitch)
        if (hs > 3 && this.rand() < dt * 2.2) {
          b.vz = (0.8 + this.rand() * hs * 0.14) * (1 - 0.35 * this.wetK);
          const ang = (this.rand() - 0.5) * 0.7, ca = Math.cos(ang), sa = Math.sin(ang), vx = b.vx;
          b.vx = vx * ca - b.vy * sa; b.vy = vx * sa + b.vy * ca;
        }
      }

      // a drop goal on its way: over the bar and between the posts when it reaches the try line
      const dg = b.drop;
      if (dg && !dg.done && b.kicked && b.kickType === 'drop') {
        if ((b.x - dg.line) * this.dir(dg.team) >= 0) {
          dg.done = true;
          if (Math.abs(b.y - 35) < POST_HALF && b.z > BAR) { this.scoreDrop(dg); return; }
          this.dropMissed(dg, b.z <= BAR ? 'short' : 'wide');
        } else if (b.state === 'loose') { dg.done = true; this.dropMissed(dg, 'short'); }
        else return; // rising towards the posts: out of everyone's reach
      }
      for (const p of this.players) {
        if (p.off || p.held || p.down > 0 || p.dive > 0 || p.step > 0 || (b.noCatchT > 0 && p === b.noCatch) || p.offside > 0) continue;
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
          if (!sameTeam && !b.kicked) prob = this.cpu(p.team) ? this.diff.intercept : (this.isHuman(p) ? 0.3 : 0.15);
          // a wet ball slips through more hands (the receiving side's catches; intercepts get harder too)
          const wetLoss = this.wet ? this.slick(p, b.kicked ? 0.15 : sameTeam ? 0.065 : 0.3) * (sameTeam || b.kicked ? 1 : prob) : 0;
          const u = this.rand();
          if (u < prob - wetLoss) { this.giveBall(p, sameTeam || b.kicked ? 'catch' : 'intercept'); return; }
          if (b.kicked && sameTeam) continue; // a failed contest by the chasers: ball runs on
          if (sameTeam || b.kicked) { this.knockOn(p.team, b.x, b.y, b.kicked ? 'kick' : 'pass', u < prob); return; }
        } else if (b.z < 0.7 && d < 0.95) {
          // a wet ball squirts out of the hands at the pick-up and skids on
          if (this.wet && this.rand() < this.slick(p, 0.22)) {
            b.noCatch = p; b.noCatchT = 0.4;
            const ang = (this.rand() - 0.5) * 1.6, ca = Math.cos(ang), sa = Math.sin(ang);
            const ux = p.fx * 2.5 + b.vx * 0.5, uy = p.fy * 2.5 + b.vy * 0.5;
            b.vx = ux * ca - uy * sa; b.vy = ux * sa + uy * ca; b.vz = 0.6;
            this.ev('spill', { x: b.x, y: b.y, team: p.team, name: p.name, wet: true });
            continue;
          }
          this.giveBall(p, 'pickup');
          return;
        }
      }
    }

    giveBall(p, how) {
      const b = this.ball;
      const prevTeam = b.lastTeam;
      const kt = b.kickType;
      // did this possession begin with gathering an opponent's kick? (the dead-ball law: taking such
      // a ball back over the own dead-ball line is a drop-out, not the 5 m scrum of a carry-in)
      // advantage: the offenders gathering it back (before anything was gained) = back for the scrum
      const advGather = !!(this.adv && this.state === 'play' && p.team === this.adv.team && !this.adv.has && prevTeam !== p.team);
      if (this.adv && this.state === 'play' && p.team !== this.adv.team && how !== 'restart' && how !== 'ruck') { this.advBack(); return; }
      if (prevTeam !== p.team) b.deadKick = !!(kt && kt !== 'kickoff' && kt !== 'dropout');
      b.state = 'carried'; b.carrier = p; b.target = null; b.kicked = false; b.rolled = new Set();
      b.noCatch = null; b.noCatchT = 0; b.kickType = ''; b.penTouch = -1; b.drop = null; b.kickFrom = null; b.bounced = false;
      b.lastTeam = p.team;
      p.dropCharge = 0; p.dropSet = 0; p.dropArmed = false;
      p.kickCharge = 0; p.kickArmed = false; p.lbDone = false; p.kickType = ''; p.held = false;
      p.fromRuck = how === 'ruck' ? 1.2 : 0;
      this.setControlled(p);
      if (prevTeam !== p.team) {
        this.tempo = { team: -1, slow: false };
        // a won kick is a counter-attack start: the runners fan out wide and go from depth
        if (kt && (how === 'catch' || how === 'pickup') && this.state === 'play') {
          this.counter = { team: p.team, t: 4 };
          this.ev('counter', { team: p.team, name: p.name });
        }
      }
      if (prevTeam !== p.team || how === 'kickoff') this.ev('possession', { team: p.team });
      if (!advGather && (how === 'intercept' || (prevTeam !== p.team && how === 'pickup'))) p.st.turnovers++;
      if (advGather) { /* the knock-on already gave it away: no turnover popup */ }
      else if (how === 'intercept') { this.stats[p.team].turnovers++; this.bump(p.team, 0.2); this.ev('popup', { text: 'INTERCEPT!', team: p.team }); this.ev('cheer', { team: p.team }); this.ev('intercept', { team: p.team, name: p.name }); }
      else if (prevTeam !== p.team && how === 'pickup') { this.stats[p.team].turnovers++; this.bump(p.team, 0.12); this.ev('popup', { text: 'TURNOVER!', team: p.team }); }
      else if (prevTeam === p.team && (how === 'pickup' || how === 'catch') && (kt === 'chip' || kt === 'grubber' || kt === 'cross')) {
        // the kicking side won its own kick back
        this.bump(p.team, 0.12); this.ev('regather', { team: p.team, name: p.name, kind: kt }); this.ev('popup', { text: kt === 'cross' ? 'CROSS-KICK TAKEN!' : 'REGATHERED!', team: p.team });
      }
      this.ev('catch', { how, team: p.team, kick: kt });
      if (how === 'ruck' || how === 'restart' || how === 'tap') this.setDefStyle();
      // gathering an opposition kick in your own in-goal: touched down, 22 drop-out
      const d = this.dir(p.team), own = this.ownLine(p.team);
      if (kt && prevTeam !== p.team && (p.x - own) * d < 0 && this.state === 'play') {
        this.ev('popup', { text: 'TOUCHED DOWN', team: p.team });
        this.startRestart(p.team, own + d * 22, 35, '22 DROP-OUT');
        return;
      }
      // a mark: a clean catch, on the full, from an opponent's kick inside your own 22 — but only
      // worth calling with the chase bearing down. The free kick's 10 m is the beat of space the
      // catcher gets: the defence may not make a play while the flag runs down.
      if (how === 'catch' && kt && kt !== 'kickoff' && kt !== 'dropout' && prevTeam !== p.team && this.state === 'play') {
        const inOwn = (p.x - own) * d;
        const chasers = this.teamPlayers(1 - p.team).filter((o) => o.down <= 0);
        const press = this.nearest(chasers, p);
        if (inOwn >= 0 && inOwn < 22 && press && dist(press, p) < TUNE.markPress) {
          this.stats[p.team].marks++;
          this.ev('mark', { team: p.team, name: p.name, x: p.x, y: p.y });
          this.ev('popup', { text: 'MARK!', team: p.team });
          for (const o of chasers) if (dist(o, p) < 10) {
            o.offside = 0.9;
            this.ev('offside', { team: o.team, id: o.id, name: o.name, x: o.x, y: o.y, kind: 'mark10' });
          }
        }
      }
    }

    pickReceiver(p, side, mode) {
      const d = this.dir(p.team);
      let best = null, bs = -1e9;
      const opps = this.teamPlayers(1 - p.team).filter((o) => o.down <= 0);
      for (const t of this.teamPlayers(p.team)) {
        if (t === p || t.down > 0 || t.offside > 0) continue;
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
        const call = t.calls > 0 ? 1.2 : 0; // a runner calling for the ball is the preferred option
        if (mode === 'side') score = -dd * 0.6 + Math.min(open, 6) * 0.35 + call;
        else score = Math.min(open, 10) - dd * 0.18 - Math.max(0, fwd) * 0.5 - (lane < 2 ? (mode === 'side' ? 3 : 12) : 0) + call;
        if (score > bs) { bs = score; best = t; best._open = open; best._lane = lane; }
      }
      return best;
    }

    pass(p, r) {
      const b = this.ball, d = this.dir(p.team);
      const dd = dist(p, r);
      const speed = (14 + dd * 0.35) * (1 - 0.08 * this.wetK);
      let t = dd / speed;
      let ax = r.x + r.vx * t * 0.9, ay = r.y + r.vy * t * 0.9;
      // passes may not go forward
      if ((ax - p.x) * d > 0.2) ax = p.x + d * 0.2;
      // add a little inaccuracy, more for long passes
      ay += (this.rand() - 0.5) * dd * 0.04 * (1.75 - p.han / 100) * (1 + 0.5 * this.wetK);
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
      this.passRead = { x: p.x, y: p.y, vx: p.vx, vy: p.vy, t: this.cpu(1 - p.team) ? this.diff.react + 0.15 : 0.35, team: 1 - p.team };
      this.setControlled(r);
      this.ev('pass', { team: p.team });
    }

    // where a kick of this type would land (the renderer uses it for the aim arc): {tx, ty, t, z0, type}
    kickPlan(p, power, lateral, type = 'punt', side = 0) {
      // a heavy wet ball goes a little shorter
      const d = this.dir(p.team), skill = (0.85 + p.kic / 400) * (1 - 0.08 * this.wetK);
      let range, ang = clamp(lateral, -1, 1) * 0.55, t, tx, ty;
      if (type === 'chip') { range = (7 + power * 10) * skill; ang *= 0.4; t = 1.05; }
      else if (type === 'grubber') { range = (10 + power * 12) * skill; ang *= 0.6; t = 0.35; }
      else if (type === 'box') { range = (14 + power * 18) * skill; ang *= 0.5; t = 2.2 + power * 0.9; }
      else if (type === 'cross') {
        // to the far wing, landing just inside the touchline
        ty = side < 0 ? 6 : F.W - 6;
        const lat = Math.abs(ty - p.y);
        const fwd = clamp((6 + power * 16) * skill, 4, Math.max(4, Math.abs(this.attackLine(p.team) + d * 4 - p.x)));
        tx = p.x + d * fwd;
        t = clamp(0.9 + Math.hypot(lat, fwd) / 26, 1.2, 2.2);
        return { tx, ty, t, z0: 0.8, type };
      } else { range = (14 + power * 38) * skill; t = 1.3 + power * 1.6; }
      tx = p.x + d * range * Math.cos(ang); ty = p.y + range * Math.sin(ang);
      return { tx, ty, t, z0: type === 'grubber' ? 0.3 : 0.8, type };
    }

    kick(p, power, lateral, type = 'punt', side = 0) {
      const k = this.kickPlan(p, power, lateral, type, side);
      // a little error, more for poorer kickers (and with a wet ball)
      const err = (1.2 - p.kic / 100) * (type === 'grubber' ? 1.5 : 2.5) * (1 + 0.4 * this.wetK);
      k.tx += (this.rand() - 0.5) * err; k.ty += (this.rand() - 0.5) * err;
      this.kickTo(p, k.tx, k.ty, k.t, type, k.z0);
    }

    // find the landing space for an attacking kick: the grass furthest from every defender, just behind the line.
    // Returns null when nothing clears TUNE.offloadOpen of grass — never kick into hands
    kickSpace(c, opps, range) {
      const d = this.dir(c.team);
      let best = null, bs = TUNE.offloadOpen;
      for (let k = -6; k <= 6; k++) {
        const ty = clamp(c.y + k * 2.5, 3, 67);
        const tx = clamp(c.x + d * range, F.TRY_LO + 2, F.TRY_HI - 2); // keep it in the field of play
        let dm = 30;
        for (const o of opps) dm = Math.min(dm, Math.hypot(o.x - tx, o.y - ty));
        const s = dm - Math.abs(k) * 0.3;
        if (s > bs) { bs = s; best = { tx, ty, open: dm }; }
      }
      return best;
    }

    // kick at a chosen spot of grass, with the kicker's error on top
    kickToSpot(p, spot, type) {
      const err = (1.2 - p.kic / 100) * (type === 'grubber' ? 1.5 : 2.5) * (1 + 0.4 * this.wetK);
      this.kickTo(p, spot.tx + (this.rand() - 0.5) * err, spot.ty + (this.rand() - 0.5) * err, type === 'grubber' ? 0.35 : 1.05, type, type === 'grubber' ? 0.3 : 0.8);
    }

    kickTo(p, tx, ty, t, type, z0 = 0.8) {
      const b = this.ball, d = this.dir(p.team);
      Object.assign(b, { x: p.x + d * 0.4, y: p.y, z: z0, state: 'air', carrier: null, target: null, kicked: true, lastTeam: p.team, tx, ty, kickType: type,
        kickFrom: { x: p.x, team: p.team, name: p.name }, bounced: false, drop: null });
      if (type === 'grubber') {
        // driven into the ground: a short skim, then it bounces and rolls
        const sp = Math.hypot(tx - b.x, ty - b.y) / 1.25;
        const ux = (tx - b.x) / Math.max(0.01, Math.hypot(tx - b.x, ty - b.y)), uy = (ty - b.y) / Math.max(0.01, Math.hypot(tx - b.x, ty - b.y));
        b.vx = ux * sp; b.vy = uy * sp; b.vz = -2.2;
        b.tx = b.x + ux * sp * 0.9; b.ty = b.y + uy * sp * 0.9;
      } else {
        b.vx = (tx - b.x) / t; b.vy = (ty - b.y) / t; b.vz = (-z0 + (G * t * t) / 2) / t;
      }
      b.rolled = new Set();
      b.noCatch = p; b.noCatchT = type === 'chip' ? 0.5 : type === 'grubber' ? 0.3 : 0.8;
      p.kickAnim = 0.45;
      this.stats[p.team].kicks++; p.st.kicks++;
      this.ev('kick', { x: p.x, y: p.y, team: p.team, kind: type, name: p.name });
      // offside from a kick in open play: team-mates in front of the kicker may not chase or play the ball until
      // the kicker (or a team-mate who was behind him) runs past them — or the other side gathers it
      if (type !== 'kickoff' && type !== 'dropout' && type !== 'touch' && this.state === 'play') {
        for (const q of this.teamPlayers(p.team)) {
          if (q === p || q.held || (q.x - p.x) * d <= 1) continue;
          q.offside = Math.max(q.offside, 4); q.kOff = true;
          this.ev('offside', { team: q.team, id: q.id, name: q.name, x: q.x, y: q.y, kind: 'kick' });
        }
      }
    }

    // players offside from their side's kick are put onside by an onside team-mate running past them;
    // once the other side has the ball they have a beat to retire, then rejoin
    kickOnside() {
      const b = this.ball;
      for (const p of this.players) {
        if (!p.kOff) continue;
        if (p.offside <= 0 || p.off) { p.kOff = false; continue; }
        const d = this.dir(p.team);
        if (b.state === 'carried' && b.carrier.team !== p.team) { p.offside = Math.min(p.offside, 0.5); p.kOff = false; continue; }
        if (this.players.some((q) => q.team === p.team && !q.kOff && !q.off && q.down <= 0 && (q.x - p.x) * d >= 0)) { p.offside = 0; p.kOff = false; }
      }
    }

    // ---------- contact ----------
    checkTackles() {
      const c = this.ball.carrier;
      if (!c || this.contact || c.held) return;
      for (const p of this.players) {
        if (p.team === c.team || p.off || p.held || p.down > 0 || p.cooldown > 0 || p.offside > 0) continue;
        const r = p.dive > 0 ? 1.75 : 1.15;
        if (dist(p, c) > r) continue;
        let base = this.cpu(p.team) ? this.diff.tackle : this.isHuman(p) ? TUNE.humanTackle : TUNE.mateTackle;
        if (p.dive > 0) base += 0.12;
        // a well-timed sidestep leaves front-on tacklers grasping at air — and a diving one
        // has committed his whole body: the step sends him flying past
        if (c.juke > 0 && ((p.x - c.x) * this.dir(c.team) > -0.3 || p.dive > 0)) base -= 0.35 * Math.min(1, c.juke / 0.4) * (p.dive > 0 ? 1.6 : 1);
        base += (p.str - c.str) * 0.25 + (p.tac - 75) * 0.004;
        if (c.isSprinting) base -= TUNE.breakSprint;
        // fresh legs win collisions; momentum lifts a side
        base += (p.stamina - c.stamina) * 0.1 + 0.05 * (this.momK(p.team) - this.momK(c.team));
        const fended = c.fend > 0 && (p.x - c.x) * this.dir(c.team) > -0.3;
        if (fended) base -= 0.3 + (c.str - p.str) * 0.3;
        // tackles from behind are easier
        const d = this.dir(c.team);
        if ((p.x - c.x) * d < -0.3) base += 0.08;
        base = clamp(base, 0.2, 0.97);
        p.cooldown = 1.3;
        if (this.rand() < base) {
          const dived = p.dive > 0;
          // a flying dive can catch the carrier high
          if (dived && this.rand() < 0.05) {
            p.down = 0.9; p.dive = 0;
            this.ev('tackle', { x: c.x, y: c.y, team: p.team, big: true, name: p.name, carrier: c.name, high: true });
            this.concede(p.team, 'HIGH TACKLE', c.x, c.y, p);
            return;
          }
          this.startContact(c, p, dived);
          return;
        }
        p.down = fended ? 1.1 : 0.75; p.dive = 0; p.fallFwd = !fended;
        c.vx *= fended ? 0.85 : 0.7; c.vy *= fended ? 0.85 : 0.7;
        this.stats[c.team].breaks++; p.st.missed++;
        this.stats[p.team].missed++;
        this.bump(c.team, 0.06);
        if (fended) this.hitStop = Math.max(this.hitStop, TUNE.hitStop * 0.8);
        this.ev('break', { x: c.x, y: c.y, team: c.team, name: c.name, fend: fended });
        this.ev('popup', { text: fended ? 'HAND-OFF!' : 'BROKEN TACKLE!', team: c.team });
      }
    }

    // the chance a dive tackle dislodges the ball: ~20% in normal conditions. Good tackle technique
    // and a wet ball raise it, secure hands lower it (clamped so it stays around the base rate).
    diveSpillChance(c, tk) {
      return clamp(TUNE.diveSpill * (1 + (tk.tac - 75) * 0.004) * (1 - (c.han - 75) * 0.0045) * (1 + 0.55 * this.wetK), 0.05, 0.45);
    }

    // the ball comes away loose: a fair contest, no knock-on, no scrum. Either side can run onto it.
    spillLoose(c, tk, kind) {
      const b = this.ball, d = this.dir(c.team);
      // out of the back of the tackle: backward and wide of the contact, where the support is
      const back = -d * (1.0 + this.rand() * 2.2), side = (this.rand() - 0.5) * 3.6;
      Object.assign(b, {
        x: clamp(c.x - d * 0.4, 1, 119), y: clamp(c.y + (this.rand() - 0.5) * 1.4, 1, 69), z: 0.55,
        vx: back, vy: side, vz: 1.4 + this.rand() * 1.2,
        state: 'loose', carrier: null, target: null, kicked: false, kickType: '', penTouch: -1, drop: null, kickFrom: null, bounced: false,
      });
      b.rolled = new Set(); b.noCatch = null; b.noCatchT = 0;
      this.ev('spill', { x: b.x, y: b.y, team: c.team, name: c.name, wet: this.wet, kind, tackler: tk.name });
      if (kind === 'dive') this.ev('popup', { text: 'BALL SPILLED!', team: tk.team });
    }

    // AI chasers dive into the tackle when the carrier is beyond arm's reach — the spectacular,
    // risky option that can dislodge the ball (and can be stepped by a jinking carrier)
    aiDiveTackle(dt) {
      const c = this.ball.carrier;
      if (!c || this.contact) return;
      let best = null, bd = 1e9;
      for (const p of this.teamPlayers(1 - c.team)) {
        if (this.isHuman(p) || p.off || p.held || p.down > 0 || p.dive > 0 || p.cooldown > 0 || p.step > 0 || p.offside > 0) continue;
        const dd = dist(p, c);
        if (dd < 1.5 || dd > 2.5) continue;
        if (dd < bd) { bd = dd; best = p; }
      }
      if (!best || this.rand() >= dt * TUNE.aiDive) return;
      const lx = c.x + c.svx * 0.15, ly = c.y + c.svy * 0.15;
      const ux = lx - best.x, uy = ly - best.y, m = Math.hypot(ux, uy) || 1;
      best.vx = (ux / m) * 11; best.vy = (uy / m) * 11;
      best.dive = 0.38;
      this.ev('dive', { x: best.x, y: best.y, team: best.team });
    }

    // ---------- the tackle itself: leg drive, offload window, gang tackles ----------
    startContact(c, p, dived) {
      const d = this.dir(c.team);
      const sp = Math.hypot(c.vx, c.vy), front = (p.x - c.x) * d > -0.3;
      // metres after contact: speed, power and fresh legs drive on; a front-on hit from a bigger man drives back
      let drive = 0.9 + sp * 0.2 + (c.str - p.str) * 5 + (c.stamina - 0.5) * 0.8 + 0.8 * (this.momK(c.team) - this.momK(p.team));
      if (!front) drive += 0.8;
      const dominant = front && (p.str - c.str > 0.12 || dived) && this.rand() < 0.45 + (p.str - c.str) * 1.5;
      if (dominant) drive = -1.4 - this.rand() * 1.2;
      drive = clamp(drive, -2.6, 3.4);
      this.contact = { c, tk: [p], t: 0, dur: TUNE.contact + this.rand() * 0.15, drive, d, offT: TUNE.offloadWin, dominant, gang: false, aiOff: -1, ox: [] };
      // the tackler wraps the carrier: in front (or behind) at arm's length
      const side = front ? 1 : -1;
      // (cx, cy: where he actually is relative to the carrier — eased onto the bind, not snapped, so nobody jumps a metre in one frame)
      this.contact.ox.push({ x: side * d * 0.65, y: clamp(p.y - c.y, -0.5, 0.5), cx: p.x - c.x, cy: p.y - c.y });
      p.fx = -side * d; p.fy = 0;
      c.held = true; p.held = true; p.dive = 0; c.step = 0; c.sprint = false; c.dropCharge = 0; c.dropSet = 0;
      c.vx = d * Math.max(0, drive); c.vy = 0; p.vx = c.vx; p.vy = 0;
      this.stats[p.team].tackles++; p.st.tackles++;
      const big = dived || sp > 8 || dominant;
      if (big) this.hitStop = Math.max(this.hitStop, TUNE.hitStop * (dominant ? 1.5 : 1));
      this.bump(p.team, dominant ? 0.1 : big ? 0.05 : 0.015);
      this.ev('tackle', { x: c.x, y: c.y, team: p.team, big, dominant, name: p.name, carrier: c.name });
      if (dominant) this.ev('popup', { text: 'DOMINANT TACKLE!', team: p.team });
      // a dive tackle: the ball can be jolted loose in the hit. Not a knock-on, no scrum — a legal
      // spill, live ball, first side to it wins it. Applies to both sides' dive tackles.
      if (dived && this.rand() < this.diveSpillChance(c, p)) {
        this.endContact(true);
        this.spillLoose(c, p, 'dive');
        return;
      }
      // a wet ball can be jolted loose by the hit (always forward: a knock-on)
      if (this.wet && this.rand() < this.slick(c, TUNE.contactSpill * (big ? 1.6 : 1))) {
        this.endContact(true);
        this.knockOn(c.team, c.x, c.y, 'contact', true);
        return;
      }
      // the AI carrier decides now whether (and when) to look for an offload
      if (!this.isHuman(c)) {
        const want = this.cpu(c.team) ? this.diff.offload : 0.22;
        if (this.rand() < want * (dominant ? 0.4 : 1)) this.contact.aiOff = 0.06 + this.rand() * (TUNE.offloadWin - 0.08);
      }
    }

    contactUpdate(dt, inp) {
      const ct = this.contact, c = ct.c, d = ct.d;
      if (this.isHuman(c)) inp = this.liveIns(inp)[c.team] || {};
      ct.t += dt;
      const u = Math.min(1, ct.t / ct.dur);
      // leg drive decays as the tackle bites; a human carrier pumping forward adds a little
      let v = ct.drive * (1 - u) * (ct.gang ? 0.35 : 1);
      if (this.isHuman(c) && (inp.mx || 0) * d > 0.4 && c.stamina > 0.05 && v > -0.5) { v += 1.1 * (1 - u); c.stamina = Math.max(0, c.stamina - dt * 0.3 / c.end); }
      const step = v * dt;
      c.x += d * step;
      c.vx = d * v; c.vy = 0;
      const ek = Math.min(1, dt * 16);
      ct.tk.forEach((p, i) => { const o = ct.ox[i]; o.cx += (o.x - o.cx) * ek; o.cy += (o.y - o.cy) * ek; p.x = c.x + o.cx; p.y = c.y + o.cy; p.vx = c.vx; p.vy = 0; });
      if (step > 0) { c.st.metres += step; this.stats[c.team].metres += step; }
      // gang tackle: a second (and third) defender arriving piles in
      if (ct.t < ct.dur * 0.6 && ct.tk.length < 3) {
        for (const o of this.teamPlayers(1 - c.team)) {
          if (o.held || o.down > 0 || o.cooldown > 0 || dist(o, c) > 1.25) continue;
          // only a committed hit joins the tackle (others stay on their feet for the ruck)
          o.cooldown = 0.5;
          if (this.rand() > 0.4) continue;
          const side = Math.sign(o.y - c.y) || 1;
          ct.ox.push({ x: -d * 0.2 * ct.tk.length, y: side * 0.62, cx: o.x - c.x, cy: o.y - c.y });
          ct.tk.push(o); o.held = true; o.dive = 0; o.fx = Math.sign(c.x - o.x) || -d; o.fy = 0;
          if (!ct.gang) { ct.gang = true; this.ev('gang', { team: o.team, name: o.name }); }
          break;
        }
      }
      // over the line in the drive: a try — unless the defence gets bodies under the ball (held up: a gang
      // tackle or a dominant hit can keep it off the ground) — then it is the defence's goal-line drop-out
      if ((d > 0 && c.x > F.TRY_HI) || (d < 0 && c.x < F.TRY_LO)) {
        if (c.y >= 0 && c.y <= F.W) {
          if (ct.heldUp == null) ct.heldUp = this.rand() < (ct.tk.length >= 2 ? TUNE.heldUp * 2.5 : ct.dominant ? TUNE.heldUp * 2 : TUNE.heldUp);
          if (!ct.heldUp) { this.endContact(false); this.scoreTry(c); this.ev('popup', { text: 'DRIVEN OVER!', team: c.team }); return; }
          if (ct.t >= ct.dur * 0.8) {
            const def = 1 - c.team;
            this.endContact(true);
            this.ev('heldup', { team: def, x: c.x, y: c.y, name: c.name });
            this.ev('popup', { text: 'HELD UP!', team: def });
            this.startRestart(def, this.ownLine(def), c.y, 'GOAL-LINE DROP-OUT');
            return;
          }
        }
      }
      // offload: the arms must still be free (early in the contact), a team-mate close enough and not in front
      const humanOff = this.isHuman(c) && inp.passSmart;
      if (humanOff) this.consumeT(c.team, 'passSmart');
      const aiOff = ct.aiOff >= 0 && ct.t >= ct.aiOff && !ct.gang;
      if ((humanOff || aiOff) && !ct.tried) {
        ct.tried = true;
        // the genuinely better-positioned supporter: the most grass, not the nearest body
        let mate = null, best = -1e9;
        for (const q of this.teamPlayers(c.team)) {
          if (q === c || q.held || q.down > 0 || q.offside > 0 || dist(q, c) > 5.5 || (q.x - c.x) * d > 0.6) continue;
          const o = this.nearest(this.teamPlayers(1 - c.team), q, (z) => z.down <= 0);
          const sc = (o ? dist(o, q) : 30) - dist(q, c) * 0.2;
          if (sc > best) { best = sc; mate = q; }
        }
        if (!mate) { if (humanOff) this.ev('popup', { text: 'NO SUPPORT FOR THE OFFLOAD', team: c.team }); }
        else if (!humanOff && best < TUNE.offloadOpen) {
          // nobody better placed: hold the ball, take the tackle and set the recycle
        } else {
          // timing: arms free early in the tackle, pinned once it bites or a second tackler arrives
          const free = ct.t < ct.offT ? 1 - (ct.t / ct.offT) * 0.35 : 0.3;
          const prob = clamp(free * (ct.gang ? 0.45 : 1) * (0.88 + (c.han - 75) * 0.006) * (ct.dominant ? 0.6 : 1) - this.slick(c, 0.2), 0.1, 0.95);
          this.endContact(true);
          if (this.rand() < prob) {
            this.pass(c, mate);
            this.stats[c.team].passes--; c.st.passes--; c.st.offloads++; this.stats[c.team].offloads++;
            this.bump(c.team, 0.06);
            this.ev('offload', { team: c.team, name: c.name });
            this.ev('popup', { text: 'OFFLOAD!', team: c.team });
            return;
          }
          // forced: usually the tackle simply wins (ball held, ruck); sometimes it goes to ground forward
          if (this.rand() < 0.35 + this.slick(c, 0.12)) {
            this.knockOn(c.team, c.x, c.y, 'offload', this.wet);
          } else {
            if (humanOff) this.ev('popup', { text: 'OFFLOAD SMOTHERED', team: 1 - c.team });
            this.startRuck(c);
          }
          return;
        }
      }
      if (ct.t >= ct.dur) {
        this.endContact(true);
        // a dominant or gang tackle can leave the tackler on his feet over the ball (fed into the ruck contest)
        this.startRuck(c);
        if (this.ruck && (ct.dominant || ct.gang) && !this.humanOn[1 - this.ruck.team] && !this.ruck.def && this.rand() < 0.3) {
          const j = ct.tk.find((p) => p.down <= 0.5);
          if (j) { this.ruck.def = 'jackal'; this.ruck.jackal = j; j.down = 0; this.ev('jackal', { team: j.team, name: j.name }); }
        }
      }
    }

    // the tackle finishes: everyone goes to ground (or the carrier got the ball away)
    endContact(ground) {
      const ct = this.contact;
      if (!ct) return;
      this.contact = null;
      const c = ct.c;
      c.held = false;
      for (const p of ct.tk) { p.held = false; if (ground) { p.down = 0.8 + (ct.gang ? 0.2 : 0); p.cooldown = 1.0; p.fallFwd = true; } }
      if (ground) { c.down = 1.25; c.vx *= 0.3; c.vy *= 0.3; c.fallFwd = !ct.dominant; }
    }

    checkBounds() {
      const b = this.ball;
      if (b.state === 'carried') {
        const c = b.carrier, d = this.dir(c.team);
        if (this.contact && this.contact.c === c) return; // in a tackle: the contact decides (try, held up, ruck)
        if ((d > 0 && c.x > F.TRY_HI) || (d < 0 && c.x < F.TRY_LO)) {
          if (c.y >= 0 && c.y <= F.W) {
            // over with nobody near: an AI runner carries on round behind the posts for the easier conversion
            // (he grounds it the moment a defender closes, or as he runs out of in-goal)
            if (!this.isHuman(c) && this.inGoalRun(c)) return;
            this.scoreTry(c); return;
          }
        }
        if (c.y < 0 || c.y > F.W) {
          this.ev('out');
          this.startRestart(1 - c.team, c.x, c.y < 0 ? 4 : 66, 'LINEOUT');
          return;
        }
        if (c.x < 0 || c.x > F.L) {
          // carried over the own dead-ball line: a kick gathered and taken back is a drop-out —
          // only a carry-in from the field of play is the 5 m scrum to the attackers
          if (b.deadKick) this.startRestart(c.team, this.ownLine(c.team) + d * 22, 35, '22 DROP-OUT');
          else this.startRestart(1 - c.team, this.ownLine(c.team) + d * 5, c.y, 'SCRUM');
        }
        return;
      }
      if (b.state !== 'air' && b.state !== 'loose') return;
      if ((b.y < 0 || b.y > F.W) && (b.z < 3 || b.state === 'loose' || Math.abs(b.y - 35) > 37)) {
        this.ev('out');
        // a penalty kicked to touch: the kicking side throws in
        if (b.penTouch >= 0) { this.ev('popup', { text: 'FOUND TOUCH', team: b.penTouch }); this.startRestart(b.penTouch, b.x, b.y < 0 ? 4 : 66, 'LINEOUT', { fromKick: true, penTouch: true }); return; }
        if (this.isFifty22()) {
          const t = b.lastTeam;
          this.stats[t].fifty22++;
          this.bump(t, 0.2);
          this.ev('fifty22', { team: t, name: b.kickFrom.name, x: b.x, y: b.y });
          this.ev('popup', { text: '50:22!', team: t, big: true });
          this.ev('cheer', { team: t });
          this.startRestart(t, b.x, b.y < 0 ? 4 : 66, 'LINEOUT', { fromKick: true });
          return;
        }
        // kicked out on the full from open play outside the kicker's own 22: no gain of ground —
        // the lineout comes back to where the kick was taken. Inside the own 22 (or off a 22 drop-out)
        // the mark stands where the ball crossed touch, and a penalty put to touch keeps the kicking
        // side's throw at the crossing point (handled above).
        if (b.kicked && !b.bounced) {
          const src = b.kickFrom || (b.kickType === 'drop' && b.drop ? { x: b.drop.kicker.x, team: b.drop.team } : null);
          if (src && src.team === b.lastTeam) {
            const kd = this.dir(src.team), own22 = this.ownLine(src.team) + kd * 22;
            if ((src.x - own22) * kd > 0) { this.ev('directtouch', { team: src.team, x: src.x }); this.startRestart(1 - b.lastTeam, src.x, b.y < 0 ? 4 : 66, 'LINEOUT', { fromKick: true }); return; }
          }
        }
        this.startRestart(1 - b.lastTeam, b.x, b.y < 0 ? 4 : 66, 'LINEOUT', { fromKick: true });
        return;
      }
      if (b.x < 0 || b.x > F.L) {
        this.ev('out');
        const defTeam = this.teams.findIndex((t) => (b.x < 0 ? t.dir > 0 : t.dir < 0));
        const d = this.dir(defTeam);
        // made dead over their own dead-ball line: only a defence whose possession did not come off
        // an attacking kick concedes the 5 m scrum — otherwise it is the drop-out
        if (b.lastTeam === defTeam && !b.deadKick) this.startRestart(1 - defTeam, this.ownLine(defTeam) + d * 5, b.y, 'SCRUM');
        else this.startRestart(defTeam, this.ownLine(defTeam) + d * 22, 35, '22 DROP-OUT');
      }
    }

    // running round in-goal after crossing: keep going while it is safe and the posts are still a way off
    inGoalRun(c) {
      const d = this.dir(c.team), deep = (c.x - this.attackLine(c.team)) * d;
      if (Math.abs(c.y - 35) < 5 || deep > 8 || c.x < 1 || c.x > F.L - 1) return false;
      return !this.teamPlayers(1 - c.team).some((o) => o.down <= 0 && !o.held && dist(o, c) < 5);
    }

    // 50:22: kicked from inside your own half, bounced in the field, then into touch inside the opponents' 22
    // (on this pitch: within 22 m of their try line) without anyone touching it: your throw-in
    isFifty22() {
      const b = this.ball, k = b.kickFrom;
      if (!b.kicked || !k || k.team !== b.lastTeam || !b.bounced || b.penTouch >= 0) return false;
      if (b.kickType === 'kickoff' || b.kickType === 'touch' || b.kickType === 'drop' || b.kickType === 'charge' || b.kickType === 'dropout') return false;
      const t = k.team, d = this.dir(t), line = this.attackLine(t);
      const fromOwnHalf = (k.x - F.MID) * d <= 0;
      const toLine = (line - b.x) * d; // metres short of their try line where it went out
      return fromOwnHalf && toLine >= 0 && toLine <= 22;
    }

    // ---------- drop goals ----------
    // the shape of a drop goal from where p stands: `center` is the ideal power (0..~1.05 on the bar), `half` the
    // half-width of the window that still goes over: wider for good kickers, central angles and short range, squeezed
    // by defenders closing in and a wet ball
    dropOdds(p) {
      const d = this.dir(p.team), line = this.attackLine(p.team);
      const D = (line - p.x) * d, lat = p.y - 35, range = Math.hypot(D, lat);
      if (D < 4) return { inRange: false, range, center: 0, half: 0, pressure: 0 };
      const ang = Math.abs(Math.atan2(lat + POST_HALF, D) - Math.atan2(lat - POST_HALF, D));
      const center = clamp(0.2 + range / 55, 0.26, 1.04);
      let pressure = 0;
      for (const o of this.teamPlayers(1 - p.team)) {
        if (o.down > 0 || o.held) continue;
        const ahead = (o.x - p.x) * d, dd = dist(o, p);
        if (ahead > -0.5 && dd < 5) pressure += (5 - dd) / 5;
      }
      const half = clamp(0.13 * Math.pow(Math.min(1.3, ang / 0.37), 0.8) * (0.55 + p.kic / 180) * (1 - 0.12 * this.wetK) / (1 + pressure * 0.6), 0.015, 0.17);
      return { inRange: range <= TUNE.dropRange, range, center, half, pressure, ang };
    }

    // strike: `power` is where the bar stood (human) or the AI's aim. Too little falls short, too much hooks it wide
    dropGoal(p, power) {
      const o = this.dropOdds(p), d = this.dir(p.team), line = this.attackLine(p.team), b = this.ball;
      p.dropCharge = 0; p.dropSet = 0; p.dropArmed = false;
      this.stats[p.team].dropAtt++;
      this.stats[p.team].kicks++; p.st.kicks++;
      p.kickAnim = 0.45;
      // a defender right on top of the kicker can charge it down
      const blocker = this.nearest(this.teamPlayers(1 - p.team), p, (q) => q.down <= 0 && !q.held && (q.x - p.x) * d > 0.2 && dist(q, p) < 2.1);
      if (blocker && this.rand() < 0.5) {
        const a = (this.rand() - 0.5) * 1.8, sp = 4 + this.rand() * 4;
        Object.assign(b, { x: p.x + d * 0.7, y: p.y, z: 1.1, state: 'loose', carrier: null, target: null, kicked: true, kickType: 'charge', lastTeam: p.team, drop: null, kickFrom: null, bounced: false, tx: p.x, ty: p.y });
        b.vx = -d * sp * Math.cos(a); b.vy = sp * Math.sin(a); b.vz = 2.2 + this.rand() * 2;
        b.rolled = new Set(); b.noCatch = p; b.noCatchT = 0.35;
        blocker.down = Math.max(blocker.down, 0.35);
        this.ev('kick', { x: p.x, y: p.y, team: p.team, kind: 'dropkick', name: p.name });
        this.ev('chargedown', { team: blocker.team, name: blocker.name, kicker: p.name, x: p.x, y: p.y });
        this.ev('popup', { text: 'CHARGED DOWN!', team: blocker.team });
        this.ev('dropmiss', { team: p.team, name: p.name, how: 'charged' });
        return;
      }
      let res;
      if (!o.inRange || power < o.center - o.half) res = 'short';
      else if (power > o.center + o.half) res = 'wide';
      else res = this.rand() < 0.97 ? 'good' : 'wide';
      // where (and how high) the ball reaches the try line
      let yc, zc;
      if (res === 'good') { yc = 35 + (this.rand() - 0.5) * 2 * (POST_HALF - 0.7); zc = BAR + 1.1 + this.rand() * Math.max(0.6, 5.5 - o.range * 0.1); }
      else if (res === 'wide') { yc = 35 + (this.rand() < 0.5 ? -1 : 1) * (POST_HALF + 0.5 + this.rand() * 3.5); zc = BAR + 0.8 + this.rand() * 3.5; }
      else { yc = 35 + (this.rand() - 0.5) * 6; zc = clamp(BAR - 0.4 - Math.max(0, o.center - o.half - power) * 30, -8, BAR - 0.4); }
      const z0 = 0.4, T = 0.55 + o.range / 26, sx = p.x + d * 0.4, sy = p.y;
      Object.assign(b, { x: sx, y: sy, z: z0, state: 'air', carrier: null, target: null, kicked: true, lastTeam: p.team, kickType: 'drop', kickFrom: null, bounced: false, penTouch: -1 });
      b.vx = (line - sx) / T; b.vy = (yc - sy) / T; b.vz = (zc - z0 + (G * T * T) / 2) / T;
      const tl = (b.vz + Math.sqrt(b.vz * b.vz + 2 * G * z0)) / G; // where it comes down: the chasers' target
      b.tx = sx + b.vx * tl; b.ty = sy + b.vy * tl;
      b.drop = { team: p.team, res, line, done: false, kicker: p, range: Math.round(o.range) };
      b.rolled = new Set(); b.noCatch = p; b.noCatchT = 0.8; b.spin = 0;
      this.ev('kick', { x: p.x, y: p.y, team: p.team, kind: 'dropkick', name: p.name, range: Math.round(o.range) });
    }

    scoreDrop(dg) {
      const t = this.teams[dg.team], k = dg.kicker, b = this.ball;
      t.score += 3; t.drops++;
      this.adv = null;
      this.stats[dg.team].drops++; k.st.drops++;
      this.state = 'dropgoal';
      this.stateT = 0;
      this.dropInfo = { team: dg.team, kicker: k, range: dg.range };
      this.contact = null;
      for (const p of this.players) { p.held = false; p.dropCharge = 0; p.dropSet = 0; }
      this.bump(dg.team, 0.25);
      this.ev('dropgoal', { team: dg.team, name: k.name, range: dg.range, golden: this.golden, x: b.x, y: b.y });
      this.ev('popup', { text: this.golden ? 'GOLDEN POINT!' : 'DROP GOAL!', team: dg.team, big: true });
      this.ev('cheer', { team: dg.team });
    }

    dropMissed(dg, how) {
      this.ev('dropmiss', { team: dg.team, name: dg.kicker.name, how, range: dg.range });
      this.ev('popup', { text: how === 'short' ? 'DROP GOAL FALLS SHORT' : 'DROP GOAL — WIDE!', team: dg.team });
      this.ev('groan');
    }

    // the ball carrying on after a score (no catches, no touch)
    deadBallFly(dt) {
      const b = this.ball;
      if (b.state !== 'air' && b.state !== 'loose') return;
      b.vz -= G * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      b.spin += dt * 12;
      if (b.z <= 0) {
        b.z = 0;
        if (b.vz < -1.2) { b.vz = -b.vz * 0.35; b.vx *= 0.6; b.vy *= 0.6; if (b.state === 'air') { b.state = 'loose'; this.ev('bounce', { x: b.x, y: b.y, v: b.vz }); } } else b.vz = 0;
      }
      if (b.z === 0) { const f = Math.exp(-2.2 * dt); b.vx *= f; b.vy *= f; }
      b.x = clamp(b.x, -6, F.L + 6); b.y = clamp(b.y, -6, F.W + 6);
    }

    // AI: take the drop goal? In range with a moment to set up: golden point, the last minutes when level or up to
    // 3 points down, the last play of the first half, or (rarely) an opportunist shot from right in front
    aiWantsDrop(c, nd) {
      if (nd < 3.2 || c.kic < 50) return false;
      const o = this.dropOdds(c);
      if (!o.inRange || o.range > 38 || o.half < 0.04 || (o.range < 13 && !this.timeUp && !this.golden)) return false; // that close: go for the try
      const diff = this.teams[c.team].score - this.teams[1 - c.team].score;
      const late = this.half >= 2 && (this.timeUp || this.periodLen() - this.clock < this.periodLen() * 0.2);
      let p = 0;
      if (this.golden) p = o.range < 32 ? 0.5 : 0.15;
      else if (late && diff >= -3 && diff <= 0) p = this.timeUp ? 0.85 : 0.25;
      else if (this.half === 1 && this.timeUp && o.range < 30) p = 0.4;
      else if (o.range < 28 && nd > 4.5 && Math.abs(c.y - 35) < 16) p = TUNE.dropOpp * (this.cpu(c.team) ? this.diff.kickIQ : 1);
      return p > 0 && this.rand() < p;
    }
    aiStartDrop(c) {
      // the strike error is decided now (kicking skill, difficulty); the window is judged at the strike
      const spread = 0.2 * (1.35 - c.kic / 100) * (this.cpu(c.team) ? this.diff.dropErr : 1);
      c.dropErr = (this.rand() - 0.5) * 2 * spread;
      c.dropSet = 0.42;
      this.ev('dropset', { team: c.team, name: c.name, range: Math.round(this.dropOdds(c).range) });
    }

    // ---------- AI carrier ----------
    aiCarrier(dt) {
      const c = this.ball.carrier;
      if (!c || this.isHuman(c) || c.held) return;
      const d = this.dir(c.team);
      // over the line already (see inGoalRun): round toward the posts to ground it
      if ((c.x - this.attackLine(c.team)) * d > 0) { c.tx = this.attackLine(c.team) + d * 4; c.ty = 35; c.sprint = true; return; }
      if (c.dropSet > 0) {
        // setting up the drop goal: a couple of steps, ball dropped onto the boot
        c.dropSet -= dt; c.tx = c.x + d * 2; c.ty = c.y; c.sprint = false;
        if (c.dropSet <= 0) this.dropGoal(c, this.dropOdds(c).center + (c.dropErr || 0));
        return;
      }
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
      const react = this.cpu(c.team) ? this.diff.react : 0.28;
      c.decT = 0.15 + react * this.rand();
      const toOwn = Math.abs(c.x - this.ownLine(c.team));
      const toTry = Math.abs(this.attackLine(c.team) - c.x);
      // game management after the hooter: the side in front (or anyone deep in his own half at half time) puts
      // the ball out to end it; a side chasing the game keeps it in hand — no aimless clearance
      const lead = this.teams[c.team].score - this.teams[1 - c.team].score;
      if (this.timeUp && !this.golden) {
        const endIt = this.half >= 2 ? lead > 0 : toOwn < F.MID - F.TRY_LO - 5;
        if (endIt && nd > 2.2) { this.kickTo(c, clamp(c.x + d * 12, F.TRY_LO + 3, F.TRY_HI - 3), c.y < 35 ? -5 : F.W + 5, 1.1, 'punt'); this.ev('kickdead', { team: c.team, name: c.name }); return; }
      }
      const chasing = this.half >= 2 && lead < 0 && (this.timeUp || this.periodLen() - this.clock < this.periodLen() * 0.3);
      // clearing kick under pressure near our own line (a box kick when the scrum-half has just picked up)
      if (toOwn < 24 && nd < 7 && !chasing && !this.timeUp && this.rand() < TUNE.clearKick) {
        const box = c.slot === 1 && c.fromRuck > 0;
        this.kick(c, 0.75 + this.rand() * 0.25, (35 - c.y) / 35 * 0.6, box ? 'box' : 'punt');
        return;
      }
      if (toTry < 4) return; // just go for the line
      // attacking kicks, more often from cleverer opponents
      const iq = this.cpu(c.team) ? this.diff.kickIQ : 1;
      if (toTry > 5 && this.aiWantsDrop(c, nd)) { this.aiStartDrop(c); return; }
      // 50:22: from the own half with time on the ball, a long raking kick to bounce out near their 22
      if (toOwn > 12 && (c.x - F.MID) * d < -2 && nd > 5 && c.kic >= 55 && this.rand() < TUNE.fifty22 * iq) {
        const ty = c.y < 35 ? 3 + this.rand() * 4 : F.W - 3 - this.rand() * 4;
        const tx = this.attackLine(c.team) - d * (17 + this.rand() * 13);
        if (Math.hypot(tx - c.x, ty - c.y) < 52 * (0.85 + c.kic / 400) * (1 - 0.08 * this.wetK)) {
          const err = (1.2 - c.kic / 100) * 3;
          this.kickTo(c, tx + (this.rand() - 0.5) * err, ty + (this.rand() - 0.5) * err, 2.3, 'punt');
          return;
        }
      }
      if (toTry < 50 && toTry > 8 && c.kic >= 60) {
        const ahead = opps.filter((o) => (o.x - c.x) * d > 0);
        const deep = ahead.some((o) => (o.x - c.x) * d > 12);
        const flat = ahead.filter((o) => (o.x - c.x) * d < 7).length;
        // chip over a flat rushing line with nobody at the back — landed in the gap, not in hands
        if (!deep && flat >= 2 && nd < 7 && nd > 2.5 && this.rand() < 0.05 * iq) {
          const spot = this.kickSpace(c, opps, 8 + this.rand() * 4);
          if (spot) { this.kickToSpot(c, spot, 'chip'); return; }
        }
        // grubber in behind a stacked defence close to the line, into the space behind it
        if (toTry < 22 && flat >= 3 && nd < 8 && this.rand() < 0.035 * iq) {
          const spot = this.kickSpace(c, opps, clamp(toTry - 6, 8, 18));
          if (spot) { this.kickToSpot(c, spot, 'grubber'); return; }
        }
        // cross-field kick to an unmarked winger on the far side
        const far = this.teamPlayers(c.team).find((m) => m !== c && (m.x - c.x) * d <= 0 && Math.abs(m.y - c.y) > 24 && (m.y < 10 || m.y > 60) && !opps.some((o) => dist(o, m) < 9)); // he must be onside (behind the kicker)
        if (far && toTry < 40 && this.rand() < 0.04 * iq) { this.kick(c, 0.6 + this.rand() * 0.3, 0, 'cross', far.y < 35 ? -1 : 1); return; }
      }
      if (nd < 3 && c.fendCd <= 0 && c.str > 1.15 && this.rand() < 0.35) { this.handOff(c); return; }
      if (nd < 3 && c.stepCd <= 0 && this.rand() < (this.cpu(c.team) ? 0.55 - this.diff.react : 0.3)) { this.sidestep(c, this.awaySide(c)); return; }
      const r = this.pickReceiver(c, 0, 'ai');
      if (!r || r._lane < 2) return;
      if (nd < TUNE.aiPassDist && r._open > 3 && this.rand() < 0.7) { this.pass(c, r); return; }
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
    setPieceMove(dt, inp, attTeam, x, committed) {
      const ins = this.liveIns(inp), d = this.dir(attTeam), gap = this.state === 'restart' ? this.restart.gap - 1 : 2.2;
      for (let t = 0; t < 2; t++) {
        if (!this.humanOn[t]) continue;
        const hc = this.hc[t], h = hc.controlled;
        // the attacking side is positioned by the AI; a committed defender too
        if (t === attTeam || (h && committed && committed.includes(h))) { hc.idleT = 1; ins[t] = {}; continue; }
        if (h && (h.x - x) * d < gap) {
          h.tx = x + d * (gap + 0.5); h.ty = h.y; h.sprint = true;
          hc.idleT = 1; ins[t] = {};
        }
      }
      this.moveAll(dt, ins, false);
    }

    ruckUpdate(dt, inp) {
      const r = this.ruck, d = this.dir(r.team);
      this.forHumans((t, i) => this.humanBreakdown(i));
      this.forHumans((t, i) => this.updateControl(r.team === t ? Object.assign({}, i, { switch: false }) : i, dt));
      const supp = this.nearest(this.teamPlayers(r.team), r, (p) => p !== r.sh && p !== r.tackled && p.down <= 0);
      // committed bodies: the support (two when securing), the jackaler, the counter-rucking pair
      const extra = supp ? [supp] : [];
      if (r.att === 'secure') { const s2 = this.nearest(this.teamPlayers(r.team), r, (p) => p !== r.sh && p !== r.tackled && p !== supp && p.down <= 0); if (s2) extra.push(s2); }
      this.setPieceTargets(r.x, r.y, r.team, r.sh, 2.2, extra);
      const defCommit = [];
      if (r.def === 'jackal' && r.jackal && !r.jackal.off) defCommit.push(r.jackal);
      // the counter-ruck drives in through the gate too: behind the ball, inside its width
      if (r.def === 'counter') defCommit.push(...this.teamPlayers(1 - r.team).filter((p) => p.down <= 0 && p.offside <= 0 && Math.abs(p.y - r.y) <= TUNE.gate + 1.5).sort((a, b) => dist(a, r) - dist(b, r)).slice(0, 2));
      for (const p of defCommit) { p.tx = r.x + d * 0.5; p.ty = r.y + (p === defCommit[1] ? 0.7 : 0); p.sprint = true; }
      r.commit = defCommit;
      this.offsideRetreat();
      this.setPieceMove(dt, inp, r.team, r.x, defCommit);
      const shReady = dist(r.sh, { x: r.x - d, y: r.y }) < 2.2;
      // ball speed scales with support numbers: bodies in close = quick ball, a lone half-back = slow ball,
      // and defenders over the ball slow the recycle. Slow ball lets the defence step up and compress.
      const near = (team) => this.players.filter((p) => p.team === team && !p.off && p !== r.tackled && p.down <= 0 && p.offside <= 0 && dist(p, r) < 3.5).length;
      const na = near(r.team), nd = near(1 - r.team);
      const base = r.att === 'quick' ? 0.45 : r.att === 'secure' ? 1.1 : 0.85;
      const wait = clamp(base - 0.15 * clamp(na - 1, 0, 2) + (na === 0 ? 0.35 : 0) + 0.08 * Math.max(0, nd - na), 0.3, 2.2);
      r.slow = wait >= base + 0.15;
      r.fast = wait <= base - 0.12;
      if ((this.stateT > wait && shReady) || this.stateT > 3.0) {
        if (this.timeUp && this.clock > this.periodLen() + 25) { this.endHalf(); return; }
        const defTeam = 1 - r.team;
        let receiver = r.sh;
        const pen = this.rand();
        if (pen < 0.03) {
          // penalty: defenders offside / not releasing (more often), or the attack holding on
          const toAtt = pen < 0.021;
          const culprit = toAtt ? this.nearest(this.teamPlayers(defTeam), r) : r.tackled;
          this.concede(toAtt ? defTeam : r.team, toAtt ? 'OFFSIDE' : 'HOLDING ON', r.x, r.y, culprit);
          return;
        }
        // passive steal chance (opponents' skill, and an isolated ball carrier), then the active contest
        const sec = r.att === 'secure' ? 0.4 : r.att === 'quick' ? 1.4 : 1;
        let steal = clamp((this.cpu(1 - r.team) ? this.diff.turnover : 0.035) * 0.6 + 0.02 * Math.max(0, nd - na), 0, 0.1) * sec;
        let how = 'TURNOVER!';
        if (r.def === 'jackal' && r.jackal && !r.jackal.off) {
          const j = r.jackal;
          // over the ball: technique and strength against the support arriving; or caught with hands in the ruck
          const pj = clamp(0.24 + (j.tac - 75) * 0.006 + (j.str - 1) * 0.35 - 0.05 * Math.max(0, na - 1) + 0.06 * this.momK(defTeam), 0.06, 0.5) * sec;
          const u = this.rand();
          if (u < 0.12 - (j.tac - 75) * 0.002) { this.concede(defTeam, 'HANDS IN THE RUCK', r.x, r.y, j); return; }
          if (u < 0.12 + pj) {
            if (this.rand() < 0.5) { j.st.turnovers++; this.stats[defTeam].turnovers++; this.ev('steal', { team: defTeam, name: j.name }); this.concede(r.team, 'HOLDING ON', r.x, r.y, r.tackled); return; }
            steal = 1; how = 'JACKAL TURNOVER!';
          } else j.down = 0.5; // beaten off the ball
        } else if (r.def === 'counter') {
          // drive over the ball: numbers win it
          const pc = clamp(0.13 + 0.06 * (nd - na), 0.04, 0.4) * sec;
          if (this.rand() < pc) { steal = 1; how = 'COUNTER-RUCK WON!'; }
        }
        if (this.rand() < steal) {
          receiver = r.def === 'jackal' && r.jackal && !r.jackal.off ? r.jackal : this.nearest(this.teamPlayers(defTeam), r, (p) => p.down <= 0) || r.sh;
          receiver.down = 0; receiver.st.turnovers++;
          this.stats[defTeam].turnovers++;
          this.bump(defTeam, 0.2);
          this.ev('popup', { text: how, team: defTeam });
          this.ev('cheer', { team: defTeam });
          this.ev('turnover', { team: defTeam, name: receiver.name, kind: r.def || 'ruck' });
        } else {
          for (const p of this.teamPlayers(defTeam)) p.cooldown = Math.max(p.cooldown, r.att === 'quick' ? 0.05 : 0.2);
          // a failed counter-ruck leaves two defenders on the floor
          if (r.def === 'counter') for (const p of defCommit) p.down = Math.max(p.down, 0.6);
        }
        this.state = 'play';
        this.stateT = 0;
        this.tempo = { team: r.team, slow: !!r.slow };
        this.giveBall(receiver, 'ruck');
        // quick recycle: with fast ball and a scattered defence the half-back sweeps it off the floor to the first man
        if (r.fast && !this.isHuman(receiver) && this.state === 'play') this.ruckPop(receiver);
      }
    }

    // the pop pass off the top of a fast ruck: only when the defence is nowhere near the half-back
    ruckPop(sh) {
      const opp = this.nearest(this.teamPlayers(1 - sh.team), sh, (o) => o.down <= 0);
      if (opp && dist(opp, sh) < TUNE.popDist) return;
      const r = this.pickReceiver(sh, 0, 'ai');
      if (r && r._lane >= 2 && r._open > 4.5) this.pass(sh, r);
    }

    // the quick throw-in window: open from the moment the ball finds touch until it closes or is used
    quickWindow(r) { return !!(r && r.kind === 'LINEOUT' && r.quick && !r.quick.done && r.quick.t > 0); }

    restartUpdate(dt, inp) {
      const r = this.restart, d = this.dir(r.team);
      // at a lineout SPACE / J / K call (or read) the throw: they must not switch player
      this.forHumans((t, i) => this.updateControl(r.kind === 'LINEOUT' ? Object.assign({}, i, { switch: false }) : i, dt));
      // while the quick throw-in window is open the man at the ball is the one under control
      for (let t = 0; t < 2; t++) {
        if (!this.humanOn[t]) continue;
        const hcT = this.hc[t].controlled;
        if (r.team === t) {
          const qw = this.quickWindow(r) && r.quick.thrower && !r.quick.thrower.off;
          this.setControlled(qw ? r.quick.thrower : r.rec);
        } else if (hcT && hcT.bind) this.setControlled(this.nearest(this.teamPlayers(t), r, (p) => !p.bind) || hcT);
      }
      const packed = r.packs[0].concat(r.packs[1]);
      const lineout = r.kind === 'LINEOUT', scrum = r.kind === 'SCRUM';
      // the receiving point: behind the scrum, or the jumper in the lineout
      const rx = scrum ? r.x - d * 2.6 : r.x - d, ry = r.y;
      this.setPieceTargets(rx + d, ry, r.team, lineout ? null : r.rec, r.gap, packed);
      // a penalty option chosen: the taker (or the kicker) goes to the mark first
      if (r.kind === 'PENALTY' && r.taker && r.choice) {
        const tk = r.taker, m = this.penSpot(r);
        tk.tx = m.x; tk.ty = m.y; tk.sprint = dist(tk, m) > 3;
      }
      const side = r.y < 35 ? 1 : -1;
      for (let t = 0; t < 2; t++) {
        const td = t === r.team ? -d : d;
        r.packs[t].forEach((p, i) => {
          if (scrum) { p.tx = r.x + td * (0.7 + (i === 1 ? 0 : 0.35)); p.ty = r.y + (i - 1) * 0.8; }
          else { p.tx = r.x + td * 0.6; p.ty = r.y + side * (3 + i * 2.2); }
          p.sprint = dist(p, { x: p.tx, y: p.ty }) > 4;
        });
      }
      // the thrower stands just off the field at the mark
      const th = lineout && r.thrower && !r.thrower.off ? r.thrower : null;
      if (th) { th.tx = r.x; th.ty = r.y < 35 ? -0.4 : F.W + 0.4; th.sprint = dist(th, { x: th.tx, y: th.ty }) > 4; }
      // the quick throw-in window: the nearest man runs to the ball at touch and the side with the
      // throw may sling it straight back in before the lineout forms (decided before the move step,
      // so the thrower actually runs to the ball)
      let quickOpen = false;
      if (lineout && r.quick && !r.quick.done) {
        this.quickThrowUpdate(dt, inp, r);
        if (this.state !== 'restart') return;   // taken (or the defence pinged): play on
        quickOpen = !r.quick.done;               // still open: no lineout forms yet
      }
      this.setPieceMove(dt, inp, r.team, r.x);
      if (quickOpen) return;
      if (r.kind === 'PENALTY' && this.penaltyChoice(r, inp)) return;
      for (const p of packed) {
        if (dist(p, { x: p.tx, y: p.ty }) > 0.8) continue;
        if (scrum) { p.fx = p.team === r.team ? d : -d; p.fy = 0; } else { p.fx = 0; p.fy = -side; }
      }
      const onside = this.teamPlayers(1 - r.team).every((p) => p.bind || (p.x - r.x) * d > Math.min(4, r.gap - 1));
      const ready = lineout ? r.packs[r.team].every((p) => dist(p, { x: p.tx, y: p.ty }) < 1.5) : dist(r.rec, { x: rx, y: ry }) < 2.5;
      const hold = packed.length ? 2.2 : r.kind === 'PENALTY' && this.humanOn[r.team] ? 3.2 : 1.6;
      if (lineout && r.packs[r.team].length) { this.lineoutUpdate(dt, inp, r, ready && onside); return; }
      // scrum: packs square up, then the ball goes into the tunnel and the hookers strike for it
      // (own formation gate — the packs bound at their marks and the half-back behind; a straggler
      // in the backline does not hold up the feed, the exit cooldown covers him)
      if (scrum && (((this.stateT > 1.6 && ready && packed.every((p) => dist(p, { x: p.tx, y: p.ty }) < 1.2)) || this.stateT > 3.4))) {
        if (!r.sc) {
          r.sc = { phase: 'feed', t: 0, q: 0, wheel: false, human: this.humanOn[r.team] };
          Object.assign(this.ball, { x: r.x - d * 0.8, y: r.y, z: 0.35, state: 'anim', carrier: null, target: null });
          this.ev('scrum', { team: r.team, x: r.x, y: r.y });
        }
        this.scrumFeed(dt, inp, r, rx);
        return;
      }
      if (!scrum && ((this.stateT > hold && onside && ready) || this.stateT > 4.5)) {
        if (r.kind === '22 DROP-OUT' || r.kind === 'GOAL-LINE DROP-OUT') {
          // sevens law: the drop-out is a drop kick from the 22, not a run-out — long chase back
          for (const p of this.teamPlayers(1 - r.team)) p.cooldown = Math.max(p.cooldown, 0.6);
          for (const p of this.players) p.bind = null;
          this.state = 'play';
          this.stateT = 0;
          this.ev('restart', { team: r.team, x: r.x, y: r.y });
          this.kick(r.rec, 0.5 + this.rand() * 0.3, (this.rand() - 0.5) * 0.35, 'dropout');
          return;
        }
        for (const p of this.teamPlayers(1 - r.team)) p.cooldown = Math.max(p.cooldown, p.bind ? 0.9 : 0.6);
        for (const p of packed) p.bind = null;
        this.state = 'play';
        this.stateT = 0;
        if (scrum) { this.ball.x = rx; this.ball.y = ry; }
        this.ev(lineout ? 'lineout' : scrum ? 'scrum' : 'restart', { team: r.team, x: r.x, y: r.y });
        this.giveBall(r.rec, 'restart');
      }
    }

    // ---------- the quick throw-in ----------
    // A small window after a kick to touch: the throwing side's nearest man goes to the ball and may
    // sling it back in before the lineout forms. The defence must be back 5 m — anyone inside it may
    // not interfere, and at the old restart penalty cadence is pinged. The AI weighs the numbers; the
    // human has the thrower under control and presses pass within the window.
    quickThrowUpdate(dt, inp, r) {
      const q = r.quick, human = this.humanOn[r.team];
      inp = this.liveIns(inp)[r.team] || {};
      q.t -= dt;
      const th = q.thrower;
      if (th && !th.off) { th.tx = r.x; th.ty = clamp(r.y, 2, 68); th.sprint = true; }
      if (!q.decided && this.stateT > 0.35) {
        q.decided = true;
        if (!human) q.aiTake = this.aiWantsQuickThrow(r);
        // a thrower already on his way earns the time to reach the ball (a one-shot budget, capped)
        if (th && !th.off && (human ? dist(th, r) < 14 : q.aiTake)) q.t = Math.max(q.t, Math.min(4.2, (dist(th, r) - 0.8) / 8 + 1.2));
      }
      if (!human && q.decided && !q.aiTake) { q.done = true; return; } // not on: form the lineout
      if (q.t <= 0) { q.done = true; return; }
      if (!th || th.off || dist(th, r) > 1.0) return; // he has to be at the ball to throw it in
      if (human) {
        if (inp.passSmart && this.stateT > 0.25) { this.consumeT(r.team, 'passSmart'); this.quickThrow(r, th); }
      } else if (q.aiTake) this.quickThrow(r, th);
    }

    // the AI takes it when the defence is not on the ball at the mark and the numbers favour going
    // now: runners to throw to within reach, only the chasers close enough to smother it counted
    aiWantsQuickThrow(r) {
      const defs = this.teamPlayers(1 - r.team).filter((p) => p.down <= 0);
      const near = this.nearest(defs, r);
      if (near && dist(near, r) < 4) return false;   // the defence is on the ball: no quick throw
      const thrower = r.quick.thrower;
      const atts = this.teamPlayers(r.team).filter((p) => p !== thrower && p.down <= 0 && dist(p, r) < 15).length;
      const nd = defs.filter((p) => dist(p, r) < 8).length;
      return atts >= nd && this.rand() < 0.85;
    }

    quickThrow(r, th) {
      r.quick.done = true;
      for (const p of this.players) p.bind = null;
      const defTeam = 1 - r.team;
      // not back 5 m: they may not interfere with the throw for a beat, and at the penalty cadence
      // the whistle goes against them
      const close = this.teamPlayers(defTeam).filter((p) => dist(p, r) < 5);
      for (const p of close) { p.offside = 0.9; this.ev('offside', { team: p.team, id: p.id, name: p.name, x: p.x, y: p.y, kind: 'quick5m' }); }
      if (close.length && this.rand() < 0.05) { this.concede(defTeam, 'NOT BACK 5 METRES', r.x, r.y, close[0]); return; }
      this.place(th, r.x - this.dir(r.team) * 0.5, clamp(r.y, 2, 68));
      this.state = 'play';
      this.stateT = 0;
      this.stats[r.team].quickthrows++;
      this.ev('quickthrow', { team: r.team, x: r.x, y: r.y, name: th.name });
      this.ev('popup', { text: 'QUICK THROW!', team: r.team });
      this.giveBall(th, 'restart');
      // the throw itself: flat to the best-placed team-mate, never forward
      const m = this.pickReceiver(th, 0, 'ai');
      if (m) this.pass(th, m);
    }

    // ---------- the scrum feed ----------
    // The packs form square, then the ball goes into the tunnel and the hookers strike for it.
    // Feeding as the packs settle is a clean strike; too early (packs not square) or dawdling on the
    // feed telegraphs it and gives the opposition hooker a chance against the head. A wheel turns
    // the scrum — no reset, just slower ball away. State in r.sc for the HUD / tests.
    scrumFeed(dt, inp, r, rx) {
      const sc = r.sc, d = this.dir(r.team), b = this.ball;
      sc.t += dt;
      this.setPieceMove(dt, inp, r.team, r.x);
      const fin = this.liveIns(inp)[r.team] || {};   // the feeding side's input
      if (sc.phase === 'feed') {
        // feed quality: the settled window after the packs engage, decaying if the half-back dawdles
        const quality = (t) => (t < 0.18 ? 0.45 : t < 0.95 ? 1 : clamp(1 - (t - 0.95) * 0.38, 0.45, 1));
        if (sc.human) {
          if (fin.passSmart || fin.confirm) { this.consumeT(r.team, 'passSmart'); sc.q = quality(sc.t); sc.phase = 'strike'; sc.t = 0; }
          else if (sc.t > 3.2) { sc.q = 0.45 + this.rand() * 0.15; sc.phase = 'strike'; sc.t = 0; }
        } else if (sc.t > 0.45 + this.rand() * 0.35) { sc.q = 0.6 + this.rand() * 0.35; sc.phase = 'strike'; sc.t = 0; }
        return;
      }
      // the strike: the ball hooked back through the tunnel to the back of the row
      const u = Math.min(1, sc.t / 0.4);
      b.x = r.x - d * 0.8 + (rx - (r.x - d * 0.8)) * u;
      b.y = r.y + Math.sin(u * Math.PI) * 0.3;
      b.z = 0.3;
      if (u < 1) return;
      if (this.rand() < TUNE.scrumWheel) { sc.wheel = true; this.ev('scrumwheel', { team: r.team, x: r.x, y: r.y }); }
      const str = (t) => r.packs[t].reduce((s, p) => s + p.str, 0) / Math.max(1, r.packs[t].length);
      const strike = clamp(0.62 + 0.36 * sc.q + 0.12 * (str(r.team) - str(1 - r.team)) - (sc.wheel ? 0.12 : 0), 0.45, 0.97);
      const won = this.rand() < strike;
      for (const p of this.teamPlayers(won ? 1 - r.team : r.team)) p.cooldown = Math.max(p.cooldown, p.bind ? 0.9 : 0.6);
      for (const p of r.packs[0].concat(r.packs[1])) p.bind = null;
      this.state = 'play';
      this.stateT = 0;
      r.sc = null;
      if (won) {
        this.giveBall(r.rec, 'restart');
        if (sc.wheel) this.tempo = { team: r.team, slow: true };
      } else {
        // against the head: heeled back on the wrong side, their half-back is onto it
        const sh = this.nearest(this.teamPlayers(1 - r.team), r, (p) => p.down <= 0) || r.rec;
        sh.down = 0; sh.st.turnovers++;
        this.stats[1 - r.team].turnovers++;
        this.bump(1 - r.team, 0.18);
        this.ev('scrumsteal', { team: 1 - r.team, name: sh.name, x: r.x, y: r.y });
        this.ev('popup', { text: 'AGAINST THE HEAD!', team: 1 - r.team });
        this.ev('cheer', { team: 1 - r.team });
        this.giveBall(sh, 'restart');
      }
    }

    // ---------- lineout throw ----------
    // J front · SPACE middle · K back (pad LB / A / RB): -1 when nothing is pressed
    lineoutKey(inp) { return inp.passUp ? 0 : inp.passDown ? 2 : inp.passSmart || inp.confirm ? 1 : -1; }

    // form up -> call (the thrower's rhythm sweeps a timing bar; the throwing side picks a jumper, the defence guesses
    // which one to contest) -> the throw in flight -> the contest in the air. A crooked throw (timing at either end of
    // the bar) is "not straight": scrum to the other side on the 15 m line. r.lo is read by the HUD.
    lineoutUpdate(dt, inp, r, ready) {
      const att = r.packs[r.team], def = r.packs[1 - r.team], b = this.ball;
      const lo = r.lo || (r.lo = { phase: 'form', t: 0, call: -1, read: -1, q: 0, marker: -1, T: 0.35, humanAtt: this.humanOn[r.team], humanDef: this.humanOn[1 - r.team] });
      const lins = this.liveIns(inp), ain = lins[r.team] || {}, din = lins[1 - r.team] || {};
      const inward = r.y < 35 ? 1 : -1, touchY = r.y < 35 ? -0.4 : F.W + 0.4;
      const th = r.thrower && !r.thrower.off ? r.thrower : null;
      lo.t += dt;
      if (lo.phase === 'form') {
        const thReady = !th || dist(th, { x: r.x, y: touchY }) < 1.3;
        // anyone still on his way gets the time to jog in (only a hopeless straggler is set at his mark, at 7 s)
        const late = att.concat(def).some((p) => dist(p, { x: p.tx, y: p.ty }) > 2) || (th && dist(th, { x: r.x, y: touchY }) > 2);
        if ((this.stateT > 1.1 && ready && thReady && !late) || (this.stateT > 3.8 && !late) || this.stateT > 7) {
          lo.phase = 'call'; lo.t = 0;
          // stragglers (a lineout far from where the forwards were) are set at their marks rather than thrown to from 40 m
          for (const p of att.concat(def)) if (dist(p, { x: p.tx, y: p.ty }) > 2) { this.place(p, p.tx, p.ty); p.fx = 0; p.fy = -inward; }
          if (th) { this.place(th, r.x, touchY); th.fx = 0; th.fy = inward; }
          this.consumeT(0, 'passSmart', 'passUp', 'passDown'); this.consumeT(1, 'passSmart', 'passUp', 'passDown');
          this.ev('lineoutcall', { team: r.team, human: lo.humanAtt, read: lo.humanDef });
        }
        return;
      }
      if (lo.phase === 'call') {
        // ball held up over the thrower's head
        const hx = th ? th.x : r.x, hy = th ? th.y + inward * 0.25 : r.y < 35 ? 0 : F.W;
        if (th) { th.tx = th.x; th.ty = th.y; }
        Object.assign(b, { x: hx, y: hy, z: 2.15, state: 'anim', vx: 0, vy: 0, vz: 0, carrier: null, target: null });
        // the thrower's rhythm: a marker sweeping the timing bar end to end (centre = a perfect, straight throw)
        const ph = (lo.t / 1.3) % 1;
        lo.marker = ph < 0.5 ? -1 + ph * 4 : 3 - ph * 4;
        if (lo.humanDef && lo.read < 0) {
          const k = this.lineoutKey(din);
          if (k >= 0 && def.length) { lo.read = Math.min(k, def.length - 1); this.consumeT(1 - r.team, 'passSmart', 'passUp', 'passDown'); this.ev('lineoutread', { team: 1 - r.team, read: lo.read }); }
        }
        let call = -1, q = 0;
        if (lo.humanAtt) {
          const k = lo.t > 0.12 ? this.lineoutKey(ain) : -1;
          if (k >= 0) { call = k; q = 1 - Math.abs(lo.marker); this.consumeT(r.team, 'passSmart', 'passUp', 'passDown'); }
          else if (lo.t > 4.5) { call = 1; q = 0.55; } // nobody called it: the thrower finds the middle himself
        } else if (lo.t > (lo.humanDef ? 1.6 : 0.6)) {
          const u = this.rand();
          call = u < 0.3 ? 0 : u < 0.72 ? 1 : 2;
          const crooked = this.cpu(r.team) ? this.diff.loCrooked : 0.045;
          q = this.rand() < crooked ? 0.05 : 0.4 + this.rand() * 0.6;
        }
        if (call < 0) return;
        lo.call = Math.min(call, att.length - 1); lo.q = q;
        this.stats[r.team].lineouts++;
        if (q < 0.12) {
          this.ev('notstraight', { team: r.team, x: r.x, y: r.y });
          this.ev('popup', { text: 'NOT STRAIGHT!', team: 1 - r.team });
          for (const p of this.players) p.bind = null;
          this.startRestart(1 - r.team, r.x, r.y < 35 ? 15 : F.W - 15, 'SCRUM');
          return;
        }
        // the defence's guess (a human defender who called nothing leaves it to the pack: a blind guess)
        if (lo.read < 0 && def.length) {
          const rd = this.cpu(1 - r.team) ? this.diff.loRead : 0.3;
          const c = Math.min(lo.call, def.length - 1);
          if (lo.humanDef) lo.read = Math.floor(this.rand() * def.length);
          else if (this.rand() < rd || def.length < 2) lo.read = c;
          else lo.read = (c + 1 + Math.floor(this.rand() * (def.length - 1))) % def.length; // guessed wrong
        }
        const j = att[lo.call];
        lo.phase = 'throw'; lo.t = 0; lo.T = 0.3 + lo.call * 0.07;
        lo.sx = hx; lo.sy = hy;
        Object.assign(b, { x: hx, y: hy, z: 2.15, state: 'air', kicked: false, target: j, carrier: null, lastTeam: r.team, tx: j.x, ty: j.y, drop: null, kickFrom: null });
        b.vx = (j.x - hx) / lo.T; b.vy = (j.y - hy) / lo.T; b.vz = 0;
        if (th) { th.passAnim = 0.35; th.passSide = 1; }
        this.ev('lineoutthrow', { team: r.team, call: lo.call, q, read: lo.read });
        return;
      }
      if (lo.phase === 'throw') {
        // the throw: a flat spiral up to the jumper's hands
        const j = att[lo.call], u = Math.min(1, lo.t / lo.T);
        b.x = lo.sx + (j.x - lo.sx) * u; b.y = lo.sy + (j.y - lo.sy) * u;
        b.z = 2.15 + (3.4 - 2.15) * u + Math.sin(u * Math.PI) * 0.7;
        b.spin += dt * 20;
        if (u < 1) return;
        // the contest in the air: a read jumper competes (timing of the throw, power and hands against tackling);
        // an unchallenged one almost always takes it, a scruffy throw is sometimes knocked on
        const rv = lo.read >= 0 ? def[lo.read] : null, contested = !!rv && lo.read === lo.call;
        const pw = contested ? clamp(0.48 + 0.4 * lo.q + (j.str - rv.str) * 0.5 + (j.han - rv.tac) * 0.004, 0.15, 0.9) : 0.92 + 0.07 * lo.q;
        const won = this.rand() < pw;
        for (const p of this.players) p.bind = null;
        this.state = 'play'; this.stateT = 0;
        lo.phase = 'done';
        if (won) {
          for (const p of this.teamPlayers(1 - r.team)) p.cooldown = Math.max(p.cooldown, 0.8);
          this.stats[r.team].lineoutsWon++;
          this.ev('lineout', { team: r.team, x: r.x, y: r.y, call: lo.call, contested, name: j.name });
          this.giveBall(j, 'restart');
        } else if (contested) {
          for (const p of this.teamPlayers(r.team)) p.cooldown = Math.max(p.cooldown, 0.8);
          this.stats[1 - r.team].lineoutSteals++; this.stats[1 - r.team].turnovers++; rv.st.turnovers++;
          this.bump(1 - r.team, 0.15);
          this.ev('lineoutsteal', { team: 1 - r.team, name: rv.name, x: r.x, y: r.y });
          this.ev('popup', { text: 'LINEOUT STOLEN!', team: 1 - r.team });
          this.ev('cheer', { team: 1 - r.team });
          this.giveBall(rv, 'restart');
        } else this.knockOn(r.team, j.x, j.y, 'lineout');
      }
    }

    // penalty options: tap and go before the defence is back 10 m, kick for touch (lineout to us), or set up the play
    penSpot(r) { const d = this.dir(r.team); return { x: r.x - d * (r.choice === 'touch' ? 0.6 : 0.3), y: r.y }; }
    penaltyChoice(r, inp) {
      if (r.choice) return this.penaltyExecute(r);
      const human = this.humanOn[r.team];
      if (human) inp = this.liveIns(inp)[r.team] || {};
      const d = this.dir(r.team), toTry = Math.abs(this.attackLine(r.team) - r.x);
      let choice = null;
      if (human) {
        if (this.stateT > 0.3 && inp.confirm) choice = 'tap';
        else if (this.stateT > 0.3 && inp.dive) choice = 'touch';
      } else if (this.stateT > 0.55 && !r.aiDone) {
        r.aiDone = true;
        const u = this.rand();
        if (toTry > 45 && u < 0.45) choice = 'touch';
        else if (u < (toTry < 30 ? 0.45 : 0.25)) choice = 'tap';
      }
      if (!choice) return false;
      // the tap: the man on the mark (usually the receiver), else the nearest free player; the touch kick: the best boot.
      // He runs to the mark — nobody is moved there by magic — and the option is taken when he gets there
      const free = (p) => !p.bind && p.down <= 0 && !p.off;
      const taker = choice === 'tap'
        ? (r.rec && free(r.rec) && dist(r.rec, r) < 3 ? r.rec : this.nearest(this.teamPlayers(r.team), r, free))
        : this.teamPlayers(r.team).reduce((a, b) => (b.kic > a.kic ? b : a));
      if (!taker) return false;
      r.choice = choice; r.taker = taker;
      if (choice === 'tap') { r.rec = taker; this.setControlled(taker); }
      return this.penaltyExecute(r);
    }

    penaltyExecute(r) {
      const d = this.dir(r.team), taker = r.taker, choice = r.choice, spot = this.penSpot(r);
      if (dist(taker, spot) > (choice === 'tap' ? 0.55 : 0.3) && this.stateT < 12) return true; // still on his way
      if (choice === 'tap') {
        taker.vx = d * 3; taker.vy = 0;
        // anyone still inside 10 m must retreat before tackling
        for (const p of this.teamPlayers(1 - r.team)) if (dist(p, r) < 10) p.cooldown = Math.max(p.cooldown, 0.7);
        for (const p of this.players) p.bind = null;
        this.state = 'play'; this.stateT = 0;
        this.ev('quicktap', { team: r.team, name: taker.name });
        this.ev('popup', { text: 'QUICK TAP!', team: r.team });
        this.giveBall(taker, 'tap');
        return true;
      }
      // kick to touch: aim for the nearer touchline, 20-30 m upfield
      const kicker = taker;
      for (const p of this.players) p.bind = null;
      kicker.vx = kicker.vy = 0; kicker.tx = kicker.x; kicker.ty = kicker.y;
      const ty = r.y < 35 ? -4 : F.W + 4;
      const gain = clamp(18 + kicker.kic / 6, 16, 34) * (1 - 0.08 * this.wetK);
      const tx = clamp(r.x + d * gain, F.TRY_LO + 6, F.TRY_HI - 6);
      this.state = 'play'; this.stateT = 0;
      Object.assign(this.ball, { carrier: null, x: kicker.x, y: kicker.y });
      this.kickTo(kicker, tx, ty, 1.9, 'touch');
      this.ball.penTouch = r.team;
      this.ev('popup', { text: 'KICK TO TOUCH', team: r.team });
      return true;
    }

    convUpdate(dt, inp) {
      const cv = this.conv, b = this.ball;
      if (cv.human) inp = this.liveIns(inp)[cv.team] || {};
      this.idleTargets(0);
      this.moveAll(dt, {}, true);
      const d = this.dir(cv.team);
      if (cv.phase === 'aim') {
        cv.marker = Math.sin(this.stateT * 2.7);
        const go = cv.human ? (inp.confirm && this.stateT > 0.4) || this.stateT > 9 : this.stateT > 1.6;
        if (go) {
          let m = cv.marker;
          if (cv.human) {
            // judge the meter the player was looking at when the key went down (inp.convAt = the stateT on screen at the
            // key event, sampled by main.js), with a short grace window back from it: the best marker inside it counts
            const at = inp.confirm && inp.convAt != null && inp.convAt <= this.stateT + 1e-6 && inp.convAt > this.stateT - 0.5 ? inp.convAt : this.stateT;
            m = Math.sin(at * 2.7);
            for (let i = 1; i <= 8; i++) { const mi = Math.sin((at - TUNE.convGrace * i / 8) * 2.7); if (Math.abs(mi) < Math.abs(m)) m = mi; }
            cv.marker = m;
            cv.aimGood = Math.abs(m) < cv.zone;
          } else {
            const base = this.cpu(cv.team) ? this.diff.conv : 0.7;
            cv.aimGood = this.rand() < Math.min(0.97, base * (0.5 + (cv.zone / 0.3) * 0.5));
          }
          // the flight is aimed from the intended outcome; the result itself is read where the ball crosses the try-line plane
          const miss = cv.aimGood ? 0 : (cv.human ? Math.sign(m) || 1 : this.rand() < 0.5 ? -1 : 1) * (3.6 + this.rand() * 3);
          cv.gy = 35 + (cv.aimGood ? (this.rand() - 0.5) * 2 : miss);
          // off the boot, just in front of the kicker (not from the mark he stands behind)
          const k = cv.kicker;
          if (k) { cv.sx = k.x + d * 0.55; cv.sy = k.y; }
          // a straight line through the aim point on the plane, carried on 4 m beyond it
          const L = Math.max(1, Math.abs(cv.gx - cv.sx));
          cv.ex = cv.sx + (cv.gx - cv.sx) * (L + 4) / L;
          cv.ey = cv.sy + (cv.gy - cv.sy) * (L + 4) / L;
          cv.result = null; cv.cross = null;
          cv.phase = 'flight';
          cv.ft = 0; cv.kt = 0;
          b.state = 'anim';
          b.x = cv.sx; b.y = cv.sy; b.z = 0.3;
          this.ev('kick', { x: cv.x, y: cv.y, team: cv.team, kind: 'conversion', name: cv.kicker && cv.kicker.name });
        }
      } else if (cv.phase === 'flight') {
        cv.ft += dt; cv.kt += dt;
        const T = TUNE.convFlight, u = Math.min(1, cv.ft / T);
        const px = b.x, py = b.y, pz = b.z;
        b.x = cv.sx + (cv.ex - cv.sx) * u;
        b.y = cv.sy + (cv.ey - cv.sy) * u;
        b.z = 0.3 + u * 4.2 + Math.sin(u * Math.PI) * 6;
        b.spin += dt * 14;
        // resolved at the plane, like drop goals: between the posts (5.6 m) and over the bar (3 m)
        if (cv.result == null && (b.x - cv.gx) * d >= 0) {
          const f = Math.abs(px - b.x) > 1e-6 ? (cv.gx - px) / (b.x - px) : 1;
          const cy = py + (b.y - py) * f, cz = pz + (b.z - pz) * f;
          cv.result = Math.abs(cy - 35) < 2.8 && cz > 3;
          cv.cross = { y: cy, z: cz };
        }
        if (u >= 1) {
          cv.phase = 'done';
          cv.ft = 0;
          if (cv.result == null) cv.result = false;
          // it carries on falling from the flight's end velocity (no stop in mid-air)
          b.vx = (cv.ex - cv.sx) / T; b.vy = (cv.ey - cv.sy) / T; b.vz = (4.2 - 6 * Math.PI) / T;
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
        cv.ft += dt; cv.kt += dt;
        if (b.z > 0 || b.vz > 0) {
          b.x += b.vx * dt; b.y += b.vy * dt;
          b.vz -= 9.8 * dt; b.z += b.vz * dt;
          b.spin += dt * 10;
          if (b.z <= 0) { b.z = 0; b.vz = Math.abs(b.vz) > 2 ? -b.vz * 0.35 : 0; b.vx *= 0.5; b.vy *= 0.5; }
        }
        if (cv.ft > 1.4) this.afterConversion();
      }
    }
  }

  // this.controlled, this.buf, ... read and write the current human side's context (this.hc[this.hT]).
  // Objects made with Object.create(game) (replay / online proxies) get their own value on write instead.
  for (const k of HUMAN_CTX) {
    Object.defineProperty(Game.prototype, k, {
      configurable: true,
      get() { return this.hc[this.hT][k]; },
      set(v) {
        if (!Object.prototype.hasOwnProperty.call(this, 'hc')) Object.defineProperty(this, k, { value: v, writable: true, configurable: true, enumerable: true });
        else this.hc[this.hT][k] = v;
      },
    });
  }

  const api = { Game, F, SLOT_Y, DIFF, TUNE, buildLineup, DEFAULT_TEAMS };
  root.Rugby = Object.assign(root.Rugby || {}, api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
