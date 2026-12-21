import { ApiClientError } from "./apiClientCore";
import {
  normalizeAiChatJobCards,
  normalizeAiChatSearchMeta,
  normalizeAiChatSources,
  type AiChatJobCard,
  type AiChatSearchMeta,
  type AiChatSource,
} from "./aiChatConversation";
import { assertChatResponseSession } from "./aiChatSession";
import { normalizeAiChatAnswer } from "./aiChatResponse";

export interface AiChatStreamStatus {
  phase: string;
  detail?: string;
}

export interface AiChatStreamCallbacks {
  onStatus?: (status: AiChatStreamStatus) => void;
  onDelta?: (delta: string, accumulated: string) => void;
  onJobs?: (jobs: AiChatJobCard[], searchMeta: AiChatSearchMeta | null) => void;
}

export interface AiChatStreamResult {
  sessionId: string;
  answer: string;
  sources?: AiChatSource[];
  jobs?: AiChatJobCard[];
  searchMeta?: AiChatSearchMeta | null;
}

function hasUnsafeControl(value: string): boolean {
  return Array.from(value).some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return (codePoint < 32 && character !== "\n" && character !== "\t")
      || (codePoint >= 127 && codePoint <= 159);
  });
}

function parseSseBlock(block: string): { event: string; data: string } | null {
  const lines = block.split("\n");
  let eventName = "message";
  const dataLines: string[] = [];
  for (const rawLine of lines) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (!line || line.startsWith(":")) continue;
    if (line.startsWith("event:")) {
      eventName = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }
  if (!dataLines.length) return null;
  return { event: eventName, data: dataLines.join("\n") };
}

export async function consumeAiChatSseStream(
  body: ReadableStream<Uint8Array>,
  expectedSessionId: string,
  callbacks: AiChatStreamCallbacks = {},
  signal?: AbortSignal,
): Promise<AiChatStreamResult> {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let accumulated = "";
  let doneSessionId: string | null = null;
  let doneSources: AiChatSource[] = [];
  let doneJobs: AiChatJobCard[] = [];
  let doneSearchMeta: AiChatSearchMeta | null = null;

  const handleFrame = (rawBlock: string) => {
    const parsed = parseSseBlock(rawBlock);
    if (!parsed) return;
    let payload: Record<string, unknown>;
    try {
      const decoded = JSON.parse(parsed.data);
      if (!decoded || typeof decoded !== "object") {
        throw new Error("invalid json object");
      }
      payload = decoded as Record<string, unknown>;
    } catch {
      throw new ApiClientError({ code: "INVALID_API_RESPONSE" });
    }

    if (parsed.event === "status") {
      const phase = typeof payload.phase === "string" ? payload.phase : "";
      const detail = typeof payload.detail === "string" ? payload.detail : undefined;
      if (phase) callbacks.onStatus?.({ phase, detail });
      return;
    }

    if (parsed.event === "delta") {
      const text = typeof payload.text === "string" ? payload.text.normalize("NFC") : "";
      if (!text) return;
      if (hasUnsafeControl(text)) {
        throw new ApiClientError({ code: "INVALID_API_RESPONSE" });
      }
      accumulated += text;
      if (Array.from(accumulated).length > 8_000) {
        throw new ApiClientError({ code: "INVALID_API_RESPONSE" });
      }
      callbacks.onDelta?.(text, accumulated);
      return;
    }

    if (parsed.event === "jobs") {
      doneJobs = normalizeAiChatJobCards(payload.jobs);
      doneSearchMeta = normalizeAiChatSearchMeta(payload.searchMeta);
      if (doneJobs.length || doneSearchMeta) {
        callbacks.onJobs?.(doneJobs, doneSearchMeta);
      }
      return;
    }

    if (parsed.event === "done") {
      doneSessionId = assertChatResponseSession(
        expectedSessionId,
        typeof payload.session_id === "string" ? payload.session_id : "",
      );
      doneSources = normalizeAiChatSources(payload.sources);
      return;
    }

    if (parsed.event === "error") {
      const code = typeof payload.code === "string" ? payload.code : "CHAT_PROVIDER_UNAVAILABLE";
      const retry = Number(payload.retryAfterSeconds);
      throw new ApiClientError({
        code,
        status: code === "CHAT_SESSION_BUSY" ? 409 : code === "CHAT_RATE_LIMITED" ? 429 : 503,
        retryAfterSeconds: Number.isFinite(retry) && retry >= 0 ? Math.ceil(retry) : null,
      });
    }
  };

  try {
    for (;;) {
      if (signal?.aborted) {
        throw new ApiClientError({ code: "REQUEST_CANCELLED" });
      }
      const { value, done } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        break;
      }
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let boundary = buffer.indexOf("\n\n");
      while (boundary >= 0) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        if (block.trim()) handleFrame(block);
        boundary = buffer.indexOf("\n\n");
      }
    }
    if (buffer.trim()) {
      handleFrame(buffer);
    }
  } catch (error) {
    if (signal?.aborted) {
      throw new ApiClientError({ code: "REQUEST_CANCELLED" });
    }
    throw error;
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Best-effort reader cleanup.
    }
  }

  if (!doneSessionId) {
    throw new ApiClientError({ code: "CHAT_PROVIDER_UNAVAILABLE", status: 503 });
  }
  const normalized = normalizeAiChatAnswer(accumulated);
  return {
    sessionId: doneSessionId,
    answer: normalized,
    ...(doneSources.length ? { sources: doneSources } : {}),
    ...(doneJobs.length ? { jobs: doneJobs } : {}),
    ...(doneSearchMeta ? { searchMeta: doneSearchMeta } : {}),
  };
}
