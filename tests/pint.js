// Headless balance test for the "3ème mi-temps" pint duel: node tests/pint.js [matches]
// Scripted "human" strategies (player 0) v the AI at each difficulty, best of three manches.
const { PintSim, PintMatch, ROUNDS } = require('../src/pint.js');

const N = parseInt(process.argv[2] || '400', 10);
const DT = 1 / 120;

// what a person at the keyboard might do
const HUMANS = {
  steady7: { tempo: 7, jitter: 0.08, breathAt: 0.16, refill: 0.9, careless: 0.1, react: 0.25, start: 0.35 },
  steady7_noBreath: { tempo: 7, jitter: 0.08, breathAt: 0, start: 0.35 },
  mash14: { tempo: 14, jitter: 0.15, breathAt: 0, start: 0.3 },
  mash14_breathes: { tempo: 14, jitter: 0.15, breathAt: 0.16, refill: 0.9, react: 0.25, start: 0.3 },
  slow4: { tempo: 4, jitter: 0.1, breathAt: 0.16, refill: 0.9, react: 0.25, start: 0.35 },
};

function drink(human, diff, size, seed) {
  const sim = new PintSim({ mode: 'cpu', difficulty: diff, seed, size, bots: [human, undefined] }); // undefined → default AI in slot 1
  let steps = 0;
  while (!sim.over && steps < 120 / DT) {
    sim.step(DT, null);
    for (const p of sim.p) if (!isFinite(p.level) || !isFinite(p.breath)) throw new Error('NaN in sim');
    steps++;
  }
  if (!sim.over) throw new Error('round never finished');
  const p0 = sim.p[0], p1 = sim.p[1];
  return { winner: sim.winner, t: sim.t, hic: p0.hiccups, choke: p0.chokes, aiHic: p1.hiccups, aiChoke: p1.chokes };
}

function run(hname, diff) {
  const human = HUMANS[hname];
  let wins = 0, drinksWon = 0, drinks = 0, time = [0, 0, 0], cnt = [0, 0, 0], hic = 0, choke = 0, aiChoke = 0, aiHic = 0;
  for (let m = 0; m < N; m++) {
    const match = new PintMatch();
    while (!match.over) {
      const r = drink(human, diff, match.def.size, 7919 * m + 31 * match.round + 1);
      match.record(r.winner, [r.t, r.t]);
      drinks++; if (r.winner === 0) drinksWon++;
      time[match.round] += r.t; cnt[match.round]++;
      hic += r.hic; choke += r.choke; aiChoke += r.aiChoke; aiHic += r.aiHic;
      if (!match.over) match.nextRound();
    }
    if (match.winner === 0) wins++;
  }
  const pct = (a, b) => (100 * a / b).toFixed(0).padStart(3) + '%';
  const tt = time.map((t, i) => cnt[i] ? (t / cnt[i]).toFixed(1) + 's' : '  - ').join(' / ');
  console.log(`${hname.padEnd(17)} v ${diff.padEnd(6)}  matches ${pct(wins, N)}  drinks ${pct(drinksWon, drinks)}  ` +
    `round time ${tt}  you: ${(hic / drinks).toFixed(2)} hic ${(choke / drinks).toFixed(2)} choke  AI: ${(aiHic / drinks).toFixed(2)} hic ${(aiChoke / drinks).toFixed(2)} choke`);
  return wins / N;
}

console.log(`pint duel, ${N} best-of-3 matches per row (rounds: ${ROUNDS.map((r) => r.name).join(', ')})`);
const res = {};
for (const h of Object.keys(HUMANS)) { for (const d of ['easy', 'normal', 'hard']) res[h + d] = run(h, d); console.log(''); }

// targets
let fail = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fail++; };
check(res.steady7easy >= 0.75, 'steady 7/s beats easy (>=75%)');
check(res.steady7normal >= 0.35 && res.steady7normal <= 0.65, 'steady 7/s about even on normal (35-65%)');
check(res.steady7hard <= 0.3, 'steady 7/s loses to hard (<=30%)');
for (const d of ['easy', 'normal', 'hard']) check(res['mash14' + d] < res['steady7' + d] || res['steady7' + d] === 0, `mashing 14/s does worse than steady on ${d}`);
check(res.mash14normal <= 0.2, 'mashing 14/s rarely beats normal (<=20%)');
process.exit(fail ? 1 : 0);
