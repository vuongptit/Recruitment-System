"""Unit tests for read-only ChatToolRegistry, Telex typo normalization, 3-role guides & SSE streaming."""

from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from threading import BoundedSemaphore, Event
from uuid import UUID

import httpx
import pytest
from fastapi.testclient import TestClient

from app.chat_context import CandidateContextRetriever, normalize_question
from app.chat_guide import search_guides
from app.chat_prompt import SYSTEM_PROMPT, SYSTEM_PROMPT_WITH_TOOLS
from app.chat_provider import ChatProviderUnavailable, ChatText
from app.chat_service import ChatService
from app.chat_store import ChatTurn, RateDecision
from app.chat_tools import (
    GET_JOB_MARKET_STATS_TOOL_NAME,
    GET_MY_PORTAL_DATA_TOOL_NAME,
    MY_JOB_RECOMMENDATION_TOOL_NAME,
    SEARCH_COMPANIES_TOOL_NAME,
    SEARCH_JOBS_TOOL_NAME,
    GetJobMarketStatsToolCall,
    SearchJobsToolCall,
    anthropic_tools_for_role,
    normalize_location_alias,
    parse_tool_call,
)
from app.config import Settings
from app.database import MatchResult
from app.main import create_app
from app.user_auth import AuthenticatedUser

USER_ID = UUID("10000000-0000-4000-8000-000000000001")
SESSION_ID = UUID("20000000-0000-4000-8000-000000000001")
JOB_ID_1 = UUID("6f18b476-f6f2-4e80-b3eb-0c73506df0b9")
JOB_ID_2 = UUID("3aa4f23a-6db4-4361-a342-37af4610de93")
CV_ID = UUID("0905cf92-6c6d-4d67-9062-3acd880e65e9")


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("haff nooij", "Hà Nội"),
        ("haf nooij", "Hà Nội"),
        ("ha noi", "Hà Nội"),
        ("HN", "Hà Nội"),
        ("hoof chis minh", "Hồ Chí Minh"),
        ("TPHCM", "Hồ Chí Minh"),
        ("Sài Gòn", "Hồ Chí Minh"),
        ("ddaf nawngx", "Đà Nẵng"),
        ("caanf thow", "Cần Thơ"),
        ("hair phongf", "Hải Phòng"),
    ],
)
def test_location_alias_normalizes_telex_typos_and_abbreviations(
    raw: str, expected: str
) -> None:
    assert normalize_location_alias(raw) == expected


def test_parse_tool_call_enforces_strict_schema_and_role_isolation() -> None:
    allowed = {SEARCH_JOBS_TOOL_NAME, SEARCH_COMPANIES_TOOL_NAME}
    parsed = parse_tool_call(
        SEARCH_JOBS_TOOL_NAME,
        {
            "query": "odoo",
            "location": "haff nooij",
            "match_with_my_profile": True,
        },
        allowed_names=allowed,
        role="RECRUITER",
    )
    assert isinstance(parsed, SearchJobsToolCall)
    assert parsed.query == "odoo"
    assert parsed.location == "Hà Nội"
    # Non-Candidate roles cannot enable personal profile matching.
    assert parsed.match_with_my_profile is False

    # Reject unknown injected fields like user_id or negative salary.
    with pytest.raises(ValueError):
        parse_tool_call(
            SEARCH_JOBS_TOOL_NAME,
            {"query": "odoo", "user_id": str(USER_ID)},
            allowed_names=allowed,
        )
    with pytest.raises(ValueError):
        parse_tool_call(
            SEARCH_JOBS_TOOL_NAME,
            {"query": "odoo", "salary_min": -100},
            allowed_names=allowed,
        )


def test_tools_for_role_are_strictly_read_only_and_role_scoped() -> None:
    cand_names = {
        t["name"]
        for t in anthropic_tools_for_role(
            "CANDIDATE", recommendation_enabled=True, context_enabled=True
        )
    }
    rec_names = {
        t["name"]
        for t in anthropic_tools_for_role(
            "RECRUITER", recommendation_enabled=True, context_enabled=True
        )
    }
    admin_names = {
        t["name"]
        for t in anthropic_tools_for_role(
            "ADMIN", recommendation_enabled=True, context_enabled=True
        )
    }
    assert cand_names == {
        SEARCH_JOBS_TOOL_NAME,
        GET_JOB_MARKET_STATS_TOOL_NAME,
        SEARCH_COMPANIES_TOOL_NAME,
        GET_MY_PORTAL_DATA_TOOL_NAME,
        MY_JOB_RECOMMENDATION_TOOL_NAME,
    }
    assert rec_names == {
        SEARCH_JOBS_TOOL_NAME,
        GET_JOB_MARKET_STATS_TOOL_NAME,
        SEARCH_COMPANIES_TOOL_NAME,
    }
    assert admin_names == {
        SEARCH_JOBS_TOOL_NAME,
        GET_JOB_MARKET_STATS_TOOL_NAME,
        SEARCH_COMPANIES_TOOL_NAME,
    }


