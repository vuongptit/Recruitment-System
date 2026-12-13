import assert from "node:assert/strict";
import test from "node:test";
import { consumeAiChatSseStream } from "./aiChatStream";
import { ApiClientError } from "./apiClientCore";

const SESSION_ID = "20000000-0000-4000-8000-000000000001";

function streamFromChunks(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
}

test("consumeAiChatSseStream decodes split multi-byte Vietnamese UTF-8 chunks cleanly", async () => {
  const encoder = new TextEncoder();
  const fullPayload = encoder.encode(
    `event: status\ndata: {"phase":"searching_jobs","detail":"odoo"}\n\n` +
      `event: delta\ndata: {"text":"Hồ sơ ứng tuyển Odoo ở Hà Nội"}\n\n` +
      `event: done\ndata: {"session_id":"${SESSION_ID}","sources":["jobs","profile"]}\n\n`,
  );

  // Split intentionally at odd byte boundaries inside UTF-8 Vietnamese characters.
  const chunks: Uint8Array[] = [];
  for (let i = 0; i < fullPayload.length; i += 7) {
    chunks.push(fullPayload.slice(i, i + 7));
  }

  const statuses: string[] = [];
  const deltas: string[] = [];
  const result = await consumeAiChatSseStream(
    streamFromChunks(chunks),
    SESSION_ID,
    {
      onStatus: (status) => statuses.push(`${status.phase}:${status.detail ?? ""}`),
      onDelta: (delta) => deltas.push(delta),
    },
  );

  assert.deepEqual(statuses, ["searching_jobs:odoo"]);
  assert.deepEqual(deltas, ["Hồ sơ ứng tuyển Odoo ở Hà Nội"]);
  assert.equal(result.sessionId, SESSION_ID);
  assert.equal(result.answer, "Hồ sơ ứng tuyển Odoo ở Hà Nội");
  assert.ok(!result.answer.includes("\uFFFD"));
  assert.deepEqual(result.sources, ["jobs", "profile"]);
});

test("consumeAiChatSseStream surfaces mid-stream error event as ApiClientError", async () => {
  const encoder = new TextEncoder();
  const body = streamFromChunks([
    encoder.encode(`event: delta\ndata: {"text":"Đang xử lý..."}\n\n`),
    encoder.encode(
      `event: error\ndata: {"code":"CHAT_PROVIDER_UNAVAILABLE","message":"down"}\n\n`,
    ),
  ]);

  await assert.rejects(
    () => consumeAiChatSseStream(body, SESSION_ID),
    (err: unknown) =>
      err instanceof ApiClientError &&
      err.code === "CHAT_PROVIDER_UNAVAILABLE" &&
      err.status === 503,
  );
});

test("consumeAiChatSseStream stops immediately when AbortSignal fires", async () => {
  const controller = new AbortController();
  controller.abort();
  const body = streamFromChunks([]);

  await assert.rejects(
    () => consumeAiChatSseStream(body, SESSION_ID, {}, controller.signal),
    (err: unknown) => err instanceof ApiClientError && err.code === "REQUEST_CANCELLED",
  );
});
