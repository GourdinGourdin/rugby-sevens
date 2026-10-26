// Welcome gift (a free Gold Pack on the first visit) and daily login rewards: a 7-day streak, day 7 is a free pack.
// Shown on the hub once the loading screen is gone. DOM only; credits and packs go through Save / UI.openPack.
(function (root) {
  'use strict';
  const R = root.Rugby;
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
    o.innerHTML = `<div class="panel dl-panel">${html}</div>`;
    document.body.appendChild(o);
    o.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) onClick(b.dataset.act, () => { o.classList.add('out'); setTimeout(() => o.remove(), 250); }); });
    return o;
  }

  function welcome() {
    const coin = '<i class="coin"></i>';
    modal(`<div class="dl-kicker">Welcome to SEVENS</div><h2>Your club starts here</h2>
      <p class="dl-lead">Every club needs players. Here's a free <b>Gold Pack</b> to sign your first five, plus ${coin}<b>${R.Save.credits}</b> credits to spend in the store.</p>
      <div class="dl-pack">${R.Packs.packArt(R.PACKS.find((p) => p.id === 'gold'))}</div>
      <button class="btn" data-act="open">Open my free pack</button>`, (act, close) => {
      if (act !== 'open') return;
      R.Save.set('welcomed', true);
      R.Save.set('daily', { last: today(), streak: 1 });
      close();
      setTimeout(() => R.UI.openPack('gold', true), 260);
    });
  }

  function daily() {
    const st = state();
    if (!st.due) return;
    const strip = DAYS.map((d, i) => {
      const n = i + 1, cls = n < st.streak ? 'done' : n === st.streak ? 'today' : '';
      return `<li class="${cls}"><span>Day ${n}</span><b>${d.pack ? '<i class="dl-mini pk-gold"></i>' : `<i class="coin"></i>${d.c}`}</b></li>`;
    }).join('');
    const prize = DAYS[st.streak - 1];
    modal(`<div class="dl-kicker">Daily reward · day ${st.streak} of 7</div><h2>${prize.pack ? 'A free Gold Pack' : `+${prize.c} credits`}</h2>
      <p class="dl-lead">Come back every day: the streak grows to a free Gold Pack on day 7. Miss a day and it starts again.</p>
      <ol class="dl-strip">${strip}</ol>
      <button class="btn" data-act="claim">${prize.pack ? 'Open my pack' : 'Claim'}</button>`, (act, close) => {
      if (act !== 'claim') return;
      R.Save.set('daily', { last: today(), streak: st.streak });
      close();
      if (prize.pack) setTimeout(() => R.UI.openPack(prize.pack, true), 260);
      else { R.Save.addCredits(prize.c); R.UI.bumpCredits(); R.UI.toast(`+${prize.c} credits`); }
    });
  }

  // called when the hub is first shown
  function check() {
    if (document.querySelector('.dl-ov, .po')) return;
    if (!R.Save.data.welcomed) welcome();
    else daily();
  }
  R.Daily = { check, state };
})(globalThis);
