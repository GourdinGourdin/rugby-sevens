// Match presentation: try replays, commentary lines, the pre-match line-up card and player of the match.
// Reads Game state only; main.js wires it into the loop.
(function (root) {
  'use strict';
  const R = root.Rugby;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const surname = (n) => { const parts = String(n || '').split(' '); return parts.length > 1 && parts[parts.length - 1].length > 2 ? parts.slice(1).join(' ') : n; };
  const lerp = (a, b, t) => a + (b - a) * t;

  // ---------- replay: a rolling buffer of snapshots, played back through proxy Game objects ----------
  const P_KEYS = ['x', 'y', 'vx', 'vy', 'fx', 'fy', 'phase', 'down', 'dive', 'step', 'kickCharge', 'fend', 'bind', 'isSprinting', 'sprint', 'stamina', 'passAnim', 'passSide'];
  const P_LERP = ['x', 'y', 'vx', 'vy', 'phase'];
  const B_KEYS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'state', 'spin', 'tx', 'ty', 'kicked', 'lastTeam'];
  const B_LERP = ['x', 'y', 'z', 'spin'];
  class Replay {
    constructor(seconds = 8) { this.keep = seconds; this.frames = []; }
    reset() { this.frames = []; }
    record(g) {
      if (this.frames.length && this.frames[this.frames.length - 1].t === g.time) return;
      const b = g.ball;
      const f = {
        t: g.time, state: g.state, stateT: g.stateT,
        players: g.players.map((p) => { const o = {}; for (const k of P_KEYS) o[k] = p[k]; return o; }),
        ball: Object.assign(Object.fromEntries(B_KEYS.map((k) => [k, b[k]])), { carrierId: b.carrier ? b.carrier.id : null, targetId: b.target ? b.target.id : null }),
        ruck: g.ruck ? { x: g.ruck.x, y: g.ruck.y, team: g.ruck.team, shId: g.ruck.sh && g.ruck.sh.id } : null,
        restart: g.restart ? { x: g.restart.x, y: g.restart.y, team: g.restart.team, kind: g.restart.kind, gap: g.restart.gap, recId: g.restart.rec && g.restart.rec.id } : null,
        ctrl: g.controlled ? g.controlled.id : null,
      };
      this.frames.push(f);
      while (this.frames.length && f.t - this.frames[0].t > this.keep) this.frames.shift();
    }
    // the clip ending at the try: [start, end] in game time
    clip(endT, len = 5) {
      const fr = this.frames.filter((f) => f.t <= endT + 0.6);
      if (fr.length < 20) return null;
      const t1 = fr[fr.length - 1].t, t0 = Math.max(fr[0].t, t1 - len);
      return { frames: fr.filter((f) => f.t >= t0), t0, t1 };
    }
    // a Game-like object for time t inside the clip (interpolated)
    proxy(g, clip, t) {
      const fr = clip.frames;
      let i = 0;
      while (i < fr.length - 2 && fr[i + 1].t < t) i++;
      const a = fr[i], b = fr[i + 1] || a, u = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
      const q = Object.create(g);
      q.__base = g;
      q.state = a.state === 'try' ? 'play' : a.state; q.stateT = a.stateT;
      q.players = g.players.map((p, k) => {
        const o = Object.create(p), pa = a.players[k], pb = b.players[k];
        for (const key of P_KEYS) o[key] = pa[key];
        for (const key of P_LERP) o[key] = lerp(pa[key], pb[key], u);
        return o;
      });
      const ball = Object.create(g.ball);
      for (const key of B_KEYS) ball[key] = a.ball[key];
      for (const key of B_LERP) ball[key] = lerp(a.ball[key], b.ball[key], u);
      ball.carrier = a.ball.carrierId != null ? q.players[a.ball.carrierId] : null;
      ball.target = a.ball.targetId != null ? q.players[a.ball.targetId] : null;
      q.ball = ball;
      q.ruck = a.ruck ? Object.assign({}, a.ruck, { sh: q.players[a.ruck.shId] || q.players[0], tackled: null }) : null;
      q.restart = a.restart ? Object.assign({}, a.restart, { rec: q.players[a.restart.recId] || q.players[0] }) : null;
      q.controlled = a.ctrl != null ? q.players[a.ctrl] : null;
      return q;
    }
  }

  // ---------- commentary ----------
  const pick = (arr, rnd) => arr[Math.floor(rnd() * arr.length)];
  const LINES = {
    try: ['TRY! {name} goes over for {team}!', '{name} dots it down — what a finish!', 'Over the line! {name} scores for {team}!', 'Nobody stops {name} — try {team}!'],
    linebreak: ['{name} is through the line!', 'Clean break from {name}!', '{name} finds the gap and is away!', 'Space opens up — {name} takes it!'],
    tackle: ['Huge hit from {name}!', '{name} puts {carrier} on the deck!', 'Crunching tackle by {name}!', 'What a shot from {name}!'],
    fend: ['{name} hands the defender off!', 'Brutal fend from {name}!', '{name} brushes the tackler aside!'],
    break: ['{name} breaks the tackle!', '{name} bounces off the first defender!', 'Can\'t hold {name}!'],
    intercept: ['Intercepted! {name} picks it off!', '{name} reads it and steals the pass!'],
    turnover: ['Turnover! {team} win it back.', '{team} pinch the ball at the breakdown!'],
    penalty: ['Penalty {team} — {reason}.', 'The referee\'s arm goes up for {team}: {reason}.'],
    scrum: ['Scrum, {team} feed.', 'Set piece — scrum to {team}.'],
    lineout: ['Clean take at the {call} — {team} win their own throw.', '{name} rises at the {call} and takes it.', 'Lineout won by {team}, {name} at the {call}.'],
    lineoutsteal: ['Stolen! {name} pinches the {opp} throw!', '{name} reads it and steals the lineout!', 'Lineout steal from {name} — {team} have it!'],
    notstraight: ['Not straight! Scrum to {opp}.', 'The throw is crooked — {opp} get the scrum.'],
    fifty22: ['50:22! {name} finds touch and {team} keep the throw!', 'What a kick from {name} — 50:22, {team} throw in!', 'Bounced and out inside the 22: 50:22 to {team}!'],
    dropkick: ['{name} goes for the drop goal!', 'Drop at goal from {name}…', '{name} drops into the pocket — he\'s having a shot!'],
    dropgoal: ['DROP GOAL! {name} slots it for {team}!', 'Three points! {name} with the drop goal!', '{name} bisects the posts — drop goal {team}!'],
    dropgolden: ['Golden point drop goal! {name} wins it for {team}!', '{name} drops the winner — golden point to {team}!'],
    dropmiss_short: ['{name}\'s drop goal falls short.', 'Not enough on it from {name} — short.'],
    dropmiss_wide: ['Drop goal from {name}… wide!', '{name} pulls the drop goal wide.', 'Hooked wide by {name}.'],
    chargedown: ['Charged down! {name} gets a hand to it!', '{name} smothers the drop goal!', 'Blocked! {name} charges down the kick!'],
    conversion: ['{name} with the conversion — a drop kick, as always in sevens.', 'Conversion attempt from {name}.'],
    kick: ['{team} put boot to ball.', 'Up and under from {team}!', 'Kick downfield by {team}.', 'Long one from {name}, chase is on.'],
    chip: ['Cheeky chip from {name}!', '{name} dinks it over the top!', 'Little chip in behind — can they regather?'],
    grubber: ['Grubber from {name}, through the legs!', '{name} rolls it in behind!', 'Low kick in behind the line from {name}.'],
    cross: ['Cross-field kick! {name} looks for the far wing.', '{name} goes cross-field!', 'Wide kick to the touchline from {name}!'],
    box: ['Box kick from {name}.', '{name} puts it up from the base.'],
    touch: ['{team} kick for touch.', 'Into the corner from the penalty — {team} keep the throw.'],
    offload: ['Lovely offload from {name}!', '{name} keeps it alive in the tackle!', 'Out the back door from {name}!', 'Sevens magic — offload from {name}!'],
    gang: ['Two in the tackle — {team} swarm him.', 'Gang tackle from {team}!', 'Nowhere to go, {team} hold him up.'],
    dominant: ['Dominant tackle from {name}! Driven back!', '{name} drives {carrier} backwards!', 'Monster hit from {name}, back he goes!'],
    steal: ['{name} is over the ball — penalty!', 'Jackal! {name} wins the penalty!', 'Brilliant poach from {name}!'],
    jackal: ['{name} gets his hands on it…', '{name} is in over the ball!'],
    blitz: ['{team} rush up in a blitz!', 'Line speed from {team} — they\'re flying up!', '{team} come off the line hard.'],
    yellow: ['Yellow card! {name} sent to the sin bin.', 'That\'s yellow — {name} has to go, two minutes.', '{team} down to six, {name} sin-binned.'],
    warning: ['The referee has a word with the {team} captain — final warning.', '{team} are on a final warning for repeated infringements.'],
    return: ['{name} is back from the bin.', '{team} back to seven.'],
    quicktap: ['Quick tap from {name}!', '{name} taps and goes — they\'re not back ten!', 'No waiting — quick tap {team}!'],
    regather: ['{name} gathers his own kick!', 'And {name} has it back!', 'Regathered by {name} — beautiful!'],
    momentum: ['{team} have all the momentum now.', 'The crowd feel it — {team} are on a roll.', 'Everything is going {team}\'s way.'],
    golden: ['Level at full time — we go to golden point. Next score wins!', 'Sudden death! Golden point extra time.'],
    counter: ['{team} counter-ruck, driving over the ball!'],
  };
  const PRIORITY = { try: 3, intercept: 3, linebreak: 2, penalty: 2, fend: 1, break: 1, tackle: 1, turnover: 2, scrum: 0, lineout: 0, kick: 0,
    chip: 1, grubber: 1, cross: 2, box: 0, touch: 1, offload: 2, gang: 0, dominant: 2, steal: 3, jackal: 1, blitz: 1, yellow: 3, warning: 2, return: 1, quicktap: 2, regather: 2, momentum: 2, golden: 3, counter: 1,
    lineoutsteal: 3, notstraight: 2, fifty22: 3, dropkick: 2, dropgoal: 3, dropgolden: 3, dropmiss_short: 2, dropmiss_wide: 2, chargedown: 3, conversion: 0 };
  class Commentary {
    constructor() { this.next = 0; this.last = ''; this.rnd = Math.random; }
    line(e, g, now) {
      let key = e.type;
      if (key === 'tackle' && e.dominant) key = 'dominant';
      else if (key === 'tackle' && !e.big) return null;
      if (key === 'kick' && e.kind && LINES[e.kind]) key = e.kind;
      if (key === 'break' && e.fend) key = 'fend';
      if (key === 'turnover' && e.kind !== 'jackal' && e.kind !== 'counter') { /* plain ruck turnover */ }
      if (key === 'popup' && /^TURNOVER/.test(e.text)) key = 'turnover';
      if (key === 'restart') return null;
      if (key === 'dropmiss') { if (e.how === 'charged') return null; key = e.how === 'short' ? 'dropmiss_short' : 'dropmiss_wide'; }
      if (key === 'dropgoal' && e.golden) key = 'dropgolden';
      const lines = LINES[key];
      if (!lines) return null;
      const pr = PRIORITY[key] || 0;
      if (pr < 2 && now < this.next) return null;
      if (pr === 0 && this.rnd() < 0.5) return null;
      const teamName = (t) => (t == null ? '' : g.teamDefs[t].name);
      let s = pick(lines, this.rnd);
      if (s === this.last) s = lines[(lines.indexOf(s) + 1) % lines.length];
      this.last = s;
      this.next = now + (pr >= 2 ? 3.2 : 2.6);
      return s.replace('{name}', surname(e.name || 'The carrier')).replace('{carrier}', surname(e.carrier || 'the carrier'))
        .replace('{team}', teamName(e.team)).replace('{reason}', (e.reason || '').toLowerCase())
        .replace('{opp}', e.team == null ? 'the opposition' : teamName(1 - e.team)).replace('{call}', ['front', 'middle', 'back'][e.call] || 'middle');
    }
  }

  // ---------- player of the match ----------
  function playerOfMatch(g) {
    let best = null, bs = -1e9;
    for (const p of g.players) {
      const s = p.st || {};
      const score = (s.tries || 0) * 10 + (s.breaks || 0) * 4 + (s.tackles || 0) * 1.3 + Math.max(0, s.metres || 0) * 0.07 + (s.offloads || 0) * 2.5 + (s.turnovers || 0) * 3.5 + (s.drops || 0) * 6 - (s.missed || 0) + (p.team === (g.teams[0].score >= g.teams[1].score ? 0 : 1) ? 2 : 0);
      if (score > bs) { bs = score; best = p; }
    }
    return best;
  }
  function potmHTML(g) {
    const p = playerOfMatch(g);
    if (!p) return '';
    const s = p.st, team = g.teamDefs[p.team];
    const bits = [s.tries ? `${s.tries} tr${s.tries > 1 ? 'ies' : 'y'}` : '', `${Math.round(Math.max(0, s.metres))} m`, `${s.tackles} tackles`, s.breaks ? `${s.breaks} line break${s.breaks > 1 ? 's' : ''}` : '', s.offloads ? `${s.offloads} offload${s.offloads > 1 ? 's' : ''}` : ''].filter(Boolean);
    return `<div class="potm"><div class="potm-k">Player of the match</div><div class="potm-n" style="--c:${team.colors.primary}">${esc(p.name)}</div><div class="potm-s">${esc(team.name)} · ${esc(p.pos)} · ${bits.join(' · ')}</div></div>`;
  }

  // ---------- pre-match line-up card ----------
  const SLOT_ORDER = [2, 3, 4, 1, 5, 0, 6];
  function introHTML(g) {
    const side = (t) => {
      const def = g.teamDefs[t], ps = g.players.filter((p) => p.team === t);
      const crest = R.Cards ? R.Cards.crest(def) : '';
      return `<div class="lu-side" style="--c:${def.colors.primary}">
        <div class="lu-head">${crest}<div><div class="lu-name">${esc(def.name)}</div><div class="lu-meta">${t === 0 && !g.autopilot ? 'You' : 'Opponent'} · rating ${def.rating || '—'}</div></div></div>
        <ol>${SLOT_ORDER.map((i) => { const p = ps[i]; return `<li><span class="n">${p.num}</span><span class="nm">${esc(p.name)}</span><span class="ps">${esc(p.pos)}</span><span class="ov">${p.ovr}</span></li>`; }).join('')}</ol></div>`;
    };
    return `<div class="intro-card"><div class="intro-top">Rugby Sevens · ${g.diffName.toUpperCase()}</div>
      <div class="intro-sides">${side(0)}<div class="intro-vs">VS</div>${side(1)}</div>
      <div class="intro-go">${root.matchMedia && matchMedia('(pointer: coarse)').matches ? 'Tap to kick off' : 'Press <kbd>SPACE</kbd> or click to kick off'}</div></div>`;
  }

  R.Broadcast = { Replay, Commentary, playerOfMatch, potmHTML, introHTML, surname };
})(globalThis);
