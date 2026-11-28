"""Curated instructions for the Candidate portal, indexed by question phrases."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Guide:
    source: str
    terms: tuple[str, ...]
    text: str


GUIDES = (
    Guide(
        "profile",
        ("ho so ca nhan", "hoan thien ho so", "thieu muc", "cap nhat ho so", "profile"),
        "Mở Hồ sơ cá nhân để xem mức độ hoàn thiện và các mục còn thiếu. "
        "Có thể cập nhật thông tin cá nhân, giới thiệu, học vấn, kinh nghiệm, "
        "kỹ năng, chứng chỉ và dự án tại đây.",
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
        "Mở Quản lý CV để tải tệp PDF tối đa 5 MB hoặc tạo CV trực tuyến. "
        "Tài khoản có thể lưu tối đa 5 CV hoạt động. "
        "Dùng thao tác Đặt mặc định trên CV muốn ưu tiên.",
    ),
    Guide(
        "applications",
        ("nop ho so", "ung tuyen", "rut ho so", "thu hoi cv", "apply", "application"),
        "Mở chi tiết tin và chọn Ứng tuyển. Chọn CV muốn gửi và xác nhận nộp hồ sơ. "
        "Theo dõi trạng thái hồ sơ ở Đơn ứng tuyển. "
        "CareerHub không hỗ trợ rút hồ sơ sau khi đã gửi.",
    ),
    Guide(
        "interviews",
        ("xac nhan lich", "doi lich", "phong van", "interview"),
        "Mở Lịch phỏng vấn để xem lịch nhà tuyển dụng gửi. "
        "Lịch chờ xác nhận cần được ứng viên xác nhận. "
        "Nếu nhà tuyển dụng thay đổi thời gian, hãy kiểm tra và xác nhận lịch mới. "
        "Trang chi tiết lịch ghi thời gian, hình thức và điểm hẹn "
        "hoặc thao tác vào phòng phù hợp.",
    ),
    Guide(
        "bookmarks",
        ("viec da luu", "luu tin", "luu viec", "bookmark", "saved jobs"),
        "Dùng biểu tượng trái tim trên tin tuyển dụng để lưu hoặc bỏ lưu. "
        "Mở Việc làm đã lưu để xem lại danh sách.",
    ),
    Guide(
        "jobs",
        ("tim viec", "bo loc", "tim kiem", "muc luong", "job search"),
        "Mở Tìm việc để tìm theo từ khóa và địa điểm. Sau khi tìm kiếm, "
        "có thể dùng bộ lọc nâng cao cho hình thức làm việc, kinh nghiệm và mức lương. "
        "Bấm vào một tin để mở trang chi tiết.",
    ),
    Guide(
        "companies",
        ("cong ty", "doanh nghiep", "company", "companies"),
        "Mở Công ty để xem các công ty đã xác minh. "
        "Trang chi tiết công ty có thông tin giới thiệu và các tin đang tuyển.",
    ),
    Guide(
        "recommendations",
        ("goi y viec", "viec phu hop", "phu hop voi cv", "recommend"),
        "Mở Gợi ý việc làm để xem các tin phù hợp và chọn CV muốn dùng trên trang đó. "
        "Khi hỏi trực tiếp chatbot về gợi ý, hệ thống ưu tiên CV mặc định của bạn.",
    ),
)


def search_guides(question: str) -> tuple[Guide, ...]:
    """Retrieve up to three passages by their indexed Vietnamese/English phrases."""
    ranked = (
        (
            sum(len(term.split()) for term in guide.terms if f" {term} " in question),
            guide,
        )
        for guide in GUIDES
    )
    matches = sorted(ranked, key=lambda match: match[0], reverse=True)
    return tuple(guide for score, guide in matches[:3] if score)
