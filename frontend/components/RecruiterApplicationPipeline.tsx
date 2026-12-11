"use client";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Form } from "@/components/Form";
import { DataRegion } from "@/components/DataRegion";


import { Select } from "@/components/Select";
import { applicationStatusLabel } from "@/lib/recruitmentLabels";

import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { FormEvent, useEffect, useRef, useState } from "react";
import { ApiClientError, toUserMessage } from "../lib/apiClient";
import { aiMatchNotReadyView } from "../lib/aiMatchRecovery";
import { prepareConflictSnapshot, type ConflictSnapshot } from "../lib/conflictRecovery";
import { APPLICATION_CONFLICT_FIELDS, type ApplicationConflictDraft } from "../lib/person2ConflictFields";
import { recruiterApplicationActions, validateRecruiterApplicationStatus } from "../lib/applicationStateMachine";
import { normalizeRecruiterApplicationQuery, shouldRestartOffsetApplications, validateRecruiterApplicationFilters, type RecruiterApplicationFilterDraft } from "../lib/recruiterApplicationTable";
import { changeApplicationStatus, getApplicationDetail, getRecruiterApplications, refreshApplicationMatchScore, type CandidateApplication } from "../lib/person2Api";
import { ConflictRecoveryPanel } from "./ConflictRecoveryPanel";
import { EmptyState, ErrorState, LoadingState, StatusBadge } from "./ui";
import { RecruiterCvAccess } from "./RecruiterCvAccess";
import { RecruiterEvaluation } from "./RecruiterEvaluation";
import { createConversation } from "../lib/chatApi";
import { useRouter } from "next/navigation";
import { ApplicationNextStep, ApplicationProgress } from "./ApplicationJourney";
import { ApplicationStageFilter } from "./ApplicationStageFilter";
import { formatApplicationDate } from "../lib/applicationStateMachine";
import {
  User,
  BriefcaseBusiness,
  CalendarDays,
  Sparkles,
  FileText,
  Star,
  MessageSquare,
  RefreshCw,
  ChevronDown,
  Layers,
} from "lucide-react";
import styles from "./RecruiterApplicationPipeline.module.css";
import { InlineAlert } from "@/components/InlineAlert";

const DEFAULT_FILTERS: RecruiterApplicationFilterDraft = {
  status: "ALL",
  appliedFrom: "",
  appliedTo: "",
  skills: "",
  sort: "APPLIED_AT_DESC",
  size: 20,
};

