"""Retrieve bounded guidance and live facts for the authenticated Candidate."""

from __future__ import annotations

import json
import re
import unicodedata
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from time import monotonic
from urllib.parse import urlencode, urlsplit
from uuid import UUID

import httpx

from app.chat_guide import search_guides
from app.chat_recommendation import JobRecommendationCard
from app.chat_tools import SearchJobsToolCall
from app.job_events import JobType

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
_FOLLOW_UP = (
    "vi sao",
    "tai sao",
    "the con",
    "vay con",
    "cai nao",
    "tin thu",
    "viec thu",
    "why",
    "what about",
)


def normalize_question(message: str) -> str:
    folded = unicodedata.normalize("NFKD", message.casefold()).replace("đ", "d")
    plain = "".join(char for char in folded if not unicodedata.combining(char))
    return " " + " ".join(re.findall(r"\w+", plain)) + " "


def _matches(question: str, phrases: tuple[str, ...]) -> bool:
    return any(f" {phrase} " in question for phrase in phrases)


_BROAD_QUERY_EXPANSIONS: dict[str, tuple[str, ...]] = {
    "it": ("developer", "engineer", "backend", "frontend", "devops", "software"),
    "cntt": ("developer", "engineer", "backend", "frontend", "devops", "software"),
    "cong nghe thong tin": ("developer", "engineer", "backend", "frontend", "software"),
    "lap trinh": ("developer", "engineer", "backend", "frontend", "fullstack"),
    "lap trinh vien": ("developer", "engineer", "backend", "frontend", "fullstack"),
    "javascript": ("typescript", "react", "frontend", "node"),
    "js": ("javascript", "typescript", "react", "frontend"),
    "ts": ("typescript", "javascript", "react", "frontend"),
    "ai": ("machine learning", "data", "python", "ai engineer"),
}


def _matches_explicit_salary(
    card: JobRecommendationCard,
    salary_min: int | None,
    salary_max: int | None,
) -> bool:
    """Exclude negotiable jobs and non-overlapping ranges when the user specifies a salary filter."""
    if salary_min is None and salary_max is None:
        return True
    if card.is_negotiable:
        return False
    from decimal import Decimal, InvalidOperation

    try:
        card_min = Decimal(card.salary_min) if card.salary_min is not None else None
        card_max = Decimal(card.salary_max) if card.salary_max is not None else None
    except InvalidOperation:
        return False
    if card_min is None and card_max is None:
        return False
    if salary_min is not None:
        upper = card_max if card_max is not None else card_min
        if upper is None or upper < Decimal(salary_min):
            return False
    if salary_max is not None:
        lower = card_min if card_min is not None else card_max
        if lower is None or lower > Decimal(salary_max):
            return False
    return True


def _build_related_queries(call: SearchJobsToolCall) -> tuple[str, ...]:
    candidates: list[str] = list(call.related_queries)
    if call.query:
        folded = normalize_question(call.query).strip()
        candidates.extend(_BROAD_QUERY_EXPANSIONS.get(folded, ()))
    primary_folded = normalize_question(call.query).strip() if call.query else ""
    result: list[str] = []
    seen: set[str] = {primary_folded} if primary_folded else set()
    for item in candidates:
        key = normalize_question(item).strip()
        if key and key not in seen:
            seen.add(key)
            result.append(item)
    return tuple(result[:5])


def _compose_applied_query(
    primary: str | None,
    *,
    strict_matched: bool,
    used_related: Sequence[str],
    max_length: int = 200,
) -> str | None:
    if not used_related:
        return primary
    candidates: list[str] = []
    if primary and strict_matched:
        candidates.append(primary)
    candidates.extend(used_related)
    selected: list[str] = []
    seen: set[str] = set()
    total_len = 0
    for raw in candidates:
        term = raw.strip()
        key = term.casefold()
        if not term or key in seen:
            continue
        sep = 2 if selected else 0
        if total_len + sep + len(term) > max_length:
            break
        seen.add(key)
        selected.append(term)
        total_len += sep + len(term)
    return ", ".join(selected) if selected else primary


