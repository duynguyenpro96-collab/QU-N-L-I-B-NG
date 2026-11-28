const admin = require('firebase-admin');
const crypto = require('crypto');

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n')
    })
  });
}
const db = admin.firestore();
const FieldValue = admin.firestore.FieldValue;

const CONFIG = { CODE_PREFIX: 'PLC26', REQUIRE_PHOTO: true, MAX_PHOTO_BYTES: 300 * 1024, MAX_PLEDGE_BYTES: 900 * 1024 };

// Mặc định (BTC/chủ sở hữu sửa trực tiếp trong trang quản trị > Nội dung, không cần sửa code)
const DEFAULT_RULES = [
  ['Đối tượng', ['Sinh viên đang học tại FPT Polytechnic Đồng Nai.', 'Không áp dụng với sinh viên bảo lưu, tạm nghỉ, thôi học hoặc đang bị đình chỉ học tập.']],
  ['Đăng ký', ['Mỗi đội gồm 5–15 thành viên, số áo 1–99 không trùng nhau.', 'Đội trưởng điền thông tin, tải ảnh và nộp bản cam kết có chữ ký.', 'Hạn đăng ký: sẽ công bố.']],
  ['Thể thức', ['Vòng bảng đá vòng tròn một lượt, sau đó loại trực tiếp.', 'Thắng 3 điểm, hòa 1 điểm, thua 0 điểm.', 'Loại trực tiếp hòa: luân lưu 6m.']],
  ['Xếp hạng bảng', ['Điểm; đối đầu; hiệu số; tổng bàn thắng; fair-play; bốc thăm.']],
  ['Kỷ luật', ['2 thẻ vàng liên tiếp hoặc 1 thẻ đỏ trực tiếp: nghỉ trận kế tiếp.', 'Vi phạm nội quy xử lý theo Quy chế công tác học sinh, sinh viên.']],
  ['Khiếu nại', ['Bằng văn bản qua giám sát, chậm nhất 01 giờ sau trận.', 'Không khiếu nại quyết định bàn thắng, phạt đền của trọng tài.']],
  ['Giải thưởng', ['Sẽ công bố.']]
];
const DEFAULT_PLEDGE = [
  'Tôi cam kết các thông tin kê khai là chính xác; các thành viên trong đội là sinh viên đang theo học tại FPT Polytechnic Đồng Nai và đủ điều kiện sức khỏe tham gia thi đấu.',
  'Tôi cam kết chấp hành điều lệ giải, sự điều hành của Ban tổ chức, trọng tài, giám sát và nội quy của nhà trường.',
  'Tôi cam kết tự chịu trách nhiệm về an toàn của bản thân và đội trong quá trình thi đấu; mọi hành vi vi phạm kỷ luật sẽ được xử lý theo quy định.'
];
const DEFAULTS = {
  min: 5, max: 15, qualify: 2, openAt: '', closeAt: '', kickoffAt: '', publicTeamList: false,
  rulesUrl: '', heroImage: '', contact: '', allowedEmailDomain: '',
  rulesText: DEFAULT_RULES.map(r => '# ' + r[0] + '\n' + r[1].map(x => '- ' + x).join('\n')).join('\n\n'),
  pledgeText: DEFAULT_PLEDGE.join('\n')
};
let _cache = { t: 0, v: null };
async function settings() {
  if (_cache.v && Date.now() - _cache.t < 20000) return _cache.v;
  const d = await db.doc('meta/settings').get();
  _cache = { t: Date.now(), v: Object.assign({}, DEFAULTS, d.exists ? d.data() : {}) };
  return _cache.v;
}
function resetSettingsCache() { _cache = { t: 0, v: null }; }
function parseRules(t) {
  const out = [];
  String(t || '').split(/\r?\n/).forEach(l => {
    l = l.trim(); if (!l) return;
    if (l.startsWith('# ')) out.push([l.slice(2).trim(), []]);
    else { if (!out.length) out.push(['Quy định', []]); out[out.length - 1][1].push(l.replace(/^[-•]\s*/, '')); }
  });
  return out;
}
const parsePledge = t => String(t || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);

function getStatus(S) {
  const now = new Date();
  if (S.openAt && now < new Date(S.openAt)) return { open: false, message: 'Chưa đến thời gian đăng ký.' };
  if (S.closeAt && now > new Date(S.closeAt)) return { open: false, message: 'Đã hết hạn đăng ký.' };
  return { open: true, message: '' };
}

