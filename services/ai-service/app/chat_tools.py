"""Read-only MCP-compatible tool schemas, validators, and typo normalizers for AI Chat."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from typing import Any, Literal, TypeAlias

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ValidationError,
    field_validator,
    model_validator,
)

from app.job_events import JobType

MY_JOB_RECOMMENDATION_TOOL_NAME = "get_my_job_recommendations"
SEARCH_JOBS_TOOL_NAME = "search_jobs"
SEARCH_COMPANIES_TOOL_NAME = "search_companies"
GET_MY_PORTAL_DATA_TOOL_NAME = "get_my_portal_data"
GET_JOB_MARKET_STATS_TOOL_NAME = "get_job_market_stats"

PortalTopic = Literal["profile", "cvs", "applications", "interviews", "bookmarks"]
ALLOWED_PORTAL_TOPICS: tuple[PortalTopic, ...] = (
    "profile",
    "cvs",
    "applications",
    "interviews",
    "bookmarks",
)

_WHITESPACE = re.compile(r"\s+")

# Common Vietnamese abbreviations, unaccented forms, and raw Telex/VNI typing errors.
_LOCATION_ALIASES: dict[str, str] = {
    "hn": "Hà Nội",
    "ha noi": "Hà Nội",
    "hanoi": "Hà Nội",
    "haf noi": "Hà Nội",
    "haf nooij": "Hà Nội",
    "haff noi": "Hà Nội",
    "haff nooij": "Hà Nội",
    "ha nooij": "Hà Nội",
    "tp ha noi": "Hà Nội",
    "thanh pho ha noi": "Hà Nội",
    "hcm": "Hồ Chí Minh",
    "tphcm": "Hồ Chí Minh",
    "tp hcm": "Hồ Chí Minh",
    "ho chi minh": "Hồ Chí Minh",
    "tp ho chi minh": "Hồ Chí Minh",
    "thanh pho ho chi minh": "Hồ Chí Minh",
    "hoof chis minh": "Hồ Chí Minh",
    "hoof chi minh": "Hồ Chí Minh",
    "sai gon": "Hồ Chí Minh",
    "saigon": "Hồ Chí Minh",
    "sg": "Hồ Chí Minh",
    "dn": "Đà Nẵng",
    "da nang": "Đà Nẵng",
    "danang": "Đà Nẵng",
    "ddaf nawngx": "Đà Nẵng",
    "ddaf nang": "Đà Nẵng",
    "daf nawngx": "Đà Nẵng",
    "hp": "Hải Phòng",
    "hai phong": "Hải Phòng",
    "haiphong": "Hải Phòng",
    "hair phongf": "Hải Phòng",
    "ct": "Cần Thơ",
    "can tho": "Cần Thơ",
    "cantho": "Cần Thơ",
    "caanf thow": "Cần Thơ",
    "canf thow": "Cần Thơ",
}


def _fold_ascii(value: str) -> str:
    folded = unicodedata.normalize("NFKD", value.casefold()).replace("đ", "d")
    plain = "".join(ch for ch in folded if not unicodedata.combining(ch))
    return " ".join(re.findall(r"[a-z0-9]+", plain))


def _clean_text(value: str, *, min_len: int, max_len: int) -> str:
    if not isinstance(value, str):
        raise ValueError("must be a string")
    if any(ord(ch) < 32 or 127 <= ord(ch) <= 159 for ch in value):
        raise ValueError("control characters are not permitted")
    cleaned = _WHITESPACE.sub(" ", unicodedata.normalize("NFC", value)).strip()
    if not min_len <= len(cleaned) <= max_len:
        raise ValueError(f"length must be between {min_len} and {max_len}")
    return cleaned


def normalize_location_alias(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = _clean_text(value, min_len=1, max_len=100)
    folded = _fold_ascii(cleaned)
    return _LOCATION_ALIASES.get(folded, cleaned)


class _StrictToolArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")


class _SearchJobsArgs(_StrictToolArgs):
    query: str | None = None
    related_queries: list[str] = Field(default_factory=list, max_length=5)
    skills: list[str] = Field(default_factory=list, max_length=5)
    location: str | None = None
    job_type: JobType | None = None
    salary_min: int | None = Field(default=None, ge=0, le=1_000_000_000)
    salary_max: int | None = Field(default=None, ge=0, le=1_000_000_000)
    experience_years: int | None = Field(default=None, ge=0, le=60)
    match_with_my_profile: bool = False

    @field_validator("related_queries", mode="before")
    @classmethod
    def validate_related_queries(cls, value: object) -> list[str]:
        if value is None:
            return []
        if not isinstance(value, list) or len(value) > 5:
            raise ValueError("related_queries must be a list of at most 5 items")
        cleaned: list[str] = []
        seen: set[str] = set()
        for item in value:
            if not isinstance(item, str):
                raise ValueError("related query must be a string")
            text = _clean_text(item, min_len=1, max_len=60)
            key = text.casefold()
            if key not in seen:
                seen.add(key)
                cleaned.append(text)
        return cleaned

    @field_validator("query", mode="before")
    @classmethod
    def validate_query(cls, value: object) -> str | None:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("query must be a string")
        cleaned = _WHITESPACE.sub(" ", unicodedata.normalize("NFC", value)).strip()
        if not cleaned:
            return None
        return _clean_text(cleaned, min_len=1, max_len=100)

    @field_validator("location", mode="before")
    @classmethod
    def validate_location(cls, value: object) -> str | None:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("location must be a string")
        if not value.strip():
            return None
        return normalize_location_alias(value)

    @field_validator("skills", mode="before")
    @classmethod
    def validate_skills(cls, value: object) -> list[str]:
        if value is None:
            return []
        if not isinstance(value, list) or len(value) > 5:
            raise ValueError("skills must be a list of at most 5 items")
        cleaned: list[str] = []
        seen: set[str] = set()
        for item in value:
            if not isinstance(item, str):
                raise ValueError("skill must be a string")
            text = _clean_text(item, min_len=1, max_len=60)
            key = text.casefold()
            if key not in seen:
                seen.add(key)
                cleaned.append(text)
        return cleaned

    @field_validator("job_type", mode="before")
    @classmethod
    def validate_job_type(cls, value: object) -> JobType | None:
        if value is None or value == "":
            return None
        if isinstance(value, JobType):
            return value
        if not isinstance(value, str):
            raise ValueError("job_type must be a string")
        normalized = value.strip().upper().replace("-", "_").replace(" ", "_")
        if normalized == "FULLTIME":
            normalized = "FULL_TIME"
        elif normalized == "PARTTIME":
            normalized = "PART_TIME"
        return JobType(normalized)

    @field_validator("salary_min", "salary_max", "experience_years", mode="before")
    @classmethod
    def validate_optional_int(cls, value: object) -> int | None:
        if value is None or value == "":
            return None
        if isinstance(value, bool):
            raise ValueError("boolean is not valid")
        if isinstance(value, float) and value.is_integer():
            return int(value)
        if not isinstance(value, int):
            raise ValueError("must be an integer")
        return value

    @model_validator(mode="after")
    def validate_salary_range(self) -> _SearchJobsArgs:
        if (
            self.salary_min is not None
            and self.salary_max is not None
            and self.salary_min > self.salary_max
        ):
            raise ValueError("salary_min must not exceed salary_max")
        return self


class _JobMarketStatsArgs(_StrictToolArgs):
    query: str | None = None
    location: str | None = None
    job_type: JobType | None = None

    @field_validator("query", mode="before")
    @classmethod
    def validate_query(cls, value: object) -> str | None:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("query must be a string")
        cleaned = _WHITESPACE.sub(" ", unicodedata.normalize("NFC", value)).strip()
        if not cleaned:
            return None
        return _clean_text(cleaned, min_len=1, max_len=100)

    @field_validator("location", mode="before")
    @classmethod
    def validate_location(cls, value: object) -> str | None:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("location must be a string")
        if not value.strip():
            return None
        return normalize_location_alias(value)

    @field_validator("job_type", mode="before")
    @classmethod
    def validate_job_type(cls, value: object) -> JobType | None:
        if value is None or value == "":
            return None
        if isinstance(value, JobType):
            return value
        if not isinstance(value, str):
            raise ValueError("job_type must be a string")
        normalized = value.strip().upper().replace("-", "_").replace(" ", "_")
        if normalized == "FULLTIME":
            normalized = "FULL_TIME"
        elif normalized == "PARTTIME":
            normalized = "PART_TIME"
        return JobType(normalized)


class _SearchCompaniesArgs(_StrictToolArgs):
    query: str

    @field_validator("query", mode="before")
    @classmethod
    def validate_query(cls, value: object) -> str:
        if not isinstance(value, str):
            raise ValueError("query must be a string")
        return _clean_text(value, min_len=1, max_len=100)


class _GetMyPortalDataArgs(_StrictToolArgs):
    topics: list[PortalTopic] = Field(min_length=1, max_length=5)


@dataclass(frozen=True, slots=True)
class MyJobRecommendationIntent:
    """A parameter-free intent marker; provider tool identifiers are discarded."""


@dataclass(frozen=True, slots=True)
class SearchJobsToolCall:
    query: str | None = None
    related_queries: tuple[str, ...] = ()
    skills: tuple[str, ...] = ()
    location: str | None = None
    job_type: JobType | None = None
    salary_min: int | None = None
    salary_max: int | None = None
    experience_years: int | None = None
    match_with_my_profile: bool = False


@dataclass(frozen=True, slots=True)
class GetJobMarketStatsToolCall:
    query: str | None = None
    location: str | None = None
    job_type: JobType | None = None


@dataclass(frozen=True, slots=True)
class SearchCompaniesToolCall:
    query: str


@dataclass(frozen=True, slots=True)
class GetMyPortalDataToolCall:
    topics: tuple[PortalTopic, ...]


ChatToolCall: TypeAlias = (
    MyJobRecommendationIntent
    | SearchJobsToolCall
    | GetJobMarketStatsToolCall
    | SearchCompaniesToolCall
    | GetMyPortalDataToolCall
)


MY_JOB_RECOMMENDATION_TOOL: dict[str, Any] = {
    "name": MY_JOB_RECOMMENDATION_TOOL_NAME,
    "description": (
        "Fetch current personalized job suggestions for the authenticated Candidate "
        "when the Candidate asks generally for job recommendations WITHOUT naming "
        "a specific technology, keyword, role, location, or salary filter "
        "(e.g., 'gợi ý việc làm phù hợp cho tôi', 'có job nào hợp với CV của mình'). "
        "Identity, CV, and preferences are resolved by the server."
    ),
    "strict": True,
    "input_schema": {
        "type": "object",
        "properties": {},
        "required": [],
        "additionalProperties": False,
    },
}

SEARCH_JOBS_TOOL: dict[str, Any] = {
    "name": SEARCH_JOBS_TOOL_NAME,
    "description": (
        "Read-only search for active published jobs on CareerHub via Elasticsearch. "
        "Use whenever the user mentions ANY specific keyword, technology, role, "
        "location, job type, experience, or salary (e.g., 'tìm việc odoo', "
        "'tìm việc odoo phù hợp với tôi', 'job golang remote lương 25 triệu', "
        "'tìm việc ở haff nooij'). ALWAYS fix Vietnamese spelling and Telex/VNI typing "
        "errors in arguments (e.g., 'haff nooij' -> 'Hà Nội', 'hoof chis minh' -> "
        "'Hồ Chí Minh', 'ddaf nawngx' -> 'Đà Nẵng'). For Candidate users who also ask "
        "'phù hợp với tôi' / 'hợp với CV', set match_with_my_profile=true."
    ),
    "input_schema": {
        "type": "object",
        "properties": {
            "query": {
                "type": "string",
                "description": "Clean search keyword or job title (e.g., 'odoo', 'golang', 'developer', 'javascript'). Strip filler words like 'phù hợp với tôi'.",
            },
            "related_queries": {
                "type": "array",
                "items": {"type": "string"},
                "description": (
                    "Up to 5 closely related technical/domain fallback keywords when the user asks for "
                    "a broad field or closely linked skill family (e.g. 'job IT' -> ['developer', 'engineer', 'backend', 'frontend', 'devops']; "
                    "'javascript' -> ['typescript', 'react', 'frontend', 'node.js']; 'kế toán' -> ['accountant', 'tài chính'])."
                ),
            },
            "skills": {
                "type": "array",
                "items": {"type": "string"},
                "description": "Up to 5 specific technical or domain skills.",
            },
            "location": {
                "type": "string",
                "description": "Normalized Vietnamese city/province name (e.g., 'Hà Nội', 'Hồ Chí Minh', 'Đà Nẵng', 'Cần Thơ', 'Hải Phòng').",
            },
            "job_type": {
                "type": "string",
                "enum": ["FULL_TIME", "PART_TIME", "REMOTE", "INTERNSHIP"],
                "description": "Employment mode filter if explicitly requested.",
            },
            "salary_min": {
                "type": "integer",
                "description": "Minimum salary in VND (e.g., 15000000 for 15 triệu).",
            },
            "salary_max": {
                "type": "integer",
                "description": "Maximum salary in VND (e.g., 25000000 for 25 triệu). Must be >= salary_min when both are given.",
            },
            "experience_years": {
                "type": "integer",
                "description": "Maximum required years of experience (0..60).",
            },
            "match_with_my_profile": {
                "type": "boolean",
                "description": "Set true only when a Candidate asks to rank/compare search results against their profile or CV.",
            },
        },
        "required": [],
        "additionalProperties": False,
    },
}

SEARCH_COMPANIES_TOOL: dict[str, Any] = {
    "name": SEARCH_COMPANIES_TOOL_NAME,
    "description": (
        "Read-only search for verified companies on CareerHub by company name or industry. "
        "Fix spelling/Telex typos before calling."
    ),
    "input_schema": {
        "type": "object",
        "properties": {
            "query": {
                "type": "string",
                "description": "Company name or industry keyword.",
            }
        },
        "required": ["query"],
        "additionalProperties": False,
    },
}

GET_MY_PORTAL_DATA_TOOL: dict[str, Any] = {
    "name": GET_MY_PORTAL_DATA_TOOL_NAME,
    "description": (
        "Read-only fetch of the authenticated Candidate's own CareerHub portal data "
        "(profile, cvs, applications, interviews, bookmarks). Identity is resolved by the server."
    ),
    "input_schema": {
        "type": "object",
        "properties": {
            "topics": {
                "type": "array",
                "items": {
                    "type": "string",
                    "enum": ["profile", "cvs", "applications", "interviews", "bookmarks"],
                },
                "description": "One or more personal Candidate data topics to read.",
            }
        },
        "required": ["topics"],
        "additionalProperties": False,
    },
}


GET_JOB_MARKET_STATS_TOOL: dict[str, Any] = {
    "name": GET_JOB_MARKET_STATS_TOOL_NAME,
    "description": (
        "Read-only aggregate salary and job count statistics across currently published "
        "CareerHub jobs (min, max, average salary by currency, negotiable count, total jobs). "
        "Use when the user asks about average salary, salary range in a city/region, or "
        "how many jobs exist for a keyword/location (e.g., 'lương trung bình ở Hà Nội là bao nhiêu', "
        "'lương trung bình ngành Odoo ở Đà Nẵng'). Always normalize Vietnamese Telex/spelling typos."
    ),
    "input_schema": {
        "type": "object",
        "properties": {
            "query": {
                "type": "string",
                "description": "Optional role/technology keyword to filter statistics (e.g., 'odoo', 'java').",
            },
            "location": {
                "type": "string",
                "description": "Optional normalized Vietnamese city/province name (e.g., 'Hà Nội', 'Hồ Chí Minh', 'Đà Nẵng').",
            },
            "job_type": {
                "type": "string",
                "enum": ["FULL_TIME", "PART_TIME", "REMOTE", "INTERNSHIP"],
                "description": "Optional employment mode filter.",
            },
        },
        "required": [],
        "additionalProperties": False,
    },
}


def anthropic_tools_for_role(
    role: str,
    *,
    recommendation_enabled: bool,
    context_enabled: bool,
) -> list[dict[str, Any]]:
    """Return read-only Anthropic tool schemas scoped strictly to the user's role."""
    tools: list[dict[str, Any]] = []
    normalized_role = role.upper()
    if context_enabled:
        tools.append(SEARCH_JOBS_TOOL)
        tools.append(GET_JOB_MARKET_STATS_TOOL)
        tools.append(SEARCH_COMPANIES_TOOL)
        if normalized_role == "CANDIDATE":
            tools.append(GET_MY_PORTAL_DATA_TOOL)
    if recommendation_enabled and normalized_role == "CANDIDATE":
        tools.append(MY_JOB_RECOMMENDATION_TOOL)
    return tools


