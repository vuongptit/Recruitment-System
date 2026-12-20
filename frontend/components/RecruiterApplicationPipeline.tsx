"use client";

import { ErrorMessage } from "@/components/ErrorMessage";
import { Form } from "@/components/Form";
import { DataRegion } from "@/components/DataRegion";
import { Select } from "@/components/Select";
import { RefreshButton } from "@/components/RefreshButton";
import { InlineAlert } from "@/components/InlineAlert";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { applicationStatusLabel } from "@/lib/recruitmentLabels";
import { FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BriefcaseBusiness,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  FileUser,
  Layers,
  MessageSquare,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  User,
  XCircle,
} from "lucide-react";
import { ApiClientError, toUserMessage } from "../lib/apiClient";
import { aiMatchNotReadyView } from "../lib/aiMatchRecovery";
import { prepareConflictSnapshot, type ConflictSnapshot } from "../lib/conflictRecovery";
import { APPLICATION_CONFLICT_FIELDS, type ApplicationConflictDraft } from "../lib/person2ConflictFields";
import {
  APPLICATION_STATUSES,
  formatApplicationDate,
  recruiterApplicationActions,
  validateRecruiterApplicationStatus,
} from "../lib/applicationStateMachine";
import {
  normalizeRecruiterApplicationQuery,
  shouldRestartOffsetApplications,
  validateRecruiterApplicationFilters,
  type RecruiterApplicationFilterDraft,
} from "../lib/recruiterApplicationTable";
import {
  changeApplicationStatus,
  getApplicationDetail,
  getRecruiterApplications,
  refreshApplicationMatchScore,
  type CandidateApplication,
} from "../lib/person2Api";
import {
  getInterviewFeedback,
  listApplicationInterviews,
} from "../lib/interviewApi";
import {
  currentInterview,
  recruiterInterviewStageGuidance,
  resolveInterviewStagePhase,
  type InterviewStagePhase,
} from "../lib/interviewWorkflow";
import { createConversation } from "../lib/chatApi";
import { ConflictRecoveryPanel } from "./ConflictRecoveryPanel";
import { EmptyState, ErrorState, LoadingState, StatusBadge } from "./ui";
import { RecruiterCvAccess } from "./RecruiterCvAccess";
import { RecruiterEvaluation } from "./RecruiterEvaluation";
import { useFeedbackToast } from "./FeedbackToastProvider";
import styles from "./RecruiterApplicationPipeline.module.css";

const DEFAULT_FILTERS: RecruiterApplicationFilterDraft = {
  status: "ALL",
  appliedFrom: "",
  appliedTo: "",
  skills: "",
  sort: "APPLIED_AT_DESC",
  size: 20,
};

function nextStepHint(status: CandidateApplication["status"]): string {
  switch (status) {
    case "APPLIED":
      return "Xem CV và chuyển sang Đang xem xét khi hồ sơ phù hợp.";
    case "REVIEWING":
      return "Đánh giá hồ sơ để mời phỏng vấn hoặc gửi phản hồi sớm.";
    case "INTERVIEW":
      return "Đặt lịch phỏng vấn và ghi nhận kết quả Đạt trước khi gửi thư mời nhận việc.";
    case "OFFER":
      return "Đang chờ ứng viên phản hồi thư mời nhận việc.";
    case "HIRED":
      return "Ứng viên đã nhận việc — quy trình tuyển dụng đã hoàn tất.";
    case "REJECTED":
      return "Hồ sơ đã bị từ chối và kết thúc xét tuyển.";
    case "WITHDRAWN":
      return "Ứng viên đã chủ động rút hồ sơ.";
    default:
      return "Theo dõi tiến trình và cập nhật trạng thái hồ sơ.";
  }
}

function initialJobFilters(jobId?: string): RecruiterApplicationFilterDraft {
  if (!jobId || typeof window === "undefined") return DEFAULT_FILTERS;
  const params = new URLSearchParams(window.location.search);
  const status = APPLICATION_STATUSES.find(value => value === params.get("status")) ?? "ALL";
  const from = params.get("appliedFrom");
  const to = params.get("appliedTo");
  const validDay = (day: string | null): day is string =>
    !!day && /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().slice(0, 10) === day;
  return {
    ...DEFAULT_FILTERS, status,
    ...(validDay(from) && validDay(to) && from <= to ? { appliedFrom: from, appliedTo: to } : {}),
  };
}

