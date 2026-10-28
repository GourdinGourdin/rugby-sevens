// Headless balance test for the "3ème mi-temps" pint duel: node tests/pint.js [matches]
// Scripted "human" strategies (player 0) v the bar regulars (career ladder) and v the quick-play levels,
// best of three manches, with the 3-2-1 countdown simulated (false starts / perfect starts count).
const P = require('../src/pint.js');
const { PintSim, PintMatch, DRINKS, FORMATS, REGULARS, DIFF, regularBot } = P;

const N = parseInt(process.argv[2] || '300', 10);
const DT = 1 / 120, CD = 2.25;

// what a person at the keyboard might do
const HUMANS = {
  // a decent player: holds ~7/s, breathes when told, sometimes nails the gold window
  steady: { tempo: 7, jitter: 0.08, breathAt: 0.16, refill: 0.9, careless: 0.1, react: 0.25, start: 0.3, startSd: 0.06, inspire: 0.3, bubbleRead: 0.6, shotSigma: 0.05 },
  // someone who has learned every mechanic
  skilled: { tempo: 7.15, jitter: 0.06, breathAt: 0.15, refill: 0.9, careless: 0.04, react: 0.15, start: 0.16, startSd: 0.04, inspire: 0.8, bubbleRead: 0.9, shotSigma: 0.033 },
  noBreath: { tempo: 7, jitter: 0.08, breathAt: 0, start: 0.3, startSd: 0.06, shotSigma: 0.05 },
  mash14: { tempo: 14, jitter: 0.15, breathAt: 0, start: 0.3, startSd: 0.06, shotSigma: 0.12 },
  mash14breathes: { tempo: 14, jitter: 0.15, breathAt: 0.16, refill: 0.9, react: 0.25, start: 0.3, startSd: 0.06, shotSigma: 0.12 },
  fast9: { tempo: 9.2, jitter: 0.08, breathAt: 0.16, refill: 0.9, careless: 0.1, react: 0.25, start: 0.3, startSd: 0.06, inspire: 0.3, bubbleRead: 0.6, shotSigma: 0.05 },
  slow4: { tempo: 4, jitter: 0.1, breathAt: 0.16, refill: 0.9, react: 0.25, start: 0.35, shotSigma: 0.05 },
  // hammers the key through the countdown hoping to get a jump: should be punished by false starts
  jumper: { tempo: 7, jitter: 0.08, breathAt: 0.16, refill: 0.9, careless: 0.1, react: 0.25, start: -0.4, startSd: 0.15, inspire: 0.3, bubbleRead: 0.6, shotSigma: 0.05 },
};

function drink(human, opp, drinkKey, seed) {
  const sim = new PintSim({ mode: 'cpu', seed, drink: drinkKey, countdown: CD, bots: [human, opp.bot], traits: [null, opp.trait || null] });
  let steps = 0;
  while (!sim.over && steps < 90 / DT) {
    sim.step(DT, null);
    for (const p of sim.p) if (!isFinite(p.level) || !isFinite(p.breath) || !isFinite(p.bloat)) throw new Error('NaN in sim');
    steps++;
  }
  if (!sim.over) throw new Error('round never finished (' + drinkKey + ')');
  return { winner: sim.winner, t: sim.t, p: sim.p };
}

