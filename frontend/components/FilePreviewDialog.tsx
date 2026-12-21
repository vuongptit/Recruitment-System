"use client";

import { useRef, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** The chat preview shell also serves local PDFs and saved CVs. */
export function FilePreviewDialog({ open, onOpenChange, title, src, kind = "pdf", frameTitle, closeLabel, footer }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  src: string;
  kind?: "pdf" | "image";
  frameTitle?: string;
  closeLabel?: string;
  footer?: ReactNode;
}) {
  const returnFocus = useRef<HTMLElement | null>(null);
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="chat-attachment-dialog" overlayClassName="chat-attachment-dialog-overlay" closeLabel={closeLabel}
      onOpenAutoFocus={() => { returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
      onCloseAutoFocus={event => { if (returnFocus.current?.isConnected) { event.preventDefault(); returnFocus.current.focus({ preventScroll: true }); } }}>
      <DialogHeader>
        <DialogTitle className="chat-attachment-dialog-title">{title}</DialogTitle>
        <DialogDescription className="sr-only">Xem trước tệp đính kèm {title}</DialogDescription>
      </DialogHeader>
      {kind === "pdf" ? <iframe src={open ? src : undefined} title={frameTitle ?? title} className="chat-attachment-pdf-frame" /> :
        <div className="chat-attachment-lightbox"><img src={src} alt={title} className="chat-attachment-lightbox-img" /></div>}
      {footer ? <DialogFooter className="chat-attachment-dialog-footer">{footer}</DialogFooter> : null}
    </DialogContent>
  </Dialog>;
}
