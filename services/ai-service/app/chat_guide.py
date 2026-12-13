"""Curated CareerHub business knowledge & guides across Candidate, Recruiter, and Admin roles."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Guide:
    source: str
    terms: tuple[str, ...]
    text: str
    roles: tuple[str, ...] = ("CANDIDATE", "RECRUITER", "ADMIN")


GUIDES: tuple[Guide, ...] = (
    Guide(
        "platform",
        (
            "careerhub",
            "trang web nay la gi",
            "trang nay la gi",
            "he thong nay la gi",
            "website nay la gi",
            "web nay la gi",
            "nen tang nay",
            "gioi thieu",
            "chuc nang chinh",
            "co nhung vai tro nao",
            "what is careerhub",
            "what is this site",
            "what is this platform",
        ),
        "CareerHub là nền tảng tuyển dụng trực tuyến kết nối Ứng viên (Candidate), Nhà tuyển dụng (Recruiter) và Quản trị viên (Admin). "
        "Hệ thống hỗ trợ tìm kiếm việc làm bằng Elasticsearch kết hợp gợi ý việc làm & ứng viên bằng AI (pgvector), quản lý hồ sơ/CV, "
        "theo dõi quy trình ứng tuyển (APPLIED → REVIEWING → INTERVIEW → OFFER → HIRED), nhắn tin thời gian thực, gọi video và phòng phỏng vấn trực tuyến (LiveKit).",
        roles=("CANDIDATE", "RECRUITER", "ADMIN"),
    ),
    Guide(
        "profile",
        (
            "ho so ca nhan",
            "hoan thien ho so",
            "thieu muc",
            "cap nhat ho so",
            "tim kiem ho so",
            "recruiter discovery",
            "job preferences",
            "uu tien viec lam",
            "profile",
        ),
        "Mở Hồ sơ cá nhân để xem mức độ hoàn thiện và các mục còn thiếu. "
        "Ứng viên có thể cập nhật thông tin cá nhân, giới thiệu, học vấn, kinh nghiệm, kỹ năng, chứng chỉ, dự án, "
        "cài đặt ưu tiên việc làm (Job Preferences) và bật/tắt chế độ cho phép nhà tuyển dụng tìm kiếm hồ sơ (Recruiter Discovery).",
        roles=("CANDIDATE",),
    ),
    Guide(
        "cvs",
        (
            "cv mac dinh",
            "quan ly cv",
            "tai cv",
            "tao cv",
            "cv truc tuyen",
            "cv pdf",
            "default cv",
            "upload cv",
        ),
        "Mở Quản lý CV để tải tệp PDF tối đa 5 MB hoặc tạo CV trực tuyến bằng CV Builder. "
        "Tài khoản ứng viên có thể lưu tối đa 5 CV hoạt động. "
        "Dùng thao tác Đặt mặc định trên CV muốn ưu tiên để AI chấm độ phù hợp việc làm.",
        roles=("CANDIDATE",),
    ),
    Guide(
        "applications",
        (
            "nop ho so",
            "ung tuyen",
            "rut ho so",
            "thu hoi cv",
            "offer",
            "thu moi nhan viec",
            "apply",
            "application",
        ),
        "Ứng viên mở chi tiết tin tuyển dụng và chọn Ứng tuyển, sau đó chọn CV muốn gửi để nộp hồ sơ. "
        "Theo dõi trạng thái hồ sơ (APPLIED, REVIEWING, INTERVIEW, OFFER, HIRED, REJECTED) ở mục Đơn ứng tuyển và phản hồi thư mời nhận việc (Offer) khi nhận được. "
        "CareerHub không hỗ trợ rút hồ sơ sau khi đã gửi.",
        roles=("CANDIDATE",),
    ),
    Guide(
        "interviews",
        (
            "xac nhan lich",
            "doi lich",
            "phong van",
            "phong phong van",
            "video call",
            "goi video",
            "interview",
        ),
        "Mở Lịch phỏng vấn để xem và xác nhận lịch nhà tuyển dụng gửi. "
        "Nếu nhà tuyển dụng dời lịch, ứng viên cần kiểm tra và xác nhận lại lịch mới (chỉ nhà tuyển dụng mới có quyền dời lịch). "
        "Phòng phỏng vấn video trực tuyến mở từ trước giờ hẹn 15 phút đến sau giờ kết thúc dự kiến 60 phút.",
        roles=("CANDIDATE",),
    ),
    Guide(
        "bookmarks",
        ("viec da luu", "luu tin", "luu viec", "bookmark", "saved jobs"),
        "Dùng biểu tượng trái tim trên tin tuyển dụng để lưu hoặc bỏ lưu. "
        "Mở Việc làm đã lưu để xem lại danh sách các tin đã đánh dấu.",
        roles=("CANDIDATE",),
    ),
    Guide(
        "jobs",
        ("tim viec", "bo loc", "tim kiem", "muc luong", "job search"),
        "Mở mục Tìm việc để tìm kiếm tin tuyển dụng đang mở theo từ khóa, địa điểm, hình thức làm việc (Toàn thời gian, Bán thời gian, Remote, Thực tập), kinh nghiệm và mức lương. "
        "Bấm vào từng tin để xem chi tiết yêu cầu, quyền lợi và hạn nộp.",
        roles=("CANDIDATE", "RECRUITER", "ADMIN"),
    ),
    Guide(
        "companies",
        ("cong ty", "doanh nghiep", "xac minh cong ty", "company", "companies"),
        "Mở mục Công ty để xem các doanh nghiệp đã xác minh trên CareerHub, thông tin giới thiệu và các vị trí đang tuyển.",
        roles=("CANDIDATE", "RECRUITER", "ADMIN"),
    ),
    Guide(
        "recommendations",
        ("goi y viec", "viec phu hop", "phu hop voi cv", "recommend"),
        "Mở Gợi ý việc làm để xem các tin tuyển dụng được xếp hạng lai dựa trên vector CV mặc định, kỹ năng và vị trí trong hồ sơ. "
        "Khi hỏi chatbot kèm từ khóa cụ thể (ví dụ 'tìm việc odoo phù hợp với tôi'), hệ thống sẽ tìm việc theo từ khóa đó rồi đối chiếu độ khớp với hồ sơ/CV của bạn.",
        roles=("CANDIDATE",),
    ),
    Guide(
        "recruiter_workflow",
        (
            "dang tin",
            "tao tin",
            "tin tuyen dung",
            "xac minh doanh nghiep",
            "ho so cong ty",
            "goi y ung vien",
            "tim ung vien",
            "duyet don",
            "dat lich phong van",
            "doi lich",
            "gui offer",
            "nha tuyen dung",
            "recruiter",
        ),
        "Với Nhà tuyển dụng (Recruiter): cần tạo hồ sơ công ty và được Quản trị viên xác minh (VERIFIED) trước khi tin tuyển dụng hiển thị công khai. "
        "Nhà tuyển dụng có thể đăng & quản lý tin tuyển dụng (DRAFT, PENDING_APPROVAL, PUBLISHED, CLOSED, EXPIRED), xem Gợi ý ứng viên AI theo từng tin đăng, "
        "duyệt quy trình đơn ứng tuyển (APPLIED → REVIEWING → INTERVIEW → OFFER → HIRED/REJECTED), đặt lịch hoặc dời lịch phỏng vấn, gửi thư mời nhận việc (Offer), nhắn tin và gọi video trực tiếp với ứng viên.",
        roles=("RECRUITER", "ADMIN"),
    ),
    Guide(
        "admin_workflow",
        (
            "quan tri",
            "kiem duyet",
            "tam ngung",
            "khoa tai khoan",
            "bao cao vi pham",
            "xuat bao cao",
            "thong ke",
            "cau hinh",
            "csv",
            "xlsx",
            "admin",
        ),
        "Với Quản trị viên (Admin): có thể xem tổng quan thống kê hệ thống và xuất báo cáo CSV/XLSX theo khoảng thời gian, "
        "quản lý và khóa/mở khóa tài khoản người dùng, xét duyệt xác minh hoặc tạm ngưng công ty, kiểm duyệt/tạm ngưng tin tuyển dụng vi phạm, "
        "xử lý báo cáo vi phạm (Reports) và cập nhật cấu hình chung của website (Site Settings).",
        roles=("ADMIN",),
    ),
    Guide(
        "messages_and_reports",
        ("nhan tin", "chat", "tin nhan", "bao cao", "vi pham", "report", "messages"),
        "CareerHub tích hợp hệ thống Nhắn tin thời gian thực (hỗ trợ đính kèm tệp và gọi video trực tiếp) giữa Ứng viên và Nhà tuyển dụng. "
        "Người dùng có thể gửi Báo cáo vi phạm đối với tin tuyển dụng hoặc tài khoản không phù hợp để Quản trị viên xem xét xử lý.",
        roles=("CANDIDATE", "RECRUITER", "ADMIN"),
    ),
)


def search_guides(question: str, *, role: str = "CANDIDATE") -> tuple[Guide, ...]:
    """Retrieve up to three passages by Vietnamese/English phrases scoped to the caller role."""
    normalized_role = role.upper()
    ranked = (
        (
            sum(len(term.split()) for term in guide.terms if f" {term} " in question),
            guide,
        )
        for guide in GUIDES
        if normalized_role in guide.roles
    )
    matches = sorted(ranked, key=lambda match: match[0], reverse=True)
    return tuple(guide for score, guide in matches[:3] if score)