export function RecruiterApplicationPipeline({ jobId }: { jobId?: string }) {
  const [applications, setApplications] = useState<CandidateApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionStatus, setActionStatus] = useState("");
  const [pendingApplicationId, setPendingApplicationId] = useState<string | null>(null);
  const [rejectionReasons, setRejectionReasons] = useState<Record<string, string>>({});
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [reloadKey, setReloadKey] = useState(0);
  const [filterDraft, setFilterDraft] = useState<RecruiterApplicationFilterDraft>(DEFAULT_FILTERS);
  const [filters, setFilters] = useState<RecruiterApplicationFilterDraft>(DEFAULT_FILTERS);
  const [filterError, setFilterError] = useState("");
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [driftNotice, setDriftNotice] = useState("");
  const [matchStates, setMatchStates] = useState<Record<string, { message: string; polling: boolean }>>({});
  const [conflict, setConflict] = useState<ConflictSnapshot<ApplicationConflictDraft, CandidateApplication> | null>(null);
  const [chattingId, setChattingId] = useState<string | null>(null);
  const router = useRouter();
  const expectedTotalRef = useRef<number | null>(null);
  const seenPageIdsRef = useRef<Map<number, Set<string>>>(new Map());
  const applicationsRef = useRef<CandidateApplication[]>([]);
  const matchPollTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    applicationsRef.current = applications;
  }, [applications]);

  useEffect(() => () => {
    matchPollTimersRef.current.forEach((timer) => clearTimeout(timer));
    matchPollTimersRef.current.clear();
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    const query = normalizeRecruiterApplicationQuery(jobId, filters, page);
    getRecruiterApplications(query, controller.signal)
      .then((response) => {
        if (!active) return;
        const actualTotal = Number(response.meta?.total ?? response.data.length);
        const actualTotalPages = Math.max(1, Number(response.meta?.totalPages ?? 1));
        const currentIds = response.data.map((application) => application.id);
        const seenOnOtherPages = new Set(
          [...seenPageIdsRef.current.entries()]
            .filter(([seenPage]) => seenPage !== page)
            .flatMap(([, ids]) => [...ids]),
        );
        if (shouldRestartOffsetApplications({ page, expectedTotal: expectedTotalRef.current, actualTotal, seenIds: seenOnOtherPages, currentIds })) {
          expectedTotalRef.current = null;
          seenPageIdsRef.current = new Map();
          setDriftNotice("Danh sách vừa có hồ sơ mới hoặc thay đổi giữa các trang. CareerHub đã quay về trang đầu để tránh bỏ sót/trùng dữ liệu.");
          setPage(0);
          return;
        }
        if (page === 0) {
          expectedTotalRef.current = actualTotal;
          seenPageIdsRef.current = new Map([[0, new Set(currentIds)]]);
        } else {
          seenPageIdsRef.current.set(page, new Set(currentIds));
        }
        setApplications(response.data);
        setTotal(actualTotal);
        setTotalPages(actualTotalPages);
        setLoading(false);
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
  }, [filters, jobId, page, reloadKey]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validationError = validateRecruiterApplicationFilters(filterDraft);
    if (validationError) {
      setFilterError(validationError);
      return;
    }
    setFilterError("");
    setDriftNotice("");
    expectedTotalRef.current = null;
    seenPageIdsRef.current = new Map();
    setPage(0);
    setFilters({ ...filterDraft });
  }

  function resetFilters() {
    const defaults = { ...DEFAULT_FILTERS };
    setFilterDraft(defaults);
    setFilters(defaults);
    setFilterError("");
    setDriftNotice("");
    expectedTotalRef.current = null;
    seenPageIdsRef.current = new Map();
    setPage(0);
  }

  function selectStage(status: RecruiterApplicationFilterDraft["status"]) {
    const next = { ...filters, status };
    setFilterDraft(next);
    setFilters(next);
    expectedTotalRef.current = null;
    seenPageIdsRef.current = new Map();
    setDriftNotice("");
    setPage(0);
  }

  async function openApplicationConflict(
    error: unknown,
    application: CandidateApplication,
    localDraft: ApplicationConflictDraft,
  ): Promise<boolean> {
    try {
      const snapshot = await prepareConflictSnapshot({
        error,
        localDraft,
        localVersion: application.version,
        reload: async () => (await getApplicationDetail(application.id)).data,
        serverVersion: (server) => server.version,
        fields: APPLICATION_CONFLICT_FIELDS,
      });
      setApplications((current) => current.map((item) => item.id === application.id ? snapshot.server : item));
      setConflict(snapshot);
      setActionError("");
      return true;
    } catch {
      return false;
    }
  }

  async function moveStatus(application: CandidateApplication, targetStatus: CandidateApplication["status"]) {
    if (pendingApplicationId) return;
    const reason = rejectionReasons[application.id];
    const validationError = validateRecruiterApplicationStatus(application.status, targetStatus, reason);
    if (validationError) {
      setValidationErrors((current) => ({ ...current, [application.id]: validationError }));
      return;
    }
    if (application.version === null) {
      setActionError("Chưa xác định được bản cập nhật mới nhất của hồ sơ. Hãy tải lại danh sách.");
      return;
    }
    setPendingApplicationId(application.id);
    setActionError("");
    setActionStatus("");
    setValidationErrors((current) => ({ ...current, [application.id]: "" }));
    try {
      const response = await changeApplicationStatus(application.id, {
        status: targetStatus,
        note: targetStatus === "REJECTED" ? reason : undefined,
        applicationVersion: application.version,
      });
      setApplications((current) => current.map((item) => item.id === application.id ? {
        ...item,
        status: response.data.toStatus,
        version: response.data.version,
        notes: targetStatus === "REJECTED" ? reason?.trim() : item.notes,
      } : item));
      setActionStatus(`Đã chuyển hồ sơ sang ${applicationStatusLabel(response.data.toStatus)}.`);
      setReloadKey((value) => value + 1);
    } catch (requestError: unknown) {
      const recovered = await openApplicationConflict(requestError, application, {
        intent: `Chuyển hồ sơ sang ${applicationStatusLabel(targetStatus)}`,
        targetStatus,
        note: targetStatus === "REJECTED" ? reason?.trim() ?? "" : "",
        applicationVersion: application.version,
      });
      if (!recovered) setActionError(toUserMessage(requestError));
    } finally {
      setPendingApplicationId(null);
    }
  }

  async function refreshMatch(application: CandidateApplication, autoPollOnce = true) {
    if (pendingApplicationId) return;
    if (application.version === null) {
      setActionError("Chưa xác định được bản cập nhật mới nhất của hồ sơ. Hãy tải lại danh sách.");
      return;
    }
    const scheduled = matchPollTimersRef.current.get(application.id);
    if (scheduled) clearTimeout(scheduled);
    matchPollTimersRef.current.delete(application.id);
    setPendingApplicationId(application.id);
    setActionError("");
    setActionStatus("");
    setMatchStates((current) => {
      const next = { ...current };
      delete next[application.id];
      return next;
    });
    try {
      const response = await refreshApplicationMatchScore(application.id, application.version);
      setApplications((current) => current.map((item) => item.id === application.id ? {
        ...item,
        matchScore: response.data.matchScore,
        version: response.data.version,
      } : item));
      setActionStatus(`Đã cập nhật điểm phù hợp cho ${application.candidateName || "ứng viên"}.`);
    } catch (requestError: unknown) {
      const notReady = aiMatchNotReadyView(requestError);
      if (notReady) {
        setMatchStates((current) => ({ ...current, [application.id]: { message: notReady.message, polling: autoPollOnce } }));
        if (autoPollOnce) {
          const timer = setTimeout(() => {
            matchPollTimersRef.current.delete(application.id);
            const latest = applicationsRef.current.find((item) => item.id === application.id);
            setMatchStates((current) => current[application.id] ? {
              ...current,
              [application.id]: { ...current[application.id], polling: false },
            } : current);
            if (latest) void refreshMatch(latest, false);
          }, notReady.pollDelayMs);
          matchPollTimersRef.current.set(application.id, timer);
        }
      } else {
        const recovered = await openApplicationConflict(requestError, application, {
          intent: "Làm mới điểm phù hợp",
          targetStatus: application.status,
          note: "",
          applicationVersion: application.version,
        });
        if (!recovered) setActionError(toUserMessage(requestError));
      }
    } finally {
      setPendingApplicationId(null);
    }
  }

  async function startChat(application: CandidateApplication) {
    if (!application.candidateId || chattingId) return;
    setActionError("");
    setChattingId(application.id);
    try {
      const response = await createConversation(`Chat với ${application.candidateName}`, [application.candidateId], false);
      router.push(`/recruiter/messages?chat=${encodeURIComponent(response.data.id)}`);
    } catch (error) {
      setActionError("Không thể mở cuộc trò chuyện. " + toUserMessage(error));
    } finally {
      setChattingId(null);
    }
  }

  return (
    <section className="panel">
      <div className="section-head row-between">
        <div><h2>Tiến trình hồ sơ</h2><p className="help">Theo dõi hồ sơ, liên hệ ứng viên và chuyển sang bước tuyển dụng tiếp theo.</p></div>
        <button className="btn" type="button" disabled={loading} onClick={() => setReloadKey((value) => value + 1)}>Làm mới hồ sơ</button>
      </div>
      <ApplicationStageFilter value={filters.status} onChange={selectStage} disabled={loading} />
      <details className={styles.filters}>
        <summary>Lọc nâng cao và sắp xếp</summary>
      <Form className="toolbar application-filter-toolbar" aria-label="Bộ lọc hồ sơ ứng tuyển" onSubmit={applyFilters} noValidate>
        <div className="field"><label className="label" htmlFor="application-status-filter">Trạng thái</label><Select id="application-status-filter" className="select" value={filterDraft.status} onChange={(event) => setFilterDraft((current) => ({ ...current, status: event.target.value as RecruiterApplicationFilterDraft["status"] }))}><option value="ALL">Tất cả</option><option value="APPLIED">{applicationStatusLabel("APPLIED")}</option><option value="REVIEWING">{applicationStatusLabel("REVIEWING")}</option><option value="INTERVIEW">{applicationStatusLabel("INTERVIEW")}</option><option value="OFFER">{applicationStatusLabel("OFFER")}</option><option value="HIRED">{applicationStatusLabel("HIRED")}</option><option value="REJECTED">{applicationStatusLabel("REJECTED")}</option><option value="WITHDRAWN">{applicationStatusLabel("WITHDRAWN")}</option></Select></div>
        <div className="field"><label className="label" htmlFor="application-from">Nộp từ ngày</label><input id="application-from" className="input" type="date" value={filterDraft.appliedFrom} onChange={(event) => setFilterDraft((current) => ({ ...current, appliedFrom: event.target.value }))} /></div>
        <div className="field"><label className="label" htmlFor="application-to">Nộp đến ngày</label><input id="application-to" className="input" type="date" value={filterDraft.appliedTo} onChange={(event) => setFilterDraft((current) => ({ ...current, appliedTo: event.target.value }))} /></div>
        <div className="field"><label className="label" htmlFor="application-skills">Kỹ năng</label><input id="application-skills" className="input" value={filterDraft.skills} placeholder="React, Java" onChange={(event) => setFilterDraft((current) => ({ ...current, skills: event.target.value }))} /></div>
        <div className="field"><label className="label" htmlFor="application-sort">Sắp xếp</label><Select id="application-sort" className="select" value={filterDraft.sort} onChange={(event) => setFilterDraft((current) => ({ ...current, sort: event.target.value as RecruiterApplicationFilterDraft["sort"] }))}><option value="APPLIED_AT_DESC">Mới nộp trước</option><option value="APPLIED_AT_ASC">Cũ nộp trước</option><option value="MATCH_SCORE_DESC">Điểm phù hợp cao</option></Select></div>
        <div className="field"><label className="label" htmlFor="application-size">Số dòng</label><Select id="application-size" className="select" value={filterDraft.size} onChange={(event) => setFilterDraft((current) => ({ ...current, size: Number(event.target.value) }))}><option value="10">10</option><option value="20">20</option><option value="50">50</option><option value="100">100</option></Select></div>
        <ErrorMessage kind="form">{filterError || null}</ErrorMessage>
        <div className="btn-group"><button className="btn btn-primary" type="submit" disabled={loading}>Áp dụng</button><button className="btn" type="button" disabled={loading} onClick={resetFilters}>Xóa lọc</button></div>
      </Form>
      </details>
      {driftNotice ? <InlineAlert variant="info">{driftNotice}</InlineAlert> : null}
      {conflict ? (
        <ConflictRecoveryPanel
          resourceName="Hồ sơ ứng tuyển"
          snapshot={conflict}
          onKeepDraft={() => {
            if (conflict.localDraft.note) setRejectionReasons((current) => ({ ...current, [conflict.server.id]: conflict.localDraft.note }));
            setConflict(null);
            setActionStatus("Đã giữ nội dung bạn nhập trên hồ sơ mới nhất. Hãy kiểm tra trạng thái rồi chọn lại thao tác; CareerHub chưa tự gửi lại.");
          }}
          onUseServer={() => {
            setRejectionReasons((current) => { const next = { ...current }; delete next[conflict.server.id]; return next; });
            setConflict(null);
            setActionStatus("Đã cập nhật hồ sơ theo trạng thái mới nhất.");
          }}
        />
      ) : null}
      {actionStatus ? <InlineAlert variant="success">{actionStatus}</InlineAlert> : null}
      {actionError ? <InlineAlert variant="error"><strong>Chưa hoàn tất thao tác.</strong> {actionError}</InlineAlert> : null}
      {loadError ? <ErrorState variant={applications.length ? "inline-error" : "error"} message={loadError} onRetry={() => setReloadKey((value) => value + 1)} /> : null}
      {loading && !applications.length ? <LoadingState label="Đang tải hồ sơ ứng tuyển" /> : null}
      {!loading && (!loadError || applications.length > 0) ? <p className="help" role="status">{total} hồ sơ theo bộ lọc{filters.status !== "ALL" ? ` · ${applicationStatusLabel(filters.status)}` : ""} · Thời gian GMT+7</p> : null}
      {!loading && !loadError && applications.length === 0 ? <EmptyState title="Không có hồ sơ trong danh sách này" description="Chọn bước khác hoặc xóa bộ lọc để kiểm tra hồ sơ của công ty." /> : null}
      {(!loading || applications.length > 0) && (!loadError || applications.length > 0) ? <DataRegion as="div" className={`stack `} loading={loading}>
        {applications.map((application) => {
          const actions = recruiterApplicationActions(application.status);
          const hasRejectAction = actions.some((action) => action.kind === "STATUS" && action.status === "REJECTED");
          const pending = pendingApplicationId === application.id;
          const matchState = matchStates[application.id];
          return (
            <article className={`card application-pipeline-card ${styles.application}`} key={application.id}>
              <div className="section-head row-between">
                <div className={styles.candidateHeader}>
                  <div className={styles.candidateAvatar}>
                    <User size={22} />
                  </div>
                  <div className={styles.candidateMeta}>
                    <div className={styles.candidateHeading}>
                      <span className={styles.candidateTag}>Ứng viên:</span>
                      <h3 className={styles.candidateName}>
                        <Link href={`/recruiter/applications/${application.id}`}>
                          {application.candidateName && application.candidateName !== "Ứng viên"
                            ? application.candidateName
                            : "Ứng viên"}
                        </Link>
                      </h3>
                    </div>
                    <div className={styles.jobRow}>
                      <BriefcaseBusiness size={14} className={styles.metaIcon} />
                      <span>{application.jobTitle}</span>
                    </div>
                    <p className={styles.dateRow}>
                      <CalendarDays size={13} className={styles.metaIcon} />
                      Nộp ngày {formatApplicationDate(application.createdAt)} · GMT+7
                    </p>
                  </div>
                </div>
                <StatusBadge status={application.status}>{applicationStatusLabel(application.status)}</StatusBadge>
              </div>
              <ApplicationProgress status={application.status} compact />
              <ApplicationNextStep status={application.status} viewer="RECRUITER" applicationId={application.id} offerId={application.offerId} />
              <div className="btn-group">
                <Link className="btn" href={`/recruiter/applications/${application.id}`}>Chi tiết và lịch sử</Link>
                {actions.filter((action) => action.kind !== "STATUS" || action.status !== "REJECTED").map((action) => action.kind === "SEND_OFFER" ? (
                  <Link key={action.kind} className="btn btn-primary" href={`/recruiter/applications/${application.id}/offer`}>{action.label}</Link>
                ) : (
                  <button key={action.status} className="btn btn-primary" type="button" disabled={pendingApplicationId !== null} aria-busy={pending} onClick={() => { void moveStatus(application, action.status); }}>{pending ? "Đang cập nhật…" : action.label}</button>
                ))}
              </div>
              <details className={styles.tools}>
                <summary className={styles.toolsSummary}>
                  <span className={styles.toolsSummaryLeft}>
                    <Layers size={16} />
                    <span>CV, đánh giá và trao đổi</span>
                  </span>
                  <span className={styles.toolsSummaryRight}>
                    {application.matchScore != null ? (
                      <span className={styles.summaryBadge}>
                        <Sparkles size={12} />
                        AI: {application.matchScore}/100
                      </span>
                    ) : (
                      <span className={styles.summaryBadgeMuted}>
                        <Sparkles size={12} />
                        AI: Chưa tính
                      </span>
                    )}
                    <ChevronDown size={16} className={styles.chevronIcon} />
                  </span>
                </summary>
                <div className={styles.toolsBody}>
                  <div className={styles.toolsGrid}>
                    {/* Box 1: Điểm phù hợp AI */}
                    <div className={styles.toolCard}>
                      <div>
                        <div className={styles.toolCardHeader}>
                          <div className={styles.toolCardTitle}>
                            <div className={styles.toolIconAi}>
                              <Sparkles size={16} />
                            </div>
                            <span>Độ phù hợp AI</span>
                          </div>
                          {application.matchScore != null ? (
                            <StatusBadge tone="success">{application.matchScore >= 70 ? "Phù hợp cao" : "Tiềm năng"}</StatusBadge>
                          ) : (
                            <StatusBadge tone="neutral">Chưa sẵn sàng</StatusBadge>
                          )}
                        </div>
                        {application.matchScore != null ? (
                          <div className={styles.matchScoreRow}>
                            <div>
                              <span className={styles.matchScoreNumber}>{application.matchScore}</span>
                              <span className={styles.matchScoreUnit}>/100</span>
                            </div>
                            <div className={styles.matchProgressTrack}>
                              <div
                                className={styles.matchProgressFill}
                                style={{ transform: `scaleX(${Math.min(100, Math.max(0, application.matchScore)) / 100})` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <p className={styles.toolCardBody} style={{ margin: "8px 0" }}>
                            Hệ thống AI đối soát kỹ năng và kinh nghiệm của ứng viên với mô tả công việc.
                          </p>
                        )}
                        {matchState ? (
                          <InlineAlert variant="warning">
                            <strong>AI chưa sẵn sàng.</strong> {matchState.message} {matchState.polling ? "Tự thử lại sau 5s…" : ""}
                          </InlineAlert>
                        ) : null}
                      </div>
                      <div className={styles.toolCardAction}>
                        <button 
                          className="btn" 
                          type="button" 
                          disabled={pendingApplicationId !== null || matchState?.polling} 
                          aria-busy={pending && !matchState} 
                          onClick={() => { void refreshMatch(application); }}
                        >
                          <RefreshCw size={13} style={{ marginRight: 6, display: "inline-block", verticalAlign: "middle" }} />
                          {pending && !matchState ? "Đang tính…" : matchState?.polling ? "Đang chờ AI…" : "Làm mới điểm AI"}
                        </button>
                      </div>
                    </div>

                    {/* Box 2: Hồ sơ CV */}
                    <div className={styles.toolCard}>
                      <div>
                        <div className={styles.toolCardHeader}>
                          <div className={styles.toolCardTitle}>
                            <div className={styles.toolIconCv}>
                              <FileText size={16} />
                            </div>
                            <span>Hồ sơ & CV</span>
                          </div>
                        </div>
                        <p className={styles.toolCardBody} style={{ margin: "8px 0 12px" }}>
                          Xem bản CV ứng tuyển đính kèm được ứng viên cung cấp khi nộp đơn.
                        </p>
                        <RecruiterCvAccess applicationId={application.id} />
                      </div>
                    </div>

                    {/* Box 3: Đánh giá nội bộ */}
                    <div className={styles.toolCard}>
                      <div>
                        <div className={styles.toolCardHeader}>
                          <div className={styles.toolCardTitle}>
                            <div className={styles.toolIconEval}>
                              <Star size={16} />
                            </div>
                            <span>Đánh giá nội bộ</span>
                          </div>
                        </div>
                        <p className={styles.toolCardBody} style={{ margin: "8px 0 12px" }}>
                          Ghi nhận nhận xét chuyên môn, kỹ năng và mức độ phù hợp văn hóa.
                        </p>
                        <RecruiterEvaluation applicationId={application.id} />
                      </div>
                    </div>

                    {/* Box 4: Trao đổi trực tiếp */}
                    <div className={styles.toolCard}>
                      <div>
                        <div className={styles.toolCardHeader}>
                          <div className={styles.toolCardTitle}>
                            <div className={styles.toolIconChat}>
                              <MessageSquare size={16} />
                            </div>
                            <span>Kênh trao đổi</span>
                          </div>
                        </div>
                        <p className={styles.toolCardBody} style={{ margin: "8px 0" }}>
                          Nhắn tin trao đổi trực tiếp với {application.candidateName && application.candidateName !== "Ứng viên" ? application.candidateName : "ứng viên"} để làm rõ hồ sơ hoặc mời phỏng vấn.
                        </p>
                      </div>
                      <div className={styles.toolCardAction}>
                        {application.candidateId ? (
                          <button 
                            className={styles.chatButton} 
                            type="button" 
                            disabled={chattingId !== null || !application.candidateId} 
                            aria-busy={chattingId === application.id} 
                            onClick={() => startChat(application)}
                          >
                            <MessageSquare size={14} />
                            {chattingId === application.id ? "Đang tạo đoạn chat…" : "Chat với ứng viên"}
                          </button>
                        ) : (
                          <span className="help">Chưa có tài khoản liên kết</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </details>
              {hasRejectAction ? <details className={styles.rejection}><summary>{application.status === "OFFER" ? "Thu hồi thư mời và từ chối hồ sơ" : "Từ chối hồ sơ"}</summary><div className="field">
                <label className="label" htmlFor={`reject-${application.id}`}>Lý do từ chối (hiển thị trong lịch sử hồ sơ)</label>
                <textarea id={`reject-${application.id}`} className="textarea resize-none" maxLength={2000} value={rejectionReasons[application.id] ?? ""} aria-invalid={!!validationErrors[application.id]} aria-describedby={validationErrors[application.id] ? `reject-error-${application.id}` : undefined} onChange={(event) => { setRejectionReasons((current) => ({ ...current, [application.id]: event.target.value })); setValidationErrors((current) => ({ ...current, [application.id]: "" })); }} />
                <ErrorMessage kind="field" id={`reject-error-${application.id}`}>{validationErrors[application.id] ? <>{validationErrors[application.id]}</> : null}</ErrorMessage>
                <p className="help">Thao tác kết thúc xét tuyển hồ sơ này{application.status === "OFFER" ? " và thu hồi thư mời còn hiệu lực" : ""}.</p>
                <button className="btn btn-danger" type="button" disabled={pendingApplicationId !== null} onClick={() => { void moveStatus(application, "REJECTED"); }}>{pending ? "Đang cập nhật…" : "Xác nhận từ chối"}</button>
              </div></details> : null}
              {actions.length === 0 ? <p className="status-line">Hồ sơ đã kết thúc bước xét tuyển. Bạn vẫn có thể xem lại thông tin và trao đổi với ứng viên.</p> : null}
            </article>
          );
        })}
      </DataRegion> : null}
      {!loadError && total > 0 ? (
        <nav className="btn-group pagination-actions" aria-label="Phân trang hồ sơ ứng tuyển">
          <button className="btn" type="button" disabled={loading || page === 0} onClick={() => setPage((current) => Math.max(0, current - 1))}>Trang trước</button>
          <span className="badge badge-muted" role="status">Trang {page + 1}/{totalPages}</span>
          <button className="btn" type="button" disabled={loading || page + 1 >= totalPages} onClick={() => setPage((current) => current + 1)}>Trang sau</button>
        </nav>
      ) : null}
    </section>
  );
}
