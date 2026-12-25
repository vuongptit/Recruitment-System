"""Bounded model adapters for the public chat and streaming endpoints."""

from __future__ import annotations

import json
import logging
import unicodedata
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from time import monotonic, sleep
from typing import Any, Protocol, TypeAlias

import httpx
from anthropic import (
    Anthropic,
    APIConnectionError,
    APIStatusError,
    APITimeoutError,
    DefaultHttpxClient,
)

from app.chat_prompt import (
    GROUNDED_ANSWER_POLICY,
    SYSTEM_PROMPT,
    SYSTEM_PROMPT_WITH_RECOMMENDATIONS,
    SYSTEM_PROMPT_WITH_TOOLS,
    grounded_message,
    provider_messages,
    role_prompt_hint,
)
from app.chat_store import ChatTurn
from app.chat_tools import (
    MY_JOB_RECOMMENDATION_TOOL,
    MY_JOB_RECOMMENDATION_TOOL_NAME,
    ChatToolCall,
    MyJobRecommendationIntent,
    anthropic_tools_for_role,
    gemini_tools_for_role,
    parse_tool_call,
)

logger = logging.getLogger(__name__)

MAXIMUM_ANSWER_CHARACTERS = 8_000
MAXIMUM_ANSWER_BYTES = 32 * 1024
MAXIMUM_TOOL_ID_BYTES = 256
GEMINI_RETRY_DELAY_SECONDS = 1.0

MY_JOB_RECOMMENDATION_TOOL_CHOICE: dict[str, Any] = {
    "type": "auto",
    "disable_parallel_tool_use": True,
}


class ChatProviderUnavailable(RuntimeError):
    """The provider did not return a safe complete decision."""


@dataclass(frozen=True, slots=True)
class ChatText:
    answer: str


ChatProviderDecision: TypeAlias = ChatText | ChatToolCall


class ChatProvider(Protocol):
    def decide(
        self,
        history: Sequence[ChatTurn],
        current_message: str,
        *,
        recommendation_tool_enabled: bool,
        context: str | None = None,
        tools_enabled: bool = False,
        user_role: str = "CANDIDATE",
    ) -> ChatProviderDecision: ...


