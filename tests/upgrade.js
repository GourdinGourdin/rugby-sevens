// Card upgrades (src/upgrade.js): costs, XP / duplicate level-ups, caps, My Club ratings. node tests/upgrade.js
global.Rugby = {};
require('../src/data/teams_top14.js');
require('../src/data/teams_intl.js');
require('../src/data/icons.js');
require('../src/data.js');
const R = global.Rugby;
// in-memory Save with the same API as src/save.js
const data = { credits: 0, cards: {}, cardLv: {} };
R.Save = { get data() { return data; }, get credits() { return data.credits; }, addCredits(n) { data.credits += n; }, spend(n) { if (data.credits < n) return false; data.credits -= n; return true; },
  set(k, v) { data[k] = v; }, owned() { return Object.keys(data.cards); }, has(id) { return !!data.cards[id]; } };
require('../src/squad.js');
const U = require('../src/upgrade.js');

let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('FAIL:', m); } };
const bronze = R.CARD_POOL.find((c) => c.rarity === 'bronze' && c.ovr < 80);
const id = bronze.id;

ok(!U.check(id).owned, 'unowned card cannot be upgraded');
data.cards[id] = 1;
let k = U.check(id);
ok(k.owned && k.lv === 0 && !k.viaXP, 'fresh card: no material');
ok(U.upgrade(id, 'xp') === 0 && U.upgrade(id, 'dupe') === 0, 'no upgrade without material');

// duplicates are not upgrade material
data.cards[id] = 3; data.credits = 10000;
ok(U.upgrade(id, 'dupe') === 0 && data.cards[id] === 3, 'duplicates cannot be spent on upgrades');
data.cardLv[id] = { lv: 0, xp: U.need(0) };
ok(U.upgrade(id, 'xp') === 1, 'XP + credits → level 1');
ok(data.credits === 10000 - U.cost(bronze, 0), 'credits charged');
const up = R.ownedCard(id);
ok(up.ovr === bronze.ovr + 1 && up.pac === Math.min(99, bronze.pac + 1) && up.lv === 1, '+1 OVR and +1 on stats');
ok(R.cardById(id).ovr === bronze.ovr, 'base card untouched');

// XP route via a match award
const before = U.state(id).xp;
const got = U.award({ won: true, difficulty: 'normal', players: [{ id, name: bronze.name, st: { tries: 2, tackles: 5 } }] });
ok(got.length === 1 && got[0].xp === 60 + 40 + 60 + 15, `match XP formula (${got[0] && got[0].xp})`);
ok(U.state(id).xp === before + got[0].xp, 'XP stored');
data.cardLv[id].xp = U.need(1);
ok(U.upgrade(id, 'xp') === 2 && U.state(id).xp === 0, 'XP bar → level 2, bar spent');

// cap
data.cards[id] = 10;
while (true) { data.cardLv[id].xp = U.need(U.level(id)); if (!U.upgrade(id, 'xp')) break; }
ok(U.level(id) === U.MAX && U.check(id).max, `capped at level ${U.MAX}`);
ok(R.ownedCard(id).ovr === bronze.ovr + U.MAX, 'OVR at cap');
data.cardLv[id].xp = 99999; ok(U.upgrade(id, 'xp') === 0, 'no upgrade past the cap');

// stats never pass 99
const star = R.CARD_POOL.filter((c) => c.rarity !== 'icon').sort((a, b) => b.ovr - a.ovr)[0];
data.cards[star.id] = 1; data.cardLv[star.id] = { lv: 5, xp: 0 };
const s = R.ownedCard(star.id);
ok(['ovr', 'pac', 'pow', 'tac', 'han', 'kic'].every((f) => s[f] <= 99), 'stats capped at 99');

// My Club plays at the upgraded level
data.squad = null;
const team = R.myClubTeam(R.Save.owned());
const p = team.players.find((x) => x.id === id) || team.lineup.find((x) => x && x.id === id);
ok(p && p.ovr >= bronze.ovr + U.MAX - 2, `My Club uses upgraded ratings (${p && p.ovr})`);

// players not owned get no XP; maxed cards get none either
ok(U.award({ won: true, players: [{ id: 'nobody', st: {} }, { id, st: {} }] }).length === 0, 'no XP for unowned or maxed cards');

if (fail) { console.log(`${fail} check(s) failed`); process.exit(1); }
console.log('upgrade: all checks passed');