@dataclass(frozen=True, slots=True)
class JobSearchSnapshot:
    cards: tuple[JobRecommendationCard, ...]
    source: str | None = None
    total: int = 0
    relaxed: bool = False
    applied_query: str | None = None
    applied_location: str | None = None
    applied_salary_min: int | None = None
    applied_salary_max: int | None = None
    applied_job_type: str | None = None
    used_related_queries: tuple[str, ...] = ()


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
                and gateway_url.rstrip("/")
                not in {"http://api-gateway", "http://api-gateway:8080"}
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
        self,
        user_id: UUID,
        access_token: str,
        message: str,
        previous_message: str = "",
        *,
        role: str = "CANDIDATE",
    ) -> CandidateContext:
        question = normalize_question(message)
        normalized_role = role.upper()
        topics: list[str] = []
        wants_jobs = False
        if normalized_role == "CANDIDATE":
            topics = [
                topic
                for topic, terms in _PERSONAL_TOPICS.items()
                if _matches(question, terms)
            ]
            wants_jobs = _matches(question, _JOB_TERMS)
            if not topics and not wants_jobs and _matches(question, _FOLLOW_UP):
                previous = normalize_question(previous_message)
                topics = [
                    topic
                    for topic, terms in _PERSONAL_TOPICS.items()
                    if _matches(previous, terms)
                ]
                wants_jobs = _matches(previous, _JOB_TERMS)
                if topics or wants_jobs:
                    question += previous

            if wants_jobs and "profile" not in topics:
                topics.append("profile")
            wants_cv_content = _matches(question, _CV_CONTENT_TERMS)
            if wants_cv_content and "cvs" not in topics:
                topics.append("cvs")
            if _matches(question, ("truoc khi ung tuyen",)):
                if "profile" not in topics:
                    topics.append("profile")
                question += " nop ho so "
        else:
            wants_cv_content = False

        guides = search_guides(question, role=normalized_role)
        context = CandidateContext(
            guides={guide.source: guide.text for guide in guides},
            wants_jobs=wants_jobs,
            is_product_question=_matches(
                question,
                (
                    "careerhub",
                    "trang web nay la gi",
                    "trang nay la gi",
                    "he thong nay la gi",
                ),
            ),
        )
        deadline = monotonic() + _CONTEXT_TIMEOUT
        paths = {
            "profile": f"/profile/{user_id}",
            "cvs": "/profile/cvs",
            "applications": "/applications/my",
            "interviews": "/interviews/my?view=UPCOMING&limit=10",
            "bookmarks": "/applications/bookmarks",
        }
        public_search = _PUBLIC_SEARCH.fullmatch(message)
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

    def search_jobs_for_chat(
        self,
        call: SearchJobsToolCall,
        *,
        limit: int = 5,
    ) -> JobSearchSnapshot:
        """Read-only Elasticsearch job search with strict salary filtering and related-skill expansion."""
        deadline = monotonic() + _CONTEXT_TIMEOUT
        has_salary_filter = call.salary_min is not None or call.salary_max is not None
        fetch_limit = min(25, max(limit * 4, 15)) if has_salary_filter else limit

        def _base_filters(*, include_extra: bool = True, include_location: bool = True) -> dict[str, object]:
            params: dict[str, object] = {"limit": fetch_limit}
            if include_location and call.location:
                params["location"] = call.location
            if call.salary_min is not None:
                params["salaryMin"] = call.salary_min
            if call.salary_max is not None:
                params["salaryMax"] = call.salary_max
            if include_extra:
                if call.skills:
                    params["skills"] = list(call.skills)
                if call.job_type is not None:
                    params["jobType"] = call.job_type.value
                if call.experience_years is not None:
                    params["experienceYears"] = call.experience_years
            return params

        def _fetch(params: dict[str, object]) -> tuple[list[JobRecommendationCard], int, str | None]:
            query_string = urlencode(params, doseq=True)
            data = self._get(f"/jobs/search?{query_string}", None, deadline)
            if not isinstance(data, dict):
                raise ValueError("invalid job search payload")
            raw_items = data.get("items")
            if not isinstance(raw_items, list):
                raise ValueError("invalid job search items")
            source = data.get("source")
            src = source if isinstance(source, str) else None
            total = data.get("total")
            total_int = total if isinstance(total, int) else len(raw_items)
            parsed = _parse_job_search_cards(raw_items)
            if has_salary_filter:
                filtered = [
                    card
                    for card in parsed
                    if _matches_explicit_salary(card, call.salary_min, call.salary_max)
                ]
                # If raw_items already returned all items (< fetch_limit), use exact filtered count.
                if len(raw_items) < fetch_limit:
                    total_int = len(filtered)
                elif len(parsed) > 0 and len(filtered) < len(parsed):
                    ratio = len(filtered) / len(parsed)
                    total_int = max(len(filtered), round(total_int * ratio))
                return filtered, total_int, src
            return list(parsed), total_int, src

        last_source: str | None = None
        collected: list[JobRecommendationCard] = []
        seen_ids: set[str] = set()
        used_related: list[str] = []
        exact_total = 0

        # 1. Primary strict search
        strict_params = _base_filters(include_extra=True, include_location=True)
        if call.query:
            strict_params["q"] = call.query
        strict_cards, exact_total, last_source = _fetch(strict_params)
        for card in strict_cards:
            if card.job_id not in seen_ids:
                seen_ids.add(card.job_id)
                collected.append(card)

        # 2. Related-keyword expansion (keeps hard filters like salary/location/jobType intact)
        related_queries = _build_related_queries(call)
        if len(collected) < limit and related_queries and monotonic() < deadline:
            def _fetch_related(
                related: str,
            ) -> tuple[str, list[JobRecommendationCard], int, str | None] | None:
                if monotonic() >= deadline:
                    return None
                rel_params = _base_filters(include_extra=False, include_location=True)
                if call.job_type is not None:
                    rel_params["jobType"] = call.job_type.value
                rel_params["q"] = related
                try:
                    rel_cards, rel_total, src = _fetch(rel_params)
                    return related, rel_cards, rel_total, src
                except (httpx.HTTPError, ValueError):
                    return None

            if len(related_queries) == 1:
                related_results = [_fetch_related(related_queries[0])]
            else:
                with ThreadPoolExecutor(
                    max_workers=min(len(related_queries), 5)
                ) as pool:
                    related_results = list(pool.map(_fetch_related, related_queries))

            for entry in related_results:
                if len(collected) >= limit:
                    break
                if entry is None:
                    continue
                related, rel_cards, rel_total, src = entry
                if src:
                    last_source = src
                added_here = 0
                for card in rel_cards:
                    if card.job_id not in seen_ids:
                        seen_ids.add(card.job_id)
                        collected.append(card)
                        added_here += 1
                if added_here > 0:
                    used_related.append(related)
                    exact_total = max(exact_total, len(collected), rel_total)

        if collected:
            applied_q = _compose_applied_query(
                call.query,
                strict_matched=bool(strict_cards),
                used_related=used_related,
            )
            final_total = max(exact_total, len(collected))
            # When expanded across multiple keywords, query the true union total
            # using the exact multi-keyword query the search page will execute.
            if (
                used_related
                and applied_q
                and applied_q != (call.query or "").strip()
                and monotonic() < deadline
            ):
                union_params = _base_filters(include_extra=False, include_location=True)
                if call.job_type is not None:
                    union_params["jobType"] = call.job_type.value
                if not has_salary_filter:
                    union_params["limit"] = 1
                union_params["q"] = applied_q
                try:
                    _, union_total, union_src = _fetch(union_params)
                    if union_src:
                        last_source = union_src
                    if union_total > 0:
                        final_total = max(union_total, len(collected))
                except (httpx.HTTPError, ValueError):
                    pass
            return JobSearchSnapshot(
                cards=tuple(collected[:limit]),
                source=last_source,
                total=final_total,
                relaxed=bool(used_related and not strict_cards),
                applied_query=applied_q,
                applied_location=call.location,
                applied_salary_min=call.salary_min,
                applied_salary_max=call.salary_max,
                applied_job_type=call.job_type.value if call.job_type else None,
                used_related_queries=tuple(used_related),
            )

        # 3. Safe relaxed retry ONLY when query is preserved (never drop the user's keyword/domain!)
        #    and never drop explicit salary filters when the user asked for a salary range.
        relaxed_attempts: list[dict[str, object]] = []
        has_relaxable_extra = bool(call.skills or call.experience_years is not None)
        if call.query and has_relaxable_extra:
            p = _base_filters(include_extra=False, include_location=True)
            p["q"] = call.query
            relaxed_attempts.append(p)
        if call.query and call.location and not has_salary_filter:
            p = _base_filters(include_extra=False, include_location=False)
            p["q"] = call.query
            relaxed_attempts.append(p)

        for params in relaxed_attempts:
            if monotonic() >= deadline:
                break
            cards, total_int, src = _fetch(params)
            if src:
                last_source = src
            if cards:
                return JobSearchSnapshot(
                    cards=tuple(cards[:limit]),
                    source=last_source,
                    total=max(total_int, len(cards)),
                    relaxed=True,
                    applied_query=str(params["q"]) if "q" in params else None,
                    applied_location=(
                        str(params["location"]) if "location" in params else None
                    ),
                    applied_salary_min=call.salary_min,
                    applied_salary_max=call.salary_max,
                    applied_job_type=call.job_type.value if call.job_type else None,
                )

        return JobSearchSnapshot(
            cards=(),
            source=last_source,
            total=0,
            relaxed=False,
            applied_query=call.query,
            applied_location=call.location,
            applied_salary_min=call.salary_min,
            applied_salary_max=call.salary_max,
            applied_job_type=call.job_type.value if call.job_type else None,
        )

    def search_companies_for_chat(
        self, query: str, *, limit: int = 5
    ) -> dict[str, object]:
        """Read-only public company search."""
        deadline = monotonic() + _CONTEXT_TIMEOUT
        path = "/companies/search?" + urlencode({"q": query, "limit": limit})
        data = self._get(path, None, deadline)
        return _project("companies", data, UUID(int=0))

    def fetch_portal_topics(
        self,
        user_id: UUID,
        access_token: str,
        topics: Sequence[str],
        *,
        wants_cv_content: bool = False,
    ) -> tuple[dict[str, object], list[str], UUID | None]:
        """Read-only fetch of authenticated Candidate portal topics + default CV UUID."""
        deadline = monotonic() + _CONTEXT_TIMEOUT
        paths = {
            "profile": f"/profile/{user_id}",
            "cvs": "/profile/cvs",
            "applications": "/applications/my",
            "interviews": "/interviews/my?view=UPCOMING&limit=10",
            "bookmarks": "/applications/bookmarks",
        }
        unique_topics = [t for t in dict.fromkeys(topics) if t in paths]
        facts: dict[str, object] = {}
        unavailable: list[str] = []
        default_cv_id: UUID | None = None

        def _fetch_topic(
            topic: str,
        ) -> tuple[str, dict[str, object] | None, UUID | None]:
            try:
                data = self._get(paths[topic], access_token, deadline)
                projected = _project(topic, data, user_id)
                cv_id: UUID | None = None
                if topic == "cvs" and isinstance(data, list):
                    cv_id = _extract_default_cv_id(data)
                    if wants_cv_content:
                        projected["online_cv_excerpt"] = self._online_cv_excerpt(
                            data, user_id, access_token, deadline
                        )
                return topic, projected, cv_id
            except (httpx.HTTPError, ValueError, KeyError, TypeError):
                return topic, None, None

        if len(unique_topics) <= 1:
            results = [_fetch_topic(t) for t in unique_topics]
        else:
            with ThreadPoolExecutor(max_workers=min(len(unique_topics), 5)) as pool:
                results = list(pool.map(_fetch_topic, unique_topics))

        for topic, projected, cv_id in results:
            if projected is None:
                unavailable.append(topic)
            else:
                facts[topic] = projected
                if cv_id is not None:
                    default_cv_id = cv_id
        return facts, unavailable, default_cv_id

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


