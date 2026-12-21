# Dữ liệu mẫu và kịch bản nghiệm thu

[Trang dự án](../README.md) / [Docker local](localhost-real-services.md) / Dữ liệu mẫu

[local-demo.sql](../scripts/seed/local-demo.sql) tạo một tình huống tuyển dụng giả lập để người nhận thử ba vai trò trên máy mới. Tất cả email dùng miền `.test`. Bộ mẫu độc lập với tài khoản, media và dữ liệu production của nhóm.

## Nạp một lần trên local

Hoàn thành bước [khởi động](localhost-real-services.md#2-khoi-dong) và kiểm tra `docker context show` đang trỏ đến máy cá nhân. Chỉ dùng trên database thử nghiệm trống. Không chạy trên server dùng chung. Tài khoản PostgreSQL trong container cần quyền tạo extension `pgcrypto` và ghi vào các schema của bản cài mới.

Từ thư mục gốc, dùng hai lệnh sau trong Bash hoặc PowerShell. Lệnh đầu sao chép file UTF-8 vào container, tránh thay đổi dấu tiếng Việt khi chuyển qua terminal.

```bash
docker compose cp scripts/seed/local-demo.sql postgres:/tmp/careerhub-demo.sql
docker compose exec -T postgres sh -c 'psql -X -U $POSTGRES_USER -d $POSTGRES_DB -v seed_mode=local-demo -f /tmp/careerhub-demo.sql'
```

Kết quả thành công có ba dòng `role / email / password` và kết thúc bằng `COMMIT`. Lưu mật khẩu trong trình quản lý mật khẩu cá nhân. Mỗi tài khoản có mật khẩu ngẫu nhiên riêng, database chỉ lưu bcrypt trong bảng người dùng. Không đăng ảnh kết quả hoặc chuyển mật khẩu vào Git.

Nếu một trong các bảng `auth.users`, `profile.profiles`, `company.companies` hoặc `job.jobs` đã có dữ liệu, script dừng và không ghi đè. Lỗi trong giao dịch sẽ hủy các thay đổi của lần nạp đó. Nếu đã nạp thành công, dùng lại tài khoản đã tạo. Không chạy lại để lấy mật khẩu.

## Kịch bản kiểm tra

Mỗi vai trò dùng một phiên trình duyệt riêng. Hai tab thường trong cùng hồ sơ trình duyệt dùng chung cookie.

| Thứ tự | Đăng nhập | Thao tác | Kết quả mong đợi |
| --- | --- | --- | --- |
| 1 | [Nhà tuyển dụng](http://localhost:3000/recruiter/login) · `recruiter@careerhub.test` | Mở hồ sơ công ty và danh sách tin | Là chủ sở hữu Sao Khuê Studio, có 2 tin đang tuyển và 1 tin chờ duyệt |
| 2 | [Ứng viên](http://localhost:3000/login) · `candidate@careerhub.test` | Mở hồ sơ, tìm Java, lưu tin | Thấy hồ sơ Nguyễn Mai An và tin Java Backend Developer của Sao Khuê Studio |
| 3 | [Admin](http://localhost:3000/admin/login) · `admin@careerhub.test` | Mở duyệt tin, lọc chờ duyệt | Thấy “Thực tập sinh kiểm thử phần mềm” |
| 4 | Admin, sau đó ứng viên | Duyệt tin thực tập, đợi đồng bộ rồi tìm lại | Tin xuất hiện trong kết quả tìm kiếm và trạng thái bên tuyển dụng được cập nhật |

Tin công khai còn lại là **Frontend React Developer**. Hạn nộp của ba tin cách ngày nạp 45 ngày theo GMT+7. Tài khoản mẫu đã xác minh và đăng nhập bằng mật khẩu. Để thử OTP, hãy đăng ký bằng địa chỉ email thật mà bạn kiểm soát.

## Kiểm tra đồng bộ

Script tạo yêu cầu lập chỉ mục trong `job.job_index_sync` cho hai tin công khai. Nếu tìm kiếm chưa có kết quả, xem trạng thái bằng lệnh chỉ đọc sau.

```bash
docker compose exec -T postgres sh -c 'psql -X -U $POSTGRES_USER -d $POSTGRES_DB -c "SELECT j.title, j.status, s.completed_at, s.last_error FROM job.jobs j LEFT JOIN job.job_index_sync s ON s.job_id = j.id ORDER BY j.title"'
docker compose logs --tail=80 job-search-service
```

Tin chờ duyệt chưa cần có bản ghi lập chỉ mục. Với tin công khai, nếu `completed_at` còn trống, kiểm tra worker lập chỉ mục, Redis và Elasticsearch.

## Giới hạn của bộ mẫu

SQL tạo trực tiếp dữ liệu nền, không phát lại lịch sử Kafka hay tạo lượt ứng tuyển, sự kiện quản trị, vector, tệp CV, ảnh hoặc tin nhắn. Các chỉ số hoạt động theo kỳ có thể bằng 0 ngay sau khi nạp. Để kiểm tra các luồng đó, tạo dữ liệu qua giao diện sau khi cấu hình dịch vụ liên quan. Các script có chữ `load-seed` trong từng service phục vụ kiểm thử tải riêng, không dùng để nạp bộ mẫu này.
