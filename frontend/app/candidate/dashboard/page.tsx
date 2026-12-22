"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Bookmark, BriefcaseBusiness, CalendarDays, Clock, Eye, MapPin, Search, Video } from "lucide-react";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { Person1Gate } from "@/components/Person1Gate";
import { useCurrentAccount } from "@/components/SessionGate";
import { StatusBadge } from "@/components/ui";
import { requestApi } from "@/lib/apiClient";
import { interviewStatusLabel, type InterviewPage } from "@/lib/interviewApi";
import { getProfileViewActivity, type CandidateProfile } from "@/lib/person1Api";
import { getApplications, getCandidateBookmarks, getPublicCompany, type CandidateBookmarkJob } from "@/lib/person2Api";
import { applicationStatusLabel } from "@/lib/recruitmentLabels";
import styles from "./Dashboard.module.css";

const zone = "Asia/Ho_Chi_Minh";
const date = new Intl.DateTimeFormat("vi-VN", { timeZone: zone, dateStyle: "short" });
const time = new Intl.DateTimeFormat("vi-VN", { timeZone: zone, timeStyle: "short" });

function usePanel<T>(load: (signal: AbortSignal) => Promise<{ data: T }>) {
  const [data, setData] = useState<T>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setFailed(false);
    load(signal).then(result => {
      if (!signal.aborted) setData(result.data);
    }).catch(() => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [load, attempt]);
  const notice = failed ? <p role="alert">Chưa tải được dữ liệu. <button className={styles.retry} onClick={() => retry(n => n + 1)}>Thử lại</button></p>
    : data === undefined ? <p role="status">Đang tải…</p> : null;
  return { data, notice, failed };
}

const applications = (signal: AbortSignal) => getApplications(undefined, signal);
const upcoming = (signal: AbortSignal) => requestApi<InterviewPage>("/api/interviews/my", {
  privateData: true, signal, query: { period: "UPCOMING", limit: 20 },
});

function Panel({ title, href, children }: { title: string; href?: string; children: ReactNode }) {
  return <section className={styles.panel} aria-label={title}>
    <div className={styles.heading}>
      <h2>{title}</h2>
      {href && <Link href={href} aria-label={`Xem tất cả • ${title}`}>Xem tất cả <ArrowRight size={15} /></Link>}
    </div>
    {children}
  </section>;
}

type Company = { name: string; logoUrl?: string | null };

function salaryLabel(job: CandidateBookmarkJob) {
  if (job.isNegotiable) return "Thỏa thuận";
  const currency = job.currency || "VND";
  const min = Number(job.salaryMin);
  const max = Number(job.salaryMax);
  if (!min && !max) return "";
  const compact = currency === "VND" && (min || max) >= 1_000_000;
  const amount = (value: number) => (compact ? value / 1_000_000 : value).toLocaleString("vi-VN");
  const range = min && max ? `${amount(min)}–${amount(max)}` : `${min ? "Từ" : "Đến"} ${amount(min || max)}`;
  return `${range} ${compact ? "triệu " : ""}${currency}`;
}

function CompanyMark({ company, title }: { company?: Company; title: string }) {
  const [broken, setBroken] = useState("");
  return <span className={styles.logo} aria-hidden="true">
    {company?.logoUrl && broken !== company.logoUrl
      ? <img src={company.logoUrl} alt="" width={42} height={42} onError={() => setBroken(company.logoUrl!)} />
      : (company?.name || title).trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase()}
  </span>;
}

