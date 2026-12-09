"""Retrieve bounded guidance and live facts for the authenticated Candidate."""

from __future__ import annotations

import json
import re
import unicodedata
from dataclasses import dataclass, field
from time import monotonic
from urllib.parse import urlencode, urlsplit
from uuid import UUID

import httpx

from app.chat_guide import search_guides

_CONTEXT_TIMEOUT = 5.0
_MAX_RESPONSE_BYTES = 256 * 1024

_PROFILE_FIELDS = {
    "educations": ("school", "degree", "major", "startDate", "endDate"),
    "experiences": (
        "companyName",
        "position",
        "startDate",
        "endDate",
        "isCurrent",
        "description",
    ),
    "skills": ("name", "level"),
    "certificates": ("name", "issuer", "issuedAt"),
    "projects": ("name", "role", "description"),
}
_LIST_FIELDS = {
    "cvs": ("title", "type", "isDefault", "createdAt", "updatedAt"),
    "applications": ("jobTitle", "status", "appliedAt", "updatedAt"),
    "interviews": (
        "scheduledStart",
        "scheduledEnd",
        "timeZone",
        "mode",
        "status",
        "durationMinutes",
    ),
    "jobs": (
        "title",
        "companyName",
        "location",
        "jobType",
        "experienceYears",
        "salaryMin",
        "salaryMax",
        "currency",
    ),
    "companies": ("name", "industry", "size", "address"),
}
_PUBLIC_SEARCH = re.compile(
    r"^\s*(tìm (?:việc(?: làm)?|công ty)|search (?:jobs|companies))\s+(.{2,120})\s*$",
    re.IGNORECASE,
)
_CV_CONTENT_TERMS = (
    "noi dung cv",
    "nhan xet cv",
    "danh gia cv",
    "cai thien cv cua toi",
    "review my cv",
    "what is in my resume",
)
_PERSONAL_TOPICS = {
    "profile": (
        "ho so cua toi",
        "ho so toi",
        "ho so cua minh",
        "ho so ca nhan",
        "ly lich nghe nghiep",
        "thieu muc",
        "hoan thien ho so",
        "ho so con thieu",
        "ky nang cua toi",
        "kinh nghiem cua toi",
        "hoc van cua toi",
        "chung chi cua toi",
        "du an cua toi",
        "my profile",
        "my skills",
    ),
    "cvs": (
        "cv cua toi",
        "cv toi",
        "cv mac dinh",
        "cv dang dung",
        "danh sach cv",
        "bao nhieu cv",
        "cac cv",
        "my cv",
        "default cv",
        "my resume",
    ),
    "applications": (
        "don ung tuyen",
        "da ung tuyen",
        "da nop",
        "trang thai ho so",
        "ho so da gui",
        "theo doi ung tuyen",
        "my application",
        "my applications",
        "application status",
    ),
    "interviews": (
        "lich phong van",
        "phong van cua toi",
        "phong van sap toi",
        "phong van tiep theo",
        "khi nao phong van",
        "my interview",
        "upcoming interview",
    ),
    "bookmarks": (
        "viec da luu",
        "viec lam da luu",
        "tin da luu",
        "da luu viec",
        "saved jobs",
        "my bookmarks",
    ),
}
_JOB_TERMS = (
    "goi y viec",
    "goi y cong viec",
    "viec lam phu hop",
    "viec phu hop",
    "hop voi cv",
    "hop voi ho so",
    "cong viec phu hop",
    "job recommendations",
    "jobs for me",
    "recommend jobs",
    "matching jobs",
)
_SHORT_FOLLOW_UP = re.compile(
    r"(?:(?:vi sao|tai sao|why)(?: lai vay| vay| the)?|"
    r"(?:the con|vay con|what about)(?: (?:tin|viec) (?:thu )?(?:\d+|hai|ba))?|"
    r"cai nao|which one|cu the hon(?: duoc khong)?|noi ro hon(?: duoc khong)?|"
    r"giai thich them|can you elaborate)"
)


def normalize_question(message: str) -> str:
    folded = unicodedata.normalize("NFKD", message.casefold()).replace("đ", "d")
    plain = "".join(char for char in folded if not unicodedata.combining(char))
    return " " + " ".join(re.findall(r"\w+", plain)) + " "


