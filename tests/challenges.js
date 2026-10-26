// Squad-building challenges (src/challenges.js): sequence, requirement predicates, weekly reset, claim-once. node tests/challenges.js
global.Rugby = {};
require('../src/data/teams_top14.js');
require('../src/data/teams_intl.js');
require('../src/data/icons.js');
require('../src/data.js');
const R = global.Rugby;
// in-memory Save with the same API as src/save.js
const data = { credits: 0, cards: {}, cardLv: {}, squad: null };
let setCalls = [];
R.Save = { get data() { return data; }, get credits() { return data.credits; }, addCredits(n) { data.credits += n; }, spend(n) { if (data.credits < n) return false; data.credits -= n; return true; },
  set(k, v) { data[k] = v; setCalls.push(k); }, owned() { return Object.keys(data.cards); }, has(id) { return !!data.cards[id]; } };
require('../src/squad.js');
require('../src/upgrade.js');
const C = require('../src/challenges.js');
const DEFS = C.DEFS;

let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('FAIL:', m); } };

// fixed clock: Monday 2026-10-26, movable
const MONDAY = Date.UTC(2026, 9, 26);
let T = MONDAY;
C.now = () => T;
const reset = () => { delete data.challenges; data.cards = {}; data.cardLv = {}; data.squad = null; data.credits = 0; setCalls = []; };
const day = 864e5;

// ---------- helpers: squads and matches ----------
const grant = (ids) => ids.forEach((id) => { data.cards[id] = 1; });
// the my-club team as it is fielded: lineup with chemistry applied + total chemistry
function teamOf(list) {
  const cards = list.map((id) => R.ownedCard(id));
  const chem = R.Squad.chemistry(cards);
  return { id: 'myclub', lineup: cards.map((c, i) => R.Squad.withChem(c, i, chem.per[i])), chemistry: chem.total };
}
const winGame = (sa = 21, sb = 7) => ({ diffName: 'normal', teamDefs: [{ id: 'myclub' }, { id: 'toulouse' }], teams: [{ score: sa, tries: 2 }, { score: sb, tries: 1 }] });
const oppGame = () => ({ diffName: 'normal', teamDefs: [{ id: 'toulouse' }, { id: 'myclub' }], teams: [{ score: 21, tries: 2 }, { score: 7, tries: 1 }] });
const field = (ids) => { data.squad = ids.slice(); grant(ids); return ids; };
const play = (team, g) => C.track(g || winGame(), team);
const statusOf = (id) => C.all().find((d) => d.id === id).status;

// squads by predicate from the real card pool
const pool = R.CARD_POOL;
const pickN = (pred, n, used) => { if (n <= 0) return []; const out = []; for (const c of pool) { if (pred(c) && !used.has(c.id)) { used.add(c.id); out.push(c.id); if (out.length === n) break; } } return out; };
const bronzes = (n, used) => pickN((c) => c.rarity === 'bronze' && c.ovr <= 75, n, used);   // lean/foundation squads
const cheap80 = (n, used) => pickN((c) => c.rarity !== 'icon' && c.ovr <= 80, n, used);     // tight-budget squads
const golds = (n, used) => pickN((c) => c.rarity === 'gold', n, used);
// 7 gold-or-better-eligible slots: exactly n golds + the rest bronze/silver
function squadWithGold(n) {
  const used = new Set();
  return golds(n, used).concat(bronzes(7 - n, used));
}
// 7 in-position FRA players from one club: chemistry 21 (every card: position + club + nation)
function chemSquad() {
  for (const t of R.ALL_TEAMS.filter((x) => x.league === 'top14')) {
    const cards = pool.filter((c) => c.teamId === t.id && c.nat === 'FRA');
    const sel = [];
    for (let i = 0; i < 7; i++) sel.push(cards.find((c) => R.Squad.SLOTS[i].fits.includes(c.pos) && !sel.includes(c)) || null);
    if (sel.every(Boolean)) return sel.map((c) => c.id);
  }
  return null;
}
// 7 bronzes from distinct clubs and nations: chemistry far below 17
function lowChemSquad() {
  const out = [], clubs = new Set(), nats = new Set();
  for (const c of pool.filter((x) => x.rarity === 'bronze')) {
    if (clubs.has(c.teamId) || nats.has(c.nat)) continue;
    clubs.add(c.teamId); nats.add(c.nat); out.push(c.id);
    if (out.length === 7) break;
  }
  return out;
}
// only DEFS[idx] active: everything before it done + claimed, so a track can only return it
function openOnly(id) {
  const idx = DEFS.findIndex((d) => d.id === id);
  const st = { done: {}, claimed: {}, unlocked: {} };
  for (let i = 0; i < idx; i++) { st.done[DEFS[i].id] = DEFS[i].weekly ? C.weekKey(T) : T; st.claimed[DEFS[i].id] = st.done[DEFS[i].id]; }
  if (idx > 0) st.unlocked[id] = T;
  data.challenges = st;
}

