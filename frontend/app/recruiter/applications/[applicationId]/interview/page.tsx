"use client";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Form } from "@/components/Form";
import { ItemActionGroup } from "@/components/ItemActionGroup";
import { Select } from "@/components/Select";
import { RefreshButton } from "@/components/RefreshButton";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { CalendarCheck2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { InterviewSummary } from "@/components/InterviewSummary";
import { ConfirmationDialog } from "@/components/ConfirmationDialog";
import { PageHeader, ErrorState, LoadingState } from "@/components/ui";
import { getApplicationDetail, type CandidateApplication } from "@/lib/person2Api";
import { interviewActions, currentInterview } from "@/lib/interviewWorkflow";
import { endInterview, feedbackConclusionLabel, getInterviewFeedback, interviewStartGmt7, interviewScheduleError, interviewModeLabel, listApplicationInterviews, rescheduleInterviewByRecruiter, scheduleInterview, submitInterviewFeedback, type FeedbackConclusion, type Interview, type InterviewFeedback, type InterviewMode, type ScheduleInterview } from "@/lib/interviewApi";
import { ApiClientError, toUserMessage } from "@/lib/apiClient";
import styles from "@/components/InterviewWorkspace.module.css";
import { InlineAlert } from "@/components/InlineAlert";

export default function ScheduleInterviewPage({ params }: { params: { applicationId: string } }) {
  const [application, setApplication] = useState<CandidateApplication | null>(null);
  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [editing, setEditing] = useState<Interview | null>(null);
  const [mode, setMode] = useState<InterviewMode>("ONLINE");
  const [start, setStart] = useState("");
  const [duration, setDuration] = useState(45);
  const [location, setLocation] = useState("");
  const [notes, setNotes] = useState("");
  const [feedback, setFeedback] = useState<InterviewFeedback | null>(null);
  const [feedbackLoaded, setFeedbackLoaded] = useState(false);
  const [editingFeedback, setEditingFeedback] = useState(false);
  const [fbTechnical, setFbTechnical] = useState(8);
  const [fbCommunication, setFbCommunication] = useState(8);
  const [fbAttitude, setFbAttitude] = useState(8);
  const [fbCultureFit, setFbCultureFit] = useState(8);
  const [fbConclusion, setFbConclusion] = useState<Extract<FeedbackConclusion, "PASS" | "FAIL">>("PASS");
  const [fbComment, setFbComment] = useState("");
  const [fbPending, setFbPending] = useState(false);
  const [fbError, setFbError] = useState("");
  const [fbNotice, setFbNotice] = useState("");
  const [endConfirmOpen, setEndConfirmOpen] = useState(false);
  const [endPending, setEndPending] = useState(false);
  const [endError, setEndError] = useState("");
  const locked = useRef(false);
  const identity = useRef<{ fingerprint: string; id: string } | null>(null);
  const editorRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setLoadError("");
    Promise.all([getApplicationDetail(params.applicationId, controller.signal), listApplicationInterviews(params.applicationId, null, controller.signal)])
      .then(([app, list]) => {
        if (controller.signal.aborted) return;
        setApplication(app.data); setInterviews(list.data.items); setNextCursor(list.data.nextCursor); setEditing(null);
      }).catch(cause => { if (!controller.signal.aborted) setLoadError(toUserMessage(cause)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [params.applicationId, reload]);
  useEffect(() => {
    if (!editing) return;
    editorRef.current?.scrollIntoView({ block: "start" });
    editorRef.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
  }, [editing]);

  const current = currentInterview(interviews);
  const currentId = current?.id ?? null;
  useEffect(() => {
    if (!currentId) {
      setFeedback(null);
      setFeedbackLoaded(false);
      return;
    }
    const controller = new AbortController();
    setFeedbackLoaded(false);
    getInterviewFeedback(currentId, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setFeedback(res.data);
        setFbTechnical(res.data.criteriaScores.technical);
        setFbCommunication(res.data.criteriaScores.communication);
        setFbAttitude(res.data.criteriaScores.attitude);
        setFbCultureFit(res.data.criteriaScores.cultureFit);
        setFbComment(res.data.comment);
        if (res.data.conclusion === "PASS" || res.data.conclusion === "FAIL") {
          setFbConclusion(res.data.conclusion);
        }
        setEditingFeedback(false);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        if (cause instanceof ApiClientError && (cause.code === "INTERVIEW_FEEDBACK_NOT_FOUND" || cause.status === 404)) {
          setFeedback(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setFeedbackLoaded(true);
      });
    return () => controller.abort();
  }, [currentId, reload]);

  const eligible = application?.status === "INTERVIEW";
  const canCreate = eligible && !nextCursor && (!current || interviews.every(iv => iv.status === "CANCELLED"));
  const showForm = canCreate || !!editing;
  function edit(iv: Interview) {
    setStart(new Date(Date.parse(iv.scheduledStart) + 7 * 3600000).toISOString().slice(0, 16));
    setDuration(iv.durationMinutes); setMode(iv.mode); setLocation(iv.location ?? ""); setNotes(iv.notes ?? "");
    setEditing(iv); setError(""); setNotice(""); identity.current = null;
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (locked.current || !eligible || (!canCreate && !editing)) return;
    setNotice("");
    try {
      const scheduledStart = interviewStartGmt7(start);
      const delta = Date.parse(scheduledStart) - Date.now();
      if (delta <= 0 || delta > 365 * 24 * 3600_000) throw new Error("Chọn ngày giờ trong tương lai, không quá 365 ngày.");
      if (mode === "OFFLINE" && !location.trim()) throw new Error("Nhập địa điểm phỏng vấn trực tiếp.");
      if (/[\u0000-\u001f\u007f-\u009f]/.test(location + notes)) throw new Error("Địa điểm và lời nhắn cần viết trên một dòng.");
      const payload: Omit<ScheduleInterview, "requestId"> = { applicationId: params.applicationId, roundNumber: 1, scheduledStart, timeZone: "Asia/Ho_Chi_Minh", durationMinutes: duration, mode, location: mode === "OFFLINE" ? location.trim() : null, notes: notes.trim() || null };
      const fingerprint = JSON.stringify({ editingId: editing?.id ?? null, ...payload });
      if (identity.current?.fingerprint !== fingerprint) identity.current = { fingerprint, id: crypto.randomUUID() };
      locked.current = true; setPending(true);
      const response = editing
        ? await rescheduleInterviewByRecruiter(editing.id, {
            scheduledStart,
            timeZone: "Asia/Ho_Chi_Minh",
            durationMinutes: duration,
            mode,
            location: mode === "OFFLINE" ? location.trim() : null,
            notes: notes.trim() || null,
            requestId: identity.current.id,
            reason: "Nhà tuyển dụng cập nhật lịch phỏng vấn",
          })
        : await scheduleInterview({ ...payload, requestId: identity.current.id });
      setInterviews(previous => [...previous.map(iv => editing?.id === iv.id ? { ...iv, status: "CANCELLED" } : iv).filter(iv => iv.id !== response.data.id), response.data]);
      setEditing(null); identity.current = null; setNow(Date.now());
      setNotice("Đã gửi lịch phỏng vấn. Đang chờ ứng viên xác nhận.");
      setError("");
    } catch (cause) { setError(interviewScheduleError(cause)); }
    finally { locked.current = false; setPending(false); }
  }
  async function loadMore() {
    if (!nextCursor || locked.current) return;
    locked.current = true; setPending(true); setError("");
    try {
      const response = await listApplicationInterviews(params.applicationId, nextCursor);
      setInterviews(previous => [...new Map([...previous, ...response.data.items].map(iv => [iv.id, iv])).values()]);
      setNextCursor(response.data.nextCursor);
    } catch (cause) { setError(toUserMessage(cause)); }
    finally { locked.current = false; setPending(false); }
  }

  async function submitFeedbackForm(event: FormEvent) {
    event.preventDefault();
    if (!current || fbPending) return;
    const comment = fbComment.trim();
    if (!comment || comment.length > 4000) {
      setFbError("Nhập nhận xét buổi phỏng vấn (1–4.000 ký tự).");
      return;
    }
    const scores = [fbTechnical, fbCommunication, fbAttitude, fbCultureFit];
    if (scores.some((score) => !Number.isInteger(score) || score < 1 || score > 10)) {
      setFbError("Các điểm tiêu chí phải là số nguyên từ 1 đến 10.");
      return;
    }
    const overallScore = Number(((fbTechnical + fbCommunication + fbAttitude + fbCultureFit) / 4).toFixed(2));
    setFbPending(true);
    setFbNotice("");
    try {
      const response = await submitInterviewFeedback(current.id, {
        criteriaScores: {
          technical: fbTechnical,
          communication: fbCommunication,
          attitude: fbAttitude,
          cultureFit: fbCultureFit,
        },
        overallScore,
        comment,
        conclusion: fbConclusion,
      });
      setFeedback(response.data);
      setEditingFeedback(false);
      setFbNotice(
        fbConclusion === "PASS"
          ? "Đã lưu kết quả Đạt. Buổi phỏng vấn hoàn tất — bạn có thể gửi thư mời nhận việc."
          : "Đã lưu kết quả Chưa phù hợp. Bạn có thể từ chối hồ sơ kèm lý do ở trang chi tiết."
      );
      setReload((value) => value + 1);
      setFbError("");
    } catch (cause) {
      setFbError(interviewScheduleError(cause));
    } finally {
      setFbPending(false);
    }
  }

  async function handleEndInterview() {
    if (!current || endPending) return;
    setEndPending(true);
    setEndError("");
    setNotice("");
    try {
      const response = await endInterview(current.id);
      setInterviews((previous) =>
        previous.map((iv) => (iv.id === response.data.id ? { ...iv, ...response.data } : iv)),
      );
      setEndConfirmOpen(false);
      setEditing(null);
      setNotice("Đã kết thúc buổi phỏng vấn. Bạn có thể ghi nhận kết quả đánh giá ngay bây giờ.");
    } catch (cause) {
      setEndError(interviewScheduleError(cause));
    } finally {
      setEndPending(false);
    }
  }

  if (loading) return <main><LoadingState label="Đang tải lịch phỏng vấn" /></main>;
  if (loadError || !application) return <main><ErrorState message={loadError || "Không tìm thấy hồ sơ."} onRetry={() => setReload(value => value + 1)} /></main>;
  const actions = current ? interviewActions(current, now) : null;
  const history = interviews.filter(iv => iv.id !== current?.id);
  const showFeedbackCard = Boolean(current && current.status !== "CANCELLED" && current.status !== "NO_SHOW");

  return <main className={styles.page}>
    <ConfirmationDialog
      open={endConfirmOpen}
      title="Kết thúc buổi phỏng vấn?"
      description="Buổi phỏng vấn sẽ được đánh dấu hoàn tất và đóng phòng trực tuyến (nếu đang mở). Sau đó bạn có thể chấm điểm và gửi thư mời nhận việc hoặc từ chối hồ sơ."
      confirmLabel="Kết thúc phỏng vấn"
      pending={endPending}
      error={endError}
      onConfirm={() => void handleEndInterview()}
      onCancel={() => {
        if (!endPending) {
          setEndConfirmOpen(false);
          setEndError("");
        }
      }}
    />
    <PageHeader eyebrow="TUYỂN DỤNG · PHỎNG VẤN" title="Lịch phỏng vấn" description={application.jobTitle}
      action={<div className="btn-group"><RefreshButton loading={pending} onClick={() => setReload(value => value + 1)} /><Link className="btn" href={`/recruiter/applications/${params.applicationId}`}>Về hồ sơ</Link></div>} />
    {!current ? <div className={styles.intro}><CalendarCheck2 size={28} /><div><strong>Một buổi phỏng vấn, một lịch hẹn</strong><p>Chọn một ngày giờ và gửi lịch. Ứng viên xác nhận tham gia là hoàn tất việc đặt lịch.</p></div></div> : null}
    {notice ? <InlineAlert variant="success">{notice}</InlineAlert> : null}

    <div className={showForm ? styles.workspace : styles.singleWorkspace}>
      <section className={styles.history} aria-label="Lịch phỏng vấn hiện tại">
        <div className={!showForm && showFeedbackCard ? styles.twoColumnGrid : styles.history}>
          {current ? <article className={styles.card}>
            <InterviewSummary interview={current} title="Lịch đã gửi" recruiter now={now} inactive={!eligible} />
            <div className={styles.actions}>
              {eligible && actions?.reschedule && !editing ? <ItemActionGroup label="lịch hẹn" disabled={pending || endPending} onEdit={() => edit(current)} /> : null}
              {eligible && actions?.join ? <Link className="btn btn-primary" href={`/recruiter/applications/${params.applicationId}/interview/room?interviewId=${current.id}`}>Vào phòng phỏng vấn</Link> : null}
              {eligible && actions?.end ? (
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={pending || endPending}
                  onClick={() => {
                    setEndError("");
                    setEndConfirmOpen(true);
                  }}
                >
                  Kết thúc phỏng vấn
                </button>
              ) : null}
            </div>
          </article> : <section className={styles.card}><CalendarCheck2 size={32} /><h2 className={styles.sectionTitle}>Chưa có lịch phỏng vấn</h2><p className={styles.copy}>Điền thời gian và thông tin buổi hẹn để gửi cho ứng viên. Mỗi hồ sơ chỉ có một vòng phỏng vấn.</p></section>}
          {showFeedbackCard ? (
            <article className={styles.card} aria-label="Kết quả buổi phỏng vấn">
              <div className="section-head row-between" style={{ marginBottom: 0 }}>
                <h2 className={styles.sectionTitle}>Kết quả buổi phỏng vấn</h2>
                {feedback && eligible && !editingFeedback ? (
                  <button className="btn" type="button" disabled={fbPending} onClick={() => { setEditingFeedback(true); setFbError(""); setFbNotice(""); }}>
                    Cập nhật đánh giá
                  </button>
                ) : null}
              </div>
              {fbNotice ? <InlineAlert variant="success">{fbNotice}</InlineAlert> : null}

              {feedback && !editingFeedback ? (
                <div className={styles.feedbackBody}>
                  <div className={styles.feedbackSummaryRow}>
                    <span className={styles.feedbackConclusion}>
                      {feedbackConclusionLabel(feedback.conclusion)}
                    </span>
                    <span className={styles.feedbackScorePill}>
                      {feedback.overallScore}<span>/10</span>
                    </span>
                  </div>
                  <div className={styles.feedbackCriteriaGrid}>
                    <div className={styles.feedbackCriterion}><span>Kỹ thuật</span><strong>{feedback.criteriaScores.technical}/10</strong></div>
                    <div className={styles.feedbackCriterion}><span>Giao tiếp</span><strong>{feedback.criteriaScores.communication}/10</strong></div>
                    <div className={styles.feedbackCriterion}><span>Thái độ</span><strong>{feedback.criteriaScores.attitude}/10</strong></div>
                    <div className={styles.feedbackCriterion}><span>Văn hóa</span><strong>{feedback.criteriaScores.cultureFit}/10</strong></div>
                  </div>
                  <div className={styles.feedbackCommentBox}>
                    <span className={styles.feedbackCommentLabel}>Nhận xét</span>
                    <p className={styles.feedbackCommentText}>{feedback.comment}</p>
                  </div>
                  {eligible && feedback.conclusion === "PASS" ? (
                    <div className={styles.actions}>
                      <Link className="btn btn-primary" href={`/recruiter/applications/${params.applicationId}/offer`}>
                        Soạn thư mời nhận việc
                      </Link>
                    </div>
                  ) : null}
                </div>
              ) : eligible && actions?.feedback ? (
                <Form className="form-stack" onSubmit={submitFeedbackForm}>
                  <p className="help">Đánh giá buổi phỏng vấn để hoàn tất vòng phỏng vấn. Chỉ ứng viên có kết luận Đạt mới đủ điều kiện gửi thư mời nhận việc.</p>
                  <div className="form-grid">
                    <label className="field">Kỹ thuật (1–10)<input className="input" type="number" min={1} max={10} required disabled={fbPending} value={fbTechnical} onChange={(e) => setFbTechnical(Number(e.target.value))} /></label>
                    <label className="field">Giao tiếp (1–10)<input className="input" type="number" min={1} max={10} required disabled={fbPending} value={fbCommunication} onChange={(e) => setFbCommunication(Number(e.target.value))} /></label>
                    <label className="field">Thái độ (1–10)<input className="input" type="number" min={1} max={10} required disabled={fbPending} value={fbAttitude} onChange={(e) => setFbAttitude(Number(e.target.value))} /></label>
                    <label className="field">Phù hợp văn hóa (1–10)<input className="input" type="number" min={1} max={10} required disabled={fbPending} value={fbCultureFit} onChange={(e) => setFbCultureFit(Number(e.target.value))} /></label>
                  </div>
                  <label className="field">
                    Kết luận phỏng vấn
                    <Select className="select" value={fbConclusion} disabled={fbPending} onChange={(e) => setFbConclusion(e.target.value as "PASS" | "FAIL")}>
                      <option value="PASS">Đạt — Cho phép gửi thư mời nhận việc</option>
                      <option value="FAIL">Chưa phù hợp — Không đạt vòng phỏng vấn</option>
                    </Select>
                  </label>
                  <label className="field">
                    Nhận xét chi tiết
                    <textarea className="textarea resize-none" rows={3} required maxLength={4000} disabled={fbPending} placeholder="Ghi nhận năng lực chuyên môn, khả năng phối hợp và kết luận sau phỏng vấn..." value={fbComment} onChange={(e) => setFbComment(e.target.value)} />
                  </label>
                  <ErrorMessage kind="form">{fbError ? <>{fbError}</> : null}</ErrorMessage>
                  <div className="btn-group">
                    <button className="btn btn-primary" type="submit" disabled={fbPending}>{fbPending ? "Đang lưu…" : "Lưu kết quả phỏng vấn"}</button>
                    {editingFeedback ? <button className="btn" type="button" disabled={fbPending} onClick={() => { setEditingFeedback(false); setFbError(""); }}>Hủy</button> : null}
                  </div>
                </Form>
              ) : feedbackLoaded ? (
                <p className={styles.guidance}>
                  {current?.status === "RESCHEDULE_REQUESTED"
                    ? "Lịch phỏng vấn đang chờ điều chỉnh, chưa thể đánh giá kết quả."
                    : !eligible
                    ? "Hồ sơ không còn ở bước Phỏng vấn nên không thể cập nhật kết quả mới."
                    : "Có thể ghi nhận kết quả phỏng vấn (Đạt / Chưa phù hợp) sau khi đến giờ bắt đầu buổi hẹn."}
                </p>
              ) : null}
            </article>
          ) : null}
        </div>
        {!eligible ? <p className={styles.guidance}>Hồ sơ hiện không ở bước Phỏng vấn. Bạn có thể xem lịch đã lưu, nhưng không thể gửi hoặc sửa lịch.</p> : null}
        {history.length ? <details className={styles.card}><summary>Lịch sử thay đổi ({history.length})</summary><div className={styles.history}>{history.map(iv => <article className={styles.archived} key={iv.id}><InterviewSummary interview={iv} recruiter now={now} inactive={!eligible} /></article>)}</div></details> : null}
        {nextCursor ? <button className="btn" type="button" disabled={pending} onClick={() => void loadMore()}>Tải thêm lịch sử</button> : null}
      </section>
      {showForm ? <aside className={styles.editor} ref={editorRef}><Form onSubmit={submit}>
        <h2>{editing ? "Cập nhật lịch hẹn" : "Chọn lịch phỏng vấn"}</h2>
        <p className="help">{editing ? "Ứng viên sẽ xác nhận lại thời gian sau khi bạn lưu thay đổi." : "Chỉ cần chọn một khung giờ phù hợp để gửi lời mời."}</p>
        <label className="field">Ngày giờ phỏng vấn<input className="input" type="datetime-local" required value={start} disabled={pending} onChange={event => setStart(event.target.value)} /></label>
        <label className="field">Thời lượng<Select className="select" value={duration} disabled={pending} onChange={event => setDuration(Number(event.target.value))}>{[30, 45, 60].map(value => <option key={value} value={value}>{value} phút</option>)}</Select></label>
        <label className="field">Hình thức phỏng vấn<Select className="select" value={mode} disabled={pending} onChange={event => setMode(event.target.value as InterviewMode)}>{(["ONLINE", "OFFLINE"] as const).map(value => <option key={value} value={value}>{interviewModeLabel(value)}</option>)}</Select></label>
        {mode === "OFFLINE" ? <label className="field">Địa điểm phỏng vấn<input className="input" required maxLength={500} value={location} disabled={pending} onChange={event => setLocation(event.target.value)} /></label> : <p className="help">Phòng phỏng vấn trực tuyến mở trước giờ hẹn 15 phút.</p>}
        <label className="field">Lời nhắn cho ứng viên (tùy chọn)<input className="input" maxLength={2000} value={notes} disabled={pending} onChange={event => setNotes(event.target.value)} /></label>
        <ErrorMessage kind="form">{error ? <>{error}</> : null}</ErrorMessage>
        <button className="btn btn-primary" type="submit" disabled={pending}>{pending ? "Đang gửi…" : editing ? "Lưu và gửi lại lịch" : "Gửi lịch phỏng vấn"}</button>
        {editing ? <button className="btn" type="button" disabled={pending} onClick={() => { setEditing(null); setError(""); }}>Hủy chỉnh sửa</button> : null}
      </Form></aside> : null}
    </div>
  </main>;
}
