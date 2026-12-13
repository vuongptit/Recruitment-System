import { ApiClientError } from "./apiClientCore";
import type { AiChatJobCard } from "./aiChatConversation";

const CANONICAL_UUID_V4 = "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const NUMBERED_JOB_LINE = new RegExp(`^(\\d{1,2})\\.\\s+(.+?\\b(?:mã việc|job ID)\\s+(${CANONICAL_UUID_V4}))$`, "i");
const SUITABLE_JOBS_INTENT = /(?:Suitable Jobs screen|màn [“"]Việc làm phù hợp[”"])/iu;

export interface AiChatJobLine {
  number: number;
  text: string;
  jobId: string;
}

export interface AiChatResponsePresentation {
  text: string;
  introduction: string;
  jobLines: AiChatJobLine[];
  conclusion: string;
  hasSuitableJobsIntent: boolean;
}

function hasUnsafeControl(value: string): boolean {
  return Array.from(value).some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return (codePoint < 32 && character !== "\n" && character !== "\t")
      || (codePoint >= 127 && codePoint <= 159);
  });
}

export function normalizeAiChatAnswer(rawAnswer: string): string {
  const answer = typeof rawAnswer === "string" ? rawAnswer.normalize("NFC").trim() : "";
  if (!answer || Array.from(answer).length > 8_000 || hasUnsafeControl(answer)) {
    throw new ApiClientError({ code: "INVALID_API_RESPONSE" });
  }
  return answer;
}

export function presentAiChatResponse(rawAnswer: string): AiChatResponsePresentation {
  const text = normalizeAiChatAnswer(rawAnswer);
  const lines = text.split("\n");
  const firstJobIndex = lines.findIndex((line) => NUMBERED_JOB_LINE.test(line));
  let lastJobIndex = firstJobIndex;
  const jobLines: AiChatJobLine[] = [];

  if (firstJobIndex >= 0) {
    while (lastJobIndex < lines.length) {
      const match = NUMBERED_JOB_LINE.exec(lines[lastJobIndex]);
      if (!match) break;
      jobLines.push({ number: Number(match[1]), text: match[2], jobId: match[3] });
      lastJobIndex += 1;
    }
  }

  const hasStableSequence = jobLines.length > 0
    && jobLines.every((item, index) => item.number === index + 1);
  return {
    text,
    introduction: hasStableSequence ? lines.slice(0, firstJobIndex).join("\n") : "",
    jobLines: hasStableSequence ? jobLines : [],
    conclusion: hasStableSequence ? lines.slice(lastJobIndex).join("\n") : "",
    hasSuitableJobsIntent: SUITABLE_JOBS_INTENT.test(text),
  };
}

const LEGACY_JOB_ID_SUFFIX = new RegExp(`(?:[;,]\\s*)?\\b(?:mã việc|job ID)\\s+${CANONICAL_UUID_V4}\\b\\.?$`, "i");

/** Fallback converter for legacy plain-text job lines; strips UUID and escaped punctuation. */
export function parseLegacyJobLineToCard(line: AiChatJobLine): AiChatJobCard {
  const cleaned = line.text
    .replace(LEGACY_JOB_ID_SUFFIX, "")
    .replace(/\\([\\`*_{}[\]()#+\-.!|>])/g, "$1")
    .trim();
  const [head = cleaned, ...metaSegments] = cleaned.split(";").map((part) => part.trim()).filter(Boolean);
  const headParts = head.split(/\s+—\s+/).map((part) => part.trim()).filter(Boolean);

  let title = cleaned;
  let companyName: string | null = null;
  let location = "";

  if (headParts.length >= 3) {
    title = headParts[0];
    companyName = headParts[1];
    location = headParts.slice(2).join(" — ");
  } else if (headParts.length === 2) {
    title = headParts[0];
    location = headParts[1];
  } else if (headParts.length === 1) {
    title = headParts[0];
  }

  let jobType = "";
  let salary = "";
  let matchScore: number | null = null;

  for (const segment of metaSegments) {
    const scoreMatch = segment.match(/(?:phù hợp|match)\s*(\d{1,3})\s*%/i);
    if (scoreMatch) {
      matchScore = Math.max(0, Math.min(100, Number(scoreMatch[1])));
      continue;
    }
    if (!jobType && /(?:toàn thời gian|bán thời gian|làm từ xa|thực tập|full-time|part-time|remote|internship)/i.test(segment)) {
      jobType = segment;
      continue;
    }
    if (!salary) {
      salary = segment;
    }
  }

  return {
    id: line.jobId,
    title,
    ...(companyName ? { companyName } : {}),
    location,
    jobType,
    salary,
    ...(matchScore !== null ? { matchScore } : {}),
  };
}
