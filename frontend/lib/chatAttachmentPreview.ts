import { apiUrl } from "./apiRoutes";

const MAX_PDF_BYTES = 10 * 1024 * 1024;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const privateHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-origin",
};

/** Resolve chat attachment download access on the server and stream PDF inline for same-origin iframe viewing. */
export async function serveChatAttachmentPreview(conversationId: string, messageId: string, accessToken?: string): Promise<Response> {
  const fail = (message: string, status: number) => new Response(message, {
    status,
    headers: { ...privateHeaders, "Content-Type": "text/plain; charset=utf-8" },
  });
  if (!accessToken) {
    return fail("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để xem tệp.", 401);
  }
  if (!UUID_RE.test(conversationId) || !UUID_RE.test(messageId)) {
    return fail("Không tìm thấy tệp đính kèm.", 404);
  }
  try {
    const path = `/api/chat/chats/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/attachment/download-url`;
    const grant = await fetch(apiUrl(path, process.env.API_INTERNAL_BASE_URL || "http://localhost:8080"), {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    if (!grant.ok) {
      return fail(
        grant.status === 401
          ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để xem tệp."
          : "Không thể mở tệp. Bạn có thể không có quyền truy cập hoặc tệp không còn khả dụng.",
        [401, 403, 404].includes(grant.status) ? grant.status : 502,
      );
    }
    const data = (await grant.json()).data;
    const url = new URL(data.url);
    if (
      url.protocol !== "https:" ||
      !["api.cloudinary.com", "res.cloudinary.com"].includes(url.hostname) ||
      url.username ||
      url.password ||
      (url.port && url.port !== "443")
    ) {
      throw new Error("Invalid storage URL");
    }
    const file = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000) });
    if (!file.ok || !file.body) throw new Error("Storage unavailable");
    const reader = file.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_PDF_BYTES) {
          await reader.cancel();
          throw new Error("PDF too large");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const pdf = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      pdf.set(chunk, offset);
      offset += chunk.byteLength;
    }
    if (new TextDecoder().decode(pdf.subarray(0, 5)) !== "%PDF-") {
      throw new Error("Invalid PDF");
    }
    return new Response(pdf.buffer, {
      headers: {
        ...privateHeaders,
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="attachment.pdf"',
        "Content-Length": String(size),
        "Accept-Ranges": "none",
      },
    });
  } catch {
    return fail("Chưa mở được PDF. Vui lòng thử lại hoặc tải tệp xuống.", 502);
  }
}
