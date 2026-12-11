"use client";

import { ErrorMessage } from "@/components/ErrorMessage";
import { Form } from "@/components/Form";
import { Select } from "@/components/Select";
import { MotionCheckbox } from "@/components/MotionCheckbox";
import { jobStatusLabel } from "@/lib/recruitmentLabels";

import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useCurrentAccount } from "@/components/SessionGate";
import { ErrorState, LoadingState, PageHeader, StatusBadge } from "@/components/ui";
import { ConfirmationDialog } from "@/components/ConfirmationDialog";
import { ConflictRecoveryPanel } from "@/components/ConflictRecoveryPanel";
import { ApiClientError, toUserMessage } from "../../../../../lib/apiClient";
import { prepareConflictSnapshot, type ConflictSnapshot } from "../../../../../lib/conflictRecovery";
import { JOB_CONFLICT_FIELDS } from "../../../../../lib/person2ConflictFields";
import {
  jobEditRequiresReview,
  normalizeRecruiterJobForm,
  validateRecruiterJobForm,
  type RecruiterJobFormValues,
} from "../../../../../lib/jobForm";
import {
  getCurrentCompanyMembership,
  getRecruiterJob,
  submitJobForApproval,
  updateRecruiterJob,
  type CompanyMemberRole,
  type Job,
} from "../../../../../lib/person2Api";
import { InlineAlert } from "@/components/InlineAlert";

function toDraft(job: Job): RecruiterJobFormValues {
  return {
    title: job.title,
    location: job.location,
    jobType: job.type === "FULLTIME" ? "FULL_TIME" : job.type === "PARTTIME" ? "PART_TIME" : job.type,
    currency: job.currency,
    deadline: job.deadline.slice(0, 10),
    isNegotiable: job.isNegotiable,
    salaryMin: job.isNegotiable ? "" : String(job.salaryMin),
    salaryMax: job.isNegotiable || job.salaryMax === null ? "" : String(job.salaryMax),
    experienceYears: String(job.experienceYears ?? 0),
    quantity: String(job.quantity ?? 1),
    skills: job.skills.join(", "),
    description: job.description,
    requirements: job.requirementsText ?? job.requirements.join("\n"),
    benefits: job.benefitsText ?? job.benefits.join("\n"),
  };
}

