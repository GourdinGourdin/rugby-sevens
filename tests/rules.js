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
  ok(tried >= 3, `AI takes the late drop goal when level (${tried}/6)`);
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
  ok(g.state === 'restart' && g.restart.kind === 'LINEOUT' && g.restart.team === 1 && !has(evs, 'fifty22') && Math.abs(g.restart.x - 52) < 2, 'out on the full (no bounce) from outside the 22: lineout back at the kick, to the other side');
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

// ---------- dive-tackle spill ----------
// the scripted tackle scene: `carrierTeam` has the ball at (60, 35); a tackler placed just behind
// him either dives in on the human's command (autopilot off) or is left to the AI chase
function tackleScene(seed, carrierTeam, autopilot) {
  const g = new Game({ seed, halfLength: 9999, autopilot: !!autopilot, weather: 'clear' });
  g.state = 'play'; g.stateT = 0;
  const c = g.players[carrierTeam * 7 + 5];
  for (const q of g.players) {
    if (q === c) g.place(q, 60, 35);
    else if (q.team === carrierTeam) g.place(q, carrierTeam ? 90 : 30, 8 + q.slot * 9); // support a long way back
    else g.place(q, carrierTeam ? 30 : 90, 8 + q.slot * 9);
  }
  g.giveBall(c, 'pickup');
  if (!autopilot) {
    // the human defender, 2 m behind the carrier (from the carrier's attacking direction)
    const d = g.players[(1 - carrierTeam) * 7 + 3];
    g.place(d, 60 + (carrierTeam ? 2.2 : -2.2), 35);
    g.setControlled(d);
    g.update(dt, {});
  }
  g.drainEvents();
  return { g, c };
}
{
  // the law: ~20% of dive tackles dislodge the ball — a legal spill, not a knock-on, no scrum
  let spills = 0, tackles = 0, n = 60;
  for (let s = 0; s < n; s++) {
    const { g } = tackleScene(300 + s, 1, false);
    const inp = { dive: true, mx: -1 };
    const evs = run(g, 1.5, inp, (gg, e) => has(e, 'spill', (x) => x.kind === 'dive') || gg.state === 'ruck' || gg.state === 'try');
    const spilled = has(evs, 'spill', (x) => x.kind === 'dive');
    if (spilled) {
      spills++;
      ok(g.ball.state === 'loose' && g.state === 'play' && !has(evs, 'knockon') && !has(evs, 'fumble'),
        `seed ${300 + s}: spilled ball is loose, no knock-on, no scrum (ball ${g.ball.state}, state ${g.state})`);
    }
    if (has(evs, 'tackle')) tackles++;
  }
  ok(tackles >= n * 0.9, `the dive tackle lands (${tackles}/${n} completed)`);
  ok(spills / tackles > 0.1 && spills / tackles < 0.33, `dive tackles spill the ball ~20% of the time (${spills}/${tackles} = ${(spills / tackles * 100).toFixed(0)}%)`);
}
{
  // wet weather and poor hands raise the spill chance, secure hands and dry days hold it
  const gDry = new Game({ seed: 9, halfLength: 9999, weather: 'clear' });
  const gWet = new Game({ seed: 9, halfLength: 9999, weather: 'rain', rainIntensity: 0.9 });
  const c = gDry.players[5], tk = gDry.players[10];
  const base = gDry.diveSpillChance(c, tk);
  const wet = gWet.diveSpillChance(gWet.players[5], gWet.players[10]);
  const sure = gDry.players[5], sloppy = gDry.players[6];
  sure.han = 95; sloppy.han = 55;
  ok(Math.abs(base - 0.2) < 0.02, `dive spill base chance is ~20% in normal conditions (${(base * 100).toFixed(1)}%)`);
  ok(wet > base + 0.05, `a wet ball spills more often (${(wet * 100).toFixed(1)}% vs ${(base * 100).toFixed(1)}%)`);
  ok(gDry.diveSpillChance(sure, tk) < gDry.diveSpillChance(sloppy, tk), 'secure carriers hold the ball in the tackle');
}
{
  // the same law when the human's own carrier is dive-tackled: the ball comes loose either way
  // (an AI tackler is given the dive; the carrier is the human's controlled player)
  let spills = 0, tackles = 0, n = 40;
  for (let s = 0; s < n; s++) {
    const g = new Game({ seed: 500 + s, halfLength: 9999, weather: 'clear' });
    g.state = 'play'; g.stateT = 0;
    const c = g.players[5];
    for (const q of g.players) {
      if (q === c) g.place(q, 60, 35);
      else if (q.team === 0) g.place(q, 30, 8 + q.slot * 9);
      else g.place(q, 90, 8 + q.slot * 9);
    }
    g.giveBall(c, 'pickup');
    g.update(dt, {}); g.drainEvents();
    const d = g.players[7 + 3];
    g.place(d, 61.8, 35); // behind the carrier
    d.vx = -11; d.dive = 0.38; // a dive tackle flying in
    const evs = run(g, 1.5, {}, (gg, e) => has(e, 'spill', (x) => x.kind === 'dive') || gg.state === 'ruck' || gg.state === 'try');
    if (has(evs, 'spill', (x) => x.kind === 'dive' && x.team === 0)) spills++;
    if (has(evs, 'tackle')) tackles++;
  }
  ok(spills > 0 && spills / tackles > 0.08 && spills / tackles < 0.33,
    `the human's carrier can be dive-tackled loose too (${spills}/${tackles} = ${(spills / tackles * 100).toFixed(0)}%)`);
  // and the AI does launch dives of its own in the chase
  let dives = 0, m = 60;
  for (let s = 0; s < m; s++) {
    const g = new Game({ seed: 400 + s, halfLength: 9999, autopilot: true, weather: 'clear' });
    g.state = 'play'; g.stateT = 0;
    const c = g.players[5];
    for (const q of g.players) {
      if (q === c) g.place(q, 60, 35);
      else if (q.team === 0) g.place(q, 30, 8 + q.slot * 9);
      else g.place(q, 90, 8 + q.slot * 9);
    }
    g.giveBall(c, 'pickup'); g.drainEvents();
    g.place(g.players[7 + 3], 57.8, 35); // a chaser just out of arm's reach
    const evs = run(g, 1.5, {}, (gg, e) => has(e, 'spill', (x) => x.kind === 'dive') || gg.state === 'ruck' || gg.state === 'try');
    if (has(evs, 'dive')) dives++;
  }
  ok(dives > 5, `AI chasers launch dive tackles of their own (${dives}/${m})`);
}
{
  // a scripted spill (seeded): the loose ball is fair game — the other side runs onto it and plays on
  const { g } = tackleScene(300, 1, false);
  const evs = run(g, 1.5, { dive: true, mx: -1 }, (gg, e) => has(e, 'spill', (x) => x.kind === 'dive'));
  ok(has(evs, 'spill', (x) => x.kind === 'dive'), 'seeded dive-tackle spill happens');
  const looseAt = { x: g.ball.x, y: g.ball.y };
  // a team0 runner 2 m from the spilled ball (the tackler is on the deck, the carrier pinned)
  const runner = g.players[0 * 7 + 1];
  g.place(runner, looseAt.x + 2, looseAt.y);
  run(g, 2.5, { mx: -1 }, (gg) => gg.ball.state === 'carried');
  ok(g.ball.state === 'carried' && g.ball.carrier === runner && g.state === 'play',
    `either side can win the spilled ball: the other side's runner picks it up (${g.ball.carrier && g.ball.carrier.team === 0 ? 'opposition' : '?'} recovered, state ${g.state})`);
}

