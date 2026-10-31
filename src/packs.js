// Pack store art and the pack opening sequence: tear the pack, reveal each card (walkouts for 86+), then a recap.
// DOM only; ui.js handles buying (credits, saving the cards) and calls Rugby.Packs.open().
(function (root) {
  'use strict';
  const R = root.Rugby;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const reduced = () => root.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Web Animations helper: resolves when done (or immediately when cancelled)
  const anim = (el, frames, o) => { if (!el || !el.animate) return Promise.resolve(); const a = el.animate(frames, Object.assign({ fill: 'both', easing: 'cubic-bezier(.2,.8,.2,1)' }, o)); return a.finished.catch(() => {}); };

  // ---------- pack art ----------
  // A foil sachet drawn as one SVG (viewBox 200 x 300): crimped seals top and bottom, a metal body with a real texture
  // (hammered copper, brushed chrome, liquid gold, marble + black for icons), embossed lettering lit by SVG lighting filters,
  // then HTML layers on top for the moving specular sweep, glow and sparkles.
  const f1 = (v) => +v.toFixed(2);
  const OUTLINE = (() => {
    const p = [], n = 36, d = 2.6, x0 = 1, x1 = 199;
    for (let i = 0; i <= n; i++) p.push([x0 + (x1 - x0) * i / n, i % 2 ? d : 0]);
    p.push([x1, 20], [197, 23], [198.4, 90], [198.6, 150], [198.4, 210], [197, 277], [x1, 280]);
    for (let i = n; i >= 0; i--) p.push([x0 + (x1 - x0) * i / n, 300 - (i % 2 ? d : 0)]);
    p.push([x0, 280], [3, 277], [1.6, 210], [1.4, 150], [1.6, 90], [3, 23], [x0, 20]);
    return p;
  })();
  const PK_PATH = 'M' + OUTLINE.map(([x, y]) => `${f1(x)} ${f1(y)}`).join('L') + 'Z';
  if (typeof document !== 'undefined') document.documentElement.style.setProperty('--pk-shape', `polygon(${OUTLINE.map(([x, y]) => `${f1(x / 2)}% ${f1(y / 3)}%`).join(',')})`);

  const STAR = (x, y, r) => { let d = ''; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.42 : r; d += (i ? 'L' : 'M') + f1(x + Math.cos(a) * rr) + ' ' + f1(y + Math.sin(a) * rr); } return d + 'Z'; };
  const tr = (f, e, v) => R.I18n.tr(f, e, v);
  const FONT = `font-family="'Bebas Neue', Impact, 'Arial Narrow', sans-serif"`;
  // per tier: body gradient stops, emboss shadow colour, lettering gradient
  const METAL = {
    bronze: { body: [[0, '#d98f62'], [0.22, '#9c5531'], [0.45, '#c47a4c'], [0.62, '#7e3f1f'], [0.8, '#b56a3e'], [1, '#6a3216']], dark: '#2a0f03', txt: [[0, '#ffd8b8'], [0.45, '#e09868'], [0.55, '#b86a3c'], [1, '#e6a57a']] },
    silver: { body: [[0, '#fbfcfd'], [0.18, '#b4bcc7'], [0.36, '#f1f3f6'], [0.54, '#8d96a3'], [0.72, '#e6e9ee'], [0.88, '#a2aab6'], [1, '#eef1f4']], dark: '#262d3a', txt: [[0, '#ffffff'], [0.42, '#e3e7ed'], [0.52, '#8a94a3'], [0.62, '#6f7989'], [1, '#d8dde5']] },
    gold: { body: [[0, '#fff1b0'], [0.16, '#eebf3c'], [0.34, '#fde88e'], [0.52, '#c08516'], [0.7, '#f3cf5c'], [0.86, '#cf9524'], [1, '#fbe39a']], dark: '#4a2c00', txt: [[0, '#fffbe6'], [0.42, '#ffe680'], [0.52, '#c98d17'], [0.62, '#a8700c'], [1, '#f4cf62']] },
    icon: { body: [[0, '#ffffff'], [0.3, '#e8e8e6'], [0.55, '#fafaf8'], [0.8, '#d6d6d2'], [1, '#f4f4f1']], dark: '#000', txt: [[0, '#fff6d6'], [0.5, '#e8c45a'], [1, '#b8862a']] },
  };
  const stops = (a) => a.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('');
  let pkUid = 0;

  function packSVG(p) {
    const id = 'pk' + (++pkUid), t = p.id in METAL ? p.id : 'gold', M = METAL[t], u = (s) => `url(#${id}${s})`;
    const emboss = (k, dark, sc = 1) => `<filter id="${id}${k}" x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur in="SourceAlpha" stdDeviation="${1.1 * sc}" result="b"/>
        <feSpecularLighting in="b" surfaceScale="${2.6 * sc}" specularConstant=".75" specularExponent="18" lighting-color="#fff" result="s"><feDistantLight azimuth="235" elevation="42"/></feSpecularLighting>
        <feComposite in="s" in2="SourceAlpha" operator="in" result="s"/>
        <feOffset in="SourceAlpha" dx="${1 * sc}" dy="${1.5 * sc}" result="o"/><feGaussianBlur in="o" stdDeviation="${0.8 * sc}" result="o"/>
        <feFlood flood-color="${dark}" flood-opacity=".85"/><feComposite in2="o" operator="in" result="sh"/>
        <feOffset in="SourceAlpha" dx="${-0.6 * sc}" dy="${-0.8 * sc}" result="o2"/><feFlood flood-color="#fff" flood-opacity=".6"/><feComposite in2="o2" operator="in" result="hl"/>
        <feMerge><feMergeNode in="sh"/><feMergeNode in="hl"/><feMergeNode in="SourceGraphic"/><feMergeNode in="s"/></feMerge></filter>`;
    // body texture, generated (no image): an opaque grey relief map blended over the metal
    const TEX = {
      bronze: `<filter id="${id}t" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".075" numOctaves="2" seed="4" result="n"/>
          <feDiffuseLighting in="n" surfaceScale="3.6" diffuseConstant=".64" lighting-color="#fff"><feDistantLight azimuth="235" elevation="52"/></feDiffuseLighting></filter>`,
      silver: `<filter id="${id}t" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".003 .55" numOctaves="2" seed="2"/>
          <feColorMatrix values="0 0 0 0 .5  0 0 0 0 .5  0 0 0 0 .5  2.2 0 0 0 -.7"/></filter>`,
      gold: `<filter id="${id}t" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".011 .016" numOctaves="2" seed="9" result="n"/>
          <feSpecularLighting in="n" surfaceScale="9" specularConstant="1" specularExponent="26" lighting-color="#fff8dc"><feDistantLight azimuth="240" elevation="58"/></feSpecularLighting></filter>`,
      icon: `<filter id="${id}t" x="0" y="0" width="100%" height="100%"><feTurbulence type="turbulence" baseFrequency=".012 .028" numOctaves="5" seed="7"/>
          <feColorMatrix values="0 0 0 0 .42  0 0 0 0 .43  0 0 0 0 .46  -7 0 0 0 1.2"/></filter>`,
    };
    const texLayer = t === 'bronze' ? `<rect width="200" height="300" filter="${u('t')}" style="mix-blend-mode:overlay" opacity=".75"/>`
      : t === 'silver' ? `<g transform="rotate(-32 100 150)"><rect x="-120" y="-80" width="440" height="460" filter="${u('t')}" style="mix-blend-mode:overlay" opacity=".9"/></g>`
      : t === 'gold' ? `<rect width="200" height="300" filter="${u('t')}" style="mix-blend-mode:screen" opacity=".55"/>`
      : `<rect width="200" height="300" filter="${u('t')}" opacity=".9"/>`;
    const players = tr('{n} JOUEURS', '{n} PLAYERS', { n: p.cards });
    let art = '';
    if (t === 'bronze') {
      // aged copper: dark patina in the corners, scratches, rivets, an engraved frame, the shield crest with a ball and a star
      const shield = 'M100 72L142 85V124C142 153 123 170 100 181C77 170 58 153 58 124V85Z';
      art = `<rect width="200" height="300" fill="${u('pat')}"/>
        <g stroke="#ffe2c8" stroke-opacity=".28" stroke-width=".5" fill="none"><path d="M24 58l30 9M140 230l26-14M38 250l12 4M150 60l14-6M60 196l-9 18M168 150l-4 22"/></g>
        <g filter="${u('e')}" fill="none" stroke="${u('tx')}" stroke-width="2.2"><path d="M16 34H184V266H16Z" stroke-width="1.6"/></g>
        <g filter="${u('e')}" fill="${u('tx')}">${[[24, 42], [176, 42], [24, 258], [176, 258]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.2"/>`).join('')}</g>
        <g filter="${u('e2')}"><path d="${shield}" fill="${u('tx')}"/></g>
        <path d="${shield}" transform="translate(100 126) scale(.84) translate(-100 -126)" fill="none" stroke="${M.dark}" stroke-opacity=".45" stroke-width="1.4"/>
        <g filter="${u('e')}" transform="rotate(-30 100 120)"><ellipse cx="100" cy="120" rx="26" ry="15.5" fill="${u('ball')}"/>
          <path d="M76 120H124" stroke="#4a1d08" stroke-opacity=".55" stroke-width="1.1"/><path d="M90 116v8M95 116v8M100 116v8M105 116v8M110 116v8" stroke="#ffe0c4" stroke-width="1.4" stroke-linecap="round"/></g>
        <path d="${STAR(100, 160, 7.5)}" fill="${u('tx')}" filter="${u('e')}"/>
        <g ${FONT} text-anchor="middle" filter="${u('e2')}" fill="${u('tx')}"><text x="100" y="226" font-size="38" letter-spacing="2">BRONZE</text><text x="100" y="256" font-size="32" letter-spacing="3">PACK</text></g>`;
    } else if (t === 'silver' || t === 'gold') {
      // faceted chrome / gold: big diagonal light planes, a bevelled frame, huge embossed lettering
      const g = t === 'gold';
      art = `<g style="mix-blend-mode:screen"><path d="M0 70L200 -30V36L0 150Z" fill="${u('fa')}" opacity="${g ? 0.55 : 0.7}"/><path d="M0 238L200 128V156L0 266Z" fill="${u('fa')}" opacity=".45"/></g>
        <path d="M118 300L200 196V300Z" fill="#000" opacity=".1"/><path d="M0 0H70L0 60Z" fill="#fff" opacity=".18"/>
        <g filter="${u('e')}" fill="none" stroke="${u('tx')}" stroke-width="2"><path d="M26 32H174L186 44V256L174 268H26L14 256V44Z"/></g>
        <path d="M14 44L1 22M186 44L199 22M14 256L1 278M186 256L199 278" stroke="#fff" stroke-opacity=".55" stroke-width="1"/>
        <g ${FONT} text-anchor="middle" filter="${u('e2')}" fill="${u('tx')}"><text x="100" y="${g ? 150 : 146}" font-size="${g ? 70 : 60}" letter-spacing="2">${g ? 'GOLD' : 'SILVER'}</text><text x="100" y="${g ? 204 : 198}" font-size="${g ? 54 : 50}" letter-spacing="4">PACK</text></g>
        ${g ? `<g style="mix-blend-mode:screen" fill="none" stroke-linecap="round"><path d="M-6 236C40 214 70 238 112 196S168 120 214 108" stroke="#fff6c8" stroke-width="5" opacity=".55" filter="${u('bl')}"/><path d="M-6 236C40 214 70 238 112 196S168 120 214 108" stroke="#fff" stroke-width="1.1"/>
          <path d="M-8 96C30 78 54 104 92 70S150 30 210 40" stroke="#fff6c8" stroke-width="4" opacity=".45" filter="${u('bl')}"/><path d="M-8 96C30 78 54 104 92 70S150 30 210 40" stroke="#fff" stroke-width=".8" opacity=".9"/></g>` : ''}`;
    } else {
      // icon: marble frame, black centre, gold laurel wreath around a white shield, three stars, ICON PACK
      const leaves = []; const cx = 100, cy = 126, r = 46;
      for (let side = -1; side <= 1; side += 2) for (let i = 0; i < 9; i++) {
        const a = (90 + side * (14 + i * 17)) * Math.PI / 180, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r, rot = (a * 180 / Math.PI) + 90 + side * 28;
        leaves.push(`<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="3.4" ry="8" transform="rotate(${f1(rot)} ${f1(x)} ${f1(y)})"/>`);
        const x2 = cx + Math.cos(a) * (r - 9), y2 = cy + Math.sin(a) * (r - 9);
        if (i < 8) leaves.push(`<ellipse cx="${f1(x2)}" cy="${f1(y2)}" rx="2.6" ry="6.4" transform="rotate(${f1(rot - side * 48)} ${f1(x2)} ${f1(y2)})"/>`);
      }
      const shield = 'M100 98L125 105V128C125 145 114 154 100 160C86 154 75 145 75 128V105Z';
      art = `<rect x="18" y="32" width="164" height="236" rx="7" fill="${u('blk')}"/>
        <rect x="18" y="32" width="164" height="236" rx="7" fill="none" stroke="${u('tx')}" stroke-width="2.2" filter="${u('e')}"/>
        <rect x="24" y="38" width="152" height="224" rx="4" fill="none" stroke="#e8c45a" stroke-opacity=".55" stroke-width=".8"/>
        <circle cx="100" cy="126" r="70" fill="${u('halo')}"/>
        <g fill="${u('tx')}" filter="${u('e')}"><path d="M100 176c-8 0-16-3-22-8l2-2c6 5 13 7 20 7s14-2 20-7l2 2c-6 5-14 8-22 8z"/>${leaves.join('')}</g>
        <g fill="${u('tx')}" filter="${u('e')}"><path d="${STAR(80, 72, 5)}"/><path d="${STAR(100, 66, 6.5)}"/><path d="${STAR(120, 72, 5)}"/></g>
        <g filter="${u('e2')}"><path d="${shield}" fill="#f6f3ec" stroke="${u('tx')}" stroke-width="2.4"/></g>
        <text x="100" y="138" ${FONT} font-size="22" letter-spacing="1.5" text-anchor="middle" fill="#14110b">ICON</text>
        <g ${FONT} text-anchor="middle" filter="${u('e2')}" fill="${u('tx')}"><text x="100" y="232" font-size="36" letter-spacing="2.5">ICON PACK</text></g>`;
    }
    const engr = t === 'icon' ? '#e8c45a' : M.dark;
    return `<svg class="pk-svg" viewBox="0 0 200 300" preserveAspectRatio="none" aria-hidden="true"><defs>
      <clipPath id="${id}c"><path d="${PK_PATH}"/></clipPath>
      <linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1">${stops(M.body)}</linearGradient>
      <linearGradient id="${id}tx" x1="0" y1="0" x2="0" y2="1">${stops(M.txt)}</linearGradient>
      <linearGradient id="${id}fa" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
      <linearGradient id="${id}sd" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".45"/><stop offset=".12" stop-color="#000" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".12"/><stop offset=".88" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></linearGradient>
      <linearGradient id="${id}sv" x1="0" y1="0" x2="0" y2="1"><stop offset=".06" stop-color="#000" stop-opacity=".45"/><stop offset=".13" stop-color="#000" stop-opacity="0"/><stop offset=".87" stop-color="#000" stop-opacity="0"/><stop offset=".94" stop-color="#000" stop-opacity=".45"/></linearGradient>
      <radialGradient id="${id}pat" cx=".5" cy=".5" r=".75"><stop offset=".55" stop-color="#3b1a08" stop-opacity="0"/><stop offset="1" stop-color="#2a1205" stop-opacity=".65"/></radialGradient>
      <radialGradient id="${id}ball" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="#e8a479"/><stop offset=".6" stop-color="#9a5229"/><stop offset="1" stop-color="#5e2a10"/></radialGradient>
      <radialGradient id="${id}blk" cx=".5" cy=".42" r=".7"><stop offset="0" stop-color="#2a2a2c"/><stop offset=".6" stop-color="#0d0d0f"/><stop offset="1" stop-color="#030304"/></radialGradient>
      <radialGradient id="${id}halo" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffe7a0" stop-opacity=".22"/><stop offset="1" stop-color="#ffe7a0" stop-opacity="0"/></radialGradient>
      <pattern id="${id}rg" width="3.4" height="20" patternUnits="userSpaceOnUse"><rect width="1.5" height="20" fill="#000" opacity=".35"/><rect x="1.5" width="1.2" height="20" fill="#fff" opacity=".4"/></pattern>
      <filter id="${id}bl" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="2.2"/></filter>
      ${TEX[t]}${emboss('e', M.dark, 0.8)}${emboss('e2', M.dark, 1.2)}</defs>
      <g clip-path="${u('c')}">
        <rect width="200" height="300" fill="${u('g')}"/>${texLayer}
        <rect width="200" height="300" fill="${u('sd')}"/><rect width="200" height="300" fill="${u('sv')}"/>
        ${art}
        <g ${FONT} text-anchor="middle" font-size="11" letter-spacing="3.2" fill="${engr}" opacity=".75"><text x="100" y="${t === 'bronze' ? 31 : 29}" opacity="${t === 'icon' ? 1 : 0.7}">SEVENS</text><text x="100" y="276.5" font-size="8" letter-spacing="2.6" opacity="${t === 'icon' ? 1 : 0.7}">${players}</text></g>
        <g style="mix-blend-mode:overlay"><rect width="200" height="20" fill="${u('rg')}"/><rect y="280" width="200" height="20" fill="${u('rg')}"/></g>
        <path d="M0 20.5H200M0 279.5H200" stroke="#000" stroke-opacity=".35" stroke-width="1"/><path d="M0 21.6H200M0 278.4H200" stroke="#fff" stroke-opacity=".45" stroke-width=".8"/>
      </g></svg>`;
  }
  function packArt(p) {
    const sparks = p.id === 'gold' || p.id === 'icon' ? [[-6, 18, 1.1], [92, 10, 0.8], [104, 46, 1.2], [-8, 70, 0.9], [96, 88, 1], [30, -4, 0.7], [70, 102, 0.8]].map(([x, y, s], i) => `<i class="pk-spark" style="left:${x}%;top:${y}%;--s:${s};animation-delay:${(i * 0.53).toFixed(2)}s"></i>`).join('') : '';
    return `<div class="pk pk-${p.id}"><div class="pk-aura"></div>${packSVG(p)}<div class="pk-sheen"></div><div class="pk-spec"></div>${sparks}</div>`;
  }
  // store: one pack at a time, big, with its odds and the open button
  let storeIdx = 2;
  const ODDS = { bronze: ['Bronze', 'Bronze'], silver: ['Argent', 'Silver'], gold: ['Or', 'Gold'], icon: ['Légende', 'Icon'] };
  const ODDS_LABEL = new Proxy({}, { get: (o, k) => (ODDS[k] ? tr(ODDS[k][0], ODDS[k][1]) : k) });
  // phone fit (cards.css keeps the desktop layout; this compacts the shelf so the price, buy button
  // and pack nav are all above the fold at 390x844 — the shelf itself is the only place packs.js can style)
  const PS_PHONE_CSS = `<style>
@media (max-width: 860px) {
  .ps { gap: 12px; }
  .ps-stage { height: 300px; }
  .ps-pack { --ps-k: 1.05; }
  .ps-info { gap: 8px; }
  .ps-title { font-size: 30px; }
  .ps-blurb { font-size: 14px; }
  .ps-odds { margin-top: 2px; padding: 10px 14px; gap: 6px; }
  .ps-guar { font-size: 12px; }
  .ps-buy { margin-top: 2px; padding: 14px 18px; font-size: 15px; }
  .ps-price { font-size: 18px; }
  .ps-note { font-size: 12px; }
  .ps-thumb { padding: 6px 12px; font-size: 12px; }
  .ps-nav { width: 44px; height: 44px; margin-top: -22px; }
}</style>`;
  // store: all packs side by side on one row, each with its odds and its own open button
  const ROW_CSS = `<style>
.psr { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 22px; align-items: stretch; width: min(1320px, 100%); margin: 0 auto; }
.psr-col { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 18px 16px 18px; border-radius: 20px;
  background: linear-gradient(180deg, rgba(244, 239, 230, .05), rgba(10, 14, 26, .55)); border: 1px solid rgba(244, 239, 230, .1); }
.psr-col.pk-tone-gold, .psr-col.pk-tone-icon { border-color: rgba(232, 182, 76, .35); }
.psr-stage { height: 290px; display: grid; place-items: center; position: relative; width: 100%; }
.psr .ps-pack { --ps-k: .82; cursor: pointer; }
.psr-col:nth-child(2) .ps-pack { animation-delay: -1s; } .psr-col:nth-child(3) .ps-pack { animation-delay: -2s; } .psr-col:nth-child(4) .ps-pack { animation-delay: -3s; }
.psr-name { font: 900 21px/1 Unbounded, sans-serif; text-transform: uppercase; letter-spacing: -.02em; color: #F4EFE6; text-align: center; }
.psr-blurb { font: 500 13px/1.35 Inter, sans-serif; color: rgba(244, 239, 230, .6); text-align: center; min-height: 36px; margin: 0; }
.psr .ps-odds { width: 100%; margin: 0; padding: 10px 12px; gap: 5px; }
.psr .ps-guar { font-size: 11.5px; margin: 0; text-align: center; min-height: 15px; }
.psr .ps-buy { width: 100%; margin-top: auto; padding: 13px 14px; font-size: 15px; justify-content: center; }
</style>`;
  function shelfHTML(credits) {
    const col = (p) => {
      const can = credits >= p.price, odds = Object.entries(p.odds).filter(([, v]) => v > 0);
      return `<div class="psr-col pk-tone-${p.id}">
        <div class="psr-stage"><div class="ps-pack pk-item ${can ? '' : 'locked'}" data-buy="${p.id}" tabindex="0" role="button" aria-label="${esc(tr('Ouvrir {p} pour {c} crédits', 'Open {p} for {c} credits', { p: p.name, c: p.price }))}">${packArt(p)}</div></div>
        <div class="psr-name">${esc(p.name)}</div>
        <p class="psr-blurb">${esc(p.blurb)}</p>
        <ul class="ps-odds">${odds.map(([r, v]) => `<li class="o-${r}"><span>${ODDS_LABEL[r]}</span><i><u style="--v:${v}"></u></i><b>${Math.round(v * 100)}%</b></li>`).join('')}${p.guarantee === 'icon' ? `<li class="o-icon"><span>${ODDS_LABEL.icon}</span><i><u style="--v:1"></u></i><b>×1</b></li>` : ''}</ul>
        <p class="ps-guar">${p.guarantee ? (p.guarantee === 'icon' ? tr('Garanti : au moins une légende', 'Guaranteed: at least one icon') : tr('Garanti : au moins un {r} ou mieux', 'Guaranteed: at least one {r} or better', { r: ODDS_LABEL[p.guarantee].toLowerCase() })) : ''}</p>
        <button class="btn ps-buy" data-buy="${p.id}" ${can ? '' : 'data-poor="1"'}>${tr('Ouvrir', 'Open')} <span class="ps-price"><i class="coin"></i>${p.price}</span></button>
      </div>`;
    };
    return `${ROW_CSS}<div class="psr">${R.PACKS.map(col).join('')}</div>`;
  }
  // packs lean toward the cursor
  if (typeof document !== 'undefined') {
    document.addEventListener('pointermove', (e) => {
      const it = e.target.closest && e.target.closest('.pk-item, .po-pack');
      if (!it) return;
      const pk = it.querySelector('.pk'), r = pk.getBoundingClientRect();
      pk.style.setProperty('--prx', (((r.top + r.height / 2) - e.clientY) / r.height * 16).toFixed(1) + 'deg');
      pk.style.setProperty('--pry', ((e.clientX - (r.left + r.width / 2)) / r.width * 20).toFixed(1) + 'deg');
      pk.style.setProperty('--pmx', ((e.clientX - r.left) / r.width * 100).toFixed(0) + '%');
      pk.style.setProperty('--pmy', ((e.clientY - r.top) / r.height * 100).toFixed(0) + '%');
      it.classList.add('is-tilting');
    });
    document.addEventListener('pointerout', (e) => {
      const it = e.target.closest && e.target.closest('.pk-item, .po-pack');
      if (it && !it.contains(e.relatedTarget)) { it.classList.remove('is-tilting'); const pk = it.querySelector('.pk'); pk.style.setProperty('--prx', '0deg'); pk.style.setProperty('--pry', '0deg'); }
    });
  }

  // ---------- confetti (canvas) ----------
  function confetti(colors, n = 160) {
    if (reduced()) return;
    const cv = document.createElement('canvas'); cv.className = 'po-confetti'; document.body.appendChild(cv);
    const dpr = Math.min(2, devicePixelRatio || 1); cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
    const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
    const P = [];
    for (let i = 0; i < n; i++) {
      const fromLeft = i % 2 === 0;
      P.push({ x: fromLeft ? 0 : innerWidth, y: innerHeight * 0.7, vx: (fromLeft ? 1 : -1) * (6 + Math.random() * 9), vy: -12 - Math.random() * 10, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, w: 6 + Math.random() * 6, h: 10 + Math.random() * 8, c: colors[i % colors.length] });
    }
    let t0 = performance.now();
    (function tick(now) {
      const dt = Math.min(0.033, (now - t0) / 1000); t0 = now;
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      let alive = 0;
      for (const p of P) {
        p.vy += 22 * dt; p.vx *= 0.99; p.x += p.vx * dt * 30; p.y += p.vy * dt * 30; p.r += p.vr;
        if (p.y < innerHeight + 20) alive++;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.scale(1, Math.cos(p.r * 2)); ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
      }
      if (alive) requestAnimationFrame(tick); else cv.remove();
    })(t0);
  }

  // ---------- stadium light show (canvas, behind the walkout) ----------
  // One low-res 2D canvas, one rAF loop: a colour wash, volumetric floodlight beams that sweep or converge,
  // god rays around the card, drifting dust and spark bursts. Everything eases toward a target "mood"
  // (colours, energy, focus...), so the waves cross-fade instead of cutting. Only opacity-like work per frame.
  const hexRGB = (h) => { h = String(h || '#ffffff').replace('#', ''); if (h.length === 3) h = h.replace(/./g, '$&$&'); const n = parseInt(h.slice(0, 6), 16) || 0; return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  // additive light from a near-black colour is invisible: lift dark colours toward ivory (NZ black → silver)
  const lightOf = (hex) => { const c = hexRGB(hex), l = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255; if (l >= 0.32) return c; const k = 0.62 - l; return c.map((v, i) => Math.round(v + ([244, 239, 230][i] - v) * k)); };
  // A stadium floodlight head: lattice mast + brackets, a dark steel frame holding three banks (rows) of
  // metal-halide lamps (reflector cup, glass lens, hot core). CSS lights the banks one at a time (.on).
  let floodCache = '';
  function floodSVG() {
    if (floodCache) return floodCache;
    const COLS = 4, ROWS = 3, X0 = 30, Y0 = 18, DX = 33.3, DY = 27;
    let lamps = '';
    for (let r = 0; r < ROWS; r++) {
      lamps += `<g class="bk bk${r}">`;
      for (let c = 0; c < COLS; c++) {
        const x = X0 + c * DX, y = Y0 + r * DY;
        lamps += `<circle cx="${x}" cy="${y}" r="12.5" fill="url(#flCup)"/><circle cx="${x}" cy="${y}" r="9" fill="url(#flLens)"/><circle class="core" cx="${x}" cy="${y}" r="10" fill="url(#flHot)"/>`;
      }
      lamps += '</g>';
    }
    let lat = ''; // lattice mast: two legs, cross bracing fading down
    for (let y = 104; y < 176; y += 12) lat += `M66 ${y}L94 ${y + 12}M94 ${y}L66 ${y + 12}M66 ${y}H94`;
    floodCache = `<svg class="fl" viewBox="0 0 160 180" aria-hidden="true"><defs>
      <radialGradient id="flCup" cx=".5" cy=".42" r=".55"><stop offset="0" stop-color="#05070d"/><stop offset=".62" stop-color="#1b2335"/><stop offset=".86" stop-color="#5d6474"/><stop offset="1" stop-color="#0A0E1A"/></radialGradient>
      <radialGradient id="flLens" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="#3a4258"/><stop offset=".5" stop-color="#151c2c"/><stop offset="1" stop-color="#0A0E1A"/></radialGradient>
      <radialGradient id="flHot"><stop offset="0" stop-color="#fff"/><stop offset=".38" stop-color="#fffaf0"/><stop offset=".62" stop-color="#F4EFE6" stop-opacity=".85"/><stop offset=".85" stop-color="#E8B64C" stop-opacity=".35"/><stop offset="1" stop-color="#E8B64C" stop-opacity="0"/></radialGradient>
      <linearGradient id="flMast" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a5266"/><stop offset="1" stop-color="#4a5266" stop-opacity="0"/></linearGradient>
      <linearGradient id="flSteel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a3246"/><stop offset=".5" stop-color="#111A2E"/><stop offset="1" stop-color="#0A0E1A"/></linearGradient></defs>
      <g stroke="url(#flMast)" fill="none"><path d="M66 100V180M94 100V180" stroke-width="3"/><path d="${lat}" stroke-width="1.3"/></g>
      <path d="M60 98L80 88L100 98" stroke="#3b4357" stroke-width="3" fill="none"/><path d="M40 92V100H120V92" stroke="#3b4357" stroke-width="2.5" fill="none"/>
      <rect x="6" y="0" width="148" height="92" rx="5" fill="url(#flSteel)" stroke="#4a5266" stroke-width="1.5"/>
      <path d="M6 31.5H154M6 58.5H154" stroke="#05070d" stroke-width="2"/><path d="M8 2H152" stroke="#8a90a0" stroke-width="1" opacity=".5"/>
      ${lamps}<rect x="2" y="88" width="10" height="8" fill="#2a3246"/><rect x="148" y="88" width="10" height="8" fill="#2a3246"/></svg>`;
    return floodCache;
  }

  function lightShow(host) {
    const cv = document.createElement('canvas'); cv.className = 'po-fx'; cv.setAttribute('aria-hidden', 'true');
    host.insertBefore(cv, host.querySelector('.po-stage'));
    const ctx = cv.getContext('2d');
    const RES = 0.5; // half-res: beams and washes are soft anyway, and it keeps fill cost tiny
    let W = 0, H = 0;
    const size = () => { W = Math.max(1, Math.round(innerWidth * RES)); H = Math.max(1, Math.round(innerHeight * RES)); cv.width = W; cv.height = H; };
    size(); addEventListener('resize', size);
    const still = reduced();
    // state eases toward goal
    const cur = { cols: [[232, 182, 76], [244, 239, 230], [59, 108, 255]], energy: 0, focus: 0, wash: 0, rays: 0, speed: 0.4, beams: 0 };
    let goal = Object.assign({}, cur, { cols: cur.cols.map((c) => c.slice()) });
    let origins = [], pylons = [], onAt = [], flare = 0, sweepT = -1, t = 0, last = performance.now(), alive = true, raf = 0;
    // dust: a fixed pool, drifting up through the light
    const dust = Array.from({ length: 150 }, () => ({ x: Math.random(), y: Math.random(), v: 0.012 + Math.random() * 0.03, s: 0.6 + Math.random() * 1.6, p: Math.random() * 6.28, c: Math.random() * 3 | 0 }));
    let dustN = 40;
    const sparks = [];
    // soft round sprite, tinted per mood colour (rebuilt only when a mood is set)
    const sprite = (rgb) => { const s = document.createElement('canvas'); s.width = s.height = 32; const g = s.getContext('2d'); const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, `rgba(${rgb},.9)`); gr.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); return s; };
    let sprites = goal.cols.map((c) => sprite(c.join(',')));
    const readPylons = () => {
      pylons = [...host.querySelectorAll('.wo-lights i')];
      origins = pylons.map((el) => { const r = el.getBoundingClientRect(); return [(r.left + r.width / 2) * RES, (r.top + r.height * 0.3) * RES]; });
      onAt = pylons.map(() => -1);
    };
    function set(m) {
      if (m.cols) { goal.cols = [0, 1, 2].map((i) => lightOf(m.cols[i % m.cols.length])); sprites = goal.cols.map((c) => sprite(c.join(','))); }
      for (const k of ['energy', 'focus', 'wash', 'rays', 'speed', 'beams']) if (m[k] != null) goal[k] = m[k];
      if (m.dust != null) dustN = Math.min(dust.length, m.dust);
      if (m.beams) readPylons();
      if (still) draw(0);
    }
    // spark burst from the centre (or a point): n sparks, speed scale, life in s
    function burst(n, o = {}) {
      if (still) return;
      const cx = (o.x != null ? o.x : 0.5) * W, cy = (o.y != null ? o.y : 0.5) * H, sp = (o.speed || 1) * Math.min(W, H);
      for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, v = sp * (0.25 + Math.random() * 0.9);
        sparks.push({ x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - sp * 0.15, life: (o.life || 1.3) * (0.6 + Math.random() * 0.6), age: 0, s: 0.8 + Math.random() * 2.2, c: i % 3 }); }
      if (sparks.length > 600) sparks.splice(0, sparks.length - 600);
    }
    const pulse = (k = 1) => { flare = Math.max(flare, k); };
    const sweep = () => { sweepT = 0; };
    const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
    function draw(dt) {
      // ease toward the goal (~0.35 s time constant), flare decays fast
      const k = still ? 1 : 1 - Math.exp(-dt * 3);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) cur.cols[i][j] += (goal.cols[i][j] - cur.cols[i][j]) * k;
      for (const q of ['energy', 'focus', 'wash', 'rays', 'speed']) cur[q] += (goal[q] - cur[q]) * k;
      cur.beams += (goal.beams - cur.beams) * k;
      flare *= Math.exp(-dt * 3.2);
      const E = cur.energy + flare * 0.6, [c0, c1, c2] = cur.cols;
      ctx.globalCompositeOperation = 'source-over'; ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      // 1) colour wash: two big soft pools (left / right) breathing slowly, and a floor glow
      if (cur.wash > 0.01) {
        const b = 0.85 + Math.sin(t * 1.3) * 0.15, A = cur.wash * Math.min(1, E) * 0.42 * b;
        for (const [x, c] of [[0.18 + Math.sin(t * 0.4) * 0.05, c0], [0.82 - Math.sin(t * 0.4) * 0.05, c1]]) {
          const g = ctx.createRadialGradient(x * W, H * 0.55, 0, x * W, H * 0.55, W * 0.55); g.addColorStop(0, rgba(c, A)); g.addColorStop(1, rgba(c, 0)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        }
        const g = ctx.createRadialGradient(W / 2, H * 1.05, 0, W / 2, H * 1.05, W * 0.5); g.addColorStop(0, rgba(c2, A * 0.8)); g.addColorStop(1, rgba(c2, 0)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      }
      // 2) god rays turning slowly around the card
      if (cur.rays > 0.01) {
        const n = 16, R = Math.hypot(W, H) * 0.7, cx = W / 2, cy = H / 2, rot = t * 0.12;
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R); g.addColorStop(0, rgba(c0, 0.34 * cur.rays * Math.min(1.3, E))); g.addColorStop(0.55, rgba(c0, 0.08 * cur.rays)); g.addColorStop(1, rgba(c0, 0));
        ctx.fillStyle = g; ctx.beginPath();
        for (let i = 0; i < n; i++) { const a = rot + i * 6.283 / n, w = 0.05 + (i % 3) * 0.025; ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a - w) * R, cy + Math.sin(a - w) * R); ctx.lineTo(cx + Math.cos(a + w) * R, cy + Math.sin(a + w) * R); ctx.closePath(); }
        ctx.fill();
      }
      // 3) volumetric floodlight beams from the pylons: sweep the pitch, or converge on the centre (focus)
      const nb = Math.min(origins.length, Math.ceil(cur.beams - 0.01));
      for (let i = 0; i < nb; i++) {
        if (pylons[i] && !pylons[i].classList.contains('on')) continue;
        if (onAt[i] < 0) onAt[i] = t;
        // power-up: the three banks strike one after another (matches the CSS lamp delays), with a metal-halide flicker
        const up = t - onAt[i], pw = up > 0.75 ? 1 : Math.min(1, (Math.floor(up / 0.18) + 1) / 3) * (up < 0.6 ? 0.55 + 0.45 * Math.abs(Math.sin(up * 47 + i)) : 1);
        const [ox, oy] = origins[i], side = ox < W / 2 ? 1 : -1;
        const aim = Math.atan2(H * 0.52 - oy, W / 2 - ox);
        const wander = Math.PI / 2 - side * (0.32 + 0.14 * Math.sin(i * 1.9)) + Math.sin(t * cur.speed * (0.8 + i * 0.13) + i * 1.7) * 0.32;
        const a = wander + (aim - wander) * cur.focus, L = Math.hypot(W, H) * 1.05;
        const spread = (0.11 - 0.05 * cur.focus) * (i >= 4 ? 0.8 : 1), col = cur.cols[i % 3];
        const A = Math.min(1.2, E) * (0.2 + 0.08 * cur.focus) * Math.min(1, cur.beams - i) * pw;
        for (const [ws, as] of [[1, 0.45], [0.55, 0.7], [0.22, 1]]) { // soft outer cone → bright core
          const ex = ox + Math.cos(a) * L, ey = oy + Math.sin(a) * L, px = -Math.sin(a), py = Math.cos(a), hw = L * spread * ws;
          const g = ctx.createLinearGradient(ox, oy, ex, ey); g.addColorStop(0, rgba(col, A * as)); g.addColorStop(0.18, rgba(col, A * as * 0.6)); g.addColorStop(0.5, rgba(col, A * as * 0.2)); g.addColorStop(1, rgba(col, 0));
          const fw = H * 0.035 * ws; // the cone starts as wide as the lamp bank, not a point
          ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(ox - px * fw, oy - py * fw); ctx.lineTo(ox + px * fw, oy + py * fw); ctx.lineTo(ex + px * hw, ey + py * hw); ctx.lineTo(ex - px * hw, ey - py * hw); ctx.closePath(); ctx.fill();
        }
        // lens bloom at the lamp
        const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, H * 0.12); g.addColorStop(0, rgba([255, 255, 255], A * 1.2)); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.fillRect(ox - H * 0.12, oy - H * 0.12, H * 0.24, H * 0.24);
      }
      // 4) dust drifting up through the light
      const da = Math.min(1, 0.25 + E * 0.6);
      for (let i = 0; i < dustN; i++) {
        const d = dust[i];
        if (!still) { d.y -= d.v * dt * (0.6 + E); d.x += Math.sin(t * 0.7 + d.p) * 0.0004; if (d.y < -0.02) { d.y = 1.02; d.x = Math.random(); } }
        const tw = 0.5 + 0.5 * Math.sin(t * 2.2 + d.p * 3), s = d.s * (W / 800) * 4;
        ctx.globalAlpha = da * tw * 0.55; ctx.drawImage(sprites[d.c], d.x * W - s / 2, d.y * H - s / 2, s, s);
      }
      // 5) sparks
      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i]; p.age += dt; if (p.age >= p.life) { sparks.splice(i, 1); continue; }
        p.vx *= 1 - dt * 1.4; p.vy = p.vy * (1 - dt * 1.4) + H * 0.25 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        const f = 1 - p.age / p.life, s = p.s * (W / 800) * 5 * (0.5 + f);
        ctx.globalAlpha = f; ctx.drawImage(sprites[p.c], p.x - s / 2, p.y - s / 2, s, s);
      }
      ctx.globalAlpha = 1;
      // 6) a broadcast-style light sweep across the screen between waves
      if (sweepT >= 0) {
        sweepT += dt / 0.7; if (sweepT > 1) sweepT = -1;
        else { const x = (-0.3 + sweepT * 1.6) * W, g = ctx.createLinearGradient(x - W * 0.12, 0, x + W * 0.12, 0), A = Math.sin(sweepT * Math.PI) * 0.22;
          g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, rgba(c0.map((v) => (v + 255) / 2), A)); g.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.save(); ctx.transform(1, 0, -0.35, 1, H * 0.17, 0); ctx.fillStyle = g; ctx.fillRect(x - W * 0.12, 0, W * 0.24, H); ctx.restore(); }
      }
      // 7) flare: a white bloom at the centre on beats / the reveal
      if (flare > 0.02) { const g = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W * 0.45); g.addColorStop(0, rgba([255, 255, 255], flare * 0.35)); g.addColorStop(0.3, rgba(c0, flare * 0.2)); g.addColorStop(1, rgba(c0, 0)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
      ctx.globalCompositeOperation = 'source-over';
    }
    function loop(now) {
      if (!alive) return;
      const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
      draw(dt);
      raf = requestAnimationFrame(loop);
    }
    if (still) draw(0); else raf = requestAnimationFrame(loop);
    const destroy = () => { alive = false; cancelAnimationFrame(raf); removeEventListener('resize', size); cv.remove(); };
    return { set, burst, pulse, sweep, destroy, readPylons };
  }

  // ---------- the opening ----------
  const INT = { bronze: 0, silver: 1, gold: 2, elite: 3, icon: 3 };
  // light colour per tier: copper, ice white, gold, deep gold (90+), ivory-gold (icons)
  const TIER_HINT = { bronze: '#e39a62', silver: '#dfe8ff', gold: '#f5c542', elite: '#ffb928', icon: '#fff0c4' };
  const hintOf = (c) => TIER_HINT[R.Cards.tier(c)] || '#f5c542';
  // ambient light of the pack itself while it waits to be torn
  const PACK_LIGHT = { bronze: '#e39a62', silver: '#dfe8ff', gold: '#f5c542', icon: '#fff0c4' };
  // a torn edge: jagged line across the pack at y% (top piece keeps above, the pack keeps below)
  const jag = (y, top) => { const pts = []; for (let i = 0; i <= 18; i++) pts.push(`${(i / 18 * 100).toFixed(1)}% ${(y + (i % 2 ? 1.1 : -0.9) + Math.sin(i * 2.3) * 0.6).toFixed(2)}%`); return top ? `polygon(-5% -5%, 105% -5%, ${pts.reverse().join(', ')})` : `polygon(${pts.join(', ')}, 105% 105%, -5% 105%)`; };
  const intensityOf = (c) => INT[R.Cards.tier(c)] || 0;
  // the 3D athlete's mask texture decodes once per session; make sure that load is in flight and wait (bounded)
  let heroBoot = null;
  function heroReady() {
    if (!heroBoot) heroBoot = new Promise((ok) => {
      let done = false;
      const fin = () => { if (!done) { done = true; ok(); } };
      try {
        if (R.Athlete && R.Athlete.ready && R.Athlete.available && R.Athlete.available()) R.Athlete.ready().then(fin, fin);
        else fin();
      } catch (e) { fin(); }
      setTimeout(fin, 2500);
    });
    return heroBoot;
  }
  // banner colours for the nationality screen
  const NAT_COL = { FRA: ['#0055A4', '#EF4135'], ENG: ['#ffffff', '#CE1124'], IRL: ['#169B62', '#FF883E'], SCO: ['#005EB8', '#0b2a5b'], WAL: ['#00B140', '#D30731'], RSA: ['#007749', '#FFB81C'],
    NZL: ['#111111', '#3a3a3a'], AUS: ['#012169', '#FFCD00'], ARG: ['#74ACDF', '#1d5a8f'], JPN: ['#BC002D', '#5a0016'], FIJ: ['#68BFE5', '#1d4f7a'], ITA: ['#009246', '#CE2B37'],
    GEO: ['#E8112D', '#7a0614'], TGA: ['#C10000', '#5a0000'], SAM: ['#002B7F', '#CE1126'], URU: ['#0038A8', '#FCD116'], MDA: ['#0046AE', '#CC092F'], COD: ['#007FFF', '#CE1021'] };

  function open(pack, results, opts = {}) {
    const audio = opts.audio || { play() {} };
    const best = Math.max(...results.map((r) => intensityOf(r.card)));
    const bestCard = results.map((r) => r.card).sort((a, b) => intensityOf(b) - intensityOf(a) || (b.rarity === 'icon') - (a.rarity === 'icon'))[0];
    const o = document.createElement('div');
    o.className = 'po';
    o.style.setProperty('--hint', hintOf(bestCard));
    o.innerHTML = `<div class="po-glow"></div><div class="po-rays"></div><div class="po-stage"></div><div class="po-flash"></div>
      <div class="po-top"><div class="po-count"></div><div class="po-btns"><button class="po-btn" data-act="skip">${tr('Passer', 'Skip')}</button><button class="po-btn" data-act="all">${tr('Tout ouvrir', 'Open all')}</button></div></div>
      <div class="po-foot"></div><div class="po-hint">${tr('Clique ou Espace pour ouvrir', 'Click or Space to open')}</div>`;
    document.body.appendChild(o);
    const $ = (s) => o.querySelector(s);
    const stage = $('.po-stage'), flash = $('.po-flash'), hint = $('.po-hint'), foot = $('.po-foot'), count = $('.po-count');
    $('.po-top').style.visibility = 'hidden';
    const show = lightShow(o);
    o.classList.add('po-canvas');
    const fire = (fo) => { flash.style.setProperty('--fo', fo); flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go'); };

    let clickWait = null; // resolve function for "click to continue"
    let skipPre = null;   // resolve function to skip a walkout build-up
    let stepAdv = null;   // jump to the next walkout wave (click / Space / Enter)
    let openAll = false;
    const next = () => new Promise((ok) => { clickWait = ok; });
    const onClick = (e) => {
      const b = e.target.closest('[data-act]');
      if (b) { e.stopPropagation(); if (b.dataset.act === 'all') { openAll = true; if (skipPre) skipPre(); if (clickWait) clickWait(); } else if (b.dataset.act === 'skip' && skipPre) skipPre(); return; }
      if (e.target.closest('.rc-flippable')) return;
      if (stepAdv) { stepAdv(); return; }
      if (skipPre) { skipPre(); return; }
      if (clickWait) { const f = clickWait; clickWait = null; f(); }
    };
    const onKey = (e) => {
      if (e.code === 'Escape') { openAll = true; if (skipPre) skipPre(); if (clickWait) clickWait(); return; }
      if (e.code !== 'Space' && e.code !== 'Enter') return;
      // keys landing on a focused button inside the overlay (recap actions, skip) are the button's own:
      // let the native click run instead of hijacking it
      if (e.target && e.target.closest && e.target.closest('.po button')) return;
      e.preventDefault(); e.stopPropagation();
      if (e.repeat) return;
      onClick({ target: o, stopPropagation() {} });
    };
    // a button focused behind the overlay (the store's Open button) would click itself on Space keyup and buy again
    const onKeyUp = (e) => { if ((e.code === 'Space' || e.code === 'Enter') && !(e.target && e.target.closest && e.target.closest('.po button'))) { e.preventDefault(); e.stopPropagation(); } };
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    o.addEventListener('click', onClick);
    addEventListener('keydown', onKey, true);
    addEventListener('keyup', onKeyUp, true);
    const close = () => { stepAdv = null; show.destroy(); removeEventListener('keydown', onKey, true); removeEventListener('keyup', onKeyUp, true); o.classList.add('out'); setTimeout(() => o.remove(), 260); };

    // phone fit for the recap (cards.css keeps the desktop grid): smaller cards, three to a row,
    // so all cards + actions sit in one 390x844 screen without scrolling
    o.insertAdjacentHTML('afterbegin', `<style>
@media (max-width: 760px) {
  .po-recap { padding: 24px 12px; gap: 12px; }
  .po-grid { gap: 16px 10px; }
  .po-grid .rc { --w: 104px; }
  .po-actions .btn { padding: 10px 16px; font-size: 13px; }
}</style>`);

    (async () => {
      // 1) the pack drops in; click to tear it
      stage.innerHTML = `<div class="po-pack">${packArt(pack)}<div class="po-leak"></div></div>`;
      show.set({ cols: [PACK_LIGHT[pack.id] || '#E8B64C', '#F4EFE6', '#3B6CFF'], energy: 0.35, wash: 0.35, dust: 50, beams: 0, rays: 0 });
      audio.play('pack_shake');
      await next();
      hint.style.display = 'none';
      const pk = stage.querySelector('.po-pack');
      pk.classList.add('charging');
      if (best >= 2) $('.po-rays').style.opacity = best >= 3 ? '.55' : '.35';
      $('.po-glow').style.opacity = String(0.3 + best * 0.15);
      show.set({ cols: [hintOf(bestCard), '#F4EFE6', PACK_LIGHT[pack.id] || '#E8B64C'], energy: 0.55 + best * 0.15, wash: 0.5 + best * 0.1, dust: 60 + best * 25 });
      const amp0 = 1.5, amp1 = [4, 6, 10, 16][best], T = reduced() ? 200 : 900 + best * 350;
      const t0 = performance.now();
      await new Promise((ok) => {
        (function grow() {
          const k = Math.min(1, (performance.now() - t0) / T);
          pk.style.setProperty('--amp', (amp0 + (amp1 - amp0) * k * k).toFixed(1));
          pk.style.setProperty('--shk', (0.14 - k * 0.08).toFixed(3) + 's');
          if (k < 1) requestAnimationFrame(grow); else ok();
        })();
      });
      // tear the top strip off and let the cards out
      const tear = document.createElement('div');
      tear.className = 'po-tear'; tear.innerHTML = packArt(pack);
      tear.firstChild.style.clipPath = jag(8.2, true);
      pk.appendChild(tear);
      pk.classList.remove('charging');
      pk.querySelector(':scope > .pk').style.clipPath = jag(8.2, false);
      fire(0.5 + best * 0.15); audio.play('card_flip');
      show.burst(30 + best * 30, { y: 0.3, speed: 0.9 }); show.pulse(0.6 + best * 0.2);
      requestAnimationFrame(() => tear.classList.add('fly'));
      pk.classList.add('torn');
      await wait(reduced() ? 50 : 650);
      $('.po-rays').style.opacity = '0';

      // 2) reveal the cards, weakest first (one at a time)
      $('.po-top').style.visibility = '';
      for (let i = 0; i < results.length && !openAll; i++) {
        const r = results[i], c = r.card, it = intensityOf(c);
        count.textContent = tr('CARTE', 'CARD') + ` ${i + 1} / ${results.length}`;
        o.dataset.int = it;
        o.style.setProperty('--hint', hintOf(c));
        await revealCard(c, it, r, i === results.length - 1);
        foot.innerHTML = `<button class="btn">${i === results.length - 1 ? tr('TOUT VOIR', 'SEE ALL') : tr('CARTE SUIVANTE', 'NEXT CARD')}</button>`;
        if (!openAll) await next();
        foot.innerHTML = '';
      }
      // 3) recap
      $('.po-top').style.visibility = 'hidden';
      $('.po-rays').style.opacity = '0';
      $('.po-glow').style.opacity = '.25';
      o.style.setProperty('--hint', hintOf(bestCard));
      show.set({ cols: [hintOf(bestCard), '#F4EFE6', '#3B6CFF'], energy: 0.3, wash: 0.3, beams: 0, rays: best >= 2 ? 0.25 : 0, focus: 0, dust: 60 });
      recap();
    })();

    function revealCard(c, it, r, last) {
      return new Promise(async (done) => {
        const t = R.Cards.teamOf(c), icon = c.rarity === 'icon';
        const cols = icon ? ['#b8891d', '#3a2a08'] : t ? [t.colors.primary, t.colors.secondary || '#111'] : ['#1d3fbb', '#0b1a4a'];
        const nat = R.Cards.COUNTRY[c.nat] || c.nat;
        // the player himself walks out next to his card (3D render in his kit) for gold and better.
        // the athlete's mask texture decodes lazily: build the render in the background while the walkout
        // banners play, so the hero is there at the reveal even on a cold session (never a blank walkout).
        let heroUrl = null, heroMounted = false, revealed = false;
        const wantHero = false && it >= 2 && !reduced() && R.Portraits && R.Portraits.hero && (!R.Portraits.supported || R.Portraits.supported());
        const heroP = (async () => {
          if (!wantHero) return null;
          try {
            await heroReady();
            if (!R.Athlete || !R.Athlete.isReady || !R.Athlete.isReady()) return null;
            const k = R.Portraits.kitFor(c);
            return R.Portraits.hero({ pose: icon ? 'Idle_Loop' : 'Idle_Talking_Loop', t: 0.7, yaw: -0.3, name: c.name, nat: c.nat, pos: c.pos, kit: k.kit, pattern: k.pattern, team: k.team,
              num: ({ PR: 1, HK: 2, LK: 4, FL: 6, N8: 8, SH: 9, FH: 10, CE: 12, WG: 11, FB: 15 })[c.pos] || 7, boot: '#16161a', w: 520, h: 780, zoom: 1.04 });
          } catch (e) { return null; }
        })();
        const mountHero = () => {
          if (heroMounted || !heroUrl || revealed) return;
          const layer = stage.querySelector('.wo-herolayer');
          if (!layer || layer.querySelector('.wo-hero')) { heroMounted = true; return; }
          heroMounted = true;
          layer.innerHTML = `<img class="wo-hero${icon ? ' icon' : ''}" src="${heroUrl}" alt="">`;
        };
        heroP.then((u) => { heroUrl = u || null; mountHero(); });
        stage.classList.remove('has-hero');
        const num = ({ PR: 1, HK: 2, LK: 4, FL: 6, N8: 8, SH: 9, FH: 10, CE: 12, WG: 11, FB: 15 })[c.pos] || 7;
        const nc = NAT_COL[c.nat] || ['#0d1a3e', '#1d3fbb'];
        // the stadium: floodlight pylons, goal posts and a try line (gold+), lit up wave by wave
        const lights = it >= 1 ? `<div class="wo-lights">${`<i>${floodSVG()}<b class="fl-halo"></b><b class="fl-streak"></b></i>`.repeat(it >= 3 ? 6 : it >= 2 ? 4 : 2)}</div>` : '';
        const posts = it >= 2 ? '<div class="wo-posts"><i></i><i></i><b></b></div><div class="wo-tryline"></div>' : '';
        stage.innerHTML = `<div class="wo-layer wo-herolayer"></div><div class="wo-world">${lights}${posts}${it >= 2 ? '<div class="wo-ring"></div>'.repeat(it >= 3 ? 8 : 6) : ''}<div class="wo-beat"></div></div>
          <div class="wo-layer"><div class="wo-wave wv-nat"><div class="wo-kicker">Nation</div><div class="wo-unfurl" style="--f1:${nc[0]};--f2:${nc[1]}"><div class="wo-sheen"></div>${R.Cards.flag(c.nat)}</div><div class="wo-big">${esc(nat)}</div></div></div>
          <div class="wo-layer"><div class="wo-wave wv-club" style="--f1:${cols[0]};--f2:${cols[1]}"><div class="wo-kicker">${icon ? tr('Icône', 'Icon') : t && t.league === 'intl' ? tr('Sélection', 'National side') : 'Club'}</div>
            <div class="wo-engage">${tr('<span>Flexion</span><span>Liez</span><span>Jeu !</span>', '<span>Crouch</span><span>Bind</span><span>Set!</span>')}</div>
            <div class="wo-crest">${icon ? `<div class="wo-era">${esc(c.era || 'ICON')}</div>` : t ? R.Cards.crest(t) : ''}</div><div class="wo-big">${esc(icon ? tr('Icône', 'Icon') : t ? t.name : c.team || '')}</div></div></div>
          <div class="wo-layer"><div class="wo-wave wv-pos"><div class="wo-kicker">${tr('Poste', 'Position')}</div>
            <div class="wo-shirt" style="--s1:${icon ? '#111A2E' : cols[0]};--s2:${icon ? '#E8B64C' : cols[1]}"><svg viewBox="0 0 200 210"><path d="M62 8 L138 8 L196 40 L178 92 L152 80 L152 204 L48 204 L48 80 L22 92 L4 40 Z" fill="var(--s1)" stroke="var(--s2)" stroke-width="6"/><path d="M80 8 Q100 22 120 8" fill="none" stroke="var(--s2)" stroke-width="6"/></svg><div class="wo-num${String(num).length > 1 ? ' two' : ''}"><span>${num}</span></div></div>
            <div class="wo-big">${esc(R.Cards.POSITION[c.pos] || c.pos)}</div></div></div>
          <div class="wo-layer"><div class="wo-burst t-${R.Cards.tier(c)}"></div><div class="wo-shock"></div><div class="wo-cardwrap"><div class="wo-halo"></div>${R.Cards.html(c, r.isNew ? `<div class="badge">${tr('NOUVEAU', 'NEW')}</div>` : `<div class="badge dupe">+${R.DUPE_REFUND[c.rarity]} ◉</div>`, { flippable: true })}
            <div class="wo-name">${esc(c.name)}</div><div class="wo-meta">${esc(c.team || '')}</div></div></div>`;
        const q = (s) => stage.querySelector(s);
        const cw = q('.wo-cardwrap'), halo = q('.wo-halo'), shock = q('.wo-shock');
        let skipped = false, cancel = [];
        const timed = (fn, ms) => new Promise((ok) => { const id = setTimeout(() => { if (!skipped) fn(); ok(); }, ms); cancel.push(() => { clearTimeout(id); ok(); }); });

        const reveal = async () => {
          skipPre = null; stepAdv = null;
          // bounded wait for the walkout hero (usually already resolved during the build-up)
          try { await Promise.race([heroP, wait(skipped || openAll ? 900 : 2500)]); } catch (e) { /* ignore */ }
          mountHero();
          revealed = true;
          for (const el of stage.querySelectorAll('.wo-wave, .wo-wave *, .wo-ring, .wo-beat')) el.getAnimations().forEach((a) => a.cancel());
          for (const el of stage.querySelectorAll('.wo-wave')) el.style.opacity = '0';
          // the stadium stays lit behind the card
          stage.querySelectorAll('.wo-lights i, .wo-posts, .wo-tryline').forEach((el) => el.classList.add('on'));
          if (it >= 1) fire(it >= 3 ? 1 : it === 2 ? 0.7 : 0.35);
          // the lights fan out wide over the card, god rays for gold+, a spark burst that grows with the tier
          show.set({ cols: icon ? ['#F6DFA0', '#F4EFE6', '#E8B64C'] : [hintOf(c), '#F4EFE6', it >= 2 ? '#E8B64C' : hintOf(c)], energy: [0.3, 0.6, 0.85, 1][it], focus: 0, wash: [0.3, 0.45, 0.6, 0.75][it],
            rays: [0, 0.2, 0.6, 0.9][it], speed: 0.35, beams: [0, 2, 4, 6][it], dust: [40, 70, 110, 150][it] });
          if (it >= 1) { show.burst([0, 40, 110, 220][it], { speed: [0, 0.8, 1.1, 1.4][it] }); show.pulse([0, 0.3, 0.5, 0.7][it]); }
          audio.play('reveal_' + c.rarity);
          anim(q('.wo-burst'), [{ opacity: 0, transform: 'scale(.15) rotate(-20deg)' }, { opacity: 1, transform: 'scale(1.08) rotate(0deg)', offset: 0.35 }, { opacity: it >= 2 ? 0.8 : 0.55, transform: 'scale(1) rotate(8deg)' }], { duration: it >= 2 ? 1400 : 900, easing: 'cubic-bezier(.2,.9,.2,1)' });
          if (it >= 2) anim(shock, [{ opacity: 0.9, transform: 'scale(.1)' }, { opacity: 0, transform: 'scale(6)' }], { duration: 900, easing: 'ease-out' });
          anim(halo, [{ opacity: 0, transform: 'scale(.5) rotate(0)' }, { opacity: it ? 0.9 : 0.45, transform: 'scale(1) rotate(40deg)' }], { duration: 800 });
          const hero = stage.querySelector('.wo-hero');
          if (hero) { stage.classList.add('has-hero'); anim(hero, [{ opacity: 0, transform: 'translateX(-70%) scale(.92)', filter: 'brightness(0)' }, { opacity: 1, transform: 'translateX(-108%) scale(1)', filter: 'brightness(1)' }], { duration: 900, easing: 'cubic-bezier(.2,.9,.2,1)' }); }
          if (it >= 2) halo.animate([{ transform: 'scale(1) rotate(40deg)' }, { transform: 'scale(1) rotate(400deg)' }], { duration: 18000, iterations: Infinity, delay: 800 });
          // with the hero standing left of the card, offset the card right (the CSS class rule is
          // overridden by this animation's fill, so the shift lives in the keyframes; none on phones)
          const shift = hero && !matchMedia('(max-width: 760px)').matches ? 'translateX(12%) ' : '';
          await anim(cw, [{ opacity: 0, transform: `${shift}scale(${it ? 0.5 : 0.8}) translateY(30px) rotateY(${it >= 2 ? 0 : 180}deg)` }, { opacity: 1, transform: `${shift}scale(1) translateY(0) rotateY(0)` }], { duration: it ? 700 : 450, easing: 'cubic-bezier(.34,1.56,.64,1)' });
          anim(q('.wo-name'), [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 400 });
          cw.querySelector('.rc').classList.add('shine');
          if (it >= 3) confetti(icon ? ['#f5d77a', '#fff6d6', '#b8891d', '#ffffff'] : [cols[0], cols[1], '#f5c542', '#ffffff']);
          done();
        };
        if (it < 1 || reduced() || openAll) { await reveal(); return; }

        // walkout build-up in waves: floodlights → NATION (flag unfurls on an anthem beat) → CLUB (crouch, bind, set:
        // the crest engages like a scrum) → POSTE (the shirt back turns to show the number) → card.
        // Silver gets a short, lights-only version; gold the full one; elite/icon slower, with a haka beat and shake.
        // Click / Space / Enter jumps to the next wave; the Skip button goes straight to the card.
        skipPre = () => { skipped = true; cancel.forEach((f) => f()); reveal(); };
        let hurry = null;
        stepAdv = () => { if (hurry) { const h = hurry; hurry = null; h(); } };
        // hold a wave for ms, or until the player advances
        const hold = (ms) => new Promise((ok) => { const id = setTimeout(() => { hurry = null; ok(); }, ms); hurry = () => { clearTimeout(id); ok(); }; cancel.push(() => { clearTimeout(id); ok(); }); });
        const S = it >= 3 ? 1.25 : it === 2 ? 1 : 0.6;
        const out = (el) => anim(el, [{ opacity: 1, transform: 'none', filter: 'blur(0)' }, { opacity: 0, transform: `scale(${it >= 3 ? 1.4 : 0.92})`, filter: 'blur(6px)' }], { duration: 200, easing: 'ease-in' });
        const beat = (n, gap, str = 0.5) => { for (let k = 0; k < n; k++) anim(q('.wo-beat'), [{ opacity: str, transform: 'scale(1.1)' }, { opacity: 0, transform: 'scale(.95)' }], { duration: Math.min(380, gap * 0.9), delay: k * gap, easing: 'ease-out', fill: 'none' }); };

        const TK = [0.4, 0.55, 0.8, 1][it]; // light-show strength by tier: silver < gold < elite / icon
        show.set({ cols: [hintOf(c), '#F4EFE6', hintOf(c)], energy: 0.45 * TK + 0.2, focus: 0, wash: 0.25, rays: 0, speed: 0.5 + it * 0.25, beams: [0, 2, 4, 6][it], dust: [40, 60, 90, 130][it] });
        // wave 0: the floodlights come on one pylon at a time (and the tunnel rings for gold+)
        stage.querySelectorAll('.wo-lights i').forEach((l, k) => cancel.push(((id) => () => clearTimeout(id))(setTimeout(() => l.classList.add('on'), 120 + k * 170 * S))));
        stage.querySelectorAll('.wo-ring').forEach((rg, k) => anim(rg, [{ opacity: 0.85, transform: 'scale(.03)' }, { opacity: 0, transform: 'scale(1.7)' }], { duration: 750, delay: k * 130, easing: 'ease-in' }));
        $('.po-rays').style.opacity = '0';
        if (it >= 2) setTimeout(() => { if (!skipped) stage.querySelectorAll('.wo-posts, .wo-tryline').forEach((el) => el.classList.add('on')); }, 500);
        await hold(it >= 2 ? 800 * S : 350); if (skipped) return;

        // wave 1: NATION — flag unfurls, anthem-style beats (a building haka rhythm for elite/icon)
        audio.play('card_flip');
        const wn = q('.wv-nat');
        show.set({ cols: [nc[0], nc[1], nc[0]], energy: 0.6 * TK + 0.25, wash: 0.75, focus: 0.15 });
        show.sweep(); if (it >= 2) show.burst(it >= 3 ? 60 : 30, { y: 0.42, speed: 0.6, life: 1.6 });
        anim(wn, [{ opacity: 0, transform: 'translateY(24px)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: 'ease-out' });
        anim(q('.wo-unfurl'), [{ clipPath: 'inset(0 100% 0 0)', transform: 'perspective(600px) rotateY(35deg) skewY(4deg)' }, { clipPath: 'inset(0 0 0 0)', transform: 'perspective(600px) rotateY(-8deg) skewY(-2deg)', offset: 0.6 }, { clipPath: 'inset(0 0 0 0)', transform: 'perspective(600px) rotateY(0) skewY(0)' }], { duration: 900 * S, easing: 'cubic-bezier(.2,.8,.2,1)' });
        if (it >= 3) { let tt = 0, gap = 480; while (tt < 1300 * S) { const d = tt; cancel.push(((id) => () => clearTimeout(id))(setTimeout(() => { if (!skipped) { beat(1, 0, 0.6); show.pulse(0.35); } }, d))); tt += gap; gap = Math.max(130, gap * 0.78); } }
        else if (it === 2) beat(3, 420 * S, 0.4);
        await hold(1300 * S); if (skipped) return;
        await out(wn);

        // wave 2: CLUB — "Flexion · Liez · Jeu !" then the crest engages
        // skipped for internationals: their nation wave already showed the flag
        if (!(t && t.league === 'intl' && !icon)) {
          const wc = q('.wv-club'), words = wc.querySelectorAll('.wo-engage span'), crest = q('.wo-crest');
          anim(wc, [{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
          show.set({ cols: [cols[0], cols[1], icon ? '#F4EFE6' : cols[0]], energy: 0.6 * TK + 0.25, wash: 0.8, focus: 0.35 }); show.sweep();
          const call = it >= 2 ? 300 * S : 0;
          if (call) words.forEach((w, k) => anim(w, [{ opacity: 0, transform: 'scale(1.6)' }, { opacity: 1, transform: 'scale(1)', offset: 0.3 }, { opacity: k === 2 ? 1 : 0.35, transform: 'scale(1)' }], { duration: call, delay: k * call }));
          else wc.querySelector('.wo-engage').style.display = 'none';
          anim(crest, [{ opacity: 0, transform: 'translateX(-60%) scale(1.8) rotate(-8deg)' }, { opacity: 0, transform: 'translateX(-60%) scale(1.8) rotate(-8deg)', offset: 0.01 }, { opacity: 1, transform: 'translateX(0) scale(.92) rotate(0)', offset: 0.75 }, { opacity: 1, transform: 'scale(1)' }], { duration: 420, delay: call * 3, easing: 'cubic-bezier(.6,0,.3,1.4)' });
          anim(wc.querySelector('.wo-big'), [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 300, delay: call * 3 + 260 });
          // "Set!": the crest hits, the beams snap onto it
          const setHit = () => { show.set({ focus: 0.85, energy: 0.75 * TK + 0.3 }); show.pulse(0.5 + it * 0.15); show.burst(it >= 3 ? 90 : it === 2 ? 50 : 20, { y: 0.45, speed: 0.8 }); };
          cancel.push(((id) => () => clearTimeout(id))(setTimeout(() => { if (!skipped) { if (it >= 2) { fire(it >= 3 ? 0.45 : 0.25); beat(1, 0, 0.7); } setHit(); } }, call * 3 + 320)));
          await hold(call * 3 + 1100 * S); if (skipped) return;
          await out(wc);
        }

        // wave 3: POSTE — the shirt back swings round to show the number
        const wp = q('.wv-pos');
        anim(wp, [{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
        show.set({ cols: [hintOf(c), icon ? '#E8B64C' : cols[0], '#F4EFE6'], energy: 0.6 * TK + 0.3, wash: 0.4, focus: 0.7 }); show.sweep();
        anim(q('.wo-shirt'), [{ transform: 'perspective(700px) rotateY(-90deg)' }, { transform: 'perspective(700px) rotateY(12deg)', offset: 0.7 }, { transform: 'perspective(700px) rotateY(0)' }], { duration: 600, easing: 'ease-out' });
        { // centre the ink, not the advance box (Bebas digits have uneven side bearings)
          const n = q('.wo-num'), sp = n && n.firstElementChild;
          if (sp) { const cs = getComputedStyle(n), cx = document.createElement('canvas').getContext('2d'); cx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
            const m = cx.measureText(sp.textContent); sp.style.display = 'inline-block'; sp.style.transform = `translateX(${((m.actualBoundingBoxLeft - m.actualBoundingBoxRight) + m.width) / 2}px)`; }
        }
        anim(q('.wo-num'), [{ opacity: 0, transform: 'scale(2)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 300, delay: 420, easing: 'cubic-bezier(.3,1.5,.6,1)' });
        anim(wp.querySelector('.wo-big'), [{ opacity: 0, letterSpacing: '.4em' }, { opacity: 1, letterSpacing: '.02em' }], { duration: 400, delay: 500 });
        await hold(1100 * S); if (skipped) return;
        await out(wp);
        // build-up: every beam locks onto the centre and swells before the card lands (longer for elite / icon)
        show.set({ focus: 1, energy: 0.7 * TK + 0.25, wash: 0.45, rays: it >= 2 ? 0.3 : 0 }); show.pulse(0.12 + it * 0.05);
        await hold(it >= 3 ? 520 : it >= 2 ? 320 : 120);
        if (!skipped) reveal();
      });
    }

    function recap() {
      const fresh = results.filter((r) => r.isNew).length, refund = results.reduce((a, r) => a + (r.isNew ? 0 : R.DUPE_REFUND[r.card.rarity]), 0);
      const canAgain = opts.canAgain && opts.canAgain();
      stage.innerHTML = `<div class="po-recap"><h2>${fresh ? (fresh > 1 ? tr('{n} NOUVEAUX JOUEURS', '{n} NEW PLAYERS', { n: fresh }) : tr('1 NOUVEAU JOUEUR', '1 NEW PLAYER')) : tr('QUE DES DOUBLONS', 'ALL DUPLICATES')}</h2>
        <p>${tr('{n} cartes', '{n} cards', { n: results.length })}${refund ? tr(' · doublons convertis en <b style="color:var(--accent)">{r} crédits</b>', ' · duplicates converted into <b style="color:var(--accent)">{r} credits</b>', { r: refund }) : ''} · ${tr('clique sur une carte pour la retourner', 'click a card to flip it')}</p>
        <div class="po-grid">${results.map((r, i) => `<div style="--i:${i}">${R.Cards.html(r.card, r.isNew ? `<div class="badge">${tr('NOUVEAU', 'NEW')}</div>` : `<div class="badge dupe">+${R.DUPE_REFUND[r.card.rarity]} ◉</div>`, { flippable: true })}</div>`).join('')}</div>
        <div class="po-actions">${canAgain ? `<button class="btn" data-go="again">${tr('EN OUVRIR UN AUTRE', 'OPEN ANOTHER')} · ${pack.price}</button>` : ''}<button class="btn alt" data-go="club">${tr('VOIR MON CLUB', 'VIEW MY CLUB')}</button><button class="btn alt" data-go="done">${tr('RETOUR À LA BOUTIQUE', 'BACK TO STORE')}</button></div></div>`;
      stage.querySelector('.po-actions').addEventListener('click', (e) => {
        const b = e.target.closest('[data-go]'); if (!b) return;
        e.stopPropagation();
        close();
        const go = b.dataset.go;
        if (opts.onDone) opts.onDone();
        if (go === 'again' && opts.onAgain) setTimeout(opts.onAgain, 280);
        if (go === 'club' && opts.onClub) opts.onClub();
      });
      if (results.some((r) => intensityOf(r.card) >= 3)) setTimeout(() => confetti(['#f5c542', '#ffffff', '#ffd45a']), 200);
    }
  }

  R.Packs = { shelfHTML, packArt, open, confetti, intensityOf, get index() { return storeIdx; } };
})(globalThis);
