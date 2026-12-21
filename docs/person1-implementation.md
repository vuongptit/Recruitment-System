# Xác thực, hồ sơ, lưu trữ và quản trị

## Phạm vi

| Luồng | Triển khai |
|---|---|
| Đăng ký Candidate/Recruiter, OTP, gửi lại | /register cho Candidate, /recruiter/register cho Recruiter; giữ registrationId cho đúng lần đăng ký; OTP thành công thiết lập phiên; liên hệ Recruiter lưu qua /auth/me/recruiter-contact |
| Đăng nhập, refresh, logout | Access/refresh nằm trong HttpOnly cookie; bộ nhớ chỉ giữ thông tin user; refresh rotation; điều hướng đúng Candidate/Recruiter/Admin |
| Google | Cổng Candidate/Recruiter gửi role ngay từ /auth/google; Auth giữ role theo state và exchange code trong Redis. /auth/callback xóa fragment và tự exchange một lần, không có bước chọn vai trò; tài khoản khác role nhận lỗi và không bị đổi quyền |
| Quên/đặt lại mật khẩu | /forgot-password, /reset-password; thông báo quên mật khẩu chung; token không lưu trên thiết bị |
| Hồ sơ | /candidate/profile: thông tin chung, liên kết, avatar, CRUD học vấn/kinh nghiệm/kỹ năng/chứng chỉ/dự án, % hoàn thiện |
| CV PDF | /candidate/profile/cvs: upload signed trực tiếp, confirm bằng fileId, lưu metadata, đổi tên, mặc định, tải riêng tư, xóa có expectedAggregateVersion |
| CV Builder | /candidate/profile/cvs/builder: tự điền hồ sơ, 2 mẫu, sửa và sắp xếp mục, preview/xuất PDF có phông tiếng Việt và văn bản, lưu/reopen/revision |
| Admin | /admin: duyệt/từ chối công ty/tin, tìm và khóa/mở tài khoản, xử lý báo cáo USER, nhật ký, thống kê, phễu, Excel/CSV |
| Báo cáo vi phạm | /reports; liên kết từ chi tiết tin/công ty điền sẵn đối tượng |
| Bàn giao | Swagger Auth/Admin, Postman collection, cấu hình mẫu, Docker healthcheck, test unit và browser |

Backend Auth/Profile/Media đã có nhiều nghiệp vụ và kiểm thử trước lần triển khai này. Công việc giữ các invariant hiện có: giới hạn 5 CV, đúng một mặc định, file private, reference binding, transactional outbox và deletion fence với Application. Không viết lại chúng thành phiên bản đơn giản hơn.

## Khác biệt đã xử lý theo hợp đồng hiện tại

1. OTP cần registrationId; đăng ký lại thay thế flow cũ an toàn.
2. Google không tự nối tài khoản chỉ vì email trùng: Auth trả ACCOUNT_LINK_REQUIRED, yêu cầu đăng nhập tài khoản cũ. Đây là chính sách bảo vệ tài khoản hiện có.
3. CV không lưu URL download công khai; lưu fileId và dùng URL riêng tư ngắn hạn. Event cv-events hiện dùng schema private v1 của repo, không đưa URL file vào Kafka.
4. Chỉnh sửa CV ONLINE tạo snapshot mới; đơn ứng tuyển cũ giữ nguyên CV đã nhận.
5. POST /admin/reports cho người đã đăng nhập là ngoại lệ cần thiết của quy tắc ADMIN-only để thực hiện luồng người dùng báo cáo. Các API đọc/quản trị vẫn chỉ ADMIN.
6. Company review trả toàn bộ hồ sơ trong danh sách PENDING. Màn chi tiết dùng dữ liệu này, tránh gọi public detail vốn chỉ trả công ty VERIFIED.
7. Chỉ số thống kê dùng event contract đang được producer triển khai. USER/COMPANY mới hiển thị chưa có nguồn; không tự bổ sung topic chưa thống nhất.
8. Export chỉ cho daily metrics với khoảng ngày hữu hạn, không phát sinh báo cáo >50.000 dòng.

## Tài liệu liên quan

- [Auth](../services/auth-service/README.md) · [Profile](../services/profile-service/README.md) · [Media](../services/media-service/README.md) · [Admin](../services/admin-service/README.md)
- [Cài đặt local](localhost-real-services.md) · [Kịch bản kiểm tra](recruiter-demo-data.md)