// ---------- 1. definitions ----------
ok(DEFS.length >= 6 && DEFS.length <= 10, `6-10 challenges (got ${DEFS.length})`);
ok(new Set(DEFS.map((d) => d.id)).size === DEFS.length, 'unique ids');
ok(DEFS.every((d) => d.id && d.name && d.desc && d.reward && d.reward.credits > 0), 'every challenge has id, name, desc, credits');
ok(DEFS.filter((d) => d.weekly).length === 3 && DEFS.slice(0, 6).every((d) => !d.weekly), '6 one-time challenges, then weeklies');
ok(DEFS.every((d) => d.reward.credits >= 50 && d.reward.credits <= 500), 'credit rewards in a sane range');
ok(DEFS.filter((d) => d.reward.pack).every((d) => R.PACKS.some((p) => p.id === d.reward.pack)), 'pack rewards are real pack ids');
ok(!JSON.stringify(DEFS).includes('CPU'), 'never says CPU');

// ---------- 2. week key ----------
ok(/^\d{4}-W\d{2}$/.test(C.weekKey(T)), `week key format (${C.weekKey(T)})`);
ok(C.weekKey(T) === C.weekKey(T + 6 * day), 'same week Monday to Sunday');
ok(C.weekKey(T) !== C.weekKey(T + 7 * day), 'next Monday is a new week');
ok(C.weekKey(T) === C.weekKey(T), 'week key deterministic');

// ---------- 3. initial state and locked flow ----------
reset();
ok(statusOf(DEFS[0].id) === 'active', 'first challenge active from the start');
ok(C.all().slice(1).every((d) => d.status === 'locked'), 'everything else locked');
ok(C.claimable().length === 0, 'nothing claimable yet');
ok(C.track(null, null).length === 0 && C.track({}, null).length === 0, 'no game, no crash');

reset();
{
  const seven = bronzes(7, new Set());
  grant(seven);
  const team = teamOf(seven);                       // lineup fielded but nothing saved in My Club
  ok(play(team).length === 0, 'no saved squad: Seven Strong does not complete');
  ok(play(team, winGame(14, 14)).length === 0, 'a draw completes nothing');
  ok(play(team, winGame(7, 21)).length === 0, 'a defeat completes nothing');
  ok(play(null, oppGame()).length === 0, 'a match that is not My Club tracks nothing');
  ok(C.track(winGame(), { id: 'toulouse', lineup: [] }).length === 0, 'a team that is not My Club tracks nothing');
  field(seven);
  const fresh = play(team);
  ok(fresh.length === 1 && fresh[0].id === 'seven-strong' && fresh[0].status === 'done' && fresh[0].reward.credits === 150, 'saved seven + win completes Seven Strong');
  ok(play(team).length === 0, 'a second identical match completes nothing new');
  ok(statusOf('seven-strong') === 'done' && C.claimable().map((d) => d.id).join() === 'seven-strong', 'done and claimable');
  ok(data.challenges.done['seven-strong'] != null, 'completion persisted in Save.data.challenges');
}

