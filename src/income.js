// CLUB INCOME: every card owned earns credits per second by tier: bronze 10/h, silver 20/h, gold 40/h, icon 100/h. Earnings pile up in the club vault at the full rate while the game is open and
// on screen, at AWAY (10 %) while it is closed, hidden or asleep, up to CAP_H hours of full income; the hub panel ticks live and COLLECT pays the vault into the credits.
// State: Save.data.income = { last: ms, bank: credits not yet collected }. Node-loadable for the rate maths.
(function (root) {
  'use strict';
  const R = root.Rugby = root.Rugby || {};
  const CAP_H = 4;            // the vault fills up after this many hours of income
  const PER_H = { bronze: 10, silver: 20, gold: 40, icon: 100 };   // credits per hour per card, by tier
  const GAP = 30e3;           // a longer gap since the last tick means the player was away
  const AWAY = 0.1;           // share of the rate earned while away (closed, hidden tab, asleep)

  // credits per second for one card (duplicates earn nothing more: they are refunded)
  function rateOf(card) {
    if (!card) return 0;
    return (PER_H[card.rarity] || PER_H.bronze) / 3600;
  }
  const cardOf = (id) => (R.ownedCard ? R.ownedCard(id) : R.cardById ? R.cardById(id) : null);
  function rate() {
    if (!R.Save) return 0;
    let r = 0;
    for (const id of R.Save.owned()) r += rateOf(cardOf(id));
    return r * (1 + (R.Stadium ? R.Stadium.bonus() : 0));   // the home ground adds its bonus (stadium.js)
  }
  const st = () => {
    const d = R.Save.data;
    if (!d.income || typeof d.income !== 'object') d.income = { last: Date.now(), bank: 0 };
    return d.income;
  };
  // move the time since the last settle into the bank at the rate held until now, capped
  let held = null, away = false;
  // full-rate seconds since the last settle: all of it on screen, AWAY of it across a gap or while hidden; never negative
  const live = (s, now) => { const g = Math.min(now - (s.last || now), 30 * 864e5); return g <= 0 ? 0 : (!away && g <= GAP ? g : g * AWAY) / 1000; };
  function settle() {
    const s = st(), now = Date.now(), r = held == null ? rate() : held;
    const dt = live(s, now);
    s.bank = Math.min(Math.max(s.bank || 0, 0) + r * dt, Math.max(capOf(r), s.bank || 0));
    s.last = now;
    held = rate();
    return s;
  }
  const capOf = (r) => r * CAP_H * 3600;

  const fmtRate = (r) => (r >= 10 ? r.toFixed(1) : r >= 1 ? r.toFixed(2) : r.toFixed(3)).replace('.', R.I18n && R.I18n.lang === 'fr' ? ',' : '.');

  R.Income = {
    CAP_H, AWAY, rateOf, rate, fmtRate,
    get pending() { if (!R.Save) return 0; const s = st(), r = held == null ? rate() : held; return Math.min(Math.max(capOf(r), s.bank || 0), (s.bank || 0) + r * live(s, Date.now())); },
    get cap() { return capOf(held == null ? rate() : held); },
    collect() {
      const s = settle(), n = Math.floor(s.bank);
      if (n < 1) return 0;
      s.bank -= n;
      R.Save.addCredits(n);   // persists the save, income state included
      return n;
    },
    settle,
    // the page went off screen / came back: bank the time so far, then count at the away rate until it is back
    pause() { settle(); away = true; },
    resume() { settle(); away = false; },
  };

  if (typeof document === 'undefined') { if (typeof module !== 'undefined') module.exports = R.Income; return; }

  // ---------- hub vault panel ----------
  const tr = (f, e, v) => (R.I18n ? R.I18n.tr(f, e, v) : e);
  let el = null, shown = -1;
  function mount() {
    const hub = document.getElementById('hub');
    if (!hub || el) return;
    el = document.createElement('section');
    el.className = 'hub-vault';
    el.innerHTML = `<div class="hv-head"><span class="hv-k"></span><span class="hv-note"></span></div>
      <div class="hv-tile"><div class="hv-amt"><i class="coin"></i><b>0</b><span class="hv-rate"></span></div><button type="button" class="hv-go"></button>
      <div class="hv-bar"><i></i></div></div>`;
    hub.appendChild(el);
    el.querySelector('.hv-go').addEventListener('click', () => {
      const n = R.Income.collect();
      if (!n) return;
      const ctx = R.UI && R.UI.ctx;
      try { if (ctx && ctx.audio) { ctx.audio.init(); ctx.audio.play('coin'); } } catch (e) { /* ignore */ }
      el.classList.remove('hv-paid'); void el.offsetWidth; el.classList.add('hv-paid');
      const pop = document.createElement('span'); pop.className = 'hv-pop'; pop.textContent = '+' + n.toLocaleString(R.I18n && R.I18n.lang === 'fr' ? 'fr-FR' : 'en-GB');
      el.appendChild(pop); setTimeout(() => pop.remove(), 1100);
      shown = -1; draw();
    });
    draw();
  }
  function draw() {
    if (!el || !R.Save) return;
    const r = held == null ? rate() : held, p = R.Income.pending, cap = R.Income.cap, n = Math.floor(p);
    const lang = R.I18n && R.I18n.lang === 'fr' ? 'fr-FR' : 'en-GB';
    el.querySelector('.hv-k').textContent = tr('Revenus du club', 'Club income');
    el.querySelector('.hv-rate').textContent = '+' + fmtRate(r) + tr(' /s', ' /s');
    if (n !== shown) { el.querySelector('.hv-amt b').textContent = n.toLocaleString(lang); shown = n; }
    const full = cap > 0 && p >= cap - 0.5;
    el.querySelector('.hv-bar i').style.transform = `scaleX(${cap > 0 ? Math.min(1, p / cap) : 0})`;
    el.classList.toggle('hv-full', full);
    el.querySelector('.hv-note').textContent = r <= 0 ? tr('Ouvre des packs : chaque carte rapporte', 'Open packs: every card earns')
      : full ? tr('Coffre plein', 'Vault full')
        : tr('Plein dans {t}', 'Full in {t}', { t: dur((cap - p) / r) });
    const go = el.querySelector('.hv-go');
    go.textContent = tr('ENCAISSER', 'COLLECT');
    go.disabled = n < 1;
  }
  function dur(s) {
    if (s < 60) return Math.ceil(s) + ' s';
    if (s < 3600) return Math.ceil(s / 60) + ' min';
    const mins = Math.ceil(s / 60), h = Math.floor(mins / 60), m = mins % 60;
    return h + ' h' + (m ? ' ' + String(m).padStart(2, '0') : '');
  }

  // quiet save of the vault (no Save.onChange round, the hub need not redraw for it)
  // only the income field is written back, so a save changed elsewhere (another tab) is never overwritten
  const persist = () => {
    try {
      const k = 'rugby7.save.v1', cur = JSON.parse(localStorage.getItem(k) || 'null');
      if (!cur || typeof cur !== 'object') return;
      cur.income = R.Save.data.income; localStorage.setItem(k, JSON.stringify(cur));
    } catch (e) { /* ignore */ }
  };
  function boot() {
    if (!R.Save) return;
    settle();   // time since the last visit is a gap: it earns at the away rate
    if (document.hidden) R.Income.pause();
    persist();
    mount();
    // the owned set or card levels change the rate: bank what was earned at the old rate first
    let last = R.Save.owned().length + ':' + JSON.stringify(R.Save.data.cardLv || {}) + JSON.stringify(R.Save.data.stadium || {});
    R.Save.onChange(() => {
      const k = R.Save.owned().length + ':' + JSON.stringify(R.Save.data.cardLv || {}) + JSON.stringify(R.Save.data.stadium || {});
      if (k !== last) { last = k; settle(); }
      draw();
    });
    if (R.I18n && R.I18n.onChange) R.I18n.onChange(() => { shown = -1; draw(); });
    setInterval(() => { if (!document.hidden) draw(); }, 250);
    // keep the stored timestamp fresh so a reload never double counts
    setInterval(() => { settle(); persist(); }, 15000);
    addEventListener('pagehide', () => { R.Income.pause(); persist(); });
    addEventListener('pageshow', () => { if (!document.hidden) { R.Income.resume(); persist(); shown = -1; draw(); } });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) R.Income.pause(); else { R.Income.resume(); shown = -1; draw(); }
      persist();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})(typeof window !== 'undefined' ? window : globalThis);