def _extract_default_cv_id(cvs: list[object]) -> UUID | None:
    selected = next(
        (cv for cv in cvs if isinstance(cv, dict) and cv.get("isDefault") is True),
        None,
    )
    if selected is None and len(cvs) == 1 and isinstance(cvs[0], dict):
        selected = cvs[0]
    if not isinstance(selected, dict):
        return None
    raw_id = selected.get("id")
    if not isinstance(raw_id, str):
        return None
    try:
        return UUID(raw_id)
    except ValueError:
        return None


def _parse_job_search_cards(raw_items: Sequence[object]) -> tuple[JobRecommendationCard, ...]:
    cards: list[JobRecommendationCard] = []
    for row in raw_items:
        if not isinstance(row, dict):
            continue
        raw_id = row.get("id")
        title = row.get("title")
        location = row.get("location")
        raw_job_type = row.get("jobType")
        if (
            not isinstance(raw_id, str)
            or not isinstance(title, str)
            or not isinstance(location, str)
            or not isinstance(raw_job_type, str)
        ):
            continue
        try:
            parsed_id = UUID(raw_id)
            if parsed_id.version != 4 or str(parsed_id) != raw_id:
                continue
            job_type = JobType(raw_job_type)
        except ValueError:
            continue
        company_name = row.get("companyName")
        salary_min = row.get("salaryMin")
        salary_max = row.get("salaryMax")
        currency = row.get("currency")
        raw_skills = row.get("skills")
        skills = tuple(
            s.strip()[:100]
            for s in (raw_skills if isinstance(raw_skills, list) else [])[:20]
            if isinstance(s, str) and s.strip()
        )
        cards.append(
            JobRecommendationCard(
                job_id=raw_id,
                title=" ".join(title.split())[:200],
                company_name=(
                    " ".join(company_name.split())[:255]
                    if isinstance(company_name, str) and company_name.strip()
                    else None
                ),
                location=" ".join(location.split())[:255],
                job_type=job_type,
                salary_min=str(salary_min) if salary_min is not None else None,
                salary_max=str(salary_max) if salary_max is not None else None,
                is_negotiable=bool(row.get("isNegotiable")),
                currency=currency if isinstance(currency, str) and len(currency) == 3 else "VND",
                score=None,
                skills=skills,
            )
        )
    return tuple(cards)
