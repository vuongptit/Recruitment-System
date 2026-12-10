"use client";
import { useEffect, useState } from "react";
import { Download, FileText, Image as ImageIcon, LoaderCircle } from "lucide-react";
import { chatAttachmentURL } from "@/lib/chatAttachment";
import type { ChatMessage } from "@/lib/chatApi";
import { toUserMessage } from "@/lib/apiClientCore";

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("vi-VN")} KB`;
  }
  return `${(bytes / (1024 * 1024)).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} MB`;
}

export function ChatMessageAttachment({ message }: { message: ChatMessage }) {
  const [url, setURL] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const a = message.attachment;
  const saved = !message.id.startsWith("opt-");
  const isImage = Boolean(a?.mime_type.startsWith("image/"));
  const hasText = Boolean(message.content.trim());

  useEffect(() => {
    let active = true;
    if (isImage && saved) {
      void chatAttachmentURL(message.conversation_id, message.id)
        .then(value => { if (active) setURL(value); })
        .catch(reason => { if (active) setError(toUserMessage(reason)); });
    }
    return () => { active = false; };
  }, [message.id, message.conversation_id, a?.file_id, isImage, saved]);

  if (!a) return null;

  async function open() {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const value = await chatAttachmentURL(message.conversation_id, message.id);
      if (isImage) setURL(value);
      const link = document.createElement("a");
      link.href = value;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.download = a?.filename || "";
      link.click();
    } catch (reason) {
      setError(toUserMessage(reason));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="chat-attachment" data-has-text={hasText || undefined}>
      {url && (
        <div className="chat-attachment-preview">
          <img
            src={url}
            alt={a.filename}
            loading="lazy"
            onClick={() => void open()}
            onError={() => {
              setURL("");
              setError("Ảnh chưa tải được. Bấm mở tệp để thử lại.");
            }}
          />
        </div>
      )}
      <button
        type="button"
        className="chat-attachment-card"
        disabled={!saved || pending}
        onClick={() => void open()}
        title={a.filename}
      >
        <span className="chat-attachment-icon" aria-hidden="true">
          {isImage ? <ImageIcon size={16} /> : <FileText size={16} />}
        </span>
        <span className="chat-attachment-meta">
          <span className="chat-attachment-name">{a.filename}</span>
          <span className="chat-attachment-size">
            {formatFileSize(a.bytes)} · {pending ? "Đang mở…" : "Mở tệp"}
          </span>
        </span>
        <span className="chat-attachment-action" aria-hidden="true">
          {pending ? <LoaderCircle size={15} className="chat-attachment-spinner" /> : <Download size={15} />}
        </span>
      </button>
      {error && <span className="chat-attachment-error" role="alert">{error}</span>}
    </div>
  );
}
