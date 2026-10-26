// SEVENS CUP: tournament logic. No DOM. Works headless in Node (module.exports) and in the browser (Rugby.Cup).
// 8 teams -> two pools of 4 (round robin, 3 rounds) -> top 2 of each pool to the semi-finals -> Final.
// The player's own matches are played for real; every other match is simulated instantly from team ratings
// with a seeded RNG, so a run is fully reproducible from its saved state.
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

  // ---------- prizes ----------
  const PRIZE = { poolWin: 40, poolDraw: 15, semiWin: 100, cupWin: 400, finalLoss: 60 };
  const PTS = { win: 4, draw: 2, tryBonus: 1, tryBonusAt: 4 };
  // pool schedule by seed position inside a pool: [round][match] -> [i, j]
  const SCHEDULE = [[[0, 3], [1, 2]], [[0, 2], [1, 3]], [[0, 1], [2, 3]]];
  const POOL_NAME = ['A', 'B'];

  // ---------- team lookup (overridable for tests) ----------
  const lookup = (id) => (R.resolveTeam ? R.resolveTeam(id) : null) || { id, name: id, short: id, rating: 75 };
  const ratingOf = (id) => lookup(id).rating || 75;

  // ---------- match simulation ----------
  function poisson(lambda, rnd) { const L = Math.exp(-lambda); let k = 0, p = 1; do { k++; p *= rnd(); } while (p > L && k < 12); return k - 1; }
  // plausible sevens score from ratings: tries are Poisson, ~70% converted -> 5T + 2C (0..40ish)
  function simScore(ra, rb, rnd) {
    const d = ra - rb;
    const side = (lam) => {
      const t = Math.min(7, poisson(lam, rnd));
      let c = 0; for (let i = 0; i < t; i++) if (rnd() < 0.7) c++;
      return { tries: t, score: t * 5 + c * 2 };
    };
    const A = side(2.6 * Math.exp(d / 26)), B = side(2.6 * Math.exp(-d / 26));
    return { sa: A.score, sb: B.score, ta: A.tries, tb: B.tries };
  }

  // ---------- creation ----------
  function create(teamId, settings, seed) {
    seed = (seed == null ? Math.floor(Math.random() * 1e9) : seed) >>> 0;
    const rnd = mulberry(seed);
    const me = lookup(teamId);
    const league = me.league === 'top14' || me.league === 'intl' ? me.league : null; // My Club mixes everyone
    const all = (R.ALL_TEAMS || []).filter((t) => t.id !== teamId && (!league || t.league === league));
    const others = shuffle(all, rnd).slice(0, 7);
    const ids = [teamId].concat(others.map((t) => t.id));
    // seeded draw: sort by rating into four pots of two, split each pot across the pools; the player's pool is "A"
    const sorted = ids.slice().sort((a, b) => ratingOf(b) - ratingOf(a));
    let pools = [[], []];
    for (let p = 0; p < 4; p++) {
      const pair = shuffle(sorted.slice(p * 2, p * 2 + 2), rnd);
      pools[0].push(pair[0]); pools[1].push(pair[1]);
    }
    if (pools[1].includes(teamId)) pools = [pools[1], pools[0]];
    const fixtures = [];
    pools.forEach((pool, pi) => SCHEDULE.forEach((round, ri) => round.forEach(([i, j], mi) => {
      fixtures.push(blank(`${POOL_NAME[pi]}${ri + 1}${mi + 1}`, 'pool', pool[i], pool[j], { pool: pi, round: ri + 1 }));
    })));
    fixtures.push(blank('SF1', 'sf', null, null, {}), blank('SF2', 'sf', null, null, {}), blank('F', 'final', null, null, {}));
    return {
      v: 1, seed, team: teamId, settings: Object.assign({ difficulty: 'normal', halfLength: 120, timeScale: 0.75 }, settings || {}),
      teams: ids, pools, fixtures, stage: 'pool', round: 1, outcome: null, prizes: 0, trophy: false, created: Date.now(),
    };
  }
  function blank(id, stage, a, b, extra) { return Object.assign({ id, stage, a, b, sa: null, sb: null, ta: null, tb: null, done: false, w: null, via: null, sim: false }, extra); }

  // ---------- queries ----------
  const fx = (st, id) => st.fixtures.find((f) => f.id === id);
  const involves = (f, id) => f.a === id || f.b === id;
  function standings(st, pi) {
    const rows = st.pools[pi].map((id) => ({ id, p: 0, w: 0, d: 0, l: 0, pf: 0, pa: 0, tf: 0, bonus: 0, pts: 0 }));
    const by = new Map(rows.map((r) => [r.id, r]));
    for (const f of st.fixtures) {
      if (f.stage !== 'pool' || f.pool !== pi || !f.done) continue;
      const A = by.get(f.a), B = by.get(f.b);
      for (const [r, sf, sa, tf] of [[A, f.sa, f.sb, f.ta], [B, f.sb, f.sa, f.tb]]) {
        r.p++; r.pf += sf; r.pa += sa; r.tf += tf;
        const bonus = tf >= PTS.tryBonusAt ? PTS.tryBonus : 0;
        r.bonus += bonus;
        if (sf > sa) { r.w++; r.pts += PTS.win; } else if (sf === sa) { r.d++; r.pts += PTS.draw; } else r.l++;
        r.pts += bonus;
      }
    }
    rows.sort((x, y) => y.pts - x.pts || (y.pf - y.pa) - (x.pf - x.pa) || y.pf - x.pf || y.tf - x.tf || ratingOf(y.id) - ratingOf(x.id));
    return rows;
  }
  // the player's next real match, or null
  function nextMatch(st) {
    if (st.stage === 'over') return null;
    return st.fixtures.find((f) => !f.done && f.a && f.b && involves(f, st.team) && (f.stage !== 'pool' || f.round === st.round)) || null;
  }
  const stageLabel = (st, f) => (f.stage === 'pool' ? `Pool ${POOL_NAME[f.pool]} · Round ${f.round} of 3` : f.stage === 'sf' ? 'Semi-final' : 'Final');
  const stageName = (f) => (f.stage === 'pool' ? `Pool ${POOL_NAME[f.pool]}` : f.stage === 'sf' ? 'Semi-final' : 'Final');

  // ---------- results ----------
  // knockouts cannot end level: more tries wins, then a coin flip (sudden death)
  function decide(st, f) {
    if (f.sa !== f.sb) { f.w = f.sa > f.sb ? f.a : f.b; f.via = null; }
    else if (f.ta !== f.tb) { f.w = f.ta > f.tb ? f.a : f.b; f.via = 'tries'; }
    else { f.w = rngFor(st.seed, 'coin' + f.id)() < 0.5 ? f.a : f.b; f.via = 'coin'; }
  }
  function setResult(st, f, sa, sb, ta, tb, sim) {
    Object.assign(f, { sa, sb, ta, tb, done: true, sim: !!sim });
    if (f.stage === 'pool') f.w = sa > sb ? f.a : sb > sa ? f.b : null;
    else decide(st, f);
  }
  function simFixture(st, f) {
    const r = simScore(ratingOf(f.a), ratingOf(f.b), rngFor(st.seed, 'sim' + f.id));
    setResult(st, f, r.sa, r.sb, r.ta, r.tb, true);
  }
  function buildSemis(st) {
    const A = standings(st, 0), B = standings(st, 1);
    Object.assign(fx(st, 'SF1'), { a: A[0].id, b: B[1].id });
    Object.assign(fx(st, 'SF2'), { a: B[0].id, b: A[1].id });
    return [A, B];
  }
  function finish(st, how) { st.stage = 'over'; st.outcome = how; }

  // Called when one of the player's matches has been played. my/opp = scores, myT/oppT = tries (from the player's side).
  // Simulates every other match that belongs to the same round, advances the tournament and returns what to tell the player.
  function recordPlayer(st, id, my, opp, myT, oppT) {
    const f = fx(st, id);
    if (!f || f.done) return null;
    const meA = f.a === st.team;
    setResult(st, f, meA ? my : opp, meA ? opp : my, meA ? myT : oppT, meA ? oppT : myT, false);
    const won = f.w === st.team, oppId = meA ? f.b : f.a;
    const out = { fixture: f, won, drew: f.w == null, via: f.via, prize: 0, lines: [], title: null, opp: oppId, stageName: stageName(f), advance: null };

    if (f.stage === 'pool') {
      out.prize = won ? PRIZE.poolWin : f.w == null ? PRIZE.poolDraw : 0;
      for (const o of st.fixtures) if (!o.done && o.stage === 'pool' && o.round === st.round) simFixture(st, o);
      if (st.round < 3) { st.round++; out.advance = 'pool'; }
      else {
        buildSemis(st);
        const rank = standings(st, 0).findIndex((r) => r.id === st.team);
        if (rank < 2) { st.stage = 'sf'; out.advance = 'sf'; }
        else { simRest(st); finish(st, { place: 'pool', rank: rank + 1 }); out.advance = 'out'; }
      }
    } else if (f.stage === 'sf') {
      for (const o of st.fixtures) if (!o.done && o.stage === 'sf') simFixture(st, o);
      const s1 = fx(st, 'SF1'), s2 = fx(st, 'SF2');
      Object.assign(fx(st, 'F'), { a: s1.w, b: s2.w });
      if (won) { out.prize = PRIZE.semiWin; st.stage = 'final'; out.advance = 'final'; }
      else { simFixture(st, fx(st, 'F')); finish(st, { place: 'semi' }); out.advance = 'out'; }
    } else {
      out.prize = won ? PRIZE.cupWin : PRIZE.finalLoss;
      finish(st, { place: won ? 'champion' : 'runner-up' });
      if (won) { st.trophy = true; out.advance = 'champion'; } else out.advance = 'out';
    }
    st.prizes += out.prize;
    return out;
  }
  function simRest(st) {
    for (const o of st.fixtures) if (!o.done && o.stage === 'sf') simFixture(st, o);
    const s1 = fx(st, 'SF1'), s2 = fx(st, 'SF2');
    Object.assign(fx(st, 'F'), { a: s1.w, b: s2.w });
    simFixture(st, fx(st, 'F'));
  }
  const champion = (st) => { const f = fx(st, 'F'); return f && f.done ? f.w : null; };

  // ---------- persistence (browser) ----------
  const Save = () => R.Save;
  const API = {
    PRIZE, PTS, create, standings, nextMatch, recordPlayer, stageLabel, stageName, simScore, champion, fx, decide, mulberry, rngFor,
    load() { return Save() && Save().data.cup ? Save().data.cup : null; },
    store(st) { Save().set('cup', st); },
    abandon() { Save().set('cup', null); },
    // credit the trophy once and archive the run
    claimTrophy(st) {
      if (!st || !st.trophy || st.claimed) return false;
      st.claimed = true;
      const d = Save().data;
      Save().set('cupHistory', (d.cupHistory || []).concat([{ team: st.team, date: Date.now(), prizes: st.prizes, difficulty: st.settings.difficulty }]).slice(-30));
      Save().set('trophies', (d.trophies || 0) + 1);
      Save().set('cup', st);
      return true;
    },
  };
  R.Cup = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
