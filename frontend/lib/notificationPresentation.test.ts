import assert from "node:assert/strict";
import test from "node:test";
import { notificationPresentation, notificationCallSignal } from "./notificationPresentation";
import { notificationDestination } from "./notificationState";
import { notificationRelativeTime } from "./notificationTime";
import { applicationStatusLabel, jobStatusLabel, jobTypeLabel, offerStatusLabel } from "./recruitmentLabels";

test("notification time handles recent, older, future and invalid timestamps", () => {
  const now = Date.parse("2026-12-08T08:00:00Z");
  assert.equal(notificationRelativeTime("2026-12-08T07:55:00Z", now), "5 phút trước");
  assert.equal(notificationRelativeTime("2026-12-08T06:00:00Z", now), "2 giờ trước");
  assert.equal(notificationRelativeTime("2026-12-06T08:00:00Z", now), "2 ngày trước");
  assert.equal(notificationRelativeTime("2026-12-08T09:00:00Z", now), "Vừa xong");
  assert.equal(notificationRelativeTime("invalid", now), "Không rõ thời gian");
});

test("admin notifications open moderation queues without crossing role boundaries", () => {
  const base = { id: "notice", title: "Moderation", body: "Review required", is_read: false, created_at: "2026-12-08T07:00:00Z" };
  for (const [type, path] of [["report_created", "/admin/reports"], ["company_verification", "/admin/company-verifications"], ["job_approval", "/admin/jobs"]]) {
    assert.equal(notificationDestination({ ...base, type }, "ADMIN"), path);
    assert.equal(notificationDestination({ ...base, type }, "CANDIDATE"), null);
  }
});

test("legacy system notifications are translated without changing job titles or source data", () => {
  const cases = [
    ["APPLICATION_RECEIVED", "New application received", "A candidate applied for Senior Backend Engineer.", "Một ứng viên đã ứng tuyển vị trí Senior Backend Engineer."],
    ["OFFER_RECEIVED", "New offer received", "You received an offer for Senior Backend Engineer.", "Bạn nhận được thư mời nhận việc cho vị trí Senior Backend Engineer."],
    ["OFFER_ACCEPTED", "Offer accepted", "The candidate accepted the offer for Senior Backend Engineer.", "Ứng viên đã chấp nhận thư mời nhận việc cho vị trí Senior Backend Engineer."],
    ["OFFER_DECLINED", "Offer declined", "The candidate declined the offer for Senior Backend Engineer.", "Ứng viên đã từ chối thư mời nhận việc cho vị trí Senior Backend Engineer."],
  ];
  for (const [type, title, body, expected] of cases) {
    const notification = Object.freeze({ type, title, body, metadata: Object.freeze({ application_id: "application-id" }) });
    const localized = notificationPresentation(notification);
    assert.equal(localized.body, expected);
    assert.notEqual(localized.title, title);
    assert.equal(notification.body, body);
    assert.equal(notification.metadata.application_id, "application-id");
  }
});

test("application status labels replace raw codes while preserving legacy job titles containing punctuation", () => {
  const source = { type: "APPLICATION_STATUS_CHANGED", title: "Application status updated", body: "The application for Backend is now Remote. R&D is now REVIEWING." };
  assert.equal(notificationPresentation(source).body, "Hồ sơ ứng tuyển vị trí Backend is now Remote. R&D đã chuyển sang trạng thái: Đang xem xét.");
  const unknown = notificationPresentation({ ...source, body: "The application for Backend is now FUTURE_STATUS." });
  assert.equal(unknown.body, "Hồ sơ ứng tuyển vị trí Backend vừa được cập nhật.");
});

test("interview and call system messages are localized; user and custom messages remain intact", () => {
  assert.equal(notificationPresentation({ type: "INTERVIEW_SCHEDULED", title: "Interview scheduled", body: "A new interview has been scheduled. Open the app for details." }).title, "Lịch phỏng vấn mới");
  assert.equal(notificationPresentation({ type: "VIDEO_CALL_ENDED", title: "Cuộc gọi video đã kết thúc", body: "[CALL_ENDED] private-call-id" }).body, "Cuộc gọi đã kết thúc.");
  for (const source of [
    { type: "new_message", title: "Tin nhắn mới", body: "Please bring your CV. Java & TypeScript." },
    { type: "CUSTOM", title: "Feedback from HR", body: "A candidate applied for Team Lead." },
    { type: "OFFER_RECEIVED", title: "Bạn có thư mời nhận việc mới", body: "Thư mời do nhà tuyển dụng cập nhật." },
  ]) assert.deepEqual(notificationPresentation(source), { title: source.title, body: source.body });
});

test("recruitment enums have consistent Vietnamese labels and never expose an unknown internal code", () => {
  assert.equal(jobTypeLabel("Full-time"), "Toàn thời gian");
  assert.equal(jobTypeLabel("REMOTE"), "Làm việc từ xa");
  assert.equal(jobStatusLabel("PUBLISHED"), "Đang tuyển");
  assert.equal(applicationStatusLabel("REVIEWING"), "Đang xem xét");
  assert.equal(offerStatusLabel("ACCEPTED"), "Đã chấp nhận");
  for (const label of [jobStatusLabel, applicationStatusLabel, offerStatusLabel, jobTypeLabel])
    assert.doesNotMatch(label("FUTURE_INTERNAL_CODE"), /FUTURE_INTERNAL_CODE/);
});

test("legacy call markers and structured call notifications share readable copy without exposing room IDs", () => {
  const callId = "65cb7c6b-e0b5-4a78-8a65-ef9d645e4564";
  for (const [action, title, body] of [
    ["STARTED", "Cuộc gọi video", "Bạn có lời mời tham gia cuộc gọi video."],
    ["ACCEPTED", "Đã chấp nhận cuộc gọi", "Đối phương đã chấp nhận cuộc gọi video."],
    ["REJECTED", "Cuộc gọi không được kết nối", "Cuộc gọi đã bị từ chối hoặc không được trả lời."],
    ["ENDED", "Cuộc gọi video đã kết thúc", "Cuộc gọi đã kết thúc."],
  ]) {
    const legacy = Object.freeze({ type: "new_message", title: "Tin nhắn mới", body: `[CALL_${action}] ${callId}` });
    const formatted = { type: "new_message", title, body, metadata: { call_action: action, call_id: callId, conversation_id: "chat-id" } };
    for (const source of [legacy, formatted]) {
      assert.deepEqual(notificationPresentation(source), { title, body, type: "call_update" });
      assert.deepEqual(notificationCallSignal(source), { action, callId });
      assert.equal(notificationDestination({ ...source, id: "id", is_read: false, created_at: "now", metadata: { ...("metadata" in source ? source.metadata : {}), conversation_id: "chat-id" } }, "CANDIDATE"), "/candidate/messages?chat=chat-id");
    }
  }
});

test("ordinary messages mentioning call syntax are left intact and invalid metadata cannot signal a call", () => {
  for (const body of ["Please explain [CALL_ENDED] in this document.", "[CALL_ENDED] not-a-room-id", "[CALL_UNKNOWN] 65cb7c6b-e0b5-4a78-8a65-ef9d645e4564"]) {
    const source = { type: "new_message", title: "Tin nhắn mới", body, metadata: { call_action: "ENDED", call_id: "not-a-room-id" } };
    assert.deepEqual(notificationPresentation(source), { title: source.title, body });
    assert.equal(notificationCallSignal(source), null);
  }
});
