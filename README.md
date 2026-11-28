# PLC-2026 – POLY CHAMPION CUP (GitHub → Firestore → Vercel)

Website công khai kiểu FIFA (`/`): trang chủ + đếm ngược, lịch & kết quả, bảng xếp hạng, sơ đồ giải, đội bóng, điều lệ, đăng ký.
Trang quản trị có phân quyền: `/admin.html`.

## Phân quyền
| Vai trò | Xem thông tin đội & cá nhân, ảnh, cam kết | Duyệt đội | Nhập kết quả | Xuất CSV | Nội dung, nhân sự, xóa đội, nhật ký |
|---|---|---|---|---|---|
| Chủ sở hữu (`OWNER_EMAIL`) | ✔ | ✔ | ✔ | ✔ | ✔ |
| Ban tổ chức | ✔ | ✔ | ✔ | ✔ | ✘ |
| Giám sát / Trọng tài | ✘ (chỉ thấy tên đội khi nhập trận) | ✘ | ✔ | ✘ | ✘ |
Công chúng chỉ thấy: số đội/cầu thủ, lịch – kết quả – BXH. Tên đội chỉ hiện khi bạn bật "Công bố danh sách đội" (và đội đã được duyệt).
Họ tên, MSSV, SĐT, email, ảnh, cam kết chỉ truy cập được qua API quản trị sau khi đăng nhập; mọi thao tác xem/xuất/sửa được ghi vào Nhật ký.

## 1. Firebase
1. Tạo project, bật **Firestore** (chọn vùng gần VN) và dán `firestore.rules` (chặn mọi truy cập từ trình duyệt).
2. **Authentication → Sign-in method → bật Email/Password**. Authentication → Users → Add user: tạo tài khoản của bạn (chủ sở hữu).
3. Project settings → Service accounts → Generate new private key (lấy `project_id`, `client_email`, `private_key`).
4. Project settings → General → **Web API Key**.

## 2. GitHub → Vercel
Đẩy code lên GitHub (không commit `.env`/file khóa), import vào Vercel (Framework: Other). Thêm biến môi trường:
`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `FIREBASE_WEB_API_KEY`, `OWNER_EMAIL` (email bạn vừa tạo; nhiều email cách nhau dấu phẩy). Redeploy sau khi đổi biến.

## 3. Sử dụng
- Đăng nhập `/admin.html` bằng email/mật khẩu. Chủ sở hữu tạo tài khoản BTC / giám sát ở tab **Nhân sự & phân quyền**.
- Tab **Nội dung & cấu hình**: sửa điều lệ, nội dung bản cam kết, số thành viên, thời gian mở/đóng đăng ký, giờ khai mạc, công bố danh sách đội… không cần sửa code.
- Tab **Trận đấu**: Vòng ghi `Bảng A`, `Bảng B`…, `Vòng 16`, `Tứ kết`, `Bán kết`, `Chung kết`, `Tranh hạng ba`. Tích LIVE khi đang đá.
- Bản in đơn/cam kết: sửa tiêu đề trong `public/print.js` nếu cần.

## Giới hạn
Request Vercel ≤ 4,5 MB (ảnh tự nén 600 px). Cam kết đã ký ≤ ~900 KB (nên nộp ảnh; PDF ≤ 800 KB). Không gửi email tự động.