// a locked challenge never completes even when its requirement is met
reset();
{
  const seven = squadWithGold(2);
  grant(seven); data.squad = seven;               // champagne-two's requirement, but it is locked
  const fresh = play(teamOf(seven));
  ok(fresh.length === 1 && fresh[0].id === 'seven-strong', 'locked challenges do not complete');
  ok(statusOf('champagne-two') === 'locked', 'champagne-two still locked');
}

// ---------- 4. requirement predicates: true/false cases ----------
const def = (id) => DEFS.find((d) => d.id === id);
const ctx = (o) => Object.assign({ win: true, draw: false, diff: 'normal', cards: [], full: false, ownPicks: false, gold: 0, maxClub: 0, maxNat: 0, chem: 0, chemPct: 0, maxOvr: 0 }, o);
{
  ok(def('seven-strong').test(ctx({ win: true, full: true, ownPicks: true })), 'seven-strong: own full seven + win');
  ok(!def('seven-strong').test(ctx({ win: true, full: true, ownPicks: false })), 'seven-strong: auto-picked seven is not enough');
  ok(!def('seven-strong').test(ctx({ win: false, full: true, ownPicks: true })), 'seven-strong: needs the win');
  ok(!def('seven-strong').test(ctx({ win: true, full: false, ownPicks: true })), 'seven-strong: needs all seven slots');
  ok(def('champagne-two').test(ctx({ full: true, gold: 2 })), 'champagne-two: exactly 2 gold');
  ok(!def('champagne-two').test(ctx({ full: true, gold: 3 })), 'champagne-two: 3 gold fails');
  ok(!def('champagne-two').test(ctx({ full: true, gold: 1 })), 'champagne-two: 1 gold fails');
  ok(!def('champagne-two').test(ctx({ win: false, full: true, gold: 2 })), 'champagne-two: needs the win');
  ok(def('club-core').test(ctx({ full: true, maxClub: 4 })) && !def('club-core').test(ctx({ full: true, maxClub: 3 })), 'club-core: 4 same club, not 3');
  ok(def('four-nation').test(ctx({ full: true, maxNat: 4 })) && !def('four-nation').test(ctx({ full: true, maxNat: 3 })), 'four-nation: 4 same nation, not 3');
  ok(def('perfect-blend').test(ctx({ full: true, chem: 17, chemPct: 81 })), 'perfect-blend: chemistry 17 (81%)');
  ok(!def('perfect-blend').test(ctx({ full: true, chem: 16, chemPct: 76 })), 'perfect-blend: chemistry 16 (76%) fails');
  ok(def('tight-budget').test(ctx({ full: true, maxOvr: 80 })) && !def('tight-budget').test(ctx({ full: true, maxOvr: 81 })), 'tight-budget: max 80, not 81');
  ok(def('lean-machine').test(ctx({ full: true, maxOvr: 75 })) && !def('lean-machine').test(ctx({ full: true, maxOvr: 76 })), 'lean-machine: max 75, not 76');
  ok(def('total-sync').test(ctx({ full: true, chem: 19, chemPct: 90 })) && !def('total-sync').test(ctx({ full: true, chem: 18, chemPct: 86 })), 'total-sync: chemistry 19, not 18');
  const b = pool.find((c) => c.rarity === 'bronze'), s = pool.find((c) => c.rarity === 'silver'), g = pool.find((c) => c.rarity === 'gold');
  ok(def('foundation-day').test(ctx({ full: true, cards: [b, s] })), 'foundation-day: bronze and silver only');
  ok(!def('foundation-day').test(ctx({ full: true, cards: [b, s, g] })), 'foundation-day: a gold card fails');
}

