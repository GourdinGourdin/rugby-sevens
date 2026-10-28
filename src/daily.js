// Welcome gift (a free Gold Pack on the first visit) and daily login rewards: a 7-day streak, day 7 is a free pack.
// Shown on the hub once the loading screen is gone. DOM only; credits and packs go through Save / UI.openPack.
(function (root) {
  'use strict';
  const R = root.Rugby;
  const tr = (f, e, v) => (R.I18n ? R.I18n.tr(f, e, v) : (v ? e.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m)) : e));
  const DAYS = [{ c: 50 }, { c: 75 }, { c: 100 }, { c: 150 }, { c: 200 }, { c: 250 }, { pack: 'gold' }];
  const ymd = (d) => d.toISOString().slice(0, 10);
  const today = () => ymd(new Date());
  const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return ymd(d); };

  function state() {
    const d = R.Save.data.daily || { last: null, streak: 0 };
    if (d.last === today()) return { due: false, streak: d.streak };
    const streak = d.last === yesterday() ? (d.streak % 7) + 1 : 1;
    return { due: true, streak };
  }

  function modal(html, onClick) {
    const o = document.createElement('div');
    o.className = 'overlay dl-ov';
    o.innerHTML = `<div class="panel dl-panel"><button class="dl-x" data-act="close" aria-label="${tr('Fermer', 'Close')}">×</button>${html}</div>`;
    document.body.appendChild(o);
    const close = () => { o.classList.add('out'); setTimeout(() => o.remove(), 250); };
    o.addEventListener('click', (e) => { if (e.target === o) return close(); const b = e.target.closest('[data-act]'); if (!b) return; if (b.dataset.act === 'close') return close(); onClick(b.dataset.act, close); });
    return o;
  }

  function welcome() {
    const coin = '<i class="coin"></i>';
    modal(`<div class="dl-kicker">${tr('Bienvenue dans SEVENS', 'Welcome to SEVENS')}</div><h2>${tr('Ton club commence ici', 'Your club starts here')}</h2>
      <p class="dl-lead">${tr('Tout club a besoin de joueurs. Voici un <b>Pack Or</b> offert pour signer tes cinq premiers, plus {c} crédits à dépenser dans la boutique.', 'Every club needs players. Here\'s a free <b>Gold Pack</b> to sign your first five, plus {c} credits to spend in the store.', { c: `${coin}<b>${R.Save.credits}</b>` })}</p>
      <div class="dl-pack">${R.Packs.packArt(R.PACKS.find((p) => p.id === 'gold'))}</div>
      <button class="btn" data-act="open">${tr('Ouvrir mon pack offert', 'Open my free pack')}</button>`, (act, close) => {
      if (act !== 'open') return;
      R.Save.set('welcomed', true);
      R.Save.set('daily', { last: today(), streak: 1 });
      close(); check();
      setTimeout(() => R.UI.openPack('gold', true), 260);
    });
  }

  function daily() {
    const st = state();
    if (!st.due) return;
    const strip = DAYS.map((d, i) => {
      const n = i + 1, cls = n < st.streak ? 'done' : n === st.streak ? 'today' : '';
      return `<li class="${cls}"><span>${tr('Jour', 'Day')} ${n}</span><b>${d.pack ? '<i class="dl-mini pk-gold"></i>' : `<i class="coin"></i>${d.c}`}</b></li>`;
    }).join('');
    const prize = DAYS[st.streak - 1];
    modal(`<div class="dl-kicker">${tr('Récompense du jour · jour {s} sur 7', 'Daily reward · day {s} of 7', { s: st.streak })}</div><h2>${prize.pack ? tr('Un Pack Or offert', 'A free Gold Pack') : tr('+{c} crédits', '+{c} credits', { c: prize.c })}</h2>
      <p class="dl-lead">${tr('Reviens chaque jour : la série mène à un Pack Or offert le 7e jour. Rate un jour et elle repart de zéro.', 'Come back every day: the streak grows to a free Gold Pack on day 7. Miss a day and it starts again.')}</p>
      <ol class="dl-strip">${strip}</ol>
      <button class="btn" data-act="claim">${prize.pack ? tr('Ouvrir mon pack', 'Open my pack') : tr('Récupérer', 'Claim')}</button>`, (act, close) => {
      if (act !== 'claim') return;
      R.Save.set('daily', { last: today(), streak: st.streak });
      close(); check();
      if (prize.pack) setTimeout(() => R.UI.openPack(prize.pack, true), 260);
      else { R.Save.addCredits(prize.c); R.UI.bumpCredits(); R.UI.toast(tr('+{c} crédits', '+{c} credits', { c: prize.c })); }
    });
  }

  // called when the hub is shown: never pops anything up by itself. A gift chip in the hub top bar
  // lights up when the welcome pack or the daily reward is waiting; the player opens it when they want.
  function check() {
    const bar = document.querySelector('#hub .top-chips');
    if (!bar) return;
    let chip = bar.querySelector('.gift-chip');
    if (!chip) {
      chip = document.createElement('button');
      chip.className = 'chip gift-chip';
      chip.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11h16v10H4zM3 7h18v4H3zM12 7v14M12 7c-1.5-3-5.5-3.5-5.5-1S10 7 12 7zm0 0c1.5-3 5.5-3.5 5.5-1S14 7 12 7z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg><span></span>';
      chip.onclick = () => { if (document.querySelector('.dl-ov, .po')) return; if (!R.Save.data.welcomed) welcome(); else if (state().due) daily(); else R.UI.toast(tr('Reviens demain pour ta prochaine récompense', 'Come back tomorrow for your next daily reward')); };
      bar.insertBefore(chip, bar.firstChild);
    }
    chip.title = tr('Récompenses', 'Rewards'); chip.querySelector('span').textContent = chip.title;
    chip.classList.toggle('ready', !R.Save.data.welcomed || state().due);
  }
  R.Daily = { check, state };
})(globalThis);
