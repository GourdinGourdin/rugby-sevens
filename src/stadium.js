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
    F('gym', 'Centre d’entraînement', 'Training centre', 'Terrain annexe, puis salle de muscu, puis halle couverte', 'A training pitch, then a gym, then an indoor hall', [1000, 3000, 6000], [0.02, 0.03, 0.04]),
    F('academy', 'Centre de formation', 'Academy', 'Les espoirs du club : internat et terrain synthétique', 'The club’s youngsters: boarding house and artificial pitch', [3000, 7000], [0.03, 0.04]),
    F('fanzone', 'Fan zone', 'Fan zone', 'Food trucks et scène avant le coup d’envoi', 'Food trucks and a stage before kick-off', [1200, 3500], [0.03, 0.03]),
    F('hotel', 'Hôtel du club', 'Club hotel', 'Pour les visiteurs et les équipes adverses', 'For visitors and away teams', [5000, 9000], [0.04, 0.05]),
    F('tram', 'Station de tram', 'Tram stop', 'Les supporters arrivent en masse', 'Fans arrive in numbers', [4000], [0.03], [1000]),
    F('parking', 'Parking', 'Car park', 'De la place pour tous les supporters', 'Room for every fan', [400], [0.01]),
    F('arena', 'Nouveau stade', 'New stadium', 'Le grand projet : une enceinte fermée et couverte', 'The big project: a closed, covered bowl', [25000], [0.15], [15000], { main: 3, opp: 3, ends: 3, roof: 1 }),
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

  // ---------- the drawing: a map of the ground and its surroundings (world 1000 x 620), zoomable ----------
  const WW = 1000, WH = 620;
  const view = { k: 1.45, cx: 500, cy: 318 };
  function vb() {
    const w = WW / view.k, h = WH / view.k;
    view.cx = Math.max(w / 2, Math.min(WW - w / 2, view.cx)); view.cy = Math.max(h / 2, Math.min(WH - h / 2, view.cy));
    return `${(view.cx - w / 2).toFixed(1)} ${(view.cy - h / 2).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`;
  }
  function svg() {
    const L = Object.fromEntries(FEATURES.map((f) => [f.id, lv(f.id)]));
    const id = ClubId.get(), pc = id.primary, sc = id.secondary;
    const o = [];
    const r1 = (v) => Math.round(v * 10) / 10;
    const pts = (a) => a.map((p) => p.map(r1).join(',')).join(' ');
    const P = (a, fill, extra) => o.push(`<polygon points="${pts(a)}" fill="${fill}" ${extra || ''}/>`);
    const ghost = (a) => P(a, 'none', 'stroke="#F4EFE6" stroke-opacity=".16" stroke-dasharray="5 5"');
    const ghostR = (x, y, w, h) => ghost([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
    const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const shade = (hex, k) => { const n = parseInt(String(hex).slice(1), 16); const f = (v) => Math.max(0, Math.min(255, Math.round(v * k))); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };
    const night = L.lights > 0 || L.arena > 0;
    // oblique box: ground shadow, lit roof, shaded right side, front face with a window grid
    const box = (x, y, w, h, d, c, q) => {
      q = q || {};
      const dx = d * 0.7, dy = d * 0.45;
      o.push(`<polygon points="${pts([[x + 4, y + h], [x + w + dx + 6, y + h - dy + 2], [x + w + dx + 16, y + h - dy + 9], [x + 12, y + h + 8]])}" fill="#000" opacity=".3" filter="url(#sdSoft)"/>`);
      o.push(`<polygon points="${pts([[x, y], [x + dx, y - dy], [x + w + dx, y - dy], [x + w, y]])}" fill="${q.roof || shade(c, 1.25)}"/>`);
      o.push(`<polygon points="${pts([[x + w, y], [x + w + dx, y - dy], [x + w + dx, y + h - dy], [x + w, y + h]])}" fill="${shade(c, .6)}"/>`);
      o.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/><rect x="${x}" y="${y}" width="${w}" height="1.5" fill="#fff" opacity=".1"/>`);
      if (q.win) {
        const [cols, rows, lit] = q.win, top = q.band ? 7 : 4, gw = (w - 8) / cols, gh = (h - top - (q.door ? 14 : 4)) / rows;
        for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
          const on = ((r * 7 + k * 3) % 5) < lit;
          o.push(`<rect x="${r1(x + 4 + k * gw + 1)}" y="${r1(y + top + r * gh + 1)}" width="${r1(gw - 2.5)}" height="${r1(gh - 2.5)}" fill="${on ? '#F2D58E' : '#1C2836'}" opacity=".92"/>`);
        }
      }
      if (q.band) o.push(`<rect x="${x}" y="${y}" width="${w}" height="5" fill="${q.band}"/>`);
      if (q.door) o.push(`<rect x="${x + w / 2 - 6}" y="${y + h - 12}" width="12" height="12" fill="#0A0E1A"/><rect x="${x + w / 2 - 9}" y="${y + h - 14}" width="18" height="2.5" fill="#05070D" opacity=".7"/>`);
      // parapet: a slightly sunk roof inside a rim, plus plant boxes on top
      o.push(`<polygon points="${pts([[x + 3, y - 1.2], [x + dx + 1.5, y - dy + 1.2], [x + w + dx - 3, y - dy + 1.2], [x + w - 1.5, y - 1.2]])}" fill="${shade(q.roof || shade(c, 1.25), .86)}"/>`);
      for (let k = 0; k < (q.units || 0); k++) {
        const ux = x + 6 + dx * .3 + k * Math.min(14, (w - 16) / q.units), uy = y - dy * .55;
        o.push(`<rect x="${r1(ux)}" y="${r1(uy - 3)}" width="8" height="4" fill="#8E96A3"/><rect x="${r1(ux)}" y="${r1(uy - 4.5)}" width="8" height="1.5" fill="#C9CED6"/><rect x="${r1(ux + 8)}" y="${r1(uy - 4.5)}" width="2" height="5.5" fill="#5E6670"/>`);
      }
    };
    // top-down car: body, roof, front and rear glass (dir 1 = nose down)
    const car = (x, y, c, dir) => {
      const ws = dir > 0 ? y + 11 : y + 2, rs = dir > 0 ? y + 2.5 : y + 12.5;
      o.push(`<rect x="${x + 1}" y="${y + 1.5}" width="11" height="17" rx="3" fill="#000" opacity=".35"/><rect x="${x}" y="${y}" width="11" height="17" rx="3" fill="${c}"/><rect x="${x + 1.5}" y="${ws}" width="8" height="4" rx="1.2" fill="#141A22"/><rect x="${x + 1.5}" y="${rs}" width="8" height="2.5" rx="1" fill="#141A22" opacity=".8"/><rect x="${x + 2}" y="${dir > 0 ? y + 5 : y + 6}" width="7" height="6" rx="1" fill="#fff" opacity=".12"/>`);
    };
    const tree = (x, y, r) => o.push(`<ellipse cx="${x + 3}" cy="${y + r * .8}" rx="${r}" ry="${r * .4}" fill="#000" opacity=".3"/><circle cx="${x}" cy="${y}" r="${r}" fill="#1B3626"/><circle cx="${x - r * .3}" cy="${y - r * .3}" r="${r * .6}" fill="#26503A"/>`);
    // mini rugby pitch (training grounds): stripes, lines and posts
    const minipitch = (c, g1, g2, posts) => {
      for (let i = 0; i < 8; i++) { const a = i / 8, b = (i + 1) / 8; P([lerp(c[0], c[1], a), lerp(c[0], c[1], b), lerp(c[3], c[2], b), lerp(c[3], c[2], a)], i % 2 ? g1 : g2); }
      o.push(`<polygon points="${pts(c)}" fill="none" stroke="#F4EFE6" stroke-opacity=".75" stroke-width="1"/>`);
      const a = lerp(c[0], c[1], .5), b = lerp(c[3], c[2], .5); o.push(`<line x1="${r1(a[0])}" y1="${r1(a[1])}" x2="${r1(b[0])}" y2="${r1(b[1])}" stroke="#F4EFE6" stroke-opacity=".6"/>`);
      if (posts) for (const t of [.06, .94]) { const m = lerp(lerp(c[0], c[1], t), lerp(c[3], c[2], t), .5); o.push(`<g stroke="#F4EFE6" stroke-width="1.3"><line x1="${r1(m[0] - 3)}" y1="${r1(m[1])}" x2="${r1(m[0] - 3)}" y2="${r1(m[1] - 16)}"/><line x1="${r1(m[0] + 3)}" y1="${r1(m[1])}" x2="${r1(m[0] + 3)}" y2="${r1(m[1] - 16)}"/><line x1="${r1(m[0] - 3)}" y1="${r1(m[1] - 5)}" x2="${r1(m[0] + 3)}" y2="${r1(m[1] - 5)}"/></g>`); }
    };

    o.push(`<defs>
      <linearGradient id="sdSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${night ? '#070A14' : '#1B2A44'}"/><stop offset="1" stop-color="${night ? '#141F33' : '#3A5578'}"/></linearGradient>
      <linearGradient id="sdGround" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#16251C"/><stop offset="1" stop-color="#0C1610"/></linearGradient>
      <linearGradient id="sdStand" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${pc}"/><stop offset="1" stop-color="#05070D"/></linearGradient>
      <linearGradient id="sdStandN" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${pc}"/><stop offset="1" stop-color="#05070D"/></linearGradient>
      <linearGradient id="sdFacade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shade(pc, 1.6)}"/><stop offset=".55" stop-color="${pc}"/><stop offset="1" stop-color="#05070D"/></linearGradient>
      <pattern id="sdCrowd" width="9" height="5" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="1" fill="${sc}" opacity=".75"/><circle cx="5" cy="3.4" r="1" fill="#F4EFE6" opacity=".55"/><circle cx="7.6" cy="1.2" r=".9" fill="#E5484D" opacity=".4"/></pattern>
      <pattern id="sdSeats" width="6" height="4" patternUnits="userSpaceOnUse"><rect width="6" height="1.2" fill="#000" opacity=".28"/></pattern>
      <pattern id="sdPave" width="14" height="14" patternUnits="userSpaceOnUse"><rect width="14" height="14" fill="#1F2724"/><path d="M0 7h14M7 0v14" stroke="#28322E" stroke-width="1"/></pattern>
      <radialGradient id="sdGlow"><stop offset="0" stop-color="#FFF6DC" stop-opacity=".9"/><stop offset=".35" stop-color="#FFE7A8" stop-opacity=".22"/><stop offset="1" stop-color="#FFE7A8" stop-opacity="0"/></radialGradient>
      <radialGradient id="sdPitchLight" cx=".5" cy=".55" r=".6"><stop offset="0" stop-color="#fff" stop-opacity="${night ? (L.lights > 1 || L.arena ? .2 : .13) : .05}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
      <linearGradient id="sdGlass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#CFE0FF" stop-opacity=".85"/><stop offset="1" stop-color="#3B6CFF" stop-opacity=".55"/></linearGradient>
      <linearGradient id="sdRoof" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E4E7EC"/><stop offset="1" stop-color="#8E96A3"/></linearGradient>
      <filter id="sdSoft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3"/></filter>
    </defs>`);
    o.push(`<rect width="${WW}" height="${WH}" fill="url(#sdGround)"/>`);
    // boulevard along the top: tarmac, kerb, lane dashes, street lamps and traffic
    o.push(`<rect width="${WW}" height="32" fill="#1B1F25"/><rect y="32" width="${WW}" height="5" fill="#363D46"/><rect y="37" width="${WW}" height="1.5" fill="#0A0E1A" opacity=".6"/><line x1="0" y1="16" x2="${WW}" y2="16" stroke="#C9CED6" stroke-opacity=".4" stroke-dasharray="14 12"/>`);
    for (let i = 0; i < 13; i++) { const x = 30 + i * 80; o.push(`<rect x="${x}" y="31" width="2" height="5" fill="#8E96A3"/>`); if (night) o.push(`<circle cx="${x + 1}" cy="31" r="12" fill="url(#sdGlow)" opacity=".5"/>`); }
    for (const [x, d, c] of [[120, 1, '#9AA1AB'], [300, -1, '#4B525C'], [470, 1, '#C9CED6'], [640, -1, '#6E7580'], [860, 1, '#2B2F36']]) {
      const y = d > 0 ? 20 : 5;
      o.push(`<rect x="${x}" y="${y}" width="18" height="8" rx="2.5" fill="${c}"/><rect x="${d > 0 ? x + 11 : x + 3}" y="${y + 1.2}" width="4" height="5.6" rx="1" fill="#141A22"/>`);
    }
    // concourse around the ground
    o.push(`<ellipse cx="500" cy="330" rx="350" ry="214" fill="url(#sdPave)"/>`);
    for (const [x, y, r] of [[30, 230, 13], [62, 252, 10], [26, 470, 12], [226, 606, 10], [968, 262, 12], [940, 240, 9], [980, 470, 11], [460, 606, 9], [720, 606, 10], [210, 75, 10], [240, 60, 8], [770, 60, 9]]) tree(x, y, r);

    // FL / FR / NR / NL = pitch corners
    // the bowl's pitch is a touch smaller so it sits inside the inner ring
    const arena = L.arena > 0;
    const [FL, FR, NR, NL] = arena ? [[400, 272], [600, 272], [668, 384], [332, 384]] : [[390, 262], [610, 262], [690, 392], [310, 392]];

    if (arena) {
      // the new stadium: a closed bowl, lit facade, stands cut by aisles, ring roof
      o.push(`<ellipse cx="500" cy="340" rx="334" ry="198" fill="#000" opacity=".4" filter="url(#sdSoft)"/>`);
      o.push(`<ellipse cx="500" cy="330" rx="330" ry="194" fill="url(#sdFacade)"/>`);
      for (let i = 0; i < 4; i++) o.push(`<ellipse cx="500" cy="${330 + i * 2}" rx="${326 - i * 4}" ry="${190 - i * 3}" fill="none" stroke="${sc}" stroke-opacity="${.5 - i * .1}" stroke-width="1.2"/>`);
      o.push(`<ellipse cx="500" cy="326" rx="300" ry="166" fill="url(#sdStand)"/><ellipse cx="500" cy="326" rx="300" ry="166" fill="url(#sdCrowd)"/><ellipse cx="500" cy="326" rx="300" ry="166" fill="url(#sdSeats)"/>`);
      o.push(`<ellipse cx="500" cy="326" rx="274" ry="138" fill="none" stroke="#05070D" stroke-opacity=".55" stroke-width="3"/>`);
      for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2 + .13; o.push(`<line x1="${r1(500 + 246 * Math.cos(a))}" y1="${r1(328 + 108 * Math.sin(a))}" x2="${r1(500 + 300 * Math.cos(a))}" y2="${r1(326 + 166 * Math.sin(a))}" stroke="#05070D" stroke-opacity=".5" stroke-width="2.2"/>`); }
      o.push(`<ellipse cx="500" cy="328" rx="246" ry="108" fill="#0B1A12"/><ellipse cx="500" cy="328" rx="246" ry="108" fill="none" stroke="#05070D" stroke-width="3"/>`);
    } else {
      // main stand (far side): tiers, crowd, VIP glass
      const mh = [0, 30, 50, 70][L.main], mainTop = FL[1] - 8 - mh;
      const mainPoly = [[FL[0] - 30, FL[1] - 8], [FR[0] + 30, FR[1] - 8], [FR[0] + 22, mainTop], [FL[0] - 22, mainTop]];
      if (L.main) {
        P(mainPoly, 'url(#sdStand)'); P(mainPoly, 'url(#sdCrowd)'); P(mainPoly, 'url(#sdSeats)');
        if (L.main > 1) o.push(`<rect x="${FL[0] - 26}" y="${r1(mainTop + mh * 0.42)}" width="${FR[0] - FL[0] + 52}" height="3" fill="#05070D" opacity=".7"/>`);
        // back wall + name board (on the roof fascia when there is one)
        P([[FL[0] - 22, mainTop], [FR[0] + 22, mainTop], [FR[0] + 22, mainTop - 6], [FL[0] - 22, mainTop - 6]], '#0A0E1A');
      } else ghost([[FL[0] - 30, FL[1] - 8], [FR[0] + 30, FR[1] - 8], [FR[0] + 22, FL[1] - 62], [FL[0] - 22, FL[1] - 62]]);
      if (L.vip) {
        const y = FL[1] - 8 - mh * 0.55, w = L.vip > 1 ? 210 : 120, x = 500 - w / 2;
        o.push(`<rect x="${x}" y="${r1(y - 8)}" width="${w}" height="10" fill="url(#sdGlass)"/><rect x="${x}" y="${r1(y + 2)}" width="${w}" height="2" fill="#05070D" opacity=".6"/>`);
        for (let i = 1; i < w / 12; i++) o.push(`<line x1="${x + i * 12}" y1="${r1(y - 8)}" x2="${x + i * 12}" y2="${r1(y + 2)}" stroke="#05070D" stroke-opacity=".55"/>`);
      }
      const nameAt = (y) => o.push(`<rect x="430" y="${y - 12}" width="140" height="15" rx="2" fill="#05070D"/><text x="500" y="${y}" text-anchor="middle" fill="${sc}" font-family="Bebas Neue, Inter, sans-serif" font-size="12.5" letter-spacing="1.5">${esc(ClubId.name().toUpperCase())}</text>`);
      if (L.roof) {
        const ry = mainTop - 26;
        for (let i = 0; i <= 8; i++) { const x = FL[0] - 22 + i * ((FR[0] - FL[0] + 44) / 8); o.push(`<line x1="${r1(x)}" y1="${ry + 8}" x2="${r1(x)}" y2="${mainTop - 6}" stroke="#7D8592" stroke-width="1.6"/>`); }
        P([[FL[0] - 40, ry + 8], [FR[0] + 40, ry + 8], [FR[0] + 50, ry - 6], [FL[0] - 50, ry - 6]], 'url(#sdRoof)');
        o.push(`<rect x="${FL[0] - 40}" y="${ry + 8}" width="${FR[0] - FL[0] + 80}" height="8" fill="#3A414B"/>`);
        o.push(`<text x="500" y="${ry + 14.5}" text-anchor="middle" fill="${sc}" font-family="Bebas Neue, Inter, sans-serif" font-size="8" letter-spacing="2">${esc(ClubId.name().toUpperCase())}</text>`);
      } else if (L.main) nameAt(mainTop - 9);

      // end stands behind the posts
      const endW = [0, 24, 40, 56][L.ends];
      const endL = [FL, NL, [NL[0] - endW * 1.5, NL[1] + 4], [FL[0] - endW, FL[1] - 6]], endR = [FR, NR, [NR[0] + endW * 1.5, NR[1] + 4], [FR[0] + endW, FR[1] - 6]];
      if (L.ends) for (const e of [endL, endR]) { P(e, 'url(#sdStand)'); P(e, 'url(#sdCrowd)'); P(e, 'url(#sdSeats)'); }
      else { ghost([FL, NL, [NL[0] - 60, NL[1] + 4], [FL[0] - 40, FL[1] - 6]]); ghost([FR, NR, [NR[0] + 60, NR[1] + 4], [FR[0] + 40, FR[1] - 6]]); }
    }

    // the pitch: mown stripes, markings, posts, light
    const g1 = L.pitch ? (L.pitch > 1 ? '#34964A' : '#2C8340') : '#4B8040', g2 = L.pitch ? (L.pitch > 1 ? '#2A7F3D' : '#256F37') : '#56884A';
    P([[FL[0] - 8, FL[1] - 4], [FR[0] + 8, FR[1] - 4], [NR[0] + 12, NR[1] + 6], [NL[0] - 12, NL[1] + 6]], L.pitch ? '#22693A' : '#4A7A3E');
    for (let i = 0; i < 14; i++) { const a = i / 14, b = (i + 1) / 14; P([lerp(FL, FR, a), lerp(FL, FR, b), lerp(NL, NR, b), lerp(NL, NR, a)], i % 2 ? g1 : g2); }
    if (!L.pitch) for (let i = 0; i < 11; i++) o.push(`<ellipse cx="${360 + ((i * 97) % 280)}" cy="${280 + ((i * 53) % 100)}" rx="${10 + (i % 3) * 6}" ry="4" fill="#8A8A4A" opacity=".4"/>`);
    const W = 'stroke="#F4EFE6" stroke-opacity=".8" stroke-width="1.3" fill="none"';
    o.push(`<polygon points="${pts([FL, FR, NR, NL])}" ${W}/>`);
    for (const t of [1 / 14, 0.5, 13 / 14, 0.28, 0.72]) { const a = lerp(FL, FR, t), b = lerp(NL, NR, t); o.push(`<line x1="${r1(a[0])}" y1="${a[1]}" x2="${r1(b[0])}" y2="${b[1]}" ${W} ${t === 0.28 || t === 0.72 ? 'stroke-dasharray="4 4"' : ''}/>`); }
    o.push(`<polygon points="${pts([FL, FR, NR, NL])}" fill="url(#sdPitchLight)"/>`);
    for (const t of [1 / 14, 13 / 14]) {
      const m = lerp(lerp(FL, FR, t), lerp(NL, NR, t), 0.5);
      o.push(`<ellipse cx="${r1(m[0])}" cy="${m[1] + 1}" rx="9" ry="2" fill="#000" opacity=".3"/><g stroke="#F4EFE6" stroke-width="2" stroke-linecap="round"><line x1="${r1(m[0] - 6)}" y1="${m[1]}" x2="${r1(m[0] - 7)}" y2="${m[1] - 36}"/><line x1="${r1(m[0] + 6)}" y1="${m[1]}" x2="${r1(m[0] + 7)}" y2="${m[1] - 36}"/><line x1="${r1(m[0] - 6)}" y1="${m[1] - 11}" x2="${r1(m[0] + 6)}" y2="${m[1] - 11}"/></g><rect x="${r1(m[0] - 7.5)}" y="${m[1] - 9}" width="3" height="8" fill="${sc}"/><rect x="${r1(m[0] + 4.5)}" y="${m[1] - 9}" width="3" height="8" fill="${sc}"/>`);
    }

    const screenAt = (x, y, w) => o.push(`<rect x="${x}" y="${y}" width="${w}" height="${w * .56}" rx="3" fill="#05070D" stroke="#2B2F36" stroke-width="3"/><rect x="${x + 5}" y="${y + 5}" width="${w - 10}" height="${w * .16}" fill="${pc}"/><text x="${x + w / 2}" y="${r1(y + 5 + w * .12)}" text-anchor="middle" fill="${sc}" font-family="Bebas Neue, Inter, sans-serif" font-size="${r1(w * .13)}" letter-spacing=".5">${esc(ClubId.short())}  24 - 7</text><text x="${x + w / 2}" y="${r1(y + w * .45)}" text-anchor="middle" fill="#F4EFE6" font-family="Bebas Neue, Inter, sans-serif" font-size="${r1(w * .16)}" letter-spacing="1">ESSAI !</text>`);
    if (arena) {
      // ring roof with trusses and an LED edge, screens hung under it at both ends
      o.push(`<path d="M170 330a330 194 0 1 0 660 0a330 194 0 1 0 -660 0ZM238 330a262 122 0 1 1 524 0a262 122 0 1 1 -524 0Z" fill="#DDE2EA" fill-opacity=".3" fill-rule="evenodd"/>`);
      for (let i = 0; i < 32; i++) { const a = (i / 32) * Math.PI * 2; o.push(`<line x1="${r1(500 + 262 * Math.cos(a))}" y1="${r1(330 + 122 * Math.sin(a))}" x2="${r1(500 + 330 * Math.cos(a))}" y2="${r1(330 + 194 * Math.sin(a))}" stroke="#E8ECF2" stroke-opacity=".4" stroke-width="1.4"/>`); }
      o.push(`<ellipse cx="500" cy="330" rx="296" ry="158" fill="none" stroke="#E8ECF2" stroke-opacity=".22" stroke-width="1.2"/><ellipse cx="500" cy="330" rx="262" ry="122" fill="none" stroke="${sc}" stroke-width="2.5" stroke-opacity=".9"/><ellipse cx="500" cy="330" rx="262" ry="122" fill="none" stroke="#FFF6DC" stroke-width="8" stroke-opacity=".12"/>`);
      if (L.screen) { screenAt(212, 302, 44); screenAt(744, 302, 44); }
      const an = esc(ClubId.name().toUpperCase()) + ' ARENA', aw = Math.max(150, an.length * 8.2 + 24);
      o.push(`<rect x="${r1(500 - aw / 2)}" y="498" width="${r1(aw)}" height="18" rx="3" fill="#05070D" stroke="${sc}" stroke-opacity=".35"/><text x="500" y="511.5" text-anchor="middle" fill="${sc}" font-family="Bebas Neue, Inter, sans-serif" font-size="14" letter-spacing="2">${an}</text>`);
    } else {
      // big screen behind the right end, clear of the masts
      if (L.screen) { o.push(`<line x1="726" y1="214" x2="726" y2="252" stroke="#2B2F36" stroke-width="5"/>`); screenAt(686, 168, 80); }
      else ghostR(686, 168, 80, 45);
      // opposite stand (near side, from behind)
      const oh = [0, 24, 38, 50][L.opp];
      const oppPoly = [[NL[0] - 34, NL[1] + 10], [NR[0] + 34, NR[1] + 10], [NR[0] + 52, NL[1] + 10 + oh], [NL[0] - 52, NL[1] + 10 + oh]];
      if (L.opp) { P(oppPoly, 'url(#sdStandN)'); P(oppPoly, 'url(#sdCrowd)'); P(oppPoly, 'url(#sdSeats)'); o.push(`<rect x="${NL[0] - 52}" y="${NL[1] + 10 + oh}" width="${NR[0] - NL[0] + 104}" height="5" fill="#05070D"/>`); }
      else ghost([[NL[0] - 34, NL[1] + 10], [NR[0] + 34, NR[1] + 10], [NR[0] + 52, NL[1] + 60], [NL[0] - 52, NL[1] + 60]]);
      // floodlights on lattice masts at the four corners
      if (L.lights) {
        const big = L.lights > 1;
        for (const [x, y, h] of [[340, 246, 100], [660, 246, 100], [236, 412, 116], [764, 412, 116]]) {
          const top = y - h;
          o.push(`<polygon points="${x - 3},${y} ${x + 3},${y} ${x + 1.5},${top} ${x - 1.5},${top}" fill="#6A7381"/>`);
          for (let k = 1; k < 6; k++) o.push(`<line x1="${r1(x - 3 + k * .3)}" y1="${r1(y - k * h / 6)}" x2="${r1(x + 3 - k * .3)}" y2="${r1(y - (k + 1) * h / 6 + 6)}" stroke="#4A525E" stroke-width=".8"/>`);
          o.push(`<rect x="${x - 13}" y="${top - 10}" width="26" height="12" rx="1.5" fill="#2B2F36"/>`);
          for (let k = 0; k < 4; k++) o.push(`<rect x="${x - 11 + k * 6}" y="${top - 8}" width="4" height="8" fill="#FFF6DC"/>`);
          o.push(`<circle cx="${x}" cy="${top - 4}" r="${big ? 46 : 30}" fill="url(#sdGlow)"/>`);
        }
      } else for (const [x, y] of [[340, 246], [660, 246], [236, 412], [764, 412]]) o.push(`<circle cx="${x}" cy="${y}" r="3" fill="none" stroke="#F4EFE6" stroke-opacity=".2"/>`);
    }

    // ---- around the ground ----
    // museum (top left): stone hall with a portico
    if (L.museum) {
      box(66, 108, 92, 34, 18, '#B9B09C', { roof: '#8F877A' });
      o.push(`<polygon points="60,108 164,108 112,92" fill="#CFC6B2" stroke="#8F877A" stroke-width="1"/>`);
      for (let i = 0; i < 7; i++) o.push(`<rect x="${71 + i * 13}" y="110" width="5" height="28" fill="#E3DCCB"/><rect x="${74.5 + i * 13}" y="110" width="1.5" height="28" fill="#9C9483"/>`);
      o.push(`<rect x="62" y="141" width="100" height="5" fill="#9C9483"/><rect x="105" y="126" width="14" height="15" fill="#2A2018"/>`);
    } else ghostR(60, 90, 112, 56);

    // training centre (top right): pitch + changing rooms, then gym, then an indoor hall
    if (L.gym) {
      if (L.gym > 2) {
        // indoor hall: barrel-vault roof with ribs, glazed gable, side wall
        const hx = 672, hy = 98, hw = 82, hh = 30, dx = 13, dy = 8, arc = [];
        for (let i = 0; i <= 12; i++) { const t = i / 12; arc.push([hx + hw * t, hy - 18 * Math.sin(Math.PI * t)]); }
        o.push(`<ellipse cx="${hx + hw / 2 + 8}" cy="${hy + hh + 2}" rx="${hw / 2 + 12}" ry="7" fill="#000" opacity=".35" filter="url(#sdSoft)"/>`);
        P([[hx + hw, hy], [hx + hw + dx, hy - dy], [hx + hw + dx, hy + hh - dy], [hx + hw, hy + hh]], '#353C46');
        P(arc.concat(arc.slice().reverse().map(([x, y]) => [x + dx, y - dy])), '#A7AFBA');
        for (let i = 0; i <= 12; i += 2) o.push(`<line x1="${r1(arc[i][0])}" y1="${r1(arc[i][1])}" x2="${r1(arc[i][0] + dx)}" y2="${r1(arc[i][1] - dy)}" stroke="#7D8592" stroke-width="1"/>`);
        o.push(`<path d="M${pts(arc).replace(/ /g, 'L')}L${hx + hw},${hy + hh}L${hx},${hy + hh}Z" fill="#4A525E"/>`);
        for (let i = 0; i < 7; i++) o.push(`<rect x="${hx + 5 + i * 10.8}" y="${hy - (i > 0 && i < 6 ? 8 : 2)}" width="7" height="${hh - 2 + (i > 0 && i < 6 ? 6 : 0)}" fill="#9FC2FF" opacity=".42"/>`);
        o.push(`<rect x="${hx + hw / 2 - 7}" y="${hy + hh - 12}" width="14" height="12" fill="#0A0E1A"/>`);
      }
      o.push(`<polygon points="764,58 920,58 946,154 780,154" fill="#1E4A2C"/>`);
      minipitch([[772, 64], [912, 64], [936, 148], [790, 148]], '#2F8A44', '#287A3B', true);
      for (const [x, y] of [[766, 60], [918, 60], [944, 152], [782, 152]]) o.push(`<rect x="${x - 1}" y="${y - 12}" width="2" height="12" fill="#8E96A3"/><rect x="${x - 3}" y="${y - 14}" width="6" height="3" fill="#E4E7EC"/>`);
      box(786, 178, 50, 20, 12, '#5E6670', { win: [4, 1, 3], band: sc, units: 1 });
      if (L.gym > 1) box(850, 180, 92, 30, 16, '#3E4651', { win: [7, 2, 4], band: pc, units: 3 });
    } else ghost([[764, 58], [920, 58], [946, 154], [780, 154]]);

    // hotel (left): a tower, then a second wing
    if (L.hotel) {
      box(30, 300, 58, 118, 22, '#2E3946', { win: [5, 10, 3], band: sc, units: 2 });
      o.push(`<rect x="30" y="292" width="58" height="8" fill="#0A0E1A"/><text x="59" y="298.5" text-anchor="middle" fill="${sc}" font-family="Bebas Neue, Inter, sans-serif" font-size="7" letter-spacing="1">HOTEL</text>`);
      o.push(`<rect x="44" y="412" width="30" height="4" fill="#C9CED6"/><rect x="52" y="406" width="14" height="12" fill="#F2D58E" opacity=".85"/>`);
      if (L.hotel > 1) box(98, 372, 52, 46, 16, '#3A4552', { win: [4, 3, 3], units: 2 });
    } else ghostR(30, 290, 120, 128);

    // academy (right): artificial pitch and boarding house
    if (L.academy) {
      o.push(`<polygon points="844,279 948,279 966,351 854,351" fill="#1B3A48"/>`);
      minipitch([[850, 284], [942, 284], [958, 346], [862, 346]], '#2A6E8A', '#246079', true);
      box(858, 380, 56, 28, 14, '#4C4A44', { win: [5, 2, 3], band: pc, units: 2 });
      if (L.academy > 1) box(922, 388, 38, 22, 10, '#3E3C37', { win: [3, 1, 2], units: 1 });
    } else ghost([[850, 284], [942, 284], [966, 412], [856, 412]]);

    // shop (bottom left)
    if (L.shop) {
      const w = L.shop > 1 ? 110 : 72;
      box(54, 520, w, 38, 16, '#3A424D', { roof: '#555E6A', units: L.shop > 1 ? 2 : 1 });
      o.push(`<rect x="58" y="530" width="${w - 8}" height="22" fill="#E9D7A8" opacity=".75"/>`);
      for (let i = 0; i < Math.floor((w - 12) / 14); i++) o.push(`<path d="M${64 + i * 14} 535h7l2 2.5-2 1v8h-7v-8l-2-1z" fill="${i % 2 ? sc : pc}"/>`);
      o.push(`<rect x="54" y="520" width="${w}" height="7" fill="${pc}"/><rect x="${54 + w / 2 - 16}" y="521.5" width="32" height="4" fill="${sc}"/>`);
    } else ghostR(54, 504, 120, 56);

    // fan zone (bottom, left of the plaza): food trucks, gazebos, festoon on poles, then a stage
    if (L.fanzone) {
      o.push(`<rect x="246" y="540" width="166" height="56" rx="4" fill="url(#sdPave)" opacity=".8"/>`);
      o.push(`<line x1="250" y1="574" x2="250" y2="542" stroke="#8E96A3" stroke-width="1.5"/><line x1="408" y1="574" x2="408" y2="542" stroke="#8E96A3" stroke-width="1.5"/><path d="M250 543q40 9 79 0t79 0" fill="none" stroke="#F4EFE6" stroke-opacity=".3"/>`);
      for (let i = 0; i < 11; i++) { const t = i / 10, x = 250 + t * 158, s = Math.sin((t * 2 % 1) * Math.PI); o.push(`<circle cx="${r1(x)}" cy="${r1(543 + s * 4.5)}" r="1.4" fill="#FFE7A0"/>`); }
      const truck = (x, c) => { box(x, 558, 32, 14, 8, c, { roof: '#C9CED6' }); o.push(`<rect x="${x + 5}" y="561" width="20" height="5" fill="#F2D58E" opacity=".85"/><rect x="${x + 4}" y="566" width="22" height="1.5" fill="#E4E7EC"/><circle cx="${x + 6}" cy="572.5" r="2" fill="#0A0E1A"/><circle cx="${x + 26}" cy="572.5" r="2" fill="#0A0E1A"/>`); };
      const tent = (x, y, c) => {
        const ax = x + 14, ay = y - 10;
        o.push(`<rect x="${x}" y="${y}" width="22" height="9" fill="#D9DDE3"/><rect x="${x + 3}" y="${y + 2}" width="16" height="7" fill="#2B2F36"/><polygon points="${x + 22},${y} ${x + 28},${y - 4} ${x + 28},${y + 5} ${x + 22},${y + 9}" fill="#9AA2AE"/>`);
        o.push(`<polygon points="${x},${y} ${x + 22},${y} ${ax},${ay}" fill="${c}"/><polygon points="${x + 22},${y} ${x + 28},${y - 4} ${ax},${ay}" fill="${shade(c, .7)}"/>`);
      };
      truck(256, '#8A929E'); truck(296, '#5E6670');
      tent(336, 558, sc); tent(370, 558, '#E8ECF2');
      if (L.fanzone > 1) {
        box(276, 582, 76, 10, 12, '#2B2F36', { band: sc });
        o.push(`<g stroke="#8E96A3" stroke-width="1.5"><line x1="278" y1="582" x2="278" y2="576"/><line x1="350" y1="582" x2="350" y2="576"/><line x1="277" y1="576" x2="351" y2="576"/></g>`);
        tent(376, 584, pc);
      }
    } else ghostR(246, 540, 166, 56);

    // statue (left plaza, clear of the bowl and its name board)
    if (L.statue) o.push(`<ellipse cx="215" cy="532" rx="36" ry="9" fill="url(#sdPave)"/><g transform="translate(-285 -2)"><ellipse cx="500" cy="534" rx="30" ry="4" fill="#000" opacity=".35"/><rect x="478" y="520" width="44" height="12" fill="#6E7682"/><rect x="478" y="520" width="44" height="2" fill="#9AA2AE"/><rect x="485" y="510" width="30" height="10" fill="#8A929E"/><rect x="485" y="510" width="30" height="2" fill="#B5BCC6"/><path d="M500 468c4 0 7 3 7 7l-1 5 7 6-2 16h-4l-2-11-3 11h-4l-2-11-2 11h-4l2-16 6-6-1-5c0-4 3-7 6-7z" fill="#8C6A2E"/><path d="M500 468c4 0 7 3 7 7l-1 5 7 6-2 16h-2l1-16-6-6 1-5c0-4-2-7-5-7z" fill="#B88C42"/></g>`);
    else ghostR(193, 466, 44, 66);

    // clubhouse (bottom right of the plaza) with its terrace
    if (L.bar) {
      const w = L.bar > 1 ? 96 : 66;
      box(590, 528, w, 30, 14, '#4A3A30', { win: [L.bar > 1 ? 6 : 4, 1, 4], door: true, roof: '#2E2520', units: L.bar > 1 ? 2 : 1 });
      // terrace: paving, a striped awning over the front, small tables with benches
      o.push(`<rect x="588" y="558" width="${w + 4}" height="14" fill="url(#sdPave)"/><polygon points="590,548 ${590 + w},548 ${592 + w},556 588,556" fill="#2B2F36"/>`);
      for (let i = 0; i < w / 8; i++) o.push(`<polygon points="${590 + i * 8},548 ${594 + i * 8},548 ${594.2 + i * 8},556 ${590.2 + i * 8},556" fill="${sc}" opacity=".8"/>`);
      for (let i = 0; i < Math.floor(w / 22); i++) o.push(`<rect x="${596 + i * 22}" y="562" width="10" height="6" fill="#8C6A2E"/><rect x="${596 + i * 22}" y="560" width="10" height="1.2" fill="#5E4A2A"/><rect x="${596 + i * 22}" y="569" width="10" height="1.2" fill="#5E4A2A"/>`);
    } else ghostR(590, 514, 110, 58);

    // car park (bottom right): plain tarmac, painted bays, grey cars, lamp posts
    if (L.parking) {
      P([[764, 488], [980, 488], [980, 598], [750, 598]], '#23282E', 'stroke="#3A414B" stroke-width="2"');
      const rows = [[494, 1], [530, -1], [551, 1]];
      o.push(`<line x1="770" y1="550.5" x2="974" y2="550.5" stroke="#D8DDE3" stroke-opacity=".45"/>`);
      rows.forEach(([y, d], row) => {
        for (let i = 0; i <= 12; i++) o.push(`<line x1="${770 + i * 16}" y1="${y}" x2="${770 + i * 16}" y2="${y + 20}" stroke="#D8DDE3" stroke-opacity=".45"/>`);
        for (let i = 0; i < 12; i++) if ((i * 5 + row * 3) % 7 < 5) car(772.5 + i * 16, y + 1.5, ['#6E7580', '#9AA1AB', '#2B2F36', '#C9CED6', '#4B525C', '#E4E7EC'][(i * 3 + row) % 6], d);
      });
      for (const [x, y] of [[820, 522], [920, 522], [820, 585], [920, 585]]) { if (night) o.push(`<circle cx="${x}" cy="${y}" r="14" fill="url(#sdGlow)" opacity=".45"/>`); o.push(`<circle cx="${x}" cy="${y}" r="2" fill="#C9CED6"/>`); }
    } else ghost([[764, 488], [980, 488], [980, 598], [750, 598]]);

    // tram line along the bottom edge, with a stop and a two-car tram
    if (L.tram) {
      o.push(`<rect y="603" width="${WW}" height="11" fill="#1A1F25"/><line x1="0" y1="606.5" x2="${WW}" y2="606.5" stroke="#8A929E" stroke-width="1"/><line x1="0" y1="611" x2="${WW}" y2="611" stroke="#8A929E" stroke-width="1"/><line x1="0" y1="602" x2="${WW}" y2="602" stroke="#5E6670" stroke-width=".8" stroke-dasharray="1 40"/>`);
      o.push(`<rect x="430" y="592" width="140" height="10" fill="#3A414B"/><rect x="430" y="592" width="140" height="1.5" fill="#E8B64C" opacity=".7"/><rect x="452" y="582" width="96" height="4" fill="#C9CED6" opacity=".8"/><rect x="452" y="586" width="96" height="6" fill="#9FC2FF" opacity=".25"/>`);
      for (const x of [590, 668]) {
        o.push(`<rect x="${x}" y="597" width="74" height="13" rx="4" fill="#E8ECF2"/><rect x="${x}" y="605" width="74" height="2.5" fill="${pc}"/>`);
        for (let i = 0; i < 6; i++) o.push(`<rect x="${x + 5 + i * 11.2}" y="599" width="8" height="4.5" rx="1" fill="#1E2A3A"/>`);
      }
      o.push(`<rect x="664" y="599" width="4" height="9" fill="#5E6670"/>`);
    } else ghostR(430, 592, 140, 18);

    return `<svg class="sd-svg" viewBox="${vb()}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${tr('Ton stade', 'Your ground')}">${o.join('')}</svg>`;
  }

  // small line icons for the upgrade tiles
  const ICON = {
    main: '<path d="M3 18h18M5 18V9l7-4 7 4v9M8 13h8M8 16h8"/>', opp: '<path d="M3 18h18M5 18v-6h14v6M7 15h10"/>',
    ends: '<path d="M4 18c0-6 4-10 8-10s8 4 8 10M7 18c0-4 2-7 5-7s5 3 5 7"/>', roof: '<path d="M2 10 12 5l10 5M4 10v8M20 10v8M8 10v8M16 10v8"/>',
    vip: '<rect x="4" y="7" width="16" height="9" rx="1"/><path d="M8 7v9M12 7v9M16 7v9M6 19h12"/>', lights: '<path d="M12 21V9M8 5h8v4H8zM5 3l2 2M19 3l-2 2"/>',
    screen: '<rect x="3" y="4" width="18" height="11" rx="1"/><path d="M12 15v5M8 20h8"/>', pitch: '<path d="M3 19 6 6h12l3 13zM12 6v13M4.5 12.5h15"/>',
    shop: '<path d="M4 9h16l-1 11H5zM8 9V7a4 4 0 0 1 8 0v2"/>', bar: '<path d="M7 4h9l-1 16H8zM16 8h2a2 2 0 0 1 0 6h-2.5M8 9h7"/>',
    museum: '<path d="M3 9 12 4l9 5M5 9v9M9 9v9M15 9v9M19 9v9M3 20h18"/>', statue: '<circle cx="12" cy="5" r="2"/><path d="M12 7v7M9 10h6M10 14l-1 4M14 14l1 4M7 20h10"/>',
    gym: '<path d="M3 12h18M6 8v8M18 8v8M4 10v4M20 10v4"/>', academy: '<path d="M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5"/>',
    fanzone: '<path d="M4 20V10l8-6 8 6v10M8 20v-5h8v5M3 10h18"/>', hotel: '<rect x="6" y="3" width="12" height="18"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2"/>',
    tram: '<rect x="5" y="4" width="14" height="13" rx="2"/><path d="M5 11h14M8 21l2-4M16 21l-2-4M9 1h6"/>', arena: '<ellipse cx="12" cy="12" rx="10" ry="6"/><ellipse cx="12" cy="12" rx="5" ry="2.5"/><path d="M2 12v3c0 3 4.5 5 10 5s10-2 10-5v-3"/>', parking: '<rect x="3" y="8" width="18" height="9" rx="2"/><path d="M3 12h18M7 17v2M17 17v2M6 8l2-3h8l2 3"/>',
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
        <div class="sd-n"><b>${f.name}</b><small title="${esc(f.desc)}">${f.desc}</small><span class="sd-pips">${pips}<em>${cost ? tr('Niv. {n} : {b} revenus', 'Lv {n}: {b} income', { n: n + 1, b: pct(nb) }) : tr('Niveau max', 'Max level')}</em></span></div>${act}</li>`;
    }).join('');
    return `<div class="sd-wrap"><div class="sd-view">${svg()}<div class="sd-zoom"><button type="button" data-sd-z="in" aria-label="Zoom +">+</button><button type="button" data-sd-z="out" aria-label="Zoom −">−</button><button type="button" data-sd-z="fit" aria-label="${tr('Vue d’ensemble', 'Whole map')}"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button></div><span class="sd-hint">${tr('Molette pour zoomer · glisser pour se déplacer', 'Scroll to zoom · drag to move')}</span></div>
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
    // stadium map: wheel zoom around the cursor, drag to pan, +/−/whole-map buttons
    const svgEl = () => el.querySelector('.sd-svg');
    const zoomAt = (k, px, py) => {
      const s = svgEl(); if (!s) return;
      const r = s.getBoundingClientRect(), w = WW / view.k, h = WH / view.k;
      const fx = px == null ? .5 : (px - r.left) / r.width, fy = py == null ? .5 : (py - r.top) / r.height;
      const wx = view.cx - w / 2 + fx * w, wy = view.cy - h / 2 + fy * h;
      view.k = Math.max(1, Math.min(4, k));
      const w2 = WW / view.k, h2 = WH / view.k;
      view.cx = wx - fx * w2 + w2 / 2; view.cy = wy - fy * h2 + h2 / 2;
      s.setAttribute('viewBox', vb());
    };
    el.addEventListener('click', (e) => {
      const z = e.target.closest('[data-sd-z]'); if (!z) return;
      const m = z.dataset.sdZ;
      if (m === 'fit') { view.k = 1; view.cx = WW / 2; view.cy = WH / 2; const s = svgEl(); if (s) s.setAttribute('viewBox', vb()); } else zoomAt(view.k * (m === 'in' ? 1.35 : 1 / 1.35));
    });
    el.addEventListener('wheel', (e) => {
      if (!e.target.closest('.sd-view')) return;
      e.preventDefault();
      zoomAt(view.k * Math.exp(-e.deltaY * 0.0018), e.clientX, e.clientY);
    }, { passive: false });
    let drag = null;
    el.addEventListener('pointerdown', (e) => {
      const v = e.target.closest('.sd-view');
      if (!v || e.target.closest('.sd-zoom')) return;
      drag = { x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy };
      v.setPointerCapture(e.pointerId); v.classList.add('dragging');
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const s = svgEl(); if (!s) return;
      const r = s.getBoundingClientRect(), u = (WW / view.k) / r.width;
      view.cx = drag.cx - (e.clientX - drag.x) * u; view.cy = drag.cy - (e.clientY - drag.y) * u;
      s.setAttribute('viewBox', vb());
    });
    const end = () => { drag = null; const v = el.querySelector('.sd-view'); if (v) v.classList.remove('dragging'); };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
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
