"""Multi-role read-only chatbot orchestration with hybrid search, streaming & fenced locks."""

from __future__ import annotations

from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, replace
from threading import Event, Thread
from typing import TypeAlias
from uuid import UUID

import httpx

from app.chat_context import (
    CandidateContext,
    CandidateContextRetriever,
    JobSearchSnapshot,
    normalize_question,
)
from app.chat_guide import search_guides
from app.chat_provider import (
    MAXIMUM_ANSWER_BYTES,
    MAXIMUM_ANSWER_CHARACTERS,
    ChatProvider,
    ChatProviderUnavailable,
    ChatText,
)
from app.chat_recommendation import (
    CandidateJobRecommendationClient,
    JobRecommendationCard,
    JobRecommendationSnapshot,
    JobRecommendationSource,
    JobRecommendationUnavailable,
    format_job_recommendation_unavailable,
    format_job_recommendations,
    format_job_search_cards,
    serialize_job_cards,
)
from app.chat_store import (
    ChatSessionFenceLost,
    ChatStore,
    ChatStoreUnavailable,
    ChatTurn,
)
from app.chat_tools import (
    GetJobMarketStatsToolCall,
    GetMyPortalDataToolCall,
    MyJobRecommendationIntent,
    SearchCompaniesToolCall,
    SearchJobsToolCall,
)
from app.database import MatchRepository
from app.errors import ServiceError


@dataclass(frozen=True, slots=True)
class ChatResult:
    answer: str
    sources: tuple[str, ...] = ()
    jobs: tuple[dict[str, Any], ...] = ()
    search_meta: dict[str, Any] | None = None


@dataclass(frozen=True, slots=True)
class ChatStatusEvent:
    phase: str
    detail: str = ""


@dataclass(frozen=True, slots=True)
class ChatDeltaEvent:
    text: str


@dataclass(frozen=True, slots=True)
class ChatJobsEvent:
    jobs: tuple[dict[str, Any], ...]
    search_meta: dict[str, Any] | None = None


@dataclass(frozen=True, slots=True)
class ChatDoneEvent:
    session_id: UUID
    sources: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class ChatErrorEvent:
    code: str
    message: str
    retry_after_seconds: int | None = None


ChatStreamEvent: TypeAlias = (
    ChatStatusEvent
    | ChatDeltaEvent
    | ChatJobsEvent
    | ChatDoneEvent
    | ChatErrorEvent
)


_RECOMMENDATION_HISTORY_MARKER = (
    "You requested personalized job suggestions. "
    "Use the Suitable Jobs screen for current results and details."
)
_CONTEXT_HISTORY_MARKER = "Answered using current CareerHub data or guidance."
_NO_DATA_NOTICE = (
    "KHÔNG CÓ DỮ LIỆU: Hệ thống CareerHub hiện không có dữ liệu khớp yêu cầu này. "
    "Tuyệt đối không tự bịa hoặc ước lượng số liệu, mức lương, tin tuyển dụng hay công ty."
)


def _search_history_marker(
    call: SearchJobsToolCall,
    search_meta: dict[str, Any] | None,
) -> str:
    parts: list[str] = []
    if call.query:
        parts.append(f"query={call.query}")
    if call.location:
        parts.append(f"location={call.location}")
    if call.salary_min is not None:
        parts.append(f"salaryMin={call.salary_min}")
    if call.salary_max is not None:
        parts.append(f"salaryMax={call.salary_max}")
    if call.job_type is not None:
        parts.append(f"jobType={call.job_type.value}")
    if search_meta and isinstance(search_meta.get("total"), int):
        parts.append(f"total={search_meta['total']}")
    if not parts:
        return _CONTEXT_HISTORY_MARKER
    return f"{_CONTEXT_HISTORY_MARKER} [Previous search filters: {', '.join(parts)}]"


