# Kiểm toán lỗi form — 11/12/2026

Nguồn chuẩn: [DESIGN.md](../../DESIGN.md). Lỗi trường và lỗi chung của form dùng `ErrorMessage`: chữ đỏ thường, không `inline-alert`, icon, nền hoặc khung. Toast hiện có giữ nguyên component, vị trí và animation.

## Phạm vi và cách rà soát

- Quét AST mọi file `.ts`/`.tsx` đang hoạt động trong `app/`, `components/`, `lib/`; bỏ file backup và test. Mỗi file nguồn/CSS còn có fingerprint riêng, kể cả component dùng tên biến lỗi chưa được heuristic nhận ra. Danh mục lưu trong [form-error-inventory.json](form-error-inventory.json).
- Theo dõi form, các loại control, component phản hồi, JSX điều kiện theo biến lỗi, ghi state lỗi, `catch`, promise `.catch` và lời gọi hook toast. Mỗi mục có file, loại, bằng chứng mã nguồn và fingerprint để nhận ra mục mới/thay đổi/lỗi thời.
- `npm.cmd run audit:errors` phát hiện thay đổi chưa đưa vào danh mục và các vi phạm cấu trúc: lỗi form còn dùng InlineAlert, slot lỗi trường bị tháo khỏi DOM, thiếu ID/liên kết ARIA tĩnh, chứa icon/chữ đậm hoặc form bỏ qua chốt gửi chung. `npm.cmd test` chạy kiểm toán này trước bộ test API. ID dựng động vẫn cần kiểm chứng theo nhóm trên trình duyệt.
- Khi thêm/sửa điểm lỗi: kiểm tra nguồn phát sinh và nơi nhận cùng file; với callback, hook hoặc component con, lần theo nơi gọi. Sau khi review và bổ sung test phù hợp, chạy `npm.cmd run audit:errors:update`, review diff rồi chạy lại `audit:errors`.

## Phân loại và ngoại lệ

| Nhóm | Cách xử lý |
| --- | --- |
| Validation tại control | Slot ErrorMessage ở ngay dưới control; giữ ID và ARIA, đổi màu viền trên bề mặt hiển thị |
| Gửi/lưu form thất bại | ErrorMessage dưới trường cuối, trước nhóm nút gửi; giữ lỗi trong lúc thử lại |
| Auth | Lỗi riêng cho email, mật khẩu, họ tên, điện thoại, xác nhận, điều khoản và OTP; lỗi request chung không phát toast |
| Chọn file/select/tìm kiếm/địa điểm | Giữ forwarding ARIA tới control nhìn thấy và focus được; ring nằm trên wrapper nếu wrapper sở hữu viền |
| Thông báo nghiệp vụ, trạng thái bị từ chối/đình chỉ | Giữ InlineAlert khi không phải lỗi nhập liệu/gửi form |
| Lỗi tải dữ liệu, quyền, xung đột | Giữ StateFeedback/ErrorState/ConflictRecoveryPanel và hành động phục hồi theo ngữ cảnh |
| Chat/gọi video | Giữ lỗi gửi lại, biên nhận và phục hồi tại ngữ cảnh; lỗi form/composer đã có ErrorMessage dùng chữ thường |
| Toast | Tái sử dụng provider hiện có cho lỗi thao tác lưu việc, theo dõi công ty và mở chat; giữ toast thành công đăng nhập và thông báo sự kiện; bỏ toast lỗi trùng với form đăng nhập. Lỗi đọc trạng thái ban đầu vẫn có phục hồi tại chỗ |

`Form` vẫn render đúng một thẻ HTML form và forward ref. Handler async phải trả promise về Form, kể cả qua callback trung gian; handler nghiệp vụ giữ payload, quyền và quy tắc chuyển trạng thái. Handler thao tác ngoài form tiếp tục dùng chốt nghiệp vụ sẵn có.

## Kiểm chứng

Các spec `form-errors`, `inline-alerts` và phần liên quan của `auth-consistency` kiểm tra desktop/mobile, hình thức lỗi, giữ kích thước và vị trí control, focus/ARIA, vị trí lỗi chung, thử lại cùng lỗi, gửi liên tục chỉ một request và reduced-motion. Các luồng hồ sơ nhà tuyển dụng/quản trị, tạo tin và cài đặt ứng viên dùng HTTP fixture để kiểm tra giữ draft/payload.

Kết quả bàn giao:

- Typecheck: đạt. `npm.cmd test`: kiểm toán đạt và 204/204 test API đạt.
- Danh mục: 1.637 mục, gồm 356 fingerprint file nguồn/CSS, 66 điểm lỗi trường và 50 điểm lỗi form/khối thao tác. Có 42 form sử dụng chốt gửi chung; entry thứ 43 là thẻ form bên trong primitive.
- Playwright: 38 kịch bản desktop/mobile có kết quả đạt qua lượt chạy chính và lượt chạy lại. Lượt chạy chính đạt 32/38; sau sửa lỗi tìm kiếm và kỳ vọng auth cũ, lượt chạy lại 8/8 đạt (gồm cả hai ca phục hồi mật khẩu chạy lại để xác nhận không còn ảnh hưởng của CSS biên dịch tạm thời).
- Đã xem ảnh đăng nhập và lỗi tìm kiếm ở desktop/mobile. Hai provider toast và CSS notifications không có thay đổi.

Danh mục tĩnh là cơ chế phát hiện thay đổi và danh sách để review, không chứng minh mọi nhánh API đã chạy trên trình duyệt hay mọi producer đều được nối đúng bằng phân tích luồng dữ liệu. Kiểm thử trình duyệt theo nhóm hành vi; không tuyên bố đã kích hoạt từng nhánh lỗi. Nội dung nhiều dòng có thể cao hơn slot tối thiểu; không cắt chữ hoặc cam kết CLS bằng 0 cho mọi viewport. HTTP fixture không chứng nhận dịch vụ backend thật.
