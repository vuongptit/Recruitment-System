"use client";
import { SkeletonTransition } from "@/components/SkeletonTransition";
import { DataRegion } from "@/components/DataRegion";

import { SearchInput } from "@/components/SearchInput";

import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { getStatusPresentation } from "@/lib/statusPresentation";
import { useEffect, useState, type CSSProperties } from "react";
import { ArrowUpRight, Banknote, BriefcaseBusiness, FileText, MapPin, RefreshCw } from "lucide-react";
import { ApplicationNextStep, ApplicationProgress } from "@/components/ApplicationJourney";
import { ApplicationStageFilter } from "@/components/ApplicationStageFilter";
import { EmptyState, ErrorState, LoadingState, PageHeader, StatusBadge } from "@/components/ui";
import { ApiClientError, toUserMessage } from "@/lib/apiClient";
import { APPLICATION_STATUSES, formatApplicationDate } from "@/lib/applicationStateMachine";
import { applicationStatusLabel } from "@/lib/recruitmentLabels";
import { getApplications, type CandidateApplication } from "@/lib/person2Api";
import styles from "./applications.module.css";

const companyColors = [
  { background: "#DCFCE7", color: "#15803D" },
  { background: "#E0F2FE", color: "#0369A1" },
  { background: "#EDE9FE", color: "#6D28D9" },
  { background: "#FEF3C7", color: "#B45309" },
] as const;

function companyMonogram(name: string) {
  const words = name.trim().replace(/([a-z])([A-Z])/g, "$1 $2").split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words.slice(0, 2).map(word => word[0]).join("") : (words[0] ?? "DN").slice(0, 2)).toLocaleUpperCase("vi-VN");
}

