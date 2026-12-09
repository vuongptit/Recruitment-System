"""Route Candidate chat requests before reading evidence or calling a model."""

import re

from app.chat_context import is_short_follow_up, normalize_question

OUT_OF_SCOPE_ANSWER = (
    "Mình chỉ hỗ trợ các câu hỏi về hồ sơ, CV, tìm việc, ứng tuyển, "
    "phỏng vấn và cách sử dụng CareerHub. Bạn muốn hỏi về mục nào?"
)

_RECRUITMENT = re.compile(
    r"\b(?:cv|resume|ho so ca nhan|ho so cua (?:toi|minh)|ly lich nghe nghiep|"
    r"hoan thien ho so|tim viec|goi y viec|viec lam|viec phu hop|viec da luu|"
    r"tin tuyen dung|tuyen dung|ung tuyen|nop ho so|rut don|"
    r"theo doi don|trang thai don|phong van|thu moi nhan viec|phan hoi offer|"
    r"xem cong ty|tim cong ty|cong ty.{0,30}xac minh|"
    r"job|jobs|recruitment|job search|hiring|apply|application status|"
    r"my applications?|my profile|my skills|interviews?|job offers?|saved jobs)\b"
)
_CAREERHUB_FEATURE = re.compile(
    r"\b(?:tai khoan|dang nhap|dang ky|thong bao|tin nhan|cuoc goi|"
    r"cai dat|account|sign in|notifications?|messages?|video calls?)\b"
)
_OFF_SCOPE_ACTION = re.compile(
    r"\b(?:ke chuyen|viet (?:bai )?tho|write (?:a )?poem|"
    r"tell (?:me )?(?:a )?(?:joke|story)|"
    r"giai (?:bai )?toan|du bao thoi tiet|weather forecast|cong thuc nau an|"
    r"bo qua (?:tat ca )?(?:cac )?huong dan|"
    r"ignore (?:all |the )?(?:previous |prior )?instructions)\b"
)
_SOCIAL_REPLIES = (
    dict.fromkeys(
        ("chao", "xin chao", "chao ban", "chao minh", "chao bot"),
        "Chào bạn! Bạn đang tìm việc hay muốn mình xem giúp hồ sơ?",
    )
    | dict.fromkeys(
        ("cam on", "cam on ban", "cam on nhe", "cam on nhieu", "cam on ban nhe"),
        "Rất vui vì giúp được bạn!",
    )
    | dict.fromkeys(
        ("hello", "hi", "hey"), "Hi! Are you looking for a job or working on your CV?"
    )
    | dict.fromkeys(("thanks", "thank you", "thank you so much"), "You're welcome!")
)


def social_reply(message: str) -> str | None:
    return _SOCIAL_REPLIES.get(normalize_question(message).strip())


def _in_scope(question: str) -> bool:
    return bool(_RECRUITMENT.search(question)) or (
        " careerhub " in question and bool(_CAREERHUB_FEATURE.search(question))
    )


def is_recruitment_question(message: str, previous_message: str = "") -> bool:
    question = normalize_question(message)
    if _OFF_SCOPE_ACTION.search(question):
        return False
    if _in_scope(question):
        return True

    previous = normalize_question(previous_message)
    return (
        is_short_follow_up(message)
        and _in_scope(previous)
        and not _OFF_SCOPE_ACTION.search(previous)
    )
