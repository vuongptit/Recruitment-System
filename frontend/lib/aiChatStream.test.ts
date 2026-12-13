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


test("consumeAiChatSseStream parses structured jobs event cleanly without leaking UUID in text", async () => {
  const sessionId = "11111111-1111-4111-8111-111111111111";
  const jobId = "48b9a03a-d8ff-490c-b3b6-b04ffa4552c1";
  const encoder = new TextEncoder();
  const payload = [
    `event: delta\ndata: {"text":"Hiện chưa có vị trí thuần JavaScript, nhưng có 1 vị trí yêu cầu kỹ năng này:"}\n\n`,
    `event: jobs\ndata: ${JSON.stringify({
      jobs: [
        {
          id: jobId,
          title: "Odoo Fullstack Developer (OWL / Python)",
          companyName: "Global AI",
          location: "Hà Nội",
          jobType: "Toàn thời gian",
          salary: "Lương thỏa thuận",
          matchScore: 86,
        },
      ],
    })}\n\n`,
    `event: done\ndata: {"session_id":"${sessionId}","sources":["jobs"]}\n\n`,
  ].join("");

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(payload));
      controller.close();
    },
  });

  let callbackJobsCount = 0;
  const result = await consumeAiChatSseStream(stream, sessionId, {
    onJobs: (jobs) => {
      callbackJobsCount = jobs.length;
    },
  });

  assert.equal(callbackJobsCount, 1);
  assert.equal(result.jobs?.length, 1);
  assert.equal(result.jobs?.[0].id, jobId);
  assert.equal(result.jobs?.[0].title, "Odoo Fullstack Developer (OWL / Python)");
  assert.equal(result.jobs?.[0].matchScore, 86);
  assert.ok(!result.answer.includes(jobId));
});


test("consumeAiChatSseStream parses searchMeta and resolveAiChatFilteredJobsHref builds filtered URL", async () => {
  const { resolveAiChatFilteredJobsHref } = await import("./aiChatConversation");
  const sessionId = "11111111-1111-4111-8111-111111111111";
  const jobId = "48b9a03a-d8ff-490c-b3b6-b04ffa4552c1";
  const encoder = new TextEncoder();
  const payload = [
    `event: delta\ndata: {"text":"Có 12 việc làm IT trên 30 triệu:"}\n\n`,
    `event: jobs\ndata: ${JSON.stringify({
      jobs: [
        {
          id: jobId,
          title: "Senior Backend Developer",
          companyName: "Global AI",
          location: "Hà Nội",
          jobType: "Toàn thời gian",
          salary: "35–50 triệu VND",
        },
      ],
      searchMeta: {
        query: "developer",
        location: "Hà Nội",
        salaryMin: 30000000,
        salaryMax: null,
        jobType: "FULL_TIME",
        total: 12,
      },
    })}\n\n`,
    `event: done\ndata: {"session_id":"${sessionId}","sources":["jobs"]}\n\n`,
  ].join("");

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(payload));
      controller.close();
    },
  });

  const result = await consumeAiChatSseStream(stream, sessionId);
  assert.equal(result.searchMeta?.total, 12);
  assert.equal(result.searchMeta?.salaryMin, 30000000);
  const href = resolveAiChatFilteredJobsHref(result.searchMeta!, "CANDIDATE");
  assert.equal(
    href,
    "/candidate/jobs?q=developer&location=H%C3%A0+N%E1%BB%99i&salaryMin=30000000&jobType=FULL_TIME&sort=SALARY_DESC",
  );
});
