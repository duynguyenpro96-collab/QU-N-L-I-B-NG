const { db, settings, computePublic } = require('./_lib');
// Công khai: chỉ số liệu tổng, lịch/kết quả, BXH. Tên đội chỉ hiện khi BTC bật "công bố danh sách" và đội đã duyệt.
module.exports = async (req, res) => {
  try {
    const [S, ts, ms] = await Promise.all([settings(), db.collection('teams').select('teamName', 'khoa', 'memberCount', 'status').get(), db.collection('matches').get()]);
    const all = ts.docs.map(d => d.data());
    const out = computePublic(ms.docs.map(d => Object.assign({ id: d.id }, d.data())));
    out.counts = { teams: all.length, members: all.reduce((a, t) => a + (t.memberCount || 0), 0), approved: all.filter(t => t.status === 'Đã duyệt').length };
    out.teams = S.publicTeamList ? all.filter(t => t.status === 'Đã duyệt').map(t => ({ name: t.teamName, khoa: t.khoa })) : null;
    res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=120');
    res.json(out);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Lỗi hệ thống' }); }
};
