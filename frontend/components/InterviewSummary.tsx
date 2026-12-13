import { CalendarDays, Clock3, MapPin, Video, CheckCircle2 } from "lucide-react";
import { interviewModeLabel, interviewStatusLabel, type Interview } from "@/lib/interviewApi";
import { interviewDate, interviewGuidance } from "@/lib/interviewWorkflow";
import { StatusBadge } from "./ui";
import styles from "./InterviewWorkspace.module.css";

export function InterviewSummary({
  interview,
  title,
  recruiter = false,
  now,
  inactive = false,
  historical = false,
}: {
  interview: Interview;
  title?: string;
  recruiter?: boolean;
  now?: number;
  inactive?: boolean;
  historical?: boolean;
}) {
  const iv = interview;
  const dateText = interviewDate(iv.scheduledStart, "date");
  return (
    <>
      <div className={styles.cardHeading}>
        <div className={styles.cardHeadingMain}>
          {title ? (
            <h2 className={styles.sectionTitle}>{title}</h2>
          ) : (
            <h3 className={styles.sectionTitle}>{dateText}</h3>
          )}
          {(iv.scheduleRevision ?? 1) > 1 ? (
            <span className={styles.revision}>
              Cập nhật lần {(iv.scheduleRevision ?? 1) - 1}
              {iv.status === "SCHEDULED" ? " · Cần xác nhận theo lịch mới" : ""}
            </span>
          ) : null}
        </div>
        <StatusBadge
          group={historical ? "neutral" : undefined}
          status={historical ? undefined : iv.status}
          tone={
            historical
              ? "neutral"
              : iv.status === "CONFIRMED" || iv.status === "COMPLETED"
              ? "success"
              : iv.status === "CANCELLED" || iv.status === "NO_SHOW"
              ? "neutral"
              : "warning"
          }
        >
          {historical && iv.status === "SCHEDULED"
            ? inactive
              ? "Đã đóng"
              : "Đã kết thúc"
            : interviewStatusLabel(iv.status)}
        </StatusBadge>
      </div>
      <div className={styles.facts}>
        {title ? (
          <span>
            <CalendarDays size={15} aria-hidden="true" />
            {dateText}
          </span>
        ) : null}
        <span>
          <Clock3 size={15} aria-hidden="true" />
          {interviewDate(iv.scheduledStart, "time")} – {interviewDate(iv.scheduledEnd, "time")} · {iv.durationMinutes} phút
        </span>
        <span>
          {iv.mode === "ONLINE" ? <Video size={15} aria-hidden="true" /> : <MapPin size={15} aria-hidden="true" />}
          {interviewModeLabel(iv.mode)}
        </span>
      </div>
      {iv.location ? (
        <p className={styles.copy}>
          <strong>Địa điểm:</strong> {iv.location}
        </p>
      ) : null}
      {iv.notes ? (
        <p className={styles.copy}>
          <strong>Lời nhắn:</strong> {iv.notes}
        </p>
      ) : null}
      <p className={styles.guidance}>
        {inactive
          ? "Đơn ứng tuyển đã ra khỏi vòng phỏng vấn. Lịch được giữ để đối chiếu; không dùng lịch cũ để xác nhận hoặc vào phòng."
          : interviewGuidance(iv, recruiter, now)}
      </p>
      {iv.status === "CONFIRMED" && iv.confirmedAt ? (
        <p className={styles.confirmed}>
          <CheckCircle2 size={15} aria-hidden="true" />
          Xác nhận lúc {interviewDate(iv.confirmedAt)}
        </p>
      ) : null}
      {iv.cancelReason ? (
        <p className={styles.copy}>
          <strong>Lý do hủy:</strong> {iv.cancelReason}
        </p>
      ) : null}
    </>
  );
}
