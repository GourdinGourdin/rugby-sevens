// Player cards: flags, club crests, the card itself (front + flippable back), hover tilt and glare.
// Pack opening and the walkout live in packs.js.
(function (root) {
  'use strict';
  const R = root.Rugby;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------- flags (viewBox 0 0 60 40) ----------
  const UJ = (x = 0, y = 0, w = 30, h = 20) => `<g transform="translate(${x} ${y}) scale(${w / 60} ${h / 30})"><rect width="60" height="30" fill="#012169"/><path d="M0 0L60 30M60 0L0 30" stroke="#fff" stroke-width="6"/><path d="M0 0L60 30M60 0L0 30" stroke="#C8102E" stroke-width="2"/><path d="M30 0V30M0 15H60" stroke="#fff" stroke-width="10"/><path d="M30 0V30M0 15H60" stroke="#C8102E" stroke-width="6"/></g>`;
  const star = (x, y, r, c = '#fff') => { let d = ''; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; d += (i ? 'L' : 'M') + (x + Math.cos(a) * rr).toFixed(1) + ' ' + (y + Math.sin(a) * rr).toFixed(1); } return `<path d="${d}Z" fill="${c}"/>`; };
  const vtri = (a, b, c) => `<rect width="20" height="40" fill="${a}"/><rect x="20" width="20" height="40" fill="${b}"/><rect x="40" width="20" height="40" fill="${c}"/>`;
  const FLAGS = {
    FRA: vtri('#0055A4', '#fff', '#EF4135'),
    ITA: vtri('#009246', '#fff', '#CE2B37'),
    IRL: vtri('#169B62', '#fff', '#FF883E'),
    MDA: vtri('#0046AE', '#FFD200', '#CC092F'),
    ENG: '<rect width="60" height="40" fill="#fff"/><path d="M30 0V40M0 20H60" stroke="#CE1124" stroke-width="8"/>',
    SCO: '<rect width="60" height="40" fill="#005EB8"/><path d="M0 0L60 40M60 0L0 40" stroke="#fff" stroke-width="7"/>',
    WAL: '<rect width="60" height="20" fill="#fff"/><rect y="20" width="60" height="20" fill="#00B140"/><path d="M14 26c4-9 12-12 18-10 3-5 9-6 13-3-3 1-4 3-3 5 4 1 6 4 5 8-4-2-7-1-9 1-3 4-9 5-13 3-4 3-9 3-11-4z" fill="#D30731"/>',
    JPN: '<rect width="60" height="40" fill="#fff"/><circle cx="30" cy="20" r="11" fill="#BC002D"/>',
    NZL: '<rect width="60" height="40" fill="#111"/><path d="M14 34C26 30 40 20 47 6M22 30l-4-6M27 27l-5-7M32 23l-5-8M37 18l-4-8M41 13l-3-7M22 30l6 0M27 27l7 0M32 23l7-1M37 18l6-2M41 13l5-2" stroke="#e8e8e8" stroke-width="2.2" stroke-linecap="round" fill="none"/>',
    AUS: `<rect width="60" height="40" fill="#012169"/>${UJ()}${star(15, 31, 5)}${star(47, 30, 2.6)}${star(40, 18, 2.6)}${star(47, 8, 2.6)}${star(53, 16, 2.2)}`,
    FIJ: `<rect width="60" height="40" fill="#68BFE5"/>${UJ()}<path d="M38 10h14v12c0 6-7 9-7 9s-7-3-7-9z" fill="#fff" stroke="#C8102E" stroke-width="1.2"/><path d="M38 14h14" stroke="#C8102E" stroke-width="3"/>`,
    RSA: '<rect width="60" height="40" fill="#fff"/><path d="M0 0H60V13H24Z" fill="#E03C31"/><path d="M0 40H60V27H24Z" fill="#001489"/><path d="M0 4L22 20L0 36Z" fill="#FFB81C"/><path d="M0 0L26 16H60V24H26L0 40V35L22 20L0 5Z" fill="#007749"/><path d="M0 7L18 20L0 33Z" fill="#000"/>',
    ARG: `<rect width="60" height="40" fill="#74ACDF"/><rect y="13.3" width="60" height="13.4" fill="#fff"/><circle cx="30" cy="20" r="4.2" fill="#F6B40E" stroke="#85340A" stroke-width=".6"/>`,
    GEO: '<rect width="60" height="40" fill="#fff"/><path d="M30 0V40M0 20H60" stroke="#E8112D" stroke-width="7"/><path d="M15 6v8M11 10h8M45 6v8M41 10h8M15 26v8M11 30h8M45 26v8M41 30h8" stroke="#E8112D" stroke-width="2.6"/>',
    TGA: '<rect width="60" height="40" fill="#C10000"/><rect width="26" height="20" fill="#fff"/><path d="M13 4V16M7 10H19" stroke="#C10000" stroke-width="4"/>',
    SAM: `<rect width="60" height="40" fill="#CE1126"/><rect width="30" height="20" fill="#002B7F"/>${star(15, 5, 2.4)}${star(10, 10, 2.4)}${star(20, 9, 2.4)}${star(15, 16, 2.6)}`,
    URU: `<rect width="60" height="40" fill="#fff"/>${[1, 3, 5, 7].map((i) => `<rect y="${i * 4.44}" width="60" height="4.44" fill="#0038A8"/>`).join('')}<rect width="24" height="22" fill="#fff"/><circle cx="12" cy="11" r="6" fill="#FCD116" stroke="#7B3F00" stroke-width=".6"/>`,
    COD: `<rect width="60" height="40" fill="#007FFF"/><path d="M0 40L60 0V8L12 40Z" fill="#F7D618"/><path d="M0 37L56 0H60V3L4 40H0Z" fill="#CE1021"/>${star(11, 10, 6, '#F7D618')}`,
  };
  const FR = () => !!(R.I18n && R.I18n.lang === 'fr');
  const COUNTRY_FR = { FRA: 'France', ENG: 'Angleterre', IRL: 'Irlande', SCO: 'Écosse', WAL: 'Pays de Galles', RSA: 'Afrique du Sud', NZL: 'Nouvelle-Zélande', AUS: 'Australie', ARG: 'Argentine', JPN: 'Japon', FIJ: 'Fidji', ITA: 'Italie', GEO: 'Géorgie', TGA: 'Tonga', SAM: 'Samoa', URU: 'Uruguay', MDA: 'Moldavie', COD: 'RD Congo' };
  const POSITION_FR = { PR: 'Pilier', HK: 'Talonneur', LK: 'Deuxième ligne', FL: 'Troisième ligne aile', N8: 'Numéro 8', SH: 'Demi de mêlée', FH: 'Demi d’ouverture', CE: 'Centre', WG: 'Ailier', FB: 'Arrière' };
  const POS_FR = { PR: 'PIL', HK: 'TAL', LK: '2L', FL: '3L', N8: 'N8', SH: 'DM', FH: 'DO', CE: 'CE', WG: 'AIL', FB: 'ARR' };
  const posAbbr = (p) => (FR() && POS_FR[p]) || p;
  const COUNTRY_EN = { FRA: 'France', ENG: 'England', IRL: 'Ireland', SCO: 'Scotland', WAL: 'Wales', RSA: 'South Africa', NZL: 'New Zealand', AUS: 'Australia', ARG: 'Argentina', JPN: 'Japan', FIJ: 'Fiji', ITA: 'Italy', GEO: 'Georgia', TGA: 'Tonga', SAM: 'Samoa', URU: 'Uruguay', MDA: 'Moldova', COD: 'DR Congo' };
  const POSITION_EN = { PR: 'Prop', HK: 'Hooker', LK: 'Lock', FL: 'Flanker', N8: 'Number 8', SH: 'Scrum-half', FH: 'Fly-half', CE: 'Centre', WG: 'Wing', FB: 'Full-back' };
  // real national flags (assets/flags/<NAT>.svg, from flagcdn.com, public domain); drawn fallback for anything else
  const REAL_FLAGS = new Set(['FRA', 'NZL', 'RSA', 'ARG', 'ENG', 'FIJ', 'AUS', 'SCO', 'IRL', 'JPN', 'ITA', 'GEO', 'WAL', 'TGA', 'SAM', 'URU', 'MDA', 'COD']);
  function flag(nat) {
    if (REAL_FLAGS.has(nat)) return `<img class="flag" src="assets/flags/${nat}.svg" alt="${esc(nat)}" draggable="false" style="object-fit:cover">`;
    const body = FLAGS[nat] || `<rect width="60" height="40" fill="#556"/><text x="30" y="25" font-size="12" text-anchor="middle" fill="#fff" font-family="sans-serif" font-weight="700">${esc(nat || '?')}</text>`;
    return `<svg class="flag" viewBox="0 0 60 40" preserveAspectRatio="none">${body}</svg>`;
  }

  // ---------- club crest: a shield in the club colours ----------
  // real club emblems (assets/crests/<id>.svg|png, from Wikipedia); the drawn shield is the fallback
  const REAL_CRESTS = { toulouse: 'svg', bordeaux: 'svg', larochelle: 'svg', lyon: 'png', toulon: 'png', racing: 'svg', stadefrancais: 'png',
    montpellier: 'svg', clermont: 'svg', castres: 'png', bayonne: 'svg', perpignan: 'png', vannes: 'svg', pau: 'png' };
  function crest(team) {
    if (!team) return '';
    if (REAL_CRESTS[team.id]) return `<img class="crest crest-real" src="assets/crests/${team.id}.${REAL_CRESTS[team.id]}" alt="${esc(team.short || '')}" draggable="false" style="object-fit:contain">`;
    const c = team.colors || {}, p = c.primary || '#444', s = c.secondary || '#fff';
    const txt = (team.short || '').slice(0, 3), tc = c.text || (p.toLowerCase() === s.toLowerCase() ? '#fff' : s);
    return `<svg class="crest" viewBox="0 0 40 46"><path d="M20 1L38 7V22C38 34 30 41 20 45C10 41 2 34 2 22V7Z" fill="${p}" stroke="${s}" stroke-width="2.4"/>
      <path d="M20 4L35 9V14H5V9Z" fill="${s}" opacity=".85"/><text x="20" y="31" font-size="11.5" text-anchor="middle" font-family="'Bebas Neue',Impact,sans-serif" fill="${tc}" letter-spacing=".5">${esc(txt)}</text></svg>`;
  }
  const teamOf = (c) => (c.teamId && R.teamById ? R.teamById(c.teamId) : null);

  // ---------- card ----------
  // FC-style shield: rating + position (abbreviated) top-left over the flag and club crest, the player large on the right,
  // his name under the photo, then a two-column stat block (3 + 2, abbreviated labels) and the competition at the tip.
  const STATS_EN = [['pac', 'PAC', 'Pace'], ['pow', 'POW', 'Power'], ['tac', 'TAC', 'Tackling'], ['han', 'HAN', 'Handling'], ['kic', 'KIC', 'Kicking']];
  const STATS_FR = [['pac', 'VIT', 'Vitesse'], ['pow', 'PUI', 'Puissance'], ['tac', 'PLA', 'Plaquage'], ['han', 'MAI', 'Jeu de mains'], ['kic', 'PIE', 'Jeu au pied']];
  const hash = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  function tier(c) { return c.rarity === 'icon' ? 'icon' : c.rarity === 'gold' && c.ovr >= 90 ? 'elite' : c.rarity; }
  const TIER_EN = { bronze: 'Bronze', silver: 'Silver', gold: 'Gold', elite: 'Gold Rare', icon: 'Icon' };
  const TIER_FR = { bronze: 'Bronze', silver: 'Argent', gold: 'Or', elite: 'Or rare', icon: 'Légende' };
  function surnameOf(name) { const parts = name.split(' '); return parts.length > 1 && parts[parts.length - 1].length > 2 ? parts.slice(1).join(' ') : name; }
  // the card outline (100 x 140): notched top corners, a shoulder dip, straight sides, shield tip. Same points as --shape in cards.css.
  const SHAPE = 'M0 8.5L2.2 8.21L4.25 7.36L6.01 6.01L7.36 4.25L8.21 2.2L8.5 0L34 0L38 1.6L62 1.6L66 0L91.5 0L91.79 2.2L92.64 4.25L93.99 6.01L95.75 7.36L97.8 8.21L100 8.5L100 102L99.47 106.57L97.96 110.79L95.56 114.69L92.37 118.3L88.48 121.64L84 124.75L79.02 127.65L73.63 130.37L67.94 132.94L62.04 135.38L56.03 137.72L50 140L43.97 137.72L37.96 135.38L32.06 132.94L26.37 130.37L20.98 127.65L16 124.75L11.52 121.64L7.63 118.3L4.44 114.69L2.04 110.79L0.53 106.57L0 102Z';
  // engraved lines drawn over the plate: inner outline, name rule, stat divider (non-scaling 1px strokes, crisp at every size)
  const LINES = `<svg class="rc-lines" viewBox="0 0 100 140" preserveAspectRatio="none" aria-hidden="true">
    <path class="l-in" d="${SHAPE}" transform="translate(50 70) scale(.9 .925) translate(-50 -70)"/>
    <path class="l-rule" d="M16 98.4H84"/><path class="l-div" d="M50 101.6V123.4"/></svg>`;

  // small gold laurel badge used where an icon has no club
  const ICON_BADGE = `<svg class="crest crest-icon" viewBox="0 0 40 46" aria-hidden="true"><path d="M20 1L38 7V22C38 34 30 41 20 45C10 41 2 34 2 22V7Z" fill="#14100a" stroke="#E8B64C" stroke-width="2.4"/>
    ${[0, 1, 2, 3, 4].map((i) => `<ellipse cx="${11.5 - i * 0.2}" cy="${34 - i * 4.6}" rx="1.9" ry="3.4" transform="rotate(${-30 + i * 9} ${11.5 - i * 0.2} ${34 - i * 4.6})" fill="#E8B64C"/><ellipse cx="${28.5 + i * 0.2}" cy="${34 - i * 4.6}" rx="1.9" ry="3.4" transform="rotate(${30 - i * 9} ${28.5 + i * 0.2} ${34 - i * 4.6})" fill="#E8B64C"/>`).join('')}
    ${star(20, 23, 6.5, '#f5d58a')}</svg>`;

  // stylised player bust in the team's jersey, shown until the portrait has loaded (or if WebGL is missing)
  function bust(c, t) {
    const icon = c.rarity === 'icon';
    const p = icon ? '#2a2418' : (t && t.colors.primary) || (c.colors && c.colors.primary) || '#556';
    const s2 = icon ? '#d9b65c' : (t && t.colors.secondary) || (c.colors && c.colors.secondary) || '#ddd';
    const h = hash(c.name), id = 'b' + h.toString(36);
    const pat = ['band', 'hoops', 'v', 'plain', 'yoke'][h % 5];
    const hair = ['M33 30 Q35 14 50 13 Q66 14 67 30 Q62 21 50 21 Q38 21 33 30Z', 'M34 27 Q38 15 50 15 Q62 15 66 27 Q60 24 50 24 Q40 24 34 27Z', 'M32 33 Q30 11 50 10 Q71 11 68 33 Q66 20 50 19 Q35 20 32 33Z', ''][(h >> 4) % 4];
    const stripes = pat === 'hoops' ? [74, 84, 94].map((y) => `<rect x="0" y="${y}" width="100" height="5" fill="${s2}"/>`).join('')
      : pat === 'band' ? `<rect x="0" y="80" width="100" height="8" fill="${s2}"/>`
      : pat === 'v' ? `<path d="M30 64 L50 86 L70 64 L64 64 L50 79 L36 64Z" fill="${s2}"/>`
      : pat === 'yoke' ? `<path d="M0 68 Q50 80 100 68 L100 62 L0 62Z" fill="${s2}"/>` : '';
    return `<svg viewBox="0 0 100 100" class="rc-bust" aria-hidden="true"><defs>
      <linearGradient id="${id}k" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity=".45"/><stop offset=".35" stop-color="#000" stop-opacity="0"/><stop offset=".65" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></linearGradient>
      <linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2f3d"/><stop offset="1" stop-color="#0d1018"/></linearGradient>
      <radialGradient id="${id}r" cx=".65" cy=".3" r=".6"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
      <clipPath id="${id}c"><path d="M4 100 Q6 74 22 68 Q34 63 40 60 L60 60 Q66 63 78 68 Q94 74 96 100Z"/></clipPath></defs>
      <path d="M41 50 L41 62 Q50 67 59 62 L59 50Z" fill="url(#${id}s)"/>
      <g clip-path="url(#${id}c)"><rect width="100" height="100" fill="${p}"/>${stripes}<rect width="100" height="100" fill="url(#${id}k)"/><rect width="100" height="100" fill="url(#${id}r)"/></g>
      <path d="M38 60 Q50 70 62 60 L60 58 Q50 66 40 58Z" fill="${s2}"/>
      <path d="M50 15 C62 15 66.5 24.5 66 35 C65.5 44.5 61 51.5 54 54.5 L46 54.5 C39 51.5 34.5 44.5 34 35 C33.5 24.5 38 15 50 15Z" fill="url(#${id}s)"/>
      <ellipse cx="34.5" cy="37" rx="2.6" ry="4.5" fill="#1a1e29"/><ellipse cx="65.5" cy="37" rx="2.6" ry="4.5" fill="#1a1e29"/>
      ${hair ? `<path d="${hair}" fill="#07090e"/>` : ''}
      <ellipse cx="56" cy="28" rx="6" ry="9" fill="#fff" opacity=".07"/>
</svg>`;
  }

  // twinkles around gold / elite / icon cards: seeded by the name so a card always sparkles the same way
  function sparks(c, tr) {
    const n = tr === 'gold' ? 5 : tr === 'elite' ? 8 : tr === 'icon' ? 7 : 0;
    if (!n) return '';
    let h = hash(c.name + tr), out = '';
    const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) % 10000) / 10000;
    for (let i = 0; i < n; i++) {
      // along the rim: alternate left / right edges, a few on the top and the shoulders
      const side = i % 4, t = rnd();
      const [x, y] = side === 0 ? [-3 + rnd() * 8, 8 + t * 60] : side === 1 ? [95 + rnd() * 8, 8 + t * 60] : side === 2 ? [10 + t * 80, -3 + rnd() * 6] : [8 + t * 84, 70 + rnd() * 18];
      out += `<i style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%;--s:${(0.6 + rnd() * 0.8).toFixed(2)};animation-delay:${(rnd() * 3.2).toFixed(2)}s"></i>`;
    }
    return `<div class="rc-sparks" aria-hidden="true">${out}</div>`;
  }

  // card markup. opts: { flippable, size } — size is a CSS length for --w
  function html(c, extra = '', opts = {}) {
    const STATS = FR() ? STATS_FR : STATS_EN, TIER_LABEL = FR() ? TIER_FR : TIER_EN;
    const t = teamOf(c), tr = tier(c), icon = c.rarity === 'icon';
    const colors = icon ? { primary: '#b8891d', secondary: '#f5d77a' } : (t && t.colors) || c.colors || { primary: '#556', secondary: '#ccd' };
    const surname = surnameOf(c.name);
    // upgrade level (upgrade.js): chevron pips under the badges
    const lvl = c.lv ? `<div class="rc-lv" title="${FR() ? `Niveau ${c.lv} · +${c.lv} sur chaque stat` : `Level ${c.lv} · +${c.lv} on every stat`}" aria-label="${FR() ? 'Niveau' : 'Level'} ${c.lv}">${Array.from({ length: (R.Upgrade && R.Upgrade.MAX) || 5 }, (_, i) => `<i class="${i < c.lv ? 'on' : ''}"></i>`).join('')}</div>` : '';
    const nk = Math.min(1, 9.5 / Math.max(6, surname.length));
    const cell = ([k, l]) => `<div class="rc-stat"><b>${c[k] ?? '–'}</b><span>${l}</span></div>`;
    const league = icon ? (FR() ? 'LÉGENDE' : 'ICON') : t && t.league === 'top14' ? 'TOP 14' : t && t.league === 'intl' ? 'TEST RUGBY' : '';
    const back = `<div class="rc-face rc-back"><div class="rc-bezel"></div><div class="rc-plate"><div class="rc-tex"></div>
        <div class="rc-bk"><div class="rc-bk-top"><div class="rc-bk-ovr"><b>${c.ovr}</b><span>${esc(posAbbr(c.pos))}</span></div><div class="rc-bk-id"><div class="rc-bk-name">${esc(c.name)}</div>
        <div class="rc-bk-sub">${flag(c.nat)}<span>${esc(c.nat || '')}</span>${!icon && t && t.league !== 'intl' ? crest(t) : ''}<span>${esc(icon ? (c.era || '') : t ? t.short || '' : '')}</span></div></div></div>
        <ul class="rc-bars">${STATS.map(([k, l], i) => `<li style="--i:${i};--v:${(c[k] || 0) / 100}"><span>${l}</span><i><u></u></i><b>${c[k] ?? '–'}</b></li>`).join('')}</ul>
        ${c.blurb ? `<p class="rc-bk-blurb">${esc(c.blurb)}</p>` : `<p class="rc-bk-blurb">${esc(c.team || '')}</p>`}
        <div class="rc-bk-tier">${TIER_LABEL[tr]} · ${c.ovr} ${FR() ? 'GÉN' : 'OVR'}${c.lv ? ` · ${FR() ? 'NIV' : 'LV'} ${c.lv}` : ''}</div></div></div></div>`;
    return `<div class="rc rc-${tr}${opts.flippable ? ' rc-flippable' : ''}${c.lv ? ' rc-up' : ''}" style="--c1:${colors.primary};--c2:${colors.secondary || '#fff'};--nk:${nk}${opts.size ? `;--w:${opts.size}` : ''}" data-id="${esc(c.id || '')}">
      <div class="rc-inner">
        <div class="rc-face rc-front"><div class="rc-bezel"></div><div class="rc-plate">
          <div class="rc-tex"></div><div class="rc-fx"></div>
          <div class="rc-art">${bust(c, t)}<img class="rc-photo" data-pid="${esc(c.id || '')}" alt="" decoding="async" draggable="false"></div>
          ${LINES}
          <div class="rc-left"><div class="rc-ovr">${c.ovr}</div><div class="rc-pos">${esc(posAbbr(c.pos))}</div>
            <div class="rc-nat">${flag(c.nat)}</div>${icon || (t && t.league === 'intl') ? '' : `<div class="rc-club">${t ? crest(t) : ''}</div>`}${lvl}</div>
          <div class="rc-name" title="${esc(c.name)}">${esc(surname)}</div>
          <div class="rc-stats"><div class="rc-col">${STATS.slice(0, 3).map(cell).join('')}</div><div class="rc-col">${STATS.slice(3).map(cell).join('')}</div></div>
          ${league ? `<div class="rc-lg">${league}</div>` : ''}
          ${R.Income ? `<div class="rc-inc"><i></i>+${Math.round(R.Income.rateOf(c) * 3600)}/h</div>` : ''}
        </div><div class="rc-glare"></div>${sparks(c, tr)}</div>
        ${opts.flippable ? back : ''}
      </div>${extra}</div>`;
  }

  // hover tilt + moving glare (fine pointers); click flips cards marked rc-flippable
  if (typeof document !== 'undefined') {
    // Photo reveal is load-gated: portraits.js sets .has-photo when it assigns a src, but the
    // bust stays on top until the image has really decoded (.ph-on). A photo that fails to
    // load hands the art slot back to the bust instead of leaving an empty hole.
    const photoOk = (img) => { const rc = img.closest('.rc'); if (rc) rc.classList.add('ph-on'); };
    const photoFail = (img) => { const rc = img.closest('.rc'); if (rc) { rc.classList.remove('has-photo', 'ph-on'); img.removeAttribute('src'); } };
    const isPhoto = (t) => !!(t && t.tagName === 'IMG' && t.classList.contains('rc-photo'));
    document.addEventListener('load', (e) => { if (isPhoto(e.target)) photoOk(e.target); }, true);
    document.addEventListener('error', (e) => { if (isPhoto(e.target)) photoFail(e.target); }, true);
    // catch images that were already decoded before the listeners went up (cache)
    const sweepPhotos = () => document.querySelectorAll('img.rc-photo').forEach((img) => { if (img.complete) (img.naturalWidth ? photoOk : photoFail)(img); });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sweepPhotos);
    else sweepPhotos();
    if (matchMedia('(hover: hover)').matches) {
      document.addEventListener('pointermove', (e) => {
        const card = e.target.closest && e.target.closest('.rc');
        if (!card || card.closest('.no-tilt')) return;
        const r = card.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        card.style.setProperty('--rx', ((0.5 - y) * 18).toFixed(1) + 'deg');
        card.style.setProperty('--ry', ((x - 0.5) * 22).toFixed(1) + 'deg');
        card.style.setProperty('--mx', (x * 100).toFixed(0) + '%');
        card.style.setProperty('--my', (y * 100).toFixed(0) + '%');
        card.classList.add('is-tilting');
      });
      document.addEventListener('pointerout', (e) => {
        const card = e.target.closest && e.target.closest('.rc');
        if (card && !card.contains(e.relatedTarget)) { card.classList.remove('is-tilting'); card.style.setProperty('--rx', '0deg'); card.style.setProperty('--ry', '0deg'); }
      });
    }
    document.addEventListener('click', (e) => {
      const card = e.target.closest && e.target.closest('.rc-flippable');
      if (card) card.classList.toggle('is-flipped');
    });
  }

  R.Cards = { html, flag, crest, tier, bust, surnameOf, SHAPE, WALKOUT_MIN: 86, teamOf, posAbbr,
    get TIER_LABEL() { return FR() ? TIER_FR : TIER_EN; }, get COUNTRY() { return FR() ? COUNTRY_FR : COUNTRY_EN; }, get POSITION() { return FR() ? POSITION_FR : POSITION_EN; } };
})(globalThis);
