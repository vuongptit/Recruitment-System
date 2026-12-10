import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { serveChatAttachmentPreview } from "./chatAttachmentPreview";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

const convId = "2795c0de-7908-4ab5-9bed-4c4f1cf9c211";
const msgId = "65cb7c6b-e0b5-4a78-8a65-ef9d645e4564";
const url = "https://res.cloudinary.com/fixture/raw/upload/v1/chat/file.pdf?signature=fixture";
const grant = (value = url) => Response.json({ data: { url: value } });

test("chat attachment preview requires token and canonical UUIDs before any fetch", async () => {
  globalThis.fetch = async () => { throw new Error("Must not fetch"); };
  assert.equal((await serveChatAttachmentPreview(convId, msgId)).status, 401);
  assert.equal((await serveChatAttachmentPreview("../x", msgId, "fixture-token")).status, 404);
  assert.equal((await serveChatAttachmentPreview(convId, "not-a-uuid", "fixture-token")).status, 404);
});

test("chat attachment preview preserves authorization and streams inline PDF", async () => {
  const calls: { url: string; options?: RequestInit }[] = [];
  globalThis.fetch = async (input, options) => {
    calls.push({ url: String(input), options });
    return calls.length === 1
      ? grant()
      : new Response("%PDF-1.7\nfixture", {
          headers: { "Content-Disposition": "attachment", "Content-Type": "application/octet-stream" },
        });
  };
  const response = await serveChatAttachmentPreview(convId, msgId, "fixture-token");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/pdf");
  assert.equal(response.headers.get("content-disposition"), 'inline; filename="attachment.pdf"');
  assert.match(response.headers.get("cache-control")!, /no-store/);
  assert.match(await response.text(), /^%PDF-/);
  assert.ok(calls[0].url.endsWith(`/api/chat/chats/${convId}/messages/${msgId}/attachment/download-url`));
  assert.equal(calls[0].options?.method, "POST");
  assert.equal(new Headers(calls[0].options?.headers).get("Authorization"), "Bearer fixture-token");
  assert.equal(new Headers(calls[1].options?.headers).has("Authorization"), false);
  assert.equal(calls[1].options?.redirect, "error");
});

test("denied chat attachment access never fetches storage or leaks backend details", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return Response.json({ secret: "internal-detail" }, { status: 403 });
  };
  const response = await serveChatAttachmentPreview(convId, msgId, "fixture-token");
  assert.equal(response.status, 403);
  assert.equal(calls, 1);
  assert.doesNotMatch(await response.text(), /internal-detail/);
});

test("chat attachment preview rejects storage SSRF, credentials, insecure URLs and redirects", async () => {
  for (const value of [
    "http://api.cloudinary.com/x",
    "https://127.0.0.1/x",
    "https://res.cloudinary.com.attacker.test/x",
    "https://user:pass@res.cloudinary.com/x",
    "https://res.cloudinary.com:444/x",
  ]) {
    let calls = 0;
    globalThis.fetch = async () => { calls++; return grant(value); };
    assert.equal((await serveChatAttachmentPreview(convId, msgId, "fixture-token")).status, 502);
    assert.equal(calls, 1);
  }
});

test("chat attachment preview never renders HTML or oversized object under the PDF origin", async () => {
  for (const body of ["<html>unexpected</html>", new Uint8Array(10 * 1024 * 1024 + 1)]) {
    let calls = 0;
    globalThis.fetch = async () => (++calls === 1 ? grant() : new Response(body));
    assert.equal((await serveChatAttachmentPreview(convId, msgId, "fixture-token")).status, 502);
  }
});
