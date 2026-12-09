import { parseCallMessage, type ChatMessage } from "./chatApi";

const dayFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" });
const timeFormatter = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export function chatDayKey(value: string | Date) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? dayFormatter.format(date) : "";
}
export function chatDayLabel(value: string, now = new Date()) {
  const day = chatDayKey(value);
  if (!day) return "";
  if (day === chatDayKey(now)) return "Hôm nay";
  if (day === chatDayKey(new Date(now.getTime() - 86_400_000))) return "Hôm qua";
  const [year, month, date] = day.split("-");
  return `${date}/${month}/${year}`;
}
export function chatClock(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? timeFormatter.format(date) : "";
}
export type ChatClusterPosition = "single" | "start" | "middle" | "end";

/** Render one system entry per call at its latest loaded event, without losing
 * the original messages used for cursor pagination and read-state positions. */
export function buildChatThread(messages: ChatMessage[]) {
  const lastCall = new Map<string, number>();
  messages.forEach((message, index) => { const call = parseCallMessage(message.content); if (call) lastCall.set(call.callId, index); });
  const visible = messages.filter((message, index) => { const call = parseCallMessage(message.content); return !call || lastCall.get(call.callId) === index; });
  function sameCluster(a: ChatMessage | undefined, b: ChatMessage | undefined) {
    if (!a || !b || a.sender_id !== b.sender_id || parseCallMessage(a.content) || parseCallMessage(b.content)) return false;
    const delta = Date.parse(b.created_at) - Date.parse(a.created_at);
    return delta >= 0 && delta < 180_000 && chatDayKey(a.created_at) === chatDayKey(b.created_at);
  }
  return visible.map((message, index) => {
    const previous = visible[index - 1], next = visible[index + 1];
    const joinsPrevious = sameCluster(previous, message), joinsNext = sameCluster(message, next);
    const position: ChatClusterPosition = joinsPrevious ? joinsNext ? "middle" : "end" : joinsNext ? "start" : "single";
    return { message, call: parseCallMessage(message.content), position, startsGroup: !joinsPrevious, endsGroup: !joinsNext, dateDivider: !previous || chatDayKey(previous.created_at) !== chatDayKey(message.created_at) };
  });
}
