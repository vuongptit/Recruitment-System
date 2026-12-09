"use client";

import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { usePathname } from "next/navigation";
import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import {
  Bot,
  Sparkles,
  X,
  RotateCcw,
  Send,
  ExternalLink,
  ChevronDown,
} from "lucide-react";
import { useCurrentAccount } from "./SessionGate";
import { createChatSessionId, toUserMessage } from "../lib/apiClient";
import {
  appendAiChatExchange,
  type AiChatMessage,
} from "../lib/aiChatConversation";
import {
  classifyAiChatBackpressure,
  runAiChatWithBusyRetry,
} from "../lib/aiChatBackpressure";
import { isAiChatSessionBusy } from "../lib/aiChatSessionLock";
import {
  classifyAiChatFeatureState,
  type AiChatFeatureState,
} from "../lib/aiChatFeatureState";
import { validateAiChatMessage } from "../lib/aiChatMessage";
import { presentAiChatResponse } from "../lib/aiChatResponse";
import { sendAiChatMessage } from "../lib/person2Api";
import { AiChatSources } from "./AiChatSources";
import styles from "./FloatingChatWidget.module.css";

const DEFAULT_WELCOME_MESSAGE: AiChatMessage = {
  id: "welcome-message",
  role: "assistant",
  content:
    "Chào bạn! Bạn có thể hỏi mình về hồ sơ, việc làm phù hợp, đơn ứng tuyển và lịch phỏng vấn.",
};

const SUGGESTIONS = [
  "Gợi ý việc làm phù hợp cho tôi",
  "Hồ sơ của tôi còn thiếu mục nào?",
  "Tôi có lịch phỏng vấn sắp tới không?",
  "Quy trình nộp hồ sơ trên CareerHub",
];

export function FloatingChatWidget() {
  const pathname = usePathname();
  const account = useCurrentAccount();
  const authPage = ["/login", "/register", "/recruiter/login", "/recruiter/register", "/admin/login", "/forgot-password", "/reset-password"].includes(pathname);
  if (
    authPage ||
    account?.role !== "CANDIDATE" ||
    /^\/(?:admin|recruiter)(?:\/|$)/.test(pathname) ||
    ["/candidate/ai", "/candidate/messages", "/messages"].includes(pathname) ||
    pathname.startsWith("/candidate/calls/") ||
    /\/interviews\/.*\/room$/.test(pathname)
  ) {
    return null;
  }
  return <CandidateChatWidget key={account.id} pathname={pathname} />;
}