function CompanyAvatar({ name, logoUrl }: { name: string; logoUrl?: string }) {
  const colorIndex = [...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % companyColors.length;
  const palette = companyColors[colorIndex];
  return <span className={styles.companyAvatar} style={{ "--company-mark-bg": palette.background, "--company-mark-color": palette.color } as CSSProperties} aria-hidden="true">
    <span>{companyMonogram(name)}</span>
    {logoUrl ? <img src={logoUrl} alt="" onError={event => { event.currentTarget.style.display = "none"; }} /> : null}
  </span>;
}

export default function CandidateApplicationsPage() {
  const [applications, setApplications] = useState<CandidateApplication[]>([]);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [stage, setStage] = useState<"ALL" | CandidateApplication["status"]>("ALL");
  const [search, setSearch] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const started = performance.now();
    let completionTimer: ReturnType<typeof setTimeout> | undefined;
    setLoading(true);
    setLoadError("");
    getApplications(undefined, controller.signal)
      .then((response) => { if (!controller.signal.aborted) setApplications(response.data); })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted && !(reason instanceof ApiClientError && reason.code === "REQUEST_CANCELLED")) setLoadError(toUserMessage(reason));
      })
      .finally(() => { if (!controller.signal.aborted) completionTimer = setTimeout(() => setLoading(false), reloadKey ? Math.max(0, 400 - (performance.now() - started)) : 0); });
    return () => { controller.abort(); clearTimeout(completionTimer); };
  }, [reloadKey]);

  const keyword = search.trim().toLocaleLowerCase("vi-VN");
  const searched = applications.filter((application) => `${application.jobTitle} ${application.companyName}`.toLocaleLowerCase("vi-VN").includes(keyword));
  const visible = searched.filter((application) => stage === "ALL" || application.status === stage);
  const counts = Object.fromEntries([ ["ALL", searched.length], ...APPLICATION_STATUSES.map((status) => [status, searched.filter((application) => application.status === status).length]) ]);

  return <main className="stack candidate-applications">
    <PageHeader eyebrow="HÀNH TRÌNH NGHỀ NGHIỆP" title="Hồ sơ ứng tuyển của tôi" description="Theo dõi tiến trình ứng tuyển và phản hồi từ nhà tuyển dụng." action={<div className="btn-group"><button className="btn" type="button" disabled={loading} aria-busy={loading} onClick={() => { setLoading(true); setReloadKey((value) => value + 1); }}><RefreshCw size={16} className={loading ? "spinner" : undefined} /> Làm mới</button><Link className="btn btn-primary" href="/candidate/jobs">Tìm thêm việc</Link></div>} />
    <section className={styles.content}>
      <div className={styles.toolbar}><div><h2>Theo dõi ứng tuyển</h2><p className="help">Theo dõi tiến trình xử lý của nhà tuyển dụng. Mở chi tiết để xem lịch sử hoặc rút hồ sơ trước khi nhận việc.</p></div><SearchInput className={styles.search} surface="white" type="search" aria-label="Tìm hồ sơ theo công việc hoặc công ty" placeholder="Tìm công việc, công ty…" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
      <ApplicationStageFilter value={stage} onChange={setStage} counts={loading || loadError ? undefined : counts} />
      {loadError ? <ErrorState variant={applications.length ? "inline-error" : "error"} message={loadError} onRetry={() => setReloadKey((value) => value + 1)} /> : null}
      <SkeletonTransition loading={loading && !applications.length} skeleton={<LoadingState label="Đang tải hồ sơ ứng tuyển" />}>
      {(!loading || applications.length > 0) && (!loadError || applications.length > 0) ? <>
        <p className="help" role="status">{visible.length} hồ sơ{stage !== "ALL" ? ` · ${applicationStatusLabel(stage)}` : ""}</p>
        {applications.length === 0 ? <EmptyState title="Chưa có hồ sơ ứng tuyển" description="Các công việc bạn đã ứng tuyển sẽ xuất hiện tại đây." href="/candidate/jobs" action="Khám phá việc làm" /> : visible.length === 0 ? <EmptyState title="Không có hồ sơ phù hợp bộ lọc" description="Chọn bước khác hoặc bỏ từ khóa để xem lại hồ sơ." /> : null}
        <DataRegion as="div" className={`stack `} loading={loading}>{visible.map((application) => <article className={styles.application} key={application.id} style={{ "--application-accent": getStatusPresentation(application.status).dot } as CSSProperties}>
        <div className={styles.heading}>
          <CompanyAvatar name={application.companyName} logoUrl={application.companyLogoUrl} />
          <div className={styles.titleBlock}>
            <h3><Link href={`/candidate/applications/${application.id}`}>{application.jobTitle}</Link></h3>
            <p className={styles.company}>{application.companyName}</p>
          </div>
          <div className={styles.statusBlock}>
            <StatusBadge status={application.status}>{applicationStatusLabel(application.status)}</StatusBadge>
            <p className={styles.submitted}>Đã gửi: <time dateTime={application.createdAt}>{formatApplicationDate(application.createdAt)}</time></p>
          </div>
        </div>
        <div className={styles.metadata} aria-label="Thông tin công việc và hồ sơ đã gửi">
          {application.salaryLabel ? <span className={styles.salaryMeta}><Banknote size={15} aria-hidden="true" />{application.salaryLabel}</span> : null}
          {application.location ? <span><MapPin size={15} aria-hidden="true" />{application.location}</span> : null}
          {application.employmentType ? <span><BriefcaseBusiness size={15} aria-hidden="true" />{application.employmentType}</span> : null}
          {application.cvFileName ? <span className={styles.cvMeta}><FileText size={15} aria-hidden="true" />{application.cvFileName}</span> : null}
        </div>
          <ApplicationProgress status={application.status} compact />
          <ApplicationNextStep status={application.status} viewer="CANDIDATE" applicationId={application.id} offerId={application.offerId} />
          <div className="btn-group"><Link className="btn btn-primary" href={`/candidate/applications/${application.id}`}>Chi tiết và lịch sử <ArrowUpRight size={16} /></Link><Link className="btn" href={`/candidate/jobs/${application.jobId}`}>Xem việc làm</Link></div>
        </article>)}</DataRegion>
      </> : null}</SkeletonTransition>
    </section>
  </main>;
}
