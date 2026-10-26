// Simulates simple human strategies against the CPU to catch exploits.
// node tests/human.js [matches] [difficulty] [strategy]  (prints turnovers lost per match too; WET=1 plays in the rain)
const { Game } = require('../src/engine.js');
const N = parseInt(process.argv[2] || '4', 10);
const diff = process.argv[3] || 'normal';
const dt = 1 / 60;

const strategies = {
  // hold forward + sprint, never pass
  straight: (g) => ({ mx: g.dir(0), my: 0, sprint: true, confirm: Math.random() < 0.05 }),
  // run forward, smart-pass when a defender is close
  passer: (g, st) => {
    const c = g.controlled, inp = { mx: g.dir(0), my: 0, sprint: true };
    if (c && g.ball.carrier === c) {
      const near = g.players.some((p) => p.team === 1 && p.down <= 0 && Math.hypot(p.x - c.x, p.y - c.y) < 3);
      if (near && st.t > 0.3) { inp.passSmart = true; st.t = 0; }
    }
    if (c && g.ball.carrier !== c && g.ball.state === 'carried') {
      // defend: chase the carrier
      const b = g.ball.carrier;
      const dx = b.x - c.x, dy = b.y - c.y, d = Math.hypot(dx, dy) || 1;
      inp.mx = dx / d; inp.my = dy / d;
      if (d < 2.2 && st.t > 0.5) { inp.dive = true; st.t = 0; }
    }
    st.t += dt;
    inp.confirm = Math.random() < 0.05;
    return inp;
  },
  // a reasonable player: run at space, sidestep the first defender, pass when still under pressure, AI assist on defence
  decent: (g, st) => {
    st.t += dt;
    const c = g.controlled, inp = { confirm: Math.random() < 0.05 };
    if (!c || g.ball.carrier !== c) return inp;
    const d = g.dir(0);
    const opps = g.players.filter((p) => p.team === 1 && p.down <= 0);
    let nd = 99, ny = 0;
    for (const o of opps) { const dd = Math.hypot(o.x - c.x, o.y - c.y); if ((o.x - c.x) * d > -1 && dd < nd) { nd = dd; ny = o.y - c.y; } }
    inp.mx = d; inp.my = Math.max(-1, Math.min(1, (nd < 8 ? -Math.sign(ny) * 0.6 : 0) + (c.y < 12 ? 0.8 : c.y > 58 ? -0.8 : 0))); inp.sprint = c.stamina > 0.25 || nd < 6;
    if (nd < 3 && c.stepCd <= 0) inp.sidestep = true;
    else if (nd < 2.5 && c.fendCd <= 0) inp.fend = true;
    else if (nd < 2.2 && st.t > 0.4) { const r = g.pickReceiver(c, 0, 'human'); if (r && r._open > 5) { inp.passSmart = true; st.t = 0; } }
    return inp;
  },
  // stand still (does the AI score at a sane rate?)
  idle: (g) => ({ confirm: Math.random() < 0.05 }),
  // zig-zag sprint
  zigzag: (g, st) => { st.t += dt; return { mx: g.dir(0), my: Math.sin(st.t * 3), sprint: true, confirm: Math.random() < 0.05 }; },
};

const only = process.argv[4];
for (const [name, fn] of Object.entries(strategies)) {
  if (only && name !== only) continue;
  let pf = 0, pa = 0, tf = 0, ta = 0, lost = 0, passes = 0;
  for (let m = 0; m < N; m++) {
    const g = new Game({ seed: 77 + m, difficulty: diff, halfLength: 180, weather: process.env.WET === '1' ? 'rain' : 'clear' });
    const st = { t: 0 };
    let steps = 0;
    while (g.state !== 'fulltime' && steps++ < 60 * 60 * 15) g.update(dt, fn(g, st));
    lost += g.stats[1].turnovers; passes += g.stats[0].passes; pf += g.teams[0].score; pa += g.teams[1].score; tf += g.teams[0].tries; ta += g.teams[1].tries;
  }
  console.log(`${name.padEnd(8)} avg ${(pf / N).toFixed(1)} - ${(pa / N).toFixed(1)}   tries ${(tf / N).toFixed(1)} v ${(ta / N).toFixed(1)}   passes ${(passes / N).toFixed(0)}  ball lost ${(lost / N).toFixed(1)}`);
}