def test_prompts_explicitly_state_read_only_and_no_web_page_context() -> None:
    lower = SYSTEM_PROMPT.lower()
    assert "strictly read-only" in lower
    assert "do not have access to the user's current browser tab" in lower
    assert "haff nooij" in SYSTEM_PROMPT_WITH_TOOLS.lower()


def test_guides_cover_careerhub_overview_and_all_three_roles() -> None:
    overview = search_guides(
        normalize_question("Trang web này là gì? CareerHub có chức năng gì?"),
        role="CANDIDATE",
    )
    assert any(g.source == "platform" for g in overview)

    rec = search_guides(
        normalize_question("Quy trình xác minh doanh nghiệp và đăng tin tuyển dụng"),
        role="RECRUITER",
    )
    assert any(g.source == "recruiter_workflow" for g in rec)

    adm = search_guides(
        normalize_question("Cách xuất báo cáo thống kê CSV và kiểm duyệt"),
        role="ADMIN",
    )
    assert any(g.source == "admin_workflow" for g in adm)


def test_context_retriever_allows_prod_internal_gateway_port_8080_and_relaxed_retry() -> None:
    seen_queries: list[dict[str, str]] = []

    def upstream(request: httpx.Request) -> httpx.Response:
        seen_queries.append(dict(request.url.params))
        # Strict query with skills returns 0; relaxed retry with q="odoo" returns 1 job.
        if "skills" in request.url.params:
            payload = {"data": {"items": [], "total": 0, "source": "ELASTICSEARCH"}}
        else:
            payload = {
                "data": {
                    "items": [
                        {
                            "id": str(JOB_ID_1),
                            "title": "Odoo Developer (Python / ERP)",
                            "companyName": "Global AI",
                            "location": "Hà Nội",
                            "jobType": "FULL_TIME",
                            "salaryMin": "20000000.00",
                            "salaryMax": "35000000.00",
                            "isNegotiable": False,
                            "currency": "VND",
                            "skills": ["Odoo", "Python"],
                        }
                    ],
                    "total": 1,
                    "source": "ELASTICSEARCH",
                }
            }
        return httpx.Response(
            200,
            headers={"content-type": "application/json"},
            stream=httpx.ByteStream(json.dumps(payload).encode()),
        )

    with httpx.Client(transport=httpx.MockTransport(upstream)) as client:
        retriever = CandidateContextRetriever("http://api-gateway:8080", client=client)
        snapshot = retriever.search_jobs_for_chat(
            SearchJobsToolCall(
                query="odoo",
                skills=("Odoo", "Docker"),
                location="Hà Nội",
            )
        )

    assert len(seen_queries) == 2
    assert snapshot.relaxed is True
    assert len(snapshot.cards) == 1
    assert snapshot.cards[0].title == "Odoo Developer (Python / ERP)"


@dataclass
class _MemStore:
    appended: list[ChatTurn] = field(default_factory=list)
    released: list[str] = field(default_factory=list)

    def consume_rate(self, _: UUID) -> RateDecision:
        return RateDecision(True, 0)

    def acquire_session(self, _: UUID, __: UUID) -> str | None:
        return "tok-1"

    def renew_session(self, _: UUID, __: UUID, ___: str) -> None:
        return None

    def load_history(self, _: UUID, __: UUID) -> tuple[ChatTurn, ...]:
        return ()

    def append_turn(self, _: UUID, __: UUID, ___: str, turn: ChatTurn) -> int:
        self.appended.append(turn)
        return len(self.appended)

    def release_session(self, _: UUID, __: UUID, tok: str) -> None:
        self.released.append(tok)


class _BatchMatchRepo:
    def calculate(self, cv_id: UUID, job_id: UUID) -> MatchResult:
        return MatchResult(score=0.8, reason=None)

    def calculate_batch(self, cv_id: UUID, job_ids):
        assert cv_id == CV_ID
        return {JOB_ID_1: 0.72, JOB_ID_2: 0.91}


