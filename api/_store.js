// Player registry storage. Two backends, picked from the Vercel env vars:
//  - Supabase (preferred when set): SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY, table "players" (see api/players.sql)
//  - Upstash Redis REST: KV_REST_API_URL + KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL / _TOKEN), hash "players"
// Rows: { id, nickname, created, lastSeen, names[], lang }
// SUPABASE_URL may be the full project URL or just the project ref ("abcd1234" -> https://abcd1234.supabase.co)
const SB_RAW = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SB_URL = !SB_RAW ? '' : /^https?:\/\//.test(SB_RAW) ? SB_RAW : /\./.test(SB_RAW) ? `https://${SB_RAW}` : `https://${SB_RAW}.supabase.co`;
const SB_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const R_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, R_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function sb(path, opt = {}) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, Object.assign({}, opt, {
    headers: Object.assign({ apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' }, opt.headers || {}),
  }));
  if (!r.ok) { let m = ''; try { const j = await r.json(); m = j.code || j.message || ''; } catch (e) { /* ignore */ } throw new Error(`supabase ${r.status} ${m}`.trim()); }
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
const fromSb = (x) => x && { id: x.id, nickname: x.nickname, created: Date.parse(x.created_at), lastSeen: Date.parse(x.last_seen), names: x.names || [], lang: x.lang || '' };
const toSb = (row) => ({ id: row.id, nickname: row.nickname, created_at: new Date(row.created).toISOString(), last_seen: new Date(row.lastSeen).toISOString(), names: row.names || [], lang: row.lang || '' });

async function redis(...cmd) {
  const r = await fetch(R_URL, { method: 'POST', headers: { Authorization: `Bearer ${R_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cmd) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

const useSb = () => !!(SB_URL && SB_KEY), useRedis = () => !!(R_URL && R_TOKEN);
module.exports = {
  configured: () => useSb() || useRedis(),
  async get(id) {
    if (useSb()) { const a = await sb(`players?id=eq.${encodeURIComponent(id)}&select=*`); return fromSb(a && a[0]); }
    const v = await redis('HGET', 'players', id); return v ? Object.assign({ id }, JSON.parse(v)) : null;
  },
  async put(row) {
    if (useSb()) { await sb('players?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(toSb(row)) }); return; }
    const { id, ...rest } = row; await redis('HSET', 'players', id, JSON.stringify(rest));
  },
  async all() {
    if (useSb()) return ((await sb('players?select=*&order=last_seen.desc&limit=10000')) || []).map(fromSb);
    const flat = (await redis('HGETALL', 'players')) || [], out = [];
    for (let i = 0; i < flat.length; i += 2) { try { out.push(Object.assign({ id: flat[i] }, JSON.parse(flat[i + 1]))); } catch (e) { /* skip */ } }
    return out;
  },
};
