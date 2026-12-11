import { requestApi } from "./apiClientCore";
import { sendSignedFile, type SignedFileCapability } from "./signedFileUpload";
import type { ChatAttachment } from "./chatApi";

export interface ChatUploadAttempt { file: File; key: string; capability?: SignedFileCapability & { fileId: string }; uploaded?: boolean; attachment?: ChatAttachment }
export function newChatUpload(file: File): ChatUploadAttempt {
  if (!/\.(pdf|docx?|jpe?g|png|webp)$/i.test(file.name) || file.size <= 0 || file.size > 10 * 1024 * 1024) throw new Error("Chọn PDF, DOC, DOCX, JPG, PNG hoặc WEBP, tối đa 10 MiB.");
  return { file, key: `chat-${crypto.randomUUID()}` };
}
export async function uploadChatAttachment(attempt: ChatUploadAttempt, signal: AbortSignal, onStep: (step: string) => void): Promise<ChatAttachment> {
  if (attempt.attachment) return attempt.attachment;
  // A failed transfer may have completed at the provider. Confirm before retrying
  // an immutable upload, then renew an expired unused capability if necessary.
  if (attempt.capability && !attempt.uploaded) {
    try {
      onStep("Đang kiểm tra lần tải trước…");
      const meta = (await requestApi<{ id: string; originalFilename: string; mimeType: string; bytes: number }>("/api/files/", { method: "POST", privateData: true, signal, body: { fileId: attempt.capability.fileId }, maxRetries: 0 })).data;
      attempt.attachment = { file_id: meta.id, filename: meta.originalFilename, mime_type: meta.mimeType, bytes: meta.bytes };
      return attempt.attachment;
    } catch (reason) { if (signal.aborted) throw reason; }
    if (Date.parse(attempt.capability.expiresAt) <= Date.now()) { attempt.capability = undefined; attempt.key = `chat-${crypto.randomUUID()}`; }
  }
  if (!attempt.capability) {
    onStep("Đang chuẩn bị tải tệp…");
    attempt.capability = (await requestApi<SignedFileCapability & { fileId: string }>("/api/files/signature", { method: "POST", privateData: true, signal, headers: { "Idempotency-Key": attempt.key }, body: { type: "CHAT_ATTACHMENT", originalFilename: attempt.file.name }, maxRetries: 0 })).data;
  }
  if (!attempt.uploaded) { onStep("Đang tải tệp…"); await sendSignedFile(attempt.capability, attempt.file, signal); attempt.uploaded = true; }
  onStep("Đang kiểm tra tệp…");
  const meta = (await requestApi<{ id: string; originalFilename: string; mimeType: string; bytes: number }>("/api/files/", { method: "POST", privateData: true, signal, body: { fileId: attempt.capability.fileId }, maxRetries: 0 })).data;
  attempt.attachment = { file_id: meta.id, filename: meta.originalFilename, mime_type: meta.mimeType, bytes: meta.bytes };
  return attempt.attachment;
}
export async function chatAttachmentURL(conversation: string, message: string, inline = false): Promise<string> {
  const result = await requestApi<{ url: string }>(`/api/chat/chats/${encodeURIComponent(conversation)}/messages/${encodeURIComponent(message)}/attachment/download-url${inline ? "?inline=true" : ""}`, { method: "POST", privateData: true, maxRetries: 0 });
  const url = new URL(result.data.url);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Đường dẫn tải tệp không hợp lệ.");
  return url.toString();
}
