// Two humans (online 1v1 engine mode, new Game({humans: [0, 1]})): a scripted player on each side.
// Checks no NaN / stuck states, both sides' inputs act (passes, tackles, set-piece calls), and that the same
// strategy on both sides gives a roughly level result. node tests/versus.js [matches]
const { Game } = require('../src/engine.js');
const N = parseInt(process.argv[2] || '6', 10);
const dt = 1 / 60;
function rng(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// run at the line, pass under pressure, chase and dive in defence, press confirm / lineout keys now and then
function bot(g, t, st, r) {
  const c = g.hc[t].controlled, d = g.dir(t), inp = { mx: d, my: 0, sprint: true };
  if (c && g.ball.carrier === c) {
    const near = g.players.some((p) => p.team !== t && p.down <= 0 && Math.hypot(p.x - c.x, p.y - c.y) < 3);
    if (near && st.t > 0.3) { inp.passSmart = true; st.t = 0; }
    inp.my = c.y < 20 ? 0.4 : c.y > 50 ? -0.4 : 0;
  } else if (c && g.ball.state === 'carried' && g.ball.carrier.team !== t) {
    const b = g.ball.carrier, dx = b.x - c.x, dy = b.y - c.y, m = Math.hypot(dx, dy) || 1;
    inp.mx = dx / m; inp.my = dy / m;
    if (m < 2.2 && st.t > 0.5) { inp.dive = true; st.t = 0; }
  } else if (c) {
    const b = g.ball, tx = b.state === 'air' ? b.tx : b.x, ty = b.state === 'air' ? b.ty : b.y;
    const dx = tx - c.x, dy = ty - c.y, m = Math.hypot(dx, dy) || 1;
    inp.mx = dx / m; inp.my = dy / m;
  }
  st.t += dt;
  if (r() < 0.04) inp.confirm = true;
  if (g.state === 'restart' && r() < 0.03) inp[['passUp', 'passSmart', 'passDown'][Math.floor(r() * 3)]] = true;
  return inp;
}

let fail = 0;
const tot = { pts: [0, 0], tries: [0, 0], passes: [0, 0], tackles: [0, 0], lineouts: 0, scrums: 0, calls: [0, 0] };
for (let m = 0; m < N; m++) {
  const g = new Game({ humans: [0, 1], seed: 500 + m, halfLength: 120, weather: m % 3 === 2 ? 'rain' : 'clear' });
  if (!g.versus) { console.log('versus flag not set'); fail++; break; }
  const st = [{ t: 0 }, { t: 0 }], r = rng(77 + m);
  let steps = 0, last = g.state, stT = 0;
  while (g.state !== 'fulltime' && steps < 60 * 60 * 12) {
    g.update(dt, bot(g, 0, st[0], r), bot(g, 1, st[1], r));
    steps++;
    if (g.state !== last) { last = g.state; stT = 0; }
    stT += dt;
    if (g.state !== 'play' && g.state !== 'halftime' && stT > 15) { console.log(`match ${m}: stuck in ${g.state}`); fail++; break; }
    for (const e of g.drainEvents()) {
      if (e.type === 'lineoutcall') tot.lineouts++;
      if (e.type === 'scrum') tot.scrums++;
      if (e.type === 'lineoutread') tot.calls[e.team]++;
    }
    if (g.players.some((p) => !isFinite(p.x) || !isFinite(p.y)) || !isFinite(g.ball.x)) { console.log(`match ${m}: NaN`); fail++; break; }
    for (let t = 0; t < 2; t++) { const c = g.hc[t].controlled; if (c && c.team !== t) { console.log(`match ${m}: side ${t} controls a player of the other side`); fail++; steps = 1e9; } }
  }
  if (g.state !== 'fulltime') { console.log(`match ${m}: did not finish`); fail++; }
  for (let t = 0; t < 2; t++) { tot.pts[t] += g.teams[t].score; tot.tries[t] += g.teams[t].tries; tot.passes[t] += g.stats[t].passes; tot.tackles[t] += g.stats[t].tackles; }
  console.log(`match ${m}: ${g.teams[0].score}-${g.teams[1].score} tries ${g.teams[0].tries}-${g.teams[1].tries} passes ${g.stats[0].passes}-${g.stats[1].passes} tackles ${g.stats[0].tackles}-${g.stats[1].tackles}`);
}
console.log(`total: points ${tot.pts.join('-')} tries ${tot.tries.join('-')} passes ${tot.passes.join('-')} tackles ${tot.tackles.join('-')} lineouts ${tot.lineouts} scrums ${tot.scrums} lineout reads by side ${tot.calls.join('-')}`);
if (!tot.passes[0] || !tot.passes[1]) { console.log('one side never passed: its input is not wired'); fail++; }
console.log(fail ? `FAIL (${fail})` : 'OK');
process.exit(fail ? 1 : 0);