function run(hname, opp, format, label) {
  const human = HUMANS[hname];
  let wins = 0, drinksWon = 0, drinks = 0;
  const time = {}, cnt = {};
  const st = { hic: 0, choke: 0, aiHic: 0, aiChoke: 0, false: 0, aiFalse: 0, insp: 0, combo: 0, glou: 0 };
  for (let m = 0; m < N; m++) {
    const match = new PintMatch(format);
    while (!match.over) {
      const r = drink(human, opp, match.def.key, 7919 * m + 31 * match.round + 1);
      match.record(r.winner, [r.t, r.t]);
      drinks++; if (r.winner === 0) drinksWon++;
      const k = match.def.key; time[k] = (time[k] || 0) + r.t; cnt[k] = (cnt[k] || 0) + 1;
      const [a, b] = r.p;
      st.hic += a.hiccups; st.choke += a.chokes; st.aiHic += b.hiccups; st.aiChoke += b.chokes;
      st.false += a.falseStart ? 1 : 0; st.aiFalse += b.falseStart ? 1 : 0; st.insp += a.inspires; st.combo = Math.max(st.combo, a.maxCombo); st.glou += a.glouglous;
      if (!match.over) match.nextRound();
    }
    if (match.winner === 0) wins++;
  }
  const pct = (a, b) => (100 * a / b).toFixed(0).padStart(3) + '%';
  const tt = Object.keys(time).map((k) => k + ' ' + (time[k] / cnt[k]).toFixed(1) + 's').join(' ');
  const f = (x) => (x / drinks).toFixed(2);
  console.log(`${hname.padEnd(14)} v ${label.padEnd(22)} matches ${pct(wins, N)}  drinks ${pct(drinksWon, drinks)}  ${tt.padEnd(42)}` +
    ` you: ${f(st.hic)} hic ${f(st.choke)} ch ${f(st.false)} fs ${f(st.insp)} insp  AI: ${f(st.aiHic)} hic ${f(st.aiChoke)} ch ${f(st.aiFalse)} fs`);
  return { win: wins / N, time, cnt };
}

const res = {};
console.log(`pint duel, ${N} best-of-3 matches per row (countdown simulated)\n`);
console.log('— the regulars (career ladder), level normal —');
for (const h of ['steady', 'skilled', 'noBreath', 'fast9', 'mash14', 'mash14breathes', 'slow4', 'jumper']) {
  for (const reg of REGULARS) {
    const opp = { bot: regularBot(reg, 'normal'), trait: reg.trait };
    res[h + ':' + reg.id] = run(h, opp, reg.format, `${reg.name} (${reg.format.join('/')})`);
  }
  console.log('');
}
console.log('— the level setting, steady v each regular —');
for (const lv of ['easy', 'hard']) for (const reg of REGULARS) {
  res['steady:' + reg.id + ':' + lv] = run('steady', { bot: regularBot(reg, lv), trait: reg.trait }, reg.format, `${reg.name} ${lv}`);
}
console.log('\n— quick play (classic format) v the plain levels —');
for (const h of ['steady', 'mash14']) for (const d of ['easy', 'normal', 'hard']) res[h + ':' + d] = run(h, { bot: DIFF[d] }, FORMATS.classique.drinks, 'level ' + d);

// one shots-only format to check the timing game on its own
console.log('\n— shooters —');
for (const h of ['steady', 'skilled', 'mash14']) res[h + ':shots'] = run(h, { bot: regularBot(REGULARS[3], 'normal') }, ['shots', 'shots', 'shots'], 'Doc (shots only)');

// determinism: same seed, same race
const a = drink(HUMANS.steady, { bot: DIFF.normal }, 'girafe', 42), b = drink(HUMANS.steady, { bot: DIFF.normal }, 'girafe', 42);

