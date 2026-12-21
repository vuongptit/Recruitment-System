# Nguồn avatar trong Chat — 09/12/2026

## Kết luận từ code và response được cung cấp

Ảnh công ty và ảnh người đọc là hai danh tính khác nhau. Response Chat không dùng cùng một nguồn cho `counterpart.avatar_url` và `read_states[].avatar_url`.

| Thành phần | Nguồn hiện tại | Ý nghĩa |
| --- | --- | --- |
| `counterpart`, kind COMPANY | Company Service → membership của user → `companies.logo_url` | Logo công ty mà nhà tuyển dụng đại diện |
| `counterpart`, kind CANDIDATE | Profile Service → `profiles.avatar_url` | Ảnh cá nhân ứng viên |
| `read_states[].avatar_url` | Chỉ Profile Service → `profiles.avatar_url` | Ảnh cá nhân người đã đọc |

Trong response mẫu, `xyz` vẫn có `company_id` và tên: resolver đã nhận được bản ghi công ty, nhưng URL logo mà nó nhận là rỗng/null. Công ty Bình Minh Foods có URL logo nên trường xuất hiện. Go khai báo `json:"avatar_url,omitempty"`: chuỗi rỗng bị bỏ khỏi JSON, không trả `avatar_url: null`.

Hai nhà tuyển dụng không có cả tên lẫn avatar trong read_states. Resolver chỉ tra Profile Service cho nhánh này; ảnh cá nhân nhà tuyển dụng lại do Auth Service quản lý. Vì vậy việc thiếu avatar ở đây **không chứng minh nhà tuyển dụng chưa tải ảnh lên**. Đây là khoảng thiếu trong việc tổng hợp danh tính phía backend, không phải frontend tự làm mất URL.

Nguồn kiểm chứng:

- [Chat resolver](../services/chat-service/internal/service/conversation_identity.go): `Enrich` gọi song song Company và Profile; nhánh ReadStates chỉ dùng kết quả Profile.
- [Go model](../services/chat-service/internal/model/chat.go): các trường URL dùng omitempty.
- [Company lookup](../services/company-service/src/company/company-chat-identity.service.ts): lấy trực tiếp logoUrl qua membership.
- [Profile lookup](../services/profile-service/src/profile/chat-identity.service.ts): lấy fullName/avatarUrl từ hồ sơ.
- [Recruiter profile](../services/auth-service/src/main/java/com/recruitment/auth/model/AuthUser.java): recruiter_avatar_url do Auth quản lý.

## Có bao nhiêu nơi lưu ảnh?

Có **3 nguồn ảnh đại diện cá nhân và 1 nguồn logo công ty** chuyên biệt:

| Service | Bảng và cột | Người/chủ thể sử dụng |
| --- | --- | --- |
| Profile | `profiles.avatar_url`, kèm avatar_file_id/avatar_media_reference_id | Ứng viên |
| Auth | `auth.users.recruiter_avatar_url` | Nhà tuyển dụng |
| Admin | `admin.admin_profiles.avatar_url` | Quản trị viên |
| Company | `companies.logo_url`, kèm logo_file_id/logo_media_reference_id | Công ty |

Media Service còn lưu `file_meta.canonical_url` cho tệp đã tải lên. Đây là kho metadata tệp chung, không phải nguồn hồ sơ cá nhân thứ tư. Các logo nền tảng, banner và URL trong nội dung CV không thuộc phép đếm này.

Trong API Chat có ba vị trí trường ảnh: `Conversation.avatar_url` (legacy), `counterpart.avatar_url`, `read_states[].avatar_url`. Các trường này là dữ liệu response; migration của conversations/conversation_members không có cột lưu URL ảnh. Counterpart và ảnh read state được bổ sung lúc đọc dữ liệu, không phải ba bản avatar lưu độc lập trong Chat DB.

## Giới hạn xác minh và hướng xử lý backend

Chưa truy vấn DB production hay sửa dữ liệu trong đợt này. Kết luận logo xyz rỗng là kết luận về dữ liệu Company lookup trả cho Chat ở thời điểm response mẫu, chưa khẳng định trạng thái cột DB hiện tại. Để đối soát, đọc đúng `companies.logo_url`, `logo_file_id`, `logo_media_reference_id` theo company_id trong response và trường recruiter_avatar_url theo user_id của nhà tuyển dụng; không dựa vào ảnh Header để suy luận logo công ty.

Nếu sửa backend sau audit, cần bổ sung nguồn danh tính cá nhân nhà tuyển dụng từ Auth qua API nội bộ có kiểm tra service key, rồi map theo user_id vào read_states. Giữ nguyên quy tắc counterpart COMPANY sử dụng logo công ty. Không dùng logo công ty thay cho ảnh cá nhân của người đã đọc; không tự sao chép URL giữa bốn nguồn dữ liệu.

Đợt này chỉ kiểm toán backend; không đổi schema, endpoint nội bộ hay dữ liệu avatar.