def _matches(question: str, phrases: tuple[str, ...]) -> bool:
    return any(f" {phrase} " in question for phrase in phrases)


def is_short_follow_up(message: str) -> bool:
    return _SHORT_FOLLOW_UP.fullmatch(normalize_question(message).strip()) is not None


@dataclass(slots=True)
class CandidateContext:
    facts: dict[str, object] = field(default_factory=dict)
    guides: dict[str, str] = field(default_factory=dict)
    unavailable: list[str] = field(default_factory=list)
    wants_jobs: bool = False
    is_product_question: bool = False

    @property
    def sources(self) -> tuple[str, ...]:
        return tuple(dict.fromkeys((*self.facts, *self.guides, *self.unavailable)))

    def prompt(self) -> str:
        return json.dumps(
            {
                "live_data": self.facts,
                "guides": self.guides,
                "unavailable": self.unavailable,
            },
            ensure_ascii=False,
        )


class CandidateContextRetriever:
    def __init__(self, gateway_url: str, *, client: httpx.Client | None = None) -> None:
        parsed = urlsplit(gateway_url)
        if (
            not parsed.hostname
            or parsed.username is not None
            or parsed.password is not None
            or parsed.path not in {"", "/"}
            or parsed.query
            or parsed.fragment
            or (
                parsed.scheme != "https"
                and gateway_url.rstrip("/") != "http://api-gateway"
            )
        ):
            raise ValueError(
                "CHAT_CONTEXT_GATEWAY_URL must be an HTTPS origin "
                "or the local API gateway"
            )
        self._origin = gateway_url.rstrip("/")
        self._client = client or httpx.Client(follow_redirects=False, trust_env=False)
        self._owns_client = client is None

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def retrieve(
        self, user_id: UUID, access_token: str, message: str, previous_message: str = ""
    ) -> CandidateContext:
        lookup_message = message
        if previous_message and is_short_follow_up(message):
            lookup_message = previous_message
        question = normalize_question(lookup_message)
        topics = [
            topic
            for topic, terms in _PERSONAL_TOPICS.items()
            if _matches(question, terms)
        ]
        wants_jobs = _matches(question, _JOB_TERMS)

        if wants_jobs and "profile" not in topics:
            topics.append("profile")
        wants_cv_content = _matches(question, _CV_CONTENT_TERMS)
        if wants_cv_content and "cvs" not in topics:
            topics.append("cvs")
        if _matches(question, ("truoc khi ung tuyen",)):
            if "profile" not in topics:
                topics.append("profile")
            question += " nop ho so "
        guides = search_guides(question)
        context = CandidateContext(
            guides={guide.source: guide.text for guide in guides},
            wants_jobs=wants_jobs,
            is_product_question=_matches(question, ("careerhub",)),
        )
        deadline = monotonic() + _CONTEXT_TIMEOUT
        paths = {
            "profile": f"/profile/{user_id}",
            "cvs": "/profile/cvs",
            "applications": "/applications/my",
            "interviews": "/interviews/my?view=UPCOMING&limit=10",
            "bookmarks": "/applications/bookmarks",
        }
        public_search = _PUBLIC_SEARCH.fullmatch(lookup_message)
        if public_search and not wants_jobs:
            area = normalize_question(public_search.group(1))
            topic = "companies" if _matches(area, ("cong ty", "companies")) else "jobs"
            keyword = public_search.group(2).strip(' "?“”').strip()
            if keyword and normalize_question(keyword) != " lam ":
                paths[topic] = f"/{topic}/search?" + urlencode(
                    {"q": keyword, "limit": 5}
                )
                topics.append(topic)
        for topic in topics:
            try:
                token = None if topic in {"jobs", "companies"} else access_token
                data = self._get(paths[topic], token, deadline)
                projected = _project(topic, data, user_id)
                context.facts[topic] = projected
                if topic == "cvs" and wants_cv_content and isinstance(data, list):
                    projected["online_cv_excerpt"] = self._online_cv_excerpt(
                        data, user_id, access_token, deadline
                    )
            except (httpx.HTTPError, ValueError, KeyError, TypeError):
                context.unavailable.append(topic)
        return context

    def _get(self, path: str, access_token: str | None, deadline: float) -> object:
        remaining = deadline - monotonic()
        if remaining <= 0:
            raise ValueError("context deadline exceeded")
        headers = {
            "Accept": "application/json",
            "Accept-Encoding": "identity",
        }
        if access_token is not None:
            headers["Authorization"] = f"Bearer {access_token}"
        with self._client.stream(
            "GET",
            self._origin + path,
            headers=headers,
            timeout=remaining,
            follow_redirects=False,
        ) as response:
            response.raise_for_status()
            if (
                "application/json"
                not in response.headers.get("Content-Type", "").lower()
            ):
                raise ValueError("unexpected context content type")
            if (
                response.headers.get("Content-Encoding", "identity").lower()
                != "identity"
            ):
                raise ValueError("unexpected content encoding")
            body = bytearray()
            for chunk in response.iter_raw():
                if (
                    monotonic() >= deadline
                    or len(body) + len(chunk) > _MAX_RESPONSE_BYTES
                ):
                    raise ValueError("context response exceeds bounds")
                body.extend(chunk)
        if monotonic() >= deadline:
            raise ValueError("context deadline exceeded")
        data = json.loads(body)
        return data["data"]

    def _online_cv_excerpt(
        self, cvs: list[dict], user_id: UUID, access_token: str, deadline: float
    ) -> dict[str, object] | None:
        selected = next(
            (cv for cv in cvs if isinstance(cv, dict) and cv.get("isDefault") is True),
            None,
        )
        if selected is None and len(cvs) == 1:
            selected = cvs[0]
        if selected is None or selected.get("type") != "ONLINE":
            return None
        identifier = selected.get("id")
        if not isinstance(identifier, str):
            raise ValueError("invalid CV identifier")
        cv_id = UUID(identifier)
        data = self._get(f"/profile/cvs/{cv_id}/builder", access_token, deadline)
        if not isinstance(data, dict) or data.get("userId") != str(user_id):
            raise ValueError("CV subject mismatch")
        content = data.get("contentJson")
        if not isinstance(content, dict):
            raise ValueError("invalid online CV")
        excerpt = _select(content, ("headline", "summary"))
        sections = content.get("sections")
        if isinstance(sections, list):
            excerpt["sections"] = [
                _select(section, ("title", "text"))
                for section in sections[:8]
                if isinstance(section, dict)
                and isinstance(section.get("title"), str)
                and not _matches(
                    normalize_question(section["title"]),
                    ("lien he", "contact", "thong tin ca nhan"),
                )
            ]
        return excerpt


