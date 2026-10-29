// ACHIEVEMENTS screen: the trophy room — every achievement in the game is a piece in a glass cabinet
// (3D scene: src/trophyroom.js; brass detail plaque + count in DOM; flat plaque list without WebGL).
// Groups: Silverware (Sevens Cup trophies + Top 14 shields), the Pub's drinking challenges
// (R.PINT.ACHIEVEMENTS), Career milestones (R.Progress.MILESTONES) and Match Records
// (badges evaluated live from career stats, history and trophies).
// Read-only: every state is derived lazily from existing Save.data fields; the screen never
// writes to the save. Self-contained: it builds its own <section id="achievements"> and
// registers with UI.register, so merging only needs the <script>/<link> tags and a hub entry.
(function (root) {
  'use strict';
  const R = root.Rugby;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------- the board ----------
  // Descriptions for the progress.js milestones (they only carry a title).
  const MS_DESC = {
    'first-win': ['Gagner ton premier match', 'Win your first match'],
    wins10: ['Atteindre 10 victoires', 'Reach 10 victories'],
    wins50: ['Atteindre 50 victoires', 'Reach 50 victories'],
    cards25: ['Signer 25 joueurs pour Mon club', 'Sign 25 players for My Club'],
    cards100: ['Signer 100 joueurs pour Mon club', 'Sign 100 players for My Club'],
    trophy: ['Remporter la Coupe Sevens', 'Win the Sevens Cup'],
    shield: ['Remporter une saison de Top 14', 'Win a Top 14 season'],
    tries50: ['Marquer 50 essais en carrière', 'Score 50 career tries'],
  };

  // Silverware and match records are badges evaluated live from existing save fields
  // (trophies, shields, cupHistory, seasonHistory, career, training, daily). No new writes.
  const SILVERWARE = [
    { id: 'shield-1', icon: 'shield', name: ['Porteur du Bouclier', 'Shield Bearer'], desc: ['Remporte la saison de Top 14 et soulève le Bouclier', 'Win the Top 14 season and lift the Shield'], test: (d) => (d.shields || 0) >= 1 },
    { id: 'invincibles', icon: 'shield', name: ['Les Invincibles', 'The Invincibles'], desc: ['Remporte le Bouclier sans perdre un match', 'Win the Shield without losing a match'], hidden: true, test: (d) => (d.seasonHistory || []).some((h) => h.champion && !h.l) },
  ];
  // Match-record badges: pure honours, no credit reward (nothing new is ever credited here).
  const RECORDS = [
    { id: 'first-try', icon: 'ball', name: ['Premier essai', 'First Try'], desc: ['Marque le premier essai de ta carrière', 'Score the first try of your career'], test: (d) => ((d.career || {}).tries || 0) >= 1, prog: (d) => [(d.career || {}).tries || 0, 1] },
    { id: 'tries-25', icon: 'ball', name: ['Machine à essais', 'Try Machine'], desc: ['Marque 25 essais en carrière', 'Score 25 career tries'], test: (d) => ((d.career || {}).tries || 0) >= 25, prog: (d) => [(d.career || {}).tries || 0, 25] },
    { id: 'tackles-100', icon: 'star', name: ['Mur de briques', 'Brick Wall'], desc: ['Réussis 100 plaquages en carrière', 'Make 100 career tackles'], test: (d) => ((d.career || {}).tackles || 0) >= 100, prog: (d) => [(d.career || {}).tackles || 0, 100] },
    { id: 'breaks-30', icon: 'ball', name: ['Trouveur d’intervalles', 'Gap Finder'], desc: ['Réussis 30 franchissements en carrière', 'Make 30 career line breaks'], test: (d) => ((d.career || {}).breaks || 0) >= 30, prog: (d) => [(d.career || {}).breaks || 0, 30] },
    { id: 'played-100', icon: 'star', name: ['Centenaire', 'Century'], desc: ['Joue 100 matchs', 'Play 100 matches'], test: (d) => (d.played || 0) >= 100, prog: (d) => [d.played || 0, 100] },
    { id: 'trained', icon: 'star', name: ['Premier de la classe', 'Top of the Class'], desc: ['Termine tous les ateliers d’entraînement', 'Complete every training drill'], test: (d) => !!(d.training && d.training.rewarded) },
    { id: 'streak-7', icon: 'star', name: ['Fidèle au poste', 'Regular'], desc: ['Atteins une série de 7 jours de connexion', 'Reach a 7-day login streak'], test: (d) => ((d.daily || {}).streak || 0) >= 7, prog: (d) => [(d.daily || {}).streak || 0, 7] },
    { id: 'rain-win', icon: 'ball', name: ['Homme de pluie', 'Rain Man'], desc: ['Gagne un match sous la pluie', 'Win a match in the rain'], test: (d) => ((d.records || {}).rainWins || 0) >= 1 },
    { id: 'five-tries', icon: 'ball', name: ['Quintuplé', 'Five Alive'], desc: ['Marque 5 essais dans un match', 'Score 5 tries in one match'], test: (d) => ((d.records || {}).tries || 0) >= 5, prog: (d) => [(d.records || {}).tries || 0, 5] },
    { id: 'rout', icon: 'trophy', name: ['Domination totale', 'Total Domination'], desc: ['Gagne un match de 30 points ou plus', 'Win a match by 30 points or more'], test: (d) => ((d.records || {}).bestMargin || 0) >= 30, prog: (d) => [(d.records || {}).bestMargin || 0, 30] },
  ];

  const tr = (f, e, v) => R.I18n.tr(f, e, v);
  const L = (x) => (Array.isArray(x) ? tr(x[0], x[1]) : x);
  const tryT = (fn) => { try { return !!fn(); } catch (e) { return false; } };
  const num = (x) => Math.max(0, Number(x) || 0);

  // milestone progress [current, target] and trophy-room dressing (shape + metal) per group
  const MS_PROG = {
    'first-win': (d) => [d.won, 1], wins10: (d) => [d.won, 10], wins50: (d) => [d.won, 50],
    cards25: () => [R.Save.owned().length, 25], cards100: () => [R.Save.owned().length, 100],
    shield: (d) => [d.shields, 1], tries50: (d) => [(d.career || {}).tries, 50],
  };
  const PUB_SHAPE = ['stein', 'tankard', 'goblet'];
  const REC_SHAPE = { ball: 'ball', star: 'column', trophy: 'mini' };

  function board(d) {
    const pintAch = ((d.pint || {}).ach) || {};
    const miles = ((d.progress || {}).miles) || [];
    const prog = (x) => { if (!x.prog) return null; try { const p = x.prog(d); return [num(p[0]), p[1]]; } catch (e) { return null; } };
    const rows = (defs, done, dress) => defs.map((x, i) => Object.assign({ id: x.id, icon: x.icon, name: L(x.name), desc: L(x.desc), reward: x.reward || 0, hidden: !!x.hidden, done: done(x), prog: prog(x) }, dress(x, i)));
    const silver = rows(SILVERWARE, (x) => tryT(() => x.test(d)), (x) => ({ shape: x.icon === 'shield' ? 'shield' : 'cup', metal: 'gold' }));
    const pub = rows((R.PINT && R.PINT.ACHIEVEMENTS) || [], (x) => !!pintAch[x.id], (x, i) => ({
      shape: PUB_SHAPE[i % 3], metal: x.reward >= 50 ? 'gold' : i % 2 ? 'pewter' : 'silver', date: typeof pintAch[x.id] === 'number' ? pintAch[x.id] : 0 }));
    const career = rows(((R.Progress && R.Progress.MILESTONES) || []).map((m) => ({ id: m.id, name: m.t, desc: MS_DESC[m.id] || ['Palier de carrière', 'Career milestone'], reward: m.c, test: m.test, prog: MS_PROG[m.id] })),
      (x) => miles.includes(x.id) || tryT(() => x.test(d)), (x, i) => ({ shape: i % 2 ? 'plaque' : 'medal', metal: x.reward >= 800 ? 'gold' : 'silver', ribbon: i % 3 }));
    const records = rows(RECORDS, (x) => tryT(() => x.test(d)), (x) => ({ shape: REC_SHAPE[x.icon] || 'mini', metal: x.icon === 'star' ? 'silver' : 'gold' }));
    const G = [
      { key: 'pub', title: tr('Le bar', 'The Pub'), rows: pub },
      { key: 'silver', title: tr('Palmarès', 'Silverware'), rows: silver },
      { key: 'career', title: tr('Carrière', 'Career'), rows: career },
      { key: 'records', title: tr('Records', 'Match Records'), rows: records },
    ];
    for (const g of G) g.got = g.rows.filter((r) => r.done).length;
    return G;
  }

  // ---------- the brass detail plaque ----------
  function fmtDate(ts) {
    try { return new Date(ts).toLocaleDateString(R.I18n.lang === 'en' ? 'en-GB' : 'fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return ''; }
  }
  function plaqueHTML(r, g) {
    const secret = !r.done && r.hidden;
    const name = secret ? '???' : r.name;
    const desc = secret ? tr('Honneur secret', 'Secret honour') : r.desc;
    let bar = '';
    if (r.prog && !r.done && !secret) {
      const [c, m] = r.prog, k = Math.min(1, c / m);
      bar = `<div class="tp-prog"><i style="width:${(k * 100).toFixed(1)}%"></i></div><div class="tp-pn">${Math.min(c, m)} / ${m}</div>`;
    }
    const st = r.done ? (r.date ? tr('Gagné le {d}', 'Won {d}', { d: fmtDate(r.date) }) : tr('Gagné', 'Earned')) : secret ? 'SECRET' : tr('À gagner', 'Not yet won');
    const reward = r.reward ? `<span class="tp-rw"><i class="coin"></i>${r.reward}</span>` : '';
    return `<i class="tp-screw"></i><i class="tp-screw"></i><i class="tp-screw"></i><i class="tp-screw"></i>
      <div class="tp-grp">${esc(g.title)}</div>
      <b class="tp-name">${esc(name)}</b>
      <p class="tp-desc">${esc(desc)}</p>${bar}
      <div class="tp-foot"><span class="tp-st${r.done ? ' on' : ''}">${esc(st)}</span>${reward}</div>`;
  }

  // ---------- rendering ----------
  let room = null, groups = [], sig = '', fontsReady = null;
  const find = (id) => { for (const g of groups) { const r = g.rows.find((x) => x.id === id); if (r) return { r, g }; } return null; };

  function showPlaque(id) {
    const el = $('trPlaque'); if (!el) return;
    const hit = id && find(id);
    if (!hit || !room) { el.classList.remove('on'); return; }
    el.innerHTML = plaqueHTML(hit.r, hit.g);
    el.classList.toggle('lit', !!hit.r.done);
    const p = room.project(id); if (!p) return;
    const w = el.offsetWidth || 300, h = el.offsetHeight || 160, gap = 70;
    const right = p.x < p.w * 0.62;
    let x = right ? p.x + gap : p.x - gap - w;
    x = Math.max(16, Math.min(p.w - w - 16, x));
    let y = (p.y + p.bottom) / 2 - h / 2;
    y = Math.max(96, Math.min(p.h - h - 16, y));
    el.style.transform = `translate(${x | 0}px, ${y | 0}px)`;
    el.classList.add('on');
  }

  function countHTML(got, total) {
    return `<div class="tr-count"><i class="tp-screw"></i><i class="tp-screw"></i><b>${got}</b><span>/ ${total}</span></div>`;
  }

  function fallbackHTML() {
    return `<div class="tr-flat">${groups.map((g) => `<section class="tr-fg"><h3>${esc(g.title)} <span>${g.got} / ${g.rows.length}</span></h3>
      <div class="tr-fl">${g.rows.map((r) => `<div class="tr-plaque static${r.done ? ' lit' : ''}">${plaqueHTML(r, g)}</div>`).join('')}</div></section>`).join('')}</div>`;
  }

  function render() {
    const el = $('achBody'); if (!el || !R.Save) return;
    const d = R.Save.data;
    groups = board(d);
    const total = groups.reduce((a, g) => a + g.rows.length, 0), got = groups.reduce((a, g) => a + g.got, 0);
    const sec = $('achievements');
    if (sec) sec.classList.remove('hidden');
    const use3D = !!(R.TrophyRoom && R.TrophyRoom.available());
    el.innerHTML = countHTML(got, total) + '<div id="trPlaque" class="tr-plaque"></div>' + (use3D ? '' : fallbackHTML());
    if (sec) sec.classList.toggle('flat', !use3D);
    if (!use3D) return;
    if (!room) {
      try {
        room = R.TrophyRoom.create($('trStage'));
        room.onHover = (id) => showPlaque(id);
        room.onPick = (id) => showPlaque(id);
      } catch (e) { room = null; if (sec) sec.classList.add('flat'); el.insertAdjacentHTML('beforeend', fallbackHTML()); return; }
    }
    room.resize();
    room.start();
    // rebuild the cabinets only when something changed (language, an honour won)
    const s = R.I18n.lang + '|' + groups.map((g) => g.rows.map((r) => (r.done ? 1 : 0)).join('')).join('|');
    const build = () => { if (s !== sig) { sig = s; room.setGroups(groups); } showPlaque(room.pinned ? room.pinned.id : null); };
    if (!fontsReady) fontsReady = document.fonts && document.fonts.load ? Promise.all([document.fonts.load('900 40px Unbounded'), document.fonts.load('40px "Bebas Neue"')]).catch(() => {}) : Promise.resolve();
    fontsReady.then(build);
  }

  function wire() {
    const sec = $('achievements');
    if (!sec || sec.dataset.wired) return;
    sec.dataset.wired = '1';
    addEventListener('resize', () => { if (room && room.running) { room.resize(); if (room.hover) showPlaque(room.hover.id); } });
    // arrow keys walk the shelves
    addEventListener('keydown', (e) => {
      if (!room || !room.running || !/^Arrow(Left|Right|Up|Down)$/.test(e.code)) return;
      const ids = room.slotIds(); if (!ids.length) return;
      const cur = room.hover ? ids.indexOf(room.hover.id) : -1;
      const step = e.code === 'ArrowLeft' || e.code === 'ArrowUp' ? -1 : 1;
      const id = ids[(cur + step + ids.length) % ids.length];
      room.select(id); showPlaque(id); e.preventDefault();
    });
  }

  // the section lives outside ui.js's SCREENS list: keep it in step with the current screen,
  // and only run the 3D loop while it shows
  function refresh() {
    const sec = $('achievements');
    const on = !!(R.UI && R.UI.current === 'achievements');
    if (sec) sec.classList.toggle('hidden', !on);
    if (room && !on && room.running) { room.stop(); room.pinned = null; room.setHover(null); }
  }

  // ---------- setup: build the section, then self-register ----------
  function buildDOM() {
    if ($('achievements')) return;
    const sec = document.createElement('section');
    sec.id = 'achievements';
    sec.className = 'screen hidden tr-screen';
    sec.innerHTML = `
      <div id="trStage" class="tr-stage"></div>
      <div class="tr-shade" aria-hidden="true"></div>
      <header class="topbar">
        <button class="back" data-ach-back data-i18n="back">${R.I18n.t('back')}</button>
        <div class="screen-title" data-i18n="achievements.title">${R.I18n.t('achievements.title')}</div>
        <div class="credits"><i class="coin"></i><b data-credits>100</b></div>
      </header>
      <div id="achBody" class="ach-body"></div>`;
    sec.addEventListener('click', (e) => { if (e.target.closest('[data-ach-back]') && R.UI) R.UI.show('hub'); });
    const anchor = document.querySelector('.overlay');
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(sec, anchor);
    else document.body.appendChild(sec);
  }

  if (R && R.UI && R.UI.register) {
    const setup = () => { buildDOM(); wire(); };
    if (document.body) setup();
    else document.addEventListener('DOMContentLoaded', setup);
    R.UI.register('achievements', { render, refresh });
  }
})(globalThis);
