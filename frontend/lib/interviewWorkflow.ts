import type { Interview, InterviewFeedback } from "./interviewApi";

export type InterviewStagePhase =
  | "LOADING"
  | "NEEDS_SCHEDULE"
  | "ACTIVE"
  | "NO_SHOW"
  | "COMPLETED_PENDING"
  | "PASSED"
  | "FAILED"
  | "UNKNOWN";

export function isExpiredOnlineInterview(
  interview: Interview | null,
  now = Date.now(),
): boolean {
  if (!interview || interview.mode !== "ONLINE") return false;
  if (interview.status !== "SCHEDULED" && interview.status !== "CONFIRMED") return false;
  const end = Date.parse(interview.scheduledEnd);
  return Number.isFinite(end) && end + 60 * 60_000 < now;
}

export function resolveInterviewStagePhase(
  interview: Interview | null,
  feedback: InterviewFeedback | null,
  now = Date.now(),
): Exclude<InterviewStagePhase, "LOADING" | "UNKNOWN"> {
  if (!interview || interview.status === "CANCELLED") return "NEEDS_SCHEDULE";
  if (interview.status === "NO_SHOW" || isExpiredOnlineInterview(interview, now)) return "NO_SHOW";
  if (interview.status === "COMPLETED") {
    if (feedback?.conclusion === "PASS") return "PASSED";
    if (feedback?.conclusion === "FAIL") return "FAILED";
    return "COMPLETED_PENDING";
  }
  return "ACTIVE";
}

export function recruiterInterviewStageGuidance(phase: InterviewStagePhase): string {
  switch (phase) {
    case "LOADING":
      return "Đang kiểm tra trạng thái buổi phỏng vấn…";
    case "NEEDS_SCHEDULE":
      return "Hồ sơ đã vào vòng phỏng vấn. Chọn thời gian và gửi lịch hẹn cho ứng viên.";
    case "ACTIVE":
      return "Đã có lịch phỏng vấn. Theo dõi xác nhận, tham gia buổi trao đổi và ghi nhận đánh giá sau phỏng vấn.";
    case "NO_SHOW":
      return "Chưa ghi nhận ứng viên tham gia buổi phỏng vấn. Hãy liên hệ ứng viên hoặc từ chối hồ sơ.";
    case "COMPLETED_PENDING":
      return "Buổi phỏng vấn đã kết thúc. Ghi nhận kết quả đánh giá để tiếp tục bước tiếp theo.";
    case "PASSED":
      return "Ứng viên đã đạt vòng phỏng vấn. Bạn có thể soạn và gửi thư mời nhận việc.";
    case "FAILED":
      return "Ứng viên chưa đạt vòng phỏng vấn. Bạn có thể từ chối hồ sơ kèm lý do phản hồi.";
    default:
      return "Đặt lịch phỏng vấn và ghi nhận kết quả Đạt sau buổi trao đổi trước khi gửi thư mời nhận việc.";
  }
}

export function candidateInterviewStageState(
  interview: Interview | null,
  loaded: boolean,
  now = Date.now(),
): { guidance: string; showScheduleAction: boolean } {
  if (!loaded) {
    return {
      guidance: "Hồ sơ đã chuyển sang vòng phỏng vấn. Mở lịch phỏng vấn để kiểm tra và phản hồi lịch hẹn; bước này chưa xác nhận đã có lịch.",
      showScheduleAction: true,
    };
  }
  if (!interview || interview.status === "CANCELLED") {
    return {
      guidance:
        interview?.status === "CANCELLED"
          ? "Lịch phỏng vấn trước đã hủy. Nhà tuyển dụng sẽ gửi lại thời gian mới nếu tiếp tục phỏng vấn."
          : "Hồ sơ đã vào vòng phỏng vấn. Nhà tuyển dụng chưa gửi lịch hẹn cụ thể — bạn sẽ nhận thông báo ngay khi có lịch.",
      showScheduleAction: false,
    };
  }
  if (interview.status === "COMPLETED") {
    return {
      guidance: "Buổi phỏng vấn đã hoàn tất. Đang chờ nhà tuyển dụng cập nhật kết quả xét tuyển.",
      showScheduleAction: false,
    };
  }
  if (interview.status === "NO_SHOW" || isExpiredOnlineInterview(interview, now)) {
    return {
      guidance: "Buổi phỏng vấn đã qua giờ hẹn và chưa ghi nhận tham gia. Hãy liên hệ nhà tuyển dụng nếu cần trao đổi thêm.",
      showScheduleAction: false,
    };
  }
  return {
    guidance:
      interview.status === "SCHEDULED"
        ? "Nhà tuyển dụng đã gửi lịch phỏng vấn. Mở lịch để kiểm tra thời gian và xác nhận tham gia."
        : "Lịch phỏng vấn đã sẵn sàng. Mở lịch để theo dõi thông tin và vào phòng phỏng vấn đúng giờ.",
    showScheduleAction: true,
  };
}

// Retain old records but present one current appointment for each application.
export function currentInterview(items: readonly Interview[]): Interview | null {
  return [...items].sort((a, b) => {
    const active = Number(b.status !== "CANCELLED") - Number(a.status !== "CANCELLED");
    return active || Date.parse(b.createdAt ?? b.scheduledStart) - Date.parse(a.createdAt ?? a.scheduledStart) || (b.scheduleRevision ?? 1) - (a.scheduleRevision ?? 1);
  })[0] ?? null;
}

