"use client";

import { Form } from "@/components/Form";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { usePathname, useSearchParams } from "next/navigation";
import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import {
  Bot,
  Sparkles,
  RotateCcw,
  Send,
  ExternalLink,
  Maximize2,
  Minimize2,
  Square,
  X,
} from "lucide-react";
import { useCurrentAccount } from "./SessionGate";
import { ApiClientError, createChatSessionId, toUserMessage } from "../lib/apiClient";
import {
  resolveAiChatFilteredJobsHref,
  type AiChatMessage,
} from "../lib/aiChatConversation";
import { classifyAiChatBackpressure } from "../lib/aiChatBackpressure";
import { isAiChatSessionBusy } from "../lib/aiChatSessionLock";
import {
  classifyAiChatFeatureState,
  type AiChatFeatureState,
} from "../lib/aiChatFeatureState";
import { validateAiChatMessage } from "../lib/aiChatMessage";
import {
  parseLegacyJobLineToCard,
  presentAiChatResponse,
} from "../lib/aiChatResponse";
import { streamAiChatMessage } from "../lib/person2Api";
import { portalSection, type AccountRole } from "../lib/portalRoutes";
import { AiChatSources } from "./AiChatSources";
import { AiChatMarkdown } from "./AiChatMarkdown";
import { AiChatJobCards } from "./AiChatJobCards";
import styles from "./FloatingChatWidget.module.css";
import { InlineAlert } from "@/components/InlineAlert";

const ROLE_CONFIG: Record<
  AccountRole,
  { subtitle: string; welcome: string; suggestions: readonly string[] }
> = {
  CANDIDATE: {
    subtitle: "Hỗ trợ ứng viên",
    welcome:
      "Chào bạn! Bạn có thể hỏi mình về việc làm (theo từ khóa hoặc phù hợp với CV), hồ sơ, đơn ứng tuyển, lịch phỏng vấn và cách dùng CareerHub.",
    suggestions: [
      "Tìm việc Odoo phù hợp với tôi",
      "Gợi ý việc làm phù hợp cho tôi",
      "Hồ sơ của tôi còn thiếu mục nào?",
      "CareerHub là gì và có những chức năng nào?",
    ],
  },
  RECRUITER: {
    subtitle: "Hỗ trợ nhà tuyển dụng",
    welcome:
      "Chào bạn! Mình có thể tra cứu tin tuyển dụng, doanh nghiệp trên CareerHub và giải đáp quy trình đăng tin, duyệt đơn, đặt lịch phỏng vấn hay gợi ý ứng viên AI.",
    suggestions: [
      "Quy trình xác minh công ty và đăng tin tuyển dụng",
      "Tìm việc Odoo đang mở trên hệ thống",
      "Cách đặt lịch và dời lịch phỏng vấn cho ứng viên",
      "CareerHub hỗ trợ nhà tuyển dụng những gì?",
    ],
  },
  ADMIN: {
    subtitle: "Hỗ trợ quản trị viên",
    welcome:
      "Chào bạn! Mình có thể tra cứu thông tin tin tuyển dụng, doanh nghiệp công khai và giải đáp quy trình kiểm duyệt, báo cáo vi phạm hay xuất thống kê trên CareerHub.",
    suggestions: [
      "Quy trình duyệt xác minh công ty và kiểm duyệt tin",
      "Cách xuất báo cáo thống kê CSV/XLSX",
      "Tìm việc Odoo đang mở trên hệ thống",
      "Tổng quan nghiệp vụ và các vai trò trên CareerHub",
    ],
  },
};

function formatStatusPhase(phase: string, detail?: string): string {
  if (phase === "searching_jobs") {
    return detail ? `Đang tìm việc làm “${detail}”…` : "Đang tìm kiếm việc làm…";
  }
  if (phase === "searching_companies") {
    return detail ? `Đang tra cứu công ty “${detail}”…` : "Đang tra cứu công ty…";
  }
  if (phase === "loading_stats") {
    return detail
      ? `Đang thống kê mức lương khu vực “${detail}”…`
      : "Đang tổng hợp thống kê mức lương…";
  }
  if (phase === "loading_profile") return "Đang đối chiếu hồ sơ & CV của bạn…";
  if (phase === "loading_recommendations") return "Đang tải gợi ý việc làm phù hợp…";
  if (phase === "generating") return "Đang tổng hợp câu trả lời…";
  return "Đang phân tích câu hỏi…";
}

