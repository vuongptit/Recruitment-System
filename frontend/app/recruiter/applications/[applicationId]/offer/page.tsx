"use client";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Form } from "@/components/Form";
import { ArrowLeft } from "lucide-react";
import { FilePicker } from "@/components/FilePicker";

import { applicationStatusLabel } from "@/lib/recruitmentLabels";

import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { ConfirmationDialog } from "@/components/ConfirmationDialog";
import { EmptyState, ErrorState, LoadingState, PageHeader, StatusBadge } from "@/components/ui";
import { ApiClientError, toUserMessage } from "../../../../../lib/apiClient";
import {
  OFFER_ATTACHMENT_SUPPORT,
  ConfirmedOfferAttachment,
  uploadOfferAttachment,
  validateOfferAttachmentFile,
} from "../../../../../lib/offerAttachment";
import {
  getApplicationDetail,
  getOffer,
  sendApplicationOffer,
  updateApplicationOffer,
  type CandidateApplication,
  type Offer,
} from "../../../../../lib/person2Api";
import { getInterviewFeedback, listApplicationInterviews } from "@/lib/interviewApi";
import { ApplicationOfferSummary } from "@/components/ApplicationOfferSummary";
import { ApplicationProgress } from "@/components/ApplicationJourney";
import { UploadProgress } from "@/components/UploadProgress";
import type { UploadStep } from "@/lib/signedFileUpload";
import { InlineAlert } from "@/components/InlineAlert";
import { useFeedbackToast } from "@/components/FeedbackToastProvider";

// Exact 409 codes POST /applications/:id/offer or PATCH /offers/:id can return when the page is stale.
const OFFER_STALE_MESSAGES: Partial<Record<string, string>> = {
  APPLICATION_CHANGED_CONCURRENTLY: "Hồ sơ vừa thay đổi. Đã tải trạng thái mới và giữ bản thư mời nhận việc bạn nhập; hãy kiểm tra trước khi chủ động gửi lại.",
  APPLICATION_NOT_ELIGIBLE_FOR_OFFER: "Hồ sơ không còn ở bước phỏng vấn nên không thể gửi thư mời nhận việc. Đã tải trạng thái mới nhất.",
  INTERVIEW_NOT_PASSED: "Ứng viên chưa hoàn tất phỏng vấn với đánh giá Đạt, nên chưa thể gửi thư mời nhận việc.",
  OFFER_ALREADY_EXISTS: "Hồ sơ này đã có thư mời nhận việc (có thể do đồng nghiệp vừa gửi). Đã tải trạng thái mới nhất.",
  OFFER_ALREADY_RESPONDED: "Ứng viên đã phản hồi thư mời này nên không thể chỉnh sửa nữa. Đã tải trạng thái mới nhất.",
  OFFER_CHANGED_CONCURRENTLY: "Thư mời vừa được cập nhật ở nơi khác. Đã tải phiên bản mới nhất; hãy kiểm tra lại trước khi lưu.",
  OFFER_EXPIRED: "Thư mời đã hết hạn nên không thể chỉnh sửa. Đã tải trạng thái mới nhất.",
};

function toDateTimeLocalValue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatSalaryInput(input: string): string {
  const digits = input.replace(/\D/g, "");
  if (!digits) return "";
  try {
    return BigInt(digits).toLocaleString("vi-VN");
  } catch {
    return digits;
  }
}