class _HybridStreamProvider:
    def decide(
        self,
        history,
        message,
        *,
        recommendation_tool_enabled,
        context=None,
        tools_enabled=False,
        user_role="CANDIDATE",
    ):
        if tools_enabled:
            return SearchJobsToolCall(
                query="odoo",
                location="Hà Nội",
                match_with_my_profile=True,
            )
        return ChatText(answer="Có 2 việc Odoo phù hợp với kỹ năng Python của bạn.")

    def stream_text(self, history, message, *, context=None, user_role="CANDIDATE"):
        yield "Có 2 việc Odoo "
        yield "phù hợp với kỹ năng Python của bạn."


def test_hybrid_search_reranks_by_pgvector_and_streams_sse_for_all_roles() -> None:
    def upstream(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/jobs/search":
            data = {
                "items": [
                    {
                        "id": str(JOB_ID_1),
                        "title": "Odoo Developer (Python / ERP)",
                        "companyName": "Global AI",
                        "location": "Hà Nội",
                        "jobType": "FULL_TIME",
                        "salaryMin": "20000000.00",
                        "salaryMax": "30000000.00",
                        "isNegotiable": False,
                        "currency": "VND",
                        "skills": ["Odoo", "Python"],
                    },
                    {
                        "id": str(JOB_ID_2),
                        "title": "Senior Odoo Developer (Tech Lead)",
                        "companyName": "Global AI",
                        "location": "Hà Nội",
                        "jobType": "FULL_TIME",
                        "salaryMin": "35000000.00",
                        "salaryMax": "50000000.00",
                        "isNegotiable": False,
                        "currency": "VND",
                        "skills": ["Odoo", "Python", "PostgreSQL"],
                    },
                ],
                "total": 2,
                "source": "ELASTICSEARCH",
            }
        elif request.url.path == f"/profile/{USER_ID}":
            data = {
                "userId": str(USER_ID),
                "skills": [{"name": "Python"}, {"name": "PostgreSQL"}],
            }
        elif request.url.path == "/profile/cvs":
            data = [{"id": str(CV_ID), "type": "PDF", "isDefault": True}]
        else:
            raise AssertionError(f"unexpected path {request.url.path}")
        return httpx.Response(
            200,
            headers={"content-type": "application/json"},
            stream=httpx.ByteStream(json.dumps({"data": data}).encode()),
        )

    store = _MemStore()
    with httpx.Client(transport=httpx.MockTransport(upstream)) as client:
        retriever = CandidateContextRetriever("http://api-gateway:8080", client=client)
        service = ChatService(
            store=store,
            provider=_HybridStreamProvider(),
            context_retriever=retriever,
            match_repository=_BatchMatchRepo(),
        )
        settings = Settings(
            database_url="postgresql://user:pass@localhost:5432/db",
            internal_api_key="a" * 40,
            internal_api_key_job_search="b" * 40,
            internal_api_key_job_search_candidates="c" * 40,
            chat_enabled=True,
            chat_provider="gemini",
            redis_url="redis://:secret@redis:6379/0",
            chat_redis_key_secret="r" * 40,
            gemini_api_key="g" * 40,
            jwt_issuer="https://auth.recruitment.local",
            jwt_audience="recruitment-api",
            jwt_jwks_uri="https://auth.recruitment.local/.well-known/jwks.json",
            jwt_jwks_allowed_hosts=("auth.recruitment.local",),
        )

        class _Auth:
            def __init__(self, role: str) -> None:
                self._role = role

            def authenticate(self, token: str) -> AuthenticatedUser:
                return AuthenticatedUser(user_id=USER_ID, role=self._role)

        app = create_app(
            settings=settings,
            match_repository=_BatchMatchRepo(),
            chat_service=service,
            chat_authenticator=_Auth("CANDIDATE"),
        )
        app.state.chat_executor = ThreadPoolExecutor(max_workers=2)
        app.state.chat_admission = BoundedSemaphore(2)
        try:
            with TestClient(app) as http_client:
                resp = http_client.post(
                    "/chat/stream",
                    headers={"Authorization": "Bearer candidate-jwt"},
                    json={
                        "session_id": str(SESSION_ID),
                        "message": "Tìm việc odoo ở haff nooij phù hợp với tôi",
                    },
                )
        finally:
            app.state.chat_executor.shutdown(wait=True)

    assert resp.status_code == 200
    assert "text/event-stream" in resp.headers["content-type"]
    assert resp.headers["x-accel-buffering"] == "no"
    body = resp.text
    assert "event: status" in body
    assert "event: delta" in body
    assert "event: done" in body
    # JOB_ID_2 (score 91%) must be ranked before JOB_ID_1 (score 72%)
    assert body.index(str(JOB_ID_2)) < body.index(str(JOB_ID_1))
    assert store.released == ["tok-1"]
    assert len(store.appended) == 1


def test_stream_abort_releases_lock_without_saving_truncated_history() -> None:
    store = _MemStore()

    class _SlowProvider:
        def decide(self, *args, **kwargs):
            return ChatText(answer="hello")

    cancel = Event()
    cancel.set()
    service = ChatService(store=store, provider=_SlowProvider())
    events = list(
        service.start_stream(
            USER_ID,
            SESSION_ID,
            "test",
            access_token="tok",
            cancel_event=cancel,
        )
    )
    assert events == []
    assert store.appended == []
    assert store.released == ["tok-1"]


def test_stream_midstream_provider_error_emits_error_event_and_releases_lock() -> None:
    store = _MemStore()

    class _FailingProvider:
        def decide(self, *args, **kwargs):
            raise ChatProviderUnavailable("boom")

    service = ChatService(store=store, provider=_FailingProvider())
    events = list(
        service.start_stream(USER_ID, SESSION_ID, "test", access_token="tok")
    )
    assert any(getattr(e, "code", None) == "CHAT_PROVIDER_UNAVAILABLE" for e in events)
    assert store.appended == []
    assert store.released == ["tok-1"]


def test_salary_range_validation_and_market_stats_no_data_context() -> None:
    allowed = {SEARCH_JOBS_TOOL_NAME, GET_JOB_MARKET_STATS_TOOL_NAME}
    valid_range = parse_tool_call(
        SEARCH_JOBS_TOOL_NAME,
        {"query": "odoo", "salary_min": 15_000_000, "salary_max": 25_000_000},
        allowed_names=allowed,
    )
    assert isinstance(valid_range, SearchJobsToolCall)
    assert valid_range.salary_min == 15_000_000
    assert valid_range.salary_max == 25_000_000

    with pytest.raises(ValueError):
        parse_tool_call(
            SEARCH_JOBS_TOOL_NAME,
            {"query": "odoo", "salary_min": 30_000_000, "salary_max": 20_000_000},
            allowed_names=allowed,
        )

    stats_call = parse_tool_call(
        GET_JOB_MARKET_STATS_TOOL_NAME,
        {"location": "haff nooij", "query": "COBOL"},
        allowed_names=allowed,
        role="ADMIN",
    )
    assert isinstance(stats_call, GetJobMarketStatsToolCall)
    assert stats_call.location == "Hà Nội"
    assert stats_call.query == "COBOL"

    captured_contexts: list[str] = []

    class _NoDataStatsRepo:
        def calculate(self, cv_id: UUID, job_id: UUID) -> MatchResult:
            return MatchResult(score=None, reason="CV_EMBEDDING_NOT_FOUND")

        def calculate_batch(self, cv_id: UUID, job_ids):
            return {}

        def get_job_market_stats(self, *, location=None, query=None, job_type=None):
            return {
                "hasData": False,
                "noDataReason": "NO_MATCHING_PUBLISHED_JOBS",
                "totalPublished": 0,
                "negotiableCount": 0,
                "fixedSalaryCount": 0,
                "byCurrency": [],
            }

    class _StatsProvider:
        def decide(
            self,
            history,
            message,
            *,
            recommendation_tool_enabled,
            context=None,
            tools_enabled=False,
            user_role="CANDIDATE",
        ):
            if tools_enabled:
                return stats_call
            assert context is not None
            captured_contexts.append(context)
            return ChatText(answer="Hiện CareerHub chưa có dữ liệu lương COBOL tại Hà Nội.")

    with httpx.Client(
        transport=httpx.MockTransport(lambda req: httpx.Response(200, json={"data": {}}))
    ) as client:
        retriever = CandidateContextRetriever("http://api-gateway:8080", client=client)
        service = ChatService(
            store=_MemStore(),
            provider=_StatsProvider(),
            context_retriever=retriever,
            match_repository=_NoDataStatsRepo(),
        )
        result = service.reply(
            USER_ID,
            SESSION_ID,
            "Lương trung bình COBOL ở haff nooij là bao nhiêu?",
            access_token="tok",
            user_role="ADMIN",
        )

    assert "chưa có dữ liệu" in result.answer.lower()
    assert len(captured_contexts) == 1
    parsed_ctx = json.loads(captured_contexts[0])
    assert parsed_ctx["live_data"]["marketStats"]["hasData"] is False
    assert "KHÔNG CÓ DỮ LIỆU" in parsed_ctx["live_data"]["marketStats"]["noDataNotice"]


def test_stream_decide_streams_direct_text_chunks_without_buffering() -> None:
    from app.chat_service import ChatDeltaEvent, ChatDoneEvent

    class _DirectStreamingProvider:
        def decide(self, *args, **kwargs):
            raise AssertionError("start_stream should use stream_decide, not decide")

        def stream_decide(
            self,
            history,
            current_message,
            *,
            recommendation_tool_enabled,
            context=None,
            tools_enabled=False,
            user_role="CANDIDATE",
        ):
            yield "CareerHub "
            yield "là nền tảng "
            yield "tuyển dụng."

    store = _MemStore()
    service = ChatService(
        provider=_DirectStreamingProvider(),
        store=store,
    )
    events = list(
        service.start_stream(
            USER_ID,
            SESSION_ID,
            "CareerHub là gì?",
            access_token="token-1",
            user_role="CANDIDATE",
        )
    )
    deltas = [event.text for event in events if isinstance(event, ChatDeltaEvent)]
    assert deltas == ["CareerHub ", "là nền tảng ", "tuyển dụng."]
    assert any(isinstance(event, ChatDoneEvent) for event in events)
    assert len(store.appended) == 1
    assert store.released == ["tok-1"]


def test_gemini_stream_decide_emits_incremental_text_and_tool_calls() -> None:
    from app.chat_provider import GeminiChatProvider

    sse_text_body = (
        'data: {"candidates":[{"content":{"parts":[{"text":"Xin chào "}]}}]}\n\n'
        'data: {"candidates":[{"content":{"parts":[{"text":"CareerHub!"}]}}]}\n\n'
    ).encode("utf-8")

    sse_tool_body = (
        'data: {"candidates":[{"content":{"parts":[{"functionCall":{"name":"search_jobs","args":{"query":"odoo","location":"Hà Nội"}}}]}}]}\n\n'
    ).encode("utf-8")

    mode = {"call": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        assert ":streamGenerateContent" in str(request.url)
        mode["call"] += 1
        body = sse_text_body if mode["call"] == 1 else sse_tool_body
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            stream=httpx.ByteStream(body),
        )

    client = httpx.Client(transport=httpx.MockTransport(handler))
    provider = GeminiChatProvider(
        api_key="test-key",
        model="gemini-2.5-flash",
        timeout_seconds=10,
        max_output_tokens=256,
        client=client,
    )
    try:
        text_items = list(
            provider.stream_decide(
                (),
                "CareerHub là gì?",
                recommendation_tool_enabled=False,
                tools_enabled=True,
                user_role="CANDIDATE",
            )
        )
        assert text_items == ["Xin chào ", "CareerHub!"]

        tool_items = list(
            provider.stream_decide(
                (),
                "tìm việc odoo ở Hà Nội",
                recommendation_tool_enabled=False,
                tools_enabled=True,
                user_role="CANDIDATE",
            )
        )
        assert len(tool_items) == 1
        assert isinstance(tool_items[0], SearchJobsToolCall)
        assert tool_items[0].query == "odoo"
        assert tool_items[0].location == "Hà Nội"
    finally:
        client.close()


def test_search_jobs_excludes_negotiable_when_salary_specified_and_expands_broad_it() -> None:
    calls: list[dict[str, str]] = []

    def upstream(request: httpx.Request) -> httpx.Response:
        params = dict(request.url.params)
        calls.append(params)
        q = params.get("q", "")
        if q == "it":
            items = []
        elif q == "developer":
            items = [
                {
                    "id": str(JOB_ID_1),
                    "title": "newxyz",
                    "companyName": "Test Co",
                    "location": "Hà Nội",
                    "jobType": "FULL_TIME",
                    "salaryMin": None,
                    "salaryMax": None,
                    "isNegotiable": True,
                    "currency": "VND",
                    "skills": [],
                },
                {
                    "id": str(JOB_ID_2),
                    "title": "Senior Backend Developer",
                    "companyName": "Global AI",
                    "location": "Hà Nội",
                    "jobType": "FULL_TIME",
                    "salaryMin": "35000000.00",
                    "salaryMax": "50000000.00",
                    "isNegotiable": False,
                    "currency": "VND",
                    "skills": ["Go", "PostgreSQL"],
                },
            ]
        else:
            items = []
        return httpx.Response(
            200,
            headers={"content-type": "application/json"},
            stream=httpx.ByteStream(
                json.dumps(
                    {"data": {"items": items, "total": len(items), "source": "ELASTICSEARCH"}}
                ).encode()
            ),
        )

    with httpx.Client(transport=httpx.MockTransport(upstream)) as client:
        retriever = CandidateContextRetriever("http://api-gateway:8080", client=client)
        snapshot = retriever.search_jobs_for_chat(
            SearchJobsToolCall(
                query="it",
                related_queries=("developer",),
                salary_min=30_000_000,
            ),
            limit=5,
        )

    # Must exclude negotiable "newxyz" and keep "Senior Backend Developer"
    assert [c.title for c in snapshot.cards] == ["Senior Backend Developer"]
    assert snapshot.applied_salary_min == 30_000_000
    assert "developer" in snapshot.used_related_queries
    # Never drops salaryMin during expansion
    assert all(p.get("salaryMin") == "30000000" for p in calls)


def test_search_jobs_never_drops_domain_query_when_no_matches() -> None:
    calls: list[dict[str, str]] = []

    def upstream(request: httpx.Request) -> httpx.Response:
        calls.append(dict(request.url.params))
        return httpx.Response(
            200,
            headers={"content-type": "application/json"},
            stream=httpx.ByteStream(
                json.dumps(
                    {"data": {"items": [], "total": 0, "source": "ELASTICSEARCH"}}
                ).encode()
            ),
        )

    with httpx.Client(transport=httpx.MockTransport(upstream)) as client:
        retriever = CandidateContextRetriever("http://api-gateway:8080", client=client)
        snapshot = retriever.search_jobs_for_chat(
            SearchJobsToolCall(query="cobol", salary_min=30_000_000),
            limit=5,
        )

    assert snapshot.cards == ()
    assert snapshot.total == 0
    assert all(p.get("q") == "cobol" for p in calls)


def test_search_jobs_composes_multi_keyword_applied_query_when_expanded() -> None:
    def upstream(request: httpx.Request) -> httpx.Response:
        q = request.url.params.get("q", "")
        if q == "javascript":
            items = [{
                "id": str(JOB_ID_1),
                "title": "Odoo Fullstack Developer",
                "companyName": "Global AI",
                "location": "Hà Nội",
                "jobType": "FULL_TIME",
                "isNegotiable": True,
                "currency": "VND",
                "skills": ["JavaScript"],
            }]
            total = 2
        elif q == "typescript":
            items = [{
                "id": str(JOB_ID_2),
                "title": "Fullstack TypeScript Developer",
                "companyName": "Sao Mai Learning",
                "location": "Hà Nội",
                "jobType": "REMOTE",
                "isNegotiable": False,
                "salaryMin": "20000000",
                "salaryMax": "34000000",
                "currency": "VND",
                "skills": ["TypeScript", "React"],
            }]
            total = 15
        elif q == "javascript, typescript":
            items = [{
                "id": str(JOB_ID_1),
                "title": "Odoo Fullstack Developer",
                "companyName": "Global AI",
                "location": "Hà Nội",
                "jobType": "FULL_TIME",
                "isNegotiable": True,
                "currency": "VND",
                "skills": ["JavaScript"],
            }]
            total = 17
        else:
            items = []
            total = 0
        return httpx.Response(
            200,
            headers={"content-type": "application/json"},
            stream=httpx.ByteStream(
                json.dumps({"data": {"items": items, "total": total, "source": "ELASTICSEARCH"}}).encode()
            ),
        )

    with httpx.Client(transport=httpx.MockTransport(upstream)) as client:
        retriever = CandidateContextRetriever("http://api-gateway:8080", client=client)
        snapshot = retriever.search_jobs_for_chat(
            SearchJobsToolCall(query="javascript", related_queries=("typescript", "react")),
            limit=5,
        )

    assert len(snapshot.cards) == 2
    assert snapshot.applied_query == "javascript, typescript"
    assert snapshot.total == 17