export default function EditRecruiterJobPage() {
  const account = useCurrentAccount();
  const [membershipRole, setMembershipRole] = useState<CompanyMemberRole | null>(null);
  const params = useParams<{ jobId: string }>();
  const jobId = params.jobId;
  const [job, setJob] = useState<Job | null>(null);
  const [draft, setDraft] = useState<RecruiterJobFormValues | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmPublishedEdit, setConfirmPublishedEdit] = useState(false);
  const [savedForSubmission, setSavedForSubmission] = useState(false);
  const [mutationError, setMutationError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [conflict, setConflict] = useState<ConflictSnapshot<RecruiterJobFormValues, Job> | null>(null);
  const [conflictStage, setConflictStage] = useState<"SAVE" | "SUBMIT">("SAVE");

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    getCurrentCompanyMembership(controller.signal)
      .then((res) => { if (active) setMembershipRole(res.data.memberRole); })
      .catch(() => { if (active) setMembershipRole(null); });
    return () => { active = false; controller.abort(); };
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    getRecruiterJob(jobId, controller.signal)
      .then((response) => {
        if (!active) return;
        setJob(response.data);
        setDraft(toDraft(response.data));
      })
      .catch((reason: unknown) => {
        if (active && !(reason instanceof ApiClientError && reason.code === "REQUEST_CANCELLED")) {
          setLoadError(toUserMessage(reason));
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

  const errors = useMemo(() => draft ? validateRecruiterJobForm(draft) : {}, [draft]);

  function change<K extends keyof RecruiterJobFormValues>(field: K, value: RecruiterJobFormValues[K]) {
    setDraft((current) => current ? { ...current, [field]: value } : current);
    setSavedForSubmission(false);
    setMutationError("");
    setSuccessMessage("");
    setConflict(null);
  }

  async function submitForReview(event?: React.FormEvent<HTMLFormElement>, confirmed = false) {
    event?.preventDefault();
    if (!draft || !job || submitting) return;
    setAttempted(true);
    if (Object.keys(errors).length) {
      document.getElementById(Object.keys(errors)[0])?.focus();
      return;
    }
    if (job.status === "PUBLISHED" && !confirmed && jobEditRequiresReview(toDraft(job), draft)) {
      setConfirmPublishedEdit(true);
      return;
    }
    setSubmitting(true);

    setSuccessMessage("");
    let draftSaved = savedForSubmission;
    try {
      let savedJob = job;
      if (!draftSaved) {
        const updated = await updateRecruiterJob(job.id, {
          ...normalizeRecruiterJobForm(draft),
          expectedVersion: job.aggregateVersion,
        });
        savedJob = updated.data;
        setJob(savedJob);
        draftSaved = savedJob.status === "DRAFT";
        setSavedForSubmission(draftSaved);
      }
      if (savedJob.status === "DRAFT") {
        const submitted = await submitJobForApproval(job.id);
        setJob(submitted.data);
        setSuccessMessage("Đã lưu thay đổi và gửi tin cho quản trị viên duyệt.");
      } else {
        setSuccessMessage(savedJob.status === "PENDING_APPROVAL"
          ? "Đã lưu thay đổi. Tin đang chờ quản trị viên duyệt trước khi công khai."
          : "Đã lưu thay đổi.");
      }
      setSavedForSubmission(false);
      setConfirmPublishedEdit(false);

      setMutationError("");
    } catch (reason: unknown) {
      try {
        const snapshot = await prepareConflictSnapshot({
          error: reason,
          localDraft: { ...draft },
          localVersion: job.aggregateVersion,
          reload: async () => (await getRecruiterJob(job.id)).data,
          serverVersion: (server) => server.aggregateVersion,
          fields: JOB_CONFLICT_FIELDS,
        });
        setJob(snapshot.server);
        setConflict(snapshot);
        setConflictStage(draftSaved ? "SUBMIT" : "SAVE");
        setMutationError("");
      } catch (recoveryError: unknown) {
        setMutationError(
          draftSaved
            ? `Bản sửa đã được lưu nhưng chưa gửi duyệt được. ${toUserMessage(recoveryError)}`
            : `Chưa lưu được bản sửa. ${toUserMessage(recoveryError)}`,
        );
      }
    } finally {
      setSubmitting(false);
      setConfirmPublishedEdit(false);
    }
  }

  if (loading) return <main><LoadingState label="Đang tải bản nháp tuyển dụng" /></main>;
  if (loadError || !job || !draft) {
    return <main><ErrorState message={loadError || "Không tìm thấy tin tuyển dụng."} onRetry={() => setReloadKey((value) => value + 1)} /></main>;
  }

  const canManage = Boolean(membershipRole === "OWNER" || (account?.id && job.createdBy === account.id));

  if (membershipRole && !canManage) {
    return (
      <main>
        <PageHeader
          eyebrow="CHỈNH SỬA TIN"
          title="Không có quyền chỉnh sửa"
          description="Tin tuyển dụng này do thành viên khác trong công ty tạo."
          action={<Link className="btn" href="/recruiter/jobs">Về danh sách</Link>}
        />
        <article className="panel stack">
          <InlineAlert variant="warning">
            Bạn không có quyền chỉnh sửa tin này vì tin do thành viên khác trong công ty tạo. Chỉ người tạo tin hoặc Chủ sở hữu công ty mới có quyền sửa tin.
          </InlineAlert>
          <div className="btn-group">
            <Link className="btn btn-primary" href={`/recruiter/jobs/${job.id}/preview`}>Xem chi tiết tin</Link>
            <Link className="btn btn-secondary" href={`/recruiter/jobs/${job.id}`}>Hồ sơ ứng tuyển</Link>
            <Link className="btn btn-ghost" href="/recruiter/jobs">Về danh sách tin</Link>
          </div>
        </article>
      </main>
    );
  }

  const editable = ["DRAFT", "PENDING_APPROVAL", "PUBLISHED"].includes(job.status);

  return (
    <main>
      <PageHeader
        eyebrow="CHỈNH SỬA TIN"
        title={job.rejectionReason ? "Sửa tin theo góp ý" : "Sửa tin tuyển dụng"}
        description="Cập nhật tin tuyển dụng trước khi lưu hoặc gửi duyệt lại."
        action={<Link className="btn" href="/recruiter/jobs">Về danh sách</Link>}
      />

      <ConfirmationDialog open={confirmPublishedEdit} title="Gửi tin tuyển dụng duyệt lại?" description={`Tin “${job.title}” sẽ tạm ngừng công khai sau khi lưu và chờ quản trị viên duyệt lại. Bản nhập của bạn được giữ nếu quay lại.`} confirmLabel="Lưu và gửi duyệt lại" pending={submitting} onConfirm={() => { void submitForReview(undefined, true); }} onCancel={() => setConfirmPublishedEdit(false)} />

      {job.rejectionReason && editable ? (
        <InlineAlert variant="warning" aria-labelledby="job-review-feedback">
          <strong id="job-review-feedback">Góp ý từ quản trị viên</strong>
          <p>{job.rejectionReason}</p>
          <span className="help">Góp ý sẽ được giữ để đối chiếu cho đến khi tin được gửi duyệt lại thành công.</span>
        </InlineAlert>
      ) : null}
      {!editable ? (
        <InlineAlert variant="info">
          <strong>Tin không còn ở trạng thái có thể sửa.</strong>
          <p>Trạng thái hiện tại: <StatusBadge tone={job.status === "PUBLISHED" ? "success" : "warning"}>{jobStatusLabel(job.status)}</StatusBadge></p>
        </InlineAlert>
      ) : null}
      {successMessage ? <InlineAlert variant="success">{successMessage}</InlineAlert> : null}

      {conflict ? (
        <ConflictRecoveryPanel
          resourceName="Tin tuyển dụng"
          snapshot={conflict}
          onKeepDraft={() => {
            setJob(conflict.server);
            setSavedForSubmission(conflictStage === "SUBMIT" && conflict.server.status === "DRAFT");
            setConflict(null);
            setSuccessMessage("Đã giữ bản bạn nhập trên nền dữ liệu mới. Hãy kiểm tra và bấm gửi lại; CareerHub chưa tự phát lại mutation.");
          }}
          onUseServer={() => {
            setJob(conflict.server);
            setDraft(toDraft(conflict.server));
            setSavedForSubmission(false);
            setConflict(null);
            setSuccessMessage("Đã dùng bản mới nhất từ server.");
          }}
        />
      ) : null}

      <Form className="panel form-grid" noValidate onSubmit={submitForReview}>
        {job.status === "PUBLISHED" && <p className="help span-2">Đổi tiêu đề, mô tả, yêu cầu, lương hoặc đơn vị tiền cần duyệt lại. Hạn nộp, số lượng và các trường khác được cập nhật ngay.</p>}
        <div className="field span-2">
          <label className="label" htmlFor="title">Tên vị trí</label>
          <input id="title" className="input" disabled={!editable || submitting} value={draft.title} onChange={(event) => change("title", event.target.value)} aria-invalid={attempted && !!errors.title} aria-describedby={attempted && errors.title ? "title-error" : undefined} />
          <ErrorMessage kind="field" id="title-error">{attempted && errors.title ? <>{errors.title}</> : null}</ErrorMessage>
        </div>
        <div className="field">
          <label className="label" htmlFor="location">Địa điểm</label>
          <input id="location" className="input" disabled={!editable || submitting} value={draft.location} onChange={(event) => change("location", event.target.value)} aria-invalid={attempted && !!errors.location} aria-describedby={attempted && errors.location ? "location-error" : undefined} />
          <ErrorMessage kind="field" id="location-error">{attempted && errors.location ? <>{errors.location}</> : null}</ErrorMessage>
        </div>
        <div className="field">
          <label className="label" htmlFor="jobType">Hình thức</label>
          <Select id="jobType" className="select" disabled={!editable || submitting} value={draft.jobType} onChange={(event) => change("jobType", event.target.value as RecruiterJobFormValues["jobType"])}>
            <option value="FULL_TIME">Toàn thời gian</option>
            <option value="PART_TIME">Bán thời gian</option>
            <option value="REMOTE">Làm việc từ xa</option>
            <option value="INTERNSHIP">Thực tập</option>
          </Select>
        </div>
        <div className="field">
          <label className="label" htmlFor="experienceYears">Số năm kinh nghiệm</label>
          <input id="experienceYears" className="input" type="number" min="0" max="60" step="1" disabled={!editable || submitting} value={draft.experienceYears} onChange={(event) => change("experienceYears", event.target.value)} aria-invalid={attempted && !!errors.experienceYears} aria-describedby={attempted && errors.experienceYears ? "experienceYears-error" : undefined} />
          <ErrorMessage kind="field" id="experienceYears-error">{attempted && errors.experienceYears ? <>{errors.experienceYears}</> : null}</ErrorMessage>
        </div>
        <div className="field">
          <label className="label" htmlFor="quantity">Số lượng tuyển</label>
          <input id="quantity" className="input" type="number" min="1" max="10000" step="1" disabled={!editable || submitting} value={draft.quantity} onChange={(event) => change("quantity", event.target.value)} aria-invalid={attempted && !!errors.quantity} aria-describedby={attempted && errors.quantity ? "quantity-error" : undefined} />
          <ErrorMessage kind="field" id="quantity-error">{attempted && errors.quantity ? <>{errors.quantity}</> : null}</ErrorMessage>
        </div>
        <div className="field">
          <label className="label" htmlFor="deadline">Hạn nộp</label>
          <input id="deadline" className="input" type="date" disabled={!editable || submitting} value={draft.deadline} onChange={(event) => change("deadline", event.target.value)} aria-invalid={attempted && !!errors.deadline} aria-describedby={attempted && errors.deadline ? "deadline-error" : undefined} />
          <ErrorMessage kind="field" id="deadline-error">{attempted && errors.deadline ? <>{errors.deadline}</> : null}</ErrorMessage>
        </div>
        <div className="field">
          <span className="label">Chính sách lương</span>
          <label className="row"><MotionCheckbox disabled={!editable || submitting} checked={draft.isNegotiable} onChange={(event) => change("isNegotiable", event.target.checked)} /> Thỏa thuận khi phỏng vấn</label>
        </div>
        <div className="field"><label className="label" htmlFor="currency">Đơn vị tiền tệ</label><input id="currency" className="input" value={draft.currency} maxLength={3} disabled={!editable || submitting} onChange={(event) => change("currency", event.target.value.toUpperCase())} aria-invalid={attempted && !!errors.currency} aria-describedby={attempted && errors.currency ? "currency-error" : "currency-help"} /><ErrorMessage kind="field" id="currency-error" hint={<span id="currency-help" className="help">Giữ nguyên đơn vị của tin, hoặc nhập mã tiền tệ mới như VND/USD.</span>}>{attempted && errors.currency ? <>{errors.currency}</> : null}</ErrorMessage></div>
        {!draft.isNegotiable ? (
          <>
            <div className="field">
              <label className="label" htmlFor="salary">Lương tối thiểu</label>
              <input id="salary" className="input" inputMode="decimal" disabled={!editable || submitting} value={draft.salaryMin} onChange={(event) => change("salaryMin", event.target.value)} aria-invalid={attempted && !!errors.salary} aria-describedby={attempted && errors.salary ? "salary-error" : undefined} />
            </div>
            <div className="field">
              <label className="label" htmlFor="salaryMax">Lương tối đa</label>
              <input id="salaryMax" className="input" inputMode="decimal" disabled={!editable || submitting} value={draft.salaryMax} onChange={(event) => change("salaryMax", event.target.value)} aria-invalid={attempted && !!errors.salary} aria-describedby={attempted && errors.salary ? "salary-error" : undefined} />
              <ErrorMessage kind="field" id="salary-error">{attempted && errors.salary ? <>{errors.salary}</> : null}</ErrorMessage>
            </div>
          </>
        ) : null}
        <div className="field span-2">
          <label className="label" htmlFor="skills">Kỹ năng, phân tách bằng dấu phẩy</label>
          <input id="skills" className="input" disabled={!editable || submitting} value={draft.skills} onChange={(event) => change("skills", event.target.value)} aria-invalid={attempted && !!errors.skills} aria-describedby={attempted && errors.skills ? "skills-error" : undefined} />
          <ErrorMessage kind="field" id="skills-error">{attempted && errors.skills ? <>{errors.skills}</> : null}</ErrorMessage>
        </div>
        <div className="field span-2">
          <label className="label" htmlFor="description">Mô tả công việc</label>
          <textarea id="description" className="textarea resize-none" rows={7} disabled={!editable || submitting} value={draft.description} onChange={(event) => change("description", event.target.value)} aria-invalid={attempted && !!errors.description} aria-describedby={attempted && errors.description ? "description-error" : undefined} />
          <ErrorMessage kind="field" id="description-error">{attempted && errors.description ? <>{errors.description}</> : null}</ErrorMessage>
        </div>
        <div className="field span-2">
          <label className="label" htmlFor="requirements">Yêu cầu ứng viên</label>
          <textarea id="requirements" className="textarea resize-none" rows={6} disabled={!editable || submitting} value={draft.requirements} onChange={(event) => change("requirements", event.target.value)} aria-invalid={attempted && !!errors.requirements} aria-describedby={attempted && errors.requirements ? "requirements-error" : undefined} />
          <ErrorMessage kind="field" id="requirements-error">{attempted && errors.requirements ? <>{errors.requirements}</> : null}</ErrorMessage>
        </div>
        <div className="field span-2">
          <label className="label" htmlFor="benefits">Quyền lợi</label>
          <textarea id="benefits" className="textarea resize-none" rows={4} disabled={!editable || submitting} value={draft.benefits} onChange={(event) => change("benefits", event.target.value)} aria-invalid={attempted && !!errors.benefits} aria-describedby={attempted && errors.benefits ? "benefits-error" : undefined} />
          <ErrorMessage kind="field" id="benefits-error">{attempted && errors.benefits ? <>{errors.benefits}</> : null}</ErrorMessage>
        </div>
        <ErrorMessage kind="form">{mutationError ? <>
          Chưa hoàn tất cập nhật tin.
          <p>{mutationError}</p>
          {savedForSubmission ? <button className="btn btn-secondary" type="button" disabled={submitting} onClick={() => { void submitForReview(); }}>Thử gửi quản trị viên duyệt</button> : null}
        </> : null}</ErrorMessage>
        <div className="span-2 btn-group">
          {editable ? <button className="btn btn-primary" type="submit" disabled={submitting} aria-busy={submitting}>{submitting ? "Đang lưu…" : savedForSubmission ? "Gửi quản trị viên duyệt" : job.status === "DRAFT" ? "Lưu và gửi quản trị viên duyệt" : "Lưu thay đổi"}</button> : null}
          <Link className="btn" href="/recruiter/jobs">Hủy</Link>
        </div>
      </Form>
    </main>
  );
}
