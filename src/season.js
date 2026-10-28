// TOP 14 SEASON: league logic. No DOM. Works headless in Node (module.exports) and in the browser (Rugby.Season).
// Pick a club, play a round-robin league (short: 8 clubs / 7 rounds, full: all 14 clubs / 13 rounds), then the
// top four go to the play-offs (semi-finals 1v4 and 2v3, then the Final for the Shield).
// The player's matches are played for real (or simulated on request); every other fixture is simulated from team
// ratings with a seeded RNG, so a season is fully reproducible from its saved state.
(function (root) {
  'use strict';
  const R = (root.Rugby = root.Rugby || {});

  // ---------- seeded randomness ----------
  function mulberry(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  const rngFor = (seed, salt) => mulberry((seed ^ hash(String(salt))) >>> 0);
  function shuffle(arr, rnd) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  // ---------- rules and prizes ----------
  const tr = (f, e, v) => (R.I18n ? R.I18n.tr(f, e, v) : (v ? e.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m)) : e));
  const LENGTHS = {
    short: { teams: 8, get label() { return tr('Saison courte', 'Short season'); }, get blurb() { return tr('8 clubs · 7 journées', '8 clubs · 7 rounds'); } },
    full: { teams: 14, get label() { return tr('Saison complète', 'Full season'); }, get blurb() { return tr('Les 14 clubs · 13 journées', 'All 14 clubs · 13 rounds'); } },
  };
  // Top 14 style points: win 4, draw 2, +1 for 4 tries or more, +1 for a defeat by 7 points or fewer
  const PTS = { win: 4, draw: 2, tryBonus: 1, tryBonusAt: 4, loseBonus: 1, loseBonusWithin: 7 };
  const PRIZE = { win: 30, draw: 12, simWin: 15, simDraw: 6, semiWin: 120 };
  // end-of-season rewards by outcome (a pack opens for free when collected)
  const REWARDS = {
    champion: { credits: 700, pack: 'gold', get label() { return tr('Champions', 'Champions'); } },
    final: { credits: 300, pack: 'silver', get label() { return tr('Finalistes battus', 'Beaten finalists'); } },
    semi: { credits: 180, pack: 'silver', get label() { return tr('Demi-finalistes', 'Semi-finalists'); } },
    top: { credits: 120, pack: 'bronze', get label() { return tr('Première moitié', 'Top half'); } },
    bottom: { credits: 60, pack: null, get label() { return tr('Seconde moitié', 'Bottom half'); } },
  };
  const PLAYOFF = 4;

  // ---------- team lookup (overridable for tests) ----------
  const lookup = (id) => (R.resolveTeam ? R.resolveTeam(id) : null) || { id, name: id, short: id, rating: 75 };
  const ratingOf = (id) => lookup(id).rating || 75;
  const clubs = () => (R.ALL_TEAMS || []).filter((t) => t.league === 'top14');

  // ---------- match simulation (same model as the Sevens Cup) ----------
  function poisson(lambda, rnd) { const L = Math.exp(-lambda); let k = 0, p = 1; do { k++; p *= rnd(); } while (p > L && k < 12); return k - 1; }
  function simScore(ra, rb, rnd, home) {
    const d = ra - rb + (home ? 1.5 : -1.5);
    const side = (lam) => {
      const t = Math.min(7, poisson(lam, rnd));
      let c = 0; for (let i = 0; i < t; i++) if (rnd() < 0.7) c++;
      return { tries: t, score: t * 5 + c * 2 };
    };
    const A = side(2.6 * Math.exp(d / 26)), B = side(2.6 * Math.exp(-d / 26));
    return { sa: A.score, sb: B.score, ta: A.tries, tb: B.tries };
  }

  // ---------- schedule: circle method round robin, home and away alternating ----------
  function roundRobin(ids) {
    const n = ids.length, rounds = [], arr = ids.slice(), home = {}, last = {};
    for (let r = 0; r < n - 1; r++) {
      const list = [];
      for (let i = 0; i < n / 2; i++) {
        const a = arr[i], b = arr[n - 1 - i];
        // home side: fewer home games so far, then whoever was away last time
        const ha = home[a] || 0, hb = home[b] || 0;
        const aHome = ha !== hb ? ha < hb : last[a] !== 'h' ? (last[b] === 'h' || (r + i) % 2 === 0) : false;
        const [h, w] = aHome ? [a, b] : [b, a];
        home[h] = (home[h] || 0) + 1; last[h] = 'h'; last[w] = 'a';
        list.push([h, w]);
      }
      rounds.push(list);
      arr.splice(1, 0, arr.pop());   // rotate everyone but the first
    }
    return rounds;
  }

  // ---------- creation ----------
  function create(teamId, opts, seed) {
    opts = opts || {};
    seed = (seed == null ? Math.floor(Math.random() * 1e9) : seed) >>> 0;
    const rnd = mulberry(seed);
    const len = LENGTHS[opts.len] ? opts.len : 'short';
    const size = LENGTHS[len].teams;
    let others = clubs().filter((t) => t.id !== teamId).map((t) => t.id);
    // My Club (or a team from outside the Top 14) takes the place of the lowest-rated club in a full season
    others = len === 'full' ? others.sort((a, b) => ratingOf(b) - ratingOf(a)).slice(0, size - 1) : shuffle(others, rnd).slice(0, size - 1);
    const ids = shuffle([teamId].concat(others), rnd);
    const fixtures = [];
    roundRobin(ids).forEach((list, ri) => list.forEach(([a, b], mi) => fixtures.push(blank(`R${ri + 1}-${mi + 1}`, 'league', a, b, { round: ri + 1 }))));
    fixtures.push(blank('SF1', 'sf', null, null, {}), blank('SF2', 'sf', null, null, {}), blank('F', 'final', null, null, {}));
    return {
      v: 1, seed, team: teamId, len, rounds: ids.length - 1,
      settings: Object.assign({ difficulty: 'normal', halfLength: 120, timeScale: 0.75 }, opts.settings || {}),
      teams: ids, fixtures, stage: 'league', round: 1, outcome: null, prizes: 0, collected: false, created: Date.now(),
    };
  }
  function blank(id, stage, a, b, extra) { return Object.assign({ id, stage, a, b, sa: null, sb: null, ta: null, tb: null, done: false, w: null, via: null, sim: false, mine: false }, extra); }

  // ---------- queries ----------
  const fx = (st, id) => st.fixtures.find((f) => f.id === id);
  const involves = (f, id) => f.a === id || f.b === id;
  const roundFixtures = (st, r) => st.fixtures.filter((f) => f.stage === 'league' && f.round === r);
  function table(st) {
    const rows = st.teams.map((id) => ({ id, p: 0, w: 0, d: 0, l: 0, pf: 0, pa: 0, tf: 0, ta: 0, bp: 0, pts: 0, form: [] }));
    const by = new Map(rows.map((r) => [r.id, r]));
    const league = st.fixtures.filter((f) => f.stage === 'league' && f.done).sort((x, y) => x.round - y.round);
    for (const f of league) {
      const A = by.get(f.a), B = by.get(f.b);
      for (const [r, sf, sa, tf, ta] of [[A, f.sa, f.sb, f.ta, f.tb], [B, f.sb, f.sa, f.tb, f.ta]]) {
        r.p++; r.pf += sf; r.pa += sa; r.tf += tf; r.ta += ta;
        let bp = tf >= PTS.tryBonusAt ? PTS.tryBonus : 0;
        if (sf > sa) { r.w++; r.pts += PTS.win; r.form.push('W'); }
        else if (sf === sa) { r.d++; r.pts += PTS.draw; r.form.push('D'); }
        else { r.l++; r.form.push('L'); if (sa - sf <= PTS.loseBonusWithin) bp += PTS.loseBonus; }
        r.bp += bp; r.pts += bp;
      }
    }
    for (const r of rows) r.form = r.form.slice(-5);
    rows.sort((x, y) => y.pts - x.pts || (y.pf - y.pa) - (x.pf - x.pa) || y.tf - x.tf || y.pf - x.pf || ratingOf(y.id) - ratingOf(x.id) || (x.id < y.id ? -1 : 1));
    rows.forEach((r, i) => { r.pos = i + 1; });
    return rows;
  }
  const position = (st, id) => { const t = table(st); const r = t.find((x) => x.id === (id || st.team)); return r ? r.pos : null; };
  // the player's next match, or null
  function nextMatch(st) {
    if (st.stage === 'over') return null;
    if (st.stage === 'league') return st.fixtures.find((f) => f.stage === 'league' && f.round === st.round && involves(f, st.team) && !f.done) || null;
    return st.fixtures.find((f) => f.stage === st.stage && !f.done && f.a && f.b && involves(f, st.team)) || null;
  }
  const stageLabel = (st, f) => (!f ? '' : f.stage === 'league' ? tr('Journée {r} sur {n}', 'Round {r} of {n}', { r: f.round, n: st.rounds }) : f.stage === 'sf' ? tr('Demi-finale', 'Play-off semi-final') : tr('La finale', 'The Final'));
  const isHome = (f, id) => f.a === id;

  // ---------- results ----------
  function decide(st, f) {
    if (f.sa !== f.sb) { f.w = f.sa > f.sb ? f.a : f.b; f.via = null; }
    else if (f.ta !== f.tb) { f.w = f.ta > f.tb ? f.a : f.b; f.via = 'tries'; }
    else { f.w = rngFor(st.seed, 'coin' + f.id)() < 0.5 ? f.a : f.b; f.via = 'coin'; }
  }
  function setResult(st, f, sa, sb, ta, tb, sim) {
    Object.assign(f, { sa, sb, ta, tb, done: true, sim: !!sim });
    if (f.stage === 'league') f.w = sa > sb ? f.a : sb > sa ? f.b : null;
    else decide(st, f);
  }
  function simFixture(st, f, salt) {
    const r = simScore(ratingOf(f.a), ratingOf(f.b), rngFor(st.seed, (salt || 'sim') + f.id), true);
    setResult(st, f, r.sa, r.sb, r.ta, r.tb, true);
  }
  function buildPlayoffs(st) {
    const t = table(st);
    Object.assign(fx(st, 'SF1'), { a: t[0].id, b: t[3].id });
    Object.assign(fx(st, 'SF2'), { a: t[1].id, b: t[2].id });
    return t;
  }
  function simPlayoffsRest(st) {
    for (const o of st.fixtures) if (!o.done && o.stage === 'sf') simFixture(st, o);
    const F = fx(st, 'F');
    if (!F.a) { const s1 = fx(st, 'SF1'), s2 = fx(st, 'SF2'); Object.assign(F, { a: s1.w, b: s2.w }); }
    if (!F.done) simFixture(st, F);
  }
  const champion = (st) => { const f = fx(st, 'F'); return f && f.done ? f.w : null; };

  // Called when one of the player's matches has been played (sim = quick simulated result).
  // my/opp = scores, myT/oppT = tries, from the player's side. Simulates the rest of the round and advances the season.
  function recordPlayer(st, id, my, opp, myT, oppT, sim) {
    const f = fx(st, id);
    if (!f || f.done || !involves(f, st.team)) return null;
    const meA = f.a === st.team;
    const before = f.stage === 'league' && f.round > 1 ? position(st) : null;   // round 1: everyone level, no movement
    setResult(st, f, meA ? my : opp, meA ? opp : my, meA ? myT : oppT, meA ? oppT : myT, !!sim);
    f.mine = true;
    const won = f.w === st.team, drew = f.w == null, oppId = meA ? f.b : f.a;
    const out = { fixture: f, won, drew, via: f.via, prize: 0, opp: oppId, advance: null, sim: !!sim, posBefore: null, posAfter: null };
    if (f.stage === 'league') {
      out.posBefore = before;
      out.prize = won ? (sim ? PRIZE.simWin : PRIZE.win) : drew ? (sim ? PRIZE.simDraw : PRIZE.draw) : 0;
      for (const o of roundFixtures(st, st.round)) if (!o.done) simFixture(st, o);
      out.posAfter = position(st);
      if (st.round < st.rounds) { st.round++; out.advance = 'league'; }
      else {
        const t = buildPlayoffs(st), rank = t.findIndex((r) => r.id === st.team);
        out.rank = rank + 1;
        if (rank < PLAYOFF) { st.stage = 'sf'; out.advance = 'sf'; }
        else { simPlayoffsRest(st); finish(st, { place: 'league', rank: rank + 1 }); out.advance = 'out'; }
      }
    } else if (f.stage === 'sf') {
      for (const o of st.fixtures) if (!o.done && o.stage === 'sf') simFixture(st, o);
      Object.assign(fx(st, 'F'), { a: fx(st, 'SF1').w, b: fx(st, 'SF2').w });
      if (won) { out.prize = sim ? Math.round(PRIZE.semiWin / 2) : PRIZE.semiWin; st.stage = 'final'; out.advance = 'final'; }
      else { simFixture(st, fx(st, 'F')); finish(st, { place: 'semi', rank: position(st) }); out.advance = 'out'; }
    } else {
      finish(st, { place: won ? 'champion' : 'final', rank: position(st) });
      out.advance = won ? 'champion' : 'out';
    }
    st.prizes += out.prize;
    return out;
  }
  // quick result for the player's next match, simulated from ratings (smaller prize)
  function simPlayer(st) {
    const f = nextMatch(st);
    if (!f) return null;
    const r = simScore(ratingOf(f.a), ratingOf(f.b), rngFor(st.seed, 'mine' + f.id), true);
    const meA = f.a === st.team;
    return recordPlayer(st, f.id, meA ? r.sa : r.sb, meA ? r.sb : r.sa, meA ? r.ta : r.tb, meA ? r.tb : r.ta, true);
  }
  function finish(st, how) { st.stage = 'over'; st.outcome = how; }

  // what the season pays when it is over (collected once)
  function rewardFor(st) {
    if (st.stage !== 'over' || !st.outcome) return null;
    const o = st.outcome, half = Math.ceil(st.teams.length / 2);
    const key = o.place === 'champion' ? 'champion' : o.place === 'final' ? 'final' : o.place === 'semi' ? 'semi' : o.rank <= half ? 'top' : 'bottom';
    const base = REWARDS[key], scale = st.len === 'full' ? 1.6 : 1;
    return { key, label: base.label, credits: Math.round(base.credits * scale), pack: base.pack, trophy: key === 'champion' };
  }
  // record of the player's own season (league games only)
  function myRecord(st) {
    const r = table(st).find((x) => x.id === st.team) || {};
    return { p: r.p || 0, w: r.w || 0, d: r.d || 0, l: r.l || 0, pf: r.pf || 0, pa: r.pa || 0, tf: r.tf || 0, pts: r.pts || 0, pos: r.pos || null, form: r.form || [] };
  }
  const ordinal = (n) => (R.I18n && R.I18n.lang === 'fr') ? n + (n === 1 ? 'er' : 'e') : n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

  // ---------- persistence (browser) ----------
  const Save = () => R.Save;
  const API = {
    LENGTHS, PTS, PRIZE, REWARDS, PLAYOFF, create, table, position, nextMatch, roundFixtures, recordPlayer, simPlayer, stageLabel, isHome,
    rewardFor, myRecord, champion, fx, simScore, roundRobin, mulberry, rngFor, ordinal,
    load() { return Save() && Save().data.season ? Save().data.season : null; },
    store(st) { Save().set('season', st); },
    abandon() { Save().set('season', null); },
    // pay the end-of-season reward once and archive the season; returns the reward (with the pack id to open) or null
    collect(st) {
      const rw = rewardFor(st);
      if (!rw || st.collected) return null;
      st.collected = true;
      const d = Save().data;
      Save().addCredits(rw.credits);
      const rec = myRecord(st);
      Save().set('seasonHistory', (d.seasonHistory || []).concat([{ team: st.team, len: st.len, date: Date.now(), key: rw.key, rank: st.outcome.rank, w: rec.w, d: rec.d, l: rec.l, pts: rec.pts, champion: champion(st) }]).slice(-30));
      if (rw.trophy) Save().set('shields', (d.shields || 0) + 1);
      Save().set('season', st);
      return rw;
    },
  };
  R.Season = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