// ---------- touch law ----------
{
  // kicked out on the full from open play outside the own 22: no gain of ground, back to the kick
  const { g } = kickOut(35, 60, 100, -6);
  ok(g.state === 'restart' && g.restart.kind === 'LINEOUT' && g.restart.team === 1 && Math.abs(g.restart.x - 60) < 2,
    `out on the full from outside the 22 (kick from x 60): lineout back at the mark of the kick (x ${g.restart && g.restart.x.toFixed(1)}), other side throws`);
}
{
  // kicked out on the full from inside the own 22: the lineout stands where the ball crossed touch
  const { g } = kickOut(36, 25, 100, -6);
  ok(g.state === 'restart' && g.restart.kind === 'LINEOUT' && g.restart.team === 1 && g.restart.x > 80,
    `out on the full from inside the 22 (kick from x 25): lineout where it crossed (x ${g.restart && g.restart.x.toFixed(1)})`);
}
{
  // a penalty put to touch: the kicking side keeps the throw at the crossing point
  const g = new Game({ seed: 37, halfLength: 9999, weather: 'clear' });
  g.state = 'play'; g.stateT = 0;
  g.startRestart(0, 70, 4, 'PENALTY');
  run(g, 12, { dive: true }, (gg) => gg.state === 'restart' && gg.restart && gg.restart.kind === 'LINEOUT');
  ok(g.state === 'restart' && g.restart.kind === 'LINEOUT' && g.restart.team === 0 && g.restart.x > 80,
    `penalty kicked to touch: the kicking side throws in where it crossed (x ${g.restart && g.restart.x.toFixed(1)})`);
}
{
  // the carrier stepping into touch: lineout to the other side where he crossed
  const { g } = scene(38, 60, 68.4, { defX: 20 });
  run(g, 2, { my: 1 }, (gg) => gg.state === 'restart');
  ok(g.state === 'restart' && g.restart.kind === 'LINEOUT' && g.restart.team === 1 && Math.abs(g.restart.x - 60) < 3,
    `carrier into touch: lineout where he crossed (x ${g.restart && g.restart.x.toFixed(1)}), other side throws`);
}