function CandidateChatWidget({ pathname }: { pathname: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const [isPresent, setIsPresent] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiChatMessage[]>([
    DEFAULT_WELCOME_MESSAGE,
  ]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [featureState, setFeatureState] = useState<AiChatFeatureState>(null);
  const exchangeSequence = useRef(0);
  const chatBodyRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    document.body.classList.add("candidate-ai-enabled");
    return () => document.body.classList.remove("candidate-ai-enabled");
  }, []);

  useEffect(() => {
    const openChat = () => {
      openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setIsOpen(true);
    };
    const toggleChat = () => {
      openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setIsOpen(current => !current);
    };
    window.addEventListener("careerhub:open-ai-chat", openChat);
    window.addEventListener("careerhub:toggle-ai-chat", toggleChat);
    window.dispatchEvent(new Event("careerhub:ai-chat-ready"));
    return () => {
      window.removeEventListener("careerhub:open-ai-chat", openChat);
      window.removeEventListener("careerhub:toggle-ai-chat", toggleChat);
      window.dispatchEvent(new CustomEvent("careerhub:ai-chat-state", { detail: false }));
    };
  }, []);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent("careerhub:ai-chat-state", { detail: isOpen }));
    if (dialogRef.current) dialogRef.current.inert = !isOpen;
    if (isOpen) { setIsPresent(true); return; }
    const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 300;
    const timer = window.setTimeout(() => setIsPresent(false), delay);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || event.target.closest('.ai-assistant-trigger') || dialogRef.current?.contains(event.target)) return;
      setIsOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const focusable = () => Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(
      'a[href], button:not(:disabled), textarea:not(:disabled), input:not(:disabled), [tabindex="0"]',
    ) ?? []).filter(element => element.getClientRects().length > 0);
    focusable()[0]?.focus({ preventScroll: true });
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setIsOpen(false); }
      if (event.key !== "Tab") return;
      const controls = focusable();
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const opener = openerRef.current;
      if (opener?.isConnected && opener.getClientRects().length) opener.focus({ preventScroll: true });
      else document.querySelector<HTMLButtonElement>(".workspace-menu-button")?.focus({ preventScroll: true });
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    // Mobile overlays lock the actual page scroller, not the fixed document.
    const regions = Array.from(document.querySelectorAll<HTMLElement>('[data-page-scroll]'))
      .filter(region => region.getClientRects().length > 0);
    const previous = regions.map(region => ({ region, overflow: region.style.overflow }));
    const media = window.matchMedia('(max-width: 1100px)');
    const updateScrollLock = () => {
      previous.forEach(({ region, overflow }) => { region.style.overflow = media.matches ? 'hidden' : overflow; });
    };
    updateScrollLock();
    media.addEventListener('change', updateScrollLock);
    return () => {
      media.removeEventListener('change', updateScrollLock);
      previous.forEach(({ region, overflow }) => { region.style.overflow = overflow; });
    };
  }, [isOpen]);

  const draftValidation = validateAiChatMessage(draft);

  // Initialize session ID
  useEffect(() => {
    setSessionId(createChatSessionId());
  }, []);

  // Cooldown timer
  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setTimeout(
      () => setCooldownSeconds((curr) => Math.max(0, curr - 1)),
      1000
    );
    return () => window.clearTimeout(timer);
  }, [cooldownSeconds]);

  // Auto scroll to bottom
  useEffect(() => {
    if (isOpen) {
      const chatBody = chatBodyRef.current;
      chatBody?.scrollTo({
        top: chatBody.scrollHeight,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    }
  }, [messages, pending, isOpen]);

  function handleReset() {
    setSessionId(createChatSessionId());
    setMessages([DEFAULT_WELCOME_MESSAGE]);
    setDraft("");
    setError("");
    setCooldownSeconds(0);
    setFeatureState(null);
    exchangeSequence.current = 0;
  }

  async function sendMessageContent(text: string) {
    const activeSessionId = sessionId;
    const validation = validateAiChatMessage(text);
    if (!activeSessionId || validation.errorCode || pending || cooldownSeconds > 0)
      return;

    const message = validation.value;
    setPending(true);
    setError("");

    try {
      const response = await runAiChatWithBusyRetry(() =>
        sendAiChatMessage(activeSessionId, message)
      );
      exchangeSequence.current += 1;
      setMessages((current) =>
        appendAiChatExchange(
          current,
          message,
          response.data.answer,
          `${activeSessionId}-${exchangeSequence.current}`,
          response.data.sources,
        )
      );
      setDraft("");
    } catch (reason: unknown) {
      const nextFeatureState = classifyAiChatFeatureState(reason);
      if (nextFeatureState) {
        setFeatureState(nextFeatureState);
        setError("");
      } else if (isAiChatSessionBusy(reason)) {
        setError(
          "Phiên đang xử lý một tin nhắn khác. Hãy đợi trong giây lát rồi thử lại."
        );
      } else {
        const backpressure = classifyAiChatBackpressure(reason);
        if (backpressure?.kind === "rate-limit") {
          setCooldownSeconds(backpressure.retryAfterSeconds);
          setError("");
        } else if (backpressure?.kind === "busy") {
          setError(
            "Trợ lý AI đang bận. Vui lòng thử lại sau vài giây."
          );
        } else {
          setError(toUserMessage(reason));
        }
      }
    } finally {
      setPending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessageContent(draft);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendMessageContent(draft);
    }
  }

  return (
    <div className={styles.floatingWidgetContainer}>
      {/* Chat Window */}
      {(isOpen || isPresent) && (
        <button className={styles.chatBackdrop} data-state={isOpen ? "open" : "closed"} tabIndex={-1} aria-hidden={!isOpen} type="button" aria-label="Đóng Trợ lý AI" onClick={() => setIsOpen(false)} />
      )}
      {(isOpen || isPresent) && (
        <aside
          id="careerhub-ai-dialog"
          ref={dialogRef}
          className={`${styles.chatWindow} workspace-ai-popup`}
          data-state={isOpen ? "open" : "closed"}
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
                  Hỗ trợ ứng viên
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
                className={styles.headerBtn}
                onClick={() => setIsOpen(false)}
                title="Thu nhỏ cửa sổ chat"
                aria-label="Thu nhỏ cửa sổ chat"
              >
                <ChevronDown size={18} />
              </button>
            </div>
          </div>

          {/* Body */}
          <div className={styles.chatBody} ref={chatBodyRef}>
            {/* Feature State Banners */}
            {featureState === "hidden" && (
              <div className={`${styles.noticeBanner} ${styles.noticeWarning}`}>
                Tính năng Trợ lý AI hiện chưa sẵn sàng trên hệ thống.
              </div>
            )}
            {featureState === "forbidden" && (
              <div className={`${styles.noticeBanner} ${styles.noticeWarning}`}>
                Quyền truy cập dành riêng cho tài khoản ứng viên.
              </div>
            )}
            {featureState === "reauthenticate" && (
              <div className={`${styles.noticeBanner} ${styles.noticeWarning}`}>
                Phiên đăng nhập đã hết hạn. Vui lòng{" "}
                <Link href={`/login?returnTo=${encodeURIComponent(pathname)}`}>
                  đăng nhập lại
                </Link>
                .
              </div>
            )}

            {/* Messages */}
            {messages.map((msg) => {
              const isUser = msg.role === "user";
              if (isUser) {
                return (
                  <div key={msg.id} className={`${styles.msgRow} ${styles.msgRowUser}`}>
                    <div className={`${styles.bubble} ${styles.bubbleUser}`}>
                      {msg.content}
                    </div>
                  </div>
                );
              }

              // Assistant message
              const presentation = presentAiChatResponse(msg.content);
              return (
                <div key={msg.id} className={`${styles.msgRow} ${styles.msgRowAssistant}`}>
                  <div className={styles.msgAvatar}>
                    <Bot size={16} />
                  </div>
                  <div className={`${styles.bubble} ${styles.bubbleAssistant}`}>
                    {presentation.jobLines.length > 0 ? (
                      <div>
                        {presentation.introduction && <p style={{ margin: "0 0 6px 0" }}>{presentation.introduction}</p>}
                        {presentation.jobLines.map((job) => (
                          <div key={job.jobId} className={styles.jobItemCard}>
                            <div>{job.text}</div>
                            <Link
                              href={`/candidate/jobs/${job.jobId}`}
                              className={styles.jobItemLink}
                              onClick={() => setIsOpen(false)}
                            >
                              Xem chi tiết việc làm
                              <ExternalLink size={12} />
                            </Link>
                          </div>
                        ))}
                        {presentation.conclusion && <p style={{ margin: "6px 0 0 0" }}>{presentation.conclusion}</p>}
                      </div>
                    ) : (
                      <div style={{ whiteSpace: "pre-wrap" }}>{presentation.text}</div>
                    )}

                    <AiChatSources sources={msg.sources} className={styles.actionButton} onNavigate={() => setIsOpen(false)} />
                    {presentation.hasSuitableJobsIntent && !msg.sources?.includes("recommendations") && (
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

            {/* Quick Suggestions (show when only welcome message exists) */}
            {messages.length === 1 && (
              <div className={styles.welcomeCard}>
                <strong>💡 Câu hỏi gợi ý nhanh:</strong>
                <div className={styles.promptChips}>
                  {SUGGESTIONS.map((suggestion) => (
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

            {/* Typing Indicator */}
            {pending && (
              <div className={`${styles.msgRow} ${styles.msgRowAssistant}`}>
                <div className={styles.msgAvatar}>
                  <Bot size={16} />
                </div>
                <div className={styles.typingRow}>
                  <span className={styles.typingDot} />
                  <span className={styles.typingDot} />
                  <span className={styles.typingDot} />
                </div>
              </div>
            )}

            {/* Cooldown notice */}
            {cooldownSeconds > 0 && (
              <div className={`${styles.noticeBanner} ${styles.noticeWarning}`}>
                Bạn đã gửi quá nhanh. Có thể gửi lại sau <strong>{cooldownSeconds} giây</strong>.
              </div>
            )}

            {/* Error notice */}
            {error && (
              <div className={`${styles.noticeBanner} ${styles.noticeDanger}`}>
                {error}
              </div>
            )}

          </div>

          {/* Footer Composer */}
          <div className={styles.chatFooter}>
            <form className={styles.composerForm} onSubmit={handleSubmit}>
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
              <button
                type="submit"
                className={styles.sendButton}
                disabled={
                  pending ||
                  cooldownSeconds > 0 ||
                  !draft.trim()
                }
                title="Gửi tin nhắn (Enter)"
                aria-label="Gửi tin nhắn"
              >
                <Send size={16} />
              </button>
            </form>
            <div className={styles.footerMeta}>
              <span>Nhấn Enter để gửi, Shift+Enter xuống dòng</span>
              <span>{draft.length}/2.000</span>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
