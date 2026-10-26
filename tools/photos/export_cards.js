// node tools/photos/export_cards.js > tools/photos/cards.json — the card pool for fetch_photos.py
const path = require('path');
const src = (f) => path.join(__dirname, '..', '..', 'src', f);
globalThis.Rugby = {};
for (const f of ['data/teams_top14.js', 'data/teams_intl.js', 'data/icons.js', 'data.js']) require(src(f));
const out = Rugby.CARD_POOL.map((c) => ({ id: c.id, name: c.name, nat: c.nat, pos: c.pos, team: c.team, rarity: c.rarity, era: c.era || null }));
process.stdout.write(JSON.stringify(out, null, 1));
