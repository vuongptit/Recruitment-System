"use client";
import { useEffect, useState } from "react";
import { Download, Eye, FileText, Image as ImageIcon, LoaderCircle } from "lucide-react";
import { chatAttachmentURL } from "@/lib/chatAttachment";
import type { ChatMessage } from "@/lib/chatApi";
import { toUserMessage } from "@/lib/apiClientCore";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("vi-VN")} KB`;
  }
  return `${(bytes / (1024 * 1024)).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} MB`;
}

export function ChatMessageAttachment({
  message,
  onMediaLoad,
}: {
  message: ChatMessage;
  onMediaLoad?: () => void;
}) {
  const [url, setURL] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const a = message.attachment;
  const saved = !message.id.startsWith("opt-");
  const isImage = Boolean(a?.mime_type.startsWith("image/"));
  const isPdf = Boolean(a && (a.mime_type === "application/pdf" || /\.pdf$/i.test(a.filename)));
  const hasText = Boolean(message.content.trim());
  const pdfPreviewUrl = `/api/chat-attachment-preview/${encodeURIComponent(message.conversation_id)}/${encodeURIComponent(message.id)}`;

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
      setPreviewOpen(true);
      return;
    }
    if (isImage) {
      setError("");
      if (!url) {
        setPending(true);
        try {
          const value = await chatAttachmentURL(message.conversation_id, message.id);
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
    ? isImage || isPdf
      ? "Đang mở…"
      : "Đang tải…"
    : isPdf
      ? "Xem PDF"
      : isImage
        ? "Xem ảnh"
        : "Tải tệp";

  return (
    <div className="chat-attachment" data-has-text={hasText || undefined}>
      {url && (
        <div className="chat-attachment-preview">
          <img
            src={url}
            alt={a.filename}
            loading="lazy"
            onLoad={() => onMediaLoad?.()}
            onClick={() => setPreviewOpen(true)}
            onError={() => {
              setURL("");
              setError("Ảnh chưa tải được. Bấm xem ảnh để thử lại.");
            }}
          />
        </div>
      )}
      <button
        type="button"
        className="chat-attachment-card"
        disabled={!saved || pending}
        onClick={() => void handleCardClick()}
        title={a.filename}
      >
        <span className="chat-attachment-icon" aria-hidden="true">
          {isImage ? <ImageIcon size={16} /> : <FileText size={16} />}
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
          ) : isPdf || isImage ? (
            <Eye size={15} />
          ) : (
            <Download size={15} />
          )}
        </span>
      </button>
      {error && <span className="chat-attachment-error" role="alert">{error}</span>}

      {(isPdf || isImage) && (
        <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
          <DialogContent className="chat-attachment-dialog" overlayClassName="chat-attachment-dialog-overlay">
            <DialogHeader>
              <DialogTitle className="chat-attachment-dialog-title">{a.filename}</DialogTitle>
              <DialogDescription className="sr-only">
                Xem trước tệp đính kèm {a.filename}
              </DialogDescription>
            </DialogHeader>
            {isPdf ? (
              <iframe
                src={previewOpen ? pdfPreviewUrl : undefined}
                title={a.filename}
                className="chat-attachment-pdf-frame"
              />
            ) : (
              url && (
                <div className="chat-attachment-lightbox">
                  <img src={url} alt={a.filename} className="chat-attachment-lightbox-img" />
                </div>
              )
            )}
            <DialogFooter className="chat-attachment-dialog-footer">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={pending}
                onClick={() => void download()}
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <Download size={15} />
                {pending ? "Đang tải…" : "Tải xuống"}
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
