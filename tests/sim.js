// Headless AI-vs-AI simulation: node tests/sim.js [matches] [difficulty]
// Runs the matches dry, then the same seeds in the rain (WET=0: dry only, WET=1: wet only), and prints a summary line for each.
const { Game } = require('../src/engine.js');

const N = parseInt(process.argv[2] || '8', 10);
const diff = process.argv[3] || 'normal';
const dt = 1 / 60;
const runs = process.env.WET === '1' ? ['rain'] : process.env.WET === '0' ? ['clear'] : ['clear', 'rain'];
let fail = 0;
const summary = [];

for (const weather of runs) {
  console.log(`--- ${weather === 'rain' ? 'WET' : 'DRY'} ---`);
  const agg = { tries: 0, pts: [0, 0], tackles: 0, missed: 0, passes: 0, kicks: 0, turnovers: 0, outs: 0, knock: 0, wetKnock: 0, slips: 0, rucks: 0, maxStuck: 0, events: {} };
  for (let m = 0; m < N; m++) {
    const g = new Game({ autopilot: true, seed: 1000 + m, difficulty: diff, halfLength: 180, weather });
    let steps = 0, lastState = g.state, stateTime = 0, ruckCount = 0;
    while (g.state !== 'fulltime' && steps < 60 * 60 * 20) {
      g.update(dt, {});
      steps++;
      if (g.state !== lastState) { if (g.state === 'ruck') ruckCount++; lastState = g.state; stateTime = 0; }
      stateTime += dt;
      if (g.state !== 'play' && g.state !== 'halftime') agg.maxStuck = Math.max(agg.maxStuck, stateTime);
      if (g.state !== 'play' && g.state !== 'halftime' && stateTime > 15) { console.log(`match ${m}: stuck in ${g.state}`); fail++; break; }
      for (const e of g.drainEvents()) {
        agg.events[e.type] = (agg.events[e.type] || 0) + 1;
        if (e.type === 'out') agg.outs++;
        if (e.type === 'knockon') { agg.knock++; if (e.wet) agg.wetKnock++; }
        if (e.type === 'slip') agg.slips++;
      }
      for (const p of g.players) if (!isFinite(p.x) || !isFinite(p.y)) { console.log(`match ${m}: NaN player`); fail++; steps = 1e9; break; }
      if (!isFinite(g.ball.x) || !isFinite(g.ball.z)) { console.log(`match ${m}: NaN ball`); fail++; break; }
      // loose ball for too long?
      if (g.state === 'play' && g.ball.state === 'loose') {
        g._loose = (g._loose || 0) + dt;
        if (g._loose > 12) { console.log(`match ${m}: ball loose >12s`); fail++; break; }
      } else g._loose = 0;
    }
    if (g.state !== 'fulltime') { console.log(`match ${m}: did not finish (${g.state})`); fail++; }
    const s = g.stats;
    agg.tries += g.teams[0].tries + g.teams[1].tries;
    agg.pts[0] += g.teams[0].score; agg.pts[1] += g.teams[1].score;
    for (const k of ['tackles', 'missed', 'passes', 'kicks', 'turnovers']) agg[k] += s[0][k] + s[1][k];
    agg.rucks += ruckCount;
    console.log(`match ${m}: ${g.teams[0].score}-${g.teams[1].score}  tries ${g.teams[0].tries}/${g.teams[1].tries}  tackles ${s[0].tackles + s[1].tackles} passes ${s[0].passes + s[1].passes} kicks ${s[0].kicks + s[1].kicks} TO ${s[0].turnovers + s[1].turnovers}${g.wet ? `  rain ${g.weather.intensity.toFixed(2)}` : ''}`);
  }
  const per = (v) => (v / N).toFixed(1);
  summary.push(`AVG ${weather === 'rain' ? 'WET' : 'DRY'} per match: tries ${per(agg.tries)} | pts ${per(agg.pts[0])}-${per(agg.pts[1])} | tackles ${per(agg.tackles)} missed ${per(agg.missed)} | passes ${per(agg.passes)} | kicks ${per(agg.kicks)} | turnovers ${per(agg.turnovers)} | rucks ${per(agg.rucks)} | outs ${per(agg.outs)} | knock-ons ${per(agg.knock)}` +
    (weather === 'rain' ? ` (wet ${per(agg.wetKnock)}) | slips ${per(agg.slips)}` : '') + ` | longest stoppage ${agg.maxStuck.toFixed(1)}s`);
  const ev = (k) => agg.events[k] || 0;
  summary.push(`    set pieces & kicks: drop goals ${per(ev('dropgoal'))} of ${per(ev('dropgoal') + ev('dropmiss'))} tried (charged down ${per(ev('chargedown'))}) | 50:22 ${per(ev('fifty22'))} | lineouts ${per(ev('lineoutthrow') + ev('notstraight'))} (stolen ${per(ev('lineoutsteal'))}, not straight ${per(ev('notstraight'))})`);
  if (ev('dropgoal') + ev('dropmiss') > N * 3) { console.log('too many drop goals'); fail++; }
  if (ev('fifty22') > N * 1.5) { console.log('too many 50:22s'); fail++; }
}
console.log('\n' + summary.join('\n'));
console.log(fail ? `FAILURES: ${fail}` : 'OK');
process.exit(fail ? 1 : 0);