// ---------- scrum feed ----------
function scrumScene(seed, team, autopilot) {
  const g = new Game({ seed, halfLength: 9999, autopilot: !!autopilot, weather: 'clear' });
  g.state = 'play'; g.stateT = 0;
  g.startRestart(team, 70, 35, 'SCRUM');
  return g;
}
{
  // AI v AI: the ball is hooked to the back of the row, contested but stable, no resets
  let kept = 0, steals = 0, wheels = 0, n = 30, slowest = 0;
  for (let s = 0; s < n; s++) {
    const t = s % 2;
    const g = scrumScene(600 + s, t, true);
    const T0 = g.time;
    const evs = run(g, 8, {}, (gg) => gg.state === 'play' && gg.ball.carrier);
    slowest = Math.max(slowest, g.time - T0);
    const fed = g.restart.rec;
    const wonIt = g.ball.carrier && g.ball.carrier.team === t;
    if (wonIt) kept++;
    if (has(evs, 'scrumsteal')) steals++;
    if (has(evs, 'scrumwheel')) wheels++;
    if (wonIt && g.ball.carrier !== fed) { ok(false, 'the strike must be hooked back to the half-back'); }
  }
  ok(kept + steals === n, `every scrum resolves to one side without a reset (${kept} kept + ${steals} against the head, worst ${slowest.toFixed(1)} s)`);
  ok(kept / n > 0.8 && steals > 0, `the feed side hooks it back most of the time (${kept}/${n}), a real contest at the strike (${steals} against the head)`);
  ok(wheels > 0 && wheels <= n * 0.2, `the scrum occasionally wheels without a reset (${wheels}/${n})`);
}
{
  // the human scrum-half times the feed: SPACE as the packs settle is a clean strike
  let prompt = 0, early = 0, n = 24;
  for (let s = 0; s < n; s++) {
    // settled feed: press SPACE once the feed phase is 0.2 s old
    const g = scrumScene(700 + s, 0, false);
    let fed = false;
    for (let t = 0; t < 8 && !(g.state === 'play' && g.ball.carrier); t += dt) {
      const sc = g.restart && g.restart.sc;
      g.update(dt, sc && sc.phase === 'feed' && !fed && sc.t > 0.2 ? (fed = true, { passSmart: true }) : {});
    }
    if (g.state === 'play' && g.ball.carrier && g.ball.carrier.team === 0) prompt++;
  }
  for (let s = 0; s < n; s++) {
    // mashed before the packs are square: a telegraphed feed
    const g = scrumScene(800 + s, 0, false);
    let fed = false;
    for (let t = 0; t < 8 && !(g.state === 'play' && g.ball.carrier); t += dt) {
      const sc = g.restart && g.restart.sc;
      g.update(dt, sc && sc.phase === 'feed' && !fed ? (fed = true, { passSmart: true }) : {});
    }
    if (g.state === 'play' && g.ball.carrier && g.ball.carrier.team === 0) early++;
  }
  ok(prompt >= n * 0.9, `a settled feed is a clean strike (${prompt}/${n} kept)`);
  ok(early < prompt, `a mistimed feed gives the opposition a real chance at it (${early}/${n} kept when mashed early vs ${prompt}/${n} settled)`);
}
{
  // nobody feeds: the scrum does not hang — the half-back puts it in by himself
  const g = scrumScene(750, 0, false);
  const evs = run(g, 8, {}, (gg) => gg.state === 'play' && gg.ball.carrier);
  ok(g.state === 'play' && g.ball.carrier && has(evs, 'scrum'), 'an untaken feed resolves by itself (no endless scrum)');
}

// ---------- 22 drop-out ----------
{
  // grounded in-goal by the defence after an attack kick: 22 drop-out, struck as a drop kick
  const { g, p } = scene(903, 88, 35, { defX: 40 });
  g.kickTo(p, 114, 35, 2.0, 'punt');
  const d = g.players[7 + 5];
  g.place(d, 111.5, 35); // under the descending ball, in-goal
  const evs = run(g, 14, {}, (gg) => gg.state === 'restart' && gg.restart && gg.restart.kind === '22 DROP-OUT');
  ok(g.state === 'restart' && g.restart.kind === '22 DROP-OUT' && g.restart.team === 1 && Math.abs(g.restart.x - 88) < 1,
    `touching down an attack kick in-goal: 22 drop-out to the defence (mark x ${g.restart && g.restart.x.toFixed(1)})`);
  const evs2 = run(g, 14, {}, (gg) => gg.state === 'play' && gg.ball.kicked && gg.ball.kickType === 'dropout');
  ok(has(evs2, 'kick', (e) => e.kind === 'dropout') && g.ball.kicked && g.ball.state === 'air' && !g.ball.carrier,
    'the drop-out is struck as a kick from the 22 — the chase is on, not a run-out');
  ok(g.ball.tx < 80, `the drop-out travels downfield past the 22 (landing x ${g.ball.tx.toFixed(1)})`);
}
{
  // the attack's kick sails out over the dead-ball line: 22 drop-out as well
  const { g, p } = scene(901, 88, 35, { defX: 40 });
  g.kickTo(p, 128, 35, 2.2, 'punt');
  run(g, 8, {}, (gg) => gg.state === 'restart' && gg.restart && gg.restart.kind === '22 DROP-OUT');
  ok(g.state === 'restart' && g.restart.kind === '22 DROP-OUT' && g.restart.team === 1 && Math.abs(g.restart.x - 88) < 1,
    'kick out over the dead-ball line: 22 drop-out from the 22 to the defence');
}

