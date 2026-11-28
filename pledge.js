const { db, FieldValue, CONFIG, parseDataUrl, s } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });
  try {
    const b = req.body || {};
    const code = s(b.code, 20).toUpperCase(), email = s(b.email, 100).toLowerCase();
    const f = parseDataUrl(b.file, ['image/jpeg', 'image/png', 'application/pdf'], CONFIG.MAX_PLEDGE_BYTES);
    if (f.error) return res.json({ ok: false, error: 'Tệp: ' + f.error });
    if (!/^[A-Z0-9-]{6,20}$/.test(code)) return res.json({ ok: false, error: 'Mã đăng ký hoặc email không đúng.' });
    const ref = db.doc('teams/' + code), snap = await ref.get();
    if (!snap.exists || String(snap.data().email).toLowerCase() !== email)
      return res.json({ ok: false, error: 'Mã đăng ký hoặc email không đúng.' });
    await db.doc('teams/' + code + '/files/pledge').set({ mime: f.mime, data: f.bytes, at: FieldValue.serverTimestamp() });
    await ref.update({ pledgeAt: FieldValue.serverTimestamp() });
    res.json({ ok: true });
  } catch (e) { console.error(e); res.json({ ok: false, error: 'Lỗi hệ thống, vui lòng thử lại.' }); }
};
