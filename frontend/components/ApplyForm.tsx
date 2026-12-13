"use client";

import { ErrorMessage } from "@/components/ErrorMessage";
import { Form } from "@/components/Form";
import { Select } from "@/components/Select";
import { StatusBadge } from "@/components/ui";
import { applicationStatusLabel } from "@/lib/recruitmentLabels";
import { formatApplicationDate } from "@/lib/applicationStateMachine";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { CheckCircle2, ArrowUpRight } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { applicationCooldownView } from "../lib/applicationCooldown";
import { ApiClientError, toUserMessage } from "../lib/apiClient";
import {
  getActiveCandidateCvs,
  getApplications,
  isDemoPerson2Api,
  submitCandidateApplication,
  type ActiveCandidateCv,
  type CandidateApplication,
} from "../lib/person2Api";
import { useCurrentAccount } from "./SessionGate";
import { InlineAlert } from "@/components/InlineAlert";

type ApplicationSource = "SEARCH" | "AI_RECOMMENDATION" | "COMPANY_PAGE" | "SHARED_LINK" | "OTHER";

const ACTIVE_APPLICATION_STATUSES = new Set<CandidateApplication["status"]>([
  "APPLIED",
  "REVIEWING",
  "INTERVIEW",
  "OFFER",
  "HIRED",
]);

