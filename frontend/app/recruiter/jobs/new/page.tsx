"use client";

import { ErrorMessage } from "@/components/ErrorMessage";
import { Form } from "@/components/Form";
import { Select } from "@/components/Select";
import { MotionCheckbox } from "@/components/MotionCheckbox";
import { useFeedbackToast } from "@/components/FeedbackToastProvider";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/ui";
import { toUserMessage } from "../../../../lib/apiClient";
import {
  emptyRecruiterJobForm,
  normalizeRecruiterJobForm,
  validateRecruiterJobForm,
  type RecruiterJobFormValues,
} from "../../../../lib/jobForm";
import {
  createRecruiterJob,
  submitJobForApproval,
} from "../../../../lib/person2Api";

export default function CreateJobPage() {
  const router = useRouter();
  const notify = useFeedbackToast();
  const [values, setValues] = useState<RecruiterJobFormValues>(emptyRecruiterJobForm);
  const [attempted, setAttempted] = useState(false);
  const [submittingAction, setSubmittingAction] = useState<"DRAFT" | "SUBMIT" | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const errors = useMemo(() => validateRecruiterJobForm(values), [values]);
  const submitting = submittingAction !== null;

  function change<K extends keyof RecruiterJobFormValues>(field: K, value: RecruiterJobFormValues[K]) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrorMessage("");
  }

  async function handleSave(mode: "DRAFT" | "SUBMIT") {
    if (submitting) return;
    setAttempted(true);
    if (Object.keys(errors).length) {
      const firstError = Object.keys(errors)[0];
      document.getElementById(firstError)?.focus();
      return;
    }
    setSubmittingAction(mode);
    setErrorMessage("");

    let createdId: string | null = null;
    try {
      const response = await createRecruiterJob(normalizeRecruiterJobForm(values));
      createdId = response.data.id;

      if (mode === "SUBMIT") {
        await submitJobForApproval(createdId);
        notify({
          tone: "success",
          message: `Đã tạo tin “${response.data.title}” và gửi quản trị viên duyệt.`,
        });
      } else {
        notify({
          tone: "success",
          message: `Đã lưu bản nháp “${response.data.title}”.`,
        });
      }

      router.push(`/recruiter/jobs/${encodeURIComponent(createdId)}?tab=details`);
    } catch (reason: unknown) {
      const message = toUserMessage(reason);
      if (createdId && mode === "SUBMIT") {
        notify({
          tone: "error",
          message: `Đã lưu bản nháp nhưng chưa thể gửi duyệt (${message}). Hãy gửi lại tại trang chỉnh sửa.`,
        });
        router.push(`/recruiter/jobs/${encodeURIComponent(createdId)}/edit`);
        return;
      }
      setErrorMessage(message);
      notify({ tone: "error", message: `Chưa lưu được tin tuyển dụng. ${message}` });
      setSubmittingAction(null);
    }
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void handleSave("SUBMIT");
  }

  return (
    <main>
      <PageHeader
        eyebrow="TIN TUYỂN DỤNG"
        title="Tạo tin tuyển dụng"
        description="Điền đầy đủ thông tin để gửi duyệt ngay hoặc lưu bản nháp chỉnh sửa sau."
      />

      <Form className="panel form-grid" noValidate onSubmit={submit}>
        <div className="field span-2">
          <label className="label" htmlFor="title">Tên vị trí</label>
          <input id="title" className="input" disabled={submitting} value={values.title} onChange={(event) => change("title", event.target.value)} aria-invalid={attempted && !!errors.title} aria-describedby={attempted && errors.title ? "title-error" : undefined} placeholder="Ví dụ: Senior Frontend Developer" />
          <ErrorMessage kind="field" id="title-error">{attempted && errors.title ? <>{errors.title}</> : null}</ErrorMessage>
        </div>
        <div className="field">
          <label className="label" htmlFor="location">Địa điểm</label>
          <input id="location" className="input" disabled={submitting} value={values.location} onChange={(event) => change("location", event.target.value)} aria-invalid={attempted && !!errors.location} aria-describedby={attempted && errors.location ? "location-error" : undefined} />
          <ErrorMessage kind="field" id="location-error">{attempted && errors.location ? <>{errors.location}</> : null}</ErrorMessage>
        </div>
        <div className="field">
          <label className="label" htmlFor="jobType">Hình thức</label>
          <Select id="jobType" className="select" disabled={submitting} value={values.jobType} onChange={(event) => change("jobType", event.target.value as RecruiterJobFormValues["jobType"])}>
            <option value="FULL_TIME">Toàn thời gian</option>
            <option value="PART_TIME">Bán thời gian</option>
            <option value="REMOTE">Làm việc từ xa</option>
            <option value="INTERNSHIP">Thực tập</option>
          </Select>
        </div>
        <div className="field">
          <label className="label" htmlFor="experienceYears">Số năm kinh nghiệm</label>
          <input id="experienceYears" className="input" type="number" min="0" max="60" step="1" disabled={submitting} value={values.experienceYears} onChange={(event) => change("experienceYears", event.target.value)} aria-invalid={attempted && !!errors.experienceYears} aria-describedby={attempted && errors.experienceYears ? "experienceYears-error" : undefined} />
          <ErrorMessage kind="field" id="experienceYears-error">{attempted && errors.experienceYears ? <>{errors.experienceYears}</> : null}</ErrorMessage>
        </div>
        <div className="field">
          <label className="label" htmlFor="quantity">Số lượng tuyển</label>
          <input id="quantity" className="input" type="number" min="1" max="10000" step="1" disabled={submitting} value={values.quantity} onChange={(event) => change("quantity", event.target.value)} aria-invalid={attempted && !!errors.quantity} aria-describedby={attempted && errors.quantity ? "quantity-error" : undefined} />
          <ErrorMessage kind="field" id="quantity-error">{attempted && errors.quantity ? <>{errors.quantity}</> : null}</ErrorMessage>
        </div>
        <div className="field">
          <label className="label" htmlFor="deadline">Hạn nộp</label>
          <input id="deadline" className="input" type="date" disabled={submitting} value={values.deadline} onChange={(event) => change("deadline", event.target.value)} aria-invalid={attempted && !!errors.deadline} aria-describedby={attempted && errors.deadline ? "deadline-error" : undefined} />
          <ErrorMessage kind="field" id="deadline-error">{attempted && errors.deadline ? <>{errors.deadline}</> : null}</ErrorMessage>
        </div>
        <div className="field">
          <span className="label">Chính sách lương</span>
          <label className="row"><MotionCheckbox disabled={submitting} checked={values.isNegotiable} onChange={(event) => change("isNegotiable", event.target.checked)} /> Thỏa thuận khi phỏng vấn</label>
        </div>
        <div className="field">
          <label className="label" htmlFor="currency">Đơn vị tiền tệ</label>
          <input id="currency" className="input" maxLength={3} value={values.currency} disabled={submitting} onChange={(event) => change("currency", event.target.value.toUpperCase())} aria-invalid={attempted && !!errors.currency} aria-describedby={attempted && errors.currency ? "currency-error" : "currency-help"} />
          <ErrorMessage kind="field" id="currency-error" hint={<span id="currency-help" className="help">Mã tiền tệ, ví dụ VND hoặc USD.</span>}>{attempted && errors.currency ? <>{errors.currency}</> : null}</ErrorMessage>
        </div>
        {!values.isNegotiable ? (
          <>
            <div className="field">
              <label className="label" htmlFor="salary">Lương tối thiểu</label>
              <input id="salary" className="input" inputMode="decimal" disabled={submitting} value={values.salaryMin} onChange={(event) => change("salaryMin", event.target.value)} aria-invalid={attempted && !!errors.salary} aria-describedby={attempted && errors.salary ? "salary-error" : undefined} placeholder="18000000" />
            </div>
            <div className="field">
              <label className="label" htmlFor="salaryMax">Lương tối đa</label>
              <input id="salaryMax" className="input" inputMode="decimal" disabled={submitting} value={values.salaryMax} onChange={(event) => change("salaryMax", event.target.value)} aria-invalid={attempted && !!errors.salary} aria-describedby={attempted && errors.salary ? "salary-error" : undefined} placeholder="25000000" />
              <ErrorMessage kind="field" id="salary-error">{attempted && errors.salary ? <>{errors.salary}</> : null}</ErrorMessage>
            </div>
          </>
        ) : null}
        <div className="field span-2">
          <label className="label" htmlFor="skills">Kỹ năng, phân tách bằng dấu phẩy</label>
          <input id="skills" className="input" disabled={submitting} value={values.skills} onChange={(event) => change("skills", event.target.value)} aria-invalid={attempted && !!errors.skills} aria-describedby={attempted && errors.skills ? "skills-error" : undefined} />
          <ErrorMessage kind="field" id="skills-error">{attempted && errors.skills ? <>{errors.skills}</> : null}</ErrorMessage>
        </div>
        <div className="field span-2">
          <label className="label" htmlFor="description">Mô tả công việc</label>
          <textarea id="description" className="textarea resize-none" rows={7} disabled={submitting} value={values.description} onChange={(event) => change("description", event.target.value)} aria-invalid={attempted && !!errors.description} aria-describedby={attempted && errors.description ? "description-error" : undefined} />
          <ErrorMessage kind="field" id="description-error">{attempted && errors.description ? <>{errors.description}</> : null}</ErrorMessage>
        </div>
        <div className="field span-2">
          <label className="label" htmlFor="requirements">Yêu cầu ứng viên</label>
          <textarea id="requirements" className="textarea resize-none" rows={6} disabled={submitting} value={values.requirements} onChange={(event) => change("requirements", event.target.value)} aria-invalid={attempted && !!errors.requirements} aria-describedby={attempted && errors.requirements ? "requirements-error" : undefined} />
          <ErrorMessage kind="field" id="requirements-error">{attempted && errors.requirements ? <>{errors.requirements}</> : null}</ErrorMessage>
        </div>
        <div className="field span-2">
          <label className="label" htmlFor="benefits">Quyền lợi</label>
          <textarea id="benefits" className="textarea resize-none" rows={4} disabled={submitting} value={values.benefits} onChange={(event) => change("benefits", event.target.value)} aria-invalid={attempted && !!errors.benefits} aria-describedby={attempted && errors.benefits ? "benefits-error" : undefined} />
          <ErrorMessage kind="field" id="benefits-error">{attempted && errors.benefits ? <>{errors.benefits}</> : null}</ErrorMessage>
        </div>
        <ErrorMessage kind="form">{attempted && Object.keys(errors).length > 0 ? <>Kiểm tra lại {Object.keys(errors).length} nhóm thông tin chưa hợp lệ.</> : null}</ErrorMessage>
        <ErrorMessage kind="form">{errorMessage ? <>Chưa lưu được tin tuyển dụng. {errorMessage}</> : null}</ErrorMessage>
        <div className="span-2 btn-group">
          <button
            className="btn btn-primary"
            type="submit"
            disabled={submitting}
            aria-busy={submittingAction === "SUBMIT"}
          >
            {submittingAction === "SUBMIT" ? "Đang gửi duyệt…" : "Lưu & gửi duyệt"}
          </button>
          <button
            className="btn"
            type="button"
            disabled={submitting}
            aria-busy={submittingAction === "DRAFT"}
            onClick={() => void handleSave("DRAFT")}
          >
            {submittingAction === "DRAFT" ? "Đang lưu nháp…" : "Lưu bản nháp"}
          </button>
          <Link className="btn" href="/recruiter/jobs">Hủy</Link>
        </div>
      </Form>
    </main>
  );
}