class ChatService:
    def __init__(
        self,
        store: ChatStore,
        provider: ChatProvider,
        recommendation_client: CandidateJobRecommendationClient | None = None,
        *,
        context_retriever: CandidateContextRetriever | None = None,
        match_repository: MatchRepository | None = None,
        session_lease_renewal_seconds: float | None = None,
    ) -> None:
        if session_lease_renewal_seconds is not None and (
            isinstance(session_lease_renewal_seconds, bool)
            or session_lease_renewal_seconds <= 0
        ):
            raise ValueError("session lease renewal interval is invalid")
        self._store = store
        self._provider = provider
        self._recommendation_client = recommendation_client
        self._context_retriever = context_retriever
        self._match_repository = match_repository
        self._session_lease_renewal_seconds = session_lease_renewal_seconds

    def reply(
        self,
        user_id: UUID,
        session_id: UUID,
        message: str,
        *,
        access_token: str | None = None,
        user_role: str = "CANDIDATE",
    ) -> ChatResult:
        lock_token = self._acquire_rate_and_lock(user_id, session_id)
        lease = _SessionLease(
            self._store,
            user_id,
            session_id,
            lock_token,
            self._session_lease_renewal_seconds,
        )
        try:
            lease.start()
            history = self._store.load_history(user_id, session_id)
            result, history_answer = self._answer(
                user_id, history, message, access_token, user_role=user_role
            )
            lease.ensure_owned()
            self._store.append_turn(
                user_id,
                session_id,
                lock_token,
                ChatTurn(user_message=message, assistant_message=history_answer),
            )
            return result
        except ChatProviderUnavailable as error:
            raise ServiceError(
                status_code=503,
                code="CHAT_PROVIDER_UNAVAILABLE",
                message="The recruitment assistant is temporarily unavailable",
            ) from error
        except ChatSessionFenceLost as error:
            raise ServiceError(
                status_code=409,
                code="CHAT_SESSION_BUSY",
                message="This chat session changed; retry the request",
            ) from error
        except ChatStoreUnavailable as error:
            raise self._history_unavailable() from error
        finally:
            lease.stop()
            self._release_lock_best_effort(user_id, session_id, lock_token)

    def start_stream(
        self,
        user_id: UUID,
        session_id: UUID,
        message: str,
        *,
        access_token: str | None = None,
        user_role: str = "CANDIDATE",
        cancel_event: Event | None = None,
    ) -> Iterator[ChatStreamEvent]:
        """Validate rate & acquire lock synchronously BEFORE opening SSE response."""
        lock_token = self._acquire_rate_and_lock(user_id, session_id)
        return self._run_stream(
            user_id=user_id,
            session_id=session_id,
            message=message,
            lock_token=lock_token,
            access_token=access_token,
            user_role=user_role,
            cancel_event=cancel_event or Event(),
        )

    def _run_stream(
        self,
        *,
        user_id: UUID,
        session_id: UUID,
        message: str,
        lock_token: str,
        access_token: str | None,
        user_role: str,
        cancel_event: Event,
    ) -> Iterator[ChatStreamEvent]:
        lease = _SessionLease(
            self._store,
            user_id,
            session_id,
            lock_token,
            self._session_lease_renewal_seconds,
        )
        try:
            lease.start()
            history = self._store.load_history(user_id, session_id)
            if cancel_event.is_set():
                return

            yield ChatStatusEvent(phase="analyzing")
            normalized_role = user_role.upper()
            use_tools = (
                self._context_retriever is not None and access_token is not None
            )
            tool_enabled = (
                self._recommendation_client is not None
                and access_token is not None
                and normalized_role == "CANDIDATE"
            )

            guides = search_guides(normalize_question(message), role=normalized_role)
            guide_ctx = (
                CandidateContext(guides={g.source: g.text for g in guides})
                if guides
                else None
            )

            stream_decide_fn = getattr(self._provider, "stream_decide", None)
            if callable(stream_decide_fn):
                context_text = (
                    guide_ctx.prompt() if guide_ctx is not None else None
                )
                streamed_chunks: list[str] = []
                decision = None
                for item in stream_decide_fn(
                    history,
                    message,
                    recommendation_tool_enabled=tool_enabled,
                    context=context_text,
                    tools_enabled=use_tools,
                    user_role=normalized_role,
                ):
                    if cancel_event.is_set():
                        return
                    if isinstance(item, str):
                        streamed_chunks.append(item)
                        yield ChatDeltaEvent(text=item)
                    else:
                        decision = item
                        break
                if decision is None:
                    if cancel_event.is_set():
                        return
                    answer = "".join(streamed_chunks).strip()
                    if not answer:
                        raise ChatProviderUnavailable("chat provider empty stream")
                    lease.ensure_owned()
                    sources = _public_sources(guide_ctx.sources) if guide_ctx else ()
                    history_msg = (
                        _CONTEXT_HISTORY_MARKER if guide_ctx else answer
                    )
                    self._store.append_turn(
                        user_id,
                        session_id,
                        lock_token,
                        ChatTurn(user_message=message, assistant_message=history_msg),
                    )
                    yield ChatDoneEvent(session_id=session_id, sources=sources)
                    return
            else:
                decision = self._decide_initial(
                    history=history,
                    message=message,
                    recommendation_tool_enabled=tool_enabled,
                    tools_enabled=use_tools,
                    user_role=normalized_role,
                    guide_context=guide_ctx,
                )
                if cancel_event.is_set():
                    return

                if isinstance(decision, ChatText):
                    yield ChatDeltaEvent(text=decision.answer)
                    if cancel_event.is_set():
                        return
                    lease.ensure_owned()
                    sources = _public_sources(guide_ctx.sources) if guide_ctx else ()
                    history_msg = (
                        _CONTEXT_HISTORY_MARKER if guide_ctx else decision.answer
                    )
                    self._store.append_turn(
                        user_id,
                        session_id,
                        lock_token,
                        ChatTurn(user_message=message, assistant_message=history_msg),
                    )
                    yield ChatDoneEvent(session_id=session_id, sources=sources)
                    return

            if isinstance(decision, MyJobRecommendationIntent) and tool_enabled:
                assert access_token is not None
                yield ChatStatusEvent(phase="loading_recommendations")
                yield from self._stream_recommendations(
                    user_id=user_id,
                    session_id=session_id,
                    lock_token=lock_token,
                    lease=lease,
                    history=history,
                    message=message,
                    access_token=access_token,
                    user_role=normalized_role,
                    cancel_event=cancel_event,
                )
                return

            if isinstance(decision, SearchJobsToolCall) and use_tools:
                assert self._context_retriever is not None
                assert access_token is not None
                detail = decision.query or decision.location or ""
                yield ChatStatusEvent(phase="searching_jobs", detail=detail)
                yield from self._stream_search_jobs(
                    user_id=user_id,
                    session_id=session_id,
                    lock_token=lock_token,
                    lease=lease,
                    history=history,
                    message=message,
                    access_token=access_token,
                    user_role=normalized_role,
                    call=decision,
                    guides=guide_ctx,
                    cancel_event=cancel_event,
                )
                return

            if isinstance(decision, SearchCompaniesToolCall) and use_tools:
                assert self._context_retriever is not None
                yield ChatStatusEvent(phase="searching_companies", detail=decision.query)
                yield from self._stream_search_companies(
                    user_id=user_id,
                    session_id=session_id,
                    lock_token=lock_token,
                    lease=lease,
                    history=history,
                    message=message,
                    user_role=normalized_role,
                    call=decision,
                    guides=guide_ctx,
                    cancel_event=cancel_event,
                )
                return

            if isinstance(decision, GetJobMarketStatsToolCall) and use_tools:
                detail = decision.location or decision.query or ""
                yield ChatStatusEvent(phase="loading_stats", detail=detail)
                yield from self._stream_market_stats(
                    user_id=user_id,
                    session_id=session_id,
                    lock_token=lock_token,
                    lease=lease,
                    history=history,
                    message=message,
                    user_role=normalized_role,
                    call=decision,
                    guides=guide_ctx,
                    cancel_event=cancel_event,
                )
                return

            if (
                isinstance(decision, GetMyPortalDataToolCall)
                and use_tools
                and normalized_role == "CANDIDATE"
            ):
                assert self._context_retriever is not None
                assert access_token is not None
                yield ChatStatusEvent(phase="loading_profile")
                yield from self._stream_portal_data(
                    user_id=user_id,
                    session_id=session_id,
                    lock_token=lock_token,
                    lease=lease,
                    history=history,
                    message=message,
                    access_token=access_token,
                    user_role=normalized_role,
                    call=decision,
                    guides=guide_ctx,
                    cancel_event=cancel_event,
                )
                return

            raise ChatProviderUnavailable("chat provider invalid response")
        except ChatProviderUnavailable:
            if not cancel_event.is_set():
                yield ChatErrorEvent(
                    code="CHAT_PROVIDER_UNAVAILABLE",
                    message="The recruitment assistant is temporarily unavailable",
                )
        except ChatSessionFenceLost:
            if not cancel_event.is_set():
                yield ChatErrorEvent(
                    code="CHAT_SESSION_BUSY",
                    message="This chat session changed; retry the request",
                )
        except ChatStoreUnavailable:
            if not cancel_event.is_set():
                yield ChatErrorEvent(
                    code="CHAT_HISTORY_UNAVAILABLE",
                    message="Chat history is temporarily unavailable",
                )
        finally:
            lease.stop()
            self._release_lock_best_effort(user_id, session_id, lock_token)

    def _acquire_rate_and_lock(self, user_id: UUID, session_id: UUID) -> str:
        try:
            rate = self._store.consume_rate(user_id)
        except ChatStoreUnavailable as error:
            raise self._history_unavailable() from error
        if not rate.allowed:
            retry_after = max(1, rate.retry_after_seconds)
            raise ServiceError(
                status_code=429,
                code="CHAT_RATE_LIMITED",
                message="Too many chat requests; retry later",
                details={"retryAfterSeconds": retry_after},
                headers={"Retry-After": str(retry_after)},
            )
        try:
            lock_token = self._store.acquire_session(user_id, session_id)
        except ChatStoreUnavailable as error:
            raise self._history_unavailable() from error
        if lock_token is None:
            raise ServiceError(
                status_code=409,
                code="CHAT_SESSION_BUSY",
                message="This chat session is processing another request",
            )
        return lock_token

    def _release_lock_best_effort(
        self, user_id: UUID, session_id: UUID, lock_token: str
    ) -> None:
        try:
            self._store.release_session(user_id, session_id, lock_token)
        except ChatStoreUnavailable:
            pass

    def _decide_initial(
        self,
        *,
        history: tuple[ChatTurn, ...],
        message: str,
        recommendation_tool_enabled: bool,
        tools_enabled: bool,
        user_role: str,
        guide_context: CandidateContext | None,
    ):
        if not tools_enabled:
            if guide_context is not None and user_role != "CANDIDATE":
                return self._provider.decide(
                    history,
                    message,
                    recommendation_tool_enabled=False,
                    context=guide_context.prompt(),
                    user_role=user_role,
                )
            return self._provider.decide(
                history,
                message,
                recommendation_tool_enabled=recommendation_tool_enabled,
            )
        return self._provider.decide(
            history,
            message,
            recommendation_tool_enabled=recommendation_tool_enabled,
            context=guide_context.prompt() if guide_context else None,
            tools_enabled=True,
            user_role=user_role,
        )

    def _answer(
        self,
        user_id: UUID,
        history: tuple[ChatTurn, ...],
        message: str,
        access_token: str | None,
        *,
        user_role: str = "CANDIDATE",
    ) -> tuple[ChatResult, str]:
        normalized_role = user_role.upper()
        use_tools = self._context_retriever is not None and access_token is not None
        tool_enabled = (
            self._recommendation_client is not None
            and access_token is not None
            and normalized_role == "CANDIDATE"
        )

        if use_tools:
            assert self._context_retriever is not None
            assert access_token is not None
            guides = search_guides(normalize_question(message), role=normalized_role)
            guide_ctx = (
                CandidateContext(guides={g.source: g.text for g in guides})
                if guides
                else None
            )
            decision = self._decide_initial(
                history=history,
                message=message,
                recommendation_tool_enabled=tool_enabled,
                tools_enabled=True,
                user_role=normalized_role,
                guide_context=guide_ctx,
            )
            if isinstance(decision, ChatText):
                sources = _public_sources(guide_ctx.sources) if guide_ctx else ()
                marker = _CONTEXT_HISTORY_MARKER if guide_ctx else decision.answer
                return ChatResult(decision.answer, sources), marker
            if isinstance(decision, MyJobRecommendationIntent) and tool_enabled:
                return (
                    self._recommend(
                        user_id,
                        message,
                        access_token,
                        history,
                        guide_ctx,
                        user_role=normalized_role,
                    ),
                    _RECOMMENDATION_HISTORY_MARKER,
                )
            if isinstance(decision, SearchJobsToolCall):
                result = self._execute_search_jobs(
                    user_id=user_id,
                    message=message,
                    access_token=access_token,
                    history=history,
                    user_role=normalized_role,
                    call=decision,
                    guides=guide_ctx,
                )
                return result, _search_history_marker(decision, result.search_meta)
            if isinstance(decision, SearchCompaniesToolCall):
                return (
                    self._execute_search_companies(
                        message=message,
                        history=history,
                        user_role=normalized_role,
                        call=decision,
                        guides=guide_ctx,
                    ),
                    _CONTEXT_HISTORY_MARKER,
                )
            if isinstance(decision, GetJobMarketStatsToolCall):
                return (
                    self._execute_market_stats(
                        message=message,
                        history=history,
                        user_role=normalized_role,
                        call=decision,
                        guides=guide_ctx,
                    ),
                    _CONTEXT_HISTORY_MARKER,
                )
            if (
                isinstance(decision, GetMyPortalDataToolCall)
                and normalized_role == "CANDIDATE"
            ):
                return (
                    self._execute_portal_data(
                        user_id=user_id,
                        message=message,
                        access_token=access_token,
                        history=history,
                        user_role=normalized_role,
                        call=decision,
                        guides=guide_ctx,
                    ),
                    _CONTEXT_HISTORY_MARKER,
                )
            raise ChatProviderUnavailable("chat provider invalid response")

        # Legacy path when context_retriever is None (keeps existing unit tests 100% intact)
        decision = self._provider.decide(
            history, message, recommendation_tool_enabled=tool_enabled
        )
        if isinstance(decision, ChatText):
            return ChatResult(decision.answer), decision.answer
        if isinstance(decision, MyJobRecommendationIntent) and tool_enabled:
            assert access_token is not None
            return (
                self._recommend(
                    user_id,
                    message,
                    access_token,
                    history,
                    user_role=normalized_role,
                ),
                _RECOMMENDATION_HISTORY_MARKER,
            )
        raise ChatProviderUnavailable("chat provider invalid response")

    def _prepare_search_jobs_evidence(
        self,
        *,
        user_id: UUID,
        access_token: str,
        user_role: str,
        call: SearchJobsToolCall,
        guides: CandidateContext | None,
    ) -> tuple[
        CandidateContext,
        tuple[JobRecommendationCard, ...],
        tuple[str, ...],
        dict[str, Any] | None,
    ]:
        assert self._context_retriever is not None
        context = CandidateContext(guides=dict(guides.guides) if guides else {})
        cards: tuple[JobRecommendationCard, ...] = ()
        sources: list[str] = ["jobs"]

        needs_profile = call.match_with_my_profile and user_role == "CANDIDATE"
        portal_result: tuple[dict[str, object], list[str], UUID | None] | None = None

        if needs_profile:
            with ThreadPoolExecutor(max_workers=2) as pool:
                search_fut = pool.submit(
                    self._context_retriever.search_jobs_for_chat, call, limit=5
                )
                portal_fut = pool.submit(
                    self._context_retriever.fetch_portal_topics,
                    user_id,
                    access_token,
                    ("profile", "cvs"),
                )
                try:
                    snapshot = search_fut.result()
                    cards = snapshot.cards
                except (httpx.HTTPError, ValueError, KeyError, TypeError):
                    context.unavailable.append("jobs")
                    context.facts["jobs"] = {
                        "hasData": False,
                        "noDataNotice": _NO_DATA_NOTICE,
                        "items": [],
                    }
                    return context, (), ("jobs",), None
                portal_result = portal_fut.result()
        else:
            try:
                snapshot = self._context_retriever.search_jobs_for_chat(call, limit=5)
                cards = snapshot.cards
            except (httpx.HTTPError, ValueError, KeyError, TypeError):
                context.unavailable.append("jobs")
                context.facts["jobs"] = {
                    "hasData": False,
                    "noDataNotice": _NO_DATA_NOTICE,
                    "items": [],
                }
                return context, (), ("jobs",), None

        profile_skills: set[str] = set()
        if portal_result is not None:
            portal_facts, portal_unavail, default_cv_id = portal_result
            context.facts.update(portal_facts)
            context.unavailable.extend(portal_unavail)
            if "profile" in portal_facts:
                sources.append("profile")
            profile = portal_facts.get("profile")
            if isinstance(profile, dict):
                raw_skills = profile.get("skills", [])
                if isinstance(raw_skills, list):
                    profile_skills = {
                        normalize_question(skill["name"])
                        for skill in raw_skills
                        if isinstance(skill, dict) and isinstance(skill.get("name"), str)
                    }
            if (
                default_cv_id is not None
                and self._match_repository is not None
                and cards
            ):
                job_uuids = [UUID(card.job_id) for card in cards]
                batch_scores = self._match_repository.calculate_batch(
                    default_cv_id, job_uuids
                )
                scored_cards: list[tuple[float, int, JobRecommendationCard]] = []
                for idx, card in enumerate(cards):
                    vec_score = batch_scores.get(UUID(card.job_id))
                    updated_card = (
                        replace(card, score=vec_score) if vec_score is not None else card
                    )
                    skill_hits = sum(
                        1
                        for s in card.skills
                        if normalize_question(s) in profile_skills
                    )
                    rank_key = (vec_score or 0.0) + (0.08 * skill_hits)
                    scored_cards.append((rank_key, -idx, updated_card))
                scored_cards.sort(key=lambda item: (item[0], item[1]), reverse=True)
                cards = tuple(item[2] for item in scored_cards)

        context.facts["jobs"] = {
            "hasData": bool(cards),
            **({"noDataNotice": _NO_DATA_NOTICE} if not cards else {}),
            "searchCriteria": {
                "query": call.query,
                "relatedQueriesUsed": list(snapshot.used_related_queries),
                "skills": list(call.skills),
                "location": call.location,
                "jobType": call.job_type.value if call.job_type else None,
                "salaryMin": call.salary_min,
                "salaryMax": call.salary_max,
                "experienceYears": call.experience_years,
                "matchWithMyProfile": call.match_with_my_profile,
            },
            "relaxedFilters": snapshot.relaxed,
            "total": snapshot.total,
            "items": [
                {
                    "title": card.title,
                    "companyName": card.company_name,
                    "location": card.location,
                    "jobType": card.job_type.value,
                    "skills": list(card.skills),
                    "cvSimilarityPercent": (
                        round(card.score * 100) if card.score is not None else None
                    ),
                    "matchedProfileSkills": [
                        skill
                        for skill in card.skills
                        if normalize_question(skill) in profile_skills
                    ]
                    if profile_skills
                    else [],
                }
                for card in cards
            ],
        }
        search_meta: dict[str, Any] = {
            "query": snapshot.applied_query,
            "location": snapshot.applied_location,
            "salaryMin": snapshot.applied_salary_min,
            "salaryMax": snapshot.applied_salary_max,
            "jobType": snapshot.applied_job_type,
            "total": snapshot.total,
        }
        return (
            context,
            cards,
            _public_sources(tuple(dict.fromkeys(sources))),
            search_meta,
        )

    def _execute_search_jobs(
        self,
        *,
        user_id: UUID,
        message: str,
        access_token: str,
        history: tuple[ChatTurn, ...],
        user_role: str,
        call: SearchJobsToolCall,
        guides: CandidateContext | None,
    ) -> ChatResult:
        context, cards, sources, search_meta = self._prepare_search_jobs_evidence(
            user_id=user_id,
            access_token=access_token,
            user_role=user_role,
            call=call,
            guides=guides,
        )
        listing = format_job_search_cards(cards, message, keyword=call.query)
        try:
            decision = self._provider.decide(
                history,
                message,
                recommendation_tool_enabled=False,
                context=context.prompt(),
                user_role=user_role,
            )
        except ChatProviderUnavailable:
            if listing:
                return ChatResult(
                    listing,
                    sources,
                    serialize_job_cards(cards, message, limit=5),
                    search_meta,
                )
            raise
        serialized_jobs = serialize_job_cards(cards, message, limit=5) if cards else ()
        if isinstance(decision, ChatText):
            if listing:
                combined = f"{decision.answer}\n\n{listing}"
                if (
                    len(combined) <= MAXIMUM_ANSWER_CHARACTERS
                    and len(combined.encode("utf-8")) <= MAXIMUM_ANSWER_BYTES
                ):
                    return ChatResult(combined, sources, serialized_jobs, search_meta)
                return ChatResult(listing, sources, serialized_jobs, search_meta)
            return ChatResult(decision.answer, sources, serialized_jobs, search_meta)
        if listing:
            return ChatResult(listing, sources, serialized_jobs, search_meta)
        raise ChatProviderUnavailable("chat provider invalid response")

    def _stream_search_jobs(
        self,
        *,
        user_id: UUID,
        session_id: UUID,
        lock_token: str,
        lease: _SessionLease,
        history: tuple[ChatTurn, ...],
        message: str,
        access_token: str,
        user_role: str,
        call: SearchJobsToolCall,
        guides: CandidateContext | None,
        cancel_event: Event,
    ) -> Iterator[ChatStreamEvent]:
        if call.match_with_my_profile and user_role == "CANDIDATE":
            yield ChatStatusEvent(phase="loading_profile")
        context, cards, sources, search_meta = self._prepare_search_jobs_evidence(
            user_id=user_id,
            access_token=access_token,
            user_role=user_role,
            call=call,
            guides=guides,
        )
        if cancel_event.is_set():
            return
        serialized_jobs = serialize_job_cards(cards, message, limit=5) if cards else ()
        history_marker = _search_history_marker(call, search_meta)
        yield ChatStatusEvent(phase="generating")
        emitted_any = False
        try:
            for chunk in self._stream_text_or_fallback(
                history, message, context=context.prompt(), user_role=user_role
            ):
                if cancel_event.is_set():
                    return
                emitted_any = True
                yield ChatDeltaEvent(text=chunk)
        except ChatProviderUnavailable:
            if serialized_jobs and not emitted_any:
                fallback_intro = (
                    f"Tìm thấy {len(serialized_jobs)} việc làm phù hợp:"
                    if not call.query
                    else f'Tìm thấy {len(serialized_jobs)} việc làm liên quan đến "{call.query}":'
                )
                yield ChatDeltaEvent(text=fallback_intro)
                yield ChatJobsEvent(jobs=serialized_jobs, search_meta=search_meta)
                lease.ensure_owned()
                self._store.append_turn(
                    user_id,
                    session_id,
                    lock_token,
                    ChatTurn(user_message=message, assistant_message=history_marker),
                )
                yield ChatDoneEvent(session_id=session_id, sources=sources)
                return
            raise

        if cancel_event.is_set():
            return
        if serialized_jobs:
            yield ChatJobsEvent(jobs=serialized_jobs, search_meta=search_meta)
        lease.ensure_owned()
        self._store.append_turn(
            user_id,
            session_id,
            lock_token,
            ChatTurn(user_message=message, assistant_message=history_marker),
        )
        yield ChatDoneEvent(session_id=session_id, sources=sources)

    def _build_companies_context(
        self, call: SearchCompaniesToolCall, guides: CandidateContext | None
    ) -> CandidateContext:
        assert self._context_retriever is not None
        context = CandidateContext(guides=dict(guides.guides) if guides else {})
        try:
            projected = self._context_retriever.search_companies_for_chat(
                call.query, limit=5
            )
            items = projected.get("items") if isinstance(projected, dict) else []
            has_data = isinstance(items, list) and len(items) > 0
            context.facts["companies"] = {
                "hasData": has_data,
                **({"noDataNotice": _NO_DATA_NOTICE} if not has_data else {}),
                **(projected if isinstance(projected, dict) else {"items": []}),
            }
        except (httpx.HTTPError, ValueError, KeyError, TypeError):
            context.unavailable.append("companies")
            context.facts["companies"] = {
                "hasData": False,
                "noDataNotice": _NO_DATA_NOTICE,
                "items": [],
            }
        return context

    def _execute_search_companies(
        self,
        *,
        message: str,
        history: tuple[ChatTurn, ...],
        user_role: str,
        call: SearchCompaniesToolCall,
        guides: CandidateContext | None,
    ) -> ChatResult:
        context = self._build_companies_context(call, guides)
        decision = self._provider.decide(
            history,
            message,
            recommendation_tool_enabled=False,
            context=context.prompt(),
            user_role=user_role,
        )
        if isinstance(decision, ChatText):
            return ChatResult(decision.answer, ("companies",))
        raise ChatProviderUnavailable("chat provider invalid response")

    def _stream_search_companies(
        self,
        *,
        user_id: UUID,
        session_id: UUID,
        lock_token: str,
        lease: _SessionLease,
        history: tuple[ChatTurn, ...],
        message: str,
        user_role: str,
        call: SearchCompaniesToolCall,
        guides: CandidateContext | None,
        cancel_event: Event,
    ) -> Iterator[ChatStreamEvent]:
        context = self._build_companies_context(call, guides)
        if cancel_event.is_set():
            return
        yield ChatStatusEvent(phase="generating")
        for chunk in self._stream_text_or_fallback(
            history, message, context=context.prompt(), user_role=user_role
        ):
            if cancel_event.is_set():
                return
            yield ChatDeltaEvent(text=chunk)
        if cancel_event.is_set():
            return
        lease.ensure_owned()
        self._store.append_turn(
            user_id,
            session_id,
            lock_token,
            ChatTurn(user_message=message, assistant_message=_CONTEXT_HISTORY_MARKER),
        )
        yield ChatDoneEvent(session_id=session_id, sources=("companies",))

    def _build_market_stats_context(
        self, call: GetJobMarketStatsToolCall, guides: CandidateContext | None
    ) -> CandidateContext:
        context = CandidateContext(guides=dict(guides.guides) if guides else {})
        stats_fn = (
            getattr(self._match_repository, "get_job_market_stats", None)
            if self._match_repository is not None
            else None
        )
        stats = (
            stats_fn(
                location=call.location,
                query=call.query,
                job_type=call.job_type.value if call.job_type else None,
            )
            if callable(stats_fn)
            else None
        )
        if not isinstance(stats, dict):
            context.unavailable.append("jobs")
            context.facts["marketStats"] = {
                "hasData": False,
                "noDataNotice": _NO_DATA_NOTICE,
                "filters": {
                    "location": call.location,
                    "query": call.query,
                    "jobType": call.job_type.value if call.job_type else None,
                },
            }
        else:
            has_data = bool(stats.get("hasData"))
            context.facts["marketStats"] = {
                **stats,
                **({"noDataNotice": _NO_DATA_NOTICE} if not has_data else {}),
                "filters": {
                    "location": call.location,
                    "query": call.query,
                    "jobType": call.job_type.value if call.job_type else None,
                },
            }
        return context

    def _execute_market_stats(
        self,
        *,
        message: str,
        history: tuple[ChatTurn, ...],
        user_role: str,
        call: GetJobMarketStatsToolCall,
        guides: CandidateContext | None,
    ) -> ChatResult:
        context = self._build_market_stats_context(call, guides)
        decision = self._provider.decide(
            history,
            message,
            recommendation_tool_enabled=False,
            context=context.prompt(),
            user_role=user_role,
        )
        if isinstance(decision, ChatText):
            return ChatResult(decision.answer, ("jobs",))
        raise ChatProviderUnavailable("chat provider invalid response")

    def _stream_market_stats(
        self,
        *,
        user_id: UUID,
        session_id: UUID,
        lock_token: str,
        lease: _SessionLease,
        history: tuple[ChatTurn, ...],
        message: str,
        user_role: str,
        call: GetJobMarketStatsToolCall,
        guides: CandidateContext | None,
        cancel_event: Event,
    ) -> Iterator[ChatStreamEvent]:
        context = self._build_market_stats_context(call, guides)
        if cancel_event.is_set():
            return
        yield ChatStatusEvent(phase="generating")
        for chunk in self._stream_text_or_fallback(
            history, message, context=context.prompt(), user_role=user_role
        ):
            if cancel_event.is_set():
                return
            yield ChatDeltaEvent(text=chunk)
        if cancel_event.is_set():
            return
        lease.ensure_owned()
        self._store.append_turn(
            user_id,
            session_id,
            lock_token,
            ChatTurn(user_message=message, assistant_message=_CONTEXT_HISTORY_MARKER),
        )
        yield ChatDoneEvent(session_id=session_id, sources=("jobs",))

    def _execute_portal_data(
        self,
        *,
        user_id: UUID,
        message: str,
        access_token: str,
        history: tuple[ChatTurn, ...],
        user_role: str,
        call: GetMyPortalDataToolCall,
        guides: CandidateContext | None,
    ) -> ChatResult:
        assert self._context_retriever is not None
        wants_cv_content = "cvs" in call.topics
        facts, unavailable, _ = self._context_retriever.fetch_portal_topics(
            user_id, access_token, call.topics, wants_cv_content=wants_cv_content
        )
        _annotate_empty_portal_facts(facts, unavailable)
        context = CandidateContext(
            facts=facts,
            guides=dict(guides.guides) if guides else {},
            unavailable=unavailable,
        )
        decision = self._provider.decide(
            history,
            message,
            recommendation_tool_enabled=False,
            context=context.prompt(),
            user_role=user_role,
        )
        if isinstance(decision, ChatText):
            return ChatResult(decision.answer, _public_sources(context.sources))
        raise ChatProviderUnavailable("chat provider invalid response")

    def _stream_portal_data(
        self,
        *,
        user_id: UUID,
        session_id: UUID,
        lock_token: str,
        lease: _SessionLease,
        history: tuple[ChatTurn, ...],
        message: str,
        access_token: str,
        user_role: str,
        call: GetMyPortalDataToolCall,
        guides: CandidateContext | None,
        cancel_event: Event,
    ) -> Iterator[ChatStreamEvent]:
        assert self._context_retriever is not None
        wants_cv_content = "cvs" in call.topics
        facts, unavailable, _ = self._context_retriever.fetch_portal_topics(
            user_id, access_token, call.topics, wants_cv_content=wants_cv_content
        )
        _annotate_empty_portal_facts(facts, unavailable)
        context = CandidateContext(
            facts=facts,
            guides=dict(guides.guides) if guides else {},
            unavailable=unavailable,
        )
        if cancel_event.is_set():
            return
        yield ChatStatusEvent(phase="generating")
        for chunk in self._stream_text_or_fallback(
            history, message, context=context.prompt(), user_role=user_role
        ):
            if cancel_event.is_set():
                return
            yield ChatDeltaEvent(text=chunk)
        if cancel_event.is_set():
            return
        lease.ensure_owned()
        self._store.append_turn(
            user_id,
            session_id,
            lock_token,
            ChatTurn(user_message=message, assistant_message=_CONTEXT_HISTORY_MARKER),
        )
        yield ChatDoneEvent(
            session_id=session_id, sources=_public_sources(context.sources)
        )

    def _recommend(
        self,
        user_id: UUID,
        message: str,
        access_token: str,
        history: tuple[ChatTurn, ...] = (),
        context: CandidateContext | None = None,
        *,
        user_role: str = "CANDIDATE",
    ) -> ChatResult:
        assert self._recommendation_client is not None
        try:
            snapshot = self._recommendation_client.recommend(access_token)
        except JobRecommendationUnavailable:
            return ChatResult(format_job_recommendation_unavailable(message))
        listing = format_job_recommendations(snapshot, message)
        if context is None or not snapshot.items:
            return ChatResult(listing)

        if self._context_retriever is not None and "profile" not in context.facts:
            portal_facts, _, _ = self._context_retriever.fetch_portal_topics(
                user_id, access_token, ("profile",)
            )
            context.facts.update(portal_facts)
        context.facts["recommendations"] = _recommendation_evidence(snapshot, context)
        try:
            decision = self._provider.decide(
                history,
                message,
                recommendation_tool_enabled=False,
                context=context.prompt(),
                user_role=user_role,
            )
        except ChatProviderUnavailable:
            return ChatResult(listing, ("recommendations",))
        if isinstance(decision, ChatText):
            combined = f"{decision.answer}\n\n{listing}"
            if (
                len(combined) <= MAXIMUM_ANSWER_CHARACTERS
                and len(combined.encode("utf-8")) <= MAXIMUM_ANSWER_BYTES
            ):
                return ChatResult(combined, ("recommendations",))
        return ChatResult(listing, ("recommendations",))

    def _stream_recommendations(
        self,
        *,
        user_id: UUID,
        session_id: UUID,
        lock_token: str,
        lease: _SessionLease,
        history: tuple[ChatTurn, ...],
        message: str,
        access_token: str,
        user_role: str,
        cancel_event: Event,
    ) -> Iterator[ChatStreamEvent]:
        assert self._recommendation_client is not None
        try:
            snapshot = self._recommendation_client.recommend(access_token)
        except JobRecommendationUnavailable:
            yield ChatDeltaEvent(text=format_job_recommendation_unavailable(message))
            lease.ensure_owned()
            self._store.append_turn(
                user_id,
                session_id,
                lock_token,
                ChatTurn(
                    user_message=message,
                    assistant_message=_RECOMMENDATION_HISTORY_MARKER,
                ),
            )
            yield ChatDoneEvent(session_id=session_id, sources=("recommendations",))
            return

        serialized_jobs = (
            serialize_job_cards(snapshot.items, message) if snapshot.items else ()
        )
        listing = format_job_recommendations(snapshot, message)
        if not snapshot.items or self._context_retriever is None:
            if serialized_jobs:
                yield ChatDeltaEvent(
                    text=f"Dưới đây là {len(serialized_jobs)} việc làm gợi ý cho hồ sơ của bạn:"
                )
                yield ChatJobsEvent(jobs=serialized_jobs)
            else:
                yield ChatDeltaEvent(text=listing)
            lease.ensure_owned()
            self._store.append_turn(
                user_id,
                session_id,
                lock_token,
                ChatTurn(
                    user_message=message,
                    assistant_message=_RECOMMENDATION_HISTORY_MARKER,
                ),
            )
            yield ChatDoneEvent(session_id=session_id, sources=("recommendations",))
            return

        portal_facts, _, _ = self._context_retriever.fetch_portal_topics(
            user_id, access_token, ("profile",)
        )
        ctx = CandidateContext(facts=portal_facts)
        ctx.facts["recommendations"] = _recommendation_evidence(snapshot, ctx)
        if cancel_event.is_set():
            return
        yield ChatStatusEvent(phase="generating")
        emitted_any = False
        try:
            for chunk in self._stream_text_or_fallback(
                history, message, context=ctx.prompt(), user_role=user_role
            ):
                if cancel_event.is_set():
                    return
                emitted_any = True
                yield ChatDeltaEvent(text=chunk)
        except ChatProviderUnavailable:
            if not emitted_any:
                if serialized_jobs:
                    yield ChatDeltaEvent(
                        text=f"Dưới đây là {len(serialized_jobs)} việc làm gợi ý cho hồ sơ của bạn:"
                    )
                    yield ChatJobsEvent(jobs=serialized_jobs)
                else:
                    yield ChatDeltaEvent(text=listing)
                lease.ensure_owned()
                self._store.append_turn(
                    user_id,
                    session_id,
                    lock_token,
                    ChatTurn(
                        user_message=message,
                        assistant_message=_RECOMMENDATION_HISTORY_MARKER,
                    ),
                )
                yield ChatDoneEvent(session_id=session_id, sources=("recommendations",))
                return
            raise

        if cancel_event.is_set():
            return
        if serialized_jobs:
            yield ChatJobsEvent(jobs=serialized_jobs)
        lease.ensure_owned()
        self._store.append_turn(
            user_id,
            session_id,
            lock_token,
            ChatTurn(
                user_message=message,
                assistant_message=_RECOMMENDATION_HISTORY_MARKER,
            ),
        )
        yield ChatDoneEvent(session_id=session_id, sources=("recommendations",))

    def _stream_text_or_fallback(
        self,
        history: tuple[ChatTurn, ...],
        message: str,
        *,
        context: str | None,
        user_role: str,
    ) -> Iterator[str]:
        stream_fn = getattr(self._provider, "stream_text", None)
        if callable(stream_fn):
            yield from stream_fn(
                history,
                message,
                context=context,
                user_role=user_role,
            )
            return
        decision = self._provider.decide(
            history,
            message,
            recommendation_tool_enabled=False,
            context=context,
            user_role=user_role,
        )
        if isinstance(decision, ChatText):
            yield decision.answer
            return
        raise ChatProviderUnavailable("chat provider invalid response")

    @staticmethod
    def _history_unavailable() -> ServiceError:
        return ServiceError(
            status_code=503,
            code="CHAT_HISTORY_UNAVAILABLE",
            message="Chat history is temporarily unavailable",
        )


