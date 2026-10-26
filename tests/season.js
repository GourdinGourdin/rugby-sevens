// Season mode logic (src/season.js): schedule, table, play-offs, rewards, determinism. node tests/season.js [seasons]
global.Rugby = {};
require('../src/data/teams_top14.js');
require('../src/data/teams_intl.js');
require('../src/data/icons.js');
require('../src/data.js');
const S = require('../src/season.js');
const R = global.Rugby;

const N = parseInt(process.argv[2] || '200', 10);
let fail = 0;
const ok = (cond, msg) => { if (!cond) { fail++; console.log('FAIL:', msg); } };
const clubs = R.ALL_TEAMS.filter((t) => t.league === 'top14');
ok(clubs.length === 14, `14 Top 14 clubs (got ${clubs.length})`);

// ---------- schedule ----------
for (const len of ['short', 'full']) {
  const st = S.create(clubs[0].id, { len }, 42);
  const n = st.teams.length;
  ok(n === S.LENGTHS[len].teams, `${len}: ${n} teams`);
  ok(new Set(st.teams).size === n && st.teams.includes(clubs[0].id), `${len}: distinct teams incl. the player`);
  ok(st.rounds === n - 1, `${len}: ${n - 1} rounds`);
  const lg = st.fixtures.filter((f) => f.stage === 'league');
  ok(lg.length === (n * (n - 1)) / 2, `${len}: every pair once (${lg.length})`);
  const pairs = new Set(lg.map((f) => [f.a, f.b].sort().join('|')));
  ok(pairs.size === lg.length, `${len}: no repeated pair`);
  for (let r = 1; r <= st.rounds; r++) {
    const ids = S.roundFixtures(st, r).flatMap((f) => [f.a, f.b]);
    ok(new Set(ids).size === n, `${len}: round ${r} has everyone once`);
  }
  const home = {}; for (const f of lg) home[f.a] = (home[f.a] || 0) + 1;
  const hs = Object.values(home);
  ok(Math.max(...hs) - Math.min(...hs) <= 2, `${len}: home games balanced (${Math.min(...hs)}..${Math.max(...hs)})`);
}

// ---------- determinism ----------
{
  const run = (seed) => { const st = S.create('toulouse', { len: 'short' }, seed); while (st.stage !== 'over') S.simPlayer(st); return JSON.stringify(st.fixtures.map((f) => [f.a, f.b, f.sa, f.sb])); };
  ok(run(7) === run(7), 'same seed, same season');
  ok(run(7) !== run(8), 'different seed, different season');
}

// ---------- full seasons (player matches simulated or forced) ----------
const out = { champion: 0, final: 0, semi: 0, league: 0 }, posCount = {};
let totalPts = 0, games = 0, maxScore = 0;
for (let k = 0; k < N; k++) {
  const me = clubs[k % clubs.length].id, len = k % 3 === 0 ? 'full' : 'short';
  const st = S.create(me, { len }, 1000 + k);
  let guard = 0;
  while (st.stage !== 'over' && guard++ < 40) {
    const f = S.nextMatch(st);
    ok(!!f, `season ${k}: next match exists while not over (${st.stage})`);
    if (!f) break;
    // half the time play "for real" with a scripted score (draws included), else simulate
    let res;
    if (k % 2) { const my = (k + guard) % 5 * 5, opp = (k * 3 + guard) % 4 * 7; res = S.recordPlayer(st, f.id, my, opp, my / 5, opp / 7); }
    else res = S.simPlayer(st);
    ok(res && res.fixture.done, `season ${k}: result recorded`);
    ok(S.recordPlayer(st, f.id, 5, 0, 1, 0) === null, `season ${k}: a fixture cannot be recorded twice`);
    if (st.stage === 'league' || res.advance === 'sf' || (res.advance === 'out' && res.fixture.stage === 'league')) {
      const r = res.fixture.round;
      ok(S.roundFixtures(st, r).every((x) => x.done), `season ${k}: round ${r} complete after the player's game`);
    }
  }
  ok(st.stage === 'over', `season ${k}: finishes (${st.stage})`);
  const lg = st.fixtures.filter((f) => f.stage === 'league');
  ok(lg.every((f) => f.done), `season ${k}: all league games played`);
  const t = S.table(st);
  ok(t.every((r) => r.p === st.rounds), `season ${k}: everyone played ${st.rounds}`);
  ok(t.reduce((a, r) => a + r.w, 0) === t.reduce((a, r) => a + r.l, 0), `season ${k}: wins = losses`);
  for (let i = 1; i < t.length; i++) ok(t[i - 1].pts >= t[i].pts, `season ${k}: table sorted`);
  for (const r of t) ok(r.pts === r.w * 4 + r.d * 2 + r.bp, `season ${k}: points add up for ${r.id}`);
  const champ = S.champion(st);
  ok(!!champ && t.slice(0, 4).some((r) => r.id === champ), `season ${k}: champion is a top-4 side`);
  ok(['SF1', 'SF2', 'F'].every((id) => S.fx(st, id).done && S.fx(st, id).w), `season ${k}: play-offs complete`);
  const rw = S.rewardFor(st);
  ok(rw && rw.credits > 0, `season ${k}: reward`);
  ok((st.outcome.place === 'champion') === (champ === me), `season ${k}: champion outcome consistent`);
  out[st.outcome.place]++;
  const pos = S.position(st); posCount[pos] = (posCount[pos] || 0) + 1;
  for (const f of lg) { totalPts += f.sa + f.sb; games++; maxScore = Math.max(maxScore, f.sa, f.sb); }
  for (const f of st.fixtures) ok(!(f.done && f.stage !== 'league' && f.w == null), `season ${k}: knockouts have a winner`);
}
console.log(`${N} seasons · outcomes`, out, '· avg points per game', (totalPts / games).toFixed(1), '· max score', maxScore);
ok(totalPts / games > 20 && totalPts / games < 70, 'plausible sevens scores');
ok(out.champion > 0 && out.league > 0, 'both titles and early exits happen');

// ---------- sevens rule details ----------
{
  const st = S.create(clubs[0].id, { len: 'short' }, 5);
  const f = S.nextMatch(st);
  S.recordPlayer(st, f.id, 21, 26, 3, 4);   // lost by 5 → losing bonus; opponent 4 tries → try bonus
  const t = S.table(st), me = t.find((r) => r.id === st.team), opp = t.find((r) => r.id === (f.a === st.team ? f.b : f.a));
  ok(me.l === 1 && me.bp === 1 && me.pts === 1, 'losing bonus point within 7');
  ok(opp.w === 1 && opp.pts === 5, 'try bonus point for 4 tries');
  ok(me.form.join('') === 'L', 'form recorded');
}
{
  // knockout level on points and tries goes to a coin flip, never a draw
  const st = S.create(clubs[1].id, { len: 'short' }, 9);
  while (st.stage === 'league') S.recordPlayer(st, S.nextMatch(st).id, 40, 0, 8, 0);
  ok(st.stage === 'sf' && S.position(st) === 1, 'winning every game tops the table');
  const r = S.recordPlayer(st, S.nextMatch(st).id, 14, 14, 2, 2);
  ok(r.via === 'coin' && (r.won ? st.stage === 'final' : st.stage === 'over'), 'level knockout decided by a coin flip');
}

if (fail) { console.log(`${fail} check(s) failed`); process.exit(1); }
console.log('season: all checks passed');