// track-level true/false cases (only the challenge under test is active)
reset();
{
  const chemIds = chemSquad(), lowIds = lowChemSquad();
  ok(chemIds && R.Squad.chemistry(chemIds.map(R.ownedCard)).total >= 19, 'the club/nation seven really has 19+ chemistry');
  ok(lowIds.length === 7 && R.Squad.chemistry(lowIds.map(R.ownedCard)).total < 17, `the low-chem seven is below 17 (${R.Squad.chemistry(lowIds.map(R.ownedCard)).total})`);

  openOnly('seven-strong');
  const seven = bronzes(7, new Set());
  grant(seven.slice(0, 6)); data.squad = seven.slice();      // one card of the saved squad is not owned
  ok(play(teamOf(seven)).length === 0, 'saved squad with an unowned card does not complete');
  grant(seven.slice(6));
  ok(play(teamOf(seven)).map((d) => d.id).join() === 'seven-strong', 'all seven owned completes');

  openOnly('champagne-two');
  ok(play(teamOf(field(squadWithGold(3)))).length === 0, '3 golds does not complete champagne-two');
  ok(play(teamOf(field(squadWithGold(1)))).length === 0, '1 gold does not complete champagne-two');
  ok(play(teamOf(field(squadWithGold(2)))).map((d) => d.id).join() === 'champagne-two', 'exactly 2 golds completes');

  openOnly('club-core');
  const used = new Set(), clubCards = pickN((c) => c.teamId === 'toulouse', 4, used).concat(bronzes(3, used));
  const used2 = new Set(), club3 = pickN((c) => c.teamId === 'toulouse', 3, used2).concat(bronzes(4, used2));
  ok(play(teamOf(field(club3))).length === 0, '3 from one club does not complete');
  ok(play(teamOf(field(clubCards))).map((d) => d.id).join() === 'club-core', '4 from one club completes');

  openOnly('four-nation');
  const nu = new Set(), nat4 = pickN((c) => c.nat === 'FRA', 4, nu).concat(pickN((c) => c.nat !== 'FRA', 3, nu));
  const nu2 = new Set(), nat3 = pickN((c) => c.nat === 'FRA', 3, nu2).concat(pickN((c) => c.nat !== 'FRA', 4, nu2));
  ok(play(teamOf(field(nat3))).length === 0, '3 from one nation does not complete');
  ok(play(teamOf(field(nat4))).map((d) => d.id).join() === 'four-nation', '4 from one nation completes');

  openOnly('perfect-blend');
  ok(play(teamOf(field(lowIds))).length === 0, 'low chemistry does not complete');
  ok(play(teamOf(field(chemIds))).map((d) => d.id).join() === 'perfect-blend', 'high chemistry completes');

  openOnly('total-sync');
  ok(play(teamOf(field(lowIds))).length === 0, 'low chemistry does not complete total-sync');
  ok(play(teamOf(field(chemIds))).map((d) => d.id).join() === 'total-sync', 'chem 21 completes total-sync');

  openOnly('tight-budget');
  const u3 = new Set(), under = cheap80(7, u3);
  ok(under.every((id) => R.ownedCard(id).ovr <= 80) && play(teamOf(field(under))).map((d) => d.id).join() === 'tight-budget', 'a seven rated 80 or less completes');
  const over = under.slice(0, 6).concat(pickN((c) => c.ovr >= 81 && c.ovr <= 85, 1, u3));
  ok(play(teamOf(field(over))).length === 0, 'one player rated 81+ fails');
  // upgrade levels count: an 80 pushed to 81 by a level fails the budget
  const lv80 = pool.find((c) => c.ovr === 80 && c.rarity !== 'icon');
  ok(!!lv80, 'an 80-rated card exists in the pool');
  const sq = under.slice(0, 6).concat([lv80.id]);
  grant(sq); data.squad = sq;
  ok(play(teamOf(sq)).length === 0, 'not completed before the level');
  data.cardLv[lv80.id] = { lv: 1, xp: 0 };
  ok(R.ownedCard(lv80.id).ovr === 81, 'the upgrade pushes the card to 81');
  ok(play(teamOf(sq)).length === 0, 'an upgraded card rated 81 fails tight-budget');
  delete data.cardLv[lv80.id];

  openOnly('lean-machine');
  const u4 = new Set(), lean = bronzes(7, u4);
  ok(play(teamOf(field(lean))).map((d) => d.id).join() === 'lean-machine', 'a seven rated 75 or less completes');
  const fat = lean.slice(0, 6).concat(pickN((c) => c.ovr >= 76 && c.ovr <= 80, 1, u4));
  ok(play(teamOf(field(fat))).length === 0, 'one player rated 76+ fails');

  openOnly('foundation-day');
  ok(play(teamOf(field(squadWithGold(0)))).map((d) => d.id).join() === 'foundation-day', 'bronze/silver seven completes');
  ok(play(teamOf(field(squadWithGold(1)))).length === 0, 'one gold card fails');
}