// ---------- ruck offside gate ----------
{
  // a defender caught on the wrong side of the ball at the tackle is offside: he retires to his own
  // side and may not make a play for a beat
  const g = new Game({ seed: 21, halfLength: 9999, autopilot: true, weather: 'clear' });
  g.state = 'play'; g.stateT = 0;
  const c = g.players[5];
  for (const q of g.players) {
    if (q === c) g.place(q, 60, 35);
    else if (q.team === 0) g.place(q, 40, 10 + q.slot * 9);
    else g.place(q, 92, 10 + q.slot * 9);
  }
  const wrong = g.players[7 + 5];
  g.place(wrong, 54, 42); // downfield of the ball, on his feet
  g.giveBall(c, 'pickup'); g.drainEvents();
  g.startRuck(c);
  const evs = g.drainEvents();
  ok(wrong.offside > 0 && has(evs, 'offside', (e) => e.kind === 'gate'),
    'a defender caught on the wrong side of the ball is offside at the ruck');
  const x0 = wrong.x;
  run(g, 0.8, {});
  ok(wrong.x > x0 + 2, `the offside defender retires to his own side (${x0.toFixed(1)} -> ${wrong.x.toFixed(1)})`);
  run(g, 1.2, {});
  ok(wrong.offside <= 0, 'the offside flag runs off after a beat');
}
{
  // an attacker past the tail of the ruck is out of the play for a beat: he may not touch the ball
  // (and retires behind it); once the flag runs down he is back in the game
  const g = new Game({ seed: 22, halfLength: 9999, autopilot: true, weather: 'clear' });
  g.state = 'play'; g.stateT = 0;
  const c = g.players[5];
  for (const q of g.players) {
    if (q === c) g.place(q, 60, 35);
    else if (q.team === 0) g.place(q, 40, 10 + q.slot * 9);
    else g.place(q, 92, 10 + q.slot * 9);
  }
  const past = g.players[2];
  g.place(past, 61.2, 22); // beyond the tail of the ruck
  g.giveBall(c, 'pickup'); g.drainEvents();
  g.startRuck(c);
  const evs = g.drainEvents();
  ok(past.offside > 0 && has(evs, 'offside', (e) => e.kind === 'tail'),
    'an attacker past the tail of the ruck is offside');
  // back to open play with a loose ball at his feet: he cannot touch it while the flag runs
  g.state = 'play'; g.stateT = 0;
  g.place(c, 44, 35); // the old carrier is out of the way: this is the flagged man's race
  Object.assign(g.ball, { x: past.x, y: past.y, z: 0, vx: 0, vy: 0, vz: 0, state: 'loose', carrier: null, target: null, kicked: false });
  run(g, 0.45, {});
  ok(g.ball.state === 'loose' && g.ball.carrier !== past,
    'the offside attacker may not pick the ball up while the flag runs');
  run(g, 2.5, {}, (gg) => gg.ball.carrier);
  ok(g.ball.carrier === past || g.ball.state === 'dead',
    'once the flag runs down he is back in the play');
}
{
  // a defender arriving from the side cannot contest the breakdown: at the ruck penalty cadence he
  // is pinged, otherwise he is out of the play for a beat (sevens: flow first)
  let flags = 0, pens = 0, n = 50;
  for (let s = 0; s < n; s++) {
    const g = new Game({ seed: 900 + s, halfLength: 9999, autopilot: true, weather: 'clear' });
    g.state = 'play'; g.stateT = 0;
    const c = g.players[5];
    for (const q of g.players) {
      if (q === c) g.place(q, 60, 35);
      else if (q.team === 0) g.place(q, 40, 10 + q.slot * 9);
      else g.place(q, 92, 10 + q.slot * 9);
    }
    // the only defender near the ruck is wide of the gate, on his feet
    g.place(g.players[7 + 3], 60.7, 37.4);
    g.giveBall(c, 'pickup'); g.drainEvents();
    g.startRuck(c);
    const evs = g.drainEvents();
    if (has(evs, 'offside', (e) => e.kind === 'gate' && e.id === 7 + 3)) flags++;
    if (has(evs, 'penalty', (e) => e.reason === 'NOT THROUGH THE GATE')) pens++;
  }
  ok(flags >= 3, `side-arrivals are caught by the gate (${flags}/${n} rucks flagged, never able to contest)`);
  ok(pens >= 1 && pens <= n * 0.15, `side-arrival penalties come at the ruck cadence, not a whistle-fest (${pens}/${n})`);
}
{
  // the human jackal from the side is refused with a word to the wise
  const g = new Game({ seed: 23, halfLength: 9999, weather: 'clear' });
  g.state = 'play'; g.stateT = 0;
  const c = g.players[7 + 5]; // their carrier
  for (const q of g.players) {
    if (q === c) g.place(q, 60, 35);
    else if (q.team === 1) g.place(q, 92, 10 + q.slot * 9);
    else g.place(q, 40, 10 + q.slot * 9);
  }
  const h = g.players[3];
  g.place(h, 60.7, 38.5); // near the ball but wide of the gate
  g.giveBall(c, 'pickup'); g.drainEvents();
  g.startRuck(c);
  g.setControlled(h);
  const evs = run(g, 0.3, { sidestep: true });
  ok(has(evs, 'popup', (e) => /GATE/.test(e.text)) && !g.ruck.def,
    'jackalling in from the side is refused: use the gate');
}

