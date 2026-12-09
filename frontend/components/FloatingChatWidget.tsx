"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, FormEvent, KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Bot,
  Sparkles,
  X,
  RotateCcw,
  Send,
  ExternalLink,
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

const AiChatAvailable = createContext(false);

export function AiChatOverlayProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const account = useCurrentAccount();
  const candidateId = account?.role === "CANDIDATE" ? account.id : undefined;
  const [openPath, setOpenPath] = useState<string | null>(null);
  const authPage = ["/login", "/register", "/recruiter/login", "/recruiter/register", "/admin/login", "/forgot-password", "/reset-password"].includes(pathname);
  const available = !!candidateId && !authPage && !/^\/(?:admin|recruiter)(?:\/|$)/.test(pathname)
    && pathname !== "/candidate/ai" && !/\/interviews\/.*\/room$/.test(pathname)
    && !pathname.startsWith("/candidate/calls/");
  const isOpen = available && openPath === pathname;
  useEffect(() => { setOpenPath(null); }, [candidateId, pathname]);

  return (
    <AiChatAvailable.Provider value={available}>
      <Dialog.Root open={isOpen} onOpenChange={open => setOpenPath(open ? pathname : null)}>
        {children}
        {candidateId && <CandidateChatWidget key={candidateId} pathname={pathname} isOpen={isOpen} close={() => setOpenPath(null)} />}
      </Dialog.Root>
    </AiChatAvailable.Provider>
  );
}

export function AiChatHeaderButton() {
  if (!useContext(AiChatAvailable)) return null;
  return (
    <Dialog.Trigger asChild>
      <button type="button" className={`notification-bell ${styles.headerTrigger}`} data-ai-chat-trigger aria-label="Mở Trợ lý AI CareerHub" title="Trợ lý AI">
        <Sparkles size={19} strokeWidth={1.8} aria-hidden="true" />
        <span className={styles.triggerLabel}>Trợ lý AI</span>
      </button>
    </Dialog.Trigger>
  );
}

function CandidateChatWidget({ pathname, isOpen, close }: { pathname: string; isOpen: boolean; close: () => void }) {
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
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const closeButtonRef = useRef<HTMLButtonElement>(null);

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
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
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
    <Dialog.Portal>
        <Dialog.Overlay className={styles.chatBackdrop} />
        <Dialog.Content
          className={styles.chatWindow}
          onOpenAutoFocus={event => { event.preventDefault(); closeButtonRef.current?.focus(); }}
        >
          {/* Header */}
          <div className={styles.chatHeader}>
            <div className={styles.headerInfo}>
              <div className={styles.botAvatar}>
                <Bot size={22} aria-hidden="true" />
                <span className={styles.onlineBadge} />
              </div>
              <div>
                <Dialog.Title className={styles.headerTitle}>CareerHub AI</Dialog.Title>
                <Dialog.Description className={styles.headerSubtitle}>
                  <Sparkles size={12} aria-hidden="true" />
                  Hỗ trợ ứng viên
                </Dialog.Description>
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
              <Dialog.Close
                ref={closeButtonRef}
                type="button"
                className={styles.headerBtn}
                title="Đóng Trợ lý AI"
                aria-label="Đóng Trợ lý AI"
              >
                <X size={18} aria-hidden="true" />
              </Dialog.Close>
            </div>
          </div>

          {/* Body */}
          <div className={styles.chatBody}>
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
                              onClick={close}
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

                    <AiChatSources sources={msg.sources} className={styles.actionButton} onNavigate={close} />
                    {presentation.hasSuitableJobsIntent && !msg.sources?.includes("recommendations") && (
                      <Link
                        href="/candidate/jobs#suitable-jobs"
                        className={styles.actionButton}
                        onClick={close}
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

            <div ref={messagesEndRef} />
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
        </Dialog.Content>
    </Dialog.Portal>
  );
}
