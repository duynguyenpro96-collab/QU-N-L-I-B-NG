const { db, admin, FieldValue, ROLES, PERMS, DEFAULTS, settings, resetSettingsCache, getUser, can, audit, norm, sha, num, s } = require('./_lib');
const CODE = /^[A-Z0-9-]{6,20}$/;
const STATUSES = ['Đã nhận', 'Cần kiểm tra', 'Đã duyệt', 'Cần bổ sung', 'Từ chối'];
const ts = v => v && v.toDate ? v.toDate().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '';
const csv = v => { let t = String(v == null ? '' : v); if (/^[=+\-@]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const u = await getUser(req);
  if (!u) return res.status(401).json({ error: 'Chưa đăng nhập' });
  const a = req.query.action, q = req.query, b = req.body || {}, post = req.method === 'POST';
  const deny = () => res.status(403).json({ ok: false, error: 'Bạn không có quyền thực hiện thao tác này.' });
  try {
    /* --- Đội & thông tin cá nhân: owner + btc --- */
    if (a === 'teams') {
      if (!can(u, 'teams')) return deny();
      const snap = await db.collection('teams').orderBy('createdAt', 'desc').get();
      const out = await Promise.all(snap.docs.map(async d => {
        const t = d.data();
        const ms = await d.ref.collection('members').orderBy('order').select('order', 'name', 'mssv', 'jersey', 'phone', 'captain', 'mime').get();
        return Object.assign({}, t, { createdAt: ts(t.createdAt), pledgeAt: ts(t.pledgeAt), members: ms.docs.map(x => x.data()) });
      }));
      await audit(u, 'Xem danh sách đội', out.length + ' đội');
      return res.json({ teams: out, statuses: STATUSES });
    }
    if (a === 'teamNames') {            // giám sát chỉ thấy tên đội để nhập trận, không có dữ liệu cá nhân
      if (!can(u, 'matches')) return deny();
      const snap = await db.collection('teams').select('teamName').get();
      return res.json({ names: snap.docs.map(d => d.data().teamName) });
    }
    if (a === 'photo' || a === 'pledge') {
      if (!can(u, 'teams') || !CODE.test(q.code || '')) return deny();
      const ref = a === 'photo' ? db.doc('teams/' + q.code + '/members/' + String(parseInt(q.i, 10)).padStart(2, '0')) : db.doc('teams/' + q.code + '/files/pledge');
      const doc = await ref.get(), d = doc.exists && doc.data(), buf = d && (d.photo || d.data);
      if (!buf) return res.status(404).end();
      if (a === 'pledge') await audit(u, 'Xem cam kết đã ký', q.code);
      res.setHeader('Content-Type', d.mime || 'application/octet-stream');
      return res.send(Buffer.from(buf));
    }
    if (a === 'setStatus' && post) {
      if (!can(u, 'status')) return deny();
      if (!CODE.test(b.code || '') || !STATUSES.includes(b.status)) return res.json({ ok: false, error: 'Dữ liệu không hợp lệ.' });
      await db.doc('teams/' + b.code).update({ status: b.status });
      await audit(u, 'Đổi trạng thái đội', b.code + ' → ' + b.status);
      return res.json({ ok: true });
    }
    if (a === 'export') {
      if (!can(u, 'export')) return deny();
      const snap = await db.collection('teams').orderBy('createdAt').get();
      const rows = [['Mã', 'Tên đội', 'Khóa', 'Màu áo', 'Trạng thái', 'Email đội trưởng', 'STT', 'Họ tên', 'MSSV', 'Số áo', 'SĐT', 'Vai trò'].map(csv).join(',')];
      for (const d of snap.docs) {
        const t = d.data(), ms = await d.ref.collection('members').orderBy('order').select('order', 'name', 'mssv', 'jersey', 'phone', 'captain').get();
        ms.docs.forEach(x => { const m = x.data(); rows.push([t.code, t.teamName, t.khoa, t.color, t.status, t.email, m.order, m.name, m.mssv, m.jersey, m.phone, m.captain ? 'Đội trưởng' : 'Thành viên'].map(csv).join(',')); });
      }
      await audit(u, 'Xuất danh sách (CSV)', rows.length - 1 + ' dòng');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      return res.send('\ufeff' + rows.join('\r\n'));
    }
    if (a === 'deleteTeam' && post) {
      if (u.role !== 'owner' || !CODE.test(b.code || '')) return deny();
      const ref = db.doc('teams/' + b.code), snap = await ref.get();
      if (!snap.exists) return res.json({ ok: false, error: 'Không tìm thấy đội.' });
      const t = snap.data(), ms = await ref.collection('members').select('mssv').get();
      await Promise.all(ms.docs.map(async d => { const r = db.doc('mssv/' + d.data().mssv), x = await r.get(); if (x.exists && x.data().code === b.code) await r.delete(); }));
      await db.doc('teamNames/' + sha(norm(t.teamName))).delete();
      await db.recursiveDelete(ref);
      await audit(u, 'Xóa đội', b.code + ' ' + t.teamName);
      return res.json({ ok: true });
    }

    /* --- Trận đấu: owner + btc + giám sát --- */
    if (a === 'matches') {
      if (!can(u, 'matches')) return deny();
      const snap = await db.collection('matches').get();
      return res.json({ matches: snap.docs.map(d => Object.assign({ id: d.id }, d.data())) });
    }
    if (a === 'saveMatch' && post) {
      if (!can(u, 'matches')) return deny();
      const k = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(b.kickoff || '') ? String(b.kickoff).slice(0, 16) + ':00+07:00' : '';
      const m = { round: s(b.round, 30), t1: s(b.t1, 60), t2: s(b.t2, 60), s1: num(b.s1), s2: num(b.s2), p1: num(b.p1), p2: num(b.p2), kickoff: k, venue: s(b.venue, 60), live: !!b.live, time: '' };
      if (!m.round || !m.t1 || !m.t2) return res.json({ ok: false, error: 'Cần Vòng, Đội 1, Đội 2.' });
      const ref = b.id ? db.doc('matches/' + String(b.id).replace(/\//g, '')) : db.collection('matches').doc();
      await ref.set(m);
      await audit(u, 'Lưu trận đấu', m.round + ': ' + m.t1 + ' ' + (m.s1 == null ? '-' : m.s1) + '–' + (m.s2 == null ? '-' : m.s2) + ' ' + m.t2);
      return res.json({ ok: true });
    }
    if (a === 'deleteMatch' && post) {
      if (!can(u, 'matches')) return deny();
      await db.doc('matches/' + String(b.id || '').replace(/\//g, '')).delete();
      await audit(u, 'Xóa trận đấu', b.id);
      return res.json({ ok: true });
    }

    /* --- Chỉ chủ sở hữu: nội dung, nhân sự, nhật ký --- */
    if (['getContent', 'saveContent', 'staff', 'staffCreate', 'staffUpdate', 'staffDelete', 'audit'].includes(a) && u.role !== 'owner') return deny();

    if (a === 'getContent') return res.json({ settings: await settings() });
    if (a === 'saveContent' && post) {
      const o = {};
      ['min', 'max', 'qualify'].forEach(k => { const n = parseInt(b[k], 10); if (n >= 0) o[k] = n; });
      ['openAt', 'closeAt', 'kickoffAt', 'rulesUrl', 'heroImage', 'contact', 'allowedEmailDomain'].forEach(k => { o[k] = s(b[k], 200); });
      ['rulesText', 'pledgeText'].forEach(k => { o[k] = String(b[k] || '').slice(0, 20000); });
      o.publicTeamList = !!b.publicTeamList;
      if (o.min < 1 || o.max < o.min || o.max > 30) return res.json({ ok: false, error: 'Số thành viên tối thiểu/tối đa không hợp lệ.' });
      await db.doc('meta/settings').set(o, { merge: true });
      resetSettingsCache();
      await audit(u, 'Cập nhật nội dung / cấu hình', Object.keys(o).join(','));
      return res.json({ ok: true });
    }
    if (a === 'staff') {
      const snap = await db.collection('staff').get();
      return res.json({ staff: snap.docs.map(d => Object.assign({ uid: d.id }, d.data())), roles: { btc: ROLES.btc, giamsat: ROLES.giamsat } });
    }
    if (a === 'staffCreate' && post) {
      const email = s(b.email, 100).toLowerCase(), name = s(b.name, 60);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !['btc', 'giamsat'].includes(b.role) || String(b.password || '').length < 8)
        return res.json({ ok: false, error: 'Email, vai trò hoặc mật khẩu (tối thiểu 8 ký tự) không hợp lệ.' });
      let user;
      try { user = await admin.auth().createUser({ email, password: String(b.password), displayName: name }); }
      catch (e) { return res.json({ ok: false, error: e.code === 'auth/email-already-exists' ? 'Email này đã có tài khoản.' : 'Không tạo được tài khoản.' }); }
      await db.doc('staff/' + user.uid).set({ email, name, role: b.role, active: true, createdAt: FieldValue.serverTimestamp() });
      await audit(u, 'Tạo tài khoản nhân sự', email + ' (' + b.role + ')');
      return res.json({ ok: true });
    }
    if (a === 'staffUpdate' && post) {
      const ref = db.doc('staff/' + String(b.uid || '').replace(/\//g, '')), d = await ref.get();
      if (!d.exists) return res.json({ ok: false, error: 'Không tìm thấy.' });
      const upd = {}, au = {};
      if (['btc', 'giamsat'].includes(b.role)) upd.role = b.role;
      if (typeof b.active === 'boolean') { upd.active = b.active; au.disabled = !b.active; }
      if (b.password) { if (String(b.password).length < 8) return res.json({ ok: false, error: 'Mật khẩu tối thiểu 8 ký tự.' }); au.password = String(b.password); }
      if (Object.keys(upd).length) await ref.update(upd);
      if (Object.keys(au).length) await admin.auth().updateUser(ref.id, au);
      if (upd.active === false || au.password || upd.role) await admin.auth().revokeRefreshTokens(ref.id);
      await audit(u, 'Cập nhật nhân sự', d.data().email + ' ' + JSON.stringify(Object.assign({}, upd, au.password ? { password: 'đổi' } : {})));
      return res.json({ ok: true });
    }
    if (a === 'staffDelete' && post) {
      const ref = db.doc('staff/' + String(b.uid || '').replace(/\//g, '')), d = await ref.get();
      if (!d.exists) return res.json({ ok: false, error: 'Không tìm thấy.' });
      try { await admin.auth().deleteUser(ref.id); } catch (e) { /* đã xóa */ }
      await ref.delete();
      await audit(u, 'Xóa nhân sự', d.data().email);
      return res.json({ ok: true });
    }
    if (a === 'audit') {
      const snap = await db.collection('audit').orderBy('at', 'desc').limit(200).get();
      return res.json({ logs: snap.docs.map(d => { const x = d.data(); return Object.assign({}, x, { at: ts(x.at) }); }) });
    }
    res.status(400).json({ error: 'Yêu cầu không hợp lệ' });
  } catch (e) { console.error(e); res.status(500).json({ ok: false, error: 'Lỗi hệ thống' }); }
};
