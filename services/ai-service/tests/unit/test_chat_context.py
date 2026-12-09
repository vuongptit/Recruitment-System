from __future__ import annotations

import json
from uuid import UUID

import httpx

from app.chat_context import CandidateContextRetriever

USER_ID = UUID("10000000-0000-4000-8000-000000000001")


def response(data: object) -> httpx.Response:
    return httpx.Response(
        200,
        headers={"content-type": "application/json"},
        stream=httpx.ByteStream(json.dumps({"data": data}).encode()),
    )


def test_retrieves_guidance_and_projects_only_the_verified_profile() -> None:
    def upstream(request: httpx.Request) -> httpx.Response:
        assert request.url.path == f"/profile/{USER_ID}"
        assert request.headers["authorization"] == "Bearer candidate-token"
        return response(
            {
                "userId": str(USER_ID),
                "phone": "private phone",
                "address": "private address",
                "completionPercent": 60,
                "missingSections": ["educations"],
                "skills": [{"id": "private-id", "name": "Java"}],
            }
        )

    with httpx.Client(transport=httpx.MockTransport(upstream)) as client:
        context = CandidateContextRetriever(
            "http://api-gateway", client=client
        ).retrieve(
            USER_ID,
            "candidate-token",
            "Hồ sơ của tôi thiếu mục nào trước khi ứng tuyển?",
        )

    assert context.facts["profile"]["completionPercent"] == 60
    assert context.facts["profile"]["skills"] == [{"name": "Java"}]
    assert "applications" in context.guides
    assert "private" not in context.prompt()
    assert "candidate-token" not in context.prompt()


def test_mismatched_profile_and_redirect_are_unavailable() -> None:
    requests: list[str] = []

    def upstream(request: httpx.Request) -> httpx.Response:
        requests.append(request.url.path)
        if request.url.path.startswith("/profile/"):
            return response({"userId": "different-account", "headline": "other data"})
        return httpx.Response(302, headers={"location": "https://untrusted.example/"})

    with httpx.Client(
        transport=httpx.MockTransport(upstream), follow_redirects=True
    ) as client:
        context = CandidateContextRetriever(
            "http://api-gateway", client=client
        ).retrieve(
            USER_ID, "candidate-token", "Hồ sơ của tôi và lịch phỏng vấn sắp tới"
        )
    assert requests == [f"/profile/{USER_ID}", "/interviews/my"]
    assert context.facts == {}
    assert context.unavailable == ["profile", "interviews"]
    assert "other data" not in context.prompt()


def test_short_follow_up_reuses_the_relevant_guide() -> None:
    transport = httpx.MockTransport(lambda _: response(None))
    with httpx.Client(transport=transport) as client:
        retriever = CandidateContextRetriever("http://api-gateway", client=client)
        context = retriever.retrieve(
            USER_ID, "candidate-token", "Nói rõ hơn?", "Tôi tạo CV như thế nào?"
        )

    assert context.sources == ("cvs",)


def test_public_job_search_uses_no_candidate_bearer() -> None:
    def upstream(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/jobs/search"
        assert request.url.params["q"] == "Java"
        assert "authorization" not in request.headers
        return response({"items": [{"title": "Java Developer", "id": "internal-id"}]})

    with httpx.Client(transport=httpx.MockTransport(upstream)) as client:
        context = CandidateContextRetriever(
            "http://api-gateway", client=client
        ).retrieve(USER_ID, "candidate-token", "Tìm việc Java")
    assert context.facts["jobs"]["items"] == [{"title": "Java Developer"}]
    assert "internal-id" not in context.prompt()


def test_reviews_online_cv_without_contact_or_file_references() -> None:
    cv_id = "20000000-0000-4000-8000-000000000001"

    def upstream(request: httpx.Request) -> httpx.Response:
        assert request.headers["authorization"] == "Bearer candidate-token"
        if request.url.path == "/profile/cvs":
            return response([{"id": cv_id, "type": "ONLINE", "isDefault": True}])
        assert request.url.path == f"/profile/cvs/{cv_id}/builder"
        return response(
            {
                "userId": str(USER_ID),
                "fileId": "private ref",
                "contentJson": {
                    "contact": "private contact",
                    "sections": [
                        {"title": "Kỹ năng", "text": "Python"},
                        {"title": "Liên hệ", "text": "private section"},
                    ],
                },
            }
        )

    with httpx.Client(transport=httpx.MockTransport(upstream)) as client:
        context = CandidateContextRetriever(
            "http://api-gateway", client=client
        ).retrieve(USER_ID, "candidate-token", "Nhận xét CV của tôi")
    assert "Python" in context.prompt()
    assert "private" not in context.prompt()