export function currentInterviews(items: readonly Interview[]): Interview[] {
  const groups = new Map<string, Interview[]>();
  for (const item of items) groups.set(item.applicationId, [...(groups.get(item.applicationId) ?? []), item]);
  return [...groups.values()].flatMap(group => { const item = currentInterview(group); return item ? [item] : []; });
}

export function interviewActions(iv: Interview, now = Date.now()) {
  const start = Date.parse(iv.scheduledStart);
  const end = Date.parse(iv.scheduledEnd);
  const future = Number.isFinite(start) && start > now;
  const active = ["SCHEDULED", "CONFIRMED", "RESCHEDULE_REQUESTED"].includes(iv.status);
  return {
    confirm: iv.status === "SCHEDULED" && future,
    requestReschedule: false,
    reschedule: active && (future || iv.status === "RESCHEDULE_REQUESTED"),
    cancel: active && start - now >= 2 * 3600_000,
    join: iv.mode === "ONLINE" && ["SCHEDULED", "CONFIRMED", "IN_PROGRESS"].includes(iv.status) && now >= start - 15 * 60_000 && now <= end + 60 * 60_000,
    end: ["SCHEDULED", "CONFIRMED", "IN_PROGRESS"].includes(iv.status),
    feedback: iv.status === "COMPLETED" || (["SCHEDULED", "CONFIRMED", "IN_PROGRESS"].includes(iv.status) && start <= now),
  };
}

export function interviewDate(value: string, kind: "date" | "time" | "full" = "full"): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value || "Chưa có thời gian";
  return date.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", ...(kind === "date" ? { day: "2-digit", month: "2-digit", year: "numeric" } as const : kind === "time" ? { hour: "2-digit", minute: "2-digit" } as const : { dateStyle: "short", timeStyle: "short" } as const) });
}

export function interviewGuidance(iv: Interview, recruiter = false, now = Date.now()): string {
  if (iv.status === "RESCHEDULE_REQUESTED") return recruiter ? "Lịch cũ đang chờ điều chỉnh. Chọn một thời gian mới và gửi để ứng viên xác nhận." : "Lịch đang chờ nhà tuyển dụng điều chỉnh. Bạn sẽ xác nhận khi nhận được thời gian mới.";
  if (iv.status === "CANCELLED") return "Lịch này đã hủy và không còn dùng để tham gia. Hủy lịch không đồng nghĩa kết thúc đơn ứng tuyển.";
  if (iv.status === "NO_SHOW") return recruiter ? "Chưa ghi nhận ứng viên tham gia phòng trực tuyến trong thời gian cho phép. Liên hệ để đối chiếu trước khi quyết định hồ sơ." : "Chưa ghi nhận tham gia trong khung giờ hẹn. Bạn có thể liên hệ nhà tuyển dụng để trao đổi thêm.";
  if (iv.status === "COMPLETED") return "Buổi phỏng vấn đã hoàn tất. Kết quả xét tuyển được cập nhật riêng trong đơn ứng tuyển.";
  if (iv.status === "IN_PROGRESS") return recruiter ? "Ứng viên đã vào phòng phỏng vấn. Kết quả sẽ được ghi nhận sau buổi trao đổi." : "Buổi phỏng vấn đang diễn ra. Kết quả sẽ được cập nhật sau buổi trao đổi.";
  if (Date.parse(iv.scheduledEnd) <= now) return recruiter ? "Đã qua giờ hẹn. Kiểm tra tình hình tham dự và lưu đánh giá khi buổi phỏng vấn thực sự hoàn tất." : "Đã qua giờ hẹn. Theo dõi kết quả trong đơn ứng tuyển hoặc liên hệ nhà tuyển dụng.";
  if (iv.status === "SCHEDULED") return recruiter ? "Đã gửi lời mời, đang chờ ứng viên xác nhận." + (iv.mode === "ONLINE" ? " Vào phòng trước không thay thế xác nhận của ứng viên." : "") : "Kiểm tra thời gian, hình thức và bấm xác nhận tham gia. Nếu không thể tham dự, hãy liên hệ nhà tuyển dụng.";
  return recruiter ? "Ứng viên đã xác nhận lịch này. Nếu đổi thời gian, hệ thống sẽ gửi lịch mới để xác nhận lại." : iv.mode === "ONLINE" ? "Bạn đã xác nhận lịch này. Chuẩn bị tham gia đúng giờ; phòng trực tuyến mở trước 15 phút." : "Bạn đã xác nhận lịch này. Kiểm tra địa điểm, chuẩn bị giấy tờ và có mặt đúng giờ.";
}

export function validatePreferredSlots(slots: readonly string[], now = Date.now()): string | null {
  if (slots.length < 2 || slots.length > 3) return "Chọn 2–3 khung giờ đề xuất.";
  const times = slots.map((slot) => Date.parse(slot));
  if (times.some(time => !Number.isFinite(time) || time <= now)) return "Các khung giờ đề xuất phải ở trong tương lai.";
  if (new Set(times).size !== times.length) return "Các khung giờ đề xuất phải khác nhau.";
  return null;
}
