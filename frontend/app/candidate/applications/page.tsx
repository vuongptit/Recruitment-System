"use client";
import { SkeletonTransition } from "@/components/SkeletonTransition";
import { DataRegion } from "@/components/DataRegion";
import { SearchInput } from "@/components/SearchInput";
import { Select } from "@/components/Select";
import { RefreshButton } from "@/components/RefreshButton";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { useEffect, useState, type CSSProperties } from "react";
import {
  ArrowUpRight,
  Banknote,
  BriefcaseBusiness,
  CalendarDays,
  FileText,
  Mail,
  MapPin,
  Trash2,
} from "lucide-react";
import { EmptyState, ErrorState, LoadingState, PageHeader, StatusBadge } from "@/components/ui";
import { ApiClientError, toUserMessage } from "@/lib/apiClient";
import {
  APPLICATION_STATUSES,
  applicationGuidance,
  formatApplicationDate,
} from "@/lib/applicationStateMachine";
import { applicationStatusLabel } from "@/lib/recruitmentLabels";
import { getApplications, getPublicCompany, type CandidateApplication } from "@/lib/person2Api";
import { listMyInterviews, type Interview } from "@/lib/interviewApi";
import { candidateInterviewStageState, currentInterviews } from "@/lib/interviewWorkflow";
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
    {logoUrl ? <img src={logoUrl} alt="" width={44} height={44} loading="lazy" decoding="async" onError={event => { event.currentTarget.style.display = "none"; }} /> : null}
  </span>;
}