export default function RecruiterSendOfferPage() {
  const params = useParams<{ applicationId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const feedback = useFeedbackToast();
  const applicationId = params.applicationId;
  const wantsEdit = searchParams.get("edit") === "1";
  const [application, setApplication] = useState<CandidateApplication | null>(null);
  const [existingOffer, setExistingOffer] = useState<Offer | null>(null);
  const [editing, setEditing] = useState(wantsEdit);
  const [keepExistingAttachment, setKeepExistingAttachment] = useState(true);
  const [interviewPassed, setInterviewPassed] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [salary, setSalary] = useState("");
  const [startDate, setStartDate] = useState("");
  const [position, setPosition] = useState("");
  const [note, setNote] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [attachmentError, setAttachmentError] = useState("");
  const [uploadStep, setUploadStep] = useState<UploadStep | null>(null);
  const [formError, setFormError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    Promise.all([
      getApplicationDetail(applicationId, controller.signal),
      listApplicationInterviews(applicationId, null, controller.signal).catch(() => null),
    ])
      .then(async ([response, ivRes]) => {
        if (!active) return;
        const app = response.data;
        setApplication(app);
        setPosition(app.jobTitle);
        if (app.offerId) {
          const offerRes = await getOffer(app.offerId, controller.signal).catch(() => null);
          if (!active) return;
          const loadedOffer = offerRes?.data ?? null;
          setExistingOffer(loadedOffer);
          if (loadedOffer) {
            const salaryDigits = String(Math.round(Number(loadedOffer.salary) || 0));
            setSalary(salaryDigits !== "0" ? formatSalaryInput(salaryDigits) : "");
            setStartDate(loadedOffer.startDate ?? "");
            setPosition(loadedOffer.jobTitle || app.jobTitle);
            setNote(loadedOffer.note ?? "");
            setExpiresAt(toDateTimeLocalValue(loadedOffer.expiresAt));
            setKeepExistingAttachment(Boolean(loadedOffer.fileId && loadedOffer.fileUrl));
            const editable =
              loadedOffer.status === "PENDING_CANDIDATE_RESPONSE" &&
              (!loadedOffer.applicationStatus || loadedOffer.applicationStatus === "OFFER");
            setEditing(wantsEdit && editable);
          }
        } else {
          setExistingOffer(null);
          setEditing(false);
        }
        if (!ivRes) {
          setInterviewPassed(null);
          return;
        }
        const completed = ivRes.data.items.filter((item) => item.status === "COMPLETED");
        if (completed.length === 0) {
          setInterviewPassed(false);
          return;
        }
        const feedbacks = await Promise.all(
          completed.map((iv) => getInterviewFeedback(iv.id, controller.signal).catch(() => null))
        );
        if (!active) return;
        setInterviewPassed(feedbacks.some((fb) => fb?.data.conclusion === "PASS"));
      })
      .catch((reason: unknown) => {
        if (active && !(reason instanceof ApiClientError && reason.code === "REQUEST_CANCELLED")) setLoadError(toUserMessage(reason));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [applicationId, reloadKey, wantsEdit]);

  const isEditMode = Boolean(
    editing &&
      existingOffer &&
      existingOffer.status === "PENDING_CANDIDATE_RESPONSE" &&
      application?.status === "OFFER",
  );

  async function submit(event?: FormEvent<HTMLFormElement>, confirmed = false) {
    event?.preventDefault();
    if (!application || submitting || (submitted && !isEditMode)) return;
    const rawSalary = salary.replace(/\D/g, "");
    const numericSalary = Number(rawSalary);
    if (!isEditMode) {
      if (application.status !== "INTERVIEW") {
        setFormError("Chỉ hồ sơ đang ở bước phỏng vấn mới có thể nhận thư mời.");
        return;
      }
      if (interviewPassed === false) {
        setFormError("Ứng viên chưa có kết quả phỏng vấn Đạt, nên chưa thể gửi thư mời nhận việc.");
        return;
      }
    } else if (!existingOffer) {
      setFormError("Không tìm thấy thư mời cần chỉnh sửa.");
      return;
    }
    if (application.version === null) {
      setFormError("Thiếu phiên bản hồ sơ. Hãy tải lại trang.");
      return;
    }
    if (!Number.isFinite(numericSalary) || numericSalary <= 0 || !startDate || !position.trim() || !expiresAt) {
      setFormError("Nhập đủ mức lương, ngày bắt đầu, vị trí và hạn phản hồi hợp lệ.");
      return;
    }
    if (!/^\d{1,15}$/.test(rawSalary) || startDate < new Date().toISOString().slice(0, 10)) {
      setFormError("Mức lương không hợp lệ; ngày bắt đầu không được ở quá khứ.");
      document.getElementById("offer-salary")?.focus();
      return;
    }
    const expiresInstant = new Date(expiresAt);
    if (Number.isNaN(expiresInstant.getTime()) || expiresInstant.getTime() <= Date.now()) {
      setFormError("Hạn phản hồi phải ở tương lai.");
      return;
    }
    if (attachmentFile) {
      try {
        validateOfferAttachmentFile(attachmentFile);
      } catch (fileErr) {
        setFormError(fileErr instanceof Error ? fileErr.message : "Tệp đính kèm không hợp lệ.");
        return;
      }
    }
    if (!confirmed) { setConfirmSend(true); return; }
    setSubmitting(true);


    try {
      let confirmedAttachment: ConfirmedOfferAttachment | null = null;
      if (attachmentFile) {
        try {
          confirmedAttachment = await uploadOfferAttachment(attachmentFile, undefined, setUploadStep);
        } catch (uploadErr) {
          const msg = uploadErr instanceof ApiClientError ? toUserMessage(uploadErr) : uploadErr instanceof Error ? uploadErr.message : "Không thể tải lên tệp đính kèm.";
          setSubmitError(`Lỗi tải tệp thư mời: ${msg}`);
          setSubmitting(false);
          setConfirmSend(false);
          setUploadStep(null);
          return;
        }
      }

      const resolvedFileId = confirmedAttachment
        ? confirmedAttachment.fileId
        : isEditMode && keepExistingAttachment
          ? existingOffer?.fileId
          : undefined;
      const resolvedFileUrl = confirmedAttachment
        ? confirmedAttachment.fileUrl
        : isEditMode && keepExistingAttachment
          ? existingOffer?.fileUrl
          : undefined;

      if (isEditMode && existingOffer) {
        const response = await updateApplicationOffer(existingOffer.id, {
          salary: numericSalary,
          startDate,
          position,
          note,
          fileId: resolvedFileId,
          fileUrl: resolvedFileUrl,
          expiresAt: expiresInstant.toISOString(),
          offerVersion: existingOffer.offerVersion,
          applicationVersion: application.version,
        });
        setExistingOffer({
          ...existingOffer,
          salary: String(response.data.salary),
          startDate: response.data.startDate,
          jobTitle: response.data.position,
          note: response.data.note,
          fileId: response.data.fileId ?? undefined,
          fileUrl: response.data.fileUrl ?? undefined,
          expiresAt: response.data.expiresAt,
          offerVersion: response.data.version,
          applicationVersion: response.data.applicationVersion,
          applicationStatus: response.data.applicationStatus,
        });
        setAttachmentFile(null);
        setEditing(false);
        setFormError("");
        setSubmitError("");
        feedback({ message: "Đã cập nhật thư mời nhận việc và thông báo tới ứng viên.", tone: "success" });
        router.replace(`/recruiter/applications/${application.id}/offer`, { scroll: false });
      } else {
        const response = await sendApplicationOffer(application.id, {
          salary: numericSalary,
          startDate,
          position,
          note,
          fileId: resolvedFileId,
          fileUrl: resolvedFileUrl,
          expiresAt: expiresInstant.toISOString(),
          applicationVersion: application.version,
        });
        setApplication((current) => current ? { ...current, status: response.data.applicationStatus, version: response.data.applicationVersion, offerId: response.data.id } : current);
        setSubmitted(true);

        setFormError(""); setSubmitError("");
      }
    } catch (reason: unknown) {
      const staleMessage = reason instanceof ApiClientError ? OFFER_STALE_MESSAGES[reason.code] : undefined;
      if (staleMessage) {
        try {
          const latest = await getApplicationDetail(application.id);
          setApplication(latest.data);
          if (latest.data.offerId) {
            const latestOffer = await getOffer(latest.data.offerId).catch(() => null);
            if (latestOffer?.data) {
              setExistingOffer(latestOffer.data);
              if (latestOffer.data.status !== "PENDING_CANDIDATE_RESPONSE") {
                setEditing(false);
              }
            }
          }
          setSubmitError(staleMessage);
        } catch (reloadError: unknown) { setSubmitError(toUserMessage(reloadError)); }
      } else setSubmitError(toUserMessage(reason));
    } finally {
      setSubmitting(false);
      setConfirmSend(false);
      setUploadStep(null);
    }
  }

  if (loading) return <main><LoadingState label="Đang tải hồ sơ để soạn thư mời nhận việc" /></main>;
  if (loadError || !application) return <main><ErrorState message={loadError || "Không tìm thấy hồ sơ ứng tuyển."} onRetry={() => setReloadKey((value) => value + 1)} /></main>;
  if (application.offerId && !isEditMode) return <main className="stack">
    <PageHeader
      eyebrow="THƯ MỜI NHẬN VIỆC"
      title={application.jobTitle}
      description="Theo dõi thư mời nhận việc và phản hồi từ ứng viên."
      action={
        <Link
          className="btn btn-secondary"
          href={`/recruiter/applications/${application.id}`}
          style={{ display: "inline-flex", alignItems: "center", gap: 7 }}
        >
          <ArrowLeft size={16} />
          Về chi tiết hồ sơ
        </Link>
      }
    />
    <section className="panel"><ApplicationProgress status={application.status} timeline={application.timeline} submittedAt={application.createdAt} /></section>
    <ApplicationOfferSummary key={existingOffer?.offerVersion ?? 0} offerId={application.offerId} applicationId={application.id} />
  </main>;

  return (
    <main>
      <ConfirmationDialog
        open={confirmSend}
        title={isEditMode ? "Cập nhật thư mời nhận việc?" : "Gửi thư mời nhận việc cho ứng viên?"}
        description={
          isEditMode
            ? `Thư mời cho vị trí “${position}” sẽ được cập nhật mức lương ${salary} VNĐ và thông báo ngay tới ứng viên.`
            : `Thư mời cho vị trí “${position}” với mức lương ${salary} VNĐ${attachmentFile ? ` kèm tệp đính kèm “${attachmentFile.name}”` : ""} sẽ được gửi và hồ sơ chuyển sang bước chờ phản hồi.`
        }
        confirmLabel={isEditMode ? "Cập nhật thư mời" : "Gửi thư mời nhận việc"}
        pending={submitting}
        onConfirm={() => { void submit(undefined, true); }}
        onCancel={() => setConfirmSend(false)}
      />
      <PageHeader
        eyebrow="THƯ MỜI NHẬN VIỆC"
        title={isEditMode ? "Chỉnh sửa thư mời nhận việc" : "Soạn thư mời nhận việc"}
        description={
          isEditMode
            ? "Cập nhật lại mức lương, ngày nhận việc, ghi chú hoặc hạn phản hồi trước khi ứng viên chốt quyết định."
            : "Gửi thư mời sau vòng phỏng vấn và chờ ứng viên phản hồi."
        }
        action={
          isEditMode ? (
            <button type="button" className="btn btn-secondary" onClick={() => { setEditing(false); router.replace(`/recruiter/applications/${application.id}/offer`, { scroll: false }); }}>
              Quay lại tóm tắt thư mời
            </button>
          ) : (
            <Link className="btn" href={`/recruiter/jobs/${application.jobId}`}>Về hồ sơ theo tin</Link>
          )
        }
      />
      {submitted ? (
        <section className="panel">
          <EmptyState title="Đã gửi thư mời nhận việc" description="Hồ sơ đã chuyển sang bước chờ ứng viên phản hồi thư mời." />
          <div className="btn-group"><StatusBadge tone="success">Đang chờ phản hồi</StatusBadge><Link className="btn btn-primary" href={`/recruiter/jobs/${application.jobId}`}>Xem hồ sơ theo tin</Link></div>
        </section>
      ) : (
        <Form className="panel form-stack" onSubmit={submit} noValidate>
          <div className="section-head row-between"><div><h2>{application.candidateName}</h2><p className="help">{application.jobTitle}</p></div><StatusBadge tone={application.status === "INTERVIEW" ? "success" : "warning"}>{applicationStatusLabel(application.status)}</StatusBadge></div>
          <div className="form-grid">
            <div className="field">
              <label className="label" htmlFor="offer-salary">Mức lương (VNĐ)</label>
              <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                <input
                  id="offer-salary"
                  className="input"
                  type="text"
                  inputMode="numeric"
                  placeholder="Ví dụ: 30.000.000"
                  style={{ paddingRight: 56 }}
                  disabled={submitting}
                  value={salary}
                  onChange={(event) => setSalary(formatSalaryInput(event.target.value))}
                />
                <span style={{ position: "absolute", right: 14, color: "#6b7280", fontWeight: 600, pointerEvents: "none" }}>
                  VNĐ
                </span>
              </div>
            </div>
            <div className="field"><label className="label" htmlFor="offer-start-date">Ngày bắt đầu</label><input id="offer-start-date" className="input" type="date" disabled={submitting} value={startDate} onChange={(event) => setStartDate(event.target.value)} /></div>
            <div className="field"><label className="label" htmlFor="offer-position">Vị trí</label><input id="offer-position" className="input" maxLength={200} disabled={submitting} value={position} onChange={(event) => setPosition(event.target.value)} /></div>
            <div className="field"><label className="label" htmlFor="offer-expires">Hạn phản hồi</label><input id="offer-expires" className="input" type="datetime-local" disabled={submitting} value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} /></div>
            <div className="field span-2"><label className="label" htmlFor="offer-note">Ghi chú</label><textarea id="offer-note" className="textarea resize-none" maxLength={2000} disabled={submitting} value={note} onChange={(event) => setNote(event.target.value)} /></div>
            <div className="field span-2">
              <label className="label" htmlFor="offer-file">Tệp thư mời nhận việc (tùy chọn)</label>
              <FilePicker
                id="offer-file"
                accept="application/pdf,.pdf,.doc,.docx"
                disabled={submitting}
                fileName={attachmentFile?.name}
                onChange={(event) => {
                  const selected = event.target.files?.[0] || null;
                  if (selected) {
                    try {
                      validateOfferAttachmentFile(selected);
                      setAttachmentFile(selected);
                      setAttachmentError("");
                    } catch (err) {
                      setAttachmentFile(null);
                      setAttachmentError(err instanceof Error ? err.message : "Tệp không hợp lệ");
                      if (event.target) event.target.value = "";
                    }
                  } else {
                    setAttachmentFile(null);
                    setAttachmentError("");
                  }
                }}
              />
              {attachmentFile ? (
                <div className="row-between" style={{ marginTop: 8, alignItems: "center" }}>
                  <span className="help">
                    Đã chọn: <strong>{attachmentFile.name}</strong> ({(attachmentFile.size / 1024 / 1024).toFixed(2)} MB)
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={submitting}
                    onClick={() => {
                      setAttachmentFile(null);
                      setAttachmentError("");
                      const el = document.getElementById("offer-file") as HTMLInputElement | null;
                      if (el) el.value = "";
                    }}
                  >
                    Xóa tệp đã chọn
                  </button>
                </div>
              ) : (
                <p className="help" style={{ marginTop: 6 }}>
                  {OFFER_ATTACHMENT_SUPPORT.description}
                </p>
              )}

              {uploadStep ? <UploadProgress step={uploadStep} /> : null}
            </div>
          </div>

          {!isEditMode && application.status === "INTERVIEW" && interviewPassed === false ? (
            <InlineAlert variant="warning">
              <strong>Chưa đủ điều kiện gửi thư mời nhận việc.</strong> Ứng viên cần hoàn tất buổi phỏng vấn và có kết quả đánh giá Đạt trước khi gửi thư mời.{" "}
              <Link href={`/recruiter/applications/${application.id}/interview`} style={{ fontWeight: 600, textDecoration: "underline" }}>
                Mở trang phỏng vấn để đánh giá
              </Link>
            </InlineAlert>
          ) : null}

          <ErrorMessage kind="form">{attachmentError ? <>{attachmentError}</> : null}</ErrorMessage>
          <ErrorMessage kind="form">{formError ? <>{formError}</> : null}</ErrorMessage>
          <ErrorMessage kind="form">{submitError ? <>{isEditMode ? "Chưa cập nhật được thư mời nhận việc." : "Chưa gửi được thư mời nhận việc."} {submitError}</> : null}</ErrorMessage>
          <div className="btn-group">
            <button
              className="btn btn-primary"
              type="submit"
              disabled={submitting || (!isEditMode && (application.status !== "INTERVIEW" || interviewPassed === false))}
              aria-busy={submitting}
            >
              {submitting
                ? isEditMode ? "Đang cập nhật thư mời…" : "Đang gửi thư mời nhận việc…"
                : isEditMode ? "Cập nhật thư mời" : "Gửi thư mời nhận việc"}
            </button>
            {isEditMode ? (
              <button
                type="button"
                className="btn"
                disabled={submitting}
                onClick={() => {
                  setEditing(false);
                  router.replace(`/recruiter/applications/${application.id}/offer`, { scroll: false });
                }}
              >
                Hủy
              </button>
            ) : (
              <Link className="btn" href={`/recruiter/jobs/${application.jobId}`}>Hủy</Link>
            )}
          </div>
        </Form>
      )}
    </main>
  );
}
