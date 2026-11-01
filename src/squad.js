// My Club squad: the seven starters the player picks (Save.data.squad, card ids by engine slot 0..6) and chemistry.
// Chemistry per starter (0..3): in position +1 (out of position −1 instead), shares a nation with a NEIGHBOUR on the
// pitch (ADJ) +1, shares a club with a neighbour +1. Chemistry nudges the starter's ratings in the match (−2 .. +3 on every stat).
// No DOM; loads after data.js (node-loadable).
(function (root) {
  'use strict';
  const R = root.Rugby;
  const FWD = ['PR', 'HK', 'LK', 'FL', 'N8'];
  // engine slots: 0/6 wings, 1 scrum-half, 2–4 forwards, 5 fly-half / centre
  const FR = () => !!(R && R.I18n && R.I18n.lang === 'fr');
  const slot = (en, fr, f) => ({ get label() { return FR() ? fr : en; }, fits: f });
  const SLOTS = [
    slot('WING', 'AILIER', ['WG', 'FB', 'CE']),
    slot('SH', 'DM', ['SH']),
    slot('FWD', 'AV', FWD),
    slot('FWD', 'AV', FWD),
    slot('FWD', 'AV', FWD),
    slot('FH', 'DO', ['FH', 'CE']),
    slot('WING', 'AILIER', ['WG', 'FB', 'CE']),
  ];
  // neighbouring slots on the My Club pitch: front row 2-3-4, half-backs 1 / 5, wings 0 / 6
  const ADJ = [[2, 3], [3, 4], [2, 1], [3, 1], [3, 5], [4, 5], [1, 5], [1, 0], [5, 6]];
  const near = (i) => ADJ.filter((p) => p.includes(i)).map((p) => (p[0] === i ? p[1] : p[0]));
  const fits = (slot, card) => !!card && SLOTS[slot].fits.includes(card.pos);

  // per-starter chemistry for a lineup of cards (nulls allowed)
  function chemistry(cards) {
    const per = cards.map((c, i) => {
      if (!c) return 0;
      let ch = fits(i, c) ? 1 : -1;
      if (near(i).some((j) => cards[j] && cards[j].nat === c.nat)) ch++;
      if (c.teamId && near(i).some((j) => cards[j] && cards[j].teamId === c.teamId)) ch++;
      return Math.max(0, ch);
    });
    return { per, total: per.reduce((a, b) => a + b, 0), max: 21 };
  }
  // stat change in the match for a starter's chemistry (0 → −2 when out of position, 3 → +3)
  const boost = (ch, inPos) => (inPos ? [0, 0, 1, 3][ch] : [-2, -1, 0, 1][ch]);

  // the saved squad as cards (only owned ones), or null when none is saved
  function saved() {
    const sq = R.Save && R.Save.data.squad;
    if (!Array.isArray(sq) || sq.length !== 7) return null;
    const card = R.ownedCard || R.cardById;
    return sq.map((id) => (id && R.Save.has(id) ? card(id) || null : null));
  }
  // best automatic seven from owned cards (same picks as the engine)
  function auto(owned) {
    const cards = owned.map((id) => (R.ownedCard || R.cardById)(id)).filter(Boolean);
    const lu = R.buildLineup ? R.buildLineup(cards) : [];
    return lu.map((p) => (cards.includes(p) ? p : null));
  }
  // starters for My Club: the saved squad, gaps filled automatically from the rest of the collection
  function starters(owned) {
    const sv = saved();
    if (!sv) return auto(owned);
    const used = new Set(sv.filter(Boolean).map((c) => c.id));
    const rest = owned.filter((id) => !used.has(id));
    const fill = auto(rest);
    return sv.map((c, i) => c || fill[i] || null);
  }
  // a playable copy of a card with its chemistry applied
  function withChem(card, slot, ch) {
    const b = boost(ch, fits(slot, card));
    const k = (v) => Math.max(30, Math.min(99, (v || 70) + b));
    return Object.assign({}, card, { ovr: k(card.ovr), pac: k(card.pac), pow: k(card.pow), tac: k(card.tac), han: k(card.han), kic: k(card.kic), chem: ch, base: card });
  }
  function rating(cards) {
    const list = cards.filter(Boolean);
    if (!list.length) return 50;
    return Math.round((list.reduce((a, c) => a + c.ovr, 0) + (7 - list.length) * 55) / 7);
  }

  R.Squad = { SLOTS, ADJ, fits, chemistry, boost, saved, auto, starters, withChem, rating };
})(typeof globalThis !== 'undefined' ? globalThis : this);