// ---------- quick throw-in ----------
{
  // a kick to touch opens the window; carrying the ball into touch does not
  const { g, p } = scene(51, 60, 35, { defX: 20 });
  g.kickTo(p, 100, 74, 2.0, 'punt');
  run(g, 6, {}, (gg) => gg.state === 'restart');
  ok(g.state === 'restart' && g.restart.kind === 'LINEOUT' && g.restart.quick,
    'a kick to touch opens the quick throw window before the lineout forms');
  const g2 = scene(52, 60, 68.4, { defX: 20 }).g;
  run(g2, 3, { my: 1 }, (gg) => gg.state === 'restart');
  ok(g2.state === 'restart' && g2.restart.kind === 'LINEOUT' && !g2.restart.quick,
    'a carry into touch gets no quick throw: the lineout forms');
}
{
  // the AI slings it in when the defence is not on the ball and the numbers favour going now
  const g = new Game({ seed: 53, halfLength: 9999, autopilot: true, weather: 'clear' });
  g.state = 'play'; g.stateT = 0;
  for (const q of g.players) {
    if (q.team === 1) g.place(q, 95 + q.slot, 12 + q.slot * 7);
    else g.place(q, 82 + q.slot * 2, 8 + q.slot * 3);
  }
  g.kickTo(g.players[7 + 5], 88, -10, 2.0, 'punt'); // out near the waiting receivers
  const evs = run(g, 12, {}, (gg, e) => has(e, 'quickthrow'));
  run(g, 6, {}, (gg) => gg.ball.carrier);
  ok(has(evs, 'quickthrow', (e) => e.team === 0),
    'the AI takes the quick throw when the numbers favour it');
  ok(g.state === 'play' && g.ball.carrier && g.ball.carrier.team === 0 && !has(evs, 'lineoutthrow'),
    'the quick throw puts the ball in play without a lineout forming');
}
{
  // the human option: the thrower is the man under control; pass inside the window slings it in
  const g = new Game({ seed: 54, halfLength: 9999, weather: 'clear' });
  g.state = 'play'; g.stateT = 0;
  for (const q of g.players) {
    if (q.team === 1) g.place(q, 95 + q.slot, 12 + q.slot * 7);
    else g.place(q, 84 + q.slot * 2, 8 + q.slot * 3);
  }
  g.kickTo(g.players[7 + 5], 88, -10, 2.0, 'punt');
  run(g, 8, {}, (gg) => gg.state === 'restart');
  ok(g.state === 'restart' && g.quickWindow(g.restart) && g.restart.team === 0,
    'their kick to touch: the quick throw window is open to us');
  ok(g.controlled === g.restart.quick.thrower, 'the thrower at the ball is the man under control');
  const evs = run(g, 5, { passSmart: true }, (gg, e) => has(e, 'quickthrow'));
  run(g, 4, {}, (gg) => gg.ball.carrier);
  ok(has(evs, 'quickthrow') && g.state === 'play' && g.ball.carrier && g.ball.carrier.team === 0,
    'pass inside the window takes the quick throw');
}
{
  // the 5 m law: a defender inside it at the throw may not interfere for a beat, and at the old
  // penalty cadence is pinged
  let flagged = 0, pens = 0, n = 40;
  for (let s = 0; s < n; s++) {
    const g = new Game({ seed: 1000 + s, halfLength: 9999, weather: 'clear' });
    g.state = 'play'; g.stateT = 0;
    for (const q of g.players) {
      if (q.team === 1) g.place(q, 95 + q.slot, 12 + q.slot * 7);
      else g.place(q, 55 + q.slot * 2, 10 + q.slot * 9);
    }
    g.place(g.players[1], 89, 5.5); // our man is right at the ball on the touchline
    g.place(g.players[7 + 2], 89.5, 5); // their defender inside the 5 m
    g.kickTo(g.players[7 + 5], 88, -10, 2.0, 'punt');
    run(g, 8, {}, (gg) => gg.state === 'restart');
    const evs = run(g, 5, { passSmart: true }, (gg, e) => has(e, 'quickthrow') || has(e, 'penalty', (x) => /5 METRES/.test(x.reason)));
    if (has(evs, 'penalty', (e) => /5 METRES/.test(e.reason))) {
      pens++;
      ok(g.state === 'restart' && g.restart.kind === 'PENALTY' && g.restart.team === 0,
        `seed ${1000 + s}: defence not back 5 m at a quick throw: penalty to us`);
      continue;
    }
    if (has(evs, 'quickthrow')) {
      const d = g.players[7 + 2];
      if (d.offside > 0 || has(evs, 'offside', (e) => e.kind === 'quick5m')) flagged++;
    }
  }
  ok(flagged + pens >= n * 0.8, `defenders inside 5 m are taken out of the throw (${flagged} flagged, ${pens} pinged of ${n})`);
  ok(pens >= 1 && pens <= n * 0.2, `the not-back-5 m whistle comes at the old cadence (${pens}/${n})`);
}
{
  // the window closes: no quick throw, and the lineout forms normally
  const g = new Game({ seed: 55, halfLength: 9999, weather: 'clear' });
  g.state = 'play'; g.stateT = 0;
  for (const q of g.players) {
    if (q.team === 1) g.place(q, 95 + q.slot, 12 + q.slot * 7);
    else g.place(q, 84 + q.slot * 2, 8 + q.slot * 3);
  }
  g.kickTo(g.players[7 + 5], 88, -10, 2.0, 'punt');
  run(g, 8, {}, (gg) => gg.state === 'restart');
  const evs = run(g, 14, {}, (gg) => gg.state === 'play' && gg.ball.carrier);
  ok(!has(evs, 'quickthrow') && has(evs, 'lineoutcall') && g.state === 'play',
    'window left untaken: the lineout forms and resolves as before');
}

