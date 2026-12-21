# CareerHub · Hệ thống tuyển dụng trực tuyến

CareerHub giúp doanh nghiệp đăng tin, tiếp nhận hồ sơ và theo dõi quá trình tuyển dụng đến khi ứng viên nhận việc. Ứng viên và nhà tuyển dụng cùng theo dõi một đơn ứng tuyển, còn quản trị viên chịu trách nhiệm xác minh doanh nghiệp, kiểm duyệt nội dung và giám sát hoạt động toàn hệ thống.

[Nghiệp vụ](#business) · [Kiến trúc](#architecture) · [Công nghệ](#technology) · [Cài đặt và chạy](#setup) · [Dữ liệu mẫu](#demo) · [Tài liệu](docs/README.md)

<a id="business"></a>
## 1. Nghiệp vụ hệ thống

| Vai trò | Công việc chính |
| --- | --- |
| **Ứng viên** | Tạo hồ sơ, tải lên hoặc soạn CV trực tuyến, tìm việc và xem công ty, lưu tin, ứng tuyển, xác nhận lịch phỏng vấn và phản hồi thư mời. |
| **Nhà tuyển dụng** | Quản lý hồ sơ và thành viên công ty, đăng tin, tìm ứng viên phù hợp, xét hồ sơ, trao đổi với ứng viên, đặt lịch phỏng vấn và gửi thư mời nhận việc. |
| **Quản trị viên** | Quản lý tài khoản, xác minh công ty, duyệt tin, xử lý báo cáo vi phạm, tra cứu nhật ký và xuất báo cáo thống kê. |

### Từ đăng tin đến nhận việc

1. **Đăng tuyển.** Nhà tuyển dụng hoàn thiện hồ sơ doanh nghiệp và gửi xác minh. Tin mới được gửi duyệt trước khi công khai. Ứng viên có thể tìm tin theo từ khóa, địa điểm, mức lương và kinh nghiệm.
2. **Nộp hồ sơ.** Ứng viên chọn CV để ứng tuyển. Đơn giữ phiên bản CV tại thời điểm nộp. Chỉnh sửa CV sau đó không thay đổi hồ sơ đã gửi. Ứng viên không thể rút đơn sau khi gửi.
3. **Xét tuyển.** Nhà tuyển dụng chủ động chuyển hồ sơ sang bước xem xét. Mở CV không tự đổi trạng thái. Khi chọn phỏng vấn, nhà tuyển dụng đề xuất khung giờ để ứng viên xác nhận.
4. **Ra quyết định.** Nhà tuyển dụng gửi thư mời hoặc từ chối hồ sơ. Khi ứng viên chấp nhận thư mời còn hiệu lực, hai bên cùng thấy kết quả đã nhận việc.

```mermaid
flowchart LR
    A[Đã ứng tuyển] --> B[Đang xem xét] --> C[Phỏng vấn] --> D[Thư mời nhận việc]
    D -->|Ứng viên chấp nhận| E[Đã nhận việc]
    A --> F[Đã từ chối]
    B --> F
    C --> F
    D -->|Từ chối hoặc thu hồi| F
```

Hai cổng sử dụng chung trạng thái và lịch sử từ **Application Service**. Lịch hẹn và thư mời có vòng đời riêng. Xem [quyền chuyển trạng thái](docs/application-pipeline.md) và [quy trình phỏng vấn](docs/interview-workflow-review.md).

### Các chức năng hỗ trợ

- **Gợi ý hai chiều.** Hệ thống so khớp nội dung CV với tin tuyển dụng. Ứng viên có thể chọn CV để xem gợi ý. Nhà tuyển dụng chỉ nhận gợi ý từ những ứng viên đã cho phép khám phá hồ sơ. Điểm phù hợp dùng để tham khảo khi xét tuyển.
- **Trao đổi.** Mỗi cặp công ty và ứng viên dùng chung một cuộc hội thoại. Thành viên có quyền trong công ty có thể tiếp nối trao đổi. Hệ thống hỗ trợ tin nhắn, thông báo và cuộc gọi video.
- **Thống kê.** Quản trị viên theo dõi số liệu toàn hệ thống và hoạt động theo kỳ, tính theo GMT+7. Đơn nộp hôm qua và được tuyển hôm nay được tính vào số đơn của hôm qua và số lượt tuyển của hôm nay.

<a id="architecture"></a>
## 2. Kiến trúc hệ thống

CareerHub tổ chức backend theo kiến trúc **microservices** với 12 dịch vụ nghiệp vụ. Trình duyệt gọi API qua đường dẫn cùng nguồn `/api`. Nginx định tuyến yêu cầu đến dịch vụ phụ trách. Các dịch vụ dùng HTTP cho thao tác cần phản hồi trực tiếp và Kafka để chuyển sự kiện cho các bên xử lý sau.

```mermaid
flowchart LR
    UI["Next.js · 3 cổng người dùng"] -->|/api| GW[Nginx]
    GW --> API[12 dịch vụ nghiệp vụ]
    API --> DB[(PostgreSQL + pgvector)]
    API --> Cache[(Redis)]
    API -->|Tìm việc| ES[(Elasticsearch)]
    API -->|Phát sự kiện| Bus[Kafka]
    Bus --> Consumers[Thông báo và thống kê]
    Bus --> Workers[Worker xử lý CV và tin tuyển dụng]
    Workers -->|Lưu vector| DB
```

Sơ đồ nhóm các dịch vụ theo chức năng. Thông báo và thống kê thuộc 12 dịch vụ trên. Hai worker AI chạy riêng để tạo vector cho CV và tin tuyển dụng.

| Nhóm nghiệp vụ | Dịch vụ | Trách nhiệm |
| --- | --- | --- |
| Tài khoản và hồ sơ | [Auth](services/auth-service/), [Profile](services/profile-service/), [Media](services/media-service/) | Xác thực, phiên đăng nhập, hồ sơ, CV và quyền truy cập tệp |
| Doanh nghiệp và việc làm | [Company](services/company-service/), [Job Search](services/job-search-service/) | Thành viên công ty, xác minh, quản lý tin và tìm kiếm |
| Tuyển chọn | [Application](services/application-service/), [Interview](services/interview-service/) | Đơn ứng tuyển, lịch sử chuyển bước, thư mời và lịch hẹn |
| Giao tiếp | [Chat](services/chat-service/), [Video](services/video-service/), [Notification](services/notification-service/) | Hội thoại, phòng gọi, thông báo trên web và email |
| Quản trị | [Admin](services/admin-service/) | Kiểm duyệt, nhật ký và tổng hợp số liệu |
| Trí tuệ nhân tạo | [AI](services/ai-service/) | So khớp CV với việc làm và trợ lý nghề nghiệp cho ứng viên |

**Dữ liệu và tìm kiếm.** Bản Docker local dùng chung một cụm PostgreSQL, mỗi dịch vụ quản lý schema riêng. Job Search lưu tin vào PostgreSQL trước khi đồng bộ chỉ mục sang Elasticsearch qua hàng đợi BullMQ trên Redis. Vì vậy, tin vừa đăng có thể xuất hiện trong kết quả tìm kiếm sau một khoảng trễ ngắn.

Xem [kiến trúc chi tiết](docs/architecture.md), [quy tắc định tuyến frontend](docs/frontend-routing.md) và [cấu hình Nginx](infra/nginx/nginx.conf).

<a id="technology"></a>
## 3. Công nghệ sử dụng

| Thành phần | Công nghệ | Phạm vi sử dụng |
| --- | --- | --- |
| Giao diện | Next.js, React, TypeScript | Giao diện cho ba vai trò trong [frontend](frontend/) |
| Backend Java | Spring Boot | Auth, Application, Admin |
| Backend TypeScript | NestJS, Prisma | Profile, Company, Job Search, Media |
| Backend Go | Go, WebSocket, Server-Sent Events | Interview, Chat, Video, Notification |
| AI | Python, FastAPI, pgvector | Tạo vector, so khớp ngữ nghĩa và phục vụ API gợi ý |
| Lưu trữ và tìm kiếm | PostgreSQL, Redis, Elasticsearch | Dữ liệu nghiệp vụ, dữ liệu tạm, hàng đợi và chỉ mục tìm kiếm |
| Hạ tầng | Docker Compose, Nginx, Apache Kafka | Khởi chạy dịch vụ, định tuyến API và truyền sự kiện |
| Tích hợp bên ngoài | Cloudinary, Google OAuth, SMTP, LiveKit, Gemini | Tệp, đăng nhập Google, email, video và chatbot |

<a id="setup"></a>
## 4. Cài đặt và chạy trên máy cá nhân

### Chuẩn bị mã nguồn

Cần Git, Docker với Compose v2 và OpenSSL. Dùng **Bash** cho các lệnh bên dưới. Trên Windows có thể dùng Git Bash và Docker Desktop ở chế độ Linux containers.

```bash
git clone https://github.com/vuongptit/Recruitment-System.git
cd Recruitment-System
```

### Cấu hình môi trường

Tạo các file `.env` còn thiếu từ mẫu. Chạy lệnh tạo khóa JWT một lần khi cài mới.

```bash
for template in .env.example frontend/.env.example services/*/.env.example; do
  target="${template%.example}"
  if [ ! -e "$target" ]; then cp "$template" "$target"; fi
done
sh scripts/generate-jwt-keys.sh
```

**Trước khi khởi động**, thay các giá trị mẫu theo [hướng dẫn cấu hình](docs/credentials.md). Compose yêu cầu `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` và `CLOUDINARY_API_SECRET`. Nhận bộ thử nghiệm qua kênh riêng hoặc dùng tài khoản Cloudinary của bạn. Không đưa `.env`, khóa riêng hoặc mật khẩu vào Git.

Google OAuth, SMTP, LiveKit và Gemini cần cấu hình riêng khi thử các tính năng tương ứng. Bộ mẫu bên dưới cho phép đăng nhập bằng mật khẩu mà không cần nhận OTP.

### Khởi động và kiểm tra

```bash
docker compose config --quiet
docker compose up -d --build
docker compose ps --all
```

Chờ các tác vụ migration kết thúc với mã `0` và các dịch vụ chính sẵn sàng. Mở [CareerHub trên localhost](http://localhost:3000). Nếu gặp lỗi, xem [hướng dẫn Docker, cổng dịch vụ và cách đọc log](docs/localhost-real-services.md).

<a id="demo"></a>
## 5. Dữ liệu mẫu và kiểm tra nghiệp vụ

[Script dữ liệu mẫu](scripts/seed/local-demo.sql) tạo **3 tài khoản, 1 hồ sơ ứng viên, 1 công ty đã xác minh, 2 tin công khai và 1 tin chờ duyệt**. Chỉ chạy trên cơ sở dữ liệu local trống sau khi migration hoàn tất.


```bash
docker compose cp scripts/seed/local-demo.sql postgres:/tmp/careerhub-demo.sql
docker compose exec -T postgres sh -c 'psql -X -U $POSTGRES_USER -d $POSTGRES_DB -v seed_mode=local-demo -f /tmp/careerhub-demo.sql'
```

Lưu mật khẩu ngẫu nhiên được in ra terminal sau khi nạp. Dùng các hồ sơ trình duyệt riêng để kiểm tra đồng thời ba vai trò.

| Vai trò | Đăng nhập local | Thao tác đầu tiên |
| --- | --- | --- |
| Ứng viên | [Ứng viên](http://localhost:3000/login) | Tìm “Java”, xem công ty và lưu tin |
| Nhà tuyển dụng | [Nhà tuyển dụng](http://localhost:3000/recruiter/login) | Mở quản lý tin và kiểm tra ba vị trí |
| Quản trị viên | [Quản trị viên](http://localhost:3000/admin/login) | Xem tin thực tập đang chờ duyệt |

Dữ liệu mẫu được ghi trực tiếp vào PostgreSQL nên không tạo lịch sử sự kiện cho báo cáo. Để kiểm tra các bước sau khi nộp đơn, hãy tạo CV và thực hiện ứng tuyển trên giao diện. Xem [kịch bản kiểm tra và cách kiểm tra đồng bộ tin](docs/recruiter-demo-data.md).

## 6. Tài liệu bàn giao

- [Mục lục tài liệu](docs/README.md) tập hợp các hướng dẫn nghiệp vụ, kỹ thuật và vận hành.
- [Docker Compose](docker-compose.yml), [hạ tầng](infra/) và [script](scripts/) dùng để dựng môi trường từ mã nguồn.
- [Danh sách cấu hình cần bàn giao riêng](docs/credentials.md) phân loại thông tin bắt buộc và các tích hợp tùy chọn.
