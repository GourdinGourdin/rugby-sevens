// Career progression: manager level (XP from matches), three daily objectives and career milestones.
// No changes to the match code: it listens to R.matchReward (called once per finished match) and reads the
// finished game from window.__rugby.game; packs are counted from Save.data.packsOpened. DOM: hub strip + end screen.
(function (root) {
  'use strict';
  const R = root.Rugby;
  const tr = (f, e, v) => (R.I18n ? R.I18n.tr(f, e, v) : (v ? e.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m)) : e));
  const $ = (id) => document.getElementById(id);
  const coin = '<i class="coin"></i>';

  // ---------- levels ----------
  const need = (lvl) => 400 + 120 * (lvl - 1);          // XP to go from lvl to lvl+1
  function levelOf(xp) { let l = 1; while (xp >= need(l)) { xp -= need(l); l++; } return { level: l, into: xp, need: need(l) }; }
  // reward for reaching a level: credits, and a pack every 5 levels
  const levelReward = (l) => (l % 10 === 0 ? { pack: 'gold', c: 250 } : l % 5 === 0 ? { pack: 'silver', c: 150 } : { c: 60 + 15 * Math.min(l, 20) });

  // ---------- objectives ----------
  // m = match facts: { win, draw, diff, tries, against, margin, tackles, passes, breaks, offloads, club, cup }
  const POOL = [
    { id: 'win', t: ['Gagner un match', 'Win a match'], n: 1, c: 120, xp: 80, m: (m) => m.win ? 1 : 0 },
    { id: 'win-hard', t: ['Gagner un match en Difficile', 'Win a match on Hard'], n: 1, c: 250, xp: 150, m: (m) => m.win && m.diff === 'hard' ? 1 : 0 },
    { id: 'tries3', t: ['Marquer 3 essais dans un match', 'Score 3 tries in one match'], n: 1, c: 150, xp: 90, m: (m) => m.tries >= 3 ? 1 : 0 },
    { id: 'tries-tot', t: ['Marquer 6 essais', 'Score 6 tries'], n: 6, c: 140, xp: 90, m: (m) => m.tries },
    { id: 'tackles', t: ['Réussir 25 plaquages', 'Make 25 tackles'], n: 25, c: 120, xp: 70, m: (m) => m.tackles },
    { id: 'breaks', t: ['Réussir 4 franchissements', 'Make 4 line breaks'], n: 4, c: 130, xp: 80, m: (m) => m.breaks },
    { id: 'passes', t: ['Réussir 60 passes', 'Complete 60 passes'], n: 60, c: 100, xp: 60, m: (m) => m.passes },
    { id: 'offloads', t: ['Réussir 3 passes après contact', 'Pull off 3 offloads'], n: 3, c: 140, xp: 80, m: (m) => m.offloads },
    { id: 'nil', t: ['Gagner sans encaisser d’essai', 'Win without conceding a try'], n: 1, c: 200, xp: 120, m: (m) => m.win && m.against === 0 ? 1 : 0 },
    { id: 'margin', t: ['Gagner de 14 points ou plus', 'Win by 14 points or more'], n: 1, c: 180, xp: 100, m: (m) => m.win && m.margin >= 14 ? 1 : 0 },
    { id: 'club', t: ['Jouer un match avec Mon club', 'Play a match with My Club'], n: 1, c: 100, xp: 60, m: (m) => m.club ? 1 : 0 },
    { id: 'season', t: ['Jouer un match de Saison', 'Play a Season match'], n: 1, c: 120, xp: 70, m: (m) => m.season ? 1 : 0 },
    { id: 'play2', t: ['Jouer 2 matchs', 'Play 2 matches'], n: 2, c: 100, xp: 60, m: () => 1 },
    { id: 'pack', t: ['Ouvrir un pack', 'Open a pack'], n: 1, c: 80, xp: 40, pack: true },
  ];
  const MILESTONES = [
    { id: 'first-win', t: ['Première victoire', 'First victory'], c: 200, test: (d) => d.won >= 1 },
    { id: 'wins10', t: ['10 victoires', '10 victories'], c: 500, test: (d) => d.won >= 10 },
    { id: 'wins50', t: ['50 victoires', '50 victories'], c: 1500, test: (d) => d.won >= 50 },
    { id: 'cards25', t: ['Signer 25 joueurs', 'Sign 25 players'], c: 300, test: () => R.Save.owned().length >= 25 },
    { id: 'cards100', t: ['Signer 100 joueurs', 'Sign 100 players'], c: 1000, test: () => R.Save.owned().length >= 100 },
    { id: 'shield', t: ['Remporter une saison de Top 14', 'Win a Top 14 season'], c: 800, test: (d) => (d.shields || 0) >= 1 },
    { id: 'tries50', t: ['50 essais en carrière', '50 career tries'], c: 500, test: (d) => (d.career && d.career.tries || 0) >= 50 },
  ];

  // t: [fr, en] -> read in the current language
  for (const o of POOL.concat(MILESTONES)) { const p = o.t; Object.defineProperty(o, 't', { get: () => tr(p[0], p[1]), enumerable: true }); }
  const ymd = (d) => d.toISOString().slice(0, 10);
  function seedFrom(s) { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; }
  function pickDaily(day) {
    let s = seedFrom(day); const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909)) >>> 0) / 4294967296;
    const ids = POOL.map((o) => o.id), out = [];
    while (out.length < 3) { const id = ids.splice(Math.floor(rnd() * ids.length), 1)[0]; if (id === 'win-hard' && out.includes('win')) continue; out.push(id); }
    return out;
  }

  function prog() {
    const d = R.Save.data;
    let p = d.progress;
    if (!p) p = { xp: 0, day: null, obj: [], miles: [], packsSeen: d.packsOpened || 0 };
    const day = ymd(new Date());
    if (p.day !== day) { p.day = day; p.obj = pickDaily(day).map((id) => ({ id, v: 0, claimed: false })); }
    if (!d.progress) { d.progress = p; }
    return p;
  }
  const save = () => R.Save.set('progress', R.Save.data.progress);
  const def = (id) => POOL.find((o) => o.id === id);
  const doneObj = (o) => o.v >= def(o.id).n;

  function addXP(n) {
    const p = prog(), before = levelOf(p.xp).level;
    p.xp += Math.round(n);
    const after = levelOf(p.xp).level, ups = [];
    for (let l = before + 1; l <= after; l++) {
      const r = levelReward(l); ups.push({ level: l, r });
      if (r.c) R.Save.addCredits(r.c);
      if (r.pack) (p.packsOwed = p.packsOwed || []).push(r.pack);
    }
    return ups;
  }

  function bump(fn) {
    const p = prog(), fresh = [];
    for (const o of p.obj) { if (o.claimed || doneObj(o)) continue; const add = fn(def(o.id)); if (add > 0) { o.v = Math.min(def(o.id).n, o.v + add); if (doneObj(o)) fresh.push(def(o.id)); } }
    return fresh;
  }

  // ---------- match hook ----------
  let lastSummary = null;
  const baseReward = R.matchReward;
  R.matchReward = function (o) {
    const r = baseReward(o);
    try { lastSummary = onMatch(o); } catch (e) { console.error(e); }
    setTimeout(renderEnd, 0);
    return r;
  };
  // the finished match is the cup's next fixture (matchReward runs before the cup records it)
  function isCupMatch(g) {
    try {
      const C = R.Cup, st = C && C.load && C.load(), f = st && C.nextMatch(st);
      if (!f || !g) return false;
      const ids = g.teamDefs.map((t) => t.id);
      return ids.includes(f.a) && ids.includes(f.b);
    } catch (e) { return false; }
  }
  // same for the Top 14 season (season.js)
  function isSeasonMatch(g) {
    try {
      const S = R.Season, st = S && S.load && S.load(), f = st && S.nextMatch(st);
      if (!f || !g) return false;
      const ids = g.teamDefs.map((t) => t.id);
      return ids.includes(f.a) && ids.includes(f.b);
    } catch (e) { return false; }
  }
  function onMatch(o) {
    const g = root.__rugby && root.__rugby.game;
    const s = g && g.stats && g.stats[0] || {};
    const sc = g ? [g.teams[0].score, g.teams[1].score] : [0, 0];
    const m = {
      win: o.won, draw: o.draw, diff: o.difficulty, tries: o.tries || 0, against: g ? g.teams[1].tries : 0, margin: sc[0] - sc[1],
      tackles: s.tackles || 0, passes: s.passes || 0, breaks: s.linebreaks || 0, offloads: s.offloads || 0,
      club: !!(g && g.teamDefs && g.teamDefs[0].id === 'myclub'), cup: isCupMatch(g), season: isSeasonMatch(g),
    };
    const d = R.Save.data, car = d.career || { tries: 0, tackles: 0, breaks: 0 };
    car.tries += m.tries; car.tackles += m.tackles; car.breaks += m.breaks; d.career = car;
    const mult = { easy: 0.8, normal: 1, hard: 1.3 }[m.diff] || 1;
    const parts = [[tr('Match', 'Match'), 100], m.win ? [tr('Victoire', 'Win'), 150] : m.draw ? [tr('Nul', 'Draw'), 60] : null, m.tries ? [tr('Essais', 'Tries'), 25 * m.tries] : null, m.breaks ? [tr('Franchissements', 'Breaks'), 15 * m.breaks] : null, m.tackles ? [tr('Plaquages', 'Tackles'), 3 * m.tackles] : null].filter(Boolean);
    const xp = Math.round(parts.reduce((a, x) => a + x[1], 0) * mult);
    const prev = levelOf(prog().xp);
    const done = bump((od) => (od.m ? od.m(m) : 0));
    const ups = addXP(xp);
    save();
    return { xp, parts, prev, now: levelOf(prog().xp), ups, done };
  }

  // packs opened anywhere count for the "open a pack" objective
  function watchPacks(d) {
    const p = d.progress; if (!p) return;
    const n = d.packsOpened || 0;
    if (n > (p.packsSeen || 0)) { const k = n - (p.packsSeen || 0); p.packsSeen = n; bump((od) => (od.pack ? k : 0)); save(); }
  }

  // ---------- claiming ----------
  function claim(id) {
    const p = prog(), o = p.obj.find((x) => x.id === id);
    if (!o || o.claimed || !doneObj(o)) return;
    o.claimed = true;
    const od = def(id);
    R.Save.addCredits(od.c);
    const ups = addXP(od.xp);
    save();
    if (R.UI) { R.UI.bumpCredits(); R.UI.toast(tr('+{c} crédits · +{x} XP', '+{c} credits · +{x} XP', { c: od.c, x: od.xp })); if (R.UI.ctx && R.UI.ctx.audio) R.UI.ctx.audio.play('coin'); }
    afterLevelUps(ups);
    renderHub();
  }
  function claimMilestones() {
    const d = R.Save.data, p = prog(), got = [];
    for (const ms of MILESTONES) if (!p.miles.includes(ms.id) && ms.test(d)) { p.miles.push(ms.id); R.Save.addCredits(ms.c); got.push(ms); }
    if (got.length) save();
    return got;
  }
  function afterLevelUps(ups) {
    if (!ups || !ups.length) return;
    const top = ups[ups.length - 1];
    if (R.UI) R.UI.toast(tr('Niveau {l} !', 'Level {l}!', { l: top.level }) + (top.r.pack ? tr(' Un pack {p} offert t’attend', ' Free {p} pack waiting', { p: packName(top.r.pack) }) : tr(' +{c} crédits', ' +{c} credits', { c: top.r.c })));
  }
  function packName(id) { const p = R.PACKS && R.PACKS.find((x) => x.id === id); return p ? p.name : id; }
  function openOwedPack() {
    const p = prog(); if (!p.packsOwed || !p.packsOwed.length) return;
    const id = p.packsOwed.shift(); save();
    if (R.UI) R.UI.openPack(id, true);
  }

  // ---------- hub ----------
  function ring(pct) {
    const r = 15, c = 2 * Math.PI * r;
    return `<svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="${r}" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="3"/><circle cx="18" cy="18" r="${r}" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linecap="round" stroke-dasharray="${(c * pct).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 18 18)"/></svg>`;
  }
  function renderHub() {
    const hub = $('hub'); if (!hub) return;
    const p = prog(), L = levelOf(p.xp);
    // level chip in the top bar
    const bar = hub.querySelector('.top-chips');
    let chip = bar && bar.querySelector('.lvl-chip');
    if (bar && !chip) { chip = document.createElement('button'); chip.className = 'chip lvl-chip'; chip.title = tr('Niveau de manager', 'Manager level'); chip.onclick = () => { const s = hub.querySelector('.hub-obj'); if (s) s.scrollIntoView({ behavior: 'smooth', block: 'center' }); if (p.packsOwed && p.packsOwed.length) openOwedPack(); }; bar.insertBefore(chip, bar.firstChild); }
    if (chip) {
      chip.innerHTML = `<span class="lvl-ring">${ring(L.into / L.need)}<b>${L.level}</b></span><span class="lvl-txt"><small>${tr('Niveau', 'Level')}</small>${L.into} / ${L.need} XP</span>`;
      chip.classList.toggle('ready', !!(p.packsOwed && p.packsOwed.length));
    }
    // objectives strip under the tiles
    let strip = hub.querySelector('.hub-obj');
    if (!strip) {
      strip = document.createElement('section'); strip.className = 'hub-obj';
      const slot = hub.querySelector('[data-obj-slot]'); const grid = hub.querySelector('.hub-grid'); if (slot) slot.appendChild(strip); else if (grid) grid.after(strip); else hub.appendChild(strip);
      strip.addEventListener('click', (e) => { const b = e.target.closest('[data-claim]'); if (b) { e.stopPropagation(); claim(b.dataset.claim); } const o = e.target.closest('[data-owed]'); if (o) openOwedPack(); });
    }
    const left = (() => { const n = new Date(), t = new Date(n); t.setHours(24, 0, 0, 0); const h = Math.floor((t - n) / 3.6e6), m = Math.floor(((t - n) % 3.6e6) / 6e4); return `${h}h ${String(m).padStart(2, '0')}m`; })();
    const items = p.obj.map((o) => {
      const od = def(o.id), pct = Math.min(1, o.v / od.n), done = doneObj(o);
      return `<div class="ob ${o.claimed ? 'claimed' : done ? 'done' : ''}">
        <div class="ob-t">${od.t}</div>
        <div class="ob-bar"><i style="width:${(pct * 100).toFixed(0)}%"></i></div>
        <div class="ob-row"><span>${od.n > 1 ? `${o.v} / ${od.n}` : done ? tr('Fait', 'Done') : tr('À faire', 'To do')}</span><span class="ob-rw">${coin}${od.c} · ${od.xp} XP</span></div>
        ${o.claimed ? `<span class="ob-tick" aria-label="${tr('Récupéré', 'Claimed')}">✓</span>` : done ? `<button class="ob-claim" data-claim="${o.id}">${tr('Récupérer', 'Claim')}</button>` : ''}
      </div>`;
    }).join('');
    const owed = p.packsOwed && p.packsOwed.length ? `<button class="ob-owed" data-owed>${p.packsOwed.length > 1 ? tr('{n} packs offerts par tes niveaux · ouvrir', '{n} free packs from level-ups · open', { n: p.packsOwed.length }) : tr('1 pack offert par ton niveau · ouvrir', '1 free pack from level-ups · open')}</button>` : '';
    strip.innerHTML = `<header><h3>${tr('Objectifs du jour', 'Daily objectives')}</h3><span class="ob-left">${tr('Nouveaux dans', 'New set in')} ${left}</span>${owed}</header><div class="ob-list">${items}</div>`;
  }

  // ---------- end of match screen ----------
  function renderEnd() {
    const rw = $('reward'); if (!rw || !lastSummary) return;
    const S = lastSummary; lastSummary = null;
    const ms = claimMilestones();
    const startPct = S.prev.into / S.prev.need, endPct = S.now.into / S.now.need, leveled = S.now.level > S.prev.level;
    const box = document.createElement('div'); box.className = 'xp-box';
    box.innerHTML = `<div class="xp-head"><span class="xp-lvl">${tr('NIV', 'LV')} <b>${S.prev.level}</b></span><span class="xp-gain">+${S.xp} XP</span></div>
      <div class="xp-bar"><i style="width:${(startPct * 100).toFixed(1)}%"></i></div>
      <div class="xp-parts">${S.parts.map((x) => `${x[0]} ${x[1]}`).join(' · ')}</div>
      ${S.done.map((od) => `<div class="xp-obj">${tr('Objectif rempli', 'Objective complete')} · ${od.t} <b>${tr('à récupérer sur l’accueil', 'claim on the hub')}</b></div>`).join('')}
      ${ms.map((m) => `<div class="xp-obj ms">${tr('Palier', 'Milestone')} · ${m.t} <b>+${m.c}</b></div>`).join('')}`;
    rw.appendChild(box);
    const bar = box.querySelector('.xp-bar i'), lv = box.querySelector('.xp-lvl b');
    // animate: fill to the end (or to 100 % then wrap on a level-up)
    setTimeout(() => {
      if (!leveled) { bar.style.width = (endPct * 100).toFixed(1) + '%'; return; }
      bar.style.width = '100%';
      setTimeout(() => {
        bar.style.transition = 'none'; bar.style.width = '0%'; void bar.offsetWidth; bar.style.transition = '';
        lv.textContent = S.now.level; box.classList.add('levelup');
        const top = S.ups[S.ups.length - 1];
        box.querySelector('.xp-head').insertAdjacentHTML('beforeend', `<span class="xp-up">${tr('NIVEAU SUPÉRIEUR', 'LEVEL UP')} · ${top.r.pack ? tr('pack {p} offert', 'free {p} pack', { p: packName(top.r.pack) }) : tr('+{c} crédits', '+{c} credits', { c: top.r.c })}</span>`);
        setTimeout(() => { bar.style.width = (endPct * 100).toFixed(1) + '%'; }, 40);
      }, 900);
    }, 500);
  }

  R.Progress = { levelOf, need, prog, claim, renderHub, POOL, MILESTONES, onMatch, openOwedPack };
  if (R.UI && R.UI.register) R.UI.register('hub', { render: renderHub, refresh: (d) => watchPacks(d), init: () => { prog(); const got = claimMilestones(); renderHub(); if (got.length) setTimeout(() => R.UI.toast(tr('Palier : ', 'Milestone: ') + got.map((m) => m.t).join(', ') + tr(' · +{c} crédits', ' · +{c} credits', { c: got.reduce((a, m) => a + m.c, 0) })), 1500); } });
})(globalThis);
