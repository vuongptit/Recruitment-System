"use client";
import { useEffect, useState } from "react";
import { Download, Eye, FileText, Image as ImageIcon, LoaderCircle } from "lucide-react";
import { chatAttachmentURL } from "@/lib/chatAttachment";
import type { ChatMessage } from "@/lib/chatApi";
import { toUserMessage } from "@/lib/apiClientCore";
import { FilePreviewDialog } from "@/components/FilePreviewDialog";

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("vi-VN")} KB`;
  }
  return `${(bytes / (1024 * 1024)).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} MB`;
}

export function ChatMessageAttachment({
  message,
}: {
  message: ChatMessage;
}) {
  const [url, setURL] = useState("");
  const [loadedURL, setLoadedURL] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const a = message.attachment;
  const saved = !message.id.startsWith("opt-");
  const isImage = Boolean(a?.mime_type.startsWith("image/"));
  const isPdf = Boolean(a && (a.mime_type === "application/pdf" || /\.pdf$/i.test(a.filename)));
  const hasText = Boolean(message.content.trim());

  useEffect(() => {
    let active = true;
    setURL("");
    setLoadedURL("");
    setError("");
    if (isImage && saved) {
      void chatAttachmentURL(message.conversation_id, message.id, true)
        .then(value => { if (active) setURL(value); })
        .catch(reason => { if (active) setError(toUserMessage(reason)); });
    }
    return () => { active = false; };
  }, [message.id, message.conversation_id, a?.file_id, isImage, saved]);

  if (!a) return null;

  async function download() {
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

  async function handleCardClick() {
    if (!saved || pending) return;
    if (isPdf) {
      setError("");
      setPending(true);
      try {
        const value = await chatAttachmentURL(message.conversation_id, message.id, true);
        setURL(value);
        setPreviewOpen(true);
      } catch (reason) {
        setError(toUserMessage(reason));
      } finally {
        setPending(false);
      }
      return;
    }
    if (isImage) {
      setError("");
      if (!url) {
        setPending(true);
        try {
          const value = await chatAttachmentURL(message.conversation_id, message.id, true);
          setURL(value);
          setPreviewOpen(true);
        } catch (reason) {
          setError(toUserMessage(reason));
        } finally {
          setPending(false);
        }
        return;
      }
      setPreviewOpen(true);
      return;
    }
    await download();
  }

  const actionLabel = pending
    ? isPdf
      ? "Đang mở…"
      : "Đang tải…"
    : isPdf
      ? "Xem PDF"
      : "Tải tệp";
  const imageReady = Boolean(url && loadedURL === url);

  return (
    <div className="chat-attachment" data-media={isImage ? "image" : undefined} data-has-text={hasText || undefined}>
      {isImage && (
        <button type="button" className="chat-attachment-preview" aria-label={`Xem ảnh ${a.filename}`} disabled={!saved || pending} onClick={() => void handleCardClick()} data-ready={imageReady && !error || undefined} aria-busy={!imageReady && !error}>
          {(!imageReady || error) && <span className="chat-attachment-placeholder">
            <ImageIcon size={24} aria-hidden="true" />
            {error ? <span className="chat-attachment-error" role="alert">{error}</span> : <span role="status">{saved ? "Đang tải ảnh…" : "Đang chuẩn bị ảnh…"}</span>}
          </span>}
          {url && <img
            src={url}
            alt={a.filename}
            loading="lazy"
            decoding="async"
            onLoad={event => setLoadedURL(event.currentTarget.src)}
            onError={() => {
              setLoadedURL("");
              setURL("");
              setError("Ảnh chưa tải được. Bấm vào ảnh để thử lại.");
            }}
          />}
        </button>
      )}
      {!isImage && <button
        type="button"
        className="chat-attachment-card"
        disabled={!saved || pending}
        onClick={() => void handleCardClick()}
        title={a.filename}
      >
        <span className="chat-attachment-icon" aria-hidden="true">
          <FileText size={16} />
        </span>
        <span className="chat-attachment-meta">
          <span className="chat-attachment-name">{a.filename}</span>
          <span className="chat-attachment-size">
            {formatFileSize(a.bytes)} · {actionLabel}
          </span>
        </span>
        <span className="chat-attachment-action" aria-hidden="true">
          {pending ? (
            <LoaderCircle size={15} className="chat-attachment-spinner" />
          ) : isPdf ? (
            <Eye size={15} />
          ) : (
            <Download size={15} />
          )}
        </span>
      </button>}
      {!isImage && error && <span className="chat-attachment-error" role="alert">{error}</span>}

      {(isPdf || isImage) && (
        <FilePreviewDialog open={previewOpen} onOpenChange={setPreviewOpen} title={a.filename}
          src={url} kind={isPdf ? "pdf" : "image"}
          footer={<button type="button" className="btn btn-secondary" disabled={pending} onClick={() => void download()}>
            <Download size={15} />{pending ? "Đang tải…" : "Tải xuống"}
          </button>} />
      )}
    </div>
  );
}
