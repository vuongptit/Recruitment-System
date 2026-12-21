# CareerHub · Hệ thống tuyển dụng

CareerHub kết nối ứng viên và nhà tuyển dụng từ lúc tìm việc đến khi nhận thư mời. Quản trị viên xác minh doanh nghiệp, duyệt tin và theo dõi hoạt động của nền tảng.

[Hướng dẫn cài đặt](docs/localhost-real-services.md) · [Dữ liệu mẫu và tài khoản](docs/recruiter-demo-data.md) · [Cấu hình riêng](docs/credentials.md) · [Kiến trúc](docs/architecture.md) · [Mục lục tài liệu](docs/README.md)

## Bắt đầu từ GitHub

Cần Git, Docker với Compose v2 và OpenSSL. Trên Windows có thể dùng Docker Desktop ở chế độ Linux containers và Git Bash. Chạy các lệnh dưới đây trong **Bash** từ thư mục bạn muốn dùng để lưu bản sao dự án.

```bash
git clone https://github.com/vuongptit/Recruitment-System.git
cd Recruitment-System
git rev-parse --short HEAD
```

1. [Tạo các file môi trường và khóa JWT](docs/localhost-real-services.md#1-chuan-bi). Compose yêu cầu ba giá trị Cloudinary ngay cả khi chỉ xem giao diện. Dùng bộ cấu hình thử nghiệm nhận riêng hoặc [tự cấu hình](docs/credentials.md).
2. [Khởi động và kiểm tra dịch vụ](docs/localhost-real-services.md#2-khoi-dong). Chờ các migration hoàn tất trước khi nạp dữ liệu.
3. [Nạp bộ mẫu](docs/recruiter-demo-data.md) vào database local trống. Script tạo mật khẩu riêng cho mỗi tài khoản và in ra terminal một lần.
4. Mở các cổng bên dưới bằng những hồ sơ trình duyệt riêng để thử nhiều vai trò cùng lúc.

| Vai trò | Đăng nhập local | Thao tác đầu tiên |
| --- | --- | --- |
| Ứng viên | [Ứng viên](http://localhost:3000/login) | Tìm “Java”, xem công ty và lưu tin |
| Nhà tuyển dụng | [Nhà tuyển dụng](http://localhost:3000/recruiter/login) | Mở quản lý tin và kiểm tra ba vị trí |
| Quản trị viên | [Quản trị viên](http://localhost:3000/admin/login) | Xem tin thực tập đang chờ duyệt |

## Dữ liệu bàn giao

[Script SQL](scripts/seed/local-demo.sql) tạo **3 tài khoản, 1 hồ sơ ứng viên, 1 công ty đã xác minh, 2 tin công khai và 1 tin chờ duyệt**. Toàn bộ dữ liệu là giả lập. File CV, ảnh, tin nhắn, lịch phỏng vấn và lịch sử thống kê được tạo khi thao tác. Không cần bản sao database của nhóm.

Repository chứa mã nguồn, migration, mẫu cấu hình và tài liệu. Người bàn giao cung cấp riêng các credential thử nghiệm cần thiết theo [danh sách bàn giao](docs/credentials.md). Ghi kèm nhánh hoặc mã commit đã nộp để người nhận lấy đúng phiên bản.

## Cấu trúc hệ thống

| Thành phần | Trách nhiệm |
| --- | --- |
| [frontend](frontend/) | Giao diện Next.js cho ba vai trò. Trình duyệt gọi API cùng nguồn qua `/api` |
| [services](services/) | 12 API nghiệp vụ, hai worker tạo embedding cho CV và tin tuyển dụng |
| [infra](infra/) | Nginx, khởi tạo schema PostgreSQL |
| [docker-compose.yml](docker-compose.yml) | Môi trường local, mạng nội bộ, volume, healthcheck và các tác vụ khởi tạo |
| [scripts](scripts/) | Khởi tạo cấu hình, khóa, dữ liệu và kiểm tra tích hợp |
| [docs](docs/) | Hướng dẫn vận hành, nghiệp vụ, hợp đồng kỹ thuật và biên bản kiểm thử |

PostgreSQL lưu dữ liệu nghiệp vụ theo schema. Redis hỗ trợ phiên, trạng thái trực tuyến và hàng đợi. Kafka truyền sự kiện giữa các service. Elasticsearch phục vụ tìm kiếm, pgvector lưu vector cho gợi ý. Xem [sơ đồ và quyền sở hữu dữ liệu](docs/architecture.md).
