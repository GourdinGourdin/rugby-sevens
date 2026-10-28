// TRAINING screen: lesson list with progress; lessons themselves run in practice.js.
(function (root) {
  'use strict';
  const R = root.Rugby, UI = R.UI, P = R.Practice;
  const $ = (id) => document.getElementById(id);
  const tr = (f, e, v) => (R.I18n ? R.I18n.tr(f, e, v) : (v ? e.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m)) : e));
  const KEYS = () => ({ 'WASD': tr('ZQSD', 'WASD'), 'SHIFT': tr('Maj', 'Shift'), 'SPACE': tr('Espace', 'Space'), 'J': 'J', 'K': 'K', 'E': 'E', 'F': 'F', 'G': 'G', 'L (hold)': tr('maintenir L', 'hold L'), 'L': 'L', 'H (hold)': tr('maintenir H', 'hold H') });

  function start(i) {
    UI.ctx.startMatch(P.TEAM_A, P.TEAM_B, { difficulty: 'easy', halfLength: 9999, timeScale: 0.75, practice: i });
  }

  function render() {
    const d = R.Save.data.training || { done: [], rewarded: false }, L = P.LESSONS;
    const n = L.filter((l) => d.done.includes(l.id)).length;
    const nextIdx = Math.max(0, L.findIndex((l) => !d.done.includes(l.id)));
    $('trainBody').innerHTML = `<div class="tr-hero">
        <div><div class="cp-kicker">${tr('Apprends le jeu en cinq minutes', 'Learn the game in five minutes')}</div><h2>${tr('DE LA COURSE AU <span>PLAQUAGE</span>', 'FROM RUN TO <span>TACKLE</span>')}</h2>
        <p>${tr('{n} ateliers courts sur un vrai terrain. Chacun te dit quoi faire, coche ta progression et enchaîne tout seul. Termine le parcours une fois pour', '{n} short drills on a real pitch. Each one tells you what to do, ticks off your progress and moves on by itself. Finish the course once for', { n: L.length })} <b class="gold"><i class="coin"></i>${tr('+100 crédits', '+100 credits')}</b>${d.rewarded ? ` <span class="dim">${tr('(déjà récupérés)', '(already claimed)')}</span>` : ''}.</p></div>
        <div class="tr-prog"><div class="tr-ring" style="--p:${(n / L.length) * 100}"><b>${n}<small>/${L.length}</small></b></div>
        <button class="btn" id="trStart">${n === 0 ? tr('COMMENCER L’ENTRAÎNEMENT', 'START TRAINING') : n >= L.length ? tr('REPRENDRE À L’ATELIER 1', 'REPLAY FROM LESSON 1') : tr('CONTINUER · ATELIER {i}', 'CONTINUE · LESSON {i}', { i: nextIdx + 1 })}</button></div></div>
      <ol class="tr-list">${L.map((l, i) => `<li class="${d.done.includes(l.id) ? 'done' : i === nextIdx && n < L.length ? 'next' : ''}" style="animation-delay:${i * 0.05}s">
        <span class="tr-num">${d.done.includes(l.id) ? '✓' : i + 1}</span>
        <div class="tr-info"><h4>${P.tx(l.title)}</h4><p>${P.tx(l.text).split('. ')[0]}.</p><div class="tr-keys">${l.keys.map((k) => `<kbd>${KEYS()[k] || k}</kbd>`).join('')}</div></div>
        <button class="btn-s" data-l="${i}">${d.done.includes(l.id) ? tr('Rejouer', 'Replay') : tr('Lancer', 'Start')}</button></li>`).join('')}</ol>`;
  }

  UI.register('training', {
    render,
    refresh: (d) => {
      const t = d.training || { done: [] };
      const n = P.LESSONS.length, done = P.LESSONS.filter((l) => t.done.includes(l.id)).length;
      for (const el of document.querySelectorAll('[data-train-sub]')) el.textContent = done >= n ? tr('Les {n} ateliers sont terminés', 'All {n} drills complete', { n }) : done ? tr('{d} ateliers sur {n} terminés', '{d} of {n} drills done', { d: done, n }) : tr('{n} ateliers guidés · +100 crédits', '{n} guided drills · +100 credits', { n });
    },
    init() {
      $('trainBody').addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.id === 'trStart') {
          const d = R.Save.data.training, i = P.LESSONS.findIndex((l) => !d.done.includes(l.id));
          start(i < 0 ? 0 : i);
        } else if (b.dataset.l != null) start(+b.dataset.l);
      });
    },
  });
})(globalThis);
