// GET — the full player registry, for the owner only. Auth: "Authorization: Bearer <ADMIN_PASSWORD>" (Vercel env var).
const crypto = require('crypto');
const { redis, configured } = require('../_store');

function allowed(req) {
  const pw = process.env.ADMIN_PASSWORD || '';
  const got = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (pw.length < 8 || !got) return false;
  const a = crypto.createHash('sha256').update(pw).digest(), b = crypto.createHash('sha256').update(got).digest();
  return crypto.timingSafeEqual(a, b);
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') { res.status(405).end(); return; }
  if (!allowed(req)) { await new Promise((r) => setTimeout(r, 600)); res.status(401).json({ ok: false }); return; }
  if (!configured()) { res.status(503).json({ ok: false, error: 'store not configured' }); return; }
  try {
    const flat = (await redis('HGETALL', 'players')) || [];
    const players = [];
    for (let i = 0; i < flat.length; i += 2) { try { players.push(Object.assign({ id: flat[i] }, JSON.parse(flat[i + 1]))); } catch (e) { /* skip */ } }
    players.sort((a, b) => b.lastSeen - a.lastSeen);
    res.status(200).json({ ok: true, players });
  } catch (e) { res.status(500).json({ ok: false }); }
};