class AnthropicChatProvider:
    def __init__(
        self,
        *,
        api_key: str,
        model: str,
        timeout_seconds: int,
        max_output_tokens: int,
        client: Any | None = None,
    ) -> None:
        self._model = model
        self._max_output_tokens = max_output_tokens
        self._owns_client = client is None
        self._client = client or Anthropic(
            api_key=api_key,
            base_url="https://api.anthropic.com",
            timeout=float(timeout_seconds),
            max_retries=0,
            http_client=DefaultHttpxClient(
                trust_env=False,
                transport=_TotalDeadlineTransport(float(timeout_seconds)),
            ),
        )

    def close(self) -> None:
        if not self._owns_client:
            return
        try:
            self._client.close()
        except Exception:
            # Shutdown cleanup is best effort and must not expose provider details.
            pass

    def decide(
        self,
        history: Sequence[ChatTurn],
        current_message: str,
        *,
        recommendation_tool_enabled: bool,
        context: str | None = None,
        tools_enabled: bool = False,
        user_role: str = "CANDIDATE",
    ) -> ChatProviderDecision:
        if tools_enabled:
            tools = anthropic_tools_for_role(
                user_role,
                recommendation_enabled=recommendation_tool_enabled,
                context_enabled=True,
            )
            system_prompt = (
                (SYSTEM_PROMPT_WITH_TOOLS if tools else SYSTEM_PROMPT)
                + role_prompt_hint(user_role)
            )
        else:
            tools = [MY_JOB_RECOMMENDATION_TOOL] if recommendation_tool_enabled else []
            system_prompt = (
                SYSTEM_PROMPT_WITH_RECOMMENDATIONS
                if recommendation_tool_enabled
                else SYSTEM_PROMPT
            )
            if user_role.upper() != "CANDIDATE":
                system_prompt += role_prompt_hint(user_role)

        if context is not None:
            system_prompt += GROUNDED_ANSWER_POLICY
            current_message = grounded_message(current_message, context)

        request: dict[str, Any] = {
            "model": self._model,
            "max_tokens": self._max_output_tokens,
            "system": system_prompt,
            "messages": provider_messages(history, current_message),
        }
        if tools:
            request["tools"] = tools
            request["tool_choice"] = MY_JOB_RECOMMENDATION_TOOL_CHOICE

        try:
            response = self._client.messages.create(**request)
        except (APITimeoutError, APIConnectionError, APIStatusError) as error:
            raise ChatProviderUnavailable("chat provider unavailable") from error
        except Exception as error:
            raise ChatProviderUnavailable("chat provider invalid response") from error

        stop_reason = getattr(response, "stop_reason", None)
        if stop_reason == "end_turn":
            return ChatText(answer=self._answer_text(response))
        if stop_reason == "tool_use" and tools:
            allowed_names = {tool["name"] for tool in tools}
            return self._parse_single_tool_call(
                response,
                allowed_names=allowed_names,
                user_role=user_role,
            )
        raise ChatProviderUnavailable("chat provider invalid response")

    def stream_decide(
        self,
        history: Sequence[ChatTurn],
        current_message: str,
        *,
        recommendation_tool_enabled: bool,
        context: str | None = None,
        tools_enabled: bool = False,
        user_role: str = "CANDIDATE",
    ) -> Iterator[str | ChatToolCall]:
        if not hasattr(self._client.messages, "stream"):
            decision = self.decide(
                history,
                current_message,
                recommendation_tool_enabled=recommendation_tool_enabled,
                context=context,
                tools_enabled=tools_enabled,
                user_role=user_role,
            )
            if isinstance(decision, ChatText):
                yield decision.answer
            else:
                yield decision
            return

        if tools_enabled:
            tools = anthropic_tools_for_role(
                user_role,
                recommendation_enabled=recommendation_tool_enabled,
                context_enabled=True,
            )
            system_prompt = (
                (SYSTEM_PROMPT_WITH_TOOLS if tools else SYSTEM_PROMPT)
                + role_prompt_hint(user_role)
            )
        else:
            tools = [MY_JOB_RECOMMENDATION_TOOL] if recommendation_tool_enabled else []
            system_prompt = (
                SYSTEM_PROMPT_WITH_RECOMMENDATIONS
                if recommendation_tool_enabled
                else SYSTEM_PROMPT
            )
            if user_role.upper() != "CANDIDATE":
                system_prompt += role_prompt_hint(user_role)

        if context is not None:
            system_prompt += GROUNDED_ANSWER_POLICY
            current_message = grounded_message(current_message, context)

        request: dict[str, Any] = {
            "model": self._model,
            "max_tokens": self._max_output_tokens,
            "system": system_prompt,
            "messages": provider_messages(history, current_message),
        }
        if tools:
            request["tools"] = tools
            request["tool_choice"] = MY_JOB_RECOMMENDATION_TOOL_CHOICE

        total_chars = 0
        total_bytes = 0
        try:
            with self._client.messages.stream(**request) as stream:
                for text_delta in stream.text_stream:
                    if not isinstance(text_delta, str) or not text_delta:
                        continue
                    chunk = unicodedata.normalize("NFC", text_delta)
                    if _contains_unsafe_control(chunk):
                        raise ChatProviderUnavailable("chat provider invalid response")
                    total_chars += len(chunk)
                    total_bytes += len(chunk.encode("utf-8"))
                    if (
                        total_chars > MAXIMUM_ANSWER_CHARACTERS
                        or total_bytes > MAXIMUM_ANSWER_BYTES
                    ):
                        raise ChatProviderUnavailable("chat provider invalid response")
                    yield chunk
                final_message = stream.get_final_message()
        except ChatProviderUnavailable:
            raise
        except (APITimeoutError, APIConnectionError, APIStatusError) as error:
            raise ChatProviderUnavailable("chat provider unavailable") from error
        except Exception as error:
            raise ChatProviderUnavailable("chat provider invalid response") from error

        stop_reason = getattr(final_message, "stop_reason", None)
        if stop_reason == "tool_use" and tools:
            allowed_names = {tool["name"] for tool in tools}
            yield self._parse_single_tool_call(
                final_message,
                allowed_names=allowed_names,
                user_role=user_role,
            )
            return
        if total_chars == 0:
            raise ChatProviderUnavailable("chat provider invalid response")

    def stream_text(
        self,
        history: Sequence[ChatTurn],
        current_message: str,
        *,
        context: str | None = None,
        user_role: str = "CANDIDATE",
    ) -> Iterator[str]:
        system_prompt = SYSTEM_PROMPT + role_prompt_hint(user_role)
        if context is not None:
            system_prompt += GROUNDED_ANSWER_POLICY
            current_message = grounded_message(current_message, context)
        request: dict[str, Any] = {
            "model": self._model,
            "max_tokens": self._max_output_tokens,
            "system": system_prompt,
            "messages": provider_messages(history, current_message),
        }
        total_chars = 0
        total_bytes = 0
        try:
            with self._client.messages.stream(**request) as stream:
                for chunk in stream.text_stream:
                    if not isinstance(chunk, str) or not chunk:
                        continue
                    normalized = unicodedata.normalize("NFC", chunk)
                    if _contains_unsafe_control(normalized):
                        raise ChatProviderUnavailable("chat provider invalid response")
                    total_chars += len(normalized)
                    total_bytes += len(normalized.encode("utf-8"))
                    if (
                        total_chars > MAXIMUM_ANSWER_CHARACTERS
                        or total_bytes > MAXIMUM_ANSWER_BYTES
                    ):
                        raise ChatProviderUnavailable("chat provider invalid response")
                    yield normalized
        except ChatProviderUnavailable:
            raise
        except (APITimeoutError, APIConnectionError, APIStatusError) as error:
            raise ChatProviderUnavailable("chat provider unavailable") from error
        except Exception as error:
            raise ChatProviderUnavailable("chat provider invalid response") from error
        if total_chars == 0:
            raise ChatProviderUnavailable("chat provider invalid response")

    @staticmethod
    def _answer_text(response: object) -> str:
        content = getattr(response, "content", None)
        if not isinstance(content, list) or not content:
            raise ChatProviderUnavailable("chat provider invalid response")
        text_parts: list[str] = []
        for block in content:
            text = getattr(block, "text", None)
            if getattr(block, "type", None) != "text" or not isinstance(text, str):
                raise ChatProviderUnavailable("chat provider invalid response")
            text_parts.append(text)
        answer = unicodedata.normalize("NFC", "\n".join(text_parts)).strip()
        if (
            not answer
            or len(answer) > MAXIMUM_ANSWER_CHARACTERS
            or len(answer.encode("utf-8")) > MAXIMUM_ANSWER_BYTES
            or _contains_unsafe_control(answer)
        ):
            raise ChatProviderUnavailable("chat provider invalid response")
        return answer

    @staticmethod
    def _parse_single_tool_call(
        response: object,
        *,
        allowed_names: set[str],
        user_role: str,
    ) -> ChatToolCall:
        content = getattr(response, "content", None)
        if not isinstance(content, list) or not content:
            raise ChatProviderUnavailable("chat provider invalid response")
        tool_blocks = [
            block for block in content if getattr(block, "type", None) == "tool_use"
        ]
        if len(tool_blocks) != 1 or (
            allowed_names == {MY_JOB_RECOMMENDATION_TOOL_NAME} and len(content) != 1
        ):
            raise ChatProviderUnavailable("chat provider invalid response")
        block = tool_blocks[0]
        tool_id = getattr(block, "id", None)
        if (
            not isinstance(tool_id, str)
            or not tool_id
            or len(tool_id.encode("utf-8")) > MAXIMUM_TOOL_ID_BYTES
            or any(
                ord(character) < 0x21 or ord(character) > 0x7E for character in tool_id
            )
        ):
            raise ChatProviderUnavailable("chat provider invalid response")
        name = getattr(block, "name", None)
        tool_input = getattr(block, "input", None)
        if not isinstance(name, str) or type(tool_input) is not dict:
            raise ChatProviderUnavailable("chat provider invalid response")
        try:
            return parse_tool_call(
                name,
                tool_input,
                allowed_names=allowed_names,
                role=user_role,
            )
        except ValueError as error:
            raise ChatProviderUnavailable("chat provider invalid response") from error


