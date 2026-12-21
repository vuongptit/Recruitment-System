"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { ApiClientError, toUserMessage } from "../lib/apiClient";
import { getRecruiterApplicationCv, type RecruiterApplicationCv } from "../lib/person2Api";
import { FileText } from "lucide-react";
import { InlineAlert } from "@/components/InlineAlert";
import { getCvFileUrl } from "@/lib/cvFileAccess";

const FilePreviewDialog = dynamic(
  () => import("@/components/FilePreviewDialog").then((mod) => mod.FilePreviewDialog),
  { ssr: false },
);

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
      const [cv, url] = await Promise.all([
        getRecruiterApplicationCv(applicationId).catch(() => null),
        getCvFileUrl("recruiter", applicationId),
      ]);
      if (cv?.data) setMetadata(cv.data);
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
          <FileText size={14} aria-hidden="true" />
          Xem CV
        </button>
      </div>
      {error ? <InlineAlert variant="error">{error}</InlineAlert> : null}
      {previewOpen ? (
        <FilePreviewDialog
          open={previewOpen}
          onOpenChange={setPreviewOpen}
          title={metadata?.title ?? "Xem CV"}
          src={previewUrl}
          kind="pdf"
        />
      ) : null}
    </div>
  );
}
