// SQUAD-BUILDING CHALLENGES: a fixed sequence of squad requirements for My Club, checked after every match.
// No DOM; works headless in Node (module.exports) and in the browser (Rugby.Challenges).
//
// State (Save.data.challenges = { done, claimed, unlocked }):
//   done[id]     = completion timestamp (one-time) or ISO week key (weekly, only counts for that week)
//   claimed[id]  = claim timestamp (one-time) or ISO week key (weekly, once per week)
//   unlocked[id] = timestamp of the moment the challenge became reachable
//
// Rules:
//   - The first challenge is always active; claiming a challenge unlocks the next one in the list.
//   - One-time challenges stay done/claimed forever.
//   - Weekly challenges stay unlocked forever after they are reached and pay once per ISO week
//     (weekKey()); a weekly completion only counts for the week it was achieved in.
//
// Wiring (browser, done by the parent when merging): call Challenges.track(finishedGame, myClubTeam)
// once after a My Club match (the returned list is what the full-time screen shows), and Challenges.claim(id)
// on the hub; claim() adds the credits itself and returns { credits, pack } where pack is a pack id to open
// for free through the existing mechanism (UI.openPack(pack, true), as in daily.js / progress.js).
(function (root) {
  'use strict';
  const R = (root.Rugby = root.Rugby || {});
  const rank = (r) => { const list = R.RARITIES || ['bronze', 'silver', 'gold', 'icon']; return Math.max(0, list.indexOf(r)); };
  const CHEM_MAX = 21;   // squad chemistry scale (src/squad.js: 7 starters, 0..3 each)

  function now() { return API.now ? API.now() : Date.now(); }
  // ISO-8601 week key ("2026-W44"): weekly challenges reset when it changes
  function weekKey(ts) {
    const d = new Date(ts);
    const day = (d.getUTCDay() + 6) % 7;                    // Monday = 0
    d.setUTCDate(d.getUTCDate() - day + 3);                // this week's Thursday
    const first = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const week = Math.ceil(((d - first) / 864e5 + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
  }

  // ---------- challenge definitions ----------
  // Requirements are predicates over the starting seven My Club actually fielded
  // (s = { win, draw, diff, cards, full, ownPicks, ownCount, gold, maxClub, maxNat, chem, chemPct, maxOvr }).
  // meter(s) mirrors the squad part of the predicate for the Défis board ({kind, cur, need, ok}; max = an upper bound).
  // "gold" counts gold-or-better rarities; OVR ratings are the played ones (upgrade level applied).
  const DEFS = [
    { id: 'seven-strong', name: 'Seven Strong', desc: 'Save a full starting seven of your own in My Club, then win a match with it.',
      reward: { credits: 150 }, meter: (s) => ({ kind: 'own', cur: s.ownCount, need: 7, ok: s.ownPicks }),
      test: (s) => s.win && s.ownPicks && s.full },
    { id: 'champagne-two', name: 'Champagne Standard', desc: 'Win a match with exactly two gold-or-better players in your starting seven.',
      reward: { credits: 200 }, meter: (s) => ({ kind: 'gold', cur: s.gold, need: 2, ok: s.gold === 2, exact: true }),
      test: (s) => s.win && s.full && s.gold === 2 },
    { id: 'club-core', name: 'Club Core', desc: 'Win a match with at least four players from the same club in your starting seven.',
      reward: { credits: 220 }, meter: (s) => ({ kind: 'club', cur: s.maxClub, need: 4, ok: s.maxClub >= 4 }),
      test: (s) => s.win && s.full && s.maxClub >= 4 },
    { id: 'four-nation', name: 'Four of a Nation', desc: 'Win a match with at least four players from the same nation in your starting seven.',
      reward: { credits: 220 }, meter: (s) => ({ kind: 'nat', cur: s.maxNat, need: 4, ok: s.maxNat >= 4 }),
      test: (s) => s.win && s.full && s.maxNat >= 4 },
    { id: 'perfect-blend', name: 'Perfect Blend', desc: 'Win a match with squad chemistry of 80% or higher (17 of 21).',
      reward: { credits: 250 }, meter: (s) => ({ kind: 'chem', cur: s.chemPct, need: 80, ok: s.chemPct >= 80 }),
      test: (s) => s.win && s.full && s.chemPct >= 80 },
    { id: 'tight-budget', name: 'Tight Budget', desc: 'Win a match without any player in your starting seven rated above 80.',
      reward: { credits: 250 }, meter: (s) => ({ kind: 'ovr', cur: s.maxOvr, need: 80, ok: s.maxOvr <= 80, max: true }),
      test: (s) => s.win && s.full && s.maxOvr <= 80 },
    { id: 'lean-machine', name: 'Lean Machine', desc: 'Win a match without any player in your starting seven rated above 75. Resets every week.', weekly: true,
      reward: { credits: 180 }, meter: (s) => ({ kind: 'ovr', cur: s.maxOvr, need: 75, ok: s.maxOvr <= 75, max: true }),
      test: (s) => s.win && s.full && s.maxOvr <= 75 },
    { id: 'foundation-day', name: 'Foundation Day', desc: 'Win a match with a starting seven of only bronze and silver players. Resets every week.', weekly: true,
      reward: { credits: 150, pack: 'bronze' }, meter: (s) => ({ kind: 'gold', cur: s.gold, need: 0, ok: s.gold === 0, max: true }),
      test: (s) => s.win && s.full && s.cards.every((c) => rank(c.rarity) < rank('gold')) },
    { id: 'total-sync', name: 'Total Sync', desc: 'Win a match with squad chemistry of 90% or higher (19 of 21). Resets every week.', weekly: true,
      reward: { credits: 200, pack: 'silver' }, meter: (s) => ({ kind: 'chem', cur: s.chemPct, need: 90, ok: s.chemPct >= 90 }),
      test: (s) => s.win && s.full && s.chemPct >= 90 },
  ];

  // French names / descriptions; name and desc follow Rugby.I18n when it is loaded (English otherwise, e.g. in Node)
  const FR_TXT = {"seven-strong": ["Sept de cœur", "Enregistre un sept de départ complet choisi par toi dans Mon club, puis gagne un match avec."], "champagne-two": ["Cuvée champagne", "Gagne un match avec exactement deux joueurs Or ou mieux dans ton sept de départ."], "club-core": ["L’ossature du club", "Gagne un match avec au moins quatre joueurs du même club dans ton sept de départ."], "four-nation": ["Quatre d’une nation", "Gagne un match avec au moins quatre joueurs de la même nation dans ton sept de départ."], "perfect-blend": ["Alchimie parfaite", "Gagne un match avec une cohésion d’équipe de 80 % ou plus (17 sur 21)."], "tight-budget": ["Budget serré", "Gagne un match sans aucun joueur noté au-dessus de 80 dans ton sept de départ."], "lean-machine": ["Commando", "Gagne un match sans aucun joueur noté au-dessus de 75 dans ton sept de départ. Remis à zéro chaque semaine."], "foundation-day": ["Les fondations", "Gagne un match avec un sept de départ composé uniquement de joueurs Bronze et Argent. Remis à zéro chaque semaine."], "total-sync": ["Synchro totale", "Gagne un match avec une cohésion d’équipe de 90 % ou plus (19 sur 21). Remis à zéro chaque semaine."]};
  for (const d of DEFS) {
    const en = { name: d.name, desc: d.desc }, fr = FR_TXT[d.id];
    const pick = (k, i) => (fr && R.I18n && R.I18n.lang === 'fr' ? fr[i] : en[k]);
    Object.defineProperty(d, 'name', { get: () => pick('name', 0), enumerable: true });
    Object.defineProperty(d, 'desc', { get: () => pick('desc', 1), enumerable: true });
  }

  // ---------- state ----------
  const blank = () => ({ done: {}, claimed: {}, unlocked: {} });
  const store = () => (R.Save ? (R.Save.data.challenges = R.Save.data.challenges || blank()) : blank());
  const persist = () => { if (R.Save) R.Save.set('challenges', store()); };

  // locked → active → done → claimed (weekly: back to active when the week rolls over)
  function statusOf(def, st) {
    if (def !== DEFS[0] && !st.unlocked[def.id]) return 'locked';
    const wk = weekKey(now());
    if (def.weekly) {
      if (st.claimed[def.id] === wk) return 'claimed';
      if (st.done[def.id] === wk) return 'done';
      return 'active';
    }
    if (st.claimed[def.id] != null) return 'claimed';
    if (st.done[def.id] != null) return 'done';
    return 'active';
  }

  // ---------- evaluation ----------
  // Facts about one finished match, from the Game (team 0 = My Club) and the my-club team actually fielded.
  function context(match, myTeam) {
    const a = match.teams[0], b = match.teams[1];
    const win = a.score > b.score, draw = a.score === b.score;
    const saved = R.Squad && R.Squad.saved ? R.Squad.saved() : null;      // the player's own picks (no auto-fill)
    const lineup = (myTeam && Array.isArray(myTeam.lineup) && myTeam.lineup.length ? myTeam.lineup : saved) || [];
    // the cards as they play: upgrade level applied, chemistry boost excluded (base of a withChem copy)
    const cards = lineup.filter(Boolean).map((c) => c.base || c);
    const chem = myTeam && typeof myTeam.chemistry === 'number' ? myTeam.chemistry
      : R.Squad ? R.Squad.chemistry(lineup).total : 0;
    const counts = (key) => { const m = {}; for (const c of cards) if (c[key]) m[c[key]] = (m[c[key]] || 0) + 1; return Math.max(0, ...Object.values(m)); };
    return {
      win, draw, diff: match.diffName || null,
      cards, full: cards.length === 7,
      ownPicks: !!(saved && saved.every(Boolean)),
      ownCount: saved ? saved.filter(Boolean).length : 0,
      gold: cards.filter((c) => rank(c.rarity) >= rank('gold')).length,
      maxClub: counts('teamId'), maxNat: counts('nat'),
      chem, chemPct: Math.round((chem / CHEM_MAX) * 100),
      maxOvr: cards.reduce((hi, c) => Math.max(hi, c.ovr || 0), 0),
    };
  }

  // Called with the finished Game (team 0 = My Club) and the my-club team fielded.
  // Returns the challenges completed by this match (for the full-time screen), or [] when it is not a My Club match.
  function track(match, myTeam) {
    if (!match || !Array.isArray(match.teams) || !match.teams[0] || !match.teams[1]) return [];
    const isMyClub = (myTeam && myTeam.id === 'myclub') || (match.teamDefs && match.teamDefs[0] && match.teamDefs[0].id === 'myclub');
    if (!isMyClub) return [];
    const ctx = context(match, myTeam);
    const st = store(), t = now(), wk = weekKey(t), fresh = [];
    for (const def of DEFS) {
      const s = statusOf(def, st);
      if (s !== 'active') continue;                       // locked, already done or already claimed this week
      let pass = false;
      try { pass = !!def.test(ctx); } catch (e) { /* a broken predicate never blocks the rest */ }
      if (!pass) continue;
      st.done[def.id] = def.weekly ? wk : t;
      fresh.push({ id: def.id, name: def.name, desc: def.desc, weekly: !!def.weekly, reward: def.reward, status: 'done' });
    }
    if (fresh.length) persist();
    return fresh;
  }

  // Pay a completed challenge once: credits now, pack id in the result (open it for free via UI.openPack(pack, true)).
  // Claiming also unlocks the next challenge in the sequence.
  function claim(id) {
    const st = store(), def = DEFS.find((d) => d.id === id);
    if (!def || statusOf(def, st) !== 'done') return null;
    const t = now();
    st.claimed[id] = def.weekly ? weekKey(t) : t;
    const next = DEFS[DEFS.indexOf(def) + 1];
    if (next && !st.unlocked[next.id]) st.unlocked[next.id] = t;
    if (def.reward.credits) R.Save.addCredits(def.reward.credits);
    persist();
    return { id, name: def.name, weekly: !!def.weekly, credits: def.reward.credits, pack: def.reward.pack || null };
  }

  const API = {
    DEFS, weekKey, track, claim,
    now: null,                                    // test hook: () => timestamp (defaults to Date.now())
    all() { const st = store(); return DEFS.map((d) => ({ id: d.id, name: d.name, desc: d.desc, weekly: !!d.weekly, reward: d.reward, status: statusOf(d, st) })); },
    claimable() { return API.all().filter((d) => d.status === 'done'); },
    // read-only: how the seven My Club would field right now measures up to each requirement
    // ({id: {kind, cur, need, ok, full}}; the "win a match" part is left to the board's wording)
    check(myTeam) {
      let s = null;
      try { s = context({ teams: [{ score: 1 }, { score: 0 }] }, myTeam); } catch (e) { return {}; }
      const out = {};
      for (const d of DEFS) { try { out[d.id] = Object.assign({ full: s.full }, d.meter(s)); } catch (e) { /* no meter */ } }
      return out;
    },
    // milliseconds until the weekly challenges reset (next Monday 00:00 UTC, when weekKey() rolls over)
    resetIn() {
      const t = now(), d = new Date(t), day = (d.getUTCDay() + 6) % 7;
      return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 7) - t;
    },
  };
  R.Challenges = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
