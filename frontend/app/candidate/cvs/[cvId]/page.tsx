"use client";
import { ItemActionGroup } from "@/components/ItemActionGroup";


import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { useEffect, useState } from "react";
import { Person1Gate } from "@/components/Person1Gate";
import { ErrorState, LoadingState, PageHeader, StatusBadge } from "@/components/ui";
import { requestApi } from "../../../../lib/apiClient";
import { person1Error, type CandidateCv } from "../../../../lib/person1Api";
import { InlineAlert } from "@/components/InlineAlert";
import { openCvFileTab } from "@/lib/cvFileAccess";

function CvDetail({ cvId }: { cvId: string }) {
  const [cv, setCv] = useState<CandidateCv | null>(null);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [pending, setPending] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setCv(null); setError(""); setActionError("");
    requestApi<CandidateCv>(`/api/profile/cvs/${encodeURIComponent(cvId)}`, { privateData: true, signal: controller.signal })
      .then(r => { if (!controller.signal.aborted) setCv(r.data); })
      .catch(e => { if (!controller.signal.aborted) setError(person1Error(e)); });
    return () => controller.abort();
  }, [cvId, reload]);
  async function download() {
    if (pending || !cv) return;
    setPending(true); setActionError("");
    try {
      const r = await requestApi<{ url: string }>(`/api/profile/cvs/${encodeURIComponent(cvId)}/download-url`, {
        method: "POST", privateData: true, maxRetries: 0,
      });
      const url = new URL(r.data.url);
      if (url.protocol !== "https:") throw new Error("Liên kết tải không hợp lệ.");
      const link = document.createElement("a");
      link.href = url.href; link.target = "_blank"; link.rel = "noopener noreferrer"; link.click();
    } catch (e) { setActionError(person1Error(e)); }
    finally { setPending(false); }
  }
  async function preview() {
    if (pending || !cv) return;
    setPending(true); setActionError("");
    try { await openCvFileTab("candidate", cvId); }
    catch (reason) { setActionError(person1Error(reason)); }
    finally { setPending(false); }
  }
  return <main>
    <PageHeader eyebrow="ỨNG VIÊN · CV" title={cv?.title ?? "Chi tiết CV"} description="Xem phiên bản CV và tải bản PDF để kiểm tra nội dung." action={<Link className="btn" href="/candidate/profile/cvs">Danh sách CV</Link>} />
    {error ? <ErrorState message={error} onRetry={() => setReload(n => n + 1)} /> : !cv ? <LoadingState label="Đang tải CV" /> : <section className="card stack">
      <div className="section-head"><h2>Thông tin CV</h2>{cv.isDefault && <StatusBadge tone="success">CV mặc định</StatusBadge>}</div>
      <div className="chip-list"><StatusBadge tone="neutral">{cv.type === "ONLINE" ? "CV trực tuyến" : "CV tải lên"}</StatusBadge><span className="muted">Phiên bản {cv.revisionNumber}</span></div>
      <div className="btn-group">
        <button className="btn btn-primary" type="button" disabled={pending} onClick={() => void preview()}>Xem CV</button>
        <button className="btn btn-primary" disabled={pending} onClick={() => void download()}>{pending ? "Đang lấy liên kết…" : "Tải xuống PDF"}</button>
        {cv.type === "ONLINE" && <ItemActionGroup label={cv.title} editHref={`/candidate/profile/cvs/builder?id=${encodeURIComponent(cv.id)}`} />}
      </div>
    </section>}
    {actionError && <InlineAlert variant="error">{actionError}</InlineAlert>}
  </main>;
}

export default function CVDetailPage({ params }: { params: { cvId: string } }) {
  return <Person1Gate role="CANDIDATE"><CvDetail cvId={params.cvId} /></Person1Gate>;
}