_KNOWN_FRONTEND_SOURCES = frozenset(
    {
        "profile",
        "cvs",
        "applications",
        "interviews",
        "bookmarks",
        "jobs",
        "companies",
        "recommendations",
    }
)


def _public_sources(sources: tuple[str, ...]) -> tuple[str, ...]:
    return tuple(source for source in sources if source in _KNOWN_FRONTEND_SOURCES)


def _annotate_empty_portal_facts(
    facts: dict[str, object], unavailable: list[str]
) -> None:
    """Explicitly mark empty/unavailable portal data so the LLM never fabricates."""
    for topic, value in facts.items():
        if isinstance(value, dict) and "items" in value and value["items"] == []:
            value["hasData"] = False
            value["noDataNotice"] = _NO_DATA_NOTICE
    for missing_topic in unavailable:
        facts.setdefault(
            missing_topic,
            {"hasData": False, "noDataNotice": _NO_DATA_NOTICE},
        )


def _recommendation_evidence(
    snapshot: JobRecommendationSnapshot, context: CandidateContext
) -> dict[str, object]:
    profile = context.facts.pop("profile", {})
    skills = profile.get("skills", []) if isinstance(profile, dict) else []
    profile_skills = {
        normalize_question(skill["name"])
        for skill in skills
        if isinstance(skill, dict) and isinstance(skill.get("name"), str)
    }
    return {
        "source": snapshot.source.value,
        "rankingBasis": {
            JobRecommendationSource.AI: "Similarity between the default CV and jobs",
            JobRecommendationSource.PREFERENCES: "Saved preferences and recent jobs",
            JobRecommendationSource.LATEST: "Recent eligible jobs",
        }[snapshot.source],
        "jobs": [
            {
                "title": job.title,
                "company": job.company_name,
                "jobSkills": job.skills,
                "matchedProfileSkills": [
                    skill
                    for skill in job.skills
                    if normalize_question(skill) in profile_skills
                ]
                if snapshot.source == JobRecommendationSource.AI
                else [],
            }
            for job in snapshot.items
        ],
    }