console.log('');
let fail = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fail++; };
const W = (k) => res[k].win;
check(a.t === b.t && a.winner === b.winner, 'deterministic for a given seed');
check(W('steady:kevin') >= 0.85, 'steady player beats Kévin, the first regular (>=85%)');
check(W('steady:titi') >= 0.7, 'steady player beats Titi most of the time (>=70%)');
const ladder = REGULARS.map((r) => W('steady:' + r.id));
check(ladder.every((w, i) => i === 0 || w <= ladder[i - 1] + 0.06), 'the ladder gets harder rung by rung (' + ladder.map((w) => (w * 100).toFixed(0)).join(' > ') + ')');
check(W('steady:jeanmi') >= 0.08 && W('steady:jeanmi') <= 0.35, 'Jean-Mi is a boss for a steady player (8-35%)');
check(W('skilled:jeanmi') >= 0.35 && W('skilled:jeanmi') <= 0.85, 'a skilled player has a real shot at Jean-Mi (35-85%)');
for (const r of REGULARS) check(W('skilled:' + r.id) >= W('steady:' + r.id) - 0.03, `skill pays off v ${r.name}`);
for (const r of REGULARS.slice(1)) check(W('mash14:' + r.id) <= 0.1 && W('mash14breathes:' + r.id) <= 0.1, `mashing never beats ${r.name} (<=10%)`);
check(W('mash14:kevin') <= 0.3, 'mashing rarely beats even Kévin (<=30%)');
for (const r of REGULARS) check(W('jumper:' + r.id) <= W('steady:' + r.id) + 0.03, `jumping the gun doesn't pay v ${r.name}`);
for (const r of REGULARS) check(W('fast9:' + r.id) <= W('steady:' + r.id) - 0.05 || W('steady:' + r.id) > 0.95, `tapping too fast (9/s) is worse than steady v ${r.name}`);
for (const r of REGULARS) check(W('noBreath:' + r.id) <= W('steady:' + r.id) + 0.03, `never breathing doesn't pay v ${r.name}`);
for (const r of REGULARS) check(W('steady:' + r.id + ':easy') >= W('steady:' + r.id) - 0.03 && W('steady:' + r.id + ':hard') <= W('steady:' + r.id) + 0.03, `the level setting scales ${r.name}`);
check(W('steady:easy') >= 0.75, 'quick play: steady beats easy (>=75%)');
check(W('steady:normal') >= 0.3 && W('steady:normal') <= 0.7, 'quick play: steady about even on normal (30-70%)');
check(W('steady:hard') <= 0.35, 'quick play: steady loses to hard (<=35%)');
check(W('mash14:normal') <= 0.1, 'quick play: mashing rarely beats normal');
check(W('skilled:shots') > W('steady:shots') && W('steady:shots') > W('mash14:shots'), 'shots reward timing (skilled > steady > mash)');
const T = (k, d) => res[k].time[d] / res[k].cnt[d];
check(T('steady:titi', 'demi') > 2.5 && T('steady:titi', 'demi') < 5.5, 'a demi lasts 3-5 s');
check(T('steady:titi', 'pinte') > 6 && T('steady:titi', 'pinte') < 11, 'a pinte lasts 6-11 s');
check(T('steady:bernard', 'girafe') > 9 && T('steady:bernard', 'girafe') < 17, 'a girafe lasts 9-17 s');
check(T('steady:shots', 'shots') > 2.5 && T('steady:shots', 'shots') < 7, 'a shot round lasts 3-7 s');
// career bookkeeping (Save.data.pint): unlocks, first-win bonus, loss consolation, achievements credited once
{
  const prog = P.loadProg(null), K = REGULARS[0], Ti = REGULARS[1];
  check(P.isUnlocked(prog, 0) && !P.isUnlocked(prog, 1) && P.currentIdx(prog) === 0, 'a fresh career starts at the first regular, the rest locked');
  const lost = P.settleDuel(prog, { regIdx: 0, level: 'normal', won: false, score: [1, 2], rounds: [] });
  check(lost.reward === P.LOSS_REWARD && !P.isUnlocked(prog, 1), 'a defeat pays the consolation and unlocks nothing');
  const won = P.settleDuel(prog, { regIdx: 0, level: 'hard', won: true, score: [2, 0], rounds: [] });
  const base = P.rewardFor(K, 'hard', true);
  check(won.first && won.unlocked === Ti && P.isUnlocked(prog, 1) && P.currentIdx(prog) === 1, 'a first win unlocks the next regular');
  check(base === Math.round(K.reward * 1.5 * 2) && won.reward === base + won.achs.reduce((a, x) => a + x.reward, 0), 'first win x2, level multiplier, achievements on top');
  const again = P.settleDuel(prog, { regIdx: 0, level: 'hard', won: true, score: [2, 0], rounds: [] });
  check(!again.first && again.achs.length === 0 && again.reward === P.rewardFor(K, 'hard', false), 'later wins pay the base reward, achievements only once');
  check(prog.duels === 3 && prog.wins === 2 && prog.beaten.kevin.hard === 2, 'duels and wins are counted');
  const done = P.loadProg({ beaten: Object.fromEntries(REGULARS.map((r) => [r.id, { normal: 1 }])) });
  check(P.currentIdx(done) === REGULARS.length - 1, 'with everyone beaten the boss stays the current challenger');
}
process.exit(fail ? 1 : 0);
