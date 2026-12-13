"use client";

import { applicationStatusLabel } from "@/lib/recruitmentLabels";
import {
  applicationGuidance,
  formatApplicationDate,
  terminalTimelineEntry,
} from "@/lib/applicationStateMachine";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { RefreshButton } from "@/components/RefreshButton";
import { ErrorMessage } from "@/components/ErrorMessage";
import { InlineAlert } from "@/components/InlineAlert";
import { CalendarDays, Clock3, MapPin, UserRound, Video, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import {
  PageHeader,
  StatusBadge,
  LoadingState,
  ErrorState,
} from "@/components/ui";
import { RecruiterCvAccess } from "@/components/RecruiterCvAccess";
import { RecruiterEvaluation } from "@/components/RecruiterEvaluation";
import { StartChatButton } from "@/components/StartChatButton";
import {
  changeApplicationStatus,
  getApplicationDetail,
  type CandidateApplication,
} from "@/lib/person2Api";
import {
  feedbackConclusionLabel,
  getInterviewFeedback,
  interviewStatusLabel,
  listApplicationInterviews,
  type Interview,
  type InterviewFeedback,
} from "@/lib/interviewApi";
import {
  currentInterview,
  interviewActions,
  recruiterInterviewStageGuidance,
  resolveInterviewStagePhase,
} from "@/lib/interviewWorkflow";
import { ApiClientError, toUserMessage } from "@/lib/apiClient";
import { ApplicationProgress } from "@/components/ApplicationJourney";
import { ApplicationOfferSummary } from "@/components/ApplicationOfferSummary";

export default function RecruiterApplicationDetailPage({
  params,
}: {
  params: { applicationId: string };
}) {
  const [application, setApplication] = useState<CandidateApplication | null>(
    null,
  );
  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [interviewFeedback, setInterviewFeedback] =
    useState<InterviewFeedback | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [interviewError, setInterviewError] = useState("");
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectError, setRejectError] = useState("");
  const [rejectPending, setRejectPending] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setInterviewError("");
    Promise.all([
      getApplicationDetail(params.applicationId, controller.signal),
      listApplicationInterviews(
        params.applicationId,
        null,
        controller.signal,
      ).catch((reason: unknown) => {
        if (!controller.signal.aborted) setInterviewError(toUserMessage(reason));
        return { data: { items: [], nextCursor: null } };
      }),
    ])
      .then(async ([appRes, ivRes]) => {
        if (controller.signal.aborted) return;
        setApplication(appRes.data);
        setInterviews(ivRes.data.items);
        const completed = ivRes.data.items.find(
          (item) => item.status === "COMPLETED",
        );
        if (completed) {
          try {
            const fbRes = await getInterviewFeedback(
              completed.id,
              controller.signal,
            );
            if (!controller.signal.aborted) setInterviewFeedback(fbRes.data);
          } catch (fbErr) {
            if (
              !controller.signal.aborted &&
              !(fbErr instanceof ApiClientError && fbErr.code === "REQUEST_CANCELLED")
            ) {
              setInterviewFeedback(null);
            }
          }
        } else {
          setInterviewFeedback(null);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(toUserMessage(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [params.applicationId, reload]);

  async function handleRejectSubmit() {
    if (!application || rejectPending) return;
    const trimmed = rejectReason.trim();
    if (!trimmed) {
      setRejectError("Vui lòng nhập lý do từ chối hồ sơ.");
      return;
    }
    if (application.version === null) {
      setRejectError("Thiếu phiên bản hồ sơ. Hãy tải lại trang trước khi từ chối.");
      return;
    }
    setRejectPending(true);
    setRejectError("");
    try {
      await changeApplicationStatus(application.id, {
        status: "REJECTED",
        note: trimmed,
        applicationVersion: application.version,
      });
      setRejectOpen(false);
      setRejectReason("");
      setReload((v) => v + 1);
    } catch (reason: unknown) {
      setRejectError(toUserMessage(reason));
    } finally {
      setRejectPending(false);
    }
  }

  if (loading) {
    return (
      <main>
        <LoadingState />
      </main>
    );
  }
  if (error || !application) {
    return (
      <main>
        <ErrorState
          message={error || "Không tìm thấy hồ sơ."}
          onRetry={() => setReload((v) => v + 1)}
        />
      </main>
    );
  }

  const realCandidateName =
    application.candidateName && application.candidateName.trim() !== "Ứng viên"
      ? application.candidateName.trim()
      : null;
  const activeInterview = currentInterview(interviews);
  const interviewPhase =
    application.status === "INTERVIEW"
      ? resolveInterviewStagePhase(activeInterview, interviewFeedback)
      : null;
  const canJoinVideo = Boolean(
    application.status === "INTERVIEW" &&
      activeInterview &&
      interviewActions(activeInterview).join,
  );
  const terminalEntry = terminalTimelineEntry(application.status, application.timeline);

  return (
    <main className="stack">
      <PageHeader
        eyebrow={`CHI TIẾT HỒ SƠ${realCandidateName ? ` · ${realCandidateName}` : ""}`}
        title={application.jobTitle}
        description="Theo dõi hồ sơ ứng viên trong suốt quá trình tuyển dụng."
        action={
          <div className="btn-group">
            <RefreshButton loading={loading} onClick={() => setReload((v) => v + 1)} />
            <Link className="btn" href={`/recruiter/jobs/${application.jobId}`}>
              Hồ sơ theo tin
            </Link>
            {application.status === "INTERVIEW" ? (
              interviewPhase === "PASSED" ? (
                <Link
                  className="btn btn-primary"
                  href={`/recruiter/applications/${application.id}/offer`}
                >
                  Soạn thư mời nhận việc
                </Link>
              ) : interviewPhase === "FAILED" ? (
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => {
                    setRejectOpen((open) => !open);
                    setRejectError("");
                  }}
                >
                  <XCircle size={15} aria-hidden="true" />
                  Từ chối hồ sơ
                </button>
              ) : interviewPhase === "NEEDS_SCHEDULE" ? (
                <Link
                  className="btn btn-primary"
                  href={`/recruiter/applications/${application.id}/interview`}
                >
                  <CalendarDays size={15} aria-hidden="true" />
                  Đặt lịch phỏng vấn
                </Link>
              ) : interviewPhase === "COMPLETED_PENDING" ? (
                <Link
                  className="btn btn-primary"
                  href={`/recruiter/applications/${application.id}/interview`}
                >
                  Đánh giá phỏng vấn
                </Link>
              ) : (
                <Link
                  className="btn btn-primary"
                  href={`/recruiter/applications/${application.id}/interview`}
                >
                  <CalendarDays size={15} aria-hidden="true" />
                  Quản lý lịch phỏng vấn
                </Link>
              )
            ) : application.offerId ? (
              <Link
                className="btn btn-primary"
                href={`/recruiter/applications/${application.id}/offer`}
              >
                Xem thư mời nhận việc
              </Link>
            ) : null}
          </div>
        }
      />

      <section className="panel stack">
        <div className="section-head" style={{ marginBottom: 0 }}>
          <h2>Tiến trình ứng tuyển</h2>
          <StatusBadge status={application.status}>
            {applicationStatusLabel(application.status)}
          </StatusBadge>
        </div>
        <ApplicationProgress
          status={application.status}
          timeline={application.timeline}
          submittedAt={application.createdAt}
        />
        <div
          style={{
            padding: "11px 14px",
            borderRadius: 10,
            background: application.status === "REJECTED" ? "#fef2f2" : "#f8fafc",
            border: `1px solid ${application.status === "REJECTED" ? "#fecaca" : "#e2e8f0"}`,
            color: "#334155",
            fontSize: 13.5,
            lineHeight: 1.5,
          }}
        >
          <p style={{ margin: 0 }}>
            {interviewPhase
              ? recruiterInterviewStageGuidance(interviewPhase)
              : applicationGuidance(application.status, "RECRUITER")}
          </p>
          {terminalEntry ? (
            <p style={{ margin: "6px 0 0", fontSize: 13, color: "#64748b" }}>
              Cập nhật lúc {formatApplicationDate(terminalEntry.changedAt)}
              {terminalEntry.note ? ` · Lý do: ${terminalEntry.note}` : ""}
            </p>
          ) : null}
        </div>
        {rejectOpen && application.status === "INTERVIEW" ? (
          <div
            style={{
              padding: 14,
              borderRadius: 10,
              background: "#fef2f2",
              border: "1px solid #fecaca",
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <label className="label" htmlFor="detail-reject-reason" style={{ margin: 0 }}>
              Lý do từ chối hồ sơ
            </label>
            <textarea
              id="detail-reject-reason"
              className="textarea resize-none"
              rows={3}
              maxLength={2000}
              disabled={rejectPending}
              placeholder="Ghi rõ lý do phản hồi cho ứng viên sau vòng phỏng vấn..."
              value={rejectReason}
              onChange={(event) => {
                setRejectReason(event.target.value);
                if (rejectError) setRejectError("");
              }}
            />
            <ErrorMessage kind="form">{rejectError || null}</ErrorMessage>
            <div className="btn-group">
              <button
                type="button"
                className="btn btn-danger"
                disabled={rejectPending}
                onClick={() => void handleRejectSubmit()}
              >
                {rejectPending ? "Đang cập nhật…" : "Xác nhận từ chối"}
              </button>
              <button
                type="button"
                className="btn"
                disabled={rejectPending}
                onClick={() => {
                  setRejectOpen(false);
                  setRejectError("");
                }}
              >
                Hủy
              </button>
            </div>
          </div>
        ) : null}
      </section>

      {interviewError ? (
        <ErrorState
          message={`Chưa tải được lịch phỏng vấn: ${interviewError}`}
          onRetry={() => setReload((value) => value + 1)}
        />
      ) : null}

      {activeInterview ? (
        <section className="card stack">
          <div className="section-head" style={{ marginBottom: 0 }}>
            <h2>
              {activeInterview.status === "COMPLETED"
                ? "Kết quả phỏng vấn"
                : "Lịch phỏng vấn"}
            </h2>
            <StatusBadge
              tone={
                activeInterview.status === "COMPLETED" ||
                activeInterview.status === "CONFIRMED"
                  ? "success"
                  : activeInterview.status === "CANCELLED" ||
                    activeInterview.status === "NO_SHOW"
                  ? "warning"
                  : "info"
              }
            >
              {interviewStatusLabel(activeInterview.status)}
            </StatusBadge>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "4px 10px",
                  borderRadius: 6,
                  background: "#f1f5f9",
                  color: "#334155",
                  fontSize: 13,
                  fontWeight: 500,
                }}
              >
                <Clock3 size={14} aria-hidden="true" />
                {formatApplicationDate(activeInterview.scheduledStart)}
              </span>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "4px 10px",
                  borderRadius: 6,
                  background: "#f1f5f9",
                  color: "#334155",
                  fontSize: 13,
                  fontWeight: 500,
                }}
              >
                {activeInterview.mode === "ONLINE" ? (
                  <Video size={14} aria-hidden="true" />
                ) : (
                  <MapPin size={14} aria-hidden="true" />
                )}
                {activeInterview.mode === "ONLINE"
                  ? "Trực tuyến (Video)"
                  : `Trực tiếp${activeInterview.location ? ` · ${activeInterview.location}` : ""}`}
              </span>
            </div>
            {canJoinVideo ? (
              <Link
                className="btn btn-primary"
                href={`/recruiter/applications/${application.id}/interview/room?interviewId=${activeInterview.id}`}
              >
                Vào phòng Video
              </Link>
            ) : null}
          </div>

          {interviewFeedback ? (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 12,
                padding: 14,
                borderRadius: 10,
                background: "#f8fafc",
                border: "1px solid #e2e8f0",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                <strong style={{ fontSize: 14.5, color: interviewFeedback.conclusion === "PASS" ? "#15803d" : "#b91c1c" }}>
                  {feedbackConclusionLabel(interviewFeedback.conclusion)}
                </strong>
                <span
                  style={{
                    padding: "3px 10px",
                    borderRadius: 999,
                    background: "#ffffff",
                    border: "1px solid #e2e8f0",
                    fontSize: 13,
                    fontWeight: 700,
                    color: "#0f172a",
                  }}
                >
                  {interviewFeedback.overallScore}/10
                </span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 8 }}>
                <div style={{ padding: "8px 10px", borderRadius: 8, background: "#ffffff", border: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                  <span style={{ color: "#64748b" }}>Kỹ thuật</span>
                  <strong>{interviewFeedback.criteriaScores.technical}/10</strong>
                </div>
                <div style={{ padding: "8px 10px", borderRadius: 8, background: "#ffffff", border: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                  <span style={{ color: "#64748b" }}>Giao tiếp</span>
                  <strong>{interviewFeedback.criteriaScores.communication}/10</strong>
                </div>
                <div style={{ padding: "8px 10px", borderRadius: 8, background: "#ffffff", border: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                  <span style={{ color: "#64748b" }}>Thái độ</span>
                  <strong>{interviewFeedback.criteriaScores.attitude}/10</strong>
                </div>
                <div style={{ padding: "8px 10px", borderRadius: 8, background: "#ffffff", border: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                  <span style={{ color: "#64748b" }}>Văn hóa</span>
                  <strong>{interviewFeedback.criteriaScores.cultureFit}/10</strong>
                </div>
              </div>
              {interviewFeedback.comment ? (
                <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: "#334155", whiteSpace: "pre-wrap" }}>
                  <strong style={{ color: "#64748b", fontWeight: 600 }}>Nhận xét: </strong>
                  {interviewFeedback.comment}
                </p>
              ) : null}
            </div>
          ) : application.status === "INTERVIEW" ? (
            <InlineAlert variant="info">
              Chưa có kết quả — cần hoàn tất phỏng vấn và đánh giá Đạt trước khi gửi thư mời nhận việc.
            </InlineAlert>
          ) : null}
        </section>
      ) : null}

      <section className="card stack">
        <div className="section-head row-between" style={{ marginBottom: 0 }}>
          <div>
            <h2>Thông tin ứng tuyển</h2>
            <p className="help" style={{ margin: "4px 0 0" }}>
              {realCandidateName ? (
                <>
                  <strong>{realCandidateName}</strong> ·{" "}
                </>
              ) : null}
              Nộp lúc {formatApplicationDate(application.createdAt)}
            </p>
          </div>
          <div className="btn-group">
            {application.candidateId ? (
              <>
                <Link
                  className="btn"
                  href={`/recruiter/candidates/${encodeURIComponent(application.candidateId)}`}
                >
                  <UserRound size={15} aria-hidden="true" />
                  Hồ sơ ứng viên
                </Link>
                <StartChatButton
                  recipientId={application.candidateId}
                  name={realCandidateName || "ứng viên"}
                  label="Chat ngay"
                  variant="primary"
                />
              </>
            ) : null}
          </div>
        </div>
        {application.coverLetter ? (
          <div
            style={{
              padding: "12px 14px",
              borderRadius: 10,
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
            }}
          >
            <span style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#64748b", marginBottom: 4 }}>
              Thư ứng tuyển
            </span>
            <p style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 14, lineHeight: 1.6, color: "#1e293b" }}>
              {application.coverLetter}
            </p>
          </div>
        ) : null}
        <RecruiterCvAccess applicationId={application.id} />
        <RecruiterEvaluation applicationId={application.id} />
      </section>

      {application.offerId ? (
        <ApplicationOfferSummary
          offerId={application.offerId}
          applicationId={application.id}
        />
      ) : null}
    </main>
  );
}