function Dashboard({ userId }: { userId: string }) {
  const loadProfile = useCallback((signal: AbortSignal) =>
    requestApi<CandidateProfile>(`/api/profile/${userId}`, { privateData: true, signal }), [userId]);
  const profile = usePanel(loadProfile);
  const views = usePanel(getProfileViewActivity);
  const saved = usePanel(getCandidateBookmarks);
  const applied = usePanel(applications);
  const interviews = usePanel(upcoming);
  const recent = [...(applied.data ?? [])].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 3);
  const jobs = (saved.data ?? []).filter(item => item.job?.exists)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 3);
  const scheduled = interviews.data?.items.filter(item => !["CANCELLED", "NO_SHOW", "COMPLETED"].includes(item.status)) ?? [];
  const next = scheduled[0];
  const related = applied.data?.find(item => item.id === next?.applicationId);
  const employer = next?.companyId || related?.companyId;
  const ids = [...new Set([...recent.map(item => item.companyId), ...jobs.map(item => item.job?.companyId), employer])]
    .filter(Boolean).sort().join(",");
  const [companies, setCompanies] = useState<Record<string, Company>>({});
  const requests = useRef(new Map<string, AbortController>());
  useEffect(() => {
    const pending = requests.current;
    return () => {
      pending.forEach(controller => controller.abort());
      pending.clear();
    };
  }, []);
  useEffect(() => {
    for (const id of ids.split(",").filter(Boolean)) {
      if (requests.current.has(id)) continue;
      const controller = new AbortController();
      requests.current.set(id, controller);
      getPublicCompany(id, controller.signal).then(({ data }) => {
        if (!controller.signal.aborted && data?.id === id)
          setCompanies(current => ({ ...current, [id]: data }));
      }).catch(() => { /* Keep snapshot details for companies no longer public. */ });
    }
  }, [ids]);
  const metrics = [
    { title: "Việc đã lưu", icon: Bookmark, href: "bookmarks", count: saved.data?.length },
    { title: "Hồ sơ đã nộp", icon: BriefcaseBusiness, href: "applications", count: applied.data?.length },
    { title: "Phỏng vấn sắp tới", icon: CalendarDays, href: "interviews", count: interviews.data ? scheduled.length + (interviews.data.nextCursor ? "+" : "") : undefined },
    { title: "Lượt xem hồ sơ", icon: Eye, href: "profile", count: views.data?.totalViews },
  ];
  const percent = profile.data?.completionPercent;
  const name = profile.data?.fullName?.trim();

  return <main className={styles.dashboard}>
    <header className={styles.header}>
      <div>
        <h1>{name ? `Xin chào, ${name}` : "Tổng quan ứng viên"}</h1>
        <p>Theo dõi đơn ứng tuyển, lịch phỏng vấn và những việc bạn quan tâm.</p>
      </div>
      <Link className="btn btn-primary" href="/candidate/jobs"><Search size={17} /> Tìm việc phù hợp</Link>
    </header>
    <section className={styles.metrics} aria-label="Thống kê của tôi">
      {metrics.map(({ title, icon: Icon, href, count }) =>
        <Link key={href} href={`/candidate/${href}`}>
          <span><Icon size={21} aria-hidden="true" /></span>
          <div>{title}<strong>{count ?? "—"}</strong></div>
        </Link>)}
    </section>
    {views.failed && views.notice}
    <div className={styles.columns}>
      <div className={styles.stack}>
        <Panel title="Đơn ứng tuyển gần đây" href="/candidate/applications">
          {applied.notice ?? (recent.length ? recent.map(item => {
            const company = companies[item.companyId ?? ""] ?? { name: item.companyName, logoUrl: item.companyLogoUrl };
            return <Link key={item.id} className={styles.row} href={`/candidate/applications/${item.id}`}>
              <CompanyMark company={company} title={item.jobTitle} />
              <div><strong>{item.jobTitle}</strong><p>{company.name} · Nộp {date.format(new Date(item.createdAt))}</p></div>
              <StatusBadge status={item.status}>{applicationStatusLabel(item.status)}</StatusBadge>
            </Link>;
          }) : <p>Bạn chưa nộp hồ sơ. <Link href="/candidate/jobs">Khám phá việc làm</Link></p>)}
        </Panel>
        <Panel title="Việc đã lưu gần đây" href="/candidate/bookmarks">
          {saved.notice ?? (jobs.length ? jobs.map(item => {
            const job = item.job!;
            const company = companies[job.companyId ?? ""];
            return <Link key={item.id} className={styles.row} href={`/candidate/jobs/${item.jobId}`}>
              <CompanyMark company={company} title={job.title} />
              <div><strong>{job.title}</strong><p>{[company?.name, job.location].filter(Boolean).join(" · ")}</p></div>
              <span className={styles.salary}>{job.acceptingApplications ? salaryLabel(job) : "Ngừng nhận hồ sơ"}</span>
            </Link>;
          }) : <p>Các tin bạn lưu sẽ xuất hiện ở đây.</p>)}
        </Panel>
      </div>
      <div className={styles.stack}>
        <Panel title="Phỏng vấn sắp tới">
          {interviews.notice ?? (next ? <div className={styles.appointment}>
            <div className={styles.date}><CalendarDays size={18} />{date.format(new Date(next.scheduledStart))}
              <Clock size={16} />{time.format(new Date(next.scheduledStart))} – {time.format(new Date(next.scheduledEnd))}
            </div>
            <strong>{related?.jobTitle ?? "Lịch phỏng vấn"}</strong>
            <p>{companies[employer ?? ""]?.name ?? related?.companyName}</p>
            <p>{next.mode === "ONLINE" ? <Video size={16} /> : <MapPin size={16} />}
              {next.mode === "ONLINE" ? "Trực tuyến" : "Trực tiếp"} · {interviewStatusLabel(next.status)}</p>
            <Link className="btn btn-primary" href="/candidate/interviews">{next.status === "SCHEDULED" ? "Xem và xác nhận lịch" : "Xem lịch phỏng vấn"} <ArrowRight size={16} /></Link>
          </div> : <p>Bạn chưa có lịch phỏng vấn sắp tới.</p>)}
        </Panel>
        <Panel title="Hồ sơ của bạn">
          {profile.notice ?? <div className={styles.profile}>
            <div>Mức độ hoàn thiện <strong>{percent}%</strong></div>
            <progress value={percent} max={100} aria-label="Mức độ hoàn thiện hồ sơ" />
            <Link href="/candidate/profile">{percent === 100 ? "Xem hồ sơ" : "Hoàn thiện hồ sơ"} <ArrowRight size={16} /></Link>
          </div>}
        </Panel>
      </div>
    </div>
  </main>;
}

function AccountDashboard() {
  const account = useCurrentAccount();
  return account ? <Dashboard key={account.id} userId={account.id} /> : null;
}

export default function CandidateDashboardPage() {
  return <Person1Gate role="CANDIDATE"><AccountDashboard /></Person1Gate>;
}
