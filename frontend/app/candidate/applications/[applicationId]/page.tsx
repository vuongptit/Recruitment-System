"use client";

import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { useEffect, useState } from "react";
import { Building2, CalendarDays, Hash, MessageSquareQuote, Quote, FileText, Eye, ExternalLink } from "lucide-react";
import { applicationStatusLabel } from "@/lib/recruitmentLabels";
import { ErrorState, LoadingState, PageHeader, StatusBadge } from "@/components/ui";
import { ConfirmationDialog } from "@/components/ConfirmationDialog";
import { ApiClientError, toUserMessage } from "../../../../lib/apiClient";
import { getApplicationDetail, withdrawCandidateApplication, type CandidateApplication } from "../../../../lib/person2Api";
import { listApplicationInterviews, type Interview } from "@/lib/interviewApi";
import { candidateInterviewStageState, currentInterview } from "@/lib/interviewWorkflow";
import { ApplicationNextStep, ApplicationProgress } from "@/components/ApplicationJourney";
import { formatApplicationDate, isApplicationTerminal, terminalTimelineEntry } from "@/lib/applicationStateMachine";
import { ApplicationOfferSummary } from "@/components/ApplicationOfferSummary";
import styles from "./candidateApplicationDetail.module.css";
import { InlineAlert } from "@/components/InlineAlert";

