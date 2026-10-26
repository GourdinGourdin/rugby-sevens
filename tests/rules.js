// Scripted checks of the set-piece and kicking laws: node tests/rules.js
// drop goals (human power bar and AI), 50:22, lineout throw (call, not straight, read)
const { Game, TUNE } = require('../src/engine.js');
const dt = 1 / 120;
let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log('FAIL', msg); } else console.log('ok  ', msg); };

// a live-play scene: team 0 attacks x=110 (first half); `carrier` gets the ball at (x, y); everyone else far away
function scene(seed, x, y, opts = {}) {
  const g = new Game({ seed, halfLength: 9999, autopilot: !!opts.autopilot, weather: 'clear' });
  g.state = 'play'; g.stateT = 0;
  const p = g.players[5];
  for (const q of g.players) {
    if (q === p) g.place(q, x, y);
    else if (q.team === 0) g.place(q, x - 12 - q.slot, 10 + q.slot * 8);
    else g.place(q, opts.defX != null ? opts.defX : 20, 8 + q.slot * 9);
  }
  g.giveBall(p, 'pickup');
  if (!opts.autopilot) g.update(dt, {}); // the button starts released (a held key is only armed once let go)
  g.drainEvents();
  return { g, p };
}
function run(g, sec, inp = {}, until) {
  const evs = [];
  for (let t = 0; t < sec; t += dt) {
    g.update(dt, inp);
    evs.push(...g.drainEvents());
    if (until && until(g, evs)) break;
  }
  return evs;
}
const has = (evs, type, f) => evs.some((e) => e.type === type && (!f || f(e)));

// ---------- drop goals ----------
{
  // human: hold H for exactly the ideal power, let go: 3 points
  const { g, p } = scene(11, 88, 35);
  const o = g.dropOdds(p);
  ok(o.inRange && Math.abs(o.range - 22) < 0.5, `drop odds from 22 m in front: range ${o.range.toFixed(1)}, window ${o.center.toFixed(2)} ± ${o.half.toFixed(3)}`);
  const holdSteps = Math.round(o.center / TUNE.dropRate / dt);
  const evs = [];
  for (let i = 0; i < holdSteps; i++) { g.update(dt, { dropHeld: true }); evs.push(...g.drainEvents()); }
  ok(p.dropCharge > 0 && has(evs, 'dropset'), 'holding H swings the boot (dropset, power bar filling)');
  evs.push(...run(g, 4, {}, (gg) => gg.state === 'dropgoal'));
  ok(g.state === 'dropgoal' && g.teams[0].score === 3 && has(evs, 'dropgoal'), `drop goal from in front scores 3 (score ${g.teams[0].score}, state ${g.state})`);
  run(g, 4, {}, (gg) => gg.state === 'kickoff');
  ok(g.state === 'kickoff' && g.kickoffTeam === 0, 'after a drop goal the scoring side kicks off (sevens law)');
}
{
  // let go far too early: short, no points
  const { g, p } = scene(12, 88, 35);
  for (let i = 0; i < 12; i++) g.update(dt, { dropHeld: true });
  const evs = run(g, 4, {}, (gg, e) => has(e, 'dropmiss'));
  ok(g.teams[0].score === 0 && has(evs, 'dropmiss', (e) => e.how === 'short'), 'a drop goal let go too early falls short');
}
{
  // hold on until the bar tops out: hooked wide
  const { g } = scene(13, 88, 35);
  const evs = run(g, 3, { dropHeld: true }, (gg, e) => has(e, 'dropmiss') || gg.state === 'dropgoal');
  evs.push(...run(g, 3, {}, (gg, e) => has(e, 'dropmiss') || gg.state === 'dropgoal'));
  ok(g.teams[0].score === 0 && has(evs, 'dropmiss', (e) => e.how === 'wide'), 'holding the bar to the top hooks it wide');
}
{
  // out of range: no swing, a popup
  const { g, p } = scene(14, 40, 35);
  const evs = run(g, 0.3, { dropHeld: true });
  ok(p.dropCharge === 0 && has(evs, 'popup', (e) => /RANGE/.test(e.text)), 'out of range (70 m): no drop goal, a popup says so');
}
{
  // a defender on top of the kicker can charge it down (over several seeds at least once, never a score)
  let charged = 0, scored = 0;
  for (let s = 0; s < 12; s++) {
    const { g, p } = scene(100 + s, 88, 35, { defX: 95 });
    const o = g.dropOdds(p);
    const blk = g.players[7 + 3]; g.place(blk, 89.2, 35.2);
    g.dropGoal(p, o.center);
    const evs = run(g, 3, {}, (gg, e) => has(e, 'dropmiss') || gg.state === 'dropgoal');
    if (has(evs, 'chargedown')) charged++;
    if (g.state === 'dropgoal') scored++;
  }
  ok(charged >= 2, `a defender on the kicker charges drop goals down (${charged}/12)`);
}
{
  // the AI goes for the drop goal when level, late in the second half and in range
  let tried = 0;
  for (let s = 0; s < 6; s++) {
    const { g } = scene(200 + s, 84, 35, { autopilot: true, defX: 112 });
    g.half = 2; g.clock = g.periodLen() - 5; g.teams[0].score = g.teams[1].score = 7;
    for (const q of g.players) if (q.team === 1) g.place(q, 114, 8 + q.slot * 9);
    const evs = run(g, 2, {}, (gg, e) => has(e, 'dropset'));
    if (has(evs, 'dropset', (e) => e.team === 0)) tried++;
  }
  ok(tried >= 4, `AI takes the late drop goal when level (${tried}/6)`);
}