export function RecruiterApplicationPipeline({ jobId }: { jobId?: string }) {
  const [applications, setApplications] = useState<CandidateApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const feedback = useFeedbackToast();
  const [pendingApplicationId, setPendingApplicationId] = useState<string | null>(null);
  const [rejectionReasons, setRejectionReasons] = useState<Record<string, string>>({});
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [reloadKey, setReloadKey] = useState(0);
  const [filters, setFilters] = useState(() => initialJobFilters(jobId));
  const [filterDraft, setFilterDraft] = useState(filters);
  const [filterError, setFilterError] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [openToolsId, setOpenToolsId] = useState<string | null>(null);
  const [openRejectId, setOpenRejectId] = useState<string | null>(null);
  function toggleRejectPanel(nextId: string | null) {
    setOpenRejectId(nextId);
    setValidationErrors((current) => {
      if (!Object.keys(current).length) return current;
      const next = { ...current };
      if (openRejectId) delete next[openRejectId];
      if (nextId) delete next[nextId];
      return next;
    });
  }
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [driftNotice, setDriftNotice] = useState("");
  const [matchStates, setMatchStates] = useState<Record<string, { message: string; polling: boolean }>>({});
  const [conflict, setConflict] = useState<ConflictSnapshot<ApplicationConflictDraft, CandidateApplication> | null>(null);
  const [chattingId, setChattingId] = useState<string | null>(null);
  const [interviewPhases, setInterviewPhases] = useState<Record<string, InterviewStagePhase>>({});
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
        if (
          shouldRestartOffsetApplications({
            page,
            expectedTotal: expectedTotalRef.current,
            actualTotal,
            seenIds: seenOnOtherPages,
            currentIds,
          })
        ) {
          expectedTotalRef.current = null;
          seenPageIdsRef.current = new Map();
          setDriftNotice(
            "Danh sách vừa có hồ sơ mới hoặc thay đổi giữa các trang. CareerHub đã quay về trang đầu để tránh bỏ sót/trùng dữ liệu.",
          );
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

  useEffect(() => {
    const interviewApps = applications.filter((app) => app.status === "INTERVIEW");
    if (interviewApps.length === 0) {
      setInterviewPhases({});
      return;
    }
    let active = true;
    const controller = new AbortController();
    setInterviewPhases((previous) => {
      const next: Record<string, InterviewStagePhase> = {};
      for (const app of interviewApps) {
        next[app.id] = previous[app.id] ?? "LOADING";
      }
      return next;
    });
    void Promise.all(
      interviewApps.map(async (app) => {
        try {
          const listRes = await listApplicationInterviews(app.id, null, controller.signal);
          const current = currentInterview(listRes.data.items);
          let feedback = null;
          if (current?.status === "COMPLETED") {
            try {
              const fbRes = await getInterviewFeedback(current.id, controller.signal);
              feedback = fbRes.data;
            } catch {
              feedback = null;
            }
          }
          return [app.id, resolveInterviewStagePhase(current, feedback)] as const;
        } catch {
          return [app.id, "UNKNOWN" as InterviewStagePhase] as const;
        }
      }),
    ).then((entries) => {
      if (!active || controller.signal.aborted) return;
      setInterviewPhases(Object.fromEntries(entries));
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [applications, reloadKey]);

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
    setFilterDraft((current) => ({ ...current, status }));
    setFilters(next);
    expectedTotalRef.current = null;
    seenPageIdsRef.current = new Map();
    setDriftNotice("");
    setPage(0);
  }

  function selectSort(sort: RecruiterApplicationFilterDraft["sort"]) {
    const next = { ...filters, sort };
    setFilterDraft((current) => ({ ...current, sort }));
    setFilters(next);
    expectedTotalRef.current = null;
    seenPageIdsRef.current = new Map();
    setDriftNotice("");
    setPage(0);
  }

  function selectSize(size: number) {
    const next = { ...filters, size };
    setFilterDraft((current) => ({ ...current, size }));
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
      setApplications((current) =>
        current.map((item) => (item.id === application.id ? snapshot.server : item)),
      );
      setConflict(snapshot);
      setActionError("");
      return true;
    } catch {
      return false;
    }
  }

  async function moveStatus(
    application: CandidateApplication,
    targetStatus: CandidateApplication["status"],
  ) {
    if (pendingApplicationId) return;
    const reason = rejectionReasons[application.id];
    const validationError = validateRecruiterApplicationStatus(
      application.status,
      targetStatus,
      reason,
    );
    if (validationError) {
      setValidationErrors((current) => ({ ...current, [application.id]: validationError }));
      return;
    }
    if (application.version === null) {
      setActionError(
        "Chưa xác định được bản cập nhật mới nhất của hồ sơ. Hãy tải lại danh sách.",
      );
      return;
    }
    setPendingApplicationId(application.id);
    setActionError("");
    setValidationErrors((current) => ({ ...current, [application.id]: "" }));
    try {
      const response = await changeApplicationStatus(application.id, {
        status: targetStatus,
        note: targetStatus === "REJECTED" ? reason : undefined,
        applicationVersion: application.version,
      });
      setApplications((current) =>
        current.map((item) =>
          item.id === application.id
            ? {
                ...item,
                status: response.data.toStatus,
                version: response.data.version,
                notes: targetStatus === "REJECTED" ? reason?.trim() : item.notes,
              }
            : item,
        ),
      );
      if (targetStatus === "REJECTED") {
        setOpenRejectId((current) => (current === application.id ? null : current));
      }
      feedback({
        message: `Đã chuyển hồ sơ sang ${applicationStatusLabel(response.data.toStatus)}.`,
        tone: "success",
      });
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
      setActionError(
        "Chưa xác định được bản cập nhật mới nhất của hồ sơ. Hãy tải lại danh sách.",
      );
      return;
    }
    const scheduled = matchPollTimersRef.current.get(application.id);
    if (scheduled) clearTimeout(scheduled);
    matchPollTimersRef.current.delete(application.id);
    setPendingApplicationId(application.id);
    setActionError("");
    setMatchStates((current) => {
      const next = { ...current };
      delete next[application.id];
      return next;
    });
    try {
      const response = await refreshApplicationMatchScore(application.id, application.version);
      setApplications((current) =>
        current.map((item) =>
          item.id === application.id
            ? {
                ...item,
                matchScore: response.data.matchScore,
                version: response.data.version,
              }
            : item,
        ),
      );
      feedback({
        message: `Đã cập nhật điểm phù hợp cho ${application.candidateName || "ứng viên"}.`,
        tone: "success",
      });
    } catch (requestError: unknown) {
      const notReady = aiMatchNotReadyView(requestError);
      if (notReady) {
        setMatchStates((current) => ({
          ...current,
          [application.id]: { message: notReady.message, polling: autoPollOnce },
        }));
        if (autoPollOnce) {
          const timer = setTimeout(() => {
            matchPollTimersRef.current.delete(application.id);
            const latest = applicationsRef.current.find((item) => item.id === application.id);
            setMatchStates((current) =>
              current[application.id]
                ? {
                    ...current,
                    [application.id]: { ...current[application.id], polling: false },
                  }
                : current,
            );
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
      const response = await createConversation(
        `Chat với ${application.candidateName}`,
        [application.candidateId],
        false,
      );
      router.push(`/recruiter/messages?chat=${encodeURIComponent(response.data.id)}`);
    } catch (error) {
      setActionError("Không thể mở cuộc trò chuyện. " + toUserMessage(error));
    } finally {
      setChattingId(null);
    }
  }

  const activeAdvancedCount = [
    filters.appliedFrom,
    filters.appliedTo,
    filters.skills.trim(),
  ].filter(Boolean).length;

  return (
    <section className={`${styles.pipelineSection} pipeline-surface`}>
      {/* Unified compact control bar: auto-fit pill dropdowns + circular icon actions */}
      <div className={styles.controlBar} role="region" aria-label="Bộ lọc nhanh hồ sơ">
        <div className={styles.controlField}>
          <label className="sr-only" htmlFor="application-quick-status">
            Trạng thái
          </label>
          <Select
            id="application-quick-status"
            className="select select-pill"
            data-filtered={filters.status !== "ALL"}
            value={filters.status}
            disabled={loading}
            onChange={(event) =>
              selectStage(event.target.value as RecruiterApplicationFilterDraft["status"])
            }
          >
            <option value="ALL">Tất cả trạng thái</option>
            <option value="APPLIED">{applicationStatusLabel("APPLIED")}</option>
            <option value="REVIEWING">{applicationStatusLabel("REVIEWING")}</option>
            <option value="INTERVIEW">{applicationStatusLabel("INTERVIEW")}</option>
            <option value="OFFER">{applicationStatusLabel("OFFER")}</option>
            <option value="HIRED">{applicationStatusLabel("HIRED")}</option>
            <option value="REJECTED">{applicationStatusLabel("REJECTED")}</option>
            <option value="WITHDRAWN">{applicationStatusLabel("WITHDRAWN")}</option>
          </Select>
        </div>

        <div className={styles.controlField}>
          <label className="sr-only" htmlFor="application-quick-sort">
            Sắp xếp
          </label>
          <Select
            id="application-quick-sort"
            className="select select-pill"
            data-filtered={filters.sort !== "APPLIED_AT_DESC"}
            value={filters.sort}
            disabled={loading}
            onChange={(event) =>
              selectSort(event.target.value as RecruiterApplicationFilterDraft["sort"])
            }
          >
            <option value="APPLIED_AT_DESC">Mới nộp trước</option>
            <option value="APPLIED_AT_ASC">Cũ nộp trước</option>
            <option value="MATCH_SCORE_DESC">Điểm phù hợp cao</option>
          </Select>
        </div>

        <div className={styles.controlActions}>
          <button
            type="button"
            className="btn icon-circle-btn"
            data-active={advancedOpen || activeAdvancedCount > 0 ? "true" : undefined}
            aria-expanded={advancedOpen}
            aria-label="Lọc nâng cao"
            title="Lọc nâng cao"
            onClick={() => {
              setAdvancedOpen((open) => !open);
              setFilterError("");
            }}
          >
            <SlidersHorizontal size={16} aria-hidden="true" />
            {activeAdvancedCount > 0 ? (
              <span className="icon-circle-badge">{activeAdvancedCount}</span>
            ) : null}
          </button>
          {filters.status !== "ALL" || activeAdvancedCount > 0 || filters.sort !== "APPLIED_AT_DESC" ? (
            <button
              type="button"
              className="btn icon-circle-btn icon-circle-danger"
              disabled={loading}
              aria-label="Xóa lọc"
              title="Xóa lọc"
              onClick={resetFilters}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          ) : null}
          <RefreshButton
            loading={loading}
            onClick={() => setReloadKey((value) => value + 1)}
          />
        </div>
      </div>

      {advancedOpen ? (
        <div className={styles.advancedPanel}>
          <Form
            className="toolbar application-filter-toolbar"
            aria-label="Bộ lọc nâng cao hồ sơ ứng tuyển"
            onSubmit={applyFilters}
            noValidate
          >
            <div className="field">
              <label className="label" htmlFor="application-from">
                Nộp từ ngày
              </label>
              <input
                id="application-from"
                className="input"
                type="date"
                value={filterDraft.appliedFrom}
                onChange={(event) =>
                  setFilterDraft((current) => ({ ...current, appliedFrom: event.target.value }))
                }
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="application-to">
                Nộp đến ngày
              </label>
              <input
                id="application-to"
                className="input"
                type="date"
                value={filterDraft.appliedTo}
                onChange={(event) =>
                  setFilterDraft((current) => ({ ...current, appliedTo: event.target.value }))
                }
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="application-skills">
                Kỹ năng
              </label>
              <input
                id="application-skills"
                className="input"
                value={filterDraft.skills}
                placeholder="React, Java"
                onChange={(event) =>
                  setFilterDraft((current) => ({ ...current, skills: event.target.value }))
                }
              />
            </div>
            <ErrorMessage kind="form">{filterError || null}</ErrorMessage>
            <div className="btn-group">
              <button className="btn btn-primary" type="submit" disabled={loading}>
                Áp dụng
              </button>
              <button className="btn" type="button" disabled={loading} onClick={resetFilters}>
                Đặt lại
              </button>
            </div>
          </Form>
        </div>
      ) : null}

      {driftNotice ? <InlineAlert variant="info">{driftNotice}</InlineAlert> : null}
      {conflict ? (
        <ConflictRecoveryPanel
          resourceName="Hồ sơ ứng tuyển"
          snapshot={conflict}
          onKeepDraft={() => {
            if (conflict.localDraft.note) {
              setRejectionReasons((current) => ({
                ...current,
                [conflict.server.id]: conflict.localDraft.note,
              }));
            }
            setConflict(null);
            feedback({
              message: "Đã giữ nội dung bạn nhập trên hồ sơ mới nhất. Hãy kiểm tra rồi chọn lại thao tác.",
              tone: "info",
            });
          }}
          onUseServer={() => {
            setRejectionReasons((current) => {
              const next = { ...current };
              delete next[conflict.server.id];
              return next;
            });
            setConflict(null);
            feedback({ message: "Đã cập nhật hồ sơ theo trạng thái mới nhất.", tone: "info" });
          }}
        />
      ) : null}

      {actionError ? (
        <InlineAlert variant="error">
          <strong>Chưa hoàn tất thao tác.</strong> {actionError}
        </InlineAlert>
      ) : null}
      {loadError ? (
        <ErrorState
          variant={applications.length ? "inline-error" : "error"}
          message={loadError}
          onRetry={() => setReloadKey((value) => value + 1)}
        />
      ) : null}
      {loading && !applications.length ? <LoadingState label="Đang tải hồ sơ ứng tuyển" /> : null}
      {!loading && (!loadError || applications.length > 0) ? (
        <p className={styles.resultMeta} role="status">
          {total} hồ sơ theo bộ lọc
          {filters.status !== "ALL" ? ` · ${applicationStatusLabel(filters.status)}` : ""}
        </p>
      ) : null}
      {!loading && !loadError && applications.length === 0 ? (
        <EmptyState
          title="Không có hồ sơ trong danh sách này"
          description="Chọn trạng thái khác hoặc xóa bộ lọc để kiểm tra hồ sơ của công ty."
        />
      ) : null}

      {(!loading || applications.length > 0) && (!loadError || applications.length > 0) ? (
        <DataRegion as="div" className={styles.cardList} loading={loading}>
          {applications.map((application) => {
            const actions = recruiterApplicationActions(application.status);
            const primaryActions = actions.filter(
              (action) => action.kind !== "STATUS" || action.status !== "REJECTED",
            );
            const hasRejectAction = actions.some(
              (action) => action.kind === "STATUS" && action.status === "REJECTED",
            );
            const interviewPhase: InterviewStagePhase | null =
              application.status === "INTERVIEW"
                ? (interviewPhases[application.id] ?? "LOADING")
                : null;
            const pending = pendingApplicationId === application.id;
            const matchState = matchStates[application.id];
            const toolsExpanded = openToolsId === application.id;
            const rejectExpanded = openRejectId === application.id;
            const candidateDisplayName =
              application.candidateName && application.candidateName !== "Ứng viên"
                ? application.candidateName
                : "Ứng viên";
            const profileHref = application.candidateId
              ? `/recruiter/candidates/${encodeURIComponent(application.candidateId)}`
              : `/recruiter/applications/${application.id}`;

            const stripToneClass =
              application.status === "HIRED" || interviewPhase === "PASSED"
                ? styles.stripSuccess
                : interviewPhase === "COMPLETED_PENDING"
                  ? styles.stripAction
                  : interviewPhase === "NO_SHOW"
                    ? styles.stripWarning
                    : application.status === "REJECTED" || interviewPhase === "FAILED"
                      ? styles.stripDanger
                      : "";

            const interviewPrimaryAction =
              application.status === "INTERVIEW"
                ? interviewPhase === "PASSED" ? (
                    <Link
                      className="btn btn-primary"
                      href={`/recruiter/applications/${application.id}/offer`}
                    >
                      Soạn thư mời nhận việc
                    </Link>
                  ) : interviewPhase === "FAILED" ? (
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => toggleRejectPanel(application.id)}
                    >
                      Từ chối hồ sơ
                    </button>
                  ) : interviewPhase === "NEEDS_SCHEDULE" ? (
                    <Link
                      className="btn btn-primary"
                      href={`/recruiter/applications/${application.id}/interview`}
                    >
                      Đặt lịch phỏng vấn
                    </Link>
                  ) : interviewPhase === "COMPLETED_PENDING" ? (
                    <Link
                      className="btn btn-primary"
                      href={`/recruiter/applications/${application.id}?evaluate=1#interview-evaluation`}
                    >
                      Đánh giá phỏng vấn
                    </Link>
                  ) : interviewPhase === "ACTIVE" ? (
                    <Link
                      className="btn btn-primary"
                      href={`/recruiter/applications/${application.id}/interview`}
                    >
                      Xem lịch phỏng vấn
                    </Link>
                  ) : interviewPhase === "UNKNOWN" ? (
                    <Link
                      className="btn btn-secondary"
                      href={`/recruiter/applications/${application.id}/interview`}
                    >
                      Xem lịch phỏng vấn
                    </Link>
                  ) : null
                : null;

            const hasPrimaryCta =
              Boolean(interviewPrimaryAction) ||
              (application.status === "OFFER" && Boolean(application.offerId)) ||
              (application.status !== "INTERVIEW" && primaryActions.length > 0);

            return (
              <article
                className={`card application-pipeline-card ${styles.application}`}
                key={application.id}
              >
                {/* Tier 1: Compact Identity + AI Score & Status */}
                <div className={styles.cardHeader}>
                  <div className={styles.candidateHeader}>
                    <div className={styles.candidateAvatar}>
                      <User size={20} aria-hidden="true" />
                    </div>
                    <div className={styles.candidateMeta}>
                      <h3 className={styles.candidateName}>
                        <Link href={profileHref}>{candidateDisplayName}</Link>
                      </h3>
                      <div className={styles.metaLine}>
                        <span className={styles.metaItem}>
                          <BriefcaseBusiness size={13} className={styles.metaIcon} aria-hidden="true" />
                          {application.jobTitle}
                        </span>
                        <span className={styles.metaDot} aria-hidden="true">·</span>
                        <span className={styles.metaItem}>
                          <CalendarDays size={13} className={styles.metaIcon} aria-hidden="true" />
                          {formatApplicationDate(application.createdAt)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className={styles.headerBadges}>
                    {application.matchScore != null ? (
                      <span className={styles.summaryBadge}>
                        <Sparkles size={12} aria-hidden="true" />
                        AI: {application.matchScore}/100
                      </span>
                    ) : (
                      <span className={styles.summaryBadgeMuted}>
                        <Sparkles size={12} aria-hidden="true" />
                        AI: Chưa tính
                      </span>
                    )}
                    <StatusBadge status={application.status}>
                      {applicationStatusLabel(application.status)}
                    </StatusBadge>
                  </div>
                </div>

                {/* Tier 2: Single-line Next Step Guidance + Primary Stage Action */}
                <div className={`${styles.nextStepStrip} ${stripToneClass}`}>
                  <p className={styles.nextStepText}>
                    {interviewPhase
                      ? recruiterInterviewStageGuidance(interviewPhase)
                      : nextStepHint(application.status)}
                  </p>
                  {hasPrimaryCta ? (
                    <div className={styles.primaryActions}>
                      {interviewPrimaryAction}
                      {application.status === "OFFER" && application.offerId ? (
                        <Link
                          className="btn btn-secondary"
                          href={`/recruiter/offers/${application.offerId}`}
                        >
                          Xem thư mời
                        </Link>
                      ) : null}
                      {application.status !== "INTERVIEW"
                        ? primaryActions.map((action) =>
                            action.kind === "SEND_OFFER" ? (
                              <Link
                                key={action.kind}
                                className="btn btn-primary"
                                href={`/recruiter/applications/${application.id}/offer`}
                              >
                                {action.label}
                              </Link>
                            ) : (
                              <button
                                key={action.status}
                                className="btn btn-primary"
                                type="button"
                                disabled={pendingApplicationId !== null}
                                aria-busy={pending}
                                onClick={() => {
                                  void moveStatus(application, action.status);
                                }}
                              >
                                {pending ? "Đang cập nhật…" : action.label}
                              </button>
                            ),
                          )
                        : null}
                    </div>
                  ) : null}
                </div>

                {/* Tier 3: Clean Single-row Action Bar */}
                <div className={styles.actionFooter}>
                  <div className={styles.actionLinks}>
                    <Link className={styles.subtleBtn} href={`/recruiter/applications/${application.id}`}>
                      Chi tiết & lịch sử
                    </Link>
                    {application.candidateId ? (
                      <Link className={styles.subtleBtn} href={profileHref}>
                        <FileUser size={14} aria-hidden="true" />
                        Hồ sơ
                      </Link>
                    ) : null}
                    <button
                      type="button"
                      className={`${styles.subtleBtn} ${toolsExpanded ? styles.subtleBtnActive : ""}`}
                      aria-expanded={toolsExpanded}
                      onClick={() =>
                        setOpenToolsId((current) =>
                          current === application.id ? null : application.id,
                        )
                      }
                    >
                      <Layers size={14} aria-hidden="true" />
                      CV & Đánh giá
                      <ChevronDown
                        size={14}
                        className={toolsExpanded ? styles.chevronOpen : styles.chevronIcon}
                        aria-hidden="true"
                      />
                    </button>
                    {application.candidateId ? (
                      <button
                        type="button"
                        className={styles.subtleBtn}
                        disabled={chattingId !== null}
                        aria-busy={chattingId === application.id}
                        onClick={() => {
                          void startChat(application);
                        }}
                      >
                        <MessageSquare size={14} aria-hidden="true" />
                        {chattingId === application.id ? "Đang mở…" : "Chat ngay"}
                      </button>
                    ) : null}
                  </div>

                  {hasRejectAction ? (
                    <button
                      type="button"
                      className={`${styles.rejectToggleBtn} ${rejectExpanded ? styles.rejectToggleActive : ""}`}
                      aria-expanded={rejectExpanded}
                      onClick={() =>
                        toggleRejectPanel(
                          openRejectId === application.id ? null : application.id,
                        )
                      }
                    >
                      <XCircle size={14} aria-hidden="true" />
                      {application.status === "OFFER" ? "Thu hồi & từ chối" : "Từ chối"}
                    </button>
                  ) : null}
                </div>

                {/* Expandable CV / AI / Evaluation Panel */}
                {toolsExpanded ? (
                  <div className={styles.toolsBody}>
                    <div className={styles.toolsGrid}>
                      <div className={styles.toolCard}>
                        <div>
                          <div className={styles.toolCardHeader}>
                            <div className={styles.toolCardTitle}>
                              <div className={styles.toolIconAi}>
                                <Sparkles size={15} />
                              </div>
                              <span>Độ phù hợp AI</span>
                            </div>
                            {application.matchScore != null ? (
                              <StatusBadge tone="success">
                                {application.matchScore >= 70 ? "Phù hợp cao" : "Tiềm năng"}
                              </StatusBadge>
                            ) : (
                              <StatusBadge tone="neutral">Chưa sẵn sàng</StatusBadge>
                            )}
                          </div>
                          {application.matchScore != null ? (
                            <div className={styles.matchScoreRow}>
                              <div>
                                <span className={styles.matchScoreNumber}>
                                  {application.matchScore}
                                </span>
                                <span className={styles.matchScoreUnit}>/100</span>
                              </div>
                              <div className={styles.matchProgressTrack}>
                                <div
                                  className={styles.matchProgressFill}
                                  style={{
                                    transform: `scaleX(${Math.min(100, Math.max(0, application.matchScore)) / 100})`,
                                  }}
                                />
                              </div>
                            </div>
                          ) : (
                            <p className={styles.toolCardBody}>
                              Đối soát kỹ năng và kinh nghiệm của ứng viên với mô tả công việc.
                            </p>
                          )}
                          {matchState ? (
                            <InlineAlert variant="warning">
                              <strong>AI chưa sẵn sàng.</strong> {matchState.message}{" "}
                              {matchState.polling ? "Tự thử lại sau 5s…" : ""}
                            </InlineAlert>
                          ) : null}
                        </div>
                        <div className={styles.toolCardAction}>
                          <button
                            className="btn"
                            type="button"
                            disabled={pendingApplicationId !== null || matchState?.polling}
                            aria-busy={pending && !matchState}
                            onClick={() => {
                              void refreshMatch(application);
                            }}
                          >
                            <RefreshCw size={13} aria-hidden="true" />
                            {pending && !matchState
                              ? "Đang tính…"
                              : matchState?.polling
                                ? "Đang chờ AI…"
                                : "Làm mới điểm AI"}
                          </button>
                        </div>
                      </div>

                      <div className={styles.toolCard}>
                        <div>
                          <div className={styles.toolCardHeader}>
                            <div className={styles.toolCardTitle}>
                              <div className={styles.toolIconCv}>
                                <FileText size={15} />
                              </div>
                              <span>Hồ sơ & CV</span>
                            </div>
                          </div>
                          <p className={styles.toolCardBody}>
                            Mở nhanh bản CV đính kèm khi ứng viên nộp đơn.
                          </p>
                          <RecruiterCvAccess applicationId={application.id} />
                        </div>
                      </div>

                      <div className={styles.toolCard}>
                        <div>
                          <div className={styles.toolCardHeader}>
                            <div className={styles.toolCardTitle}>
                              <div className={styles.toolIconEval}>
                                <Star size={15} />
                              </div>
                              <span>Đánh giá nội bộ</span>
                            </div>
                          </div>
                          <p className={styles.toolCardBody}>
                            Ghi nhận nhận xét chuyên môn và mức độ phù hợp.
                          </p>
                          <RecruiterEvaluation applicationId={application.id} />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}

                {/* Expandable Reject Confirmation Panel */}
                {rejectExpanded && hasRejectAction ? (
                  <div className={styles.rejectPanel}>
                    <div className="field">
                      <label className="label" htmlFor={`reject-${application.id}`}>
                        Lý do từ chối (hiển thị trong lịch sử hồ sơ)
                      </label>
                      <textarea
                        id={`reject-${application.id}`}
                        className="textarea resize-none"
                        rows={2}
                        maxLength={2000}
                        placeholder="Nhập lý do từ chối ngắn gọn, rõ ràng…"
                        value={rejectionReasons[application.id] ?? ""}
                        aria-invalid={!!validationErrors[application.id]}
                        aria-describedby={
                          validationErrors[application.id]
                            ? `reject-error-${application.id}`
                            : undefined
                        }
                        onChange={(event) => {
                          setRejectionReasons((current) => ({
                            ...current,
                            [application.id]: event.target.value,
                          }));
                          setValidationErrors((current) => ({
                            ...current,
                            [application.id]: "",
                          }));
                        }}
                      />
                      <ErrorMessage kind="field" id={`reject-error-${application.id}`}>
                        {validationErrors[application.id] ? (
                          <>{validationErrors[application.id]}</>
                        ) : null}
                      </ErrorMessage>
                    </div>
                    <div className={styles.rejectActions}>
                      <span className="help">
                        Kết thúc xét tuyển hồ sơ này
                        {application.status === "OFFER"
                          ? " và thu hồi thư mời còn hiệu lực"
                          : ""}
                        .
                      </span>
                      <div className="btn-group">
                        <button
                          className="btn"
                          type="button"
                          onClick={() => toggleRejectPanel(null)}
                        >
                          Hủy
                        </button>
                        <button
                          className="btn btn-danger"
                          type="button"
                          disabled={pendingApplicationId !== null}
                          onClick={() => {
                            void moveStatus(application, "REJECTED");
                          }}
                        >
                          {pending ? "Đang cập nhật…" : "Xác nhận từ chối"}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })}
        </DataRegion>
      ) : null}

      {!loadError && total > 0 ? (
        <div className="pagination-bar">
          <nav className="btn-group pagination-actions" aria-label="Phân trang hồ sơ ứng tuyển">
            <button
              className="btn pagination-icon-btn"
              type="button"
              aria-label="Trang trước"
              disabled={loading || page === 0}
              onClick={() => setPage((current) => Math.max(0, current - 1))}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <span className="pagination-status" role="status">
              Trang {page + 1} / {totalPages}
            </span>
            <button
              className="btn pagination-icon-btn"
              type="button"
              aria-label="Trang sau"
              disabled={loading || page + 1 >= totalPages}
              onClick={() => setPage((current) => current + 1)}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </nav>
          <div className="pagination-size">
            <label htmlFor="application-size">Hiển thị</label>
            <Select
              id="application-size"
              className="select"
              value={filters.size}
              disabled={loading}
              onChange={(event) => selectSize(Number(event.target.value))}
            >
              <option value="10">10 / trang</option>
              <option value="20">20 / trang</option>
              <option value="50">50 / trang</option>
              <option value="100">100 / trang</option>
            </Select>
          </div>
        </div>
      ) : null}
    </section>
  );
}
