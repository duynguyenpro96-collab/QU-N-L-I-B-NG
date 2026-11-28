const { db, FieldValue, CONFIG, settings, getStatus, validate, norm, sha } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });
  try {
    const S = await settings();
    const st = getStatus(S);
    if (!st.open) return res.json({ ok: false, error: st.message });
    const d = validate(req.body, S);
    if (d.error) return res.json({ ok: false, error: d.error });

    const nameRef = db.doc('teamNames/' + sha(norm(d.teamName)));
    const counterRef = db.doc('meta/counter');
    const mssvRefs = d.members.map(m => db.doc('mssv/' + m.mssv));
    const rand = Array.from({ length: 3 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');

    const result = await db.runTransaction(async tx => {
      const [nameSnap, cSnap, ...mSnaps] = await Promise.all([tx.get(nameRef), tx.get(counterRef), ...mssvRefs.map(r => tx.get(r))]);
      if (nameSnap.exists) throw new Error('DUP_NAME');
      const seq = (cSnap.exists ? cSnap.data().seq : 0) + 1;
      const code = CONFIG.CODE_PREFIX + '-' + String(seq).padStart(3, '0') + '-' + rand;
      const warnings = [];
      mSnaps.forEach((snap, i) => { if (snap.exists) warnings.push('MSSV ' + d.members[i].mssv + ' đã có ở đội ' + snap.data().code); });

      tx.set(counterRef, { seq });
      tx.set(nameRef, { code });
      mSnaps.forEach((snap, i) => { if (!snap.exists) tx.set(mssvRefs[i], { code }); });
      tx.set(db.doc('teams/' + code), {
        code, teamName: d.teamName, khoa: d.khoa, color: d.color, email: d.email,
        captain: { name: d.captain.name, mssv: d.captain.mssv, phone: d.captain.phone },
        memberCount: d.members.length, status: warnings.length ? 'Cần kiểm tra' : 'Đã nhận',
        warnings, pledgeAt: null, createdAt: FieldValue.serverTimestamp()
      });
      d.members.forEach((m, i) => {
        tx.set(db.doc('teams/' + code + '/members/' + String(i + 1).padStart(2, '0')), {
          order: i + 1, name: m.name, mssv: m.mssv, jersey: m.jersey, phone: m.phone, captain: m.captain,
          mime: m.photo ? m.photo.mime : null, photo: m.photo ? m.photo.bytes : null
        });
      });
      return { code };
    });
    res.json({ ok: true, code: result.code });
  } catch (e) {
    if (e.message === 'DUP_NAME') return res.json({ ok: false, error: 'Tên đội đã được đăng ký. Vui lòng chọn tên khác hoặc liên hệ Phòng CTSV.' });
    console.error(e);
    res.json({ ok: false, error: 'Lỗi hệ thống, vui lòng thử lại.' });
  }
};
