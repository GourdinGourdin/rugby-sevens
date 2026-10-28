// "3ème mi-temps" menu screen (#pint): the selected challenger (3D portrait, quote, drinks, reward, DÉFIER),
// a "Changer" overlay with the ladder of regulars and the difficulty toggle, and the two-player duel. DOM only; the game itself is
// src/pint3d.js, started through main.js startPint(mode, level, { opponent, format }).
(function (root) {
  'use strict';
  const R = root.Rugby;
  if (!R || !R.UI || !R.PINT) return;
  const P = R.PINT;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const LEVELS = ['easy', 'normal', 'hard'];
  const tr = (f, e, v) => R.I18n.tr(f, e, v);
  const DUO = [
    { get name() { return tr('Joueur 1', 'Player 1'); }, get key() { return tr('ESPACE', 'SPACE'); }, get touch() { return tr('moitié gauche', 'left half'); }, look: { skin: '#e2ae8a', hair: '#24170f', style: 'short', beard: 'stubble', heavy: 0.25, iris: '#4f78a8', face: 0.3 },
      kit: { main: '#3B6CFF', hoop: '#F4EFE6', pattern: 'band' }, num: 7 },
    { get name() { return tr('Joueur 2', 'Player 2'); }, get key() { return tr('ENTRÉE', 'ENTER'); }, get touch() { return tr('moitié droite', 'right half'); }, look: { skin: '#c99872', hair: '#3a2416', style: 'buzz', beard: 'full', heavy: 0.6, iris: '#5b3a20', face: 0.6 },
      kit: { main: '#E5484D', hoop: '#0A0E1A', pattern: 'hoops' }, num: 8 },
  ];

  let ctx = null;
  const st = { mode: 'ladder', sel: -1, level: 'normal', format: '', duoFormat: 'classique' };
  const prog = () => P.loadProg(R.Save.data.pint);
  function loadPrefs() {
    const p = R.Save.data.pintPrefs || {};
    if (LEVELS.includes(p.level)) st.level = p.level;
    if (p.mode === 'duo' || p.mode === 'ladder') st.mode = p.mode;
    if (P.FORMATS[p.duoFormat]) st.duoFormat = p.duoFormat;
  }
  const savePrefs = () => R.Save.set('pintPrefs', { level: st.level, mode: st.mode, duoFormat: st.duoFormat });

  // ---------------------------------------------------------------- drink glyphs (inline SVG)
  const BEER = 'url(#pubBeer)';
  function glass(kind, w) {
    const foam = '#F4EFE6';
    const g = {
      demi: '<path d="M14 14h20l-2.5 30a3 3 0 0 1-3 2.7h-9a3 3 0 0 1-3-2.7Z" fill="BEER"/><path d="M13 9h22l-.6 6H13.6Z" fill="FOAM"/><path d="M13 9h22l-3 37.5a3 3 0 0 1-3 2.5H19a3 3 0 0 1-3-2.5Z" fill="none" stroke="#F4EFE6" stroke-opacity=".75" stroke-width="1.6"/>',
      pinte: '<path d="M13.5 12h21l-2.2 32.5a3 3 0 0 1-3 2.8h-10.6a3 3 0 0 1-3-2.8Z" fill="BEER"/><path d="M12 4h24l-.5 8.5H12.5Z" fill="FOAM"/><path d="M12 4h24l-.9 8 .9 5-2.6 28a3 3 0 0 1-3 2.8H17.6a3 3 0 0 1-3-2.8L12 17l.9-5Z" fill="none" stroke="#F4EFE6" stroke-opacity=".75" stroke-width="1.6"/>',
      girafe: '<rect x="18" y="8" width="12" height="36" rx="3" fill="BEER"/><rect x="18" y="4" width="12" height="5" rx="2" fill="FOAM"/><rect x="18" y="3" width="12" height="42" rx="3" fill="none" stroke="#F4EFE6" stroke-opacity=".75" stroke-width="1.6"/><path d="M30 12h6v10h-6M33 22v4" fill="none" stroke="#E8B64C" stroke-width="2"/><path d="M13 45h22l-2 3H15Z" fill="#B8862A"/>',
      shots: '<g fill="none" stroke="#F4EFE6" stroke-opacity=".75" stroke-width="1.5"><path d="M4 22h11l-1.4 21H5.4Z"/><path d="M18.5 16h11l-1.4 27h-8.2Z"/><path d="M33 22h11l-1.4 21h-8.2Z"/></g><path d="M5 27h9l-1 15H6Z" fill="#C2401E"/><path d="M19.5 21h9l-1 21h-7Z" fill="#C2401E"/><path d="M34 27h9l-1 15h-7Z" fill="#C2401E"/>',
    }[kind] || '';
    return `<svg class="pub-glass" viewBox="0 0 48 50" width="${w || 30}" height="${Math.round((w || 30) * 50 / 48)}" aria-hidden="true">${g.replace(/BEER/g, BEER).replace(/FOAM/g, foam)}</svg>`;
  }
  const DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><linearGradient id="pubBeer" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F5C25A"/><stop offset=".6" stop-color="#D9861A"/><stop offset="1" stop-color="#A85E0C"/></linearGradient></defs></svg>`;

  // ---------------------------------------------------------------- 3D portraits (lazy, one per frame)
  const want = new Map(), urls = new Map(); // key -> options, key -> rendered url
  let pumping = false, tries = 0;
  function heroOpts(o) {
    return { pose: 'Idle_Loop', t: o.t || 0.4, yaw: o.yaw == null ? -0.28 : o.yaw, name: o.name, nat: 'FRA', pos: 'FL', w: 900, h: 1500, zoom: 1.0, bg: false,
      look: Object.assign({ african: 0, asian: 0 }, o.look), smile: o.smile || 0.35, num: o.num, crest: o.crest || 'XV', pattern: o.kit.pattern || 'band',
      kit: { main: o.kit.main, stripe: o.kit.hoop, shorts: '#1b2238', socks: o.kit.main } };
  }
  function portrait(key, o) {
    if (urls.has(key)) return `<img class="pub-pic ready" src="${urls.get(key)}" alt="">`;
    want.set(key, heroOpts(o));
    return `<img class="pub-pic" data-pub-pic="${esc(key)}" alt="">`;
  }
  function pump() {
    if (pumping) return;
    const imgs = Array.from(document.querySelectorAll('#pint img[data-pub-pic]:not(.ready)'));
    if (!imgs.length) return;
    if (!R.Portraits || !R.Portraits.hero || !R.Portraits.supported()) return;
    if (!R.Athlete.isReady()) { if (tries++ < 60) setTimeout(pump, 400); return; }
    tries = 0;
    pumping = true;
    const next = () => {
      const img = document.querySelector('#pint img[data-pub-pic]:not(.ready):not(.busy)');
      if (!img || $('pint').classList.contains('hidden')) { pumping = false; return; }
      const o = want.get(img.dataset.pubPic);
      let url = null;
      try { url = o ? R.Portraits.hero(o) : null; } catch (e) { url = null; }
      if (url) urls.set(img.dataset.pubPic, url);
      for (const im of document.querySelectorAll(`#pint img[data-pub-pic="${img.dataset.pubPic}"]`)) {
        if (url) { im.onload = () => im.classList.add('ready'); im.src = url; im.classList.add('busy'); } else im.classList.add('ready', 'none');
      }
      setTimeout(next, 16);
    };
    setTimeout(next, 30);
  }

  // ---------------------------------------------------------------- screen
  // One screen, no scroll at 1440x900: compact header (title, progress, 1P/2P switch), the selected challenger
  // (big portrait, name, nickname, quote, the round's glasses, reward, DÉFIER) and a "Changer" picker overlay
  // that holds the ladder of regulars and the small difficulty toggle (default Normal).
  let picker = false;
  function onlyOn(btn, sel) { for (const b of document.querySelectorAll('#pint ' + sel)) b.classList.toggle('on', b === btn); }
  function render() {
    loadPrefs();
    const pr = prog();
    if (st.sel < 0 || !P.isUnlocked(pr, st.sel)) st.sel = P.currentIdx(pr);
    const body = $('pubBody');
    if (!body) return;
    const nBeaten = P.REGULARS.filter((r) => P.isBeaten(pr, r.id)).length;
    body.classList.toggle('pub-calm', body.dataset.mode === st.mode && !!body.firstChild); // re-render in place: no entrance animation
    body.dataset.mode = st.mode;
    body.innerHTML = `${DEFS}
      <div class="pub-bar">
        <div class="pub-bar-t">
          <div class="pub-prog"><span>${tr('Le comptoir', 'The bar')}</span><div class="pub-track">${P.REGULARS.map((r) => `<i class="${P.isBeaten(pr, r.id) ? 'on' : ''}"></i>`).join('')}</div><b>${nBeaten}<small>/${P.REGULARS.length}</small></b></div></div>
        <div class="pub-tabs" role="tablist">
          <button class="${st.mode === 'ladder' ? 'on' : ''}" data-pub-mode="ladder" role="tab">${tr('1 joueur', '1 player')}</button>
          <button class="${st.mode === 'duo' ? 'on' : ''}" data-pub-mode="duo" role="tab">${tr('2 joueurs', '2 players')}</button>
        </div>
      </div>
      ${st.mode === 'duo' ? duoHTML() : detailHTML(pr)}
      ${picker && st.mode === 'ladder' ? pickerHTML(pr) : ''}`;
    pump();
  }

  function pickerHTML(pr) {
    const cur = P.currentIdx(pr);
    const cards = P.REGULARS.map((r, i) => {
      const un = P.isUnlocked(pr, i), beat = P.isBeaten(pr, r.id);
      const cls = ['pub-reg', r.boss ? 'boss' : '', i === st.sel ? 'sel' : '', un ? '' : 'locked', beat ? 'beaten' : '', i === cur && !beat ? 'cur' : ''].join(' ');
      return `<button class="${cls}" data-pub-reg="${i}" style="--rc:${r.kit.main};--rh:${r.kit.hoop}" ${un ? '' : 'aria-disabled="true"'} aria-label="${esc(r.name)}">
        <span class="pr-art">${portrait(r.id, Object.assign({ yaw: i % 2 ? -0.42 : 0.12, t: 0.2 + i * 0.37 }, r))}<span class="pr-fade"></span>
          ${un ? '' : `<span class="pr-lock"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M7 10V7a5 5 0 0 1 10 0v3" fill="none" stroke="currentColor" stroke-width="2.2"/><rect x="4.5" y="10" width="15" height="11" rx="2.5" fill="currentColor"/></svg></span>`}
          ${beat ? `<span class="pr-stamp">${tr('Battu', 'Beaten')}</span>` : i === cur ? `<span class="pr-next">${r.boss ? tr('Le boss', 'The boss') : tr('À défier', 'Up next')}</span>` : ''}
          <span class="pr-rank">${r.boss ? '★' : i + 1}</span></span>
        <span class="pr-info"><span class="pr-name">${esc(r.name)}</span><span class="pr-nick">${esc(r.nick)}</span></span>
      </button>`;
    }).join('');
    return `<div class="pub-pick" data-pub-close>
      <div class="pub-pick-in" role="dialog" aria-label="${tr('Choisir un adversaire', 'Choose an opponent')}">
        <div class="pub-pick-head"><div><div class="pub-kick">${tr('Les habitués du comptoir', 'The regulars at the bar')}</div><h2>${tr('Choisis ton adversaire', 'Choose your opponent')}</h2></div>
          <div class="pub-lvl" title="${tr('Niveau', 'Level')}">${LEVELS.map((l) => `<button class="${st.level === l ? 'on' : ''}" data-pub-level="${l}">${P.LEVEL_FR[l]}</button>`).join('')}</div>
          <button class="pub-x" data-pub-close aria-label="${tr('Fermer', 'Close')}">✕</button></div>
        <div class="pub-ladder" role="list">${cards}</div>
      </div></div>`;
  }

  function detailHTML(pr) {
    const i = st.sel, r = P.REGULARS[i], beat = P.isBeaten(pr, r.id);
    const fmt = st.format && P.FORMATS[st.format] && beat ? P.FORMATS[st.format] : null;
    const drinks = fmt ? fmt.drinks : r.format;
    const rew = P.rewardFor(r, st.level, !beat);
    const formats = [['', tr('Sa tournée', 'His round')]].concat(Object.keys(P.FORMATS).map((k) => [k, P.FORMATS[k].name]));
    return `<div class="pub-detail" style="--rc:${r.kit.main};--rh:${r.kit.hoop}">
      <div class="pd-art">${portrait(r.id + ':big', Object.assign({ yaw: -0.2, t: 1.1, smile: 0.5 }, r))}
        <span class="pd-rank">${r.boss ? tr('★ Le boss', '★ The boss') : tr('Habitué n°', 'Regular no. ') + (i + 1)}</span></div>
      <div class="pd-copy">
        <div class="pd-top"><div class="pub-kick">${'★'.repeat(r.stars)}<i>${'★'.repeat(5 - r.stars)}</i>${st.level !== 'normal' ? ` · ${P.LEVEL_FR[st.level]}` : ''}</div>
          <button class="pd-change" data-pub-pick>${tr('Changer', 'Change')} <kbd>C</kbd></button></div>
        <h2 class="pd-name">${esc(r.name)}</h2>
        <div class="pd-nick">${esc(r.nick)}</div>
        <blockquote class="pd-quote">« ${esc(r.taunt)} »</blockquote>
        <div class="pd-lab">${tr('La tournée <small>au meilleur des 3 verres</small>', 'The round <small>best of 3 glasses</small>')}</div>
        <div class="pd-drinks">${drinks.map((d, k) => `<div class="pd-drink ${P.DRINKS[d].kind}">${glass(d, 34)}<div><small>${k === 2 ? tr('La belle', 'The decider') : tr('Verre ', 'Glass ') + (k + 1)}</small><b>${esc(P.DRINKS[d].name)}</b><span>${esc(P.DRINKS[d].vol)}</span></div></div>`).join('')}</div>
        ${beat ? `<div class="pd-formats">${formats.map(([k, n]) => `<button class="${(st.format || '') === k ? 'on' : ''}" data-pub-fmt="${k}">${esc(n)}</button>`).join('')}</div>` : ''}
        <div class="pd-foot">
          <div class="pd-rew"><i class="coin"></i><b>+${rew}</b><span>${beat ? tr('par victoire', 'per win') : tr('1re victoire ×2', 'first win ×2')}</span></div>
          <button class="pd-go" data-pub-go>${tr('Défier', 'Challenge')}<kbd>${tr('Entrée', 'Enter')}</kbd></button>
        </div>
      </div>
    </div>`;
  }

  function duoHTML() {
    const players = DUO.map((d, i) => `<div class="pub-duo-p p${i}" style="--rc:${d.kit.main};--rh:${d.kit.hoop}">
        <div class="pd-art">${portrait('duo' + i, Object.assign({ yaw: i ? -0.45 : 0.45, t: 0.8 + i }, d))}</div>
        <div class="pdp-copy"><small>${tr('J', 'P')}${i + 1}</small><b>${esc(d.name)}</b><kbd>${esc(d.key)}</kbd></div></div>`);
    const formats = Object.keys(P.FORMATS).map((k) => { const f = P.FORMATS[k];
      return `<button class="pub-fmt ${st.duoFormat === k ? 'on' : ''}" data-pub-duo="${k}"><span class="pf-glasses">${f.drinks.map((d) => glass(d, 22)).join('')}</span>
        <b>${esc(f.name)}</b></button>`; }).join('');
    return `<div class="pub-duo">
      <div class="pub-duo-vs">${players[0]}<div class="pub-vs">VS</div>${players[1]}</div>
      <div class="pub-duo-play">
        <div class="pd-lab">${tr('La tournée <small>au meilleur des 3 verres</small>', 'The round <small>best of 3 glasses</small>')}</div>
        <div class="pub-fmts">${formats}</div>
        <div class="pd-foot"><div class="pd-note">${tr('J1 <kbd>Espace</kbd> · J2 <kbd>Entrée</kbd>', 'P1 <kbd>Space</kbd> · P2 <kbd>Enter</kbd>')}</div>
          <button class="pd-go" data-pub-go>${tr('Trinquer', 'Cheers')}<kbd>${tr('Entrée', 'Enter')}</kbd></button></div>
      </div>
    </div>`;
  }

  // ---------------------------------------------------------------- actions
  function go() {
    const pr = prog();
    if (st.mode === 'duo') { ctx.startPint('duo', 'normal', { format: st.duoFormat }); return; }
    const r = P.REGULARS[st.sel];
    if (!P.isUnlocked(pr, st.sel)) { R.UI.toast(tr('Bats d’abord {n}', 'Beat {n} first', { n: P.REGULARS[st.sel - 1].name })); return; }
    ctx.startPint('cpu', st.level, { opponent: r.id, format: st.format && P.isBeaten(pr, r.id) ? st.format : undefined });
  }
  function select(i) {
    const pr = prog();
    i = Math.max(0, Math.min(P.REGULARS.length - 1, i));
    if (!P.isUnlocked(pr, i)) {
      R.UI.toast(tr('Verrouillé : bats d’abord {n}', 'Locked: beat {n} first', { n: P.REGULARS[i - 1].name }));
      const el = document.querySelector(`[data-pub-reg="${i}"]`);
      if (el) { el.classList.remove('nope'); void el.offsetWidth; el.classList.add('nope'); }
      return;
    }
    if (i !== st.sel) st.format = '';
    st.sel = i; picker = false; render();
  }
  function onClick(e) {
    const t = e.target.closest('[data-pub-reg],[data-pub-mode],[data-pub-level],[data-pub-fmt],[data-pub-duo],[data-pub-go],[data-pub-pick],[data-pub-close]');
    if (!t) return;
    if (t.hasAttribute('data-pub-close')) { if (t === e.target || t.classList.contains('pub-x')) { picker = false; render(); } return; }
    if (t.hasAttribute('data-pub-pick')) { picker = true; render(); return; }
    if (t.dataset.pubReg != null) select(+t.dataset.pubReg);
    else if (t.dataset.pubMode) { st.mode = t.dataset.pubMode; savePrefs(); render(); }
    // option toggles flip the highlight in place: a full re-render flashes the portraits like a page reload
    else if (t.dataset.pubLevel) { st.level = t.dataset.pubLevel; savePrefs(); onlyOn(t, '[data-pub-level]'); }
    else if (t.dataset.pubFmt != null) { st.format = t.dataset.pubFmt; render(); }
    else if (t.dataset.pubDuo) { st.duoFormat = t.dataset.pubDuo; savePrefs(); onlyOn(t, '[data-pub-duo]'); }
    else if (t.hasAttribute('data-pub-go')) go();
  }
  function onKey(e) {
    const scr = $('pint');
    if (!scr || scr.classList.contains('hidden') || !$('pintStage').classList.contains('hidden') || e.repeat) return;
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (picker && e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); picker = false; render(); return; }
    if (st.mode === 'ladder' && !picker && e.code === 'KeyC') { e.preventDefault(); picker = true; render(); return; }
    if (st.mode === 'ladder' && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) { e.preventDefault(); select(st.sel + (e.code === 'ArrowLeft' ? -1 : 1)); }
    else if (e.code === 'Enter' || e.code === 'NumpadEnter') { if (e.target && e.target.closest && e.target.closest('button') && !e.target.closest('[data-pub-go]')) return; e.preventDefault(); go(); }
  }

  R.UI.register('pint', {
    init(c) {
      ctx = c;
      $('pubBody').addEventListener('click', onClick);
      addEventListener('keydown', onKey);
      R.I18n.onChange(() => { if (R.UI.current === 'pint') render(); });
    },
    render() { st.sel = -1; st.format = ''; picker = false; render(); },
    // language switch: keep the selection
  });
  R.PintUI = { render, state: st };
})(globalThis);
