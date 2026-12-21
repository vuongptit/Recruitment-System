import type { AccountRole } from "./portalRoutes";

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

export function resolveAiChatSourceLink(
  source: AiChatSource,
  role: AccountRole = "CANDIDATE",
): { label: string; href: string } | null {
  if (role === "CANDIDATE") return AI_CHAT_SOURCES[source];
  if (role === "RECRUITER") {
    const recruiterMap: Partial<Record<AiChatSource, { label: string; href: string }>> = {
      jobs: { label: "Khám phá việc làm", href: "/recruiter/job-search" },
      companies: { label: "Hồ sơ công ty", href: "/recruiter/company" },
      applications: { label: "Đơn ứng tuyển", href: "/recruiter/applications" },
      recommendations: { label: "Gợi ý ứng viên", href: "/recruiter/candidate-recommendations" },
      profile: { label: "Hồ sơ tài khoản", href: "/recruiter/profile" },
    };
    return recruiterMap[source] ?? null;
  }
  const adminMap: Partial<Record<AiChatSource, { label: string; href: string }>> = {
    jobs: { label: "Quản lý tin tuyển dụng", href: "/admin/jobs" },
    companies: { label: "Quản lý công ty", href: "/admin/companies" },
    profile: { label: "Hồ sơ quản trị", href: "/admin/profile" },
  };
  return adminMap[source] ?? null;
}

export function resolveAiChatJobDetailHref(
  jobId: string,
  role: AccountRole = "CANDIDATE",
): string {
  if (role === "RECRUITER") return `/recruiter/job-search/${jobId}`;
  if (role === "ADMIN") return "/admin/jobs";
  return `/candidate/jobs/${jobId}`;
}

export function normalizeAiChatSources(value: unknown): AiChatSource[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((source): source is AiChatSource =>
    typeof source === "string" && Object.hasOwn(AI_CHAT_SOURCES, source),
  ))];
}

export interface AiChatJobCard {
  id: string;
  title: string;
  companyName?: string | null;
  location: string;
  jobType: string;
  salary: string;
  matchScore?: number | null;
}

const CANONICAL_UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function unescapeChatJobText(value: string): string {
  return value.replace(/\\([\\`*_{}[\]()#+\-.!|>])/g, "$1").trim();
}

export function normalizeAiChatJobCards(value: unknown): AiChatJobCard[] {
  if (!Array.isArray(value)) return [];
  const cards: AiChatJobCard[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const id = typeof raw.id === "string" ? raw.id.trim() : "";
    const title = typeof raw.title === "string" ? unescapeChatJobText(raw.title) : "";
    const location = typeof raw.location === "string" ? unescapeChatJobText(raw.location) : "";
    const jobType = typeof raw.jobType === "string" ? unescapeChatJobText(raw.jobType) : "";
    const salary = typeof raw.salary === "string" ? unescapeChatJobText(raw.salary) : "";
    if (!CANONICAL_UUID_V4_RE.test(id) || !title || seen.has(id)) continue;
    seen.add(id);
    const companyName =
      typeof raw.companyName === "string" && raw.companyName.trim()
        ? unescapeChatJobText(raw.companyName)
        : null;
    const rawScore = raw.matchScore;
    const matchScore =
      typeof rawScore === "number" && Number.isFinite(rawScore)
        ? Math.max(0, Math.min(100, Math.round(rawScore)))
        : null;
    cards.push({
      id,
      title,
      ...(companyName ? { companyName } : {}),
      location,
      jobType,
      salary,
      ...(matchScore !== null ? { matchScore } : {}),
    });
  }
  return cards;
}

export interface AiChatSearchMeta {
  query?: string | null;
  location?: string | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  jobType?: string | null;
  total: number;
}

export function normalizeAiChatSearchMeta(value: unknown): AiChatSearchMeta | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const query = typeof raw.query === "string" && raw.query.trim() ? raw.query.trim() : null;
  const location = typeof raw.location === "string" && raw.location.trim() ? raw.location.trim() : null;
  const salaryMin =
    typeof raw.salaryMin === "number" && Number.isFinite(raw.salaryMin) && raw.salaryMin >= 0
      ? Math.round(raw.salaryMin)
      : null;
  const salaryMax =
    typeof raw.salaryMax === "number" && Number.isFinite(raw.salaryMax) && raw.salaryMax >= 0
      ? Math.round(raw.salaryMax)
      : null;
  const jobType =
    typeof raw.jobType === "string" && ["FULL_TIME", "PART_TIME", "REMOTE", "INTERNSHIP"].includes(raw.jobType)
      ? raw.jobType
      : null;
  const total =
    typeof raw.total === "number" && Number.isFinite(raw.total) && raw.total >= 0
      ? Math.round(raw.total)
      : 0;
  if (!query && !location && salaryMin === null && salaryMax === null && !jobType && total === 0) {
    return null;
  }
  return { query, location, salaryMin, salaryMax, jobType, total };
}

export function resolveAiChatFilteredJobsHref(
  meta: AiChatSearchMeta,
  role: AccountRole = "CANDIDATE",
): string {
  const basePath =
    role === "RECRUITER"
      ? "/recruiter/job-search"
      : role === "ADMIN"
        ? "/admin/jobs"
        : "/candidate/jobs";
  if (role === "ADMIN") return basePath;
  const params = new URLSearchParams();
  if (meta.query) params.set("q", meta.query);
  if (meta.location) params.set("location", meta.location);
  if (meta.salaryMin !== null && meta.salaryMin !== undefined) {
    params.set("salaryMin", String(meta.salaryMin));
  }
  if (meta.salaryMax !== null && meta.salaryMax !== undefined) {
    params.set("salaryMax", String(meta.salaryMax));
  }
  if (meta.jobType) params.set("jobType", meta.jobType);
  if (meta.salaryMin !== null || meta.salaryMax !== null) {
    params.set("sort", "SALARY_DESC");
  }
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export interface AiChatMessage {
  id: string;
  role: AiChatMessageRole;
  content: string;
  sources?: readonly AiChatSource[];
  jobs?: readonly AiChatJobCard[];
  searchMeta?: AiChatSearchMeta | null;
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
