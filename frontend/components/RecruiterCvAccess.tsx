"use client";

import { useState } from "react";
import { ApiClientError, toUserMessage } from "../lib/apiClient";
import { getRecruiterApplicationCv, type RecruiterApplicationCv } from "../lib/person2Api";
import { StatusBadge } from "./ui";
import { FileText } from "lucide-react";
import { InlineAlert } from "@/components/InlineAlert";
import { getCvFileUrl } from "@/lib/cvFileAccess";
import { FilePreviewDialog } from "@/components/FilePreviewDialog";

export function RecruiterCvAccess({ applicationId }: { applicationId: string }) {
  const [metadata, setMetadata] = useState<RecruiterApplicationCv | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewUrl, setPreviewUrl] = useState("");

  async function openCv() {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const cv = await getRecruiterApplicationCv(applicationId);
      setMetadata(cv.data);
      const url = await getCvFileUrl("recruiter", applicationId);
      setPreviewUrl(url);
      setPreviewOpen(true);
    } catch (reason: unknown) {
      setError(toUserMessage(reason));
      if (reason instanceof ApiClientError && reason.code === "CV_DOWNLOAD_EXPIRED") {
        setError("Link CV hết hạn quá nhanh. Hãy bấm mở lại để xin link mới.");
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="cv-access" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div className="btn-group" style={{ alignItems: "center" }}>
        <button 
          className="btn" 
          type="button" 
          onClick={() => { void openCv(); }} 
          disabled={pending} 
          aria-busy={pending}
          style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
        >
          <FileText size={14} />
          {pending ? "Đang xin link CV…" : "Xem CV"}
        </button>
      </div>
      {metadata ? (
        <p className="help" style={{ margin: 0 }}>
          <strong>{metadata.title}</strong> · Tạo ngày {new Date(metadata.createdAt).toLocaleDateString("vi-VN")}
        </p>
      ) : null}
      {error ? <InlineAlert variant="error">{error}</InlineAlert> : null}
      <FilePreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title={metadata?.title ?? "Xem CV"}
        src={previewUrl}
        kind="pdf"
      />
    </div>
  );
}
