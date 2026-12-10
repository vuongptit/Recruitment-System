"use client";
import { useEffect, useState } from "react";
import { chatAttachmentURL } from "@/lib/chatAttachment";
import type { ChatMessage } from "@/lib/chatApi";
import { toUserMessage } from "@/lib/apiClientCore";

export function ChatMessageAttachment({ message }: { message: ChatMessage }) {
  const [url, setURL] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const a = message.attachment;
  const saved = !message.id.startsWith("opt-");
  useEffect(() => {
    let active = true;
    if (a?.mime_type.startsWith("image/") && saved) void chatAttachmentURL(message.conversation_id, message.id).then(value => { if (active) setURL(value); }).catch(reason => { if (active) setError(toUserMessage(reason)); });
    return () => { active = false; };
  }, [message.id, message.conversation_id, a?.file_id, saved]);
  if (!a) return null;
  async function open() {
    if (pending) return; setPending(true); setError("");
    try {
      const value = await chatAttachmentURL(message.conversation_id, message.id);
      if (a?.mime_type.startsWith("image/")) setURL(value);
      const link = document.createElement("a"); link.href = value; link.target = "_blank"; link.rel = "noopener noreferrer"; link.download = a?.filename || ""; link.click();
    } catch (reason) { setError(toUserMessage(reason)); } finally { setPending(false); }
  }
  return <div className="chat-attachment">
    {url && <img src={url} alt={a.filename} loading="lazy" onError={() => { setURL(""); setError("Ảnh chưa tải được. Bấm mở tệp để thử lại."); }} />}
    <button type="button" className="btn" disabled={!saved || pending} onClick={() => void open()}>{a.filename} · {Math.max(1, a.bytes / 1024).toLocaleString("vi-VN", { maximumFractionDigits: 0 })} KiB · {pending ? "Đang mở…" : "Mở tệp"}</button>
    {error && <span role="alert">{error}</span>}
  </div>;
}
