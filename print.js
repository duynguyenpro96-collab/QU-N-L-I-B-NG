/* In đơn đăng ký / bản cam kết. NỘI DUNG LÀ BẢN NHÁP: thay bằng văn bản theo mẫu chính thức của Phòng CTSV. */
const PRINT_TITLE = 'POLY CHAMPION CUP 2026';
const PRINT_ORG = 'FPT POLYTECHNIC ĐỒNG NAI – PHÒNG CÔNG TÁC SINH VIÊN';
const PLEDGE_TEXT = [
  'Tôi cam kết các thông tin kê khai là chính xác; các thành viên trong đội là sinh viên đang theo học tại FPT Polytechnic Đồng Nai và đủ điều kiện sức khỏe tham gia thi đấu.',
  'Tôi cam kết chấp hành điều lệ giải, sự điều hành của Ban tổ chức, trọng tài, giám sát và nội quy của nhà trường.',
  'Tôi cam kết tự chịu trách nhiệm về an toàn của bản thân và đội trong quá trình thi đấu; mọi hành vi vi phạm kỷ luật sẽ được xử lý theo quy định.'
];
const pe = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function printDoc(w, kind, t) {
  let cfg = {}; try { cfg = await (await fetch('/api/config')).json(); } catch (e) {}
  const PT = cfg.pledge && cfg.pledge.length ? cfg.pledge : PLEDGE_TEXT;
  const cap = t.captain || (t.members || []).find(m => m.captain) || {};
  const head = '<div class="c"><b>' + PRINT_ORG + '</b><h1>' + (kind === 'don' ? 'ĐƠN ĐĂNG KÝ THAM GIA' : 'BẢN CAM KẾT') + '</h1><b>' + PRINT_TITLE + '</b></div>' +
    '<p>Mã đăng ký: <b>' + pe(t.code) + '</b></p>';
  let body;
  if (kind === 'don') {
    body = '<p>Tên đội: <b>' + pe(t.teamName) + '</b> &nbsp; Khóa: <b>' + pe(t.khoa) + '</b> &nbsp; Màu áo: <b>' + pe(t.color) + '</b></p>' +
      '<p>Số lượng thành viên: <b>' + t.members.length + '</b> &nbsp; Đội trưởng: <b>' + pe(cap.name) + '</b> (' + pe(cap.phone) + ')</p>' +
      '<table><tr><th>STT</th><th>Họ và tên</th><th>MSSV</th><th>Số áo</th><th>SĐT</th><th>Vai trò</th><th>Ảnh</th></tr>' +
      t.members.map((m, i) => '<tr><td>' + (i + 1) + '</td><td>' + pe(m.name) + '</td><td>' + pe(m.mssv) + '</td><td>' + pe(m.jersey) + '</td><td>' + pe(m.phone) + '</td><td>' +
        (m.captain ? 'Đội trưởng' : 'Thành viên') + '</td><td>' + (m.photo ? '<img src="' + m.photo + '">' : '') + '</td></tr>').join('') + '</table>' +
      '<div class="sg"><div>Đội trưởng<br><i>(ký, ghi rõ họ tên)</i></div><div>Xác nhận của Phòng CTSV</div></div>';
  } else {
    body = '<p>Tôi tên là: <b>' + pe(cap.name) + '</b> &nbsp; MSSV: <b>' + pe(cap.mssv) + '</b> &nbsp; SĐT: <b>' + pe(cap.phone) + '</b></p>' +
      '<p>Đại diện đội bóng: <b>' + pe(t.teamName) + '</b> tham gia giải bóng đá sân 5 ' + PRINT_TITLE + '.</p>' +
      PT.map(x => '<p>- ' + pe(x) + '</p>').join('') +
      '<div class="sg"><div>&nbsp;</div><div>Ngày ..... tháng ..... năm 2026<br>Đội trưởng<br><i>(ký, ghi rõ họ tên)</i></div></div>';
  }
  w.document.open();
  w.document.write('<!DOCTYPE html><meta charset="utf-8"><title>' + pe(t.code) + '</title><style>body{font:14px/1.5 "Times New Roman",serif;margin:24px}.c{text-align:center}h1{margin:6px 0}' +
    'table{width:100%;border-collapse:collapse}td,th{border:1px solid #000;padding:4px;text-align:center}td img{width:48px;height:62px;object-fit:cover}' +
    '.sg{display:flex;justify-content:space-around;margin-top:40px;text-align:center;min-height:110px}.nb{margin-top:20px;font-size:12px;color:#555}@media print{.nb{display:none}}</style>' +
    head + body + '<p class="nb">Bấm Ctrl+P để in hoặc lưu PDF.</p><script>setTimeout(function(){print()},400)<\/script>');
  w.document.close();
}