// ---------- 5. claim pays exactly once (one-time) ----------
reset();
{
  const seven = field(bronzes(7, new Set()));
  const rw = play(teamOf(seven)).length === 1 ? C.claim('seven-strong') : null;
  ok(rw && rw.credits === 150 && rw.pack == null, 'claim returns the reward');
  ok(data.credits === 150, 'credits paid');
  ok(statusOf('seven-strong') === 'claimed', 'claimed status');
  ok(C.claim('seven-strong') === null && data.credits === 150, 'a second claim pays nothing');
  ok(C.claim('champagne-two') === null, 'a locked challenge cannot be claimed');
  ok(C.claim('nope') === null, 'an unknown id cannot be claimed');
  ok(statusOf('champagne-two') === 'active', 'claiming unlocks the next challenge');
  ok(setCalls.includes('challenges'), 'claim persists through Save.set("challenges")');
}

// ---------- 6. weekly challenges: once per week, reset on a new week ----------
reset();
{
  openOnly('lean-machine');
  const lean = bronzes(7, new Set()); grant(lean); data.squad = lean;
  const team = teamOf(lean);
  ok(play(team).map((d) => d.id).join() === 'lean-machine', 'weekly completes');
  ok(statusOf('lean-machine') === 'done', 'done this week');
  const rw = C.claim('lean-machine');
  ok(rw && rw.credits === 180 && data.credits === 180, 'weekly claim pays');
  ok(statusOf('lean-machine') === 'claimed', 'claimed this week');
  ok(C.claim('lean-machine') === null && data.credits === 180, 'no second claim in the same week');
  ok(play(team).every((d) => d.id !== 'lean-machine'), 'no re-completion of the weekly in the same week (later challenges may unlock)');
  T += 8 * day;                                             // next week
  ok(statusOf('lean-machine') === 'active', 'a new week resets the weekly (still unlocked)');
  ok(C.claim('lean-machine') === null, 'last week\'s completion cannot be claimed anymore');
  ok(play(team).some((d) => d.id === 'lean-machine'), 'completes again');
  const rw2 = C.claim('lean-machine');
  ok(rw2 && rw2.credits === 180 && data.credits === 360, 'the weekly pays again in the new week');
}
reset();
{
  // a weekly completion expires if it is not claimed before the week rolls over
  openOnly('total-sync');
  const chemIds = chemSquad(); grant(chemIds); data.squad = chemIds;
  ok(play(teamOf(chemIds)).map((d) => d.id).join() === 'total-sync', 'total-sync completes');
  T += 8 * day;
  ok(statusOf('total-sync') === 'active' && C.claimable().length === 0, 'unclaimed weekly completion expires');
  ok(C.claim('total-sync') === null, 'expired completion cannot be claimed');
  ok(play(teamOf(chemIds)).map((d) => d.id).join() === 'total-sync', 'can be completed again this week');
  const rw = C.claim('total-sync');
  ok(rw && rw.pack === 'silver', 'total-sync pays a free silver pack');
}
reset();
{
  openOnly('foundation-day');
  const seven = field(bronzes(7, new Set()));
  play(teamOf(seven));
  const rw = C.claim('foundation-day');
  ok(rw && rw.pack === 'bronze' && R.PACKS.some((p) => p.id === rw.pack), 'foundation-day pays a free bronze pack');
}

