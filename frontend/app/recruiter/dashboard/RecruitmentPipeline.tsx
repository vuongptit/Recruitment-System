import { useState } from "react";
import { ArrowRight, ChevronDown, ChevronUp } from "lucide-react";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { EmptyState } from "@/components/ui";
import type { RecruiterDashboard } from "@/lib/person2Api";
import styles from "./RecruitmentPipeline.module.css";

const stages = [
  ["APPLIED", "Mới"],
  ["REVIEWING", "Đang xem xét"],
  ["INTERVIEW", "Phỏng vấn"],
  ["OFFER", "Thư mời"],
  ["HIRED", "Đã tuyển"],
  ["REJECTED", "Từ chối"],
] as const;
const previewSize = 5;
const vietnamDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" });

export function RecruitmentPipeline({ dashboard }: { dashboard: RecruiterDashboard }) {
  const [expanded, setExpanded] = useState(false);
  const { range, applicationsByJob: jobs } = dashboard;
  const from = vietnamDay.format(new Date(range.from));
  const to = vietnamDay.format(new Date(Date.parse(range.toExclusive) - 1));
  const visible = expanded ? jobs : jobs.slice(0, previewSize);
  const ToggleIcon = expanded ? ChevronUp : ChevronDown;

  return <section className={styles.panel} aria-labelledby="pipeline-title">
    <header className={styles.header}>
      <div>
        <h2 id="pipeline-title">Tiến trình tuyển dụng theo vị trí</h2>
        <p>Hồ sơ nộp từ {from.split("-").reverse().join("/")} đến {to.split("-").reverse().join("/")}</p>
      </div>
      {jobs.length > previewSize && <button type="button" className="btn btn-secondary"
        aria-controls="pipeline-jobs" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? "Thu gọn" : `Xem tất cả (${jobs.length})`} <ToggleIcon size={16} aria-hidden="true" />
      </button>}
    </header>
    {!jobs.length ? <EmptyState title="Chưa có hồ sơ trong kỳ" description="Thống kê theo tin sẽ xuất hiện khi ứng viên nộp hồ sơ." /> :
      <div id="pipeline-jobs" className={styles.scroll} tabIndex={0} role="region" aria-label="Thống kê hồ sơ theo vị trí">
        <table className={styles.table} aria-labelledby="pipeline-title">
          <thead><tr>
            <th scope="col">Tin tuyển dụng</th>
            <th scope="col">Tổng hồ sơ</th>
            {stages.map(([key, label]) => <th scope="col" key={key}><span data-stage={key} />{label}</th>)}
            <th scope="col"><span className="sr-only">Xem hồ sơ</span></th>
          </tr></thead>
          <tbody>{visible.map(job => {
            const jobHref = `/recruiter/jobs/${encodeURIComponent(job.jobId)}`;
            const href = `${jobHref}?tab=applications&appliedFrom=${from}&appliedTo=${to}`;
            return <tr key={job.jobId}>
              <th scope="row"><Link href={jobHref}>{job.jobTitle}</Link></th>
              <td><Link href={href} aria-label={`${job.jobTitle} · Tổng hồ sơ: ${job.totalApplications}`}>{job.totalApplications}</Link></td>
              {stages.map(([key, label]) => {
                const count = job.statusCounts[key] ?? 0;
                return <td key={key}>{count > 0 ?
                  <Link href={`${href}&status=${key}`} data-stage={key} aria-label={`${job.jobTitle} · ${label}: ${count}`}>{count}</Link>
                  : <span className={styles.zero}>0</span>}</td>;
              })}
              <td><Link href={href} aria-label={`Xem hồ sơ ứng tuyển vị trí ${job.jobTitle}`}><ArrowRight size={18} /></Link></td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
    {visible.some(job => job.statusCounts.WITHDRAWN > 0) && <p className={styles.note}>Tổng hồ sơ bao gồm cả hồ sơ đã rút trước đây.</p>}
  </section>;
}
