// Set-piece & drop-goal HUD: a small DOM layer over either renderer (2D or 3D), driven from main.js each frame.
//  - lineout call (your throw): pick a jumper (J front / SPACE middle / K back) while the timing bar sweeps;
//    the ends of the bar are a crooked throw (not straight -> scrum to them)
//  - lineout read (their throw): guess which jumper to contest
//  - scrum feed (your put-in): SPACE on the gold as the packs settle — early is telegraphed, dawdling
//    fades the strike and it goes in on its own (restart.sc)
//  - drop goal: the power bar with the window that splits the posts, plus a "drop goal in range" chip
// Reads Game state only. Buttons are tappable (touch screens): they call opts.press(code) like a key press.
(function (root) {
  'use strict';
  const R = (root.Rugby = root.Rugby || {});
  const CSS = `
  #setHud { position: fixed; left: 50%; bottom: 96px; transform: translateX(-50%); z-index: 6; pointer-events: none;
    font-family: Inter, system-ui, sans-serif; color: #F4EFE6; text-align: center; width: min(460px, calc(100vw - 32px)); }
  #setHud.hidden { display: none; }
  #setHud.top { bottom: auto; top: 84px; }
  #setHud .sh-box { background: rgba(10,14,26,.9); border: 1px solid rgba(232,182,76,.35); border-radius: 12px; padding: 10px 14px 12px;
    box-shadow: 0 10px 30px rgba(0,0,0,.35); }
  #setHud .sh-k { font: 800 11px/1.2 Inter, sans-serif; letter-spacing: .14em; text-transform: uppercase; color: #E8B64C; }
  #setHud .sh-t { font: 400 22px/1.15 'Bebas Neue', 'Unbounded', Impact, sans-serif; letter-spacing: .04em; margin: 2px 0 8px; }
  #setHud .sh-bar { position: relative; height: 16px; border-radius: 8px; background: #1b2438; overflow: hidden; margin: 0 2px 9px; }
  #setHud .sh-bar .z { position: absolute; top: 0; bottom: 0; }
  #setHud .sh-bar .bad { background: rgba(229,72,77,.75); }
  #setHud .sh-bar .ok { background: linear-gradient(90deg, #B8862A, #F5D58A, #B8862A); }
  #setHud .sh-bar .fade { background: linear-gradient(90deg, rgba(184,134,42,.8), rgba(184,134,42,0)); }
  #setHud .sh-bar .m { position: absolute; top: -3px; bottom: -3px; width: 5px; margin-left: -2.5px; background: #F4EFE6; border-radius: 2px; box-shadow: 0 0 6px rgba(244,239,230,.8); }
  #setHud .sh-bar .tick { position: absolute; top: 0; bottom: 0; width: 1px; background: rgba(244,239,230,.25); }
  #setHud .sh-opts { display: flex; gap: 8px; justify-content: center; }
  #setHud .sh-opts button { pointer-events: auto; flex: 1; min-width: 0; border: 1px solid rgba(244,239,230,.18); background: #111A2E; color: #F4EFE6;
    border-radius: 9px; padding: 7px 4px 6px; font: 700 12px Inter, sans-serif; cursor: pointer; touch-action: none; }
  #setHud .sh-opts button kbd { display: inline-block; min-width: 22px; padding: 1px 5px; margin-right: 5px; border-radius: 5px; background: #F4EFE6; color: #0A0E1A; font: 800 11px Inter, sans-serif; }
  #setHud .sh-opts button.on { background: #3B6CFF; border-color: #3B6CFF; }
  #setHud .sh-note { font: 600 12px Inter, sans-serif; color: #b9c4d8; margin-top: 7px; }
  #setHud .sh-chip { display: inline-flex; align-items: center; gap: 7px; background: rgba(10,14,26,.82); border: 1px solid rgba(232,182,76,.4);
    border-radius: 999px; padding: 5px 12px 5px 6px; font: 700 12px Inter, sans-serif; }
  #setHud .sh-chip kbd { background: #E8B64C; color: #0A0E1A; border-radius: 999px; padding: 2px 8px; font: 800 11px Inter, sans-serif; }
  @media (pointer: coarse) { #setHud { bottom: 190px; } }
  @media (max-width: 600px) { #setHud .sh-t { font-size: 19px; } }
  @media (max-height: 560px) { #setHud { bottom: 10px; } #setHud .sh-note { display: none; } #setHud .sh-t { font-size: 17px; margin-bottom: 5px; } #setHud .sh-box { padding: 7px 10px 9px; } }
  @media (max-height: 560px) and (pointer: coarse) { #setHud { bottom: 10px; left: 50%; width: min(360px, calc(100vw - 340px)); } }
  `;
  let el = null, opts = {}, lastKey = '';
  function ensure() {
    if (el) return el;
    if (typeof document === 'undefined') return null;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    el = document.createElement('div'); el.id = 'setHud'; el.className = 'hidden';
    document.body.appendChild(el);
    el.addEventListener('pointerdown', (e) => {
      const b = e.target.closest('button[data-k]');
      if (!b) return;
      e.preventDefault(); e.stopPropagation();
      if (opts.press) opts.press(b.dataset.k);
    });
    return el;
  }
  const hide = () => { if (el && !el.classList.contains('hidden')) { el.classList.add('hidden'); lastKey = ''; } };
  const tr = (f, e, v) => (R.I18n ? R.I18n.tr(f, e, v) : e);
  const pct = (v) => `${(Math.max(0, Math.min(1, v)) * 100).toFixed(1)}%`;

  // the three jumpers as buttons (keyboard / pad / touch labels)
  function options(pad, touch, sel) {
    const keys = pad ? ['LB', 'A', 'RB'] : ['J', tr('ESPACE', 'SPACE'), 'K'];
    return `<div class="sh-opts">${[tr('Devant', 'Front'), tr('Milieu', 'Middle'), tr('Fond', 'Back')].map((n, i) => `<button data-k="${['KeyJ', 'Space', 'KeyK'][i]}" class="${sel === i ? 'on' : ''}">${touch ? '' : `<kbd>${keys[i]}</kbd>`}${n}</button>`).join('')}</div>`;
  }

  function update(g, o = {}) {
    if (!g || g.autopilot || o.hidden) { hide(); return; }
    const box = ensure(); if (!box) return;
    const pad = !!o.pad, touch = !!o.touch, me = o.me || 0;   // me: the side this screen plays (online guest = 1)
    let html = '', key = '', mk = -1, zone = null;
    const r = g.restart, lo = g.state === 'restart' && r && r.kind === 'LINEOUT' ? r.lo : null;
    const sc = g.state === 'restart' && r && r.kind === 'SCRUM' && r.sc && r.sc.human && r.team === me && r.sc.phase === 'feed' ? r.sc : null;
    if (lo && lo.phase === 'call' && lo.humanAtt && r.team === me) {
      // throw: marker on a bar whose ends (|m| > 0.88) are crooked
      key = 'lo-att' + pad + touch;
      const m = (lo.marker + 1) / 2;
      mk = m;
      html = `<div class="sh-box"><div class="sh-k">${touch ? tr('Ta touche · touche dans l’or', 'Your lineout · tap on the gold') : tr('Ta touche · appuie dans l’or', 'Your lineout · press on the gold')}</div>
        <div class="sh-t">${tr('ANNONCE LE LANCER', 'CALL THE THROW')}</div>
        <div class="sh-bar"><i class="z bad" style="left:0;width:6%"></i><i class="z ok" style="left:30%;width:40%"></i><i class="z bad" style="left:94%;width:6%"></i><i class="m" style="left:${pct(m)}"></i></div>
        ${options(pad, touch, -1)}
        <div class="sh-note">${tr('Centre = lancer parfait · extrémités = pas droit (mêlée pour eux)', 'Centre = perfect throw · ends = not straight (scrum to them)')}</div></div>`;
    } else if (lo && lo.phase === 'call' && lo.humanDef && r.team !== me) {
      key = 'lo-def' + lo.read + pad + touch;
      html = `<div class="sh-box"><div class="sh-k">${tr('Leur touche', 'Their lineout')}</div><div class="sh-t">${tr('LIS LE LANCER · CONTESTE UN SAUTEUR', 'READ THE THROW · CONTEST A JUMPER')}</div>
        ${options(pad, touch, lo.read)}
        <div class="sh-note">${lo.read >= 0 ? tr('Ton pack saute {w}', 'Your pack goes up at the {w}', { w: tr(['devant', 'au milieu', 'au fond'][lo.read], ['front', 'middle', 'back'][lo.read]) }) : tr('Devine juste et ton sauteur dispute le ballon', 'Guess right and your jumper competes for the ball')}</div></div>`;
    } else if (sc) {
      // your put-in: the feed window as the packs settle — early is telegraphed, the strike fades
      // if the half-back dawdles, and it goes in on its own at 3.2 s (marker = time across the bar)
      const T = 3.2, E = 0.18 / T, S = 0.95 / T;
      const m = Math.min(1, sc.t / T);
      key = 'sc-feed' + pad + touch; mk = m;
      html = `<div class="sh-box"><div class="sh-k">${touch ? tr('Ta mêlée · touche dans l’or', 'Your scrum · tap on the gold') : tr('Ta mêlée · appuie sur {k} dans l’or', 'Your scrum · press {k} on the gold', { k: pad ? 'A' : tr('ESPACE', 'SPACE') })}</div>
        <div class="sh-t">${tr('DOSE L’INTRODUCTION', 'TIME THE FEED')}</div>
        <div class="sh-bar"><i class="z bad" style="left:0;width:${pct(E)}"></i><i class="z ok" style="left:${pct(E)};width:${pct(S - E)}"></i><i class="z fade" style="left:${pct(S)};width:${pct(1 - S)}"></i><i class="m" style="left:${pct(m)}"></i></div>
        <div class="sh-note">${tr('Packs stabilisés = talonnage propre · trop tôt ou trop tard, ça se voit', 'Packs settled = clean strike · early or late telegraphs it')}</div></div>`;
    } else if (g.state === 'play' && g.controlled && g.ball.carrier === g.controlled && g.dropOdds) {
      const h = g.controlled;
      const od = g.dropOdds(h);
      if (h.dropCharge > 0) {
        // power bar: 0 .. dropMax; the gold window is what splits the posts from here
        const max = (R.TUNE && R.TUNE.dropMax) || 1.12;
        const lo2 = (od.center - od.half) / max, hi = (od.center + od.half) / max;
        key = 'drop' + Math.round(od.range) + (od.pressure > 0.6);
        mk = h.dropCharge / max; zone = [lo2, hi - lo2];
        html = `<div class="sh-box"><div class="sh-k">${tr('Drop', 'Drop goal')} · ${Math.round(od.range)} m${od.pressure > 0.6 ? tr(' · sous pression', ' · under pressure') : ''}</div>
          <div class="sh-t">${tr('RELÂCHE DANS L’OR', 'LET GO IN THE GOLD')}</div>
          <div class="sh-bar"><i class="z ok" style="left:${pct(lo2)};width:${pct(hi - lo2)}"></i><i class="tick" style="left:${pct(1 / max)}"></i><i class="m" style="left:${pct(h.dropCharge / max)}"></i></div>
          <div class="sh-note">${tr('Trop tôt : court · trop tard : à côté', 'Too early: short · too late: hooked wide')}</div></div>`;
      } else if (od.inRange && od.range <= 40 && od.half >= 0.03 && !h.held) {
        key = 'chip' + Math.round(od.range);
        html = `<span class="sh-chip"><kbd>${touch ? 'DROP' : pad ? tr('maintenir LT', 'hold LT') : tr('maintenir H', 'hold H')}</kbd>${tr('Drop', 'Drop goal')} · ${Math.round(od.range)} m</span>`;
      }
    }
    if (!html) { hide(); return; }
    if (key !== lastKey) { box.innerHTML = html; lastKey = key; }
    else {
      // same panel: only the moving parts change (keeps the buttons under the finger)
      const m = mk >= 0 && box.querySelector('.sh-bar .m');
      if (m) m.style.left = pct(mk);
      const z = zone && box.querySelector('.sh-bar .ok');
      if (z) { z.style.left = pct(zone[0]); z.style.width = pct(zone[1]); }
    }
    // a lineout on the near touchline (bottom of the broadcast view) gets the panel at the top, out of its way
    box.classList.toggle('top', !!lo && !o.rotated && r.y > 35);
    box.classList.remove('hidden');
  }

  R.SetHUD = { init(o) { opts = o || {}; }, update, hide };
})(globalThis);