class GeminiChatProvider:
    def __init__(
        self,
        *,
        api_key: str,
        model: str,
        timeout_seconds: int,
        max_output_tokens: int,
        client: httpx.Client | None = None,
    ) -> None:
        self._api_key = api_key
        self._model = model
        self._max_output_tokens = max_output_tokens
        self._timeout_seconds = timeout_seconds
        self._owns_client = client is None
        self._client = client or httpx.Client(
            timeout=float(timeout_seconds),
            transport=_TotalDeadlineTransport(float(timeout_seconds)),
            trust_env=False,
        )

    def close(self) -> None:
        if not self._owns_client:
            return
        try:
            self._client.close()
        except Exception:
            pass

    def decide(
        self,
        history: Sequence[ChatTurn],
        current_message: str,
        *,
        recommendation_tool_enabled: bool,
        context: str | None = None,
        tools_enabled: bool = False,
        user_role: str = "CANDIDATE",
    ) -> ChatProviderDecision:
        if tools_enabled:
            gemini_tools = gemini_tools_for_role(
                user_role,
                recommendation_enabled=recommendation_tool_enabled,
                context_enabled=True,
            )
            system_instruction_text = (
                (SYSTEM_PROMPT_WITH_TOOLS if gemini_tools else SYSTEM_PROMPT)
                + role_prompt_hint(user_role)
            )
            allowed_names = (
                {decl["name"] for decl in gemini_tools[0]["function_declarations"]}
                if gemini_tools
                else set()
            )
        else:
            gemini_tools = (
                [
                    {
                        "function_declarations": [
                            {
                                "name": MY_JOB_RECOMMENDATION_TOOL_NAME,
                                "description": (
                                    "Fetch current job suggestions or listings for the authenticated Candidate. "
                                    "Call this tool whenever the Candidate asks for job recommendations, finding jobs, "
                                    "opening jobs, or viewing available jobs (e.g. 'gợi ý việc làm', 'mở cho tôi những job', "
                                    "'tìm việc', 'có việc nào không', 'job về...')."
                                ),
                                "parameters": {
                                    "type": "OBJECT",
                                    "properties": {},
                                },
                            }
                        ]
                    }
                ]
                if recommendation_tool_enabled
                else []
            )
            allowed_names = (
                {MY_JOB_RECOMMENDATION_TOOL_NAME}
                if recommendation_tool_enabled
                else set()
            )
            system_instruction_text = (
                SYSTEM_PROMPT_WITH_RECOMMENDATIONS
                if recommendation_tool_enabled
                else SYSTEM_PROMPT
            )
            if user_role.upper() != "CANDIDATE":
                system_instruction_text += role_prompt_hint(user_role)

        payload = self._build_payload(
            history,
            current_message,
            system_instruction_text=system_instruction_text,
            context=context,
            tools=gemini_tools,
        )

        response = self._generate(payload)
        try:
            data = response.json()
        except Exception as error:
            raise ChatProviderUnavailable("gemini provider returned non-json") from error

        candidates = data.get("candidates")
        if not isinstance(candidates, list) or not candidates:
            raise ChatProviderUnavailable("gemini provider returned no candidates")

        candidate = candidates[0]
        content = candidate.get("content", {})
        parts = content.get("parts", [])
        if not isinstance(parts, list) or not parts:
            raise ChatProviderUnavailable("gemini provider returned empty parts")

        # Check for function call
        if allowed_names:
            for part in parts:
                if isinstance(part, dict):
                    func_call = part.get("functionCall")
                    if isinstance(func_call, dict):
                        name = func_call.get("name")
                        raw_args = func_call.get("args", {})
                        if isinstance(name, str) and name in allowed_names:
                            try:
                                return parse_tool_call(
                                    name,
                                    raw_args,
                                    allowed_names=allowed_names,
                                    role=user_role,
                                )
                            except ValueError as error:
                                raise ChatProviderUnavailable(
                                    "gemini provider invalid tool args"
                                ) from error

        # Check for text response
        text_parts: list[str] = []
        for part in parts:
            if isinstance(part, dict) and "text" in part:
                text_val = part["text"]
                if isinstance(text_val, str):
                    text_parts.append(text_val)

        answer = unicodedata.normalize("NFC", "\n".join(text_parts)).strip()
        if (
            not answer
            or len(answer) > MAXIMUM_ANSWER_CHARACTERS
            or len(answer.encode("utf-8")) > MAXIMUM_ANSWER_BYTES
            or _contains_unsafe_control(answer)
        ):
            raise ChatProviderUnavailable("gemini provider returned invalid answer")

        return ChatText(answer=answer)

    def _prepare_decision_request(
        self,
        history: Sequence[ChatTurn],
        current_message: str,
        *,
        recommendation_tool_enabled: bool,
        context: str | None = None,
        tools_enabled: bool = False,
        user_role: str = "CANDIDATE",
    ) -> tuple[dict[str, Any], set[str]]:
        if tools_enabled:
            gemini_tools = gemini_tools_for_role(
                user_role,
                recommendation_enabled=recommendation_tool_enabled,
                context_enabled=True,
            )
            system_instruction_text = (
                (SYSTEM_PROMPT_WITH_TOOLS if gemini_tools else SYSTEM_PROMPT)
                + role_prompt_hint(user_role)
            )
            allowed_names = (
                {decl["name"] for decl in gemini_tools[0]["function_declarations"]}
                if gemini_tools
                else set()
            )
        else:
            gemini_tools = (
                [
                    {
                        "function_declarations": [
                            {
                                "name": MY_JOB_RECOMMENDATION_TOOL_NAME,
                                "description": MY_JOB_RECOMMENDATION_TOOL[
                                    "description"
                                ],
                                "parameters": {
                                    "type": "OBJECT",
                                    "properties": {},
                                },
                            }
                        ]
                    }
                ]
                if recommendation_tool_enabled
                else []
            )
            allowed_names = (
                {MY_JOB_RECOMMENDATION_TOOL_NAME}
                if recommendation_tool_enabled
                else set()
            )
            system_instruction_text = (
                SYSTEM_PROMPT_WITH_RECOMMENDATIONS
                if recommendation_tool_enabled
                else SYSTEM_PROMPT
            )
            if user_role.upper() != "CANDIDATE":
                system_instruction_text += role_prompt_hint(user_role)

        payload = self._build_payload(
            history,
            current_message,
            system_instruction_text=system_instruction_text,
            context=context,
            tools=gemini_tools,
        )
        return payload, allowed_names

    def stream_decide(
        self,
        history: Sequence[ChatTurn],
        current_message: str,
        *,
        recommendation_tool_enabled: bool,
        context: str | None = None,
        tools_enabled: bool = False,
        user_role: str = "CANDIDATE",
    ) -> Iterator[str | ChatToolCall]:
        payload, allowed_names = self._prepare_decision_request(
            history,
            current_message,
            recommendation_tool_enabled=recommendation_tool_enabled,
            context=context,
            tools_enabled=tools_enabled,
            user_role=user_role,
        )
        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self._model}:streamGenerateContent?alt=sse"
        )
        deadline = monotonic() + self._timeout_seconds
        total_chars = 0
        total_bytes = 0
        yielded_tool = False
        attempt_payloads = [payload]
        if "thinkingConfig" in payload.get("generationConfig", {}):
            attempt_payloads.append(_without_thinking_config(payload))
        try:
            for attempt_idx, current_payload in enumerate(attempt_payloads):
                remaining = deadline - monotonic()
                if remaining <= 0:
                    raise ChatProviderUnavailable("gemini provider deadline exceeded")
                with self._client.stream(
                    "POST",
                    url,
                    json=current_payload,
                    headers={"x-goog-api-key": self._api_key},
                    timeout=remaining,
                    extensions={"provider_deadline": deadline},
                ) as response:
                    if (
                        response.status_code == 400
                        and attempt_idx == 0
                        and len(attempt_payloads) > 1
                    ):
                        logger.warning(
                            "Gemini stream_decide rejected thinkingConfig (HTTP 400); retrying without thinkingConfig"
                        )
                        continue
                    if response.status_code != 200:
                        logger.warning(
                            "Gemini stream_decide failed (HTTP %d)", response.status_code
                        )
                        raise ChatProviderUnavailable(
                            f"gemini provider error HTTP {response.status_code}"
                        )
                    for raw_line in response.iter_lines():
                        if monotonic() >= deadline:
                            raise ChatProviderUnavailable("gemini provider deadline exceeded")
                        if not raw_line or not raw_line.startswith("data:"):
                            continue
                        payload_text = raw_line[5:].strip()
                        if not payload_text or payload_text == "[DONE]":
                            continue
                        try:
                            event_data = json.loads(payload_text)
                        except json.JSONDecodeError as error:
                            raise ChatProviderUnavailable(
                                "gemini stream returned invalid json"
                            ) from error
                        candidates = event_data.get("candidates")
                        if not isinstance(candidates, list) or not candidates:
                            continue
                        parts = candidates[0].get("content", {}).get("parts", [])
                        if not isinstance(parts, list):
                            continue
                        for part in parts:
                            if not isinstance(part, dict):
                                continue
                            if allowed_names and isinstance(part.get("functionCall"), dict):
                                func_call = part["functionCall"]
                                name = func_call.get("name")
                                raw_args = func_call.get("args", {})
                                if isinstance(name, str) and name in allowed_names:
                                    try:
                                        tool_call = parse_tool_call(
                                            name,
                                            raw_args,
                                            allowed_names=allowed_names,
                                            role=user_role,
                                        )
                                    except ValueError as error:
                                        raise ChatProviderUnavailable(
                                            "gemini provider invalid tool args"
                                        ) from error
                                    yielded_tool = True
                                    yield tool_call
                                    return
                            if isinstance(part.get("text"), str):
                                chunk = unicodedata.normalize("NFC", part["text"])
                                if not chunk:
                                    continue
                                if _contains_unsafe_control(chunk):
                                    raise ChatProviderUnavailable(
                                        "gemini stream returned unsafe control"
                                    )
                                total_chars += len(chunk)
                                total_bytes += len(chunk.encode("utf-8"))
                                if (
                                    total_chars > MAXIMUM_ANSWER_CHARACTERS
                                    or total_bytes > MAXIMUM_ANSWER_BYTES
                                ):
                                    raise ChatProviderUnavailable(
                                        "gemini stream exceeded bounds"
                                    )
                                yield chunk
                    break
        except ChatProviderUnavailable:
            raise
        except httpx.RequestError as error:
            raise ChatProviderUnavailable("gemini provider network error") from error
        except Exception as error:
            raise ChatProviderUnavailable("gemini provider stream failed") from error
        if not yielded_tool and total_chars == 0:
            raise ChatProviderUnavailable("gemini stream returned empty answer")

    def stream_text(
        self,
        history: Sequence[ChatTurn],
        current_message: str,
        *,
        context: str | None = None,
        user_role: str = "CANDIDATE",
    ) -> Iterator[str]:
        system_instruction_text = SYSTEM_PROMPT + role_prompt_hint(user_role)
        payload = self._build_payload(
            history,
            current_message,
            system_instruction_text=system_instruction_text,
            context=context,
            tools=[],
        )
        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self._model}:streamGenerateContent?alt=sse"
        )
        deadline = monotonic() + self._timeout_seconds
        total_chars = 0
        total_bytes = 0
        attempt_payloads = [payload]
        if "thinkingConfig" in payload.get("generationConfig", {}):
            attempt_payloads.append(_without_thinking_config(payload))
        try:
            for attempt_idx, current_payload in enumerate(attempt_payloads):
                remaining = deadline - monotonic()
                if remaining <= 0:
                    raise ChatProviderUnavailable("gemini provider deadline exceeded")
                with self._client.stream(
                    "POST",
                    url,
                    json=current_payload,
                    headers={"x-goog-api-key": self._api_key},
                    timeout=remaining,
                    extensions={"provider_deadline": deadline},
                ) as response:
                    if (
                        response.status_code == 400
                        and attempt_idx == 0
                        and len(attempt_payloads) > 1
                    ):
                        logger.warning(
                            "Gemini stream_text rejected thinkingConfig (HTTP 400); retrying without thinkingConfig"
                        )
                        continue
                    if response.status_code != 200:
                        logger.warning(
                            "Gemini stream request failed (HTTP %d)", response.status_code
                        )
                        raise ChatProviderUnavailable(
                            f"gemini provider error HTTP {response.status_code}"
                        )
                    for raw_line in response.iter_lines():
                        if monotonic() >= deadline:
                            raise ChatProviderUnavailable("gemini provider deadline exceeded")
                        if not raw_line or not raw_line.startswith("data:"):
                            continue
                        payload_text = raw_line[5:].strip()
                        if not payload_text or payload_text == "[DONE]":
                            continue
                        try:
                            event_data = json.loads(payload_text)
                        except json.JSONDecodeError as error:
                            raise ChatProviderUnavailable(
                                "gemini stream returned invalid json"
                            ) from error
                        candidates = event_data.get("candidates")
                        if not isinstance(candidates, list) or not candidates:
                            continue
                        parts = candidates[0].get("content", {}).get("parts", [])
                        if not isinstance(parts, list):
                            continue
                        for part in parts:
                            if isinstance(part, dict) and isinstance(part.get("text"), str):
                                chunk = unicodedata.normalize("NFC", part["text"])
                                if not chunk:
                                    continue
                                if _contains_unsafe_control(chunk):
                                    raise ChatProviderUnavailable(
                                        "gemini stream returned unsafe control"
                                    )
                                total_chars += len(chunk)
                                total_bytes += len(chunk.encode("utf-8"))
                                if (
                                    total_chars > MAXIMUM_ANSWER_CHARACTERS
                                    or total_bytes > MAXIMUM_ANSWER_BYTES
                                ):
                                    raise ChatProviderUnavailable(
                                        "gemini stream exceeded bounds"
                                    )
                                yield chunk
                    break
        except ChatProviderUnavailable:
            raise
        except httpx.RequestError as error:
            raise ChatProviderUnavailable("gemini provider network error") from error
        except Exception as error:
            raise ChatProviderUnavailable("gemini provider stream failed") from error
        if total_chars == 0:
            raise ChatProviderUnavailable("gemini stream returned empty answer")

    def _build_payload(
        self,
        history: Sequence[ChatTurn],
        current_message: str,
        *,
        system_instruction_text: str,
        context: str | None,
        tools: list[dict[str, Any]],
    ) -> dict[str, Any]:
        contents: list[dict[str, Any]] = []
        for turn in history:
            contents.append(
                {
                    "role": "user",
                    "parts": [{"text": turn.user_message}],
                }
            )
            contents.append(
                {
                    "role": "model",
                    "parts": [{"text": turn.assistant_message}],
                }
            )
        if context is not None:
            system_instruction_text += GROUNDED_ANSWER_POLICY
            current_message = grounded_message(current_message, context)
        contents.append({"role": "user", "parts": [{"text": current_message}]})

        generation_config: dict[str, Any] = {
            "maxOutputTokens": self._max_output_tokens,
            "temperature": 0.4,
        }
        thinking_config = _gemini_thinking_config(self._model)
        if thinking_config is not None:
            generation_config["thinkingConfig"] = thinking_config

        payload: dict[str, Any] = {
            "system_instruction": {"parts": [{"text": system_instruction_text}]},
            "contents": contents,
            "generationConfig": generation_config,
        }
        if tools:
            payload["tools"] = tools
        return payload

    def _generate(self, payload: dict[str, Any]) -> httpx.Response:
        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self._model}:generateContent"
        )
        deadline = monotonic() + self._timeout_seconds
        current_payload = payload
        retried_without_thinking = False
        for attempt in range(3):
            remaining = deadline - monotonic()
            if remaining <= 0:
                raise ChatProviderUnavailable("gemini provider deadline exceeded")
            try:
                request = self._client.build_request(
                    "POST",
                    url,
                    json=current_payload,
                    headers={"x-goog-api-key": self._api_key},
                    timeout=remaining,
                    extensions={"provider_deadline": deadline},
                )
                response = self._client.send(request)
            except httpx.RequestError as error:
                raise ChatProviderUnavailable("gemini provider network error") from error
            except Exception as error:
                raise ChatProviderUnavailable("gemini provider request failed") from error

            if response.status_code == 200:
                return response
            if (
                response.status_code == 400
                and not retried_without_thinking
                and "thinkingConfig" in current_payload.get("generationConfig", {})
            ):
                logger.warning(
                    "Gemini generateContent rejected thinkingConfig (HTTP 400); retrying without thinkingConfig"
                )
                current_payload = _without_thinking_config(current_payload)
                retried_without_thinking = True
                continue
            if (
                response.status_code != 503
                or attempt > 0
                or "Retry-After" in response.headers
                or deadline - monotonic() <= GEMINI_RETRY_DELAY_SECONDS + 1
            ):
                break
            logger.info("Gemini returned HTTP 503; retrying once")
            sleep(GEMINI_RETRY_DELAY_SECONDS)

        logger.warning("Gemini request failed (HTTP %d)", response.status_code)
        raise ChatProviderUnavailable(
            f"gemini provider error HTTP {response.status_code}"
        )