/* ---------- Phân quyền ---------- */
const ROLES = { owner: 'Chủ sở hữu', btc: 'Ban tổ chức', giamsat: 'Giám sát / Trọng tài' };
const PERMS = {
  owner: ['*'],                                   // toàn quyền + quản lý nhân sự, nội dung, xóa đội, xem nhật ký
  btc: ['teams', 'status', 'matches', 'export'],  // xem thông tin đội + cá nhân, duyệt đội, nhập kết quả, xuất danh sách
  giamsat: ['matches']                            // chỉ nhập kết quả trận đấu, KHÔNG xem thông tin cá nhân
};
const can = (u, p) => !!u && (PERMS[u.role] || []).some(x => x === '*' || x === p);

async function getUser(req) {
  const m = /(?:^|;\s*)sess=([^;]+)/.exec(req.headers.cookie || '');
  if (!m) return null;
  try {
    const dec = await admin.auth().verifySessionCookie(m[1], true);
    const email = String(dec.email || '').toLowerCase();
    const owners = String(process.env.OWNER_EMAIL || '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean);
    if (owners.includes(email)) return { uid: dec.uid, email, name: dec.name || email, role: 'owner' };
    const sd = await db.doc('staff/' + dec.uid).get();
    if (!sd.exists || sd.data().active === false || !PERMS[sd.data().role]) return null;
    return { uid: dec.uid, email, name: sd.data().name || email, role: sd.data().role };
  } catch (e) { return null; }
}
async function audit(u, action, detail) {
  try { await db.collection('audit').add({ at: FieldValue.serverTimestamp(), email: u.email, role: u.role, action, detail: String(detail || '').slice(0, 300) }); } catch (e) { console.error(e); }
}

const s = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 200);
const norm = t => String(t || '').toLowerCase().replace(/\s+/g, '');
const sha = t => crypto.createHash('sha1').update(t).digest('hex');

function parseDataUrl(u, allowed, max) {
  const m = /^data:([\w\/+.-]+);base64,([\s\S]+)$/.exec(String(u || ''));
  if (!m || !allowed.includes(m[1])) return { error: 'định dạng tệp không hợp lệ.' };
  const b = Buffer.from(m[2], 'base64');
  if (b.length > max) return { error: 'tệp quá lớn.' };
  const ok = (m[1] === 'image/jpeg' && b[0] === 0xFF && b[1] === 0xD8) ||
             (m[1] === 'image/png' && b[0] === 0x89 && b[1] === 0x50) ||
             (m[1] === 'application/pdf' && b[0] === 0x25 && b[1] === 0x50);
  if (!ok) return { error: 'nội dung tệp không đúng định dạng.' };
  return { mime: m[1], bytes: b };
}

