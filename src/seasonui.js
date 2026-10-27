// TOP 14 SEASON screens: club + length picker, next-match hero, live league table with form, fixtures by round,
// play-off bracket, end-of-season rewards and season history. Logic lives in season.js.
(function (root) {
  'use strict';
  const R = root.Rugby, UI = R.UI, S = R.Season;
  const $ = (id) => document.getElementById(id);
  const esc = UI.esc;
  let tab = null, viewRound = null, confirmAbandon = false, pickId = null, pickLen = 'short', flash = null;

  const team = (id) => R.resolveTeam(id) || { id, name: id, short: id, colors: { primary: '#556', secondary: '#fff' }, rating: 70 };
  const crest = (id) => R.Cards.crest(team(id));
  const ord = S.ordinal;
  const coin = '<i class="coin"></i>';
  const cap = (x) => String(x).charAt(0).toUpperCase() + String(x).slice(1);

  const shieldSVG = (cls = '') => `<svg class="sn-shield ${cls}" viewBox="0 0 64 64" aria-hidden="true"><defs><radialGradient id="sg${cls || 'x'}" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#FFF3CF"/><stop offset=".45" stop-color="#E8B64C"/><stop offset="1" stop-color="#8A5F17"/></radialGradient></defs>
    <circle cx="32" cy="32" r="30" fill="url(#sg${cls || 'x'})"/><circle cx="32" cy="32" r="24" fill="none" stroke="#6b4a10" stroke-width="1.4" opacity=".6"/><circle cx="32" cy="32" r="16" fill="none" stroke="#6b4a10" stroke-width="1.2" stroke-dasharray="2 3" opacity=".7"/>
    <path d="M24 25l8-5 8 5v8c0 6-4 9-8 11-4-2-8-5-8-11z" fill="#0A0E1A" opacity=".85"/><path d="M28.5 30h7M32 26.5v10" stroke="#E8B64C" stroke-width="1.8" stroke-linecap="round"/></svg>`;

  const formHTML = (f) => `<span class="sn-form" aria-label="Form ${f.join(' ') || 'none'}">${f.length ? f.map((r) => `<i class="f-${r}">${r}</i>`).join('') : '<em>–</em>'}</span>`;

  // ---------- start / play ----------
  function begin() {
    if (!pickId) { UI.toast('Pick your club first'); return; }
    const s = UI.settings;
    const st = S.create(pickId, { len: pickLen, settings: { difficulty: s.difficulty, halfLength: s.halfLength, timeScale: s.timeScale } });
    S.store(st);
    tab = null; viewRound = null; confirmAbandon = false; flash = null;
    UI.ctx.audio.play('buy');
    render();
  }

  function play() {
    const st = S.load(); if (!st) return;
    const f = S.nextMatch(st); if (!f) return;
    const oppId = f.a === st.team ? f.b : f.a;
    const s = Object.assign({}, st.settings, { knockout: f.stage !== 'league', onEnd: (res) => onEnd(st.seed, f.id, res) });
    UI.ctx.startMatch(team(st.team), team(oppId), s);
  }

  function sim() {
    const st = S.load(); if (!st) return;
    const out = S.simPlayer(st); if (!out) return;
    if (out.prize) R.Save.addCredits(out.prize);
    S.store(st);
    const f = out.fixture;
    flash = { out, text: `${team(f.a).short} ${f.sa} – ${f.sb} ${team(f.b).short}` };
    viewRound = null;
    UI.ctx.audio.play(out.won ? 'coin' : 'menu');
    render();
  }

  // match finished: record it, simulate the rest of the round, pay the prize and tell the end screen what to show
  function onEnd(seed, fid, res) {
    const st = S.load();
    if (!st || st.seed !== seed) return null;
    const out = S.recordPlayer(st, fid, res.scores[0], res.scores[1], res.tries[0], res.tries[1], false);
    if (!out) return null;
    if (out.prize) R.Save.addCredits(out.prize);
    S.store(st);
    tab = null; viewRound = null; confirmAbandon = false; flash = null;
    const opp = team(out.opp);
    const lines = [`<div class="en-stage">TOP 14 SEASON · ${esc(S.stageLabel(st, out.fixture))}</div>`];
    let title = null;
    if (out.via === 'tries') { title = out.won ? 'THROUGH ON TRIES' : 'OUT ON TRIES'; lines.push(`<div>Level at full time: play-off games go to <b>tries scored</b> (${res.tries[0]}–${res.tries[1]}).</div>`); }
    else if (out.via === 'coin') { title = out.won ? 'SUDDEN DEATH WIN' : 'SUDDEN DEATH LOSS'; lines.push(`<div>Level on points and tries: decided by <b>sudden death</b>. ${out.won ? 'It goes your way.' : 'It goes to ' + esc(opp.name) + '.'}</div>`); }
    if (out.fixture.stage === 'league' && out.posAfter) {
      const d = out.posBefore == null ? 0 : out.posBefore - out.posAfter;
      lines.push(`<div class="en-move">${d > 0 ? `<b class="up">▲ ${d}</b> ` : d < 0 ? `<b class="dn">▼ ${-d}</b> ` : ''}You are <b>${ord(out.posAfter)}</b> in the table on ${S.myRecord(st).pts} points.</div>`);
    }
    if (out.prize) lines.push(`<div class="en-prize">${coin}+${out.prize} match bonus</div>`);
    const nx = S.nextMatch(st), oppOf = (f) => team(f.a === st.team ? f.b : f.a).name;
    const adv = {
      league: () => (nx ? `Next: Round ${nx.round} ${nx.a === st.team ? 'at home to' : 'away at'} <b>${esc(oppOf(nx))}</b>` : ''),
      sf: () => `Regular season over: <b>${ord(out.rank)}</b>. You are into the <b>play-off semi-finals</b> vs ${esc(oppOf(nx))}.`,
      final: () => `Into <b>the Final</b> vs ${esc(oppOf(nx))}. One more win for the Shield.`,
      champion: () => '<b>CHAMPIONS!</b> The Shield is yours. Collect your season rewards.',
      out: () => (st.outcome.place === 'league' ? `Regular season over: <b>${ord(st.outcome.rank)}</b>, outside the play-offs.` : st.outcome.place === 'semi' ? 'Knocked out in the semi-final.' : 'Beaten in the Final.') + ' Collect your season rewards.',
    }[out.advance];
    if (adv) lines.push(`<div>${adv()}</div>`);
    return { title: out.advance === 'champion' ? 'CHAMPIONS!' : title, note: lines.join(''), button: st.stage === 'over' ? 'SEASON REWARDS' : 'CONTINUE SEASON', onContinue: () => UI.ctx.toMenu('season') };
  }

  function collect() {
    const st = S.load(); if (!st) return;
    const rw = S.collect(st); if (!rw) return;
    UI.bumpCredits();
    UI.ctx.audio.play('coin');
    UI.toast(`Season rewards: +${rw.credits} credits${rw.pack ? ` and a free ${rw.pack} pack` : ''}`);
    render();
    if (rw.pack) setTimeout(() => UI.openPack(rw.pack, true), 500);
  }

  // ---------- landing: pick a club and a season length ----------
  function landing() {
    const clubs = R.ALL_TEAMS.filter((t) => t.league === 'top14').sort((a, b) => b.rating - a.rating);
    const owned = R.Save.owned().length;
    const list = clubs.concat(owned ? [R.myClubTeam(R.Save.owned())] : []);
    if (!pickId || !list.some((t) => t.id === pickId)) pickId = null;
    const sel = pickId && team(pickId);
    const L = S.LENGTHS, s = UI.settings;
    const rw = S.REWARDS;
    return `<div class="sn-landing">
      <div class="sn-pickpanel">
        <div class="sn-intro">
          <div class="cp-kicker">Domestic league · 2026-27</div>
          <h2>CHASE THE <span>SHIELD</span></h2>
          <p>Take a club through a full league campaign. Everyone plays everyone once, the table moves after every round, and the <b>top four</b> go into the play-offs: semi-finals, then the Final for the Shield.</p>
        </div>
        <div class="sn-len" role="radiogroup" aria-label="Season length">${Object.entries(L).map(([k, v]) => `<button role="radio" aria-checked="${pickLen === k}" class="${pickLen === k ? 'on' : ''}" data-len="${k}"><b>${v.label}</b><small>${v.blurb}</small></button>`).join('')}</div>
        <div class="sn-clubs" role="listbox" aria-label="Clubs">${list.map((t) => `<button role="option" aria-selected="${pickId === t.id}" class="sn-club${pickId === t.id ? ' on' : ''}" data-club="${t.id}" style="--c1:${t.colors.primary}">${R.Cards.crest(t)}<span><b>${esc(t.name)}</b><small>${t.id === 'myclub' ? `Your cards · ${t.rating}` : `Rating ${t.rating}`}</small></span></button>`).join('')}</div>
        <div class="sn-go">
          <div class="sn-go-t">${sel ? `${R.Cards.crest(sel)}<div><small>Your club</small><b>${esc(sel.name)}</b></div>` : '<div><small>Your club</small><b class="dim">Pick a club above</b></div>'}</div>
          <span class="sn-go-meta">${esc(cap(s.difficulty))} · ${Math.round(s.halfLength / 6) / 10} min halves</span>
          <button class="btn" id="snStart" ${sel ? '' : 'disabled'}>START SEASON</button>
        </div>
      </div>
      <aside class="sn-aside">
        <div class="cp-panel"><h3>SEASON REWARDS</h3><ul class="cp-prizes">
          <li><b>Match win</b><span>${coin}+${S.PRIZE.win}</span></li>
          <li><b>Semi-final win</b><span>${coin}+${S.PRIZE.semiWin}</span></li>
          <li><b>Champions</b><span>${coin}+${rw.champion.credits} · gold pack</span></li>
          <li><b>Beaten finalist</b><span>${coin}+${rw.final.credits} · silver pack</span></li>
          <li><b>Semi-finalist</b><span>${coin}+${rw.semi.credits} · silver pack</span></li>
          <li><b>Top half</b><span>${coin}+${rw.top.credits} · bronze pack</span></li>
        </ul><div class="cp-foot">Full seasons pay ×1.6 · simulated matches pay half</div></div>
        ${historyHTML()}
      </aside></div>`;
  }

  function historyHTML() {
    const d = R.Save.data, hist = (d.seasonHistory || []).slice(-6).reverse(), n = d.shields || 0;
    const label = { champion: 'Champions', final: 'Finalists', semi: 'Semi-finals', top: 'Top half', bottom: 'Bottom half' };
    return `<div class="cp-panel sn-hist"><h3>HONOURS</h3>
      <div class="sn-hist-top">${shieldSVG('h')}<div><b>${n}</b><small>title${n === 1 ? '' : 's'} won</small></div></div>
      ${hist.length ? `<ul>${hist.map((h) => `<li>${crest(h.team)}<span><b>${esc(team(h.team).name)}</b><small>${h.len === 'full' ? 'Full' : 'Short'} season · ${h.w}W ${h.d}D ${h.l}L · ${h.pts} pts</small></span><em class="k-${h.key}">${label[h.key] || ''}${h.rank ? ` · ${ord(h.rank)}` : ''}</em></li>`).join('')}</ul>` : '<p class="dim">No seasons finished yet.</p>'}</div>`;
  }

  // ---------- dashboard ----------
  function starOf(t) {
    const lu = (t.lineup && t.lineup.filter(Boolean).length ? t.lineup.filter(Boolean) : R.buildLineup(t.players)).filter(Boolean);
    return lu.slice().sort((a, b) => (b.ovr || 0) - (a.ovr || 0))[0];
  }
  // star renders are lazy: the athlete rig decodes after these screens can first open, and a synchronous
  // Portraits.hero() returns null then — exactly the empty murky sides on a first visit. Placeholders go
  // in now (absolutely positioned, so no layout jump) and a pump fills them once the rig is ready.
  const heroWants = new Map(), heroUrls = new Map(); // key -> render options, key -> rendered data url
  let heroPumping = false, heroTries = 0, heroHooked = false;
  function heroOpts(t, flip) {
    const star = starOf(t); if (!star) return null;
    const c = t.colors || {};
    // bust: true frames head to mid-thigh so the figure fills the small side box (a full-body
    // render shrunk into it reads as murky background); yaw turns each man towards the VS
    return { pose: 'Idle_Loop', t: 0.4, yaw: flip ? -0.35 : 0.35, name: star.name, nat: star.nat, pos: star.pos, w: 360, h: 520, zoom: 1.02, bust: true, num: 9,
      kit: { main: c.primary, stripe: c.secondary || '#fff', shorts: c.shorts || '#1c1c22', socks: c.socks || c.primary }, team: t };
  }
  function heroImg(t, flip) {
    const o = heroOpts(t, flip); if (!o) return '';
    const key = `${o.name}|${flip ? 1 : 0}`;
    const url = heroUrls.get(key);
    if (url) return `<img class="sn-hero-img${flip ? ' flip' : ''}" src="${url}" alt="">`;
    heroWants.set(key, o);
    return `<img class="sn-hero-img${flip ? ' flip' : ''}" data-sn-hero="${esc(key)}" alt="" style="opacity:0;transition:opacity .5s ease">`;
  }
  // fill the placeholders the moment the rig is decoded, one render per frame (pub-screen pattern)
  function pumpHeroes() {
    if (heroPumping) return;
    if (!document.querySelector('#season img[data-sn-hero]:not([src])')) return;
    if (!R.Portraits || !R.Portraits.hero || !R.Portraits.supported()) return;
    if (!R.Athlete.isReady()) {
      // hook the rig promise once (re-arming it per try would spin microtasks on the resolved promise)
      if (!heroHooked) { heroHooked = true; if (R.Athlete.ready) R.Athlete.ready().then(() => pumpHeroes(), () => {}); }
      if (heroTries++ < 40) setTimeout(pumpHeroes, 400);
      return;
    }
    heroPumping = true;
    const next = () => {
      const img = document.querySelector('#season img[data-sn-hero]:not([src])');
      if (!img || $('season').classList.contains('hidden')) { heroPumping = false; return; }
      const key = img.dataset.snHero, o = heroWants.get(key);
      let url = null;
      try { url = o ? R.Portraits.hero(o) : null; } catch (e) { url = null; }
      if (url) heroUrls.set(key, url);
      for (const im of Array.from(document.querySelectorAll('#season img[data-sn-hero]'))) {
        if (im.dataset.snHero !== key) continue;
        if (url) { im.onload = () => { im.style.opacity = '1'; }; im.src = url; }
        else im.removeAttribute('data-sn-hero'); // render failed: leave the side clean, no endless loop
      }
      setTimeout(next, 16);
    };
    setTimeout(next, 30);
  }

  function hero(st) {
    const tb = S.table(st), rowOf = (id) => tb.find((r) => r.id === id);
    if (st.stage === 'over') {
      const o = st.outcome, champ = o.place === 'champion', rw = S.rewardFor(st), winner = S.champion(st);
      const head = champ ? 'CHAMPIONS!' : o.place === 'final' ? 'BEATEN FINALISTS' : o.place === 'semi' ? 'SEMI-FINALISTS' : `FINISHED ${ord(o.rank)}`;
      return `<div class="sn-hero over${champ ? ' gold' : ''}">${champ ? shieldSVG('hero') : crest(st.team)}
        <div class="sn-over-t"><div class="cp-kicker">Season over · ${S.LENGTHS[st.len].label}</div><h2>${head}</h2>
        <p>${champ ? 'You lifted the Shield.' : `${winner ? esc(team(winner).name) : 'Another club'} won the Shield.`} Regular season: <b>${ord(S.myRecord(st).pos)}</b>, ${S.myRecord(st).w}W ${S.myRecord(st).d}D ${S.myRecord(st).l}L. Match bonuses: <b>${coin}${st.prizes}</b>.</p>
        <div class="sn-reward"><span class="sn-rw-l">${esc(rw.label)}</span><span>${coin}<b>+${rw.credits}</b></span>${rw.pack ? `<span class="sn-rw-pack"><i class="dl-mini"></i>${esc(rw.pack)} pack</span>` : ''}</div>
        ${st.collected ? '<button class="btn" id="snNew">NEW SEASON</button>' : '<button class="btn" id="snCollect">COLLECT REWARDS</button>'}</div></div>`;
    }
    const f = S.nextMatch(st), oppId = f.a === st.team ? f.b : f.a;
    const me = team(st.team), op = team(oppId), home = f.a === st.team;
    const prize = f.stage === 'league' ? `Win +${S.PRIZE.win}` : f.stage === 'sf' ? `Win +${S.PRIZE.semiWin}` : 'Win the Shield';
    const side = (t, r, you, flip) => `<div class="sn-side${flip ? ' r' : ''}" style="--c1:${t.colors.primary}">
        ${heroImg(t, flip)}
        <div class="sn-side-in" style="text-shadow:0 2px 14px rgba(0,0,0,.75)">${R.Cards.crest(t)}<div class="sn-side-n"><small>${you ? 'You' : 'Opponent'} · ${r ? ord(r.pos) : ''}</small><b>${esc(t.name)}</b><span class="sn-ovr">${t.rating}<i>OVR</i></span>${formHTML(r ? r.form : [])}</div></div></div>`;
    return `<div class="sn-hero">
      <div class="sn-hero-k"><span class="cp-kicker">${esc(S.stageLabel(st, f))} · next match</span><span class="sn-venue">${home ? 'HOME' : 'AWAY'}</span></div>
      <div class="sn-vs">${side(me, rowOf(st.team), true, false)}<div class="sn-vsx">VS</div>${side(op, rowOf(oppId), false, true)}</div>
      <div class="sn-hero-foot"><span class="cp-pz">${coin}${prize}</span><span class="dim">${esc(cap(st.settings.difficulty))} · ${Math.round(st.settings.halfLength / 6) / 10} min halves</span>
        <button class="btn alt" id="snSim" title="Get a quick result from the ratings (half the prize)">Sim match</button><button class="btn" id="snPlay">PLAY MATCH</button></div></div>`;
  }

  function summary(st) {
    const r = S.myRecord(st), lg = st.stage === 'league';
    const chips = [
      ['Position', r.pos ? ord(r.pos) : '–', r.pos && r.pos <= S.PLAYOFF ? 'play-off place' : `top ${S.PLAYOFF} reach the play-offs`],
      ['Points', r.pts, `${r.p} played`],
      ['Record', `${r.w}-${r.d}-${r.l}`, 'W-D-L'],
      ['Tries', r.tf, `${r.pf} pts for · ${r.pa} against`],
    ];
    return `<div class="sn-sum">${chips.map((c) => `<div class="sn-chip"><small>${c[0]}</small><b>${c[1]}</b><span>${c[2]}</span></div>`).join('')}
      <div class="sn-chip prog"><small>${lg ? 'Season' : 'Stage'}</small><b>${lg ? `R${st.round}<em>/${st.rounds}</em>` : st.stage === 'over' ? 'Done' : st.stage === 'sf' ? 'Semis' : 'Final'}</b><i class="sn-bar"><u style="width:${Math.round(((lg ? st.round - 1 : st.rounds) / st.rounds) * 100)}%"></u></i></div></div>`;
  }

  function tableHTML(st) {
    const rows = S.table(st), n = rows.length;
    return `<div class="cp-panel"><h3>LEAGUE TABLE</h3><div class="tbl-wrap"><table class="cp-table sn-table"><thead><tr><th></th><th class="l">Club</th><th>P</th><th>W</th><th class="hm">D</th><th>L</th><th class="hm">PF</th><th class="hm">PA</th><th>+/-</th><th class="hm">BP</th><th>Pts</th><th class="hm2">Form</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr class="${r.id === st.team ? 'me' : ''}${i < S.PLAYOFF ? ' q' : ''}${i === S.PLAYOFF - 1 ? ' cut' : ''}${i >= n - 1 ? ' rel' : ''}"><td class="pos">${r.pos}</td>
        <td class="l"><span class="cp-team" style="--c1:${team(r.id).colors.primary}">${crest(r.id)}<span class="cp-tn">${esc(team(r.id).name)}</span></span></td>
        <td>${r.p}</td><td>${r.w}</td><td class="hm">${r.d}</td><td>${r.l}</td><td class="hm">${r.pf}</td><td class="hm">${r.pa}</td><td>${r.pf - r.pa > 0 ? '+' : ''}${r.pf - r.pa}</td><td class="hm">${r.bp}</td><td class="pts">${r.pts}</td><td class="hm2">${formHTML(r.form)}</td></tr>`).join('')}
      </tbody></table></div><div class="cp-foot">Top ${S.PLAYOFF} reach the play-offs · win 4 · draw 2 · +1 for 4 tries · +1 for losing by 7 or less</div></div>`;
  }

  function fxRow(st, f) {
    const mine = f.a === st.team || f.b === st.team;
    const mid = f.done ? `<span class="fx-score"><b class="${f.w === f.a ? 'w' : ''}">${f.sa}</b><i>–</i><b class="${f.w === f.b ? 'w' : ''}">${f.sb}</b></span>` : '<span class="fx-score vs">v</span>';
    const tag = f.done && f.mine ? `<span class="fx-note">${f.sim ? 'simulated' : 'played'}</span>` : f.via ? `<span class="fx-note">${f.via === 'tries' ? 'on tries' : 'sudden death'}</span>` : '';
    const chip = (id) => (id ? `<span class="cp-team" style="--c1:${team(id).colors.primary}">${crest(id)}<span class="cp-tn">${esc(team(id).short)}</span></span>` : '<span class="tbd">TBD</span>');
    return `<li class="${mine ? 'me' : ''}${f.done ? ' done' : ''}"><span class="fx-a">${chip(f.a)}</span>${mid}<span class="fx-b">${chip(f.b)}</span>${tag}</li>`;
  }
  function fixturesHTML(st) {
    const r = Math.max(1, Math.min(st.rounds, viewRound || Math.min(st.round, st.rounds)));
    viewRound = r;
    const list = S.roundFixtures(st, r);
    const dots = Array.from({ length: st.rounds }, (_, i) => `<button class="sn-rd${i + 1 === r ? ' on' : ''}${i + 1 < st.round || st.stage !== 'league' ? ' done' : ''}" data-round="${i + 1}" aria-label="Round ${i + 1}">${i + 1}</button>`).join('');
    // the player's whole season at a glance
    const mine = st.fixtures.filter((f) => f.stage === 'league' && (f.a === st.team || f.b === st.team));
    const run = mine.map((f) => { const res = !f.done ? '' : f.w === st.team ? 'W' : f.w == null ? 'D' : 'L'; const o = f.a === st.team ? f.b : f.a; return `<button class="sn-run ${res ? 'f-' + res : ''}${f.round === r ? ' on' : ''}" data-round="${f.round}" title="Round ${f.round}: ${esc(team(o).name)}">${crest(o)}<small>${f.a === st.team ? 'H' : 'A'}</small></button>`; }).join('');
    return `<div class="sn-fx"><div class="cp-panel"><h3>YOUR SEASON</h3><div class="sn-runs">${run}</div><div class="cp-foot">Tap a round to see every result · H home · A away</div></div>
      <div class="cp-panel"><div class="sn-rhead"><button class="sn-nav" data-round="${r - 1}" ${r <= 1 ? 'disabled' : ''} aria-label="Previous round">‹</button><h3>ROUND ${r}</h3><button class="sn-nav" data-round="${r + 1}" ${r >= st.rounds ? 'disabled' : ''} aria-label="Next round">›</button></div>
      <div class="sn-rds">${dots}</div><ul class="fx-list">${list.map((f) => fxRow(st, f)).join('')}</ul></div></div>`;
  }

  function box(st, f, title) {
    const row = (id, sc, win) => `<div class="bk-row${id === st.team ? ' me' : ''}${win ? ' win' : ''}">${id ? `<span class="cp-team">${crest(id)}<span class="cp-tn">${esc(team(id).short)}</span></span>` : '<span class="tbd">To be decided</span>'}<b>${f.done && id ? sc : ''}</b></div>`;
    return `<div class="bk-box${f.done ? ' done' : ''}"><div class="bk-t">${title}</div>${row(f.a, f.sa, f.done && f.w === f.a)}${row(f.b, f.sb, f.done && f.w === f.b)}${f.via ? `<div class="bk-via">${f.via === 'tries' ? 'Won on tries' : 'Sudden death'}</div>` : ''}</div>`;
  }
  function playoffsHTML(st) {
    const champ = S.champion(st);
    return `<div class="cp-panel"><h3>PLAY-OFFS</h3><div class="bracket">
      <div class="bk-col"><div class="bk-h">Semi-finals</div>${box(st, S.fx(st, 'SF1'), 'SF1 · 1st v 4th')}${box(st, S.fx(st, 'SF2'), 'SF2 · 2nd v 3rd')}</div>
      <div class="bk-col mid"><div class="bk-h">Final</div>${box(st, S.fx(st, 'F'), 'THE FINAL')}</div>
      <div class="bk-col champ"><div class="bk-h">Champions</div><div class="bk-champ ${champ ? 'on' : ''}">${shieldSVG('bk')}<b>${champ ? esc(team(champ).name) : '?'}</b></div></div>
    </div><div class="cp-foot">${st.stage === 'league' ? `Filled in after round ${st.rounds}. ` : ''}Higher seed plays at home · level games go to tries, then sudden death.</div></div>`;
  }

  function flashHTML() {
    if (!flash) return '';
    const o = flash.out, f = o.fixture;
    const res = o.won ? 'WIN' : o.drew ? 'DRAW' : 'LOSS';
    const move = o.posAfter && o.posBefore ? (o.posBefore - o.posAfter > 0 ? ` · up to ${ord(o.posAfter)}` : o.posBefore - o.posAfter < 0 ? ` · down to ${ord(o.posAfter)}` : ` · still ${ord(o.posAfter)}`) : '';
    return `<div class="sn-flash r-${res.toLowerCase()}" role="status"><b>${res}</b><span>Simulated ${esc(S.stageLabel(S.load(), f))}: ${esc(flash.text)}${move}${o.prize ? ` · ${coin}+${o.prize}` : ''}</span></div>`;
  }

  function dashboard(st) {
    if (!tab) tab = st.stage === 'league' ? 'table' : 'playoffs';
    const tabs = [['table', 'Table'], ['fixtures', 'Fixtures & results'], ['playoffs', 'Play-offs']];
    const body = tab === 'table' ? tableHTML(st) : tab === 'fixtures' ? fixturesHTML(st) : playoffsHTML(st);
    return `${flashHTML()}${hero(st)}${summary(st)}
      <div class="tabs cp-tabs" role="tablist">${tabs.map((t) => `<button role="tab" aria-selected="${tab === t[0]}" data-t="${t[0]}" class="${tab === t[0] ? 'on' : ''}">${t[1]}</button>`).join('')}</div>
      <div class="cp-view">${body}</div>
      <div class="cp-bottom sn-bottom">${historyHTML()}
        <div class="cp-abandon">${st.stage === 'over' ? '' : confirmAbandon ? `<span>Abandon this season? Progress is lost.</span> <button class="btn-s danger" id="snAbYes">Yes, abandon</button> <button class="btn-s" id="snAbNo">Keep playing</button>` : '<button class="link" id="snAb">Abandon season</button>'}</div></div>`;
  }

  function render() {
    const st = S.load(), el = $('seasonBody');
    el.innerHTML = st ? dashboard(st) : landing();
    el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter');
    pumpHeroes();
  }

  R.SeasonUI = { begin, play, sim, onEnd, collect };
  UI.register('season', {
    render,
    refresh: (d) => {
      const st = d.season;
      let txt = 'Top 14 · round robin · play-offs for the Shield';
      if (st) {
        if (st.stage === 'over') txt = st.collected ? 'Season over · start a new one' : 'Season over · rewards waiting';
        else { const r = S.myRecord(st); txt = `${team(st.team).short} · ${r.pos ? ord(r.pos) : '–'} · ${st.stage === 'league' ? `round ${st.round} of ${st.rounds}` : st.stage === 'sf' ? 'play-off semi-final' : 'the Final'}`; }
      } else if (d.shields) txt = `${d.shields} title${d.shields === 1 ? '' : 's'} · start a new season`;
      for (const el of document.querySelectorAll('[data-season-sub]')) el.textContent = txt;
      const tile = document.querySelector('.tile-season');
      if (tile) tile.classList.toggle('ready', !!(st && st.stage === 'over' && !st.collected));
    },
    init() {
      $('seasonBody').addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        const a = UI.ctx.audio;
        if (b.dataset.club) { pickId = b.dataset.club; a.play('menu'); render(); }
        else if (b.dataset.len) { pickLen = b.dataset.len; a.play('menu'); render(); }
        else if (b.id === 'snStart') begin();
        else if (b.id === 'snPlay') play();
        else if (b.id === 'snSim') sim();
        else if (b.id === 'snCollect') collect();
        else if (b.id === 'snNew') { S.abandon(); flash = null; render(); }
        else if (b.id === 'snAb') { confirmAbandon = true; render(); }
        else if (b.id === 'snAbNo') { confirmAbandon = false; render(); }
        else if (b.id === 'snAbYes') { S.abandon(); confirmAbandon = false; tab = null; flash = null; render(); UI.toast('Season abandoned'); }
        else if (b.dataset.t) { tab = b.dataset.t; a.play('menu'); render(); }
        else if (b.dataset.round) { viewRound = +b.dataset.round; tab = 'fixtures'; render(); }
      });
    },
  });
})(globalThis);