// ---------- 7. the whole sequence in order, rewards add up ----------
reset();
{
  const statuses = () => C.all().map((d) => d.status);
  ok(play(teamOf(field(bronzes(7, new Set())))).map((d) => d.id).join() === 'seven-strong', 'step 1: seven-strong');
  C.claim('seven-strong');
  ok(play(teamOf(field(squadWithGold(2)))).map((d) => d.id).join() === 'champagne-two', 'step 2: champagne-two');
  C.claim('champagne-two');
  const u = new Set(), club = pickN((c) => c.teamId === 'toulouse', 4, u).concat(bronzes(3, u));
  ok(play(teamOf(field(club))).map((d) => d.id).join() === 'club-core', 'step 3: club-core');
  C.claim('club-core');
  const n = new Set(), nat = pickN((c) => c.nat === 'FRA', 4, n).concat(pickN((c) => c.nat !== 'FRA', 3, n));
  ok(play(teamOf(field(nat))).map((d) => d.id).join() === 'four-nation', 'step 4: four-nation');
  C.claim('four-nation');
  const chemIds = chemSquad();
  const chemTeam = teamOf(field(chemIds));
  ok(R.Squad.chemistry(chemIds.map(R.ownedCard)).total >= 17 && play(chemTeam).map((d) => d.id).join() === 'perfect-blend', 'step 5: perfect-blend');
  C.claim('perfect-blend');
  const u2 = new Set(), cheap = bronzes(7, u2), cheapTeam = teamOf(field(cheap));
  ok(play(cheapTeam).map((d) => d.id).join() === 'tight-budget', 'step 6: tight-budget');
  C.claim('tight-budget');
  ok(statuses().slice(0, 6).every((s) => s === 'claimed') && statuses()[6] === 'active', 'one-time challenges claimed in order, first weekly unlocked');
  ok(play(cheapTeam).map((d) => d.id).join() === 'lean-machine', 'step 7: lean-machine (same budget seven)');
  C.claim('lean-machine');
  ok(play(cheapTeam).map((d) => d.id).join() === 'foundation-day', 'step 8: foundation-day');
  C.claim('foundation-day');
  ok(play(chemTeam).map((d) => d.id).join() === 'total-sync', 'step 9: total-sync');
  C.claim('total-sync');
  ok(C.all().every((d) => d.status === 'claimed'), 'all nine claimed');
  const total = DEFS.reduce((a, d) => a + d.reward.credits, 0);
  ok(data.credits === total, `every reward paid exactly once (${data.credits} = ${total})`);
  const st = data.challenges;
  ok(Object.keys(st.claimed).length === DEFS.length && Object.keys(st.unlocked).length === DEFS.length - 1, 'state: 9 claims, 8 unlock marks');
  ok(statuses().every((s) => s === 'claimed'), 'end state all claimed');
  play(chemTeam);                                          // nothing left to complete
  ok(C.claimable().length === 0 && play(teamOf(field(bronzes(7, new Set())))).length === 0, 'nothing more completes or claims');
}

// ---------- 8. persistence shape ----------
{
  const st = data.challenges;
  ok(st && st.done && st.claimed && st.unlocked, 'Save.data.challenges has done/claimed/unlocked');
  ok(typeof st.done['seven-strong'] !== 'undefined' && typeof st.claimed['seven-strong'] !== 'undefined', 'completion and claim recorded');
}

if (fail) { console.log(`${fail} check(s) failed`); process.exit(1); }
console.log(`challenges: all checks passed (${DEFS.length} challenges)`);