// ---------- dead-ball edge ----------
{
  // a defender gathers an attacking kick and carries it back over his own dead-ball line:
  // drop-out, not the 5 m scrum
  const g = new Game({ seed: 91, halfLength: 9999, weather: 'clear' });
  g.state = 'play'; g.stateT = 0;
  for (const q of g.players) {
    if (q.team === 0) g.place(q, 40, 10 + q.slot * 9);
    else if (q === g.players[7 + 5]) g.place(q, 104, 35);
    else g.place(q, 96, 10 + q.slot * 9);
  }
  g.kickTo(g.players[5], 104, 35, 2.0, 'punt');
  g.giveBall(g.players[7 + 5], 'catch');
  g.drainEvents();
  const d = g.players[7 + 5];
  ok(g.ball.carrier === d && g.ball.deadKick === true, 'the gather is remembered: this possession came off a kick');
  d.x = 121; // carried back over the own dead-ball line
  g.checkBounds();
  ok(g.state === 'restart' && g.restart.kind === '22 DROP-OUT' && g.restart.team === 1 && Math.abs(g.restart.x - 88) < 1,
    `kick gathered and taken back dead: 22 drop-out to the defence (mark x ${g.restart.x.toFixed(1)}), not the 5 m scrum`);
}
{
  // the carry-in by hand from the field of play keeps the 5 m scrum
  const g = new Game({ seed: 92, halfLength: 9999, weather: 'clear' });
  g.state = 'play'; g.stateT = 0;
  for (const q of g.players) {
    if (q.team === 0) g.place(q, 40, 10 + q.slot * 9);
    else if (q === g.players[7 + 5]) g.place(q, 104, 35);
    else g.place(q, 96, 10 + q.slot * 9);
  }
  g.ball.lastTeam = 0;
  g.giveBall(g.players[7 + 5], 'pickup'); // won in open play, not off a kick
  g.drainEvents();
  const d = g.players[7 + 5];
  ok(g.ball.deadKick === false, 'a ball won by hand did not come from a kick');
  d.x = 121;
  g.checkBounds();
  ok(g.state === 'restart' && g.restart.kind === 'SCRUM' && g.restart.team === 0 && Math.abs(g.restart.x - 105) < 1,
    `carried back over the own dead-ball line by hand: 5 m scrum to the attack (mark x ${g.restart.x.toFixed(1)})`);
}

// ---------- mark inside the 22 ----------
{
  // a clean catch, on the full, from an opponent's kick inside the own 22, chase closing: mark
  const g = new Game({ seed: 71, halfLength: 9999, weather: 'clear' });
  g.state = 'play'; g.stateT = 0;
  for (const q of g.players) {
    if (q.team === 0) g.place(q, 20, 10 + q.slot * 9);
    else g.place(q, 95, 10 + q.slot * 9);
  }
  const c = g.players[5];
  g.place(c, 25, 35); // inside the own 22
  g.place(g.players[7 + 5], 44, 35); // the kicker
  g.place(g.players[7 + 2], 45, 33); // the chase, onside (behind the kicker), and he runs it down
  g.kickTo(g.players[7 + 5], 25, 35, 2.0, 'punt');
  const evs = run(g, 6, {}, (gg) => gg.ball.carrier === c);
  ok(g.ball.carrier === c && has(evs, 'mark', (e) => e.team === 0),
    'a clean catch off an opponent kick inside the 22 with the chase on is a mark');
  ok(g.players[7 + 2].offside > 0, 'the chase is stood down for a beat (the free kick\'s 10 m)');
  const evs2 = run(g, 0.6, {});
  ok(!has(evs2, 'tackle'), 'the chaser may not make a play while the flag runs');
}
{
  // no pressure, no mark; and outside the 22 there is none either
  const g = new Game({ seed: 72, halfLength: 9999, weather: 'clear' });
  g.state = 'play'; g.stateT = 0;
  for (const q of g.players) {
    if (q.team === 0) g.place(q, 20, 10 + q.slot * 9);
    else g.place(q, 95, 10 + q.slot * 9);
  }
  const c = g.players[5];
  g.place(c, 25, 35);
  g.place(g.players[7 + 5], 80, 35);
  g.place(g.players[7 + 2], 50, 35); // the chase is 25 m away: play on
  g.kickTo(g.players[7 + 5], 25, 35, 2.0, 'punt');
  const evs = run(g, 6, {}, (gg) => gg.ball.carrier === c);
  ok(g.ball.carrier === c && !has(evs, 'mark'), 'unpressured: no mark called, he runs it back');

  const g2 = new Game({ seed: 73, halfLength: 9999, weather: 'clear' });
  g2.state = 'play'; g2.stateT = 0;
  for (const q of g2.players) {
    if (q.team === 0) g2.place(q, 40, 10 + q.slot * 9);
    else g2.place(q, 95, 10 + q.slot * 9);
  }
  const c2 = g2.players[5];
  g2.place(c2, 60, 35); // outside the 22
  g2.place(g2.players[7 + 5], 100, 35);
  g2.place(g2.players[7 + 2], 64, 35); // chase close
  g2.kickTo(g2.players[7 + 5], 60, 35, 2.0, 'punt');
  const evs2 = run(g2, 6, {}, (gg) => gg.ball.carrier === c2);
  ok(g2.ball.carrier === c2 && !has(evs2, 'mark'), 'a catch outside the 22 is no mark');
}

