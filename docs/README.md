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

## Phạm vi tài liệu

Các báo cáo trong [reports](reports/) và biên bản có ngày trong tên file ghi nhận trạng thái tại thời điểm kiểm thử. Số lượng bản ghi, đường dẫn trên máy cá nhân và kết quả cũ có thể khác bản clone mới. Khi cài đặt, ưu tiên hướng dẫn local và các file cấu hình tại cùng commit với mã nguồn.