export function ApplyForm({ jobId, source = "SEARCH", onJobUnavailable }: {
  jobId: string;
  source?: ApplicationSource;
  onJobUnavailable: () => void;
}) {
  const account = useCurrentAccount();
  const [cvs, setCvs] = useState<ActiveCandidateCv[]>([]);
  const [cvId, setCvId] = useState("");
  const [coverLetter, setCoverLetter] = useState("");
  const [loading, setLoading] = useState(true);
  const [cvError, setCvError] = useState("");
  const [reload, setReload] = useState(0);
  const [pending, setPending] = useState(false);
  const [existingApplication, setExistingApplication] = useState<CandidateApplication | null>(null);
  const [submittedApplication, setSubmittedApplication] = useState<{ id?: string; status: CandidateApplication["status"] } | null>(null);
  const [responseError, setResponseError] = useState<unknown>(null);
  const [message, setMessage] = useState("");
  const locked = useRef(false);

  useEffect(() => {
    if (!isDemoPerson2Api && account?.role !== "CANDIDATE") { setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true);
    setCvError("");
    setExistingApplication(null);
    setSubmittedApplication(null);

    const loadCvs = getActiveCandidateCvs(controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return;
        setCvs(response.data);
        setCvId((current) =>
          response.data.some((cv) => cv.id === current)
            ? current
            : (response.data.find((cv) => cv.isDefault) ?? response.data[0])?.id ?? "",
        );
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setCvError(toUserMessage(reason));
      });

    const loadExisting = getApplications(undefined, controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return;
        const activeMatch = response.data.find(
          (item) => item.jobId === jobId && ACTIVE_APPLICATION_STATUSES.has(item.status),
        );
        setExistingApplication(activeMatch ?? null);
      })
      .catch(() => {
        // Non-blocking: backend still enforces duplicate application rules on submit.
      });

    void Promise.all([loadCvs, loadExisting]).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [account?.id, account?.role, jobId, reload]);

  if (!isDemoPerson2Api && account?.role !== "CANDIDATE") return (
    <section id="apply">
      <p>{account ? "Chỉ tài khoản ứng viên có thể gửi hồ sơ." : "Đăng nhập bằng tài khoản ứng viên để chọn CV và gửi hồ sơ."}</p>
      {!account ? <Link className="btn btn-primary" href={`/login?returnTo=${encodeURIComponent(`/candidate/jobs/${jobId}?source=${source}`)}`}>Đăng nhập để ứng tuyển</Link> : null}
    </section>
  );

  const activeApplied = existingApplication ?? submittedApplication;
  const isAlreadyApplied = responseError instanceof ApiClientError && responseError.code === "ACTIVE_APPLICATION_EXISTS";

  if (activeApplied || isAlreadyApplied) {
    const status = activeApplied?.status ?? "APPLIED";
    const detailHref = existingApplication?.id
      ? `/candidate/applications/${existingApplication.id}`
      : submittedApplication?.id
      ? `/candidate/applications/${submittedApplication.id}`
      : "/candidate/applications";
    return (
      <div
        id="apply"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 12,
          padding: 16,
          borderRadius: 10,
          background: "#f0fdf4",
          border: "1px solid #bbf7d0",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8, color: "#14532d", fontWeight: 600 }}>
            <CheckCircle2 size={18} aria-hidden="true" />
            <span>Bạn đã ứng tuyển vị trí này</span>
          </div>
          <StatusBadge status={status}>{applicationStatusLabel(status)}</StatusBadge>
        </div>
        <p style={{ margin: 0, fontSize: 13.5, color: "#166534", lineHeight: 1.5 }}>
          {existingApplication?.createdAt
            ? `Hồ sơ đã nộp lúc ${formatApplicationDate(existingApplication.createdAt)} và đang được nhà tuyển dụng theo dõi.`
            : "Hồ sơ của bạn đã được gửi thành công và đang chờ nhà tuyển dụng xem xét."}
        </p>
        <div>
          <Link className="btn btn-primary" href={detailHref}>
            Xem chi tiết đơn <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </div>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current || loading || cvError) return;
    if (!cvId || !cvs.some((cv) => cv.id === cvId)) {
      setMessage("Vui lòng chọn CV đang hoạt động."); document.getElementById("apply-cv")?.focus(); return;
    }
    locked.current = true; setPending(true); setMessage("");
    try {
      const response = await submitCandidateApplication({ jobId, cvId, coverLetter, source });
      setSubmittedApplication({ id: response.data.id, status: response.data.status });
      setResponseError(null);
    } catch (reason) {
      if (reason instanceof ApiClientError && ["JOB_NOT_ACCEPTING_APPLICATIONS", "JOB_NOT_FOUND"].includes(reason.code)) {
        onJobUnavailable();
      } else {
        setResponseError(reason);
      }
    }
    finally { locked.current = false; setPending(false); }
  }
  const cooldown = applicationCooldownView(responseError);
  return (
    <Form className="form-stack" id="apply" noValidate onSubmit={submit}>
      <div className="field">
        <label className="label" htmlFor="apply-cv">CV dùng để ứng tuyển</label>
        <Select id="apply-cv" className="select" value={cvId} disabled={loading || pending} onChange={(event) => { setCvId(event.target.value); setMessage(""); }} aria-describedby="apply-cv-help apply-cv-error" aria-invalid={!!message}>
          <option value="">{loading ? "Đang tải CV…" : "Chọn CV"}</option>
          {cvs.map((cv) => <option key={cv.id} value={cv.id}>{cv.title}{cv.isDefault ? " · Mặc định" : ""}</option>)}
        </Select>
        <ErrorMessage kind="field" id="apply-cv-error">{message || null}</ErrorMessage>
        <span id="apply-cv-help" className="help">Chỉ hiển thị CV còn hoạt động thuộc tài khoản của bạn.</span>
        {!loading && !cvError && cvs.length === 0 ? <InlineAlert variant="info">Bạn chưa có CV hoạt động. <Link href="/candidate/profile/cvs">Xem hướng dẫn chuẩn bị CV</Link></InlineAlert> : null}
      </div>
      <div className="field">
        <label className="label" htmlFor="apply-note">Thư ứng tuyển (tùy chọn)</label>
        <textarea id="apply-note" className="textarea resize-none" rows={4} maxLength={2000} value={coverLetter} disabled={pending} onChange={(event) => setCoverLetter(event.target.value)} />
        <span className="help">Tối đa 2.000 ký tự.</span>
      </div>
      <p className="help">Kiểm tra CV và thư ứng tuyển trước khi gửi.</p>
      <ErrorMessage kind="form">{cvError ? <>{cvError} <button className="btn" type="button" onClick={() => setReload((value) => value + 1)}>Tải lại CV</button></> : null}</ErrorMessage>
      <ErrorMessage kind="form">{responseError && !cooldown ? <>Chưa gửi được hồ sơ. {toUserMessage(responseError)}</> : null}</ErrorMessage>
      <button className="btn btn-primary" type="submit" disabled={loading || !!cvError || !cvId || pending || cooldown !== null} aria-busy={pending}>
        {pending ? "Đang gửi…" : "Gửi ứng tuyển"}
      </button>
      {cooldown ? <InlineAlert variant="warning">
        <strong>{cooldown.title}</strong><p>{cooldown.description}</p>
        <time dateTime={cooldown.eligibleAt}>Có thể nộp lại: {cooldown.eligibleAtLabel}</time>
      </InlineAlert> : null}
    </Form>
  );
}
