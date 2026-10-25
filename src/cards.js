// FUT-style player cards: flags, club crests, card markup, hover tilt, and the walkout reveal for 86+ players.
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
  const COUNTRY = { FRA: 'France', ENG: 'England', IRL: 'Ireland', SCO: 'Scotland', WAL: 'Wales', RSA: 'South Africa', NZL: 'New Zealand', AUS: 'Australia', ARG: 'Argentina', JPN: 'Japan', FIJ: 'Fiji', ITA: 'Italy', GEO: 'Georgia', TGA: 'Tonga', SAM: 'Samoa', URU: 'Uruguay', MDA: 'Moldova', COD: 'DR Congo' };
  const POSITION = { PR: 'Prop', HK: 'Hooker', LK: 'Lock', FL: 'Flanker', N8: 'Number 8', SH: 'Scrum-half', FH: 'Fly-half', CE: 'Centre', WG: 'Wing', FB: 'Full-back' };
  function flag(nat) {
    const body = FLAGS[nat] || `<rect width="60" height="40" fill="#556"/><text x="30" y="25" font-size="12" text-anchor="middle" fill="#fff" font-family="sans-serif" font-weight="700">${esc(nat || '?')}</text>`;
    return `<svg class="flag" viewBox="0 0 60 40" preserveAspectRatio="none">${body}</svg>`;
  }

  // ---------- club crest: a shield in the club colours ----------
  function crest(team) {
    if (!team) return '';
    const c = team.colors || {}, p = c.primary || '#444', s = c.secondary || '#fff';
    const txt = (team.short || '').slice(0, 3), tc = c.text || (p.toLowerCase() === s.toLowerCase() ? '#fff' : s);
    return `<svg class="crest" viewBox="0 0 40 46"><path d="M20 1L38 7V22C38 34 30 41 20 45C10 41 2 34 2 22V7Z" fill="${p}" stroke="${s}" stroke-width="2.4"/>
      <path d="M20 4L35 9V14H5V9Z" fill="${s}" opacity=".85"/><text x="20" y="31" font-size="11.5" text-anchor="middle" font-family="'Bebas Neue',Impact,sans-serif" fill="${tc}" letter-spacing=".5">${esc(txt)}</text></svg>`;
  }
  const teamOf = (c) => (c.teamId && R.teamById ? R.teamById(c.teamId) : null);

  // ---------- card ----------
  const STATS = [['pac', 'PAC'], ['pow', 'POW'], ['tac', 'TAC'], ['han', 'HAN'], ['kic', 'KIC']];
  const photoOf = (c) => (R.PHOTOS || {})[c.name];
  const silhouette = `<svg class="sil" viewBox="0 0 80 90"><circle cx="40" cy="22" r="15"/><path d="M8 90 Q10 46 40 42 Q70 46 72 90Z"/></svg>`;
  function tier(c) { return c.rarity === 'icon' ? 'icon' : c.rarity === 'gold' && c.ovr >= 90 ? 'gold elite' : c.rarity; }
  function html(c, extra = '') {
    const t = teamOf(c), ph = photoOf(c);
    const surname = c.name.split(' ').slice(-1)[0].length > 3 ? c.name.replace(/^(\S+)\s+/, '') : c.name;
    const clubBadge = c.rarity === 'icon' ? `<span class="cf-iconmark">ICON</span>` : t ? crest(t) : '';
    return `<div class="card ${tier(c)}" style="--c1:${(c.colors || {}).primary || '#555'};--c2:${(c.colors || {}).secondary || '#ddd'}">
      <div class="cf"><div class="cf-bg"></div>
        <div class="cf-photo">${ph ? `<img src="${esc(ph)}" alt="" loading="lazy" onerror="this.replaceWith(document.createRange().createContextualFragment('${silhouette.replace(/"/g, '&quot;')}'))">` : silhouette}</div>
        <div class="cf-left"><div class="cf-ovr">${c.ovr}</div><div class="cf-pos">${esc(c.pos)}</div>${flag(c.nat)}${clubBadge}</div>
        <div class="cf-name" title="${esc(c.name)}">${esc(surname)}</div>
        <div class="cf-stats">${STATS.map(([k, l]) => `<div><b>${c[k] ?? '–'}</b><span>${l}</span></div>`).join('')}</div>
        <div class="cf-glare"></div>
      </div>${extra}</div>`;
  }

  // hover tilt + glare on any card with a fine pointer
  if (typeof document !== 'undefined' && matchMedia('(hover: hover)').matches) {
    document.addEventListener('pointermove', (e) => {
      const card = e.target.closest && e.target.closest('.card');
      if (!card || card.closest('.flip:not(.done)')) return;
      const r = card.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      card.style.setProperty('--rx', ((0.5 - y) * 16).toFixed(1) + 'deg');
      card.style.setProperty('--ry', ((x - 0.5) * 18).toFixed(1) + 'deg');
      card.style.setProperty('--gx', (x * 100).toFixed(0) + '%');
      card.style.setProperty('--gy', (y * 100).toFixed(0) + '%');
      card.classList.add('tilt');
    });
    document.addEventListener('pointerout', (e) => {
      const card = e.target.closest && e.target.closest('.card');
      if (card && !card.contains(e.relatedTarget)) card.classList.remove('tilt');
    });
  }

  // ---------- walkout: 3 info screens (nation, position, club) then the card ----------
  const WALKOUT_MIN = 86;
  function walkout(c, audio) {
    return new Promise((resolve) => {
      const t = teamOf(c), icon = c.rarity === 'icon';
      const el = document.createElement('div');
      el.className = `walkout w-${icon ? 'icon' : c.ovr >= 90 ? 'elite' : 'gold'}`;
      const club = icon
        ? `<div class="wk-big wk-icon">ICON</div><div class="wk-label">Legend · ${esc(c.era || '')}</div>`
        : t && t.league === 'top14'
          ? `<div class="wk-crest">${crest(t)}</div><div class="wk-label">${esc(t.name)}</div>`
          : t ? `<div class="wk-crest">${crest(t)}</div><div class="wk-label">${esc(t.name)}</div>` : `<div class="wk-big">—</div><div class="wk-label">No club</div>`;
      const steps = [
        `<div class="wk-kicker">Nationality</div><div class="wk-flag">${flag(c.nat)}</div><div class="wk-label">${esc(COUNTRY[c.nat] || c.nat)}</div>`,
        `<div class="wk-kicker">Position</div><div class="wk-big">${esc(c.pos)}</div><div class="wk-label">${esc(POSITION[c.pos] || c.pos)}</div>`,
        `<div class="wk-kicker">${icon ? 'Status' : t && t.league !== 'top14' ? 'Team' : 'Club'}</div>${club}`,
      ];
      el.innerHTML = `<div class="wk-rays"></div><div class="wk-flare"></div><div class="wk-stage"></div><div class="wk-dots">${steps.map(() => '<i></i>').join('')}<i></i></div><div class="wk-hint">Click to continue</div>`;
      document.body.appendChild(el);
      const stage = el.querySelector('.wk-stage'), dots = el.querySelectorAll('.wk-dots i');
      let i = -1;
      const next = () => {
        i++;
        dots.forEach((d, k) => d.classList.toggle('on', k <= i));
        if (i < steps.length) {
          stage.innerHTML = `<div class="wk-step">${steps[i]}</div>`;
          if (audio) audio.play(i === 0 ? 'reveal_gold' : 'card_flip');
        } else if (i === steps.length) {
          el.classList.add('final');
          stage.innerHTML = `<div class="wk-step wk-card">${html(c)}<div class="wk-fullname">${esc(c.name)}</div></div>`;
          stage.querySelector('.card').classList.add('shine');
          if (audio) audio.play('reveal_' + c.rarity);
          el.querySelector('.wk-hint').textContent = 'Click to add to your club';
        } else {
          el.classList.add('out');
          el.onclick = null;
          setTimeout(() => { el.remove(); resolve(); }, 350);
        }
      };
      el.onclick = next;
      // intro: a short build-up before the first screen
      stage.innerHTML = `<div class="wk-step wk-intro"><div class="wk-kicker">Walkout</div><div class="wk-big">${c.ovr}+</div></div>`.replace(`${c.ovr}+`, icon ? 'ICON' : '★');
      el.onclick = null;
      setTimeout(() => { el.onclick = next; next(); }, 1300);
    });
  }

  R.Cards = { html, flag, crest, walkout, WALKOUT_MIN, COUNTRY, POSITION };
})(globalThis);