def _gemini_thinking_config(model: str) -> dict[str, Any] | None:
    """Minimize internal thinking latency while staying compatible across Gemini generations."""
    lower = model.strip().lower()
    if lower.startswith("gemini-1.5") or lower.startswith("gemini-2.0"):
        return None
    if lower.startswith("gemini-2.5"):
        if "pro" in lower:
            return None
        return {"thinkingBudget": 0}
    if lower.startswith("gemini-3") or lower in {
        "gemini-flash-latest",
        "gemini-flash-lite-latest",
    }:
        if "flash" in lower:
            return {"thinkingLevel": "MINIMAL"}
        return {"thinkingLevel": "LOW"}
    return None


def _without_thinking_config(payload: dict[str, Any]) -> dict[str, Any]:
    gen_cfg = dict(payload.get("generationConfig", {}))
    gen_cfg.pop("thinkingConfig", None)
    return {**payload, "generationConfig": gen_cfg}


def _contains_unsafe_control(value: str) -> bool:
    return any(
        (ord(character) < 32 and character not in {"\n", "\t"})
        or 127 <= ord(character) <= 159
        for character in value
    )


class _DeadlineByteStream(httpx.SyncByteStream):
    def __init__(
        self,
        stream: httpx.SyncByteStream,
        deadline: float,
        request: httpx.Request,
    ) -> None:
        self._stream = stream
        self._deadline = deadline
        self._request = request

    def __iter__(self):
        for chunk in self._stream:
            if monotonic() >= self._deadline:
                self._stream.close()
                raise httpx.ReadTimeout(
                    "provider request deadline exceeded",
                    request=self._request,
                )
            yield chunk

    def close(self) -> None:
        self._stream.close()


class _TotalDeadlineTransport(httpx.BaseTransport):
    """Adds a wall-clock bound between already bounded network reads."""

    def __init__(
        self,
        timeout_seconds: float,
        *,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self._timeout_seconds = timeout_seconds
        self._transport = transport or httpx.HTTPTransport(
            retries=0,
            trust_env=False,
        )

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        deadline = request.extensions.get("provider_deadline")
        if deadline is None:
            deadline = monotonic() + self._timeout_seconds
        response = self._transport.handle_request(request)
        if monotonic() >= deadline:
            response.close()
            raise httpx.ReadTimeout(
                "provider request deadline exceeded",
                request=request,
            )
        return httpx.Response(
            response.status_code,
            headers=response.headers,
            stream=_DeadlineByteStream(response.stream, deadline, request),
            extensions=response.extensions,
            request=request,
        )

    def close(self) -> None:
        self._transport.close()
