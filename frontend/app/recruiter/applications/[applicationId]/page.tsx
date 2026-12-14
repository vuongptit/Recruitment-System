"use client";

import { applicationStatusLabel } from "@/lib/recruitmentLabels";
import {
  applicationGuidance,
  formatApplicationDate,
  isApplicationTerminal,
  terminalTimelineEntry,
} from "@/lib/applicationStateMachine";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { RefreshButton } from "@/components/RefreshButton";
import { ErrorMessage } from "@/components/ErrorMessage";
import { InlineAlert } from "@/components/InlineAlert";
import { useFeedbackToast } from "@/components/FeedbackToastProvider";
import { Form } from "@/components/Form";
import { Select } from "@/components/Select";
import {
  CalendarDays,
  ClipboardCheck,
  Clock3,
  FileUser,
  MapPin,
  Pencil,
  Users,
  Video,
  XCircle,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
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
  interviewScheduleError,
  interviewStatusLabel,
  listApplicationInterviews,
  submitInterviewFeedback,
  type FeedbackConclusion,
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
import {
  openCandidateProfile,
  openCandidateProfileById,
  type RecruiterCandidateProfile,
} from "@/lib/person1Api";
import { ChatIdentityAvatar } from "@/components/ChatIdentityAvatar";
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
  const [candidateProfile, setCandidateProfile] =
    useState<RecruiterCandidateProfile | null>(null);
  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [interviewFeedback, setInterviewFeedback] =
    useState<InterviewFeedback | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [interviewError, setInterviewError] = useState("");
  const [stagePending, setStagePending] = useState(false);
  const [stageError, setStageError] = useState("");
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectError, setRejectError] = useState("");
  const [rejectPending, setRejectPending] = useState(false);

  // Inline interview evaluation state inside "Kết quả phỏng vấn"
  const [evalOpen, setEvalOpen] = useState(false);
  const [evalTechnical, setEvalTechnical] = useState(8);
  const [evalCommunication, setEvalCommunication] = useState(8);
  const [evalAttitude, setEvalAttitude] = useState(8);
  const [evalCultureFit, setEvalCultureFit] = useState(8);
  const [evalConclusion, setEvalConclusion] =
    useState<Extract<FeedbackConclusion, "PASS" | "FAIL">>("PASS");
  const [evalComment, setEvalComment] = useState("");
  const [evalPending, setEvalPending] = useState(false);
  const [evalError, setEvalError] = useState("");
  const toast = useFeedbackToast();

  const rejectSectionRef = useRef<HTMLDivElement>(null);
  const evaluationSectionRef = useRef<HTMLElement>(null);
  const autoOpenedEvalRef = useRef(false);
  const profileViewRef = useRef<{ applicationId: string; id: string } | null>(
    null,
  );

  useEffect(() => {
    const controller = new AbortController();
    if (profileViewRef.current?.applicationId !== params.applicationId) {
      profileViewRef.current = {
        applicationId: params.applicationId,
        id: crypto.randomUUID(),
      };
    }
    const viewId = profileViewRef.current.id;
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
      openCandidateProfile(params.applicationId, viewId, controller.signal).catch(
        () => null,
      ),
    ])
      .then(async ([appRes, ivRes, profileRes]) => {
        if (controller.signal.aborted) return;
        setApplication(appRes.data);
        setInterviews(ivRes.data.items);
        if (profileRes?.data) {
          setCandidateProfile(profileRes.data);
        } else if (appRes.data.candidateId) {
          openCandidateProfileById(
            appRes.data.candidateId,
            viewId,
            controller.signal,
          )
            .then((fallbackRes) => {
              if (!controller.signal.aborted) {
                setCandidateProfile(fallbackRes.data);
              }
            })
            .catch(() => {
              if (!controller.signal.aborted) setCandidateProfile(null);
            });
        } else {
          setCandidateProfile(null);
        }
        const current = currentInterview(ivRes.data.items);
        const completed =
          (current?.status === "COMPLETED" ? current : null) ??
          ivRes.data.items.find((item) => item.status === "COMPLETED");
        if (completed) {
          try {
            const fbRes = await getInterviewFeedback(
              completed.id,
              controller.signal,
            );
            if (!controller.signal.aborted) {
              setInterviewFeedback(fbRes.data);
              setEvalTechnical(fbRes.data.criteriaScores.technical);
              setEvalCommunication(fbRes.data.criteriaScores.communication);
              setEvalAttitude(fbRes.data.criteriaScores.attitude);
              setEvalCultureFit(fbRes.data.criteriaScores.cultureFit);
              setEvalComment(fbRes.data.comment);
              if (
                fbRes.data.conclusion === "PASS" ||
                fbRes.data.conclusion === "FAIL"
              ) {
                setEvalConclusion(fbRes.data.conclusion);
              }
            }
          } catch (fbErr) {
            if (
              !controller.signal.aborted &&
              !(
                fbErr instanceof ApiClientError &&
                fbErr.code === "REQUEST_CANCELLED"
              )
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

  // Support deep-link ?evaluate=1 from list cards: auto-open and scroll to inline evaluation
  useEffect(() => {
    if (loading || autoOpenedEvalRef.current || !application) return;
    if (typeof window === "undefined") return;
    const shouldEvaluate =
      new URLSearchParams(window.location.search).get("evaluate") === "1";
    if (!shouldEvaluate) return;
    const current = currentInterview(interviews);
    if (
      application.status === "INTERVIEW" &&
      current &&
      current.status !== "CANCELLED" &&
      current.status !== "NO_SHOW" &&
      interviewActions(current).feedback
    ) {
      autoOpenedEvalRef.current = true;
      setEvalOpen(true);
      setEvalError("");
      requestAnimationFrame(() => {
        evaluationSectionRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      });
    }
  }, [loading, application, interviews]);

  function openRejectPanel() {
    setRejectOpen((open) => {
      const next = !open;
      if (next) {
        requestAnimationFrame(() => {
          rejectSectionRef.current?.scrollIntoView({
            behavior: "smooth",
            block: "nearest",
          });
        });
      }
      return next;
    });
    setRejectError("");
  }

  async function handleAdvanceStatus(nextStatus: "REVIEWING" | "INTERVIEW") {
    if (!application || stagePending) return;
    if (application.version === null) {
      setStageError("Thiếu phiên bản hồ sơ. Hãy tải lại trang trước khi cập nhật.");
      return;
    }
    setStagePending(true);
    setStageError("");
    try {
      await changeApplicationStatus(application.id, {
        status: nextStatus,
        applicationVersion: application.version,
      });
      toast({
        message: `Đã chuyển hồ sơ sang ${applicationStatusLabel(nextStatus)}.`,
        tone: "success",
      });
      setReload((v) => v + 1);
    } catch (reason: unknown) {
      setStageError(toUserMessage(reason));
    } finally {
      setStagePending(false);
    }
  }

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
      toast({ message: "Đã từ chối hồ sơ ứng tuyển.", tone: "success" });
      setReload((v) => v + 1);
    } catch (reason: unknown) {
      setRejectError(toUserMessage(reason));
    } finally {
      setRejectPending(false);
    }
  }

  function openEvaluationForm() {
    if (interviewFeedback) {
      setEvalTechnical(interviewFeedback.criteriaScores.technical);
      setEvalCommunication(interviewFeedback.criteriaScores.communication);
      setEvalAttitude(interviewFeedback.criteriaScores.attitude);
      setEvalCultureFit(interviewFeedback.criteriaScores.cultureFit);
      setEvalComment(interviewFeedback.comment);
      if (
        interviewFeedback.conclusion === "PASS" ||
        interviewFeedback.conclusion === "FAIL"
      ) {
        setEvalConclusion(interviewFeedback.conclusion);
      }
    }
    setEvalError("");

    setEvalOpen(true);
  }

  async function handleEvaluationSubmit(event: FormEvent) {
    event.preventDefault();
    const current = currentInterview(interviews);
    if (!current || evalPending) return;
    const comment = evalComment.trim();
    if (!comment || comment.length > 4000) {
      setEvalError("Vui lòng nhập nhận xét buổi phỏng vấn (1–4.000 ký tự).");
      return;
    }
    const scores = [
      evalTechnical,
      evalCommunication,
      evalAttitude,
      evalCultureFit,
    ];
    if (scores.some((score) => !Number.isInteger(score) || score < 1 || score > 10)) {
      setEvalError("Các điểm tiêu chí phải là số nguyên từ 1 đến 10.");
      return;
    }
    const overallScore = Number(
      (
        (evalTechnical + evalCommunication + evalAttitude + evalCultureFit) /
        4
      ).toFixed(2),
    );
    setEvalPending(true);
    setEvalError("");
    try {
      const response = await submitInterviewFeedback(current.id, {
        criteriaScores: {
          technical: evalTechnical,
          communication: evalCommunication,
          attitude: evalAttitude,
          cultureFit: evalCultureFit,
        },
        overallScore,
        comment,
        conclusion: evalConclusion,
      });
      setInterviewFeedback(response.data);
      setEvalOpen(false);
      toast({
        message:
          evalConclusion === "PASS"
            ? "Đã lưu kết quả Đạt. Bạn có thể soạn và gửi thư mời nhận việc."
            : "Đã lưu kết quả Chưa phù hợp.",
        tone: "success",
      });
      setReload((v) => v + 1);
    } catch (reason: unknown) {
      setEvalError(interviewScheduleError(reason));
    } finally {
      setEvalPending(false);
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

  const profileFullName = candidateProfile?.fullName?.trim() || null;
  const appCandidateName =
    application.candidateName && application.candidateName.trim() !== "Ứng viên"
      ? application.candidateName.trim()
      : null;
  const realCandidateName = profileFullName || appCandidateName;
  const activeInterview = currentInterview(interviews);
  const interviewPhase =
    application.status === "INTERVIEW"
      ? resolveInterviewStagePhase(activeInterview, interviewFeedback)
      : null;
  const canReject = !isApplicationTerminal(application.status);
  const canJoinVideo = Boolean(
    application.status === "INTERVIEW" &&
      activeInterview &&
      interviewActions(activeInterview).join,
  );
  const canEvaluateInterview = Boolean(
    application.status === "INTERVIEW" &&
      activeInterview &&
      activeInterview.status !== "CANCELLED" &&
      activeInterview.status !== "NO_SHOW" &&
      interviewActions(activeInterview).feedback,
  );
  const terminalEntry = terminalTimelineEntry(
    application.status,
    application.timeline,
  );

  // Stage CTA rendered directly inside the Progress card guidance strip
  const stageAction =
    application.status === "APPLIED" ? (
      <button
        type="button"
        className="btn btn-primary"
        disabled={stagePending}
        aria-busy={stagePending}
        onClick={() => void handleAdvanceStatus("REVIEWING")}
      >
        {stagePending ? "Đang cập nhật…" : "Bắt đầu xem xét"}
      </button>
    ) : application.status === "REVIEWING" ? (
      <button
        type="button"
        className="btn btn-primary"
        disabled={stagePending}
        aria-busy={stagePending}
        onClick={() => void handleAdvanceStatus("INTERVIEW")}
      >
        {stagePending ? "Đang cập nhật…" : "Chuyển phỏng vấn"}
      </button>
    ) : application.status === "INTERVIEW" ? (
      interviewPhase === "PASSED" ? (
        <Link
          className="btn btn-primary"
          href={`/recruiter/applications/${application.id}/offer`}
        >
          Soạn thư mời nhận việc
        </Link>
      ) : interviewPhase === "NEEDS_SCHEDULE" ? (
        <Link
          className="btn btn-primary"
          href={`/recruiter/applications/${application.id}/interview`}
        >
          <CalendarDays size={15} aria-hidden="true" />
          Đặt lịch phỏng vấn
        </Link>
      ) : interviewPhase === "ACTIVE" ? (
        <Link
          className="btn btn-primary"
          href={`/recruiter/applications/${application.id}/interview`}
        >
          <CalendarDays size={15} aria-hidden="true" />
          Quản lý lịch phỏng vấn
        </Link>
      ) : null
    ) : application.offerId ? (
      <Link
        className="btn btn-primary"
        href={`/recruiter/applications/${application.id}/offer`}
      >
        Xem thư mời nhận việc
      </Link>
    ) : null;

  return (
    <main className="stack">
      <PageHeader
        eyebrow={`CHI TIẾT HỒ SƠ${realCandidateName ? ` · ${realCandidateName}` : ""}`}
        title={application.jobTitle}
        description="Theo dõi hồ sơ ứng viên trong suốt quá trình tuyển dụng."
        action={
          <div className="btn-group">
            <Link
              className="btn icon-circle-btn"
              href={`/recruiter/jobs/${application.jobId}`}
              aria-label="Hồ sơ theo tin"
              title="Hồ sơ theo tin"
            >
              <Users size={16} aria-hidden="true" />
            </Link>
            <RefreshButton
              loading={loading}
              onClick={() => setReload((v) => v + 1)}
            />
            {canReject ? (
              <button
                type="button"
                className="btn icon-circle-btn icon-circle-danger"
                aria-label="Từ chối hồ sơ"
                title="Từ chối hồ sơ"
                aria-expanded={rejectOpen}
                onClick={openRejectPanel}
              >
                <XCircle size={16} aria-hidden="true" />
              </button>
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
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 12,
            padding: "12px 16px",
            borderRadius: 10,
            background:
              application.status === "REJECTED" || interviewPhase === "FAILED"
                ? "#fef2f2"
                : interviewPhase === "NO_SHOW"
                  ? "#fffbeb"
                  : application.status === "HIRED" ||
                      interviewPhase === "PASSED" ||
                      interviewPhase === "COMPLETED_PENDING"
                    ? "#ecfdf5"
                    : "#f1f5f9",
            border: 0,
            color:
              application.status === "REJECTED" || interviewPhase === "FAILED"
                ? "#991b1b"
                : interviewPhase === "NO_SHOW"
                  ? "#92400e"
                  : application.status === "HIRED" ||
                      interviewPhase === "PASSED" ||
                      interviewPhase === "COMPLETED_PENDING"
                    ? "#065f46"
                    : "#1e293b",
            fontSize: 13.5,
            fontWeight: 500,
            lineHeight: 1.5,
          }}
        >
          <div style={{ flex: "1 1 260px", minWidth: 0 }}>
            <p style={{ margin: 0 }}>
              {interviewPhase
                ? recruiterInterviewStageGuidance(interviewPhase)
                : applicationGuidance(application.status, "RECRUITER")}
            </p>
            {terminalEntry ? (
              <p
                style={{
                  margin: "6px 0 0",
                  fontSize: 13,
                  fontWeight: 400,
                  color: "#475569",
                }}
              >
                Cập nhật lúc {formatApplicationDate(terminalEntry.changedAt)}
                {terminalEntry.note ? ` · Lý do: ${terminalEntry.note}` : ""}
              </p>
            ) : null}
          </div>
          {stageAction ? <div className="btn-group">{stageAction}</div> : null}
        </div>
        <ErrorMessage kind="form">{stageError || null}</ErrorMessage>
        {rejectOpen && canReject ? (
          <div
            ref={rejectSectionRef}
            style={{
              padding: 16,
              borderRadius: 10,
              background: "#fef2f2",
              border: "1px solid #fecaca",
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <label
              className="label"
              htmlFor="detail-reject-reason"
              style={{ margin: 0, color: "#991b1b" }}
            >
              Lý do từ chối hồ sơ
            </label>
            <textarea
              id="detail-reject-reason"
              className="textarea resize-none"
              rows={3}
              maxLength={2000}
              disabled={rejectPending}
              placeholder="Ghi rõ lý do phản hồi cho ứng viên..."
              value={rejectReason}
              onChange={(event) => {
                setRejectReason(event.target.value);
                if (rejectError) setRejectError("");
              }}
            />
            <ErrorMessage kind="form">{rejectError || null}</ErrorMessage>
            <div className="btn-group" style={{ justifyContent: "flex-end" }}>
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
              <button
                type="button"
                className="btn btn-danger"
                disabled={rejectPending}
                onClick={() => void handleRejectSubmit()}
              >
                {rejectPending ? "Đang cập nhật…" : "Xác nhận từ chối"}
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
        <section
          id="interview-evaluation"
          ref={evaluationSectionRef}
          className="card stack"
        >
          <div className="section-head" style={{ marginBottom: 0 }}>
            <h2>
              {activeInterview.status === "COMPLETED"
                ? "Kết quả phỏng vấn"
                : "Lịch phỏng vấn"}
            </h2>
            {(() => {
              const appClosed =
                application.status === "REJECTED" ||
                application.status === "WITHDRAWN";
              const isStaleInProgress =
                appClosed && activeInterview.status === "IN_PROGRESS";
              const isStaleUnstarted =
                appClosed &&
                ["SCHEDULED", "CONFIRMED", "RESCHEDULE_REQUESTED"].includes(
                  activeInterview.status,
                );
              const badgeLabel = isStaleInProgress
                ? "Đã kết thúc"
                : isStaleUnstarted
                  ? "Đã hủy"
                  : interviewStatusLabel(activeInterview.status);
              const badgeGroup =
                isStaleInProgress || isStaleUnstarted
                  ? "neutral"
                  : activeInterview.status === "COMPLETED" ||
                      activeInterview.status === "CONFIRMED"
                    ? "success"
                    : activeInterview.status === "CANCELLED" ||
                        activeInterview.status === "NO_SHOW"
                      ? "processing"
                      : "intake";
              return (
                <StatusBadge group={badgeGroup}>{badgeLabel}</StatusBadge>
              );
            })()}
          </div>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "5px 11px",
                  borderRadius: 8,
                  background: "#eef2f6",
                  color: "#1e293b",
                  fontSize: 13,
                  fontWeight: 600,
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
                  padding: "5px 11px",
                  borderRadius: 8,
                  background: "#eef2f6",
                  color: "#1e293b",
                  fontSize: 13,
                  fontWeight: 600,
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

            <div className="btn-group">
              {canJoinVideo ? (
                <Link
                  className="btn btn-primary"
                  href={`/recruiter/applications/${application.id}/interview/room?interviewId=${activeInterview.id}`}
                >
                  Vào phòng Video
                </Link>
              ) : null}
              {canEvaluateInterview && !evalOpen ? (
                interviewFeedback ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={openEvaluationForm}
                  >
                    <Pencil size={14} aria-hidden="true" />
                    Cập nhật đánh giá
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={openEvaluationForm}
                  >
                    <ClipboardCheck size={15} aria-hidden="true" />
                    Đánh giá phỏng vấn
                  </button>
                )
              ) : null}
            </div>
          </div>



          {evalOpen && canEvaluateInterview ? (
            <div
              style={{
                padding: 18,
                borderRadius: 12,
                background: "#f8fafc",
                border: "1px solid #cbd5e1",
              }}
            >
              <Form className="form-stack" onSubmit={handleEvaluationSubmit}>
                <p
                  style={{
                    margin: 0,
                    fontSize: 13.5,
                    color: "#334155",
                    lineHeight: 1.5,
                  }}
                >
                  Chấm điểm theo 4 tiêu chí (1–10) và chọn kết luận buổi phỏng
                  vấn. Chỉ ứng viên có kết luận <strong>Đạt</strong> mới đủ
                  điều kiện gửi thư mời nhận việc.
                </p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns:
                      "repeat(auto-fit, minmax(150px, 1fr))",
                    gap: 12,
                  }}
                >
                  <label className="field">
                    Kỹ thuật (1–10)
                    <input
                      className="input"
                      type="number"
                      min={1}
                      max={10}
                      required
                      disabled={evalPending}
                      value={evalTechnical}
                      onChange={(e) => {
                        setEvalTechnical(Number(e.target.value));
                        if (evalError) setEvalError("");
                      }}
                    />
                  </label>
                  <label className="field">
                    Giao tiếp (1–10)
                    <input
                      className="input"
                      type="number"
                      min={1}
                      max={10}
                      required
                      disabled={evalPending}
                      value={evalCommunication}
                      onChange={(e) => {
                        setEvalCommunication(Number(e.target.value));
                        if (evalError) setEvalError("");
                      }}
                    />
                  </label>
                  <label className="field">
                    Thái độ (1–10)
                    <input
                      className="input"
                      type="number"
                      min={1}
                      max={10}
                      required
                      disabled={evalPending}
                      value={evalAttitude}
                      onChange={(e) => {
                        setEvalAttitude(Number(e.target.value));
                        if (evalError) setEvalError("");
                      }}
                    />
                  </label>
                  <label className="field">
                    Phù hợp văn hóa (1–10)
                    <input
                      className="input"
                      type="number"
                      min={1}
                      max={10}
                      required
                      disabled={evalPending}
                      value={evalCultureFit}
                      onChange={(e) => {
                        setEvalCultureFit(Number(e.target.value));
                        if (evalError) setEvalError("");
                      }}
                    />
                  </label>
                </div>
                <label className="field">
                  Kết luận phỏng vấn
                  <Select
                    className="select"
                    value={evalConclusion}
                    disabled={evalPending}
                    onChange={(e) =>
                      setEvalConclusion(e.target.value as "PASS" | "FAIL")
                    }
                  >
                    <option value="PASS">
                      Đạt — Cho phép gửi thư mời nhận việc
                    </option>
                    <option value="FAIL">
                      Chưa phù hợp — Không đạt vòng phỏng vấn
                    </option>
                  </Select>
                </label>
                <label className="field">
                  Nhận xét chi tiết
                  <textarea
                    className="textarea resize-none"
                    rows={3}
                    required
                    maxLength={4000}
                    disabled={evalPending}
                    placeholder="Ghi nhận năng lực chuyên môn, khả năng phối hợp và kết luận sau phỏng vấn..."
                    value={evalComment}
                    onChange={(e) => {
                      setEvalComment(e.target.value);
                      if (evalError) setEvalError("");
                    }}
                  />
                </label>
                <ErrorMessage kind="form">{evalError || null}</ErrorMessage>
                <div
                  className="btn-group"
                  style={{ justifyContent: "flex-end" }}
                >
                  <button
                    className="btn"
                    type="button"
                    disabled={evalPending}
                    onClick={() => {
                      setEvalOpen(false);
                      setEvalError("");
                    }}
                  >
                    Hủy
                  </button>
                  <button
                    className="btn btn-primary"
                    type="submit"
                    disabled={evalPending}
                  >
                    {evalPending ? "Đang lưu…" : "Lưu kết quả phỏng vấn"}
                  </button>
                </div>
              </Form>
            </div>
          ) : interviewFeedback ? (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 12,
                padding: 16,
                borderRadius: 12,
                background:
                  interviewFeedback.conclusion === "PASS"
                    ? "#ecfdf5"
                    : "#fef2f2",
                border: 0,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <strong
                  style={{
                    fontSize: 15,
                    color:
                      interviewFeedback.conclusion === "PASS"
                        ? "#065f46"
                        : "#991b1b",
                  }}
                >
                  {feedbackConclusionLabel(interviewFeedback.conclusion)}
                </strong>
                <span
                  style={{
                    padding: "4px 12px",
                    borderRadius: 999,
                    background: "#ffffff",
                    border: 0,
                    boxShadow: "0 1px 2px rgba(15, 23, 42, 0.06)",
                    fontSize: 13.5,
                    fontWeight: 700,
                    color: "#0f172a",
                  }}
                >
                  {interviewFeedback.overallScore}/10
                </span>
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
                  gap: 8,
                }}
              >
                <div
                  style={{
                    padding: "9px 12px",
                    borderRadius: 8,
                    background: "#ffffff",
                    border: 0,
                    boxShadow: "0 1px 2px rgba(15, 23, 42, 0.05)",
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: 13,
                  }}
                >
                  <span style={{ color: "#475569" }}>Kỹ thuật</span>
                  <strong style={{ color: "#0f172a" }}>
                    {interviewFeedback.criteriaScores.technical}/10
                  </strong>
                </div>
                <div
                  style={{
                    padding: "9px 12px",
                    borderRadius: 8,
                    background: "#ffffff",
                    border: 0,
                    boxShadow: "0 1px 2px rgba(15, 23, 42, 0.05)",
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: 13,
                  }}
                >
                  <span style={{ color: "#475569" }}>Giao tiếp</span>
                  <strong style={{ color: "#0f172a" }}>
                    {interviewFeedback.criteriaScores.communication}/10
                  </strong>
                </div>
                <div
                  style={{
                    padding: "9px 12px",
                    borderRadius: 8,
                    background: "#ffffff",
                    border: 0,
                    boxShadow: "0 1px 2px rgba(15, 23, 42, 0.05)",
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: 13,
                  }}
                >
                  <span style={{ color: "#475569" }}>Thái độ</span>
                  <strong style={{ color: "#0f172a" }}>
                    {interviewFeedback.criteriaScores.attitude}/10
                  </strong>
                </div>
                <div
                  style={{
                    padding: "9px 12px",
                    borderRadius: 8,
                    background: "#ffffff",
                    border: 0,
                    boxShadow: "0 1px 2px rgba(15, 23, 42, 0.05)",
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: 13,
                  }}
                >
                  <span style={{ color: "#475569" }}>Văn hóa</span>
                  <strong style={{ color: "#0f172a" }}>
                    {interviewFeedback.criteriaScores.cultureFit}/10
                  </strong>
                </div>
              </div>
              {interviewFeedback.comment ? (
                <p
                  style={{
                    margin: 0,
                    fontSize: 13.5,
                    lineHeight: 1.55,
                    color: "#1e293b",
                    whiteSpace: "pre-wrap",
                  }}
                >
                  <strong style={{ color: "#475569", fontWeight: 600 }}>
                    Nhận xét:{" "}
                  </strong>
                  {interviewFeedback.comment}
                </p>
              ) : null}
            </div>
          ) : application.status === "INTERVIEW" &&
            interviewPhase !== "NO_SHOW" ? (
            <InlineAlert variant="info">
              {canEvaluateInterview
                ? "Chưa có kết quả — bấm “Đánh giá phỏng vấn” để chấm điểm và cập nhật kết quả."
                : "Chưa có kết quả — cần hoàn tất phỏng vấn và đánh giá Đạt trước khi gửi thư mời nhận việc."}
            </InlineAlert>
          ) : null}
        </section>
      ) : null}

      <section className="card stack">
        <div className="section-head row-between" style={{ marginBottom: 0 }}>
          <h2>Thông tin ứng tuyển</h2>
          <div className="btn-group">
            {application.candidateId ? (
              <>
                <Link
                  className="btn"
                  href={`/recruiter/candidates/${encodeURIComponent(application.candidateId)}`}
                >
                  <FileUser size={15} aria-hidden="true" />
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
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            padding: "12px 14px",
            borderRadius: 12,
            background: "#f1f5f9",
          }}
        >
          <ChatIdentityAvatar
            identity={{
              kind: "CANDIDATE",
              name: realCandidateName || "Ứng viên",
              description: candidateProfile?.headline || "Ứng viên",
              imageUrl: candidateProfile?.avatarUrl ?? null,
            }}
            size={48}
          />
          <div style={{ minWidth: 0, flex: 1 }}>
            {application.candidateId ? (
              <Link
                href={`/recruiter/candidates/${encodeURIComponent(application.candidateId)}`}
                style={{
                  display: "inline-block",
                  fontSize: 15.5,
                  fontWeight: 700,
                  color: "#0f172a",
                  textDecoration: "none",
                }}
              >
                {realCandidateName || "Ứng viên"}
              </Link>
            ) : (
              <strong style={{ display: "block", fontSize: 15.5, color: "#0f172a" }}>
                {realCandidateName || "Ứng viên"}
              </strong>
            )}
            {candidateProfile?.headline ? (
              <p
                style={{
                  margin: "2px 0 0",
                  fontSize: 13.5,
                  color: "#334155",
                  overflowWrap: "anywhere",
                }}
              >
                {candidateProfile.headline}
              </p>
            ) : null}
            <p style={{ margin: "3px 0 0", fontSize: 12.5, color: "#64748b" }}>
              Nộp lúc {formatApplicationDate(application.createdAt)}
            </p>
          </div>
        </div>
        {application.coverLetter ? (
          <div
            style={{
              padding: "12px 14px",
              borderRadius: 10,
              background: "#f1f5f9",
              border: 0,
            }}
          >
            <span
              style={{
                display: "block",
                fontSize: 12,
                fontWeight: 600,
                color: "#475569",
                marginBottom: 4,
              }}
            >
              Thư ứng tuyển
            </span>
            <p
              style={{
                margin: 0,
                whiteSpace: "pre-wrap",
                fontSize: 14,
                lineHeight: 1.6,
                color: "#0f172a",
              }}
            >
              {application.coverLetter}
            </p>
          </div>
        ) : null}
        <RecruiterEvaluation
          applicationId={application.id}
          leadingActions={<RecruiterCvAccess applicationId={application.id} />}
        />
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