class _SessionLease:
    """Keeps a fenced Redis lease alive while blocking providers are in flight."""

    def __init__(
        self,
        store: ChatStore,
        user_id: UUID,
        session_id: UUID,
        lock_token: str,
        renewal_seconds: float | None,
    ) -> None:
        self._store = store
        self._user_id = user_id
        self._session_id = session_id
        self._lock_token = lock_token
        self._renewal_seconds = renewal_seconds
        self._stop = Event()
        self._lost = Event()
        self._failure: ChatStoreUnavailable | ChatSessionFenceLost | None = None
        self._thread: Thread | None = None

    def start(self) -> None:
        if self._renewal_seconds is None:
            return
        self._thread = Thread(
            target=self._renew,
            name="candidate-chat-lease",
            daemon=True,
        )
        try:
            self._thread.start()
        except RuntimeError as error:
            self._thread = None
            raise ChatStoreUnavailable("Chat state is unavailable") from error

    def ensure_owned(self) -> None:
        if not self._lost.is_set():
            return
        if self._failure is not None:
            raise self._failure
        raise ChatSessionFenceLost("Chat session ownership was lost")

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join()

    def _renew(self) -> None:
        assert self._renewal_seconds is not None
        while not self._stop.wait(self._renewal_seconds):
            try:
                self._store.renew_session(
                    self._user_id,
                    self._session_id,
                    self._lock_token,
                )
            except ChatSessionFenceLost:
                self._failure = ChatSessionFenceLost("Chat session ownership was lost")
                self._lost.set()
                return
            except ChatStoreUnavailable:
                self._failure = ChatStoreUnavailable("Chat state is unavailable")
                self._lost.set()
                return
            except Exception:
                self._failure = ChatStoreUnavailable("Chat state is unavailable")
                self._lost.set()
                return
