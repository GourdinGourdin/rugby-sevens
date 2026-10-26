// Card upgrades: each owned card can be raised up to level 5 (+1 OVR and +1 on every stat per level, capped at 99).
// A level costs credits plus one of: a full training-XP bar (earned by playing matches in My Club's starting seven)
// or a duplicate copy of the card. Stored in Save.data.cardLv = { cardId: { lv, xp } }.
// No DOM; node-loadable (needs Rugby.cardById / Rugby.Save at call time).
(function (root) {
  'use strict';
  const R = (root.Rugby = root.Rugby || {});
  const MAX = 5;
  const need = (lv) => 300 + 150 * lv;                         // training XP from level lv to lv+1
  const BASE = { bronze: 60, silver: 120, gold: 220, icon: 400 };
  const cost = (card, lv) => (BASE[card && card.rarity] || 100) * (lv + 1);   // credits from level lv to lv+1

  const store = () => (R.Save ? (R.Save.data.cardLv = R.Save.data.cardLv || {}) : {});
  const state = (id) => store()[id] || { lv: 0, xp: 0 };
  const level = (id) => state(id).lv || 0;
  const persist = () => { if (R.Save) R.Save.set('cardLv', store()); };

  // playable copy of a card with its level applied (the original card is untouched)
  function apply(card, lv) {
    if (!card) return card;
    lv = lv == null ? level(card.id) : lv;
    if (!lv) return card;
    const k = (v) => Math.min(99, (typeof v === 'number' ? v : 70) + lv);
    return Object.assign({}, card, { ovr: k(card.ovr), pac: k(card.pac), pow: k(card.pow), tac: k(card.tac), han: k(card.han), kic: k(card.kic), lv, baseOvr: card.ovr });
  }
  const copies = (id) => (R.Save && R.Save.data.cards[id]) || 0;

  // what is available to raise a card one level
  function check(id) {
    const card = R.cardById && R.cardById(id), s = state(id);
    if (!card || !copies(id)) return { owned: false };
    const max = s.lv >= MAX || card.ovr + s.lv >= 99;
    const price = cost(card, s.lv);
    return { owned: true, lv: s.lv, xp: s.xp, need: need(s.lv), max, price, credits: R.Save.credits >= price, viaXP: !max && s.xp >= need(s.lv), viaDupe: !max && copies(id) > 1 };
  }
  // raise a card one level; via = 'xp' | 'dupe'. Returns the new level or 0 when not possible.
  function upgrade(id, via) {
    const c = check(id);
    if (!c.owned || c.max || !c.credits) return 0;
    if (via === 'xp' ? !c.viaXP : !c.viaDupe) return 0;
    const s = Object.assign({ lv: 0, xp: 0 }, state(id));
    if (!R.Save.spend(c.price)) return 0;
    if (via === 'xp') s.xp -= need(s.lv);
    else R.Save.data.cards[id] = copies(id) - 1;
    s.lv++;
    if (s.lv >= MAX) s.xp = 0;
    store()[id] = s;
    persist();
    return s.lv;
  }

  // training XP for My Club's seven after a match: { won, draw, difficulty, players: [{ id, name, st }] }
  function xpFor(m, st) {
    const mult = { easy: 0.8, normal: 1, hard: 1.3 }[m.difficulty] || 1;
    const s = st || {};
    return Math.round((60 + (m.won ? 40 : m.draw ? 20 : 0) + 30 * (s.tries || 0) + 3 * (s.tackles || 0) + 12 * (s.breaks || 0) + 8 * (s.offloads || 0) + 6 * (s.turnovers || 0)) * mult);
  }
  function award(m) {
    const out = [];
    for (const p of m.players || []) {
      if (!p.id || !copies(p.id)) continue;
      const s = Object.assign({ lv: 0, xp: 0 }, state(p.id));
      if (s.lv >= MAX) continue;
      const gain = xpFor(m, p.st);
      const before = s.xp >= need(s.lv);
      s.xp = Math.min(need(s.lv) * 2, s.xp + gain);   // bank up to two levels of XP
      store()[p.id] = s;
      out.push({ id: p.id, name: p.name, xp: gain, total: s.xp, need: need(s.lv), lv: s.lv, ready: s.xp >= need(s.lv), fresh: !before && s.xp >= need(s.lv) });
    }
    if (out.length) persist();
    return out;
  }
  // card id for a match player of My Club (players carry names; card ids are slugs of the name)
  function idFor(name) {
    if (!R.slug) return null;
    const s = R.slug(name);
    if (R.cardById(s) && copies(s)) return s;
    if (R.cardById('icon-' + s) && copies('icon-' + s)) return 'icon-' + s;
    return null;
  }
  // from a finished Game where team 0 is My Club
  function awardMatch(g) {
    if (!g || !g.teamDefs || g.teamDefs[0].id !== 'myclub') return [];
    const [a, b] = [g.teams[0].score, g.teams[1].score];
    const players = g.players.filter((p) => p.team === 0).map((p) => ({ id: idFor(p.name), name: p.name, st: p.st }));
    return award({ won: a > b, draw: a === b, difficulty: g.diffName, players });
  }
  // cards with a level-up ready (for badges)
  function ready() {
    if (!R.Save) return [];
    return Object.keys(R.Save.data.cards).filter((id) => { const c = check(id); return c.owned && !c.max && (c.viaXP || c.viaDupe); });
  }

  R.Upgrade = { MAX, need, cost, state, level, apply, check, upgrade, xpFor, award, awardMatch, idFor, ready };
  // owned card as it plays: base card + its upgrade level
  R.ownedCard = (id) => apply(R.cardById ? R.cardById(id) : null);
  if (typeof module !== 'undefined' && module.exports) module.exports = R.Upgrade;
})(typeof globalThis !== 'undefined' ? globalThis : this);
