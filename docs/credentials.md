# Cấu hình và bàn giao credential

[Trang dự án](../README.md) / [Docker local](localhost-real-services.md) / Cấu hình

## Người nhận cần những gì?

Với bản cài mới, người nhận tự tạo mật khẩu nội bộ và cặp khóa JWT. **Ba biến Cloudinary là thông tin bên ngoài bắt buộc để Compose hiện tại đọc được cấu hình.** Có thể dùng môi trường Cloudinary riêng hoặc nhận bộ thử nghiệm từ nhóm. Những tích hợp khác cần credential tùy kịch bản kiểm thử.

| Phạm vi | Cấu hình | Khi nào cần |
| --- | --- | --- |
| Nạp bộ mẫu, đăng nhập bằng mật khẩu, xem tin | Các `.env` local, cặp khóa JWT và cấu hình Cloudinary | Mỗi bản cài mới |
| Upload CV, ảnh và tệp | Ba biến Cloudinary và các signed preset theo [hướng dẫn](cloudinary-local-setup.md) | Khi kiểm tra media thực tế |
| Đăng ký qua OTP, quên mật khẩu, email thông báo | SMTP và địa chỉ gửi đã được phép sử dụng | Khi thử gửi email thật |
| Đăng nhập Google | OAuth client dành cho web và URI callback local | Khi bật Google |
| Gọi video, phỏng vấn trực tuyến | LiveKit URL, API key và API secret | Khi thử vào phòng trực tuyến |
| Trợ lý nghề nghiệp | Gemini và khóa bảo vệ phiên chat trong AI Service | Khi bật chatbot |

## 1. Tạo khóa dùng trong mạng nội bộ

Sau khi [sao chép các mẫu](localhost-real-services.md#1-chuan-bi), dùng `openssl rand -hex 32` để tạo **mỗi giá trị một lần riêng biệt**. Lưu kết quả vào file `.env` tương ứng, không sửa khóa thật vào file `.env.example`. Chuỗi hex tránh ký tự cần mã hóa khi ghép URL kết nối.

| File | Giá trị cần đặt |
| --- | --- |
| [Mẫu gốc](../.env.example) | Thay các chuỗi `replace-…` cho PostgreSQL, MongoDB, Redis, các khóa HMAC, `INTERNAL_API_KEY`, các khóa nội bộ theo service và `VIDEO_INTERNAL_API_KEY` |
| [Company](../services/company-service/.env.example) | `COMPANY_PUBLIC_CURSOR_HMAC_KEY` |
| [Job Search](../services/job-search-service/.env.example) | `JOB_SEARCH_CURSOR_HMAC_KEY` |
| [Chat](../services/chat-service/.env.example) và [Video](../services/video-service/.env.example) | Cùng tham chiếu `VIDEO_INTERNAL_API_KEY` ở gốc. `JWT_PUBLIC_KEY` trỏ đến `/run/secrets/jwt-public.pem` trong container |
| [AI](../services/ai-service/.env.example) | Khóa `CHAT_REDIS_KEY_SECRET` khi bật chatbot. Đặt riêng `RECOMMENDATION_REDIS_KEY_SECRET` nếu bật giới hạn gợi ý |

Giữ nguyên các tham chiếu `${…}` trong mẫu service. Đối với biến cùng tên, khối `environment` của [Compose](../docker-compose.yml) có ưu tiên cao hơn `env_file`. Dùng đúng giá trị chung cho hai đầu của một kết nối. Không dùng một khóa cho toàn bộ các cặp service.

Giữ đường dẫn host `JWT_PRIVATE_KEY_FILE=./secrets/jwt-private.pem` và `JWT_PUBLIC_KEY_FILE=./secrets/jwt-public.pem` nếu dùng script của repo. Auth nhận private key. Các service kiểm tra chữ ký dùng public key hoặc JWKS. Không chuyển private key production cho người nhận.

## 2. Cấu hình dịch vụ bên ngoài

### Cloudinary

Điền `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` và `CLOUDINARY_API_SECRET` trong `.env` gốc. Giữ các tên preset đồng nhất với Product Environment. Kiểm tra quyền và định dạng tệp theo [hướng dẫn Cloudinary](cloudinary-local-setup.md) trước khi thử tải CV. Việc container báo healthy chưa xác nhận thành công thao tác upload.

### Email

Điền `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD` và `SMTP_FROM` trong `.env` gốc. Đặt `SMTP_AUTH`, `SMTP_STARTTLS`, `SMTP_STARTTLS_REQUIRED` theo máy chủ gửi thư. Với Gmail SMTP dùng cổng 587 và STARTTLS, đặt cả ba cờ thành `true` và sử dụng mật khẩu ứng dụng của tài khoản thử nghiệm. Các địa chỉ `@careerhub.test` không nhận được thư thật.

### Google OAuth

Trong `.env` gốc, đặt `GOOGLE_OAUTH_ENABLED=true` cùng `GOOGLE_CLIENT_ID` và `GOOGLE_CLIENT_SECRET`. Đăng ký chính xác giá trị `GOOGLE_REDIRECT_URI` với Google. Hai địa chỉ trong luồng local có vai trò khác nhau.

| Biến | Giá trị local | Mục đích |
| --- | --- | --- |
| `GOOGLE_REDIRECT_URI` | `http://localhost:3000/auth/google/callback` | Google trả kết quả xác thực |
| `GOOGLE_FRONTEND_REDIRECT_URI` | `http://localhost:3000/auth/callback` | Giao diện hoàn tất phiên đăng nhập |

Nếu không thử Google, giữ `GOOGLE_OAUTH_ENABLED=false`. Khi đổi cờ, build lại frontend vì tùy chọn hiển thị nút được đưa vào bundle lúc build.

### LiveKit và AI

- Đặt `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` tại `.env` gốc cho Video và Interview. Compose không khởi động máy chủ LiveKit. Cần endpoint mà trình duyệt và service liên quan truy cập được.
- Trong `services/ai-service/.env`, giữ `CHAT_ENABLED=false` nếu chỉ thử gợi ý. Để thử trợ lý, đặt `CHAT_ENABLED=true`, `CHAT_PROVIDER=gemini`, `GEMINI_API_KEY`, `GEMINI_MODEL` được tài khoản cấp quyền và `CHAT_REDIS_KEY_SECRET`. Chỉ điền Gemini trong `.env` gốc chưa đủ với Compose hiện tại.

## 3. Kiểm tra trước khi chia sẻ

1. Gửi URL GitHub, nhánh và mã commit có đủ README, thư mục `docs`, `scripts/seed/local-demo.sql` và các mẫu môi trường. Nếu repo riêng tư, cấp quyền đọc cho người nhận.
2. Dùng kênh riêng để cấp thông tin thử nghiệm bên ngoài, ghi rõ dịch vụ, tên biến, thời hạn và cách thu hồi. Người nhận tự tạo khóa nội bộ. Không chuyển file SSH, tài khoản production, bản dump người dùng, thư mục `.cache` hoặc toàn bộ `.env` đang dùng.
3. Kiểm tra các file chuẩn bị đưa lên Git bằng `git status --short` và `git diff --cached --name-only`. Kiểm tra cả nội dung thay đổi trước khi commit. Nếu khóa thật đã lộ, thu hồi và cấp khóa mới.
4. Sau khi kết thúc nghiệm thu, thu hồi các credential đã cấp tạm.