function validate(p, S) {
  p = p || {};
  const d = { teamName: s(p.teamName, 60), khoa: s(p.khoa, 30), color: s(p.color, 40), email: s(p.email, 100).toLowerCase(), members: [] };
  if (!d.teamName) return { error: 'Vui lòng nhập tên đội.' };
  if (!d.khoa) return { error: 'Vui lòng nhập khóa.' };
  if (!d.color) return { error: 'Vui lòng nhập màu áo đăng ký.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) return { error: 'Email đội trưởng không hợp lệ.' };
  if (S.allowedEmailDomain && !d.email.endsWith('@' + S.allowedEmailDomain))
    return { error: 'Vui lòng dùng email @' + S.allowedEmailDomain + '.' };
  if (!p.consent) return { error: 'Vui lòng xác nhận đồng ý cung cấp thông tin.' };
  const arr = Array.isArray(p.members) ? p.members : [];
  if (arr.length < S.min || arr.length > S.max)
    return { error: 'Số thành viên phải từ ' + S.min + ' đến ' + S.max + '.' };
  const seenM = {}, seenJ = {};
  let cap = -1;
  for (let i = 0; i < arr.length; i++) {
    const m = arr[i] || {}, tag = 'Thành viên ' + (i + 1) + ': ';
    const name = s(m.name, 60);
    const mssv = s(m.mssv, 15).toUpperCase().replace(/\s/g, '');
    const jersey = parseInt(m.jersey, 10);
    const phone = s(m.phone, 15).replace(/[\s.\-]/g, '');
    if (!/^[\p{L} .'-]{2,60}$/u.test(name)) return { error: tag + 'họ tên không hợp lệ.' };
    if (!/^[A-Z0-9]{6,12}$/.test(mssv)) return { error: tag + 'MSSV không hợp lệ.' };
    if (seenM[mssv]) return { error: tag + 'MSSV bị trùng trong đội.' };
    if (!(jersey >= 1 && jersey <= 99)) return { error: tag + 'số áo phải từ 1 đến 99.' };
    if (seenJ[jersey]) return { error: tag + 'số áo bị trùng trong đội.' };
    if (!/^0\d{9}$/.test(phone)) return { error: tag + 'số điện thoại không hợp lệ.' };
    seenM[mssv] = seenJ[jersey] = true;
    let photo = null;
    if (m.photo) {
      photo = parseDataUrl(m.photo, ['image/jpeg', 'image/png'], CONFIG.MAX_PHOTO_BYTES);
      if (photo.error) return { error: tag + photo.error };
    } else if (CONFIG.REQUIRE_PHOTO) return { error: tag + 'chưa có ảnh.' };
    if (m.captain) cap = i;
    d.members.push({ name, mssv, jersey, phone, captain: !!m.captain, photo });
  }
  if (cap < 0) return { error: 'Vui lòng chọn đội trưởng.' };
  d.captain = d.members[cap];
  return d;
}

const num = v => (v === '' || v === null || v === undefined || isNaN(Number(v))) ? null : Number(v);

function computePublic(matches) {
  const groups = {}, ko = { R16: [], QF: [], SF: [], F: [], '3P': [] }, list = [];
  matches.forEach(r => {
    const round = String(r.round || '').trim(), t1 = String(r.t1 || '').trim(), t2 = String(r.t2 || '').trim();
    if (!round || !t1 || !t2) return;
    const s1 = num(r.s1), s2 = num(r.s2), p1 = num(r.p1), p2 = num(r.p2);
    list.push({ id: r.id, round, t1, t2, s1, s2, p1, p2, kickoff: r.kickoff || '', time: r.time || '', venue: r.venue || '', live: !!r.live });
    const g = /^bảng\s+(.+)$/i.exec(round);
    if (g) {
      const K = g[1].toUpperCase(), G = groups[K] = groups[K] || {};
      [t1, t2].forEach(t => { G[t] = G[t] || { name: t, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 }; });
      if (s1 !== null && s2 !== null) {
        const a = G[t1], b = G[t2];
        a.p++; b.p++; a.gf += s1; a.ga += s2; b.gf += s2; b.ga += s1;
        if (s1 > s2) { a.w++; b.l++; a.pts += 3; } else if (s1 < s2) { b.w++; a.l++; b.pts += 3; } else { a.d++; b.d++; a.pts++; b.pts++; }
      }
      return;
    }
    const k = round.toLowerCase();
    const key = /16/.test(k) ? 'R16' : /tứ/.test(k) ? 'QF' : /bán/.test(k) ? 'SF' : /hạng\s*(ba|3)/.test(k) ? '3P' : /chung/.test(k) ? 'F' : null;
    if (!key) return;
    let w = 0;
    if (s1 !== null && s2 !== null) w = s1 > s2 ? 1 : s1 < s2 ? 2 : (p1 !== null && p2 !== null && p1 !== p2) ? (p1 > p2 ? 1 : 2) : 0;
    ko[key].push({ id: r.id, t1, t2, s1, s2, p1, p2, w, time: r.time || '', kickoff: r.kickoff || '', venue: r.venue || '' });
  });
  list.sort((a, b) => (a.kickoff || '9').localeCompare(b.kickoff || '9') || a.round.localeCompare(b.round));
  const out = { matches: list, ko, groups: {}, updated: new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) };
  Object.keys(groups).sort().forEach(k => {
    out.groups[k] = Object.values(groups[k]).map(x => (x.gd = x.gf - x.ga, x))
      .sort((a, b) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf || a.name.localeCompare(b.name));
  });
  return out;
}

module.exports = { db, admin, FieldValue, CONFIG, DEFAULTS, ROLES, PERMS, settings, resetSettingsCache, parseRules, parsePledge, getStatus, getUser, can, audit, validate, parseDataUrl, computePublic, norm, sha, s, num };
