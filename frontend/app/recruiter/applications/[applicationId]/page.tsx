"use client";

import { applicationStatusLabel } from "@/lib/recruitmentLabels";

import { NavigationLink as Link } from "@/components/NavigationFeedback";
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
import { getApplicationDetail, type CandidateApplication } from "@/lib/person2Api";
import {
  feedbackConclusionLabel,
  getInterviewFeedback,
  interviewStatusLabel,
  listApplicationInterviews,
  type Interview,
  type InterviewFeedback,
} from "@/lib/interviewApi";
import { currentInterview } from "@/lib/interviewWorkflow";
import { ApiClientError, toUserMessage } from "@/lib/apiClient";
import { ApplicationNextStep, ApplicationProgress, ApplicationTimeline } from "@/components/ApplicationJourney";
import { ApplicationOfferSummary } from "@/components/ApplicationOfferSummary";

export default function RecruiterApplicationDetailPage({
  params,
}: {
  params: { applicationId: string };
}) {
  const [application, setApplication] = useState<CandidateApplication | null>(
    null
  );
  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [interviewFeedback, setInterviewFeedback] =
    useState<InterviewFeedback | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [interviewError, setInterviewError] = useState("");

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
        controller.signal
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
          (item) => item.status === "COMPLETED"
        );
        if (completed) {
          try {
            const fbRes = await getInterviewFeedback(
              completed.id,
              controller.signal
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

  return (
    <main className="stack">
      <PageHeader
        eyebrow={`CHI TIẾT HỒ SƠ${application.candidateName && application.candidateName !== "Ứng viên" ? ` · ${application.candidateName}` : ""}`}
        title={application.jobTitle}
        description="Theo dõi hồ sơ ứng viên trong suốt quá trình tuyển dụng."
        action={
          <div className="btn-group">
            {application.status === "INTERVIEW" && (
              <Link
                className="btn btn-primary"
                href={`/recruiter/applications/${application.id}/interview`}
              >
                {interviews.length > 0
                  ? "Xem lịch phỏng vấn"
                  : "Đặt lịch phỏng vấn"}
              </Link>
            )}
            {application.status === "INTERVIEW" &&
              interviewFeedback?.conclusion === "PASS" && (
                <Link
                  className="btn btn-primary"
                  href={`/recruiter/applications/${application.id}/offer`}
                >
                  Tạo thư mời nhận việc
                </Link>
              )}
            <Link className="btn" href={`/recruiter/jobs/${application.jobId}`}>
              Hồ sơ theo tin
            </Link>
          </div>
        }
      />

      <section className="panel">
        <div className="section-head"><h2>Tiến trình ứng tuyển</h2><StatusBadge>{applicationStatusLabel(application.status)}</StatusBadge></div>
        <ApplicationProgress status={application.status} timeline={application.timeline} />
        <ApplicationNextStep status={application.status} viewer="RECRUITER" applicationId={application.id} offerId={application.offerId} />
        <Link className="btn" href="/recruiter/applications">Về danh sách và xử lý hồ sơ</Link>
      </section>
      {interviewError ? <ErrorState message={`Chưa tải được lịch phỏng vấn: ${interviewError}`} onRetry={() => setReload((value) => value + 1)} /> : null}

      {interviews.length > 0 && (
        <section className="card stack">
          <div className="section-head">
            <h2>Lịch phỏng vấn</h2>
            <Link
              className="btn btn-secondary"
              href={`/recruiter/applications/${application.id}/interview`}
            >
              Xem lịch phỏng vấn
            </Link>
          </div>
          {[currentInterview(interviews)].filter((iv): iv is Interview => !!iv).map((iv) => (
            <div
              key={iv.id}
              className="section-head"
              style={{
                paddingTop: 8,
                borderTop: "1px solid var(--border, #e2e8f0)",
              }}
            >
              <div>
                <strong>Buổi phỏng vấn</strong> ·{" "}
                {new Date(iv.scheduledStart).toLocaleString("vi-VN", {
                  timeZone: "Asia/Ho_Chi_Minh",
                })}{" "}
                (GMT+7) ·{" "}
                {iv.mode === "ONLINE"
                  ? "Trực tuyến (Video)"
                  : `Trực tiếp (${iv.location ?? ""})`}
                {interviewFeedback ? (
                  <p className="help" style={{ marginTop: 4 }}>
                    Kết quả: <strong>{feedbackConclusionLabel(interviewFeedback.conclusion)}</strong> ({interviewFeedback.overallScore}/10)
                  </p>
                ) : application.status === "INTERVIEW" ? (
                  <p className="help" style={{ marginTop: 4 }}>
                    Chưa có kết quả — cần hoàn tất phỏng vấn và đánh giá Đạt trước khi gửi thư mời nhận việc.
                  </p>
                ) : null}
              </div>
              <div className="btn-group">
                <StatusBadge
                  tone={
                    iv.status === "COMPLETED" || iv.status === "CONFIRMED"
                      ? "success"
                      : iv.status === "CANCELLED" || iv.status === "NO_SHOW"
                      ? "warning"
                      : "info"
                  }
                >
                  {interviewStatusLabel(iv.status)}
                </StatusBadge>
                {iv.mode === "ONLINE" &&
                  ["SCHEDULED", "CONFIRMED", "IN_PROGRESS"].includes(
                    iv.status
                  ) && (
                    <Link
                      className="btn btn-primary"
                      href={`/recruiter/applications/${application.id}/interview/room?interviewId=${iv.id}`}
                    >
                      Vào phòng Video
                    </Link>
                  )}
              </div>
            </div>
          ))}
        </section>
      )}

      <section className="card stack">
        <div className="section-head row-between">
          <div>
            <h2>Thông tin ứng tuyển</h2>
            <p className="help">Ứng viên: <strong>{application.candidateName || "Ứng viên"}</strong></p>
          </div>
          <div className="btn-group">
            {application.candidateId ? (
              <>
                <Link
                  className="btn"
                  href={`/recruiter/candidates/${encodeURIComponent(application.candidateId)}`}
                >
                  Xem hồ sơ ứng viên
                </Link>
                <StartChatButton
                  recipientId={application.candidateId}
                  name={application.candidateName || "ứng viên"}
                  label="Chat ngay"
                  variant="primary"
                />
              </>
            ) : null}
          </div>
        </div>
        <p>
          Nộp ngày{" "}
          {new Date(application.createdAt).toLocaleString("vi-VN", {
            timeZone: "Asia/Ho_Chi_Minh",
          })}
        </p>
        {application.coverLetter && (
          <p style={{ whiteSpace: "pre-wrap" }}>{application.coverLetter}</p>
        )}
        <RecruiterCvAccess applicationId={application.id} />
        <RecruiterEvaluation applicationId={application.id} />
      </section>
      <ApplicationTimeline entries={application.timeline} />
      {application.offerId ? <ApplicationOfferSummary offerId={application.offerId} applicationId={application.id} /> : null}
    </main>
  );
}
