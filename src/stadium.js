// HOME GROUND + CLUB IDENTITY (My Club). The stadium is bought piece by piece with credits; every level adds
// capacity and a club income bonus (R.Income multiplies its rate by 1 + Stadium.bonus()). The identity is the
// club's name, short name and colours, used by R.myClubTeam (data.js) for menus, kits and the scoreboard.
// State: Save.data.stadium = { featureId: level }, Save.data.club = { name, short, primary, secondary }.
// UI: Rugby.Stadium.html() / ClubId.html() render the My Club folds; bind(el) wires their buttons (ui.js calls both).
(function (root) {
  'use strict';
  const R = root.Rugby = root.Rugby || {};
  const tr = (f, e, v) => (R.I18n ? R.I18n.tr(f, e, v) : e);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------- identity ----------
  const COLORS = ['#111A2E', '#0A0E1A', '#E8B64C', '#E5484D', '#3B6CFF', '#F4EFE6', '#7A1F2B', '#1F5C3A', '#5B2A86', '#2B2F36'];
  const DEF = { name: '', short: '', primary: '#111A2E', secondary: '#E8B64C' };
  const clean = (s, max) => String(s || '').replace(/[^\p{L}\p{N} '’.\-&]/gu, '').replace(/\s+/g, ' ').trim().slice(0, max);
  const ClubId = {
    COLORS,
    get() { const d = R.Save && R.Save.data.club; return Object.assign({}, DEF, d && typeof d === 'object' ? d : {}); },
    name() { return this.get().name || tr('Mon club', 'My Club'); },
    short() { const c = this.get(); return (c.short || (c.name ? c.name.replace(/[^\p{L}]/gu, '').slice(0, 3) : tr('MC', 'MYC'))).toUpperCase(); },
    save(patch) {
      const c = Object.assign(this.get(), patch);
      c.name = clean(c.name, 24); c.short = clean(c.short, 4).replace(/\s/g, '').toUpperCase();
      if (!COLORS.includes(c.primary)) c.primary = DEF.primary;
      if (!COLORS.includes(c.secondary)) c.secondary = DEF.secondary;
      R.Save.set('club', c);
    },
  };

  // ---------- stadium ----------
  // cost per level, income bonus per level (fraction), seats per level
  const F = (id, fr, en, dfr, den, cost, bonus, seats, req) => ({ id, get name() { return tr(fr, en); }, get desc() { return tr(dfr, den); }, cost, bonus, seats: seats || [], req });
  const FEATURES = [
    F('main', 'Tribune principale', 'Main stand', 'La tribune d’honneur, face aux caméras', 'The grandstand facing the cameras', [600, 1800, 4500], [0.03, 0.03, 0.04], [3000, 3000, 4000]),
    F('opp', 'Tribune opposée', 'Opposite stand', 'Le long de l’autre touche', 'Along the far touchline', [500, 1500, 3800], [0.02, 0.03, 0.03], [2000, 2000, 3000]),
    F('ends', 'Virages', 'End stands', 'Derrière les poteaux, là où chantent les supporters', 'Behind the posts, where the songs start', [700, 2000, 5000], [0.02, 0.03, 0.04], [2000, 3000, 3000]),
    F('roof', 'Toit', 'Roof', 'Couvre la tribune principale', 'Covers the main stand', [4000], [0.04], [], { main: 2 }),
    F('vip', 'Loges VIP', 'Hospitality boxes', 'Vitrées, dans la tribune principale', 'Glass boxes in the main stand', [1500, 4500], [0.04, 0.05], [200, 300], { main: 1 }),
    F('lights', 'Projecteurs', 'Floodlights', 'Pour les matchs en nocturne', 'For night games', [900, 2600], [0.02, 0.03]),
    F('screen', 'Écran géant', 'Big screen', 'Ralentis et score pour tout le stade', 'Replays and the score for the whole ground', [1400], [0.03], [], { ends: 1 }),
    F('pitch', 'Pelouse hybride', 'Hybrid pitch', 'Une herbe impeccable toute la saison', 'A perfect surface all season', [600, 2000], [0.01, 0.02]),
    F('shop', 'Boutique du club', 'Club shop', 'Maillots, écharpes, ballons', 'Shirts, scarves, balls', [800, 2400], [0.04, 0.04]),
    F('bar', 'Club-house', 'Clubhouse', 'La buvette d’avant et d’après-match', 'The bar before and after the game', [500, 1600], [0.02, 0.03]),
    F('museum', 'Musée du club', 'Club museum', 'Maillots et trophées d’hier', 'Old shirts and trophies', [2600], [0.03]),
    F('statue', 'Statue de légende', 'Legend statue', 'Devant l’entrée principale', 'Outside the main gate', [1500], [0.02]),
    F('gym', 'Centre d’entraînement', 'Training centre', 'Salle de muscu et terrain annexe', 'Gym and a training pitch', [1000, 3000], [0.02, 0.03]),
    F('parking', 'Parking & bus', 'Car park & bus', 'Le bus du club et de la place pour tous', 'The team bus and room for everyone', [400], [0.01]),
  ];
  const BASE_SEATS = 1500;
  const lv = (id) => { const s = R.Save && R.Save.data.stadium; return (s && s[id]) | 0; };
  const sum = (f, n, k) => f[k].slice(0, n).reduce((a, b) => a + b, 0);
  const Stadium = {
    FEATURES, lv,
    bonus() { return FEATURES.reduce((a, f) => a + sum(f, lv(f.id), 'bonus'), 0); },
    maxBonus() { return FEATURES.reduce((a, f) => a + sum(f, f.cost.length, 'bonus'), 0); },
    seats() { return FEATURES.reduce((a, f) => a + sum(f, lv(f.id), 'seats'), BASE_SEATS); },
    built() { return FEATURES.reduce((a, f) => a + lv(f.id), 0); },
    total() { return FEATURES.reduce((a, f) => a + f.cost.length, 0); },
    locked(f) { return f.req ? Object.keys(f.req).find((k) => lv(k) < f.req[k]) || null : null; },
    next(f) { const n = lv(f.id); return n < f.cost.length ? f.cost[n] : null; },
    buy(id) {
      const f = FEATURES.find((x) => x.id === id), cost = f && this.next(f);
      if (!cost || this.locked(f)) return false;
      if (R.Income) R.Income.settle();   // bank what was earned at the old rate first
      const s = Object.assign({}, R.Save.data.stadium || {});
      if (!R.Save.spend(cost)) return false;
      s[id] = lv(id) + 1; R.Save.set('stadium', s);
      return true;
    },
  };

  // ---------- the drawing: an oblique view of the ground, built from the levels ----------
  function svg() {
    const L = Object.fromEntries(FEATURES.map((f) => [f.id, lv(f.id)]));
    const id = ClubId.get(), pc = id.primary, sc = id.secondary;
    const o = [];
    const pts = (a) => a.map((p) => p.map((v) => Math.round(v * 10) / 10).join(',')).join(' ');
    const P = (a, fill, extra) => o.push(`<polygon points="${pts(a)}" fill="${fill}" ${extra || ''}/>`);
    const ghost = (a) => P(a, 'none', 'stroke="#F4EFE6" stroke-opacity=".18" stroke-dasharray="4 4"');
    const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const night = L.lights > 0;
    // pitch corners: far-left, far-right, near-right, near-left
    const FL = [200, 150], FR = [440, 150], NR = [520, 278], NL = [120, 278];
    o.push(`<defs>
      <linearGradient id="sdSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${night ? '#0A0E1A' : '#1B2A44'}"/><stop offset="1" stop-color="${night ? '#16233A' : '#3A5578'}"/></linearGradient>
      <linearGradient id="sdGround" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1A2A22"/><stop offset="1" stop-color="#0E1712"/></linearGradient>
      <linearGradient id="sdStand" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${pc}"/><stop offset="1" stop-color="#05070D"/></linearGradient>
      <linearGradient id="sdStandN" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${pc}"/><stop offset="1" stop-color="#05070D"/></linearGradient>
      <pattern id="sdCrowd" width="9" height="5" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="1" fill="${sc}" opacity=".75"/><circle cx="5" cy="3.4" r="1" fill="#F4EFE6" opacity=".55"/><circle cx="7.6" cy="1.2" r=".9" fill="#E5484D" opacity=".45"/></pattern>
      <pattern id="sdSeats" width="6" height="4" patternUnits="userSpaceOnUse"><rect width="6" height="1.2" fill="#000" opacity=".28"/></pattern>
      <radialGradient id="sdGlow"><stop offset="0" stop-color="#FFF6DC" stop-opacity=".9"/><stop offset=".35" stop-color="#FFE7A8" stop-opacity=".25"/><stop offset="1" stop-color="#FFE7A8" stop-opacity="0"/></radialGradient>
      <radialGradient id="sdPitchLight" cx=".5" cy=".55" r=".6"><stop offset="0" stop-color="#fff" stop-opacity="${night ? (L.lights > 1 ? .22 : .14) : .06}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
      <linearGradient id="sdGlass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#CFE0FF" stop-opacity=".85"/><stop offset="1" stop-color="#3B6CFF" stop-opacity=".55"/></linearGradient>
      <linearGradient id="sdRoof" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E4E7EC"/><stop offset="1" stop-color="#8E96A3"/></linearGradient>
      <filter id="sdSoft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3"/></filter>
    </defs>`);
    o.push(`<rect width="640" height="360" fill="url(#sdSky)"/>`);
    if (night) for (let i = 0; i < 26; i++) o.push(`<circle cx="${(i * 149) % 640}" cy="${(i * 37) % 70}" r="${i % 3 ? .6 : 1}" fill="#F4EFE6" opacity="${.25 + (i % 4) * .1}"/>`);
    // distant city line
    for (let i = 0; i < 20; i++) { const h = 10 + ((i * 47) % 26); o.push(`<rect x="${i * 33}" y="${92 - h}" width="28" height="${h}" fill="#0C1424" opacity=".8"/>`); }
    o.push(`<rect y="88" width="640" height="272" fill="url(#sdGround)"/>`);

    // oblique box: front face, lit top, shaded right side, ground shadow; windows as a grid on the front
    const box = (x, y, w, h, d, c, opt) => {
      const dx = d * 0.7, dy = d * 0.45, q = opt || {};
      o.push(`<polygon points="${x + 4},${y + h} ${x + w + dx + 6},${y + h - dy + 2} ${x + w + dx + 14},${y + h - dy + 8} ${x + 10},${y + h + 7}" fill="#000" opacity=".28" filter="url(#sdSoft)"/>`);
      o.push(`<polygon points="${x},${y} ${x + dx},${y - dy} ${x + w + dx},${y - dy} ${x + w},${y}" fill="${q.roof || shade(c, 1.25)}"/>`);
      o.push(`<polygon points="${x + w},${y} ${x + w + dx},${y - dy} ${x + w + dx},${y + h - dy} ${x + w},${y + h}" fill="${shade(c, .62)}"/>`);
      o.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`);
      o.push(`<rect x="${x}" y="${y}" width="${w}" height="2" fill="#fff" opacity=".08"/>`);
      if (q.win) {
        const [cols, rows, lit] = q.win, gw = (w - 8) / cols, gh = (h - (q.door ? 14 : 6)) / rows;
        for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
          const on = ((r * 7 + k * 3) % 5) < lit;
          o.push(`<rect x="${x + 4 + k * gw + 1}" y="${y + 4 + r * gh + 1}" width="${gw - 2.5}" height="${gh - 3}" fill="${on ? '#F2D58E' : '#1E2A3A'}" opacity="${on ? .9 : .85}"/>`);
        }
      }
      if (q.door) o.push(`<rect x="${x + w / 2 - 6}" y="${y + h - 11}" width="12" height="11" fill="#0A0E1A"/><rect x="${x + w / 2 - 6}" y="${y + h - 11}" width="12" height="2" fill="${sc}" opacity=".8"/>`);
    };
    const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16); const f = (v) => Math.max(0, Math.min(255, Math.round(v * k))); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };

    // training centre (top right): a second pitch and a glass-fronted performance centre
    if (L.gym) {
      P([[528, 96], [622, 96], [636, 128], [540, 128]], '#2C6A3B'); P([[528, 96], [622, 96], [636, 128], [540, 128]], 'none', 'stroke="#F4EFE6" stroke-opacity=".45"');
      box(546, 138, 62, 22, 14, '#5E6670', { win: [6, 2, 3], roof: '#7D858F' });
      if (L.gym > 1) box(580, 166, 44, 16, 10, '#4C545E', { win: [4, 1, 2] });
    } else ghost([[528, 96], [622, 96], [636, 132], [540, 132]]);
    // museum (top left): stone hall with a portico
    if (L.museum) {
      box(20, 116, 78, 32, 16, '#B9B09C', { roof: '#8F877A' });
      o.push(`<polygon points="16,116 102,116 59,102" fill="#CFC6B2"/><polygon points="16,116 102,116 59,102" fill="none" stroke="#8F877A" stroke-width="1"/>`);
      for (let i = 0; i < 6; i++) o.push(`<rect x="${25 + i * 13}" y="118" width="5" height="28" fill="#E3DCCB"/><rect x="${25 + i * 13 + 3.5}" y="118" width="1.5" height="28" fill="#9C9483"/>`);
      o.push(`<rect x="18" y="146" width="82" height="4" fill="#9C9483"/><rect x="52" y="132" width="14" height="14" fill="#2A2018"/>`);
    } else ghost([[16, 100], [100, 100], [100, 150], [16, 150]]);

    // main stand (far side): tiers, crowd, VIP glass, name board, roof
    const mh = [0, 30, 50, 70][L.main], mainTop = FL[1] - 8 - mh;
    const mainPoly = [[FL[0] - 30, FL[1] - 8], [FR[0] + 30, FR[1] - 8], [FR[0] + 22, mainTop], [FL[0] - 22, mainTop]];
    if (L.main) {
      P(mainPoly, 'url(#sdStand)'); P(mainPoly, 'url(#sdCrowd)'); P(mainPoly, 'url(#sdSeats)');
      if (L.main > 1) o.push(`<rect x="${FL[0] - 26}" y="${mainTop + mh * 0.45}" width="${FR[0] - FL[0] + 52}" height="3" fill="#05070D" opacity=".7"/>`);
      o.push(`<rect x="250" y="${mainTop - 16}" width="140" height="16" rx="2" fill="#05070D"/><text x="320" y="${mainTop - 4}" text-anchor="middle" fill="${sc}" font-family="Bebas Neue, Inter, sans-serif" font-size="13" letter-spacing="1.5">${esc(ClubId.name().toUpperCase())}</text>`);
    } else ghost([[FL[0] - 30, FL[1] - 8], [FR[0] + 30, FR[1] - 8], [FR[0] + 22, FL[1] - 60], [FL[0] - 22, FL[1] - 60]]);
    if (L.vip) {
      const y = FL[1] - 8 - mh * 0.5, w = L.vip > 1 ? 220 : 120, x = 320 - w / 2;
      o.push(`<rect x="${x}" y="${y - 8}" width="${w}" height="10" fill="url(#sdGlass)"/><rect x="${x}" y="${y + 2}" width="${w}" height="2" fill="#05070D" opacity=".6"/>`);
      for (let i = 1; i < w / 12; i++) o.push(`<line x1="${x + i * 12}" y1="${y - 8}" x2="${x + i * 12}" y2="${y + 2}" stroke="#05070D" stroke-opacity=".55"/>`);
    }
    if (L.roof) {
      const ry = mainTop - 22;
      P([[FL[0] - 36, ry + 4], [FR[0] + 36, ry + 4], [FR[0] + 46, ry - 10], [FL[0] - 46, ry - 10]], 'url(#sdRoof)');
      for (let i = 0; i <= 10; i++) { const x = FL[0] - 30 + i * ((FR[0] - FL[0] + 60) / 10); o.push(`<line x1="${x}" y1="${ry + 4}" x2="${x + (x < 320 ? 4 : -4)}" y2="${mainTop}" stroke="#AEB5C0" stroke-width="1.6"/>`); }
      o.push(`<rect x="${FL[0] - 36}" y="${ry + 3}" width="${FR[0] - FL[0] + 72}" height="2" fill="#5A6472"/>`);
    }

    // end stands behind the posts
    const endW = [0, 24, 40, 56][L.ends];
    const endL = [FL, NL, [NL[0] - endW * 1.5, NL[1] + 4], [FL[0] - endW, FL[1] - 6]], endR = [FR, NR, [NR[0] + endW * 1.5, NR[1] + 4], [FR[0] + endW, FR[1] - 6]];
    if (L.ends) for (const e of [endL, endR]) { P(e, 'url(#sdStand)'); P(e, 'url(#sdCrowd)'); P(e, 'url(#sdSeats)'); }
    else { ghost([FL, NL, [NL[0] - 50, NL[1] + 4], [FL[0] - 36, FL[1] - 6]]); ghost([FR, NR, [NR[0] + 50, NR[1] + 4], [FR[0] + 36, FR[1] - 6]]); }

    // pitch with mown stripes, markings, posts and light
    const g1 = L.pitch ? (L.pitch > 1 ? '#34964A' : '#2C8340') : '#4B8040', g2 = L.pitch ? (L.pitch > 1 ? '#2A7F3D' : '#256F37') : '#56884A';
    P([[FL[0] - 8, FL[1] - 4], [FR[0] + 8, FR[1] - 4], [NR[0] + 12, NR[1] + 6], [NL[0] - 12, NL[1] + 6]], L.pitch ? '#22693A' : '#4A7A3E');
    for (let i = 0; i < 14; i++) { const a = i / 14, b = (i + 1) / 14; P([lerp(FL, FR, a), lerp(FL, FR, b), lerp(NL, NR, b), lerp(NL, NR, a)], i % 2 ? g1 : g2); }
    if (!L.pitch) for (let i = 0; i < 11; i++) o.push(`<ellipse cx="${170 + ((i * 97) % 300)}" cy="${165 + ((i * 53) % 100)}" rx="${10 + (i % 3) * 6}" ry="4" fill="#8A8A4A" opacity=".4"/>`);
    const W = 'stroke="#F4EFE6" stroke-opacity=".8" stroke-width="1.3" fill="none"';
    o.push(`<polygon points="${pts([FL, FR, NR, NL])}" ${W}/>`);
    for (const t of [1 / 14, 0.5, 13 / 14, 0.28, 0.72]) { const a = lerp(FL, FR, t), b = lerp(NL, NR, t); o.push(`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" ${W} ${t === 0.28 || t === 0.72 ? 'stroke-dasharray="4 4"' : ''}/>`); }
    o.push(`<polygon points="${pts([FL, FR, NR, NL])}" fill="url(#sdPitchLight)"/>`);
    for (const t of [1 / 14, 13 / 14]) {
      const m = lerp(lerp(FL, FR, t), lerp(NL, NR, t), 0.5);
      o.push(`<ellipse cx="${m[0]}" cy="${m[1] + 1}" rx="9" ry="2" fill="#000" opacity=".3"/><g stroke="#F4EFE6" stroke-width="2" stroke-linecap="round"><line x1="${m[0] - 6}" y1="${m[1]}" x2="${m[0] - 7}" y2="${m[1] - 38}"/><line x1="${m[0] + 6}" y1="${m[1]}" x2="${m[0] + 7}" y2="${m[1] - 38}"/><line x1="${m[0] - 6}" y1="${m[1] - 11}" x2="${m[0] + 6}" y2="${m[1] - 11}"/></g><rect x="${m[0] - 7}" y="${m[1] - 9}" width="3" height="8" fill="${sc}"/><rect x="${m[0] + 4}" y="${m[1] - 9}" width="3" height="8" fill="${sc}"/>`);
    }

    // big screen on the right end
    if (L.screen) o.push(`<line x1="${FR[0] + 66}" y1="150" x2="${FR[0] + 66}" y2="186" stroke="#2B2F36" stroke-width="5"/><rect x="${FR[0] + 26}" y="104" width="82" height="48" rx="3" fill="#05070D" stroke="#2B2F36" stroke-width="4"/><rect x="${FR[0] + 32}" y="110" width="70" height="14" fill="${pc}"/><text x="${FR[0] + 67}" y="121" text-anchor="middle" fill="${sc}" font-family="Bebas Neue, Inter, sans-serif" font-size="11" letter-spacing=".5">${esc(ClubId.short())}  24 - 7</text><text x="${FR[0] + 67}" y="142" text-anchor="middle" fill="#F4EFE6" font-family="Bebas Neue, Inter, sans-serif" font-size="13" letter-spacing="1">ESSAI !</text>`);
    else ghost([[FR[0] + 26, 104], [FR[0] + 108, 104], [FR[0] + 108, 152], [FR[0] + 26, 152]]);

    // opposite stand (near side, from behind)
    const oh = [0, 24, 38, 50][L.opp];
    const oppPoly = [[NL[0] - 34, NL[1] + 10], [NR[0] + 34, NR[1] + 10], [NR[0] + 52, NL[1] + 10 + oh], [NL[0] - 52, NL[1] + 10 + oh]];
    if (L.opp) { P(oppPoly, 'url(#sdStandN)'); P(oppPoly, 'url(#sdCrowd)'); P(oppPoly, 'url(#sdSeats)'); P([[NL[0] - 52, NL[1] + 10 + oh], [NR[0] + 52, NL[1] + 10 + oh], [NR[0] + 52, NL[1] + 14 + oh], [NL[0] - 52, NL[1] + 14 + oh]], '#05070D'); }
    else ghost([[NL[0] - 34, NL[1] + 10], [NR[0] + 34, NR[1] + 10], [NR[0] + 52, NL[1] + 50], [NL[0] - 52, NL[1] + 50]]);

    // floodlights on lattice masts at the four corners
    if (L.lights) {
      const big = L.lights > 1;
      for (const [x, y, h] of [[150, 136, 100], [490, 136, 100], [64, 300, 120], [576, 300, 120]]) {
        const top = y - h;
        o.push(`<polygon points="${x - 3},${y} ${x + 3},${y} ${x + 1.5},${top} ${x - 1.5},${top}" fill="#6A7381"/>`);
        for (let k = 1; k < 6; k++) o.push(`<line x1="${x - 3 + k * .3}" y1="${y - k * h / 6}" x2="${x + 3 - k * .3}" y2="${y - (k + 1) * h / 6 + 6}" stroke="#4A525E" stroke-width=".8"/>`);
        o.push(`<rect x="${x - 13}" y="${top - 10}" width="26" height="12" rx="1.5" fill="#2B2F36"/>`);
        for (let k = 0; k < 4; k++) o.push(`<rect x="${x - 11 + k * 6}" y="${top - 8}" width="4" height="8" fill="#FFF6DC"/>`);
        o.push(`<circle cx="${x}" cy="${top - 4}" r="${big ? 46 : 30}" fill="url(#sdGlow)"/>`);
      }
    } else for (const [x, y] of [[150, 136], [490, 136], [64, 300], [576, 300]]) o.push(`<circle cx="${x}" cy="${y}" r="3" fill="none" stroke="#F4EFE6" stroke-opacity=".2"/>`);

    // forecourt: shop, statue, clubhouse, car park
    o.push(`<rect y="336" width="640" height="24" fill="#0B120E"/><rect y="336" width="640" height="1" fill="#F4EFE6" opacity=".06"/>`);
    if (L.shop) {
      const w = L.shop > 1 ? 88 : 60;
      box(16, 314, w, 34, 14, '#3A424D', { roof: '#555E6A' });
      o.push(`<rect x="20" y="322" width="${w - 8}" height="20" fill="#E9D7A8" opacity=".75"/><rect x="20" y="322" width="${w - 8}" height="20" fill="url(#sdGlass)" opacity=".25"/>`);
      for (let i = 0; i < Math.floor((w - 10) / 13); i++) o.push(`<path d="M${25 + i * 13} 327h7l2 2.5-2 1v7h-7v-7l-2-1z" fill="${i % 2 ? sc : pc}" opacity=".9"/>`);
      o.push(`<rect x="16" y="314" width="${w}" height="6" fill="${pc}"/><rect x="${16 + w / 2 - 14}" y="315" width="28" height="4" fill="${sc}" opacity=".9"/>`);
    } else ghost([[14, 306], [100, 306], [100, 352], [14, 352]]);
    if (L.statue) o.push(`<ellipse cx="320" cy="350" rx="30" ry="4" fill="#000" opacity=".35"/><rect x="298" y="336" width="44" height="12" fill="#6E7682"/><rect x="298" y="336" width="44" height="2" fill="#9AA2AE"/><rect x="305" y="326" width="30" height="10" fill="#8A929E"/><rect x="305" y="326" width="30" height="2" fill="#B5BCC6"/><path d="M320 284c4 0 7 3 7 7l-1 5 7 6-2 16h-4l-2-11-3 11h-4l-2-11-2 11h-4l2-16 6-6-1-5c0-4 3-7 6-7z" fill="#8C6A2E"/><path d="M320 284c4 0 7 3 7 7l-1 5 7 6-2 16h-2l1-16-6-6 1-5c0-4-2-7-5-7z" fill="#B88C42"/><ellipse cx="333" cy="300" rx="5" ry="3.5" fill="#A87C36" transform="rotate(-30 333 300)"/>`);
    else ghost([[298, 300], [342, 300], [342, 348], [298, 348]]);
    if (L.bar) {
      const w = L.bar > 1 ? 94 : 64;
      box(390, 316, w, 32, 14, '#4A3A30', { win: [Math.floor(w / 15), 1, 4], door: true, roof: '#2E2520' });
    } else ghost([[392, 310], [484, 310], [484, 350], [392, 350]]);
    if (L.parking) {
      // plain tarmac with painted bays and a few grey cars
      P([[498, 312], [636, 312], [636, 356], [488, 356]], '#22272D');
      for (let i = 0; i <= 7; i++) o.push(`<line x1="${506 + i * 17}" y1="314" x2="${503 + i * 17}" y2="330" stroke="#D8DDE3" stroke-opacity=".55" stroke-width="1"/><line x1="${500 + i * 17}" y1="340" x2="${497 + i * 17}" y2="356" stroke="#D8DDE3" stroke-opacity=".55" stroke-width="1"/>`);
      o.push(`<line x1="490" y1="335" x2="636" y2="335" stroke="#D8DDE3" stroke-opacity=".2" stroke-dasharray="6 6"/>`);
      [[0, '#6E7580'], [2, '#9AA1AB'], [3, '#4B525C'], [5, '#B8BEC6'], [6, '#5E6570']].forEach(([k, c]) => o.push(`<rect x="${508 + k * 17}" y="317" width="11" height="10" rx="2" fill="${c}"/><rect x="${509.5 + k * 17}" y="319" width="8" height="3" fill="#1E2630" opacity=".7"/>`));
      [[1, '#8A919B'], [4, '#5A616B']].forEach(([k, c]) => o.push(`<rect x="${502 + k * 17}" y="343" width="11" height="10" rx="2" fill="${c}"/><rect x="${503.5 + k * 17}" y="348" width="8" height="3" fill="#1E2630" opacity=".7"/>`));
    } else ghost([[498, 312], [636, 312], [636, 356], [488, 356]]);
    return `<svg class="sd-svg" viewBox="0 0 640 360" role="img" aria-label="${tr('Ton stade', 'Your ground')}">${o.join('')}</svg>`;
  }

  // small line icons for the upgrade tiles
  const ICON = {
    main: '<path d="M3 18h18M5 18V9l7-4 7 4v9M8 13h8M8 16h8"/>', opp: '<path d="M3 18h18M5 18v-6h14v6M7 15h10"/>',
    ends: '<path d="M4 18c0-6 4-10 8-10s8 4 8 10M7 18c0-4 2-7 5-7s5 3 5 7"/>', roof: '<path d="M2 10 12 5l10 5M4 10v8M20 10v8M8 10v8M16 10v8"/>',
    vip: '<rect x="4" y="7" width="16" height="9" rx="1"/><path d="M8 7v9M12 7v9M16 7v9M6 19h12"/>', lights: '<path d="M12 21V9M8 5h8v4H8zM5 3l2 2M19 3l-2 2"/>',
    screen: '<rect x="3" y="4" width="18" height="11" rx="1"/><path d="M12 15v5M8 20h8"/>', pitch: '<path d="M3 19 6 6h12l3 13zM12 6v13M4.5 12.5h15"/>',
    shop: '<path d="M4 9h16l-1 11H5zM8 9V7a4 4 0 0 1 8 0v2"/>', bar: '<path d="M7 4h9l-1 16H8zM16 8h2a2 2 0 0 1 0 6h-2.5M8 9h7"/>',
    museum: '<path d="M3 9 12 4l9 5M5 9v9M9 9v9M15 9v9M19 9v9M3 20h18"/>', statue: '<circle cx="12" cy="5" r="2"/><path d="M12 7v7M9 10h6M10 14l-1 4M14 14l1 4M7 20h10"/>',
    gym: '<path d="M3 12h18M6 8v8M18 8v8M4 10v4M20 10v4"/>', parking: '<rect x="3" y="8" width="18" height="9" rx="2"/><path d="M3 12h18M7 17v2M17 17v2M6 8l2-3h8l2 3"/>',
  };

  const lang = () => (R.I18n && R.I18n.lang === 'fr' ? 'fr-FR' : 'en-GB');
  const pct = (x) => '+' + Math.round(x * 100) + ' %';
  Stadium.meta = () => tr('{s} places · revenus {b}', '{s} seats · income {b}', { s: Stadium.seats().toLocaleString(lang()), b: pct(Stadium.bonus()) });
  Stadium.html = function () {
    const credits = R.Save.data.credits;
    const rows = FEATURES.map((f) => {
      const n = lv(f.id), max = f.cost.length, cost = Stadium.next(f), lock = Stadium.locked(f);
      const pips = Array.from({ length: max }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');
      const nb = cost ? f.bonus[n] : 0;
      let act;
      if (!cost) act = `<span class="sd-done">${tr('Construit', 'Built')}</span>`;
      else if (lock) act = `<span class="sd-lock">${tr('Requiert {f} niv. {n}', 'Needs {f} lv {n}', { f: FEATURES.find((x) => x.id === lock).name, n: f.req[lock] })}</span>`;
      else act = `<button class="sd-buy" data-sd-buy="${f.id}" ${credits < cost ? 'disabled' : ''}><i class="coin"></i>${cost.toLocaleString(lang())}</button>`;
      return `<li class="${n ? 'own' : ''}${!cost ? ' max' : ''}${lock ? ' locked' : ''}"><span class="sd-ic"><svg viewBox="0 0 24 24">${ICON[f.id] || ''}</svg></span>
        <div class="sd-n"><b>${f.name}</b><small>${f.desc}</small><span class="sd-pips">${pips}<em>${cost ? tr('Niv. {n} : {b} revenus', 'Lv {n}: {b} income', { n: n + 1, b: pct(nb) }) : tr('Niveau max', 'Max level')}</em></span></div>${act}</li>`;
    }).join('');
    return `<div class="sd-wrap"><div class="sd-view">${svg()}</div>
      <div class="sd-stats"><div><small>${tr('Capacité', 'Capacity')}</small><b>${Stadium.seats().toLocaleString(lang())}</b></div><div><small>${tr('Bonus revenus', 'Income bonus')}</small><b>${pct(Stadium.bonus())}</b></div><div><small>${tr('Chantiers', 'Built')}</small><b>${Stadium.built()}<em>/${Stadium.total()}</em></b></div></div></div>
      <ul class="sd-list">${rows}</ul>`;
  };

  ClubId.html = function () {
    const c = ClubId.get();
    const sw = (k) => COLORS.map((x) => `<button type="button" class="ci-sw${c[k] === x ? ' on' : ''}" data-ci-col="${k}" data-v="${x}" style="--c:${x}" aria-label="${x}"></button>`).join('');
    return `<form class="ci-form" id="ciForm" autocomplete="off">
      <div class="ci-crest" style="--p:${c.primary};--s:${c.secondary}"><b>${esc(ClubId.short())}</b></div>
      <div class="ci-fields">
        <label><span>${tr('Nom du club', 'Club name')}</span><input id="ciName" maxlength="24" value="${esc(c.name)}" placeholder="${tr('Mon club', 'My Club')}" spellcheck="false"></label>
        <label class="ci-short"><span>${tr('Abréviation', 'Short name')}</span><input id="ciShort" maxlength="4" value="${esc(c.short)}" placeholder="${esc(ClubId.short())}" spellcheck="false"></label>
        <div class="ci-cols"><span>${tr('Couleur principale', 'Main colour')}</span><div>${sw('primary')}</div></div>
        <div class="ci-cols"><span>${tr('Couleur secondaire', 'Second colour')}</span><div>${sw('secondary')}</div></div>
        <button class="btn-s" type="submit">${tr('Enregistrer', 'Save')}</button>
      </div></form>`;
  };

  // wire both folds (delegated, once per container)
  function bind(el, onDone) {
    if (!el || el.dataset.sdBound) return;
    el.dataset.sdBound = '1';
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-sd-buy]');
      if (b) { if (Stadium.buy(b.dataset.sdBuy)) { play('coin'); onDone && onDone(); } else play('error'); return; }
      const s = e.target.closest('[data-ci-col]');
      if (s) { ClubId.save({ [s.dataset.ciCol]: s.dataset.v, name: $v('ciName'), short: $v('ciShort') }); play('menu'); onDone && onDone(); }
    });
    el.addEventListener('submit', (e) => {
      if (e.target.id !== 'ciForm') return;
      e.preventDefault();
      ClubId.save({ name: $v('ciName'), short: $v('ciShort') }); play('coin'); onDone && onDone();
    });
  }
  const $v = (id) => { const x = document.getElementById(id); return x ? x.value : ''; };
  function play(s) { try { const a = R.UI && R.UI.ctx && R.UI.ctx.audio; if (a) { a.init(); a.play(s); } } catch (e) { /* ignore */ } }

  Stadium.bind = bind;
  R.Stadium = Stadium;
  R.ClubId = ClubId;
})(typeof window !== 'undefined' ? window : globalThis);
