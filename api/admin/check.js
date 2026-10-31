// GET — admin check for the game's hub. "Authorization: Bearer <ADMIN_PASSWORD>" returns a device token
// (HMAC of a fixed label keyed by the password, so changing the password revokes every device);
// "Bearer <device token>" answers ok. Neither the password nor the token grants anything server-side but this check.
const crypto = require('crypto');

const same = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest());

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') { res.status(405).end(); return; }
  const pw = process.env.ADMIN_PASSWORD || '';
  const got = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const device = pw.length >= 8 ? crypto.createHmac('sha256', pw).update('sevens-admin-device-v1').digest('hex') : '';
  if (pw.length >= 8 && got && same(pw, got)) { res.status(200).json({ ok: true, token: device }); return; }
  if (device && got && same(device, got)) { res.status(200).json({ ok: true }); return; }
  await new Promise((r) => setTimeout(r, 600));
  res.status(401).json({ ok: false });
};
