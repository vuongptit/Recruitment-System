import { NavigationLink as Link } from "@/components/NavigationFeedback";
import {
  Check,
  Circle,
  ArrowRight,
  CalendarDays,
  Mail,
  Clock,
  Eye,
  Sparkles,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import type { ApplicationStatus } from "@/lib/demoData";
import {
  applicationGuidance,
  applicationProgress,
  formatApplicationDate,
  type ApplicationTimelineEntry,
  type PipelineViewer,
} from "@/lib/applicationStateMachine";
import { applicationStatusLabel } from "@/lib/recruitmentLabels";
import styles from "./ApplicationJourney.module.css";
import { InlineAlert } from "@/components/InlineAlert";

export function ApplicationProgress({
  status,
  timeline,
  submittedAt,
  compact = false,
}: {
  status: ApplicationStatus;
  timeline?: readonly ApplicationTimelineEntry[];
  submittedAt?: string | null;
  compact?: boolean;
}) {
  return (
    <ol
      className={`${styles.steps} ${compact ? styles.compact : ""}`}
      aria-label="Tiến trình ứng tuyển"
    >
      {applicationProgress(status, timeline, submittedAt).map((step, index, allSteps) => {
        const nextStep = allSteps[index + 1];
        const lineActive =
          step.state === "passed" ||
          (step.state === "recorded" && Boolean(nextStep) && nextStep.state !== "upcoming");
        return (
          <li
            key={step.status}
            className={`${styles[step.state]} ${lineActive ? styles.lineActive : ""}`}
            aria-current={step.state === "current" ? "step" : undefined}
          >
            <span className={styles.marker} aria-hidden="true">
              {step.state === "passed" ||
              step.state === "recorded" ||
              (step.status === "HIRED" && step.state === "current") ? (
                <Check size={14} />
              ) : (
                index + 1
              )}
            </span>
            <span>
              {applicationStatusLabel(step.status)}
              <small>
                {step.changedAt ? (
                  <time dateTime={step.changedAt}>
                    {formatApplicationDate(step.changedAt)}
                  </time>
                ) : step.state === "current" ? (
                  "Hiện tại"
                ) : (
                  ""
                )}
              </small>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function StatusNextIcon({ status }: { status: ApplicationStatus }) {
  if (status === "HIRED") return <CheckCircle2 size={20} aria-hidden="true" />;
  if (status === "REJECTED" || status === "WITHDRAWN")
    return <AlertCircle size={20} aria-hidden="true" />;
  if (status === "INTERVIEW")
    return <CalendarDays size={20} aria-hidden="true" />;
  if (status === "OFFER") return <Sparkles size={20} aria-hidden="true" />;
  if (status === "REVIEWING") return <Eye size={20} aria-hidden="true" />;
  return <Clock size={20} aria-hidden="true" />;
}

export function ApplicationNextStep({
  status,
  viewer,
  applicationId,
  offerId,
  guidanceOverride,
  hideInterviewAction = false,
  note,
  noteTimestamp,
}: {
  status: ApplicationStatus;
  viewer: PipelineViewer;
  applicationId: string;
  offerId?: string | null;
  guidanceOverride?: string | null;
  hideInterviewAction?: boolean;
  note?: string | null;
  noteTimestamp?: string | null;
}) {
  const portal = viewer === "CANDIDATE" ? "/candidate" : "/recruiter";
  const isFinal =
    status === "REJECTED" || status === "WITHDRAWN" || status === "HIRED";
  const stepLabel = isFinal ? "Kết quả xét tuyển" : "Bước tiếp theo";
  const modifierClass =
    status === "REJECTED"
      ? styles.next_rejected
      : status === "WITHDRAWN"
      ? styles.next_withdrawn
      : status === "INTERVIEW"
      ? styles.next_interview
      : status === "OFFER" || status === "HIRED"
      ? styles.next_success
      : "";

  return (
    <div className={`${styles.next} ${modifierClass || ""}`}>
      <div className={styles.nextIconBox}>
        <StatusNextIcon status={status} />
      </div>
      <div className={styles.nextContent}>
        <div className={styles.nextHeading}>
          <strong>{stepLabel}</strong>
          {noteTimestamp ? (
            <time className={styles.nextTimestamp} dateTime={noteTimestamp}>
              {formatApplicationDate(noteTimestamp)}
            </time>
          ) : null}
        </div>
        <p>{guidanceOverride ?? applicationGuidance(status, viewer)}</p>
        {note ? <p className={styles.nextNote}>Lý do: {note}</p> : null}
      </div>
      {status === "INTERVIEW" && !hideInterviewAction ? (
        <Link
          className="btn btn-primary"
          href={
            viewer === "CANDIDATE"
              ? "/candidate/interviews"
              : `${portal}/applications/${applicationId}/interview`
          }
        >
          <CalendarDays size={16} /> Xem lịch phỏng vấn
        </Link>
      ) : null}
      {offerId ? (
        <Link
          className="btn btn-primary"
          href={
            viewer === "CANDIDATE"
              ? `${portal}/offers/${offerId}`
              : `${portal}/applications/${applicationId}/offer`
          }
        >
          <Mail size={16} />{" "}
          {viewer === "CANDIDATE" && status === "OFFER"
            ? "Phản hồi thư mời"
            : "Xem thư mời"}
        </Link>
      ) : status === "OFFER" ? (
        <p className="help">
          Chưa có liên kết thư mời. Hãy làm mới hồ sơ để kiểm tra.
        </p>
      ) : null}
    </div>
  );
}

export function ApplicationTimeline({
  entries,
}: {
  entries?: readonly ApplicationTimelineEntry[];
}) {
  const ordered = [...(entries ?? [])].sort(
    (a, b) => Date.parse(b.changedAt) - Date.parse(a.changedAt)
  );
  return (
    <section className="panel">
      <div className="section-head">
        <div>
          <h2>Lịch sử tiến trình</h2>
          <p className="help">
            Mới nhất trước · Chỉ hiển thị cập nhật đã được ghi nhận.
          </p>
        </div>
      </div>
      {ordered.length ? (
        <ol className={styles.timeline}>
          {ordered.map((entry, index) => (
            <li key={`${entry.changedAt}-${index}`}>
              <Circle
                size={12}
                className={styles.eventDot}
                aria-hidden="true"
              />
              <div className={styles.eventHead}>
                <strong>
                  {entry.fromStatus ? (
                    <>
                      {applicationStatusLabel(entry.fromStatus)}{" "}
                      <ArrowRight size={13} aria-label="chuyển sang" />{" "}
                    </>
                  ) : null}
                  {applicationStatusLabel(entry.toStatus)}
                </strong>
                <time dateTime={entry.changedAt}>
                  {formatApplicationDate(entry.changedAt)}
                </time>
              </div>
              {entry.note ? <p className={styles.note}>{entry.note}</p> : null}
            </li>
          ))}
        </ol>
      ) : (
        <InlineAlert variant="info">
          Chưa có lịch sử chuyển bước được ghi nhận. Trạng thái hiện tại hiển thị ở trên.
        </InlineAlert>
      )}
    </section>
  );
}