export function FloatingChatWidget() {
  const pathname = usePathname();
  const account = useCurrentAccount();
  const authPage = [
    "/login",
    "/register",
    "/signup",
    "/recruiter/login",
    "/recruiter/register",
    "/admin/login",
    "/forgot-password",
    "/forrgot-password",
    "/reset-password",
  ].includes(pathname);
  if (
    authPage ||
    !account ||
    pathname === "/candidate/ai" ||
    pathname.startsWith("/candidate/calls/") ||
    pathname.startsWith("/recruiter/calls/") ||
    /\/interviews\/.*\/room$/.test(pathname)
  ) {
    return null;
  }
  return (
    <PortalChatWidget
      key={`${account.id}-${account.role}`}
      pathname={pathname}
      role={account.role}
    />
  );
}

function PortalChatWidget({
  pathname,
  role,
}: {
  pathname: string;
  role: AccountRole;
}) {
  const roleCopy = ROLE_CONFIG[role];
  const searchParams = useSearchParams();
  const inConversation = pathname === portalSection(role, "messages") && Boolean(searchParams.get("chat"));
  const makeWelcome = (): AiChatMessage => ({
    id: "welcome-message",
    role: "assistant",
    content: roleCopy.welcome,
  });

  const [isOpen, setIsOpen] = useState(false);
  const [isPresent, setIsPresent] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiChatMessage[]>(() => [makeWelcome()]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [error, setError] = useState("");
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [featureState, setFeatureState] = useState<AiChatFeatureState>(null);
  const exchangeSequence = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const chatBodyRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (inConversation) setIsOpen(false);
  }, [inConversation]);

  useEffect(() => {
    document.body.classList.add("candidate-ai-enabled");
    return () => document.body.classList.remove("candidate-ai-enabled");
  }, []);

  useEffect(() => {
    const openChat = () => setIsOpen(true);
    const toggleChat = () => setIsOpen((current) => !current);
    window.addEventListener("careerhub:open-ai-chat", openChat);
    window.addEventListener("careerhub:toggle-ai-chat", toggleChat);
    window.dispatchEvent(new Event("careerhub:ai-chat-ready"));
    return () => {
      window.removeEventListener("careerhub:open-ai-chat", openChat);
      window.removeEventListener("careerhub:toggle-ai-chat", toggleChat);
      window.dispatchEvent(
        new CustomEvent("careerhub:ai-chat-state", { detail: false }),
      );
    };
  }, []);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("careerhub:ai-chat-state", { detail: isOpen }),
    );
    if (dialogRef.current) dialogRef.current.inert = !isOpen;
    if (isOpen) {
      setIsPresent(true);
      return;
    }
    const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 0
      : 260;
    const timer = window.setTimeout(() => setIsPresent(false), delay);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  // Auto-hide when clicking/tapping outside the chat box & toggle button
  useEffect(() => {
    if (!isOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (dialogRef.current?.contains(event.target)) return;
      if (launcherRef.current?.contains(event.target)) return;
      setIsOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const focusable = () =>
      Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not(:disabled), textarea:not(:disabled), input:not(:disabled), [tabindex="0"]',
        ) ?? [],
      ).filter((element) => element.getClientRects().length > 0);
    focusable()[0]?.focus({ preventScroll: true });
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setIsOpen(false);
        launcherRef.current?.focus({ preventScroll: true });
      }
      if (event.key !== "Tab") return;
      const controls = focusable();
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const regions = Array.from(
      document.querySelectorAll<HTMLElement>("[data-page-scroll]"),
    ).filter((region) => region.getClientRects().length > 0);
    const previous = regions.map((region) => ({
      region,
      overflow: region.style.overflow,
    }));
    const media = window.matchMedia("(max-width: 1100px)");
    const updateScrollLock = () => {
      previous.forEach(({ region, overflow }) => {
        region.style.overflow = media.matches ? "hidden" : overflow;
      });
    };
    updateScrollLock();
    media.addEventListener("change", updateScrollLock);
    return () => {
      media.removeEventListener("change", updateScrollLock);
      previous.forEach(({ region, overflow }) => {
        region.style.overflow = overflow;
      });
    };
  }, [isOpen]);

  useEffect(() => {
    setSessionId(createChatSessionId());
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setTimeout(
      () => setCooldownSeconds((curr) => Math.max(0, curr - 1)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [cooldownSeconds]);

  useEffect(() => {
    if (isOpen) {
      const chatBody = chatBodyRef.current;
      chatBody?.scrollTo({
        top: chatBody.scrollHeight,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
    }
  }, [messages, pending, statusText, isOpen, isExpanded]);

  function handleStop() {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
  }

  function handleReset() {
    handleStop();
    setSessionId(createChatSessionId());
    setMessages([makeWelcome()]);
    setDraft("");
    setError("");
    setStatusText("");
    setCooldownSeconds(0);
    setFeatureState(null);
    exchangeSequence.current = 0;
  }

  async function sendMessageContent(text: string) {
    const activeSessionId = sessionId;
    const validation = validateAiChatMessage(text);
    if (
      !activeSessionId ||
      validation.errorCode ||
      pending ||
      cooldownSeconds > 0
    ) {
      return;
    }

    const message = validation.value;
    exchangeSequence.current += 1;
    const exchangeId = `${activeSessionId}-${exchangeSequence.current}`;
    const userMsgId = `${exchangeId}-user`;
    const assistantMsgId = `${exchangeId}-assistant`;

    const controller = new AbortController();
    abortControllerRef.current = controller;

    setPending(true);
    setStatusText("Đang phân tích câu hỏi…");
    setError("");
    setDraft("");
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
            setStatusText(formatStatusPhase(phase, detail));
          },
          onDelta: (_delta, accumulated) => {
            receivedDelta = true;
            setStatusText("");
            setMessages((current) =>
              current.map((item) =>
                item.id === assistantMsgId
                  ? { ...item, content: accumulated }
                  : item,
              ),
            );
          },
          onJobs: (jobs, searchMeta) => {
            setMessages((current) =>
              current.map((item) =>
                item.id === assistantMsgId
                  ? { ...item, jobs, ...(searchMeta ? { searchMeta } : {}) }
                  : item,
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
                ...(response.data.sources?.length
                  ? { sources: response.data.sources }
                  : {}),
                ...(response.data.jobs?.length
                  ? { jobs: response.data.jobs }
                  : {}),
                ...(response.data.searchMeta
                  ? { searchMeta: response.data.searchMeta }
                  : {}),
              }
            : item,
        ),
      );
    } catch (reason: unknown) {
      const isCancelled =
        reason instanceof ApiClientError && reason.code === "REQUEST_CANCELLED";
      if (!receivedDelta) {
        setMessages((current) =>
          current.filter((item) => item.id !== assistantMsgId),
        );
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
        setError(
          "Phiên đang xử lý một tin nhắn khác. Hãy đợi trong giây lát rồi thử lại.",
        );
      } else {
        const backpressure = classifyAiChatBackpressure(reason);
        if (backpressure?.kind === "rate-limit") {
          setCooldownSeconds(backpressure.retryAfterSeconds);
          setError("");
        } else if (backpressure?.kind === "busy") {
          setError("Trợ lý AI đang bận. Vui lòng thử lại sau vài giây.");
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

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    return sendMessageContent(draft);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendMessageContent(draft);
    }
  }

  if (inConversation) return null;

  return (
    <div className={styles.floatingWidgetContainer}>
      {/* Mobile Backdrop */}
      {(isOpen || isPresent) && (
        <button
          className={styles.chatBackdrop}
          data-state={isOpen ? "open" : "closed"}
          tabIndex={-1}
          aria-hidden={!isOpen}
          type="button"
          aria-label="Đóng Trợ lý AI"
          onClick={() => setIsOpen(false)}
        />
      )}

      {/* Chat Popup Window */}
      {(isOpen || isPresent) && (
        <aside
          id="careerhub-ai-dialog"
          ref={dialogRef}
          className={`${styles.chatWindow} workspace-ai-popup`}
          data-state={isOpen ? "open" : "closed"}
          data-expanded={isExpanded ? "true" : "false"}
          aria-hidden={!isOpen}
          aria-label="Hộp thoại Trợ lý AI CareerHub"
          role="dialog"
          aria-modal="true"
        >
          {/* Header */}
          <div className={styles.chatHeader}>
            <div className={styles.headerInfo}>
              <div className={styles.botAvatar}>
                <Bot size={22} aria-hidden="true" />
                <span className={styles.onlineBadge} />
              </div>
              <div>
                <h3 className={styles.headerTitle}>CareerHub AI</h3>
                <p className={styles.headerSubtitle}>
                  <Sparkles size={12} aria-hidden="true" />
                  {roleCopy.subtitle}
                </p>
              </div>
            </div>
            <div className={styles.headerActions}>
              <button
                type="button"
                className={styles.headerBtn}
                onClick={handleReset}
                title="Bắt đầu hội thoại mới"
                aria-label="Bắt đầu hội thoại mới"
                disabled={pending}
              >
                <RotateCcw size={16} />
              </button>
              <button
                type="button"
                className={`${styles.headerBtn} ${styles.expandBtn}`}
                onClick={() => setIsExpanded((curr) => !curr)}
                title={isExpanded ? "Thu gọn khung chat" : "Phóng to khung chat"}
                aria-label={isExpanded ? "Thu gọn khung chat" : "Phóng to khung chat"}
                aria-pressed={isExpanded}
              >
                {isExpanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              </button>
            </div>
          </div>

          {/* Body */}
          <div className={styles.chatBody} ref={chatBodyRef}>
            {featureState === "hidden" && (
              <InlineAlert variant="warning">
                Tính năng Trợ lý AI hiện chưa sẵn sàng trên hệ thống.
              </InlineAlert>
            )}
            {featureState === "forbidden" && (
              <InlineAlert variant="warning">
                Tài khoản hiện tại không có quyền sử dụng Trợ lý AI.
              </InlineAlert>
            )}
            {featureState === "reauthenticate" && (
              <InlineAlert variant="warning">
                Phiên đăng nhập đã hết hạn. Vui lòng{" "}
                <Link href={`/login?returnTo=${encodeURIComponent(pathname)}`}>
                  đăng nhập lại
                </Link>
                .
              </InlineAlert>
            )}

            {/* Messages */}
            {messages.map((msg) => {
              const isUser = msg.role === "user";
              if (isUser) {
                return (
                  <div
                    key={msg.id}
                    className={`${styles.msgRow} ${styles.msgRowUser}`}
                  >
                    <div className={`${styles.bubble} ${styles.bubbleUser}`}>
                      {msg.content}
                    </div>
                  </div>
                );
              }

              if (!msg.content) {
                return null;
              }

              let presentation;
              try {
                presentation = presentAiChatResponse(msg.content);
              } catch {
                presentation = {
                  text: msg.content,
                  introduction: "",
                  jobLines: [],
                  conclusion: "",
                  hasSuitableJobsIntent: false,
                };
              }

              const structuredJobs = msg.jobs?.length
                ? msg.jobs
                : presentation.jobLines.map(parseLegacyJobLineToCard);
              const hasLegacySplit =
                !msg.jobs?.length && presentation.jobLines.length > 0;

              return (
                <div
                  key={msg.id}
                  className={`${styles.msgRow} ${styles.msgRowAssistant}`}
                >
                  <div className={styles.msgAvatar}>
                    <Bot size={16} />
                  </div>
                  <div className={`${styles.bubble} ${styles.bubbleAssistant}`}>
                    {hasLegacySplit ? (
                      <div>
                        {presentation.introduction && (
                          <AiChatMarkdown
                            text={presentation.introduction}
                            className={styles.jobIntro}
                          />
                        )}
                        <AiChatJobCards jobs={structuredJobs} role={role} />
                        {presentation.conclusion && (
                          <AiChatMarkdown
                            text={presentation.conclusion}
                            className={styles.jobOutro}
                          />
                        )}
                      </div>
                    ) : (
                      <>
                        <AiChatMarkdown text={presentation.text} />
                        {structuredJobs.length > 0 ? (
                          <AiChatJobCards jobs={structuredJobs} role={role} />
                        ) : null}
                      </>
                    )}

                    {msg.searchMeta ? (
                      <Link
                        href={resolveAiChatFilteredJobsHref(msg.searchMeta, role)}
                        className={styles.actionButton}
                      >
                        {msg.searchMeta.total > 0
                          ? `Xem tất cả kết quả (${msg.searchMeta.total.toLocaleString("vi-VN")} việc làm)`
                          : "Mở trang Tìm việc"}
                        <ExternalLink size={13} />
                      </Link>
                    ) : null}

                    <AiChatSources
                      sources={
                        msg.searchMeta
                          ? msg.sources?.filter((s) => s !== "jobs")
                          : msg.sources
                      }
                      role={role}
                      className={styles.actionButton}
                      onNavigate={() => setIsOpen(false)}
                    />
                    {role === "CANDIDATE" &&
                      presentation.hasSuitableJobsIntent &&
                      !msg.sources?.includes("recommendations") && (
                        <Link
                          href="/candidate/jobs#suitable-jobs"
                          className={styles.actionButton}
                          onClick={() => setIsOpen(false)}
                        >
                          Mở Việc làm phù hợp
                          <ExternalLink size={13} />
                        </Link>
                      )}
                  </div>
                </div>
              );
            })}

            {/* Quick Suggestions */}
            {messages.length === 1 && (
              <div className={styles.welcomeCard}>
                <strong>Câu hỏi gợi ý nhanh:</strong>
                <div className={styles.promptChips}>
                  {roleCopy.suggestions.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      className={styles.chip}
                      onClick={() => void sendMessageContent(suggestion)}
                      disabled={pending || cooldownSeconds > 0}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Status / Typing Indicator */}
            {pending && statusText && (
              <div className={`${styles.msgRow} ${styles.msgRowAssistant}`}>
                <div className={styles.msgAvatar}>
                  <Bot size={16} />
                </div>
                <div className={styles.typingRow} role="status" aria-live="polite">
                  <span className={styles.typingDot} />
                  <span className={styles.typingDot} />
                  <span className={styles.typingDot} />
                  <span className={styles.statusLabel}>{statusText}</span>
                </div>
              </div>
            )}

            {cooldownSeconds > 0 && (
              <InlineAlert variant="warning">
                Bạn đã gửi quá nhanh. Có thể gửi lại sau{" "}
                <strong>{cooldownSeconds} giây</strong>.
              </InlineAlert>
            )}

            {error && <InlineAlert variant="error">{error}</InlineAlert>}
          </div>

          {/* Footer Composer */}
          <div className={styles.chatFooter}>
            <Form className={styles.composerForm} onSubmit={handleSubmit}>
              <textarea
                className={styles.inputField}
                rows={1}
                value={draft}
                placeholder="Nhập câu hỏi cho trợ lý AI..."
                aria-label="Tin nhắn cho trợ lý CareerHub"
                disabled={pending || cooldownSeconds > 0}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleKeyDown}
                maxLength={2000}
              />
              {pending ? (
                <button
                  type="button"
                  className={`${styles.sendButton} ${styles.stopButton}`}
                  onClick={handleStop}
                  title="Dừng trả lời"
                  aria-label="Dừng trả lời"
                >
                  <Square size={14} fill="currentColor" />
                </button>
              ) : (
                <button
                  type="submit"
                  className={styles.sendButton}
                  disabled={cooldownSeconds > 0 || !draft.trim()}
                  title="Gửi tin nhắn (Enter)"
                  aria-label="Gửi tin nhắn"
                >
                  <Send size={16} />
                </button>
              )}
            </Form>
            <div className={styles.footerMeta}>
              <span>Enter gửi · Shift+Enter xuống dòng</span>
              <span>{draft.length}/2.000</span>
            </div>
          </div>
        </aside>
      )}

      {/* Right-side Floating Chatbot Launcher Icon (toggle open/close) */}
      <button
        ref={launcherRef}
        type="button"
        className={styles.launcherButton}
        data-open={isOpen ? "true" : "false"}
        aria-label={isOpen ? "Ẩn Trợ lý AI CareerHub" : "Mở Trợ lý AI CareerHub"}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls="careerhub-ai-dialog"
        onClick={() => setIsOpen((curr) => !curr)}
      >
        {isOpen ? <X size={22} aria-hidden="true" /> : <Bot size={24} aria-hidden="true" />}
      </button>
    </div>
  );
}
