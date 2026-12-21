import assert from "node:assert/strict";
import test from "node:test";
import { buildChatThread, chatClock, chatDayKey, chatDayLabel } from "./chatThread";
import type { ChatMessage } from "./chatApi";
import { emptyPublicJobSearchForm, jobSearchHref, normalizePublicJobSearch } from "./publicJobSearch";

function message(id: string, at: string, sender = "peer", content = id): ChatMessage {
  return { id, sender_id: sender, created_at: at, content, conversation_id: "thread" };
}
test("same-sender clusters use three-minute adjacency with stable message IDs", () => {
  const data = [message("a", "2026-12-09T08:00:00Z"), message("b", "2026-12-09T08:00:30Z"), message("c", "2026-12-09T08:02:59Z"), message("d", "2026-12-09T08:05:59Z"), message("e", "2026-12-09T08:06:00Z", "self")];
  const result = buildChatThread(data);
  assert.deepEqual(result.map(row => row.position), ["start", "middle", "end", "single", "single"]);
  assert.deepEqual(result.map(row => row.message.id), data.map(row => row.id));
  assert.deepEqual(result.map(row => row.endsGroup), [false, false, true, true, true]);
});
test("calendar-day boundaries use GMT+7 and always split clusters", () => {
  const data = [message("a", "2026-12-09T16:59:45Z"), message("b", "2026-12-09T17:00:00Z")];
  assert.deepEqual(buildChatThread(data).map(row => row.position), ["single", "single"]);
  assert.deepEqual(buildChatThread(data).map(row => row.dateDivider), [true, true]);
  assert.equal(chatDayKey(data[1].created_at), "2026-12-10");
  assert.equal(chatClock(data[1].created_at), "00:00");
});
test("system calls collapse at the latest event and separate text clusters without mutating history", () => {
  const data = [message("a", "2026-12-09T08:00:00Z"), message("s", "2026-12-09T08:00:10Z", "self", "[CALL_STARTED] 0795c0de-7908-4ab5-9bed-4c4f1cf9c211"), message("e", "2026-12-09T08:00:20Z", "peer", "[CALL_ENDED] 0795c0de-7908-4ab5-9bed-4c4f1cf9c211"), message("b", "2026-12-09T08:00:30Z")];
  const result = buildChatThread(data);
  assert.deepEqual(result.map(row => row.message.id), ["a", "e", "b"]);
  assert.deepEqual(result.map(row => row.position), ["single", "single", "single"]);
  assert.equal(data.length, 4);
  assert.equal(result[1].call?.action, "ENDED");
});
test("date labels handle today, yesterday, year rollover and malformed timestamps", () => {
  const now = new Date("2026-12-31T18:00:00Z");
  assert.equal(chatDayLabel("2026-12-31T18:00:00Z", now), "Hôm nay");
  assert.equal(chatDayLabel("2026-12-31T01:00:00Z", now), "Hôm qua");
  assert.equal(chatDayLabel("2026-12-29T01:00:00Z", now), "29/12/2026");
  assert.equal(chatDayLabel("invalid", now), "");
  assert.equal(chatClock("invalid"), "");
});
test("empty threads and invalid or reversed timestamps never create a false cluster", () => {
  assert.deepEqual(buildChatThread([]), []);
  assert.deepEqual(buildChatThread([message("a", "invalid"), message("b", "invalid")]).map(row => row.position), ["single", "single"]);
  assert.deepEqual(buildChatThread([message("a", "2026-12-09T08:01:00Z"), message("b", "2026-12-09T08:00:00Z")]).map(row => row.position), ["single", "single"]);
});
test("recruiter filter URLs keep their own route and all public search parameters", () => {
  const filters = normalizePublicJobSearch({ ...emptyPublicJobSearchForm, q: "React", location: "Hà Nội" });
  const recruiter = new URL(jobSearchHref(filters, "OFFSET", 2, 20, true, "/recruiter/job-search"), "https://example.test");
  assert.equal(recruiter.pathname, "/recruiter/job-search");
  assert.equal(recruiter.searchParams.get("q"), "React");
  assert.equal(recruiter.searchParams.get("page"), "2");
  assert.equal(recruiter.searchParams.get("search"), "1");
  assert.match(jobSearchHref(filters, "OFFSET", 1, 10, true), /^\/candidate\/jobs\?/);
});
