// GET — the full player registry, for the owner only. Auth: "Authorization: Bearer <ADMIN_PASSWORD>" (Vercel env var).
const crypto = require('crypto');
const store = require('../_store');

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
  if (!store.configured()) { res.status(503).json({ ok: false, error: 'store not configured' }); return; }
  try {
    const players = await store.all();
    players.sort((a, b) => b.lastSeen - a.lastSeen);
    res.status(200).json({ ok: true, players });
  } catch (e) { res.status(500).json({ ok: false }); }
};
