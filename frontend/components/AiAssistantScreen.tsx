"use client";

import { ErrorMessage } from "@/components/ErrorMessage";
import { Form } from "@/components/Form";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { FormEvent, useEffect, useRef, useState } from "react";
import { EmptyState, PageHeader, StatusBadge } from "@/components/ui";
import { ApiClientError, createChatSessionId, toUserMessage } from "../lib/apiClient";
import {
  createAiChatConversation,
  resolveAiChatFilteredJobsHref,
  type AiChatMessage,
} from "../lib/aiChatConversation";
import { classifyAiChatBackpressure } from "../lib/aiChatBackpressure";
import { isAiChatSessionBusy } from "../lib/aiChatSessionLock";
import { classifyAiChatFeatureState, type AiChatFeatureState } from "../lib/aiChatFeatureState";
import { validateAiChatMessage } from "../lib/aiChatMessage";
import {
  parseLegacyJobLineToCard,
  presentAiChatResponse,
} from "../lib/aiChatResponse";
import { streamAiChatMessage } from "../lib/person2Api";
import { AiChatSources } from "./AiChatSources";
import { AiChatMarkdown } from "./AiChatMarkdown";
import { AiChatJobCards } from "./AiChatJobCards";
import { InlineAlert } from "@/components/InlineAlert";

function AssistantMessage({ content, sources, jobs, searchMeta }: Pick<AiChatMessage, "content" | "sources" | "jobs" | "searchMeta">) {
  if (!content) return null;
  let presentation;
  try {
    presentation = presentAiChatResponse(content);
  } catch {
    presentation = {
      text: content,
      introduction: "",
      jobLines: [],
      conclusion: "",
      hasSuitableJobsIntent: false,
    };
  }
  const structuredJobs = jobs?.length
    ? jobs
    : presentation.jobLines.map(parseLegacyJobLineToCard);
  const hasLegacySplit = !jobs?.length && presentation.jobLines.length > 0;
  return (
    <div className="message bot">
      {hasLegacySplit ? (
        <>
          {presentation.introduction ? <AiChatMarkdown text={presentation.introduction} className="chat-response-text" /> : null}
          <AiChatJobCards jobs={structuredJobs} role="CANDIDATE" />
          {presentation.conclusion ? <AiChatMarkdown text={presentation.conclusion} className="chat-response-text" /> : null}
        </>
      ) : (
        <>
          <AiChatMarkdown text={presentation.text} className="chat-response-text" />
          {structuredJobs.length > 0 ? <AiChatJobCards jobs={structuredJobs} role="CANDIDATE" /> : null}
        </>
      )}
      {searchMeta ? (
        <Link className="btn btn-secondary chat-response-cta" href={resolveAiChatFilteredJobsHref(searchMeta, "CANDIDATE")}>
          {searchMeta.total > 0
            ? `Xem tất cả kết quả (${searchMeta.total.toLocaleString("vi-VN")} việc làm)`
            : "Mở trang Tìm việc"}
        </Link>
      ) : null}
      <AiChatSources sources={searchMeta ? sources?.filter((s) => s !== "jobs") : sources} className="btn btn-secondary chat-response-cta" />
      {presentation.hasSuitableJobsIntent && !sources?.includes("recommendations") ? <Link className="btn btn-secondary chat-response-cta" href="/candidate/jobs#suitable-jobs">Mở Việc làm phù hợp</Link> : null}
    </div>
  );
}

