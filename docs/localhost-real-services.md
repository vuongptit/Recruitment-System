# Chạy CareerHub trên máy cá nhân

[Trang dự án](../README.md) / [Tài liệu](README.md) / Docker local

Hướng dẫn này dùng [docker-compose.yml](../docker-compose.yml) ở thư mục gốc. Chọn Docker context của máy cá nhân. Các lệnh bên dưới dùng **Bash** (Linux, macOS, Git Bash hoặc WSL) trừ khi có ghi PowerShell.

<a id="1-chuan-bi"></a>
## 1. Chuẩn bị môi trường mới

Cài Git, Docker Engine với Docker Compose v2 hoặc Docker Desktop chạy Linux containers, và OpenSSL. Máy cần Internet để tải image, thư viện và mô hình embedding lần đầu. Các Dockerfile đã chứa công cụ build của từng ngôn ngữ.

```bash
docker version
docker compose version
docker context show
openssl version
```

Từ thư mục có `docker-compose.yml`, tạo các file môi trường còn thiếu. Nếu nhận được bộ cấu hình local từ nhóm, đặt chúng đúng đường dẫn trước bước này.

```bash
for template in .env.example frontend/.env.example services/*/.env.example; do
  target="${template%.example}"
  if [ ! -e "$target" ]; then cp "$template" "$target"; fi
done
```

Trên Windows có thể thay vòng lặp trên bằng `.\scripts\init-env.ps1` trong PowerShell. Cả hai cách đều giữ file đã có. Dùng Bash để tạo cặp khóa riêng cho máy mới.

```bash
sh scripts/generate-jwt-keys.sh
```

Script tạo `secrets/jwt-private.pem` và `secrets/jwt-public.pem`. Nếu đã có cả hai file của cùng bộ khóa, bỏ qua bước này. Script từ chối ghi đè.

**Trước khi chạy Compose**, hoàn tất [bảng cấu hình](credentials.md). Thay các giá trị mẫu, điền ba biến Cloudinary và kiểm tra khóa dùng chung giữa Chat và Video. Giữ `EMBEDDING_MODEL_LOCAL_FILES_ONLY=false` ở lần tải đầu. Nếu chỉ có mã nguồn mà thiếu credential Cloudinary, yêu cầu người bàn giao cung cấp bộ thử nghiệm hoặc dùng tài khoản riêng.

<a id="2-khoi-dong"></a>
## 2. Khởi động

```bash
docker compose config --quiet
docker compose up -d --build
docker compose ps --all
```

Lệnh đầu kiểm tra cấu hình mà không in giá trị bí mật. Đợi các API sẵn sàng. `kafka-init`, `profile-migrate`, `media-migrate` và `ai-migrate` là tác vụ chạy một lần, kết thúc với mã 0 là bình thường. Hai worker `ai-job-embedding-worker` và `ai-cv-embedding-worker` cần tiếp tục chạy.

```bash
curl -fsS http://localhost:8080/auth/health
curl -fsS -o /dev/null -w '%{http_code}\n' http://localhost:3000/login
```

Kỳ vọng Auth trả về `UP` và trang đăng nhập trả HTTP 200. Sau đó [nạp bộ mẫu và đăng nhập](recruiter-demo-data.md). Các kiểm tra này chưa xác nhận SMTP, OAuth, LiveKit hay quyền tải tệp.

## 3. Địa chỉ mặc định

| Thành phần | Địa chỉ trên máy cá nhân |
| --- | --- |
| Trang chủ, tìm việc, công ty | [Trang chủ](http://localhost:3000/) · [Tìm việc](http://localhost:3000/candidate/jobs) · [Công ty](http://localhost:3000/companies) |
| Cổng đăng nhập | [Ứng viên](http://localhost:3000/login) · [Nhà tuyển dụng](http://localhost:3000/recruiter/login) · [Admin](http://localhost:3000/admin/login) |
| Gateway | `http://localhost:8080` |
| PostgreSQL / Redis | `localhost:5433` / `localhost:6380` |
| Auth, Profile, Media, Admin | `8081`, `8082`, `8083`, `8084` |
| Company, Job Search, Application, Interview | `8085`, `8086`, `8087`, `8088` |
| Notification, Chat, AI, Video | `8089`, `8090`, `8091`, `8092` |

Cổng thực tế phụ thuộc vào `*_HOST_PORT` trong `.env`. Các container gọi nhau qua tên dịch vụ như `postgres:5432` và `redis:6379`. Trình duyệt gọi `/api` qua frontend. Khi kiểm thử Google, giữ cùng hostname `localhost` từ lúc đăng nhập đến callback.

## 4. Kiểm tra khi có lỗi

| Dấu hiệu | Cách xử lý |
| --- | --- |
| Thiếu `env_file` hoặc biến bắt buộc | Kiểm tra các file `.env` ở gốc và từng service, sau đó chạy lại `docker compose config --quiet` |
| Không đọc được khóa JWT | Kiểm tra cặp PEM trên máy và đường dẫn mount trong [hướng dẫn cấu hình](credentials.md) |
| PostgreSQL từ chối mật khẩu | Dùng đúng mật khẩu khi volume được tạo. Sửa `.env` sau đó không tự đổi mật khẩu trong PostgreSQL |
| API chờ khởi động hoặc lỗi 502 | Xem service lỗi đầu tiên trong `docker compose ps --all`, sau đó đọc log bên dưới |
| Chưa tìm thấy tin mẫu | Kiểm tra quá trình lập chỉ mục theo [hướng dẫn dữ liệu](recruiter-demo-data.md) |
| Không nhận OTP hoặc lỗi upload | Kiểm tra SMTP, quyền Cloudinary và preset. Local không kèm hộp thư giả lập |
| Worker AI chưa sẵn sàng | Kiểm tra kết nối tải model, dung lượng Docker và log worker. Chỉ bật chế độ offline khi cache đã đủ |

```bash
docker compose logs --tail=80 auth-service api-gateway frontend
docker compose logs --tail=80 profile-migrate media-migrate ai-migrate
docker compose logs --tail=80 job-search-service ai-job-embedding-worker ai-cv-embedding-worker
```

Che email, token và thông tin kết nối trước khi gửi log cho người khác.

## 5. Dừng và chạy lại

- `docker compose stop` tạm dừng container. Dùng `docker compose start` để chạy lại cùng cấu hình.
- `docker compose down` gỡ container và mạng, giữ named volume. Dùng `docker compose up -d` để tạo lại.
- Sau khi thay cấu hình, chạy `docker compose up -d`. Nếu thay cờ Google ở thời điểm build, dùng `docker compose up -d --build auth-service frontend`.
- Tránh xóa volume khi cần giữ tài khoản, dữ liệu hoặc model đã tải.
