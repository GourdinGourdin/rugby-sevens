// SEVENS CUP screens: landing + trophy cabinet, pool tables, fixtures, knockout bracket, "next match" hero.
(function (root) {
  'use strict';
  const R = root.Rugby, UI = R.UI, C = R.Cup;
  const $ = (id) => document.getElementById(id);
  const esc = UI.esc;
  let tab = null, confirmAbandon = false;

  const team = (id) => R.resolveTeam(id) || { id, name: id, short: id, colors: { primary: '#556', secondary: '#fff' }, rating: 70 };
  const P = C.PRIZE;

  const trophySVG = (cls = '') => `<svg class="trophy ${cls}" viewBox="0 0 64 72" aria-hidden="true"><defs><linearGradient id="tg${cls || 'x'}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3b0"/><stop offset=".55" stop-color="#f5c542"/><stop offset="1" stop-color="#b8860b"/></linearGradient></defs>
    <path d="M18 6h28v20a14 14 0 01-28 0V6z" fill="url(#tg${cls || 'x'})"/><path d="M18 11H7v5a10 10 0 0011 10M46 11h11v5a10 10 0 01-11 10" fill="none" stroke="url(#tg${cls || 'x'})" stroke-width="4"/>
    <rect x="29" y="38" width="6" height="14" fill="url(#tg${cls || 'x'})"/><rect x="19" y="52" width="26" height="8" rx="2" fill="url(#tg${cls || 'x'})"/><rect x="15" y="60" width="34" height="6" rx="2" fill="#8a5f08"/><path d="M26 14l6 6 6-6" fill="none" stroke="#7a4d00" stroke-width="2" opacity=".45"/></svg>`;

  const chip = (id, o = {}) => {
    const t = team(id);
    return `<span class="cp-team${o.me ? ' me' : ''}" style="--c1:${t.colors.primary}">${R.Cards.crest(t)}<span class="cp-tn">${esc(o.short ? t.short : t.name)}</span></span>`;
  };

  // ---------- begin / play ----------
  function begin(teamId, settings) {
    const st = C.create(teamId, { difficulty: settings.difficulty, halfLength: settings.halfLength, timeScale: settings.timeScale });
    C.store(st);
    tab = null; confirmAbandon = false;
    UI.ctx.audio.play('buy');
    UI.show('cup');
  }

  function play() {
    const st = C.load(); if (!st) return;
    const f = C.nextMatch(st); if (!f) return;
    const oppId = f.a === st.team ? f.b : f.a;
    const s = Object.assign({}, st.settings, { knockout: f.stage !== 'pool', onEnd: (res) => onEnd(st.seed, f.id, res) });
    UI.ctx.startMatch(team(st.team), team(oppId), s);
  }

  // match finished: record it, simulate the rest of the round, pay the prize and tell the end screen what to show
  function onEnd(seed, fid, res) {
    const st = C.load();
    if (!st || st.seed !== seed) return null;
    const out = C.recordPlayer(st, fid, res.scores[0], res.scores[1], res.tries[0], res.tries[1]);
    if (!out) return null;
    if (out.prize) R.Save.addCredits(out.prize);
    if (out.advance === 'champion') C.claimTrophy(st);
    C.store(st);
    tab = null; confirmAbandon = false;
    const ko = out.fixture.stage !== 'pool';
    const opp = team(out.opp);
    const lines = [`<div class="en-stage">SEVENS CUP · ${esc(C.stageLabel(st, out.fixture))}</div>`];
    let title = null;
    if (out.via === 'tries') {
      title = out.won ? 'VICTORY ON TRIES' : 'DEFEAT ON TRIES';
      lines.push(`<div>Level at full time. Knockout games cannot end level, so it goes to <b>tries scored</b>: ${res.tries[0]} to ${res.tries[1]}. ${out.won ? 'You go through.' : esc(opp.name) + ' go through.'}</div>`);
    } else if (out.via === 'coin') {
      title = out.won ? 'SUDDEN DEATH WIN' : 'SUDDEN DEATH LOSS';
      lines.push(`<div>Level on points <i>and</i> tries, so it goes to <b>sudden death</b>, decided by a coin flip. ${out.won ? 'It lands your way.' : 'It lands for ' + esc(opp.name) + '.'}</div>`);
    }
    if (out.prize) lines.push(`<div class="en-prize"><i class="coin"></i>+${out.prize} cup prize${out.advance === 'champion' ? ' + the trophy' : ''}</div>`);
    const adv = {
      pool: () => { const n = C.nextMatch(st); return n ? `Next: Round ${st.round} vs <b>${esc(team(n.a === st.team ? n.b : n.a).name)}</b>` : ''; },
      sf: () => 'Pool stage over. You finished top two and are into the <b>semi-finals</b>.',
      final: () => `You are into the <b>Final</b> vs ${esc(team(C.nextMatch(st).a === st.team ? C.nextMatch(st).b : C.nextMatch(st).a).name)}.`,
      champion: () => '<b>SEVENS CUP CHAMPIONS!</b> The trophy goes in your cabinet.',
      out: () => (st.outcome.place === 'pool' ? `Pool stage over. You finished <b>${['1st', '2nd', '3rd', '4th'][st.outcome.rank - 1]}</b>, so your cup run ends here.` : st.outcome.place === 'semi' ? 'Knocked out in the semi-final.' : 'Beaten in the Final. Runner-up this time.'),
    }[out.advance];
    if (adv) lines.push(`<div>${adv()}</div>`);
    return {
      title, note: lines.join(''),
      button: st.stage === 'over' ? 'VIEW RESULTS' : 'CONTINUE TOURNAMENT',
      onContinue: () => UI.ctx.toMenu('cup'),
    };
  }

  // ---------- views ----------
  const rule = (a, b) => `<li><b>${a}</b><span>${b}</span></li>`;
  const prizeList = () => `<ul class="cp-prizes">${rule('Pool win', `<i class="coin"></i>+${P.poolWin}`)}${rule('Pool draw', `<i class="coin"></i>+${P.poolDraw}`)}${rule('Semi-final win', `<i class="coin"></i>+${P.semiWin}`)}${rule('Final win', `<i class="coin"></i>+${P.cupWin} + trophy`)}${rule('Beaten finalist', `<i class="coin"></i>+${P.finalLoss}`)}</ul>`;

  function cabinet() {
    const d = R.Save.data, n = d.trophies || 0, hist = (d.cupHistory || []).slice(-8).reverse();
    return `<div class="cp-panel cabinet"><h3>TROPHY CABINET</h3>
      <div class="cab-shelf">${n ? hist.map((h, i) => `<div class="cab-item" style="animation-delay:${i * 0.07}s">${trophySVG('t' + i)}<small>${esc(team(h.team).short)}</small></div>`).join('') : '<div class="cab-empty">Empty. Win the Sevens Cup to fill it.</div>'}</div>
      <div class="cab-count"><b>${n}</b> trophy${n === 1 ? '' : 'ies'} won</div></div>`;
  }

  function landing() {
    return `<div class="cp-landing">
      <div class="cp-panel cp-intro">
        <div class="cp-kicker">8 teams · 5 matches to glory</div>
        <h2>WIN THE <span>SEVENS CUP</span></h2>
        <p>Pick any club or nation. You are drawn into a <b>pool of four</b> and play everyone once. The top two go through to the <b>semi-finals</b>, then the <b>Final</b>. Opponents come from your own league (or from everywhere if you play with My Club).</p>
        <p class="dim">Win a pool game for 4 points, draw for 2, and score 4 or more tries for a bonus point. Every other match is simulated for you.</p>
        <button class="btn" id="cupNew">NEW TOURNAMENT</button>
      </div>
      <div class="cp-side">${cabinet()}<div class="cp-panel"><h3>PRIZES</h3>${prizeList()}</div></div></div>`;
  }

  function poolTable(st, pi) {
    const rows = C.standings(st, pi);
    return `<div class="cp-panel"><h3>POOL ${'AB'[pi]}</h3><div class="tbl-wrap"><table class="cp-table"><thead><tr><th></th><th class="l">Team</th><th>P</th><th>W</th><th>D</th><th>L</th><th class="hm">PF</th><th class="hm">PA</th><th>+/-</th><th>Pts</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr class="${r.id === st.team ? 'me' : ''} ${i < 2 ? 'q' : ''}"><td class="pos">${i + 1}</td><td class="l">${chip(r.id)}</td><td>${r.p}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td class="hm">${r.pf}</td><td class="hm">${r.pa}</td><td>${r.pf - r.pa > 0 ? '+' : ''}${r.pf - r.pa}</td><td class="pts">${r.pts}</td></tr>`).join('')}
      </tbody></table></div><div class="cp-foot">Top two qualify · 4 pts win · 2 pts draw · +1 for 4+ tries</div></div>`;
  }

  function fixtureRow(st, f) {
    const mine = f.a === st.team || f.b === st.team;
    const mid = f.done ? `<span class="fx-score"><b class="${f.w === f.a ? 'w' : ''}">${f.sa}</b><i>–</i><b class="${f.w === f.b ? 'w' : ''}">${f.sb}</b></span>` : `<span class="fx-score vs">v</span>`;
    const note = f.done && f.via ? `<span class="fx-note">${f.via === 'tries' ? 'on tries' : 'coin flip'}</span>` : f.done && f.sim ? '' : '';
    return `<li class="${mine ? 'me' : ''}${f.done ? ' done' : ''}"><span class="fx-a">${f.a ? chip(f.a, { short: true }) : '<span class="tbd">TBD</span>'}</span>${mid}<span class="fx-b">${f.b ? chip(f.b, { short: true }) : '<span class="tbd">TBD</span>'}</span>${note}</li>`;
  }
  function fixtures(st) {
    const groups = [];
    for (let r = 1; r <= 3; r++) groups.push([`Pool round ${r}`, st.fixtures.filter((f) => f.stage === 'pool' && f.round === r)]);
    groups.push(['Semi-finals', st.fixtures.filter((f) => f.stage === 'sf')], ['Final', st.fixtures.filter((f) => f.stage === 'final')]);
    return `<div class="cp-fixtures">${groups.map(([n, list]) => `<div class="cp-panel"><h3>${n.toUpperCase()}</h3><ul class="fx-list">${list.map((f) => fixtureRow(st, f)).join('')}</ul></div>`).join('')}</div>`;
  }

  function boxHTML(st, f, title) {
    const row = (id, sc, win) => `<div class="bk-row${id === st.team ? ' me' : ''}${win ? ' win' : ''}">${id ? chip(id, { short: true }) : '<span class="tbd">To be decided</span>'}<b>${f.done && id ? sc : ''}</b></div>`;
    return `<div class="bk-box${f.done ? ' done' : ''}"><div class="bk-t">${title}</div>${row(f.a, f.sa, f.done && f.w === f.a)}${row(f.b, f.sb, f.done && f.w === f.b)}${f.via ? `<div class="bk-via">${f.via === 'tries' ? 'Won on tries' : 'Sudden death: coin flip'}</div>` : ''}</div>`;
  }
  function bracket(st) {
    const champ = C.champion(st), F = C.fx(st, 'F');
    return `<div class="cp-panel"><h3>KNOCKOUTS</h3><div class="bracket">
      <div class="bk-col"><div class="bk-h">Semi-finals</div>${boxHTML(st, C.fx(st, 'SF1'), 'SF1 · A1 v B2')}${boxHTML(st, C.fx(st, 'SF2'), 'SF2 · B1 v A2')}</div>
      <div class="bk-col mid"><div class="bk-h">Final</div>${boxHTML(st, F, 'FINAL')}</div>
      <div class="bk-col champ"><div class="bk-h">Champions</div><div class="bk-champ ${champ ? 'on' : ''}">${trophySVG('bk')}<b>${champ ? esc(team(champ).name) : '?'}</b></div></div>
    </div><div class="cp-foot">Knockouts cannot end level: more tries wins, then a coin flip decides.</div></div>`;
  }

  // star renders behind each side, lazy like the Season screen: the athlete rig decodes after the screen
  // can first open, so placeholders go in and a pump fills them the moment the rig is ready.
  const heroWants = new Map(), heroUrls = new Map(); // key -> render options, key -> rendered data url
  let heroPumping = false, heroTries = 0, heroHooked = false;
  function starOf(t) {
    const lu = (t.lineup && t.lineup.filter(Boolean).length ? t.lineup.filter(Boolean) : R.buildLineup(t.players)).filter(Boolean);
    return lu.slice().sort((a, b) => (b.ovr || 0) - (a.ovr || 0))[0];
  }
  function heroOpts(t, flip) {
    const star = starOf(t); if (!star) return null;
    const c = t.colors || {};
    // bust framing so the figure fills the side instead of a murky full-body shrink; yaw turns each man towards the VS
    return { pose: 'Idle_Loop', t: 0.4, yaw: flip ? -0.35 : 0.35, name: star.name, nat: star.nat, pos: star.pos, w: 360, h: 520, zoom: 1.02, bust: true, num: 9,
      kit: { main: c.primary, stripe: c.secondary || '#fff', shorts: c.shorts || '#1c1c22', socks: c.socks || c.primary }, team: t };
  }
  // contained in the side box: top flush with the box top so it never covers the kicker line above
  const heroStyle = (flip) => `position:absolute;top:0;height:109%;${flip ? 'left:8px' : 'right:8px'};pointer-events:none;filter:drop-shadow(0 12px 18px rgba(0,0,0,.55))`;
  function heroImg(t, flip) {
    const o = heroOpts(t, flip); if (!o) return '';
    const key = `${o.name}|${flip ? 1 : 0}`;
    const url = heroUrls.get(key);
    if (url) return `<img class="cp-hero-img" src="${url}" alt="" style="${heroStyle(flip)}">`;
    heroWants.set(key, o);
    return `<img class="cp-hero-img" data-cp-hero="${esc(key)}" alt="" style="${heroStyle(flip)};opacity:0;transition:opacity .5s ease">`;
  }
  function pumpHeroes() {
    if (heroPumping) return;
    if (!document.querySelector('#cup img[data-cp-hero]:not([src])')) return;
    if (!R.Portraits || !R.Portraits.hero || !R.Portraits.supported()) return;
    if (!R.Athlete.isReady()) {
      // hook the rig promise once (re-arming it per try would spin microtasks on the resolved promise)
      if (!heroHooked) { heroHooked = true; if (R.Athlete.ready) R.Athlete.ready().then(() => pumpHeroes(), () => {}); }
      if (heroTries++ < 40) setTimeout(pumpHeroes, 400);
      return;
    }
    heroPumping = true;
    const next = () => {
      const img = document.querySelector('#cup img[data-cp-hero]:not([src])');
      if (!img || $('cup').classList.contains('hidden')) { heroPumping = false; return; }
      const key = img.dataset.cpHero, o = heroWants.get(key);
      let url = null;
      try { url = o ? R.Portraits.hero(o) : null; } catch (e) { url = null; }
      if (url) heroUrls.set(key, url);
      for (const im of Array.from(document.querySelectorAll('#cup img[data-cp-hero]'))) {
        if (im.dataset.cpHero !== key) continue;
        if (url) { im.onload = () => { im.style.opacity = '1'; }; im.src = url; }
        else im.removeAttribute('data-cp-hero');
      }
      setTimeout(next, 16);
    };
    setTimeout(next, 30);
  }

  function hero(st) {
    if (st.stage === 'over') {
      const o = st.outcome, champ = o.place === 'champion';
      const head = champ ? 'CHAMPIONS!' : o.place === 'runner-up' ? 'BEATEN FINALISTS' : o.place === 'semi' ? 'SEMI-FINAL EXIT' : `POOL EXIT · ${['1st', '2nd', '3rd', '4th'][o.rank - 1]}`;
      const winner = C.champion(st);
      return `<div class="cp-hero over ${champ ? 'gold' : ''}">${champ ? trophySVG('hero') : ''}<div><div class="cp-kicker">Tournament over</div><h2>${head}</h2>
        <p>${champ ? 'You lifted the Sevens Cup. The trophy is in your cabinet.' : `${winner ? esc(team(winner).name) : 'Another team'} won the Sevens Cup.`} You earned <b><i class="coin"></i>${st.prizes}</b> in cup prizes.</p>
        <button class="btn" id="cupNew">NEW TOURNAMENT</button></div></div>`;
    }
    const f = C.nextMatch(st), oppId = f.a === st.team ? f.b : f.a;
    const prize = f.stage === 'pool' ? `Win +${P.poolWin} · draw +${P.poolDraw}` : f.stage === 'sf' ? `Win +${P.semiWin}` : `Win +${P.cupWin} and the trophy`;
    const me = team(st.team), op = team(oppId);
    const shadow = '0 2px 14px rgba(0,0,0,.75)';
    // the render sits behind the crest and name: absolutely positioned, so the text needs position to paint above it
    const side = (t, you) => `<div class="cp-side-t" style="--c1:${t.colors.primary};position:relative;min-height:110px">
      ${heroImg(t, you)}<span style="position:relative">${R.Cards.crest(t)}</span><b style="position:relative;text-shadow:${shadow}">${esc(t.name)}</b><small style="position:relative;text-shadow:${shadow}">${you ? esc(R.Save.nickname || R.I18n.tr('Toi', 'You')) : R.I18n.tr('Adversaire', 'Opponent')} · ${t.rating}</small></div>`;
    return `<div class="cp-hero"><div class="cp-kicker">${esc(C.stageLabel(st, f))} · next match</div>
      <div class="cp-vs">${side(me, false)}<div class="cp-vsx">VS</div>${side(op, true)}</div>
      <div class="cp-hero-foot"><span class="cp-pz"><i class="coin"></i>${prize}</span><span class="dim">${st.settings.difficulty.charAt(0).toUpperCase() + st.settings.difficulty.slice(1)} · ${st.settings.halfLength / 60} min halves</span><button class="btn" id="cupPlay">PLAY MATCH</button></div></div>`;
  }

  function dashboard(st) {
    if (!tab) tab = st.stage === 'sf' || st.stage === 'final' || st.stage === 'over' ? 'bracket' : 'pools';
    const tabs = [['pools', 'Pool tables'], ['fixtures', 'Fixtures & results'], ['bracket', 'Knockouts']];
    const body = tab === 'pools' ? `<div class="cp-pools">${poolTable(st, 0)}${poolTable(st, 1)}</div>` : tab === 'fixtures' ? fixtures(st) : bracket(st);
    return `${hero(st)}
      <div class="tabs cp-tabs" id="cupTabs" role="tablist">${tabs.map((t) => `<button role="tab" aria-selected="${tab === t[0]}" data-t="${t[0]}" class="${tab === t[0] ? 'on' : ''}">${t[1]}</button>`).join('')}</div>
      <div class="cp-view" key="${tab}">${body}</div>
      <div class="cp-bottom">${st.stage === 'over' ? cabinetMini() : prizeMini(st)}
        <div class="cp-abandon">${confirmAbandon ? `<span>Abandon this tournament? Progress is lost.</span> <button class="btn-s danger" id="cupAbYes">Yes, abandon</button> <button class="btn-s" id="cupAbNo">Keep playing</button>` : `<button class="link" id="cupAb">Abandon tournament</button>`}</div></div>`;
  }
  const cabinetMini = () => cabinet();
  const prizeMini = (st) => `<div class="cp-panel prizes-mini"><h3>PRIZES SO FAR</h3><div class="pm-n"><i class="coin"></i>${st.prizes}</div><div class="dim">Pool win +${P.poolWin} · Semi +${P.semiWin} · Cup +${P.cupWin} + trophy</div></div>`;

  function render() {
    const st = C.load(), el = $('cupBody');
    el.innerHTML = st ? dashboard(st) : landing();
    el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter');
    pumpHeroes();
  }

  R.CupUI = { begin, play, onEnd };
  UI.register('cup', {
    render,
    refresh: (d) => {
      const n = d.trophies || 0, st = d.cup;
      for (const el of document.querySelectorAll('[data-cup-sub]')) el.textContent = st ? (st.stage === 'over' ? 'Tournament over · see results' : `In progress · ${C.stageLabel(st, C.nextMatch(st))}`) : n ? `${n} trophy${n === 1 ? '' : 'ies'} won · 8 teams, pools and knockouts` : '8 teams · pools · knockouts · win the trophy';
    },
    init() {
      $('cupBody').addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.id === 'cupNew') { if (C.load()) C.abandon(); UI.pickForCup(); }
        else if (b.id === 'cupPlay') play();
        else if (b.id === 'cupAb') { confirmAbandon = true; render(); }
        else if (b.id === 'cupAbNo') { confirmAbandon = false; render(); }
        else if (b.id === 'cupAbYes') { C.abandon(); confirmAbandon = false; tab = null; render(); UI.toast('Tournament abandoned'); }
        else if (b.dataset.t) { tab = b.dataset.t; render(); }
      });
    },
  });
})(globalThis);
