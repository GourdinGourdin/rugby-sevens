// Simulates simple human strategies against the CPU to catch exploits.
// node tests/human.js [matches] [difficulty]  (prints turnovers lost per match too)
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
  // stand still (does the AI score at a sane rate?)
  idle: (g) => ({ confirm: Math.random() < 0.05 }),
  // zig-zag sprint
  zigzag: (g, st) => { st.t += dt; return { mx: g.dir(0), my: Math.sin(st.t * 3), sprint: true, confirm: Math.random() < 0.05 }; },
};

for (const [name, fn] of Object.entries(strategies)) {
  let pf = 0, pa = 0, tf = 0, ta = 0, lost = 0, passes = 0;
  for (let m = 0; m < N; m++) {
    const g = new Game({ seed: 77 + m, difficulty: diff, halfLength: 180 });
    const st = { t: 0 };
    let steps = 0;
    while (g.state !== 'fulltime' && steps++ < 60 * 60 * 15) g.update(dt, fn(g, st));
    lost += g.stats[1].turnovers; passes += g.stats[0].passes; pf += g.teams[0].score; pa += g.teams[1].score; tf += g.teams[0].tries; ta += g.teams[1].tries;
  }
  console.log(`${name.padEnd(8)} avg ${(pf / N).toFixed(1)} - ${(pa / N).toFixed(1)}   tries ${(tf / N).toFixed(1)} v ${(ta / N).toFixed(1)}   passes ${(passes / N).toFixed(0)}  ball lost ${(lost / N).toFixed(1)}`);
}
