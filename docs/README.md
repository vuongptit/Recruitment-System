# Tài liệu CareerHub

[Trang dự án](../README.md) · [Mã nguồn dịch vụ](../services/) · [Docker Compose local](../docker-compose.yml)

## Dành cho người nhận dự án

| Việc cần làm | Tài liệu | Kết quả cần đạt |
| --- | --- | --- |
| Chuẩn bị cấu hình | [Biến môi trường và credential](credentials.md) | Nhận đủ cấu hình local, xác định các tính năng có thể thử |
| Khởi chạy | [Docker local](localhost-real-services.md) | Frontend và gateway phản hồi, migration kết thúc thành công |
| Kiểm tra nghiệp vụ | [Bộ dữ liệu mẫu](recruiter-demo-data.md) | Đăng nhập ba vai trò, tìm và duyệt tin |
| Kiểm tra tải tệp | [Cloudinary](cloudinary-local-setup.md) | Kiểm tra preset trước khi tải CV, ảnh hoặc tệp đính kèm |

## Dành cho người phát triển

- [Kiến trúc và sự kiện](architecture.md) mô tả quyền sở hữu dữ liệu, API và các topic Kafka.
- [Điều hướng frontend](frontend-routing.md) phân biệt URL trang và URL API.
- [Quy trình ứng tuyển](application-pipeline.md) mô tả các bước xử lý hồ sơ.
- [Trang quản trị](admin-ui.md), [tìm kiếm theo địa điểm](location-search.md) và [tải tệp](media-upload-performance.md) giải thích từng khu vực.
- [Bộ yêu cầu Postman](postman/person1.postman_collection.json) dùng để tham khảo khi kiểm thử API. Chọn đúng môi trường local trước khi gửi yêu cầu có thể thay đổi dữ liệu.
- [Xác thực, hồ sơ, lưu trữ và quản trị](person1-implementation.md) tóm tắt các quy tắc liên dịch vụ.
- [Phỏng vấn](interview-workflow-review.md) mô tả cách đặt lịch và xác nhận.

## Tài liệu lưu trữ

[Báo cáo sơ bộ](reports/recruitment-preliminary-2026-10-23/) phản ánh tiến độ tháng 10/2026. Khi cài đặt, hãy dùng hướng dẫn và cấu hình ở cùng commit với mã nguồn.