def gemini_tools_for_role(
    role: str,
    *,
    recommendation_enabled: bool,
    context_enabled: bool,
) -> list[dict[str, Any]]:
    """Return read-only Gemini function_declarations scoped strictly to the user's role."""
    declarations: list[dict[str, Any]] = []
    for tool in anthropic_tools_for_role(
        role,
        recommendation_enabled=recommendation_enabled,
        context_enabled=context_enabled,
    ):
        declarations.append(
            {
                "name": tool["name"],
                "description": tool["description"],
                "parameters": _to_gemini_schema(tool["input_schema"]),
            }
        )
    if not declarations:
        return []
    return [{"function_declarations": declarations}]


def _to_gemini_schema(schema: dict[str, Any]) -> dict[str, Any]:
    type_map = {
        "object": "OBJECT",
        "string": "STRING",
        "integer": "INTEGER",
        "boolean": "BOOLEAN",
        "array": "ARRAY",
    }
    result: dict[str, Any] = {
        "type": type_map[schema["type"]],
    }
    if "description" in schema:
        result["description"] = schema["description"]
    if "enum" in schema:
        result["enum"] = list(schema["enum"])
    if "properties" in schema:
        result["properties"] = {
            key: _to_gemini_schema(value)
            for key, value in schema["properties"].items()
        }
    if "items" in schema:
        result["items"] = _to_gemini_schema(schema["items"])
    if schema.get("required"):
        result["required"] = list(schema["required"])
    return result


