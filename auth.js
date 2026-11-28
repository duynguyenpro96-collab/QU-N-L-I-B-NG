const { admin, getUser, audit, PERMS } = require('./_lib');
const COOKIE = 'HttpOnly; Secure; SameSite=Strict; Path=/';
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const a = req.query.action;
  try {
    if (a === 'me') {
      const u = await getUser(req);
      return res.json({ user: u ? { email: u.email, name: u.name, role: u.role, perms: PERMS[u.role] } : null });
    }
    if (req.method !== 'POST') return res.status(405).end();
    if (a === 'logout') { res.setHeader('Set-Cookie', 'sess=; Max-Age=0; ' + COOKIE); return res.json({ ok: true }); }
    if (a === 'login') {
      const b = req.body || {};
      const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + process.env.FIREBASE_WEB_API_KEY, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: String(b.email || '').trim(), password: String(b.password || ''), returnSecureToken: true })
      });
      const j = await r.json();
      if (!r.ok) return res.json({ ok: false, error: 'Email hoặc mật khẩu không đúng.' });
      const cookie = await admin.auth().createSessionCookie(j.idToken, { expiresIn: 8 * 3600 * 1000 });
      req.headers.cookie = 'sess=' + cookie;
      const u = await getUser(req);
      if (!u) return res.json({ ok: false, error: 'Tài khoản chưa được cấp quyền quản trị.' });
      res.setHeader('Set-Cookie', 'sess=' + cookie + '; Max-Age=' + 8 * 3600 + '; ' + COOKIE);
      await audit(u, 'Đăng nhập', '');
      return res.json({ ok: true });
    }
    res.status(400).end();
  } catch (e) { console.error(e); res.status(500).json({ ok: false, error: 'Lỗi hệ thống' }); }
};