export default function AiAssistantScreen() {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiChatMessage[]>(() => createAiChatConversation());
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [error, setError] = useState("");
  const [sessionBusy, setSessionBusy] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [featureState, setFeatureState] = useState<AiChatFeatureState>(null);
  const [validationAttempted, setValidationAttempted] = useState(false);
  const exchangeSequence = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const draftValidation = validateAiChatMessage(draft);

  useEffect(() => {
    setSessionId(createChatSessionId());
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setTimeout(() => setCooldownSeconds((current) => Math.max(0, current - 1)), 1_000);
    return () => window.clearTimeout(timer);
  }, [cooldownSeconds]);

  function stopStreaming() {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
  }

  function startNewConversation() {
    stopStreaming();
    setSessionId(createChatSessionId());
    setMessages(createAiChatConversation());
    setDraft("");
    setError("");
    setStatusText("");
    setSessionBusy(false);
    setCooldownSeconds(0);
    setFeatureState(null);
    setValidationAttempted(false);
    exchangeSequence.current = 0;
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const activeSessionId = sessionId;
    setValidationAttempted(true);
    if (!activeSessionId || draftValidation.errorCode || pending || cooldownSeconds > 0) return;
    const message = draftValidation.value;

    exchangeSequence.current += 1;
    const exchangeId = `${activeSessionId}-${exchangeSequence.current}`;
    const userMsgId = `${exchangeId}-user`;
    const assistantMsgId = `${exchangeId}-assistant`;

    const controller = new AbortController();
    abortControllerRef.current = controller;

    setPending(true);
    setStatusText("AI đang phân tích câu hỏi…");
    setSessionBusy(false);
    setError("");
    setDraft("");
    setValidationAttempted(false);
    setMessages((current) => [
      ...current,
      { id: userMsgId, role: "user", content: message },
      { id: assistantMsgId, role: "assistant", content: "" },
    ]);

    let receivedDelta = false;
    try {
      const response = await streamAiChatMessage(
        activeSessionId,
        message,
        {
          onStatus: ({ phase, detail }) => {
            if (phase === "searching_jobs") {
              setStatusText(detail ? `Đang tìm việc làm “${detail}”…` : "Đang tìm việc làm…");
            } else if (phase === "loading_profile") {
              setStatusText("Đang đối chiếu hồ sơ & CV…");
            } else if (phase === "generating") {
              setStatusText("AI đang soạn câu trả lời…");
            } else {
              setStatusText("AI đang phân tích câu hỏi…");
            }
          },
          onDelta: (_delta, accumulated) => {
            receivedDelta = true;
            setStatusText("");
            setMessages((current) =>
              current.map((item) =>
                item.id === assistantMsgId ? { ...item, content: accumulated } : item,
              ),
            );
          },
          onJobs: (jobs, searchMeta) => {
            setMessages((current) =>
              current.map((item) =>
                item.id === assistantMsgId ? { ...item, jobs, ...(searchMeta ? { searchMeta } : {}) } : item,
              ),
            );
          },
        },
        controller.signal,
      );
      setMessages((current) =>
        current.map((item) =>
          item.id === assistantMsgId
            ? {
                ...item,
                content: response.data.answer,
                ...(response.data.sources?.length ? { sources: response.data.sources } : {}),
                ...(response.data.jobs?.length ? { jobs: response.data.jobs } : {}),
                ...(response.data.searchMeta ? { searchMeta: response.data.searchMeta } : {}),
              }
            : item,
        ),
      );
      setError("");
    } catch (reason: unknown) {
      const isCancelled = reason instanceof ApiClientError && reason.code === "REQUEST_CANCELLED";
      if (!receivedDelta) {
        setMessages((current) => current.filter((item) => item.id !== assistantMsgId));
      }
      if (isCancelled) {
        setStatusText("");
        return;
      }
      const nextFeatureState = classifyAiChatFeatureState(reason);
      if (nextFeatureState) {
        setFeatureState(nextFeatureState);
        setError("");
      } else if (isAiChatSessionBusy(reason)) {
        setSessionBusy(true);
        setError("Phiên đang xử lý một tin nhắn khác. Hãy đợi rồi bấm Thử lại; hệ thống không tự gửi lại để tránh ghi trùng lịch sử.");
      } else {
        const backpressure = classifyAiChatBackpressure(reason);
        if (backpressure?.kind === "rate-limit") {
          setCooldownSeconds(backpressure.retryAfterSeconds);
          setError("");
        } else if (backpressure?.kind === "busy") {
          setSessionBusy(true);
          setError("Trợ lý đang bận. Hãy bấm Thử lại khi bạn sẵn sàng.");
        } else if (backpressure?.kind === "manual") {
          setSessionBusy(true);
          setError(toUserMessage(reason));
        } else {
          setError(toUserMessage(reason));
        }
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setPending(false);
      setStatusText("");
    }
  }

  if (featureState === "hidden") {
    return <main><PageHeader eyebrow="ĐỊNH HƯỚNG NGHỀ NGHIỆP" title="Trợ lý nghề nghiệp" /><EmptyState title="Tính năng chưa được mở" description="Trợ lý hiện chưa sẵn sàng. Bạn có thể tiếp tục tìm việc và xem gợi ý theo hồ sơ." href="/candidate/jobs" action="Khám phá việc làm" /></main>;
  }

  if (featureState === "forbidden") {
    return <main><PageHeader eyebrow="ĐỊNH HƯỚNG NGHỀ NGHIỆP" title="Trợ lý nghề nghiệp" /><EmptyState title="Tài khoản không phù hợp" description="Tài khoản hiện tại không có quyền sử dụng trợ lý AI." href="/login?returnTo=%2Fcandidate%2Fai" action="Đăng nhập lại" /></main>;
  }

  if (featureState === "reauthenticate") {
    return <main><PageHeader eyebrow="ĐỊNH HƯỚNG NGHỀ NGHIỆP" title="Trợ lý nghề nghiệp" /><EmptyState title="Phiên đăng nhập đã hết hạn" description="Hãy đăng nhập lại để tiếp tục trò chuyện." href="/login?returnTo=%2Fcandidate%2Fai" action="Đăng nhập lại" /></main>;
  }

  return (
    <main>
      <PageHeader
        eyebrow="ĐỊNH HƯỚNG NGHỀ NGHIỆP"
        title="Trợ lý nghề nghiệp"
        description="Nhận hỗ trợ tìm việc dựa trên hồ sơ của bạn."
      />
      <section className="chat-layout">
        <section className="panel">
          <div className="section-head">
            <div><h2>Cuộc trò chuyện mới</h2><p className="help">Chia sẻ kỹ năng, kinh nghiệm hoặc công việc bạn đang quan tâm.</p></div>
            <StatusBadge tone={sessionId ? "success" : "warning"}>{sessionId ? "Sẵn sàng trò chuyện" : "Đang chuẩn bị"}</StatusBadge>
          </div>
          <div className="chat-box" aria-live="polite" aria-label="Lịch sử hội thoại trong tab hiện tại">
            {messages.map((message) => (
              message.role === "assistant"
                ? <AssistantMessage content={message.content} sources={message.sources} jobs={message.jobs} searchMeta={message.searchMeta} key={message.id} />
                : <div className="message user" key={message.id}>{message.content}</div>
            ))}
            {pending && statusText ? <div className="message bot" role="status">{statusText}</div> : null}
          </div>
          {cooldownSeconds > 0 ? <InlineAlert variant="warning">Bạn đã gửi quá nhanh. Có thể gửi lại sau <strong>{cooldownSeconds} giây</strong>.</InlineAlert> : null}
          {error ? <InlineAlert variant="error">{error}</InlineAlert> : null}
          <Form className="chat-composer" noValidate onSubmit={sendMessage}>
            <label className="sr-only" htmlFor="ai-chat-message">Tin nhắn cho trợ lý nghề nghiệp</label>
            <div className="field">
              <textarea id="ai-chat-message" className="textarea resize-none" rows={3} value={draft} disabled={!sessionId || pending || cooldownSeconds > 0} placeholder="Hỏi về tìm việc hoặc quy trình ứng tuyển…" aria-invalid={validationAttempted && !!draftValidation.errorCode} aria-describedby="ai-chat-message-count ai-chat-message-error" onChange={(event) => { setDraft(event.target.value); setValidationAttempted(false); }} />
              <p className="character-count" id="ai-chat-message-count">{draftValidation.characterCount.toLocaleString("vi-VN")}/2.000 ký tự</p>
              <ErrorMessage kind="field" id="ai-chat-message-error" hint={<span id="ai-chat-message-error" />}>{validationAttempted && draftValidation.errorMessage ? <>{draftValidation.errorMessage}</> : null}</ErrorMessage>
            </div>
            {pending ? (
              <button className="btn btn-secondary" type="button" onClick={stopStreaming}>Dừng trả lời</button>
            ) : (
              <button className="btn btn-primary" type="submit" disabled={!sessionId || cooldownSeconds > 0}>{cooldownSeconds > 0 ? `Chờ ${cooldownSeconds}s` : sessionBusy ? "Thử lại" : "Gửi tin nhắn"}</button>
            )}
          </Form>
        </section>
        <aside className="panel">
          <p className="eyebrow">LỊCH SỬ TRÒ CHUYỆN</p>
          <h2>Cuộc trò chuyện hiện tại</h2>
          <p className="help">Các tin nhắn hiện chỉ hiển thị trong tab này. Hãy lưu lại thông tin hữu ích trước khi rời trang.</p>
          <InlineAlert variant="warning">Tải lại trang hoặc bắt đầu hội thoại mới sẽ xóa các tin nhắn đang hiển thị.</InlineAlert>
          <button className="btn" type="button" disabled={!sessionId || pending} onClick={startNewConversation}>Bắt đầu hội thoại mới</button>
        </aside>
      </section>
    </main>
  );
}
