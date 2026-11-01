// Merges the researched squads (src/data/*.js) into team lists and the collectible card pool.
(function (root) {
  'use strict';
  const R = (root.Rugby = root.Rugby || {});

  const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const rarityOf = (ovr) => (ovr >= 86 ? 'gold' : ovr >= 77 ? 'silver' : 'bronze');

  const top14 = R.TEAMS_TOP14 || [];
  const intl = R.TEAMS_INTL || [];
  R.ALL_TEAMS = top14.concat(intl);
  R.teamById = (id) => R.ALL_TEAMS.find((t) => t.id === id);

  // card pool: every squad player once (club side wins, best rating kept), plus icons
  const pool = new Map();
  for (const t of top14.concat(intl)) {
    for (const p of t.players) {
      const id = slug(p.name);
      const prev = pool.get(id);
      if (prev) { if (p.ovr > prev.ovr) Object.assign(prev, { ovr: p.ovr, pac: p.pac, pow: p.pow, tac: p.tac, han: p.han, kic: p.kic, rarity: rarityOf(p.ovr) }); continue; }
      pool.set(id, { id, name: p.name, pos: p.pos, nat: p.nat, ovr: p.ovr, pac: p.pac, pow: p.pow, tac: p.tac, han: p.han, kic: p.kic, team: t.name, teamId: t.id, colors: t.colors, rarity: rarityOf(p.ovr) });
    }
  }
  for (const p of R.ICONS || []) {
    const id = 'icon-' + slug(p.name);
    pool.set(id, { id, name: p.name, pos: p.pos, nat: p.nat, ovr: p.ovr, pac: p.pac, pow: p.pow, tac: p.tac, han: p.han, kic: p.kic, team: 'Icon · ' + (p.era || ''), era: p.era, blurb: p.blurb, rarity: 'icon', colors: { primary: '#1b1405', secondary: '#e8c45a' } });
  }
  R.CARD_POOL = [...pool.values()];
  R.cardById = (id) => pool.get(id);
  R.RARITIES = ['bronze', 'silver', 'gold', 'icon'];

  const tr = (f, e, v) => (R.I18n ? R.I18n.tr(f, e, v) : (v ? e.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m)) : e));
  // ---------- packs ----------
  R.PACKS = [
    { id: 'bronze', price: 50, cards: 3, odds: { bronze: 0.8, silver: 0.18, gold: 0.02 }, guarantee: null,
      get name() { return 'Bronze Pack'; }, get blurb() { return tr('3 joueurs · surtout du bronze', '3 players · mostly bronze'); } },
    { id: 'silver', price: 100, cards: 4, odds: { bronze: 0.45, silver: 0.45, gold: 0.1 }, guarantee: 'silver',
      get name() { return 'Silver Pack'; }, get blurb() { return tr('4 joueurs · 1 argent ou mieux', '4 players · 1 silver or better'); } },
    { id: 'gold', price: 250, cards: 5, odds: { bronze: 0.15, silver: 0.5, gold: 0.33, icon: 0.02 }, guarantee: 'gold',
      get name() { return 'Gold Pack'; }, get blurb() { return tr('5 joueurs · 1 or garanti · chance de légende', '5 players · 1 gold guaranteed · icon chance'); } },
    { id: 'icon', price: 1000, cards: 3, odds: { silver: 0.2, gold: 0.8 }, guarantee: 'icon',
      get name() { return 'Icon Pack'; }, get blurb() { return tr('3 joueurs · 1 légende garantie', '3 players · 1 icon legend guaranteed'); } },
  ];
  R.DUPE_REFUND = { bronze: 12, silver: 30, gold: 70, icon: 180 };

  const rank = (r) => R.RARITIES.indexOf(r);
  function pickRarity(odds, rnd) {
    let x = rnd(), last = 'bronze';
    for (const [r, w] of Object.entries(odds)) { last = r; if ((x -= w) < 0) return r; }
    return last;
  }
  function pickCard(rarity, rnd, exclude) {
    const list = R.CARD_POOL.filter((c) => c.rarity === rarity && !exclude.has(c.id));
    const all = list.length ? list : R.CARD_POOL.filter((c) => c.rarity === rarity);
    return all[Math.floor(rnd() * all.length)];
  }
  // returns cards sorted so the best is revealed last
  R.openPack = function (packId, rnd = Math.random) {
    const pack = R.PACKS.find((p) => p.id === packId);
    const rarities = [];
    for (let i = 0; i < pack.cards; i++) rarities.push(pickRarity(pack.odds, rnd));
    if (pack.guarantee && !rarities.some((r) => rank(r) >= rank(pack.guarantee))) rarities[0] = pack.guarantee;
    const seen = new Set(), cards = [];
    for (const r of rarities) { const c = pickCard(r, rnd, seen); if (c) { seen.add(c.id); cards.push(c); } }
    return cards.sort((a, b) => rank(a.rarity) - rank(b.rarity) || a.ovr - b.ovr);
  };

  // ---------- rewards ----------
  R.matchReward = function ({ won, draw, tries, difficulty }) {
    const mult = { easy: 0.7, normal: 1, hard: 1.4 }[difficulty] || 1;
    const parts = [[tr('Match joué', 'Played'), 20], won ? [tr('Victoire', 'Victory'), 60] : draw ? [tr('Nul', 'Draw'), 30] : null, tries ? [tr('Essais ×{n}', 'Tries ×{n}', { n: tries }), tries * 10] : null].filter(Boolean);
    const total = Math.round(parts.reduce((a, p) => a + p[1], 0) * mult);
    return { parts, mult, total };
  };

  // the player's own club, built from the cards they own: the starters picked in My Club (src/squad.js) with chemistry
  // applied, or the best seven picked by the engine when no squad is saved
  R.myClubTeam = function (owned) {
    const card = R.ownedCard || R.cardById;   // upgraded cards (upgrade.js) play at their level
    const players = owned.map((id) => card(id)).filter(Boolean);
    const team = {
      id: 'myclub', name: tr('Mon club', 'My Club'), short: tr('MC', 'MYC'), league: 'club', city: tr('Domicile', 'Home'),
      colors: { primary: '#111A2E', secondary: '#E8B64C', shorts: '#0A0E1A', socks: '#111A2E', text: '#E8B64C' },
      rating: players.length ? Math.round(players.slice().sort((a, b) => b.ovr - a.ovr).slice(0, 7).reduce((a, p) => a + p.ovr, 0) / Math.min(7, players.length)) : 50,
      players,
    };
    if (R.Squad && players.length) {
      const st = R.Squad.starters(owned), chem = R.Squad.chemistry(st);
      team.lineup = st.map((c, i) => (c ? R.Squad.withChem(c, i, chem.per[i]) : null));
      const used = new Set(st.filter(Boolean).map((c) => c.id));
      team.players = team.lineup.filter(Boolean).concat(players.filter((c) => !used.has(c.id)));
      team.rating = R.Squad.rating(team.lineup);
      team.chemistry = chem.total;
    }
    if (R.ClubId) {   // the name and colours the player gave their club (stadium.js)
      const c = R.ClubId.get();
      team.name = R.ClubId.name(); team.short = R.ClubId.short();
      team.colors = { primary: c.primary, secondary: c.secondary, shorts: '#0A0E1A', socks: c.primary, text: c.secondary };
    }
    return team;
  };

  // team by id, including the player's own club (built from the cards they own)
  R.resolveTeam = (id) => (id === 'myclub' ? R.myClubTeam(R.Save ? R.Save.owned() : []) : R.teamById(id));

  R.slug = slug;
})(typeof globalThis !== 'undefined' ? globalThis : this);