// ---------- advantage after a knock-on ----------
// a loose-ball scene: team 0 knocks on at (60, 35); `opp` / `own` = how far the nearest of each side stands
function knock(seed, opp, own, opts = {}) {
  const g = new Game({ seed, halfLength: 9999, autopilot: true, weather: 'clear', advantage: opts.advantage });
  g.state = 'play'; g.stateT = 0;
  for (const q of g.players) g.place(q, q.team === 0 ? 30 : 95, 5 + q.slot * 10);
  g.place(g.players[7 + 3], 60 + (opts.oppX != null ? opts.oppX : opp), 35); // team 1 (defends x=10 → attacks toward x=10)
  g.place(g.players[3], 60 - own, 35.5);
  g.ball.lastTeam = 0;
  g.drainEvents();
  g.knockOn(0, 60, 35, 'pass', false);
  return { g, evs: g.drainEvents() };
}
{
  const { g, evs } = knock(901, 2, 6);
  ok(has(evs, 'knockon') && has(evs, 'advantage', (e) => e.team === 1) && g.state === 'play' && g.ball.state === 'loose' && g.adv && g.adv.team === 1,
    'knock-on with the opposition on the ball: advantage to them, the ball runs on loose');
  const ev2 = run(g, 6, {}, (gg) => !gg.adv || gg.state !== 'play');
  ok((g.state === 'play' || (g.state === 'ruck' && g.ruck.team === 1)) && has(ev2, 'advantageover', (e) => e.team === 1) && !has(ev2, 'advantageback'),
    `they gather and keep it: advantage over, play on (${ev2.filter((e) => /advantage|scrum|turnover/.test(e.type)).map((e) => e.type).join(', ')})`);
  ok(!has(ev2, 'popup', (e) => e.text === 'TURNOVER!'), 'gathering the knocked-on ball is not shown as a second turnover');
}
{
  // the offenders get to it first (nothing gained): back for the scrum, their put-in, at the mark
  const { g } = knock(902, 2.4, 1.2, { oppX: -2.4 });
  const evs = run(g, 4, {}, (gg) => gg.state !== 'play');
  ok(g.adv === null && g.state === 'restart' && g.restart.kind === 'SCRUM' && g.restart.team === 1 && Math.abs(g.restart.x - 60) < 0.5 && has(evs, 'advantageback'),
    `offenders regather: advantage back, scrum to the other side at the knock-on (${g.state} ${g.restart && g.restart.kind} x ${g.restart && g.restart.x.toFixed(1)})`);
}
{
  // nobody from the other side near the ball: no advantage, straight to the scrum
  const { g, evs } = knock(903, 15, 3);
  ok(!has(evs, 'advantage') && g.state === 'restart' && g.restart.kind === 'SCRUM' && g.restart.team === 1, 'no one to play it: immediate scrum to the other side');
  const t = knock(904, 2, 6, { advantage: false });
  ok(!has(t.evs, 'advantage') && t.g.state === 'restart' && t.g.restart.kind === 'SCRUM', 'advantage: false (training drills): immediate scrum');
}
{
  // the ball rolls loose with nobody gathering: back after ~3 s
  const { g } = knock(905, 2, 6);
  for (const q of g.players) q.down = 99; // nobody can play it
  const evs = run(g, 5, {}, (gg) => gg.state !== 'play');
  ok(g.state === 'restart' && g.restart.kind === 'SCRUM' && g.restart.team === 1 && has(evs, 'advantageback'), 'nobody gathers it: back for the scrum');
}

// ---------- offside from a kick ----------
{
  const { g, p } = scene(931, 60, 35, { autopilot: true, defX: 100 });
  const ahead = g.players[2], behind = g.players[1];
  g.place(ahead, 70, 36); g.place(behind, 55, 34);
  g.drainEvents();
  g.kickTo(p, 72, 35, 1.2, 'chip');
  const evs = g.drainEvents();
  ok(ahead.offside > 0 && ahead.kOff && !behind.kOff && has(evs, 'offside', (e) => e.kind === 'kick' && e.id === ahead.id),
    'a team-mate in front of the kicker is offside from the kick (the one behind is not)');
  let caught = null;
  const ev2 = run(g, 4, {}, (gg) => { if (gg.ball.carrier && !caught) caught = gg.ball.carrier; return !ahead.kOff; });
  ok(caught !== ahead, `the offside man does not play the ball (${caught ? caught.team + '/' + caught.slot : 'nobody'} took it)`);
  ok(!ahead.kOff, 'put onside once an onside team-mate runs past him (or the other side has it)');
}

// ---------- game management after the hooter ----------
{
  // second half, time up, in front: the AI puts it out to end the match
  const { g } = scene(941, 70, 35, { autopilot: true, defX: 100 });
  g.half = 2; g.timeUp = true; g.teams[0].score = 12; g.teams[1].score = 7;
  const evs = run(g, 6, {}, (gg) => gg.state === 'fulltime');
  ok(g.state === 'fulltime' && has(evs, 'kickdead', (e) => e.team === 0), `ahead at the hooter: kicked dead, full time (${g.state})`);
}
{
  // time up and behind: no kick — the ball stays in hand
  const { g } = scene(942, 40, 35, { autopilot: true, defX: 46 });
  g.half = 2; g.timeUp = true; g.teams[0].score = 0; g.teams[1].score = 7;
  const evs = run(g, 3, {}, (gg) => gg.state !== 'play');
  ok(!has(evs, 'kick', (e) => e.team === 0), `behind at the hooter: no clearance kick (${evs.filter((e) => e.type === 'kick').length} kicks)`);
}
{
  // after the hooter a tackle is not a stoppage; a dead ball is; a penalty must still be taken
  const { g, p } = scene(943, 60, 35, { autopilot: true, defX: 100 });
  g.timeUp = true;
  g.startRuck(p);
  ok(g.state === 'ruck', `time up: a ruck plays on (${g.state})`);
  g.startRestart(0, 60, 35, 'PENALTY');
  ok(g.state === 'restart' && g.restart.kind === 'PENALTY', 'time up: a penalty is still taken');
  g.startRestart(1, 60, 35, 'SCRUM');
  ok(g.state === 'halftime', `time up: the next dead ball (a scrum) ends the half (${g.state})`);
}

