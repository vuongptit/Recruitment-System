"use client";

import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { InlineAlert } from "@/components/InlineAlert";
import { RecruiterApplicationPipeline } from "@/components/RecruiterApplicationPipeline";
import { useCurrentAccount } from "@/components/SessionGate";
import { ErrorState, LoadingState, PageHeader, StatusBadge } from "@/components/ui";
import { ApiClientError, toUserMessage } from "@/lib/apiClient";
import { isRejectedRecruiterJob } from "@/lib/jobLifecycle";
import {
  getCurrentCompanyMembership,
  getRecruiterJob,
  type CompanyMemberRole,
  type Job,
  type JobStatus,
} from "@/lib/person2Api";
import { jobStatusLabel, jobTypeLabel } from "@/lib/recruitmentLabels";
import {
  ArrowLeft,
  Banknote,
  BriefcaseBusiness,
  Building2,
  CalendarClock,
  FileText,
  MapPin,
  Pencil,
  Sparkles,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import { RecruiterCandidateRecommendations } from "./RecruiterCandidateRecommendations";
import styles from "./RecruiterJobDetailWorkspace.module.css";

export type RecruiterJobTab = "applications" | "details" | "recommendations";

function parseJobTab(value: string | null): RecruiterJobTab | null {
  if (value === "applications" || value === "details" || value === "recommendations") {
    return value;
  }
  return null;
}

function jobHeaderDescription(status: JobStatus): string {
  switch (status) {
    case "PUBLISHED":
      return "Tin đang công khai nhận hồ sơ. Theo dõi ứng viên, xem lại nội dung hoặc khám phá ứng viên phù hợp.";
    case "PENDING_APPROVAL":
      return "Tin đang chờ quản trị viên phê duyệt trước khi hiển thị công khai.";
    case "DRAFT":
      return "Bản nháp — kiểm tra lại nội dung và chỉnh sửa trước khi gửi duyệt.";
    case "CLOSED":
      return "Tin tuyển dụng đã đóng nhận hồ sơ mới. Bạn vẫn có thể xem lại nội dung và xử lý hồ sơ hiện có.";
    case "EXPIRED":
      return "Tin tuyển dụng đã hết hạn nhận hồ sơ. Gia hạn hoặc mở lại nếu cần tiếp tục tuyển dụng.";
    default:
      return "Theo dõi hồ sơ ứng tuyển, nội dung tin và ứng viên phù hợp.";
  }
}

export function RecruiterJobDetailWorkspace({
  jobId,
  initialTab = "applications",
}: {
  jobId: string;
  initialTab?: RecruiterJobTab;
}) {
  const account = useCurrentAccount();
  const [job, setJob] = useState<Job | null>(null);
  const [membershipRole, setMembershipRole] = useState<CompanyMemberRole | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [activeTab, setActiveTab] = useState<RecruiterJobTab>(initialTab);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const paramTab = parseJobTab(new URLSearchParams(window.location.search).get("tab"));
    if (paramTab) setActiveTab(paramTab);
  }, [jobId]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    getCurrentCompanyMembership(controller.signal)
      .then((res) => {
        if (active) setMembershipRole(res.data.memberRole);
      })
      .catch(() => {
        if (active) setMembershipRole(null);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    getRecruiterJob(jobId, controller.signal)
      .then((response) => {
        if (active) setJob(response.data);
      })
      .catch((reason: unknown) => {
        if (active && !(reason instanceof ApiClientError && reason.code === "REQUEST_CANCELLED")) {
          setError(toUserMessage(reason));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [jobId, reloadKey]);

  function selectTab(nextTab: RecruiterJobTab) {
    setActiveTab(nextTab);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", nextTab);
      window.history.replaceState(window.history.state, "", url.toString());
    }
  }

  if (loading) {
    return (
      <main>
        <LoadingState label="Đang tải thông tin tin tuyển dụng" />
      </main>
    );
  }

  if (error || !job) {
    return (
      <main className="stack">
        <ErrorState
          message={error || "Không tìm thấy tin tuyển dụng."}
          onRetry={() => setReloadKey((value) => value + 1)}
        />
        <div>
          <Link className="btn" href="/recruiter/jobs">
            <ArrowLeft size={15} aria-hidden="true" />
            Danh sách tin
          </Link>
        </div>
      </main>
    );
  }

  const canManage = Boolean(
    membershipRole === "OWNER" || (account?.id && job.createdBy === account.id),
  );
  const canEdit =
    canManage && ["DRAFT", "PENDING_APPROVAL", "PUBLISHED"].includes(job.status);

  const salary = job.isNegotiable
    ? "Thỏa thuận"
    : `${job.salaryMin.toLocaleString("vi-VN")} ${job.currency} – ${
        job.salaryMax === null
          ? "Chưa công bố"
          : `${job.salaryMax.toLocaleString("vi-VN")} ${job.currency}`
      }`;

  const deadlineDate = job.deadline.slice(0, 10);
  const deadlineDisplay = deadlineDate.split("-").reverse().join("/");

  return (
    <main className={styles.workspace}>
      <PageHeader
        eyebrow="TIN TUYỂN DỤNG"
        title={job.title}
        description={jobHeaderDescription(job.status)}
        action={
          <div className="btn-group">
            <Link className="btn" href="/recruiter/jobs">
              <ArrowLeft size={15} aria-hidden="true" />
              Danh sách tin
            </Link>
            {canEdit ? (
              <Link className="btn btn-primary" href={`/recruiter/jobs/${job.id}/edit`}>
                <Pencil size={15} aria-hidden="true" />
                Chỉnh sửa tin
              </Link>
            ) : null}
          </div>
        }
      />

      <div className={styles.tabBarRow}>
        <SegmentedTabs
          className={`segmented-control ${styles.tabControl}`}
          role="tablist"
          aria-label="Khu vực quản lý tin tuyển dụng"
          activeKey={activeTab}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "applications"}
            aria-pressed={activeTab === "applications"}
            onClick={() => selectTab("applications")}
          >
            <Users size={15} aria-hidden="true" />
            Hồ sơ ứng tuyển
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "details"}
            aria-pressed={activeTab === "details"}
            onClick={() => selectTab("details")}
          >
            <FileText size={15} aria-hidden="true" />
            Nội dung tin
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "recommendations"}
            aria-pressed={activeTab === "recommendations"}
            onClick={() => selectTab("recommendations")}
          >
            <Sparkles size={15} aria-hidden="true" />
            Ứng viên gợi ý
          </button>
        </SegmentedTabs>

        <div className={styles.jobMetaStrip}>
          <StatusBadge status={job.status}>{jobStatusLabel(job.status)}</StatusBadge>
          {job.location ? (
            <span className={styles.metaPill}>
              <MapPin size={14} aria-hidden="true" />
              {job.location}
            </span>
          ) : null}
          <span className={styles.metaPill}>
            <BriefcaseBusiness size={14} aria-hidden="true" />
            {jobTypeLabel(job.type)}
          </span>
          {job.department && job.department !== "Chưa phân loại" ? (
            <span className={styles.metaPill}>
              <Building2 size={14} aria-hidden="true" />
              {job.department}
            </span>
          ) : null}
        </div>
      </div>

      {activeTab === "applications" ? (
        <div className={styles.tabPanel} role="tabpanel" aria-label="Hồ sơ ứng tuyển">
          <RecruiterApplicationPipeline jobId={job.id} />
        </div>
      ) : null}

      {activeTab === "details" ? (
        <div className={styles.tabPanel} role="tabpanel" aria-label="Nội dung tin tuyển dụng">
          <article className={styles.detailCard}>
            {isRejectedRecruiterJob(job.status, job.rejectionReason) ? (
              <InlineAlert variant="warning">
                <strong>Quản trị viên yêu cầu chỉnh sửa:</strong> {job.rejectionReason}
              </InlineAlert>
            ) : null}

            <div className={styles.infoGrid}>
              <div className={styles.infoTile}>
                <span className={styles.infoIcon} aria-hidden="true">
                  <Banknote size={18} />
                </span>
                <div className={styles.infoBody}>
                  <span className={styles.infoLabel}>Mức lương</span>
                  <span className={styles.infoValue}>{salary}</span>
                </div>
              </div>
              <div className={styles.infoTile}>
                <span className={styles.infoIcon} aria-hidden="true">
                  <BriefcaseBusiness size={18} />
                </span>
                <div className={styles.infoBody}>
                  <span className={styles.infoLabel}>Kinh nghiệm</span>
                  <span className={styles.infoValue}>{job.level || "Không yêu cầu"}</span>
                </div>
              </div>
              <div className={styles.infoTile}>
                <span className={styles.infoIcon} aria-hidden="true">
                  <CalendarClock size={18} />
                </span>
                <div className={styles.infoBody}>
                  <span className={styles.infoLabel}>Hạn ứng tuyển</span>
                  <span className={styles.infoValue}>
                    <time dateTime={deadlineDate}>{deadlineDisplay}</time>
                  </span>
                </div>
              </div>
            </div>

            <section className={styles.section}>
              <h2 className={styles.sectionTitle}>Mô tả công việc</h2>
              {job.description ? (
                <p className={styles.prose}>{job.description}</p>
              ) : (
                <p className={styles.emptyCopy}>Chưa bổ sung mô tả công việc.</p>
              )}
            </section>

            <section className={styles.section}>
              <h2 className={styles.sectionTitle}>Yêu cầu ứng viên</h2>
              {job.requirements.length ? (
                <ul className={styles.bulletList}>
                  {job.requirements.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p className={styles.emptyCopy}>Chưa bổ sung yêu cầu ứng viên.</p>
              )}
            </section>

            <section className={styles.section}>
              <h2 className={styles.sectionTitle}>Quyền lợi</h2>
              {job.benefits.length ? (
                <ul className={styles.bulletList}>
                  {job.benefits.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p className={styles.emptyCopy}>Chưa bổ sung quyền lợi.</p>
              )}
            </section>

            {job.skills.length ? (
              <section className={styles.section}>
                <h2 className={styles.sectionTitle}>Kỹ năng yêu cầu</h2>
                <div className="chip-list">
                  {job.skills.map((skill, index) => (
                    <span className="chip" key={index}>
                      {skill}
                    </span>
                  ))}
                </div>
              </section>
            ) : null}

            {!canManage ? (
              <InlineAlert variant="info">
                Bạn đang xem chi tiết tin tuyển dụng do thành viên khác trong công ty tạo (chế độ chỉ xem).
              </InlineAlert>
            ) : job.status === "DRAFT" ? (
              <InlineAlert variant="info">
                Tin đang ở trạng thái bản nháp. Kiểm tra lại thông tin và gửi duyệt ở trang Danh sách tin khi sẵn sàng.
              </InlineAlert>
            ) : null}
          </article>
        </div>
      ) : null}

      {activeTab === "recommendations" ? (
        <div className={styles.tabPanel} role="tabpanel" aria-label="Ứng viên gợi ý">
          <RecruiterCandidateRecommendations key={job.id} job={job} />
        </div>
      ) : null}
    </main>
  );
}
