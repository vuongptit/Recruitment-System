export type AiChatMessageRole = "user" | "assistant";

export const AI_CHAT_SOURCES = {
  profile: { label: "Hồ sơ cá nhân", href: "/candidate/profile" },
  cvs: { label: "Quản lý CV", href: "/candidate/profile/cvs" },
  applications: { label: "Đơn ứng tuyển", href: "/candidate/applications" },
  interviews: { label: "Lịch phỏng vấn", href: "/candidate/interviews" },
  bookmarks: { label: "Việc làm đã lưu", href: "/candidate/bookmarks" },
  jobs: { label: "Tìm việc", href: "/candidate/jobs" },
  companies: { label: "Công ty", href: "/candidate/companies" },
  recommendations: { label: "Gợi ý việc làm", href: "/candidate/ai/recommendations" },
} as const;

export type AiChatSource = keyof typeof AI_CHAT_SOURCES;

export function normalizeAiChatSources(value: unknown): AiChatSource[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((source): source is AiChatSource =>
    typeof source === "string" && Object.hasOwn(AI_CHAT_SOURCES, source),
  ))];
}

export interface AiChatMessage {
  id: string;
  role: AiChatMessageRole;
  content: string;
  sources?: readonly AiChatSource[];
}

export const AI_CHAT_WELCOME_MESSAGE: AiChatMessage = Object.freeze({
  id: "welcome",
  role: "assistant",
  content: "Xin chào! Mình có thể hỗ trợ bạn về tìm việc và quy trình ứng tuyển.",
});

export function createAiChatConversation(): AiChatMessage[] {
  return [{ ...AI_CHAT_WELCOME_MESSAGE }];
}

export function appendAiChatExchange(
  messages: readonly AiChatMessage[],
  userMessage: string,
  answer: string,
  exchangeId: string,
  sources?: readonly AiChatSource[],
): AiChatMessage[] {
  return [
    ...messages,
    { id: `${exchangeId}-user`, role: "user", content: userMessage },
    { id: `${exchangeId}-assistant`, role: "assistant", content: answer, ...(sources?.length ? { sources } : {}) },
  ];
}