export default function CandidateApplicationDetailPage({ params }: { params: { applicationId: string } }) {
  const [application, setApplication] = useState<CandidateApplication | null>(null);
  const [activeInterview, setActiveInterview] = useState<Interview | null>(null);
  const [interviewLoaded, setInterviewLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawNote, setWithdrawNote] = useState("");
  const [withdrawPending, setWithdrawPending] = useState(false);
  const [withdrawError, setWithdrawError] = useState("");
  const [withdrawSuccess, setWithdrawSuccess] = useState("");

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    Promise.all([
      getApplicationDetail(params.applicationId, controller.signal),
      listApplicationInterviews(params.applicationId, null, controller.signal).catch(() => null),
    ])
      .then(([response, ivRes]) => {
        if (!active) return;
        setApplication(response.data);
        if (ivRes) {
          setActiveInterview(currentInterview(ivRes.data.items));
          setInterviewLoaded(true);
        } else {
          setActiveInterview(null);
          setInterviewLoaded(false);
        }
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
  }, [params.applicationId, reloadKey]);

  if (loading) {
    return (
      <main>
        <LoadingState label="Đang tải hồ sơ ứng tuyển" />
      </main>
    );
  }

  if (error || !application) {
    return (
      <main>
        <ErrorState
          message={error || "Không tìm thấy hồ sơ ứng tuyển."}
          onRetry={() => setReloadKey((value) => value + 1)}
        />
        <Link className="btn" href="/candidate/applications">
          Về hồ sơ ứng tuyển
        </Link>
      </main>
    );
  }

  const statusTone =
    application.status === "HIRED"
      ? "success"
      : application.status === "REJECTED" || application.status === "WITHDRAWN"
      ? "danger"
      : "info";

  const canWithdraw = !isApplicationTerminal(application.status);
  const terminalEntry = terminalTimelineEntry(application.status, application.timeline);
  const interviewState =
    application.status === "INTERVIEW"
      ? candidateInterviewStageState(activeInterview, interviewLoaded)
      : null;

  async function handleWithdrawConfirm() {
    if (!application || withdrawPending || !canWithdraw) return;
    if (application.version === null) {
      setWithdrawError("Thiếu phiên bản hồ sơ. Hãy tải lại trang trước khi rút.");
      return;
    }
    setWithdrawPending(true);
    setWithdrawError("");
    try {
      await withdrawCandidateApplication(application.id, {
        note: withdrawNote.trim() || undefined,
        applicationVersion: application.version,
      });
      setWithdrawOpen(false);
      setWithdrawNote("");
      setWithdrawSuccess("Bạn đã rút hồ sơ ứng tuyển thành công.");
      setReloadKey((value) => value + 1);
    } catch (reason: unknown) {
      setWithdrawError(toUserMessage(reason));
      if (reason instanceof ApiClientError && (reason.code === "APPLICATION_CHANGED_CONCURRENTLY" || reason.code === "APPLICATION_NOT_WITHDRAWABLE")) {
        setReloadKey((value) => value + 1);
      }
    } finally {
      setWithdrawPending(false);
    }
  }

  return (
    <main>
      <ConfirmationDialog
        open={withdrawOpen}
        title="Rút hồ sơ ứng tuyển?"
        description={
          application.status === "OFFER"
            ? "Hồ sơ sẽ chuyển sang trạng thái Đã rút hồ sơ và thư mời nhận việc hiện tại (nếu có) sẽ bị hủy. Thao tác này không thể hoàn tác."
            : "Hồ sơ sẽ chuyển sang trạng thái Đã rút hồ sơ và kết thúc quy trình xét tuyển cho vị trí này. Thao tác này không thể hoàn tác."
        }
        confirmLabel="Xác nhận rút hồ sơ"
        pending={withdrawPending}
        error={withdrawError}
        onConfirm={() => void handleWithdrawConfirm()}
        onCancel={() => {
          if (!withdrawPending) {
            setWithdrawOpen(false);
            setWithdrawError("");
          }
        }}
      >
        <div className="field" style={{ marginTop: 12 }}>
          <label className="label" htmlFor="withdraw-note">Lý do rút hồ sơ (tùy chọn)</label>
          <textarea
            id="withdraw-note"
            className="textarea resize-none"
            rows={3}
            maxLength={2000}
            disabled={withdrawPending}
            placeholder="Ví dụ: Đã nhận được cơ hội phù hợp hơn..."
            value={withdrawNote}
            onChange={(event) => setWithdrawNote(event.target.value)}
          />
        </div>
      </ConfirmationDialog>

      <PageHeader
        title={application.jobTitle}
        description="Theo dõi tiến trình và phản hồi từ nhà tuyển dụng."
        action={
          <Link className="btn" href="/candidate/applications">
            Về hồ sơ ứng tuyển
          </Link>
        }
      />

      <section className={`${styles.detailCard} panel`}>
        <div className={styles.panelHeader}>
          <div className={styles.titleRow}>
            <h2>Thông tin ứng tuyển</h2>
            <StatusBadge tone={statusTone}>
              {applicationStatusLabel(application.status)}
            </StatusBadge>
          </div>

          <div className={styles.metaChips}>
            <span className={styles.metaChip}>
              <Building2 size={15} />
              <strong>{application.companyName || "Doanh nghiệp tuyển dụng"}</strong>
            </span>
            <span className={styles.metaChip}>
              <CalendarDays size={15} />
              Nộp ngày{" "}
              <time dateTime={application.createdAt}>
                {formatApplicationDate(application.createdAt)}
              </time>
            </span>
            <span className={styles.metaChip}>
              <Hash size={14} />
              Mã đơn: <code>{application.id.slice(0, 8)}</code>
            </span>
          </div>
        </div>

        <div className={styles.progressSection}>
          <ApplicationProgress
            status={application.status}
            timeline={application.timeline}
            submittedAt={application.createdAt}
          />
        </div>

        <div className={styles.sectionStack}>
          {/* Bước tiếp theo - Hướng dẫn ứng viên */}
          <ApplicationNextStep
            status={application.status}
            viewer="CANDIDATE"
            applicationId={application.id}
            offerId={application.offerId}
            guidanceOverride={interviewState?.guidance}
            hideInterviewAction={interviewState ? !interviewState.showScheduleAction : false}
            note={terminalEntry?.note}
            noteTimestamp={terminalEntry?.changedAt}
          />

          {/* Thư ứng tuyển */}
          <div className={styles.coverLetterCard}>
            <div className={styles.cardHeader}>
              <div className={styles.cardHeaderTitle}>
                <MessageSquareQuote size={18} className={styles.cardIcon} />
                <h3>Thư ứng tuyển</h3>
              </div>
              <span className={styles.cardBadge}>
                <FileText size={12} /> Kèm theo hồ sơ
              </span>
            </div>

            {application.coverLetter ? (
              <div className={styles.letterBody}>
                <Quote size={20} className={styles.quoteDecor} />
                <p className={styles.letterText}>{application.coverLetter}</p>
              </div>
            ) : (
              <div className={styles.emptyLetter}>
                <FileText size={16} />
                <span>Không đính kèm thư ứng tuyển riêng cho vị trí này.</span>
              </div>
            )}
          </div>

          {/* Thông tin chính sách hồ sơ */}
          {withdrawSuccess ? (
            <InlineAlert variant="success">{withdrawSuccess}</InlineAlert>
          ) : null}
          <InlineAlert variant="info">
            <div className={styles.policyContent}>
              <strong>Lưu ý về đơn ứng tuyển</strong>
              <p>
                {canWithdraw
                  ? "Bạn có thể rút hồ sơ bất kỳ lúc nào trước khi xác nhận nhận việc. Cập nhật hồ sơ cá nhân không tự động thay đổi đơn đã nộp."
                  : "Hồ sơ đã kết thúc quy trình xét tuyển. Cập nhật hồ sơ cá nhân không thay đổi lịch sử đơn này."}
              </p>
            </div>
          </InlineAlert>

          {/* Thông tin vị trí & thao tác nhanh */}
          <div className={styles.jobActionCard}>
            <div className={styles.jobSummary}>
              <span className={styles.jobEyebrow}>Vị trí ứng tuyển</span>
              <h3 className={styles.jobTitle}>{application.jobTitle}</h3>
              <p className={styles.jobCompany}>
                <Building2 size={15} />
                {application.companyName || "Doanh nghiệp tuyển dụng"}
              </p>
            </div>
            <div className={styles.jobActions}>
              <Link className="btn btn-primary" href={`/candidate/jobs/${application.jobId}`}>
                <Eye size={15} /> Xem việc làm <ExternalLink size={13} />
              </Link>
              {canWithdraw ? (
                <button
                  type="button"
                  className="btn"
                  disabled={withdrawPending}
                  onClick={() => {
                    setWithdrawError("");
                    setWithdrawOpen(true);
                  }}
                >
                  Rút hồ sơ
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {application.offerId ? (
        <ApplicationOfferSummary
          offerId={application.offerId}
          applicationId={application.id}
          candidate
        />
      ) : null}
    </main>
  );
}