def parse_tool_call(
    name: str,
    raw_input: object,
    *,
    allowed_names: set[str],
    role: str = "CANDIDATE",
) -> ChatToolCall:
    """Validate and convert raw LLM tool-call arguments into a typed read-only tool call."""
    if name not in allowed_names:
        raise ValueError(f"tool {name!r} is not allowed")
    args = raw_input if raw_input is not None else {}
    if not isinstance(args, dict):
        raise ValueError("tool arguments must be a JSON object")

    if name == MY_JOB_RECOMMENDATION_TOOL_NAME:
        if args:
            raise ValueError("get_my_job_recommendations accepts no arguments")
        return MyJobRecommendationIntent()

    try:
        if name == SEARCH_JOBS_TOOL_NAME:
            parsed = _SearchJobsArgs.model_validate(args)
            match_profile = parsed.match_with_my_profile and role.upper() == "CANDIDATE"
            return SearchJobsToolCall(
                query=parsed.query,
                related_queries=tuple(parsed.related_queries),
                skills=tuple(parsed.skills),
                location=parsed.location,
                job_type=parsed.job_type,
                salary_min=parsed.salary_min,
                salary_max=parsed.salary_max,
                experience_years=parsed.experience_years,
                match_with_my_profile=match_profile,
            )
        if name == GET_JOB_MARKET_STATS_TOOL_NAME:
            parsed_stats = _JobMarketStatsArgs.model_validate(args)
            return GetJobMarketStatsToolCall(
                query=parsed_stats.query,
                location=parsed_stats.location,
                job_type=parsed_stats.job_type,
            )
        if name == SEARCH_COMPANIES_TOOL_NAME:
            parsed_company = _SearchCompaniesArgs.model_validate(args)
            return SearchCompaniesToolCall(query=parsed_company.query)
        if name == GET_MY_PORTAL_DATA_TOOL_NAME:
            parsed_portal = _GetMyPortalDataArgs.model_validate(args)
            unique_topics = tuple(dict.fromkeys(parsed_portal.topics))
            return GetMyPortalDataToolCall(topics=unique_topics)
    except ValidationError as error:
        raise ValueError("invalid tool arguments") from error

    raise ValueError(f"unsupported tool {name!r}")