export default function CandidateApplicationsPage() {
  const [applications, setApplications] = useState<CandidateApplication[]>([]);
  const [interviewsByApp, setInterviewsByApp] = useState<Record<string, Interview>>({});
  const [interviewsLoaded, setInterviewsLoaded] = useState(false);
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
    Promise.all([
      getApplications(undefined, controller.signal),
      listMyInterviews(null, controller.signal).catch(() => null),
    ])
      .then(([response, ivRes]) => {
        if (controller.signal.aborted) return;
        setApplications(response.data);
        // Resolve the employer from the application even after the job stops being public.
        const companyIds = new Set(response.data.map(item => item.companyId).filter((id): id is string => Boolean(id)));
        const queue = companyIds.values();
        async function loadCompanies() {
          for (const id of queue) {
            if (controller.signal.aborted) return;
            const company = await getPublicCompany(id, controller.signal).then(res => res.data).catch(() => null);
            if (controller.signal.aborted || company?.id !== id || !company.name?.trim()) continue;
            setApplications(current => current.map(item => item.companyId === id
              ? { ...item, companyName: company.name.trim(), companyLogoUrl: company.logoUrl || item.companyLogoUrl }
              : item));
          }
        }
        for (let i = 0; i < Math.min(4, companyIds.size); i++) void loadCompanies();
        if (ivRes) {
          setInterviewsByApp(
            Object.fromEntries(
              currentInterviews(ivRes.data.items).map((iv) => [iv.applicationId, iv]),
            ),
          );
          setInterviewsLoaded(true);
        } else {
          setInterviewsLoaded(false);
        }
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted && !(reason instanceof ApiClientError && reason.code === "REQUEST_CANCELLED")) setLoadError(toUserMessage(reason));
      })
      .finally(() => { if (!controller.signal.aborted) completionTimer = setTimeout(() => setLoading(false), reloadKey ? Math.max(0, 400 - (performance.now() - started)) : 0); });
    return () => { controller.abort(); clearTimeout(completionTimer); };
  }, [reloadKey]);

  const keyword = search.trim().toLocaleLowerCase("vi-VN");
  const searched = applications.filter((application) => `${application.jobTitle} ${application.companyName}`.toLocaleLowerCase("vi-VN").includes(keyword));
  const visible = searched.filter((application) => stage === "ALL" || application.status === stage);
  const counts = Object.fromEntries([
    ["ALL", searched.length],
    ...APPLICATION_STATUSES.map((status) => [status, searched.filter((application) => application.status === status).length]),
  ]);

  return <main className="stack candidate-applications">
    <PageHeader
      eyebrow="HÀNH TRÌNH NGHỀ NGHIỆP"
      title="Hồ sơ ứng tuyển của tôi"
      description="Theo dõi tiến trình ứng tuyển và phản hồi từ nhà tuyển dụng."
      action={
        <div className="btn-group">
          <RefreshButton
            loading={loading}
            onClick={() => { setLoading(true); setReloadKey((value) => value + 1); }}
          />
          <Link className="btn btn-primary" href="/candidate/jobs">Tìm thêm việc</Link>
        </div>
      }
    />
    <section className={styles.content}>
      <div className={styles.controlBar} role="region" aria-label="Tìm và lọc hồ sơ ứng tuyển">
        <div className={styles.searchWrap}>
          <SearchInput
            className={styles.search}
            surface="white"
            type="search"
            aria-label="Tìm hồ sơ theo công việc hoặc công ty"
            placeholder="Tìm công việc, công ty…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div className={styles.filterField}>
          <label className="sr-only" htmlFor="candidate-application-status">Lọc theo trạng thái</label>
          <Select
            id="candidate-application-status"
            className="select select-pill"
            data-filtered={stage !== "ALL"}
            value={stage}
            onChange={(event) => setStage(event.target.value as "ALL" | CandidateApplication["status"])}
          >
            <option value="ALL">
              Tất cả trạng thái{!loading && !loadError ? ` (${counts.ALL ?? 0})` : ""}
            </option>
            {APPLICATION_STATUSES.map((status) => (
              <option key={status} value={status}>
                {applicationStatusLabel(status)}
                {!loading && !loadError ? ` (${counts[status] ?? 0})` : ""}
              </option>
            ))}
          </Select>
        </div>
        {stage !== "ALL" || search.trim() ? (
          <button
            type="button"
            className="btn icon-circle-btn icon-circle-danger"
            aria-label="Xóa lọc"
            title="Xóa lọc"
            onClick={() => { setStage("ALL"); setSearch(""); }}
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {loadError ? <ErrorState variant={applications.length ? "inline-error" : "error"} message={loadError} onRetry={() => setReloadKey((value) => value + 1)} /> : null}
      <SkeletonTransition loading={loading && !applications.length} skeleton={<LoadingState label="Đang tải hồ sơ ứng tuyển" />}>
      {(!loading || applications.length > 0) && (!loadError || applications.length > 0) ? <>
        <p className={styles.summaryCount} role="status">
          {visible.length} hồ sơ{stage !== "ALL" ? ` · ${applicationStatusLabel(stage)}` : ""}
        </p>
        {applications.length === 0 ? (
          <EmptyState title="Chưa có hồ sơ ứng tuyển" description="Các công việc bạn đã ứng tuyển sẽ xuất hiện tại đây." href="/candidate/jobs" action="Khám phá việc làm" />
        ) : visible.length === 0 ? (
          <EmptyState title="Không có hồ sơ phù hợp bộ lọc" description="Chọn trạng thái khác hoặc bỏ từ khóa để xem lại hồ sơ." />
        ) : null}
        <DataRegion as="div" className="stack" loading={loading}>
          {visible.map((application) => {
            const hasMeta = Boolean(
              application.salaryLabel || application.location || application.employmentType || application.cvFileName,
            );
            const interviewState =
              application.status === "INTERVIEW"
                ? candidateInterviewStageState(
                    interviewsByApp[application.id] ?? null,
                    interviewsLoaded,
                  )
                : null;
            return (
              <article
                className={styles.application}
                key={application.id}
              >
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

                {hasMeta ? (
                  <div className={styles.metadata} role="list" aria-label="Thông tin công việc và hồ sơ đã gửi">
                    {application.salaryLabel ? <span role="listitem" className={styles.salaryMeta}><Banknote size={15} aria-hidden="true" />{application.salaryLabel}</span> : null}
                    {application.location ? <span role="listitem"><MapPin size={15} aria-hidden="true" />{application.location}</span> : null}
                    {application.employmentType ? <span role="listitem"><BriefcaseBusiness size={15} aria-hidden="true" />{application.employmentType}</span> : null}
                    {application.cvFileName ? <span role="listitem" className={styles.cvMeta}><FileText size={15} aria-hidden="true" />{application.cvFileName}</span> : null}
                  </div>
                ) : null}

                <div className={styles.nextStrip}>
                  <p className={styles.nextText}>
                    {interviewState
                      ? interviewState.guidance
                      : applicationGuidance(application.status, "CANDIDATE")}
                  </p>
                  <div className={styles.nextActions}>
                    {interviewState?.showScheduleAction ? (
                      <Link className="btn btn-primary" href="/candidate/interviews">
                        <CalendarDays size={15} aria-hidden="true" /> Xem lịch phỏng vấn
                      </Link>
                    ) : null}
                    {application.offerId ? (
                      <Link className="btn btn-primary" href={`/candidate/offers/${application.offerId}`}>
                        <Mail size={15} aria-hidden="true" /> {application.status === "OFFER" ? "Phản hồi thư mời" : "Xem thư mời"}
                      </Link>
                    ) : null}
                  </div>
                </div>

                <div className={styles.cardFooter}>
                  <Link className="btn" href={`/candidate/applications/${application.id}`}>
                    Chi tiết và lịch sử <ArrowUpRight size={15} aria-hidden="true" />
                  </Link>
                  <Link className="btn btn-ghost" href={`/candidate/jobs/${application.jobId}`}>
                    Xem việc làm
                  </Link>
                </div>
              </article>
            );
          })}
        </DataRegion>
      </> : null}</SkeletonTransition>
    </section>
  </main>;
}