// ---------- held up over the line ----------
for (const [hu, want] of [[1, 'held'], [0, 'try']]) {
  const keep = TUNE.heldUp;
  TUNE.heldUp = hu;
  const { g, p } = scene(951, 109.85, 35, { autopilot: true, defX: 60 });
  p.vx = 6; // running onto the line
  const tk = g.players[7 + 2];
  g.place(tk, 108.6, 35.2); // from behind: the drive carries him over
  g.startContact(p, tk, false);
  const evs = run(g, 3, {}, (gg) => gg.state !== 'play');
  TUNE.heldUp = keep;
  if (want === 'held') ok(has(evs, 'heldup', (e) => e.team === 1) && g.state === 'restart' && g.restart.kind === 'GOAL-LINE DROP-OUT' && g.restart.team === 1 && Math.abs(g.restart.x - 109) < 0.6,
    `held up over the line: goal-line drop-out to the defence (${g.state} ${g.restart && g.restart.kind} x ${g.restart && g.restart.x.toFixed(1)})`);
  else ok(g.state === 'try' && !has(evs, 'heldup'), `driven over and grounded: try (${g.state})`);
  if (want === 'held') {
    const ev2 = run(g, 8, {}, (gg) => gg.state === 'play' && gg.ball.kicked);
    ok(g.state === 'play' && g.ball.kickType === 'dropout' && g.ball.lastTeam === 1, 'the goal-line drop-out is kicked by the defence');
  }
}
{
  // over in the corner with nobody near: the AI runner rounds toward the posts before grounding it
  const { g } = scene(952, 107, 8, { autopilot: true, defX: 30 });
  const evs = run(g, 6, {}, (gg) => gg.state !== 'play');
  const t = evs.find((e) => e.type === 'try');
  ok(g.state === 'try' && t && t.y > 20, `unopposed: grounded nearer the posts (y ${t ? t.y.toFixed(1) : '-'} from 8)`);
}

// ---------- set pieces form up without teleports ----------
// every player must get to a set piece on his own legs: no one moves more than 0.3 m in a 1/120 s step (36 m/s)
function maxJump(g, sec, inp, until) {
  let mx = 0, who = '';
  const prev = g.players.map((p) => ({ x: p.x, y: p.y }));
  for (let t = 0; t < sec; t += dt) {
    g.update(dt, inp);
    g.drainEvents();
    for (const p of g.players) {
      const d = Math.hypot(p.x - prev[p.id].x, p.y - prev[p.id].y);
      if (d > mx && !p.off) { mx = d; who = `${p.team}/${p.slot} in ${g.state}`; }
      prev[p.id].x = p.x; prev[p.id].y = p.y;
    }
    if (until && until(g)) break;
  }
  return { mx, who };
}
{
  // a lineout at the far corner from where everyone stands: the nearest bodies form it and run in
  for (const [seed, tm] of [[911, 0], [912, 1]]) {
    const g = new Game({ seed, halfLength: 9999, autopilot: true, weather: 'clear' });
    g.state = 'play';
    for (const q of g.players) g.place(q, 40 + q.slot * 3, 60 - q.slot * 8);
    g.startRestart(tm, 100, 4, 'LINEOUT');
    const packs = g.restart.packs;
    const j = maxJump(g, 12, {}, (gg) => gg.state !== 'restart');
    ok(packs[0].length === 3 && packs[1].length === 3 && j.mx < 0.3 && g.state === 'play',
      `lineout ${seed}: three a side, everyone jogs in (largest step ${j.mx.toFixed(2)} m ${j.who}, ${g.state})`);
  }
}
{
  // penalty kicked to touch: the kicker runs to the mark before he kicks
  const g = new Game({ seed: 913, halfLength: 9999, weather: 'clear' });
  g.state = 'play'; g.stateT = 0;
  g.startRestart(0, 70, 4, 'PENALTY');
  const kicker = g.teamPlayers(0).reduce((a, b) => (b.kic > a.kic ? b : a));
  const far = Math.hypot(kicker.x - 70, kicker.y - 4);
  const j = maxJump(g, 12, { dive: true }, (gg) => gg.ball.kicked && gg.ball.kickType === 'touch');
  ok(far > 10 && g.ball.kickType === 'touch' && j.mx < 0.3, `penalty to touch: the kicker runs ${far.toFixed(0)} m to the mark, no teleport (largest step ${j.mx.toFixed(2)} m ${j.who})`);
}
{
  // a quick tap is taken by the man on the mark
  const g = new Game({ seed: 914, halfLength: 9999, weather: 'clear' });
  g.state = 'play'; g.stateT = 0;
  g.startRestart(0, 70, 30, 'PENALTY');
  const j = maxJump(g, 8, { confirm: true }, (gg) => gg.state === 'play');
  ok(g.state === 'play' && g.ball.carrier && g.ball.carrier.team === 0 && j.mx < 0.3, `quick tap from the mark (largest step ${j.mx.toFixed(2)} m)`);
}
{
  // tacklers wrap onto the carrier over a few frames instead of snapping a metre and a half
  let worst = 0;
  for (let s = 0; s < 20; s++) {
    const g = new Game({ seed: 920 + s, halfLength: 9999, autopilot: true, weather: 'clear' });
    for (let i = 0; i < 60 * 120 && g.state !== 'fulltime'; i++) {
      const prev = g.players.map((p) => ({ x: p.x, y: p.y }));
      const was = g.state;
      g.update(dt, {}); g.drainEvents();
      if (was === 'play' && g.state === 'play') for (const p of g.players) if (!p.off) worst = Math.max(worst, Math.hypot(p.x - prev[p.id].x, p.y - prev[p.id].y));
    }
  }
  ok(worst < 0.3, `open play, 20 x 60 s AI v AI: nobody moves more than 0.3 m in a step (largest ${worst.toFixed(2)} m)`);
}

console.log(`\n${checks - fails}/${checks} checks passed`);
process.exit(fails ? 1 : 0);
