// ACHIEVEMENTS screen: the honours board — every achievement in the game in one place.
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

  // ---------- icons (stroke = currentColor) ----------
  const IC = {
    trophy: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v5a5 5 0 01-10 0V3zM7 5H3v2a4 4 0 004 4M17 5h4v2a4 4 0 01-4 4M12 13v4M8 21h8M9 17h6v4H9z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>',
    shield: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v5.5c0 4.6-3 7.7-7 9.5-4-1.8-7-4.9-7-9.5V6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 12l2.2 2.2L15.5 10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    pint: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 5h11l-1.3 13.2a2.4 2.4 0 01-2.4 2.1h-3.6a2.4 2.4 0 01-2.4-2.1zM7.2 10h9.6M9.2 5c.4-1.7 1.5-2.5 2.8-2.5s2.4.8 2.8 2.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>',
    star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6L12 16.9 6.6 19.7l1.1-6L3.2 9.4l6.1-.8z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
    ball: '<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="12" rx="9.5" ry="6" transform="rotate(-36 12 12)" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M9 9l6 6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" transform="rotate(-36 12 12)"/></svg>',
    lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5.5" y="10.5" width="13" height="9" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8.5 10.5V8a3.5 3.5 0 017 0v2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="15" r="1.4" fill="currentColor"/></svg>',
  };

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
    { id: 'first-try', icon: 'ball', name: ['Premier essai', 'First Try'], desc: ['Marque le premier essai de ta carrière', 'Score the first try of your career'], test: (d) => ((d.career || {}).tries || 0) >= 1 },
    { id: 'tries-25', icon: 'ball', name: ['Machine à essais', 'Try Machine'], desc: ['Marque 25 essais en carrière', 'Score 25 career tries'], test: (d) => ((d.career || {}).tries || 0) >= 25 },
    { id: 'tackles-100', icon: 'star', name: ['Mur de briques', 'Brick Wall'], desc: ['Réussis 100 plaquages en carrière', 'Make 100 career tackles'], test: (d) => ((d.career || {}).tackles || 0) >= 100 },
    { id: 'breaks-30', icon: 'ball', name: ['Trouveur d’intervalles', 'Gap Finder'], desc: ['Réussis 30 franchissements en carrière', 'Make 30 career line breaks'], test: (d) => ((d.career || {}).breaks || 0) >= 30 },
    { id: 'played-100', icon: 'star', name: ['Centenaire', 'Century'], desc: ['Joue 100 matchs', 'Play 100 matches'], test: (d) => (d.played || 0) >= 100 },
    { id: 'trained', icon: 'star', name: ['Premier de la classe', 'Top of the Class'], desc: ['Termine tous les ateliers d’entraînement', 'Complete every training drill'], test: (d) => !!(d.training && d.training.rewarded) },
    { id: 'streak-7', icon: 'star', name: ['Fidèle au poste', 'Regular'], desc: ['Atteins une série de 7 jours de connexion', 'Reach a 7-day login streak'], test: (d) => ((d.daily || {}).streak || 0) >= 7 },
    { id: 'rain-win', icon: 'ball', name: ['Homme de pluie', 'Rain Man'], desc: ['Gagne un match sous la pluie', 'Win a match in the rain'], test: (d) => ((d.records || {}).rainWins || 0) >= 1 },
    { id: 'five-tries', icon: 'ball', name: ['Quintuplé', 'Five Alive'], desc: ['Marque 5 essais dans un match', 'Score 5 tries in one match'], test: (d) => ((d.records || {}).tries || 0) >= 5 },
    { id: 'rout', icon: 'trophy', name: ['Domination totale', 'Total Domination'], desc: ['Gagne un match de 30 points ou plus', 'Win a match by 30 points or more'], test: (d) => ((d.records || {}).bestMargin || 0) >= 30 },
  ];

  const tr = (f, e, v) => R.I18n.tr(f, e, v);
  const L = (x) => (Array.isArray(x) ? tr(x[0], x[1]) : x);
  const tryT = (fn) => { try { return !!fn(); } catch (e) { return false; } };

  function board(d) {
    const pintAch = ((d.pint || {}).ach) || {};
    const miles = ((d.progress || {}).miles) || [];
    const rows = (defs, done) => defs.map((x) => ({ icon: x.icon, name: L(x.name), desc: L(x.desc), reward: x.reward || 0, hidden: !!x.hidden, done: done(x) }));
    return [
      { key: 'silver', icon: 'trophy', title: tr('Palmarès', 'Silverware'), rows: rows(SILVERWARE, (x) => tryT(() => x.test(d))) },
      { key: 'pub', icon: 'pint', title: tr('Le bar', 'The Pub'), rows: rows((R.PINT && R.PINT.ACHIEVEMENTS) || [], (x) => !!pintAch[x.id]) },
      { key: 'career', icon: 'star', title: tr('Paliers de carrière', 'Career Milestones'), rows: rows(((R.Progress && R.Progress.MILESTONES) || []).map((m) => ({ id: m.id, icon: 'star', name: m.t, desc: MS_DESC[m.id] || ['Palier de carrière', 'Career milestone'], reward: m.c, test: m.test })), (x) => miles.includes(x.id) || tryT(() => x.test(d))) },
      { key: 'records', icon: 'ball', title: tr('Records de match', 'Match Records'), rows: rows(RECORDS, (x) => tryT(() => x.test(d))) },
    ];
  }

  // ---------- rendering ----------
  function rowHTML(r) {
    const secret = !r.done && r.hidden;
    const name = secret ? tr('Succès secret', 'Secret achievement') : r.name;
    const desc = secret ? tr('Honneur caché. Continue à jouer pour le découvrir.', 'Hidden honour. Keep playing to reveal it.') : r.desc;
    const icon = secret ? IC.lock : IC[r.icon] || IC.star;
    const reward = r.reward ? `<span class="ach-rw"><i class="coin"></i>${r.reward}</span>` : '';
    const st = r.done ? '✓' : secret ? 'SECRET' : tr('VERROUILLÉ', 'LOCKED');
    return `<div class="ach-row${r.done ? ' on' : ''}${secret ? ' secret' : ''}">
      <span class="ach-ic">${icon}</span>
      <div class="ach-tx"><b>${esc(name)}</b><small>${esc(desc)}</small></div>
      <div class="ach-side">${reward}<span class="ach-st">${st}</span></div>
    </div>`;
  }

  function render() {
    const el = $('achBody'); if (!el || !R.Save) return;
    const d = R.Save.data;
    const groups = board(d);
    let total = 0, got = 0;
    const groupHTML = groups.map((g) => {
      const u = g.rows.filter((r) => r.done).length;
      total += g.rows.length; got += u;
      const open = OPEN.has(g.key);
      return `<section class="cp-panel ach-group${open ? ' open' : ''}">
        <button class="ach-head" type="button" data-ach-group="${g.key}" aria-expanded="${open}">
          <span class="ach-gi">${IC[g.icon]}</span>
          <span class="ach-gt">${esc(g.title)}</span>
          <span class="ach-gn">${u} / ${g.rows.length}</span>
          <span class="ach-chev" aria-hidden="true"></span>
        </button>
        <div class="ach-list">${open ? g.rows.map(rowHTML).join('') : ''}</div>
      </section>`;
    }).join('');
    const pct = total ? Math.round((got / total) * 100) : 0;
    el.innerHTML = `
      <section class="cp-panel ach-hero">
        <div class="ach-num"><b>${got}</b><span>/ ${total}</span></div>
        <div class="ach-hero-t">
          <div class="ach-kick">${tr('Tableau d’honneur de la carrière', 'Career honours board')}</div>
          <h2>${tr('HONNEURS <span>GAGNÉS</span>', 'EARNED <span>HONOURS</span>')}</h2>
          <p>${tr('Chaque bouclier, duel au bar et palier de carrière au même endroit. Ouvre un groupe pour voir le détail.', 'Every shield, bar duel and career milestone in one place. Open a group to see its details.')}</p>
          <div class="ach-bar"><i style="width:${pct}%"></i></div>
        </div>
      </section>
      ${groupHTML}`;
    el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter');
    const sec = $('achievements');
    if (sec) sec.classList.remove('hidden');
  }

  // groups are collapsed until the player asks for them: click a header to fold/unfold (kept in
  // memory for the session, collapsed again on the next visit)
  const OPEN = new Set();
  function wire() {
    const sec = $('achievements');
    if (!sec || sec.dataset.wired) return;
    sec.dataset.wired = '1';
    sec.addEventListener('click', (e) => {
      const head = e.target.closest('.ach-head');
      if (!head) return;
      const name = head.dataset.achGroup;
      const group = head.closest('.ach-group');
      if (OPEN.has(name)) { OPEN.delete(name); group.classList.remove('open'); head.setAttribute('aria-expanded', 'false'); }
      else {
        OPEN.add(name); group.classList.add('open'); head.setAttribute('aria-expanded', 'true');
        if (!group.querySelector('.ach-row')) {
          const d = R.Save && R.Save.data;
          const g = d && board(d).find((x) => x.key === name);
          if (g) group.querySelector('.ach-list').innerHTML = g.rows.map(rowHTML).join('');
        }
      }
    });
  }

  // the section lives outside ui.js's SCREENS list: keep it in step with the current screen
  function refresh() {
    const sec = $('achievements');
    if (sec) sec.classList.toggle('hidden', !(R.UI && R.UI.current === 'achievements'));
  }

  // ---------- setup: build the section, then self-register ----------
  function buildDOM() {
    if ($('achievements')) return;
    const sec = document.createElement('section');
    sec.id = 'achievements';
    sec.className = 'screen hidden';
    sec.innerHTML = `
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