def _select(row: dict, fields: tuple[str, ...]) -> dict[str, object]:
    selected: dict[str, object] = {}
    for key in fields:
        value = row.get(key)
        if isinstance(value, str):
            selected[key] = "".join(
                char for char in value[:240] if char.isprintable()
            ).strip()
        elif value is None or type(value) in {int, bool}:
            if key in row:
                selected[key] = value
    return selected


def _project(topic: str, data: object, user_id: UUID) -> dict[str, object]:
    if topic == "profile":
        if not isinstance(data, dict) or data.get("userId") != str(user_id):
            raise ValueError("profile subject mismatch")
        result = _select(data, ("headline", "summary", "completionPercent"))
        missing = data.get("missingSections")
        if isinstance(missing, list):
            result["missingSections"] = [
                value[:50] for value in missing[:20] if isinstance(value, str)
            ]
        for name, fields in _PROFILE_FIELDS.items():
            rows = data.get(name)
            if isinstance(rows, list):
                limit = 24 if name == "skills" else 6
                result[name] = [
                    _select(row, fields)
                    for row in rows[:limit]
                    if isinstance(row, dict)
                ]
        return result

    if topic in {"interviews", "jobs"}:
        rows = data["items"]
    else:
        rows = data
    if not isinstance(rows, list) or any(
        not isinstance(row, dict) for row in rows[:10]
    ):
        raise ValueError("invalid candidate list")
    if topic == "bookmarks":
        items = [
            _select(
                row["job"], ("title", "location", "status", "acceptingApplications")
            )
            for row in rows[:10]
            if isinstance(row.get("job"), dict)
        ]
    else:
        items = [_select(row, _LIST_FIELDS[topic]) for row in rows[:10]]
    return {
        "items": items,
        "has_more": len(rows) > 10
        or (isinstance(data, dict) and bool(data.get("nextCursor")))
        or (topic in {"jobs", "companies"} and len(rows) == 5),
    }