// ---------- 50:22 ----------
function kickOut(seed, fromX, tx, ty) {
  const { g, p } = scene(seed, fromX, 35, { defX: 20 });
  for (const q of g.players) if (q.team === 1) g.place(q, 20, 8 + q.slot * 9);
  g.kickTo(p, tx, ty, 2.0, 'punt');
  const evs = run(g, 6, {}, (gg) => gg.state !== 'play');
  return { g, evs };
}
{
  const { g, evs } = kickOut(31, 52, 96, 1.5);
  ok(g.state === 'restart' && g.restart.kind === 'LINEOUT' && g.restart.team === 0 && has(evs, 'fifty22'),
    `50:22: kicked from own half (x 52), bounced in, out at x ${g.restart && g.restart.x.toFixed(1)} -> kicking side throws in (team ${g.restart && g.restart.team})`);
}
{
  const { g, evs } = kickOut(32, 66, 96, 1.5);
  ok(g.state === 'restart' && g.restart.kind === 'LINEOUT' && g.restart.team === 1 && !has(evs, 'fifty22'), 'kicked from the opponents\' half: normal lineout to the other side');
}
{
  const { g, evs } = kickOut(33, 52, 96, -6);
  ok(g.state === 'restart' && g.restart.kind === 'LINEOUT' && g.restart.team === 1 && !has(evs, 'fifty22'), 'out on the full (no bounce): normal lineout to the other side');
}
{
  const { g, evs } = kickOut(34, 30, 60, 1.5);
  ok(g.state === 'restart' && g.restart.team === 1 && !has(evs, 'fifty22'), 'bounced out before the 22: no 50:22');
}

// ---------- lineout ----------
function lineout(seed, team) {
  const g = new Game({ seed, halfLength: 9999, weather: 'clear' });
  g.state = 'play';
  g.startRestart(team, 80, 4, 'LINEOUT');
  run(g, 5, {}, (gg) => gg.restart && gg.restart.lo && gg.restart.lo.phase === 'call');
  return g;
}
{
  // your throw: call the back jumper when the marker is centred
  const g = lineout(41, 0), lo = g.restart.lo;
  ok(lo && lo.phase === 'call' && lo.humanAtt, 'your lineout reaches the call phase (timing bar running)');
  run(g, 2, {}, (gg) => Math.abs(gg.restart.lo.marker) < 0.05 && gg.restart.lo.t > 0.2);
  const jumper = g.restart.packs[0][2];
  g.update(dt, { passDown: true });
  ok(lo.call === 2 && lo.q > 0.9 && lo.phase === 'throw', `K calls the back jumper, centred timing gives a straight throw (q ${lo.q.toFixed(2)})`);
  const evs = run(g, 2, {}, (gg) => gg.state !== 'restart');
  ok(g.state === 'play' && g.ball.state === 'carried' && (has(evs, 'lineout') || has(evs, 'lineoutsteal')), `the throw is contested and someone takes it (${g.ball.carrier === jumper ? 'our jumper' : g.ball.carrier && g.ball.carrier.team === 1 ? 'stolen' : '?'})`);
}
{
  // a mistimed throw (marker at the end of the bar) is not straight: scrum to them on the 15 m line
  const g = lineout(42, 0);
  run(g, 2, {}, (gg) => Math.abs(gg.restart.lo.marker) > 0.95 && gg.restart.lo.t > 0.2);
  const evs = [];
  g.update(dt, { passSmart: true }); evs.push(...g.drainEvents());
  ok(has(evs, 'notstraight') && g.state === 'restart' && g.restart.kind === 'SCRUM' && g.restart.team === 1 && g.restart.y === 15, 'crooked throw: not straight, scrum to the other side on the 15 m line');
}
{
  // their throw: J reads the front; the AI throws after a moment
  const g = lineout(43, 1);
  ok(g.restart.lo.humanDef, 'their lineout: you are asked to read the throw');
  g.update(dt, { passUp: true });
  ok(g.restart.lo.read === 0, 'J contests the front jumper');
  const evs = run(g, 4, {}, (gg) => gg.state !== 'restart');
  ok(g.state === 'play' || (g.state === 'restart' && g.restart.kind === 'SCRUM'), `the AI throws in by itself (${evs.filter((e) => /lineout|notstraight|knockon/.test(e.type)).map((e) => e.type).join(', ')})`);
}
{
  // AI v AI lineouts: mostly kept by the throwing side
  let won = 0, n = 0;
  for (let s = 0; s < 60; s++) {
    const g = new Game({ seed: 500 + s, halfLength: 9999, autopilot: true, weather: 'clear' });
    g.state = 'play'; g.startRestart(s % 2, 70, 66, 'LINEOUT');
    const evs = run(g, 8, {}, (gg) => gg.state !== 'restart');
    n++; if (has(evs, 'lineout', (e) => e.team === s % 2)) won++;
  }
  ok(won / n > 0.7 && won / n < 0.97, `AI throwing sides keep ${won}/${n} lineouts`);
}

console.log(`\n${checks - fails}/${checks} checks passed`);
process.exit(fails ? 1 : 0);
