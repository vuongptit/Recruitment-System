"use client";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Form } from "@/components/Form";
import { StateFeedback } from "./StateFeedback";
import { SearchInput } from "@/components/SearchInput";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { RefreshButton } from "./RefreshButton";
import { Select } from "@/components/Select";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight, ShieldCheck, Trash2, X } from "lucide-react";
import { requestApi } from "../lib/apiClient";
import { person1Error } from "../lib/person1Api";
import { AdminDialog } from "./admin/AdminDialog";
import { AdminDataTable, AdminDetail } from "./admin/AdminDataTable";

import { AdminDashboard } from "./admin/AdminDashboard";
import { useAdminFilters } from "./admin/useAdminFilters";
import { EmptyState, PageHeader, StatusBadge } from "./ui";
import { InlineAlert } from "@/components/InlineAlert";
import { useFeedbackToast } from "@/components/FeedbackToastProvider";
type Row = Record<string, unknown>;
type Tab =
  | "stats"
  | "companies"
  | "company-verifications"
  | "jobs"
  | "users"
  | "reports"
  | "audit";
type Command = {
  path: string;
  body: Record<string, unknown>;
  label: string;
  subject: string;
  needsReason: boolean;
};
const labels: Record<Tab, string> = {
  stats: "Thống kê",
  companies: "Quản lý công ty",
  "company-verifications": "Duyệt công ty",
  jobs: "Quản lý tin tuyển dụng",
  users: "Quản lý người dùng",
  reports: "Báo cáo vi phạm",
  audit: "Nhật ký hoạt động",
};
const roleLabels: Record<string, string> = {
  CANDIDATE: "Ứng viên",
  RECRUITER: "Nhà tuyển dụng",
  ADMIN: "Quản trị viên",
};
const reportStatusLabels: Record<string, string> = {
  OPEN: "Mới gửi",
  PROCESSING: "Đang xử lý",
  RESOLVED: "Đã xử lý",
  DISMISSED: "Đã bỏ qua",
};
const targetLabels: Record<string, string> = {
  JOB: "Tin tuyển dụng",
  COMPANY: "Công ty",
  USER: "Tài khoản",
};
const count = (value: unknown) =>
  new Intl.NumberFormat("vi-VN").format(Number(value) || 0);
export function AdminWorkspace({ initialTab = "stats" }: { initialTab?: Tab }) {
  if (initialTab === "stats") return <AdminDashboard />;
  return <AdminContent key={initialTab} tab={initialTab} />;
}
function AdminContent({ tab }: { tab: Exclude<Tab, "stats"> }) {
  const {
    page,
    query,
    role,
    locked,
    status,
    targetType,
    suspended,
    ready,
    setPage,
    setQuery,
    setRole,
    setLocked,
    setStatus,
    setTargetType,
    setSuspended,
  } = useAdminFilters(tab);
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [email, setEmail] = useState("");
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const feedback = useFeedbackToast();
  const [reload, setReload] = useState(0);
  const [command, setCommand] = useState<Command | null>(null);
  const [detail, setDetail] = useState<Row | null>(null);
  const [commandError, setCommandError] = useState("");
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const companyNameCacheRef = useRef<Map<string, string>>(new Map());

  const [editingCompany, setEditingCompany] = useState<Row | null>(null);
  const [editForm, setEditForm] = useState({
    name: "",
    taxCode: "",
    website: "",
    industry: "",
    size: "",
    address: "",
    description: "",
  });
  const [editError, setEditError] = useState("");
  const [editPending, setEditPending] = useState(false);

  function handleStartEdit(row: Row) {
    setEditingCompany(row);
    setEditError("");
    setEditForm({
      name: String(row.name || ""),
      taxCode: String(row.taxCode || ""),
      website: String(row.website || ""),
      industry: String(row.industry || ""),
      size: String(row.size || ""),
      address: String(row.address || ""),
      description: String(row.description || ""),
    });
  }

  async function handleSaveCompany(e: FormEvent) {
    e.preventDefault();
    if (!editingCompany) return;
    if (!editForm.name.trim()) {
      setEditError("Tên công ty không được để trống.");
      return;
    }
    setEditPending(true);

    try {
      await requestApi(`/api/admin/companies/${editingCompany.id}`, {
        method: "PUT",
        privateData: true,
        body: {
          ...editForm,
          expectedVersion: editingCompany.version,
        },
      });
      feedback({ message: `Đã cập nhật thông tin công ty: ${editForm.name}`, tone: "success" });
      setEditingCompany(null);
      setReload((n) => n + 1);
      if (detail && detail.id === editingCompany.id) {
        setDetail((current) => (current ? { ...current, ...editForm } : current));
      }

      setEditError("");
    } catch (err) {
      setEditError(person1Error(err));
    } finally {
      setEditPending(false);
    }
  }

  function handleOpenDetail(row: Row) {
    lastTriggerRef.current = document.activeElement as HTMLElement | null;
    setDetail(row);
    if ((tab === "companies" || tab === "company-verifications") && row.id) {
      requestApi<Row>(`/api/admin/companies/${row.id}`, { privateData: true })
        .then((res) => {
          if (res.data) {
            setDetail((current) =>
              current && current.id === row.id
                ? { ...current, ...res.data }
                : current,
            );
          }
        })
        .catch(() => {});
    }
    setTimeout(() => {
      document
        .getElementById("admin-detail-panel")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 50);
  }

  function handleCloseDetail() {
    setDetail(null);
    lastTriggerRef.current?.focus();
  }

  useEffect(() => {
    if (!detail) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        handleCloseDetail();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [detail]);
  useEffect(() => {
    setEmail(query);
  }, [query]);
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");

    setDetail(null);
    async function load() {
      const paths: Record<Exclude<Tab, "stats">, string> = {
        companies: "companies",
        "company-verifications": "companies",
        jobs: "jobs",
        users: "users",
        reports: "reports",
        audit: "audit-logs",
      };
      const result = await requestApi<
        Row[] | { items?: Row[]; total?: number }
      >("/api/admin/" + paths[tab], {
        privateData: true,
        signal: controller.signal,
        query: {
          page,
          limit: pageSize,
          ...(tab === "companies"
            ? {
                status: status || "ALL",
                q: query,
                suspended: suspended || undefined,
              }
            : {}),
          ...(tab === "company-verifications"
            ? {
                status: status || "PENDING",
                q: query,
              }
            : {}),
          ...(tab === "jobs"
            ? {
                status: status || "PENDING_APPROVAL",
                q: query,
                suspended: suspended || undefined,
              }
            : {}),
          ...(tab === "users"
            ? {
                email: query,
                role: role || undefined,
                locked: locked || undefined,
              }
            : {}),
          ...(tab === "reports"
            ? {
                status: status || undefined,
                type: targetType || undefined,
              }
            : {}),
        },
      });
      if (controller.signal.aborted) return;
      const payload = result.data;
      const pageRows = Array.isArray(payload) ? payload : payload.items ?? [];
      const resultTotal = Number(
        result.meta?.total ??
          (!Array.isArray(payload) ? payload.total : undefined) ??
          pageRows.length,
      );
      if (page > 1 && (page - 1) * pageSize >= resultTotal) {
        setPage(Math.max(1, Math.ceil(resultTotal / pageSize)));
        return;
      }
      const hydratedRows =
        tab === "jobs"
          ? pageRows.map((row) => {
              const cid = typeof row.companyId === "string" ? row.companyId : "";
              const existing = row.companyName ?? row.company_name;
              if (existing || !cid) return row;
              const cached = companyNameCacheRef.current.get(cid);
              return cached ? { ...row, companyName: cached } : row;
            })
          : pageRows;
      setRows(hydratedRows);
      setTotal(resultTotal);
      setLoading(false);

      if (tab === "jobs") {
        const missingCompanyIds = Array.from(
          new Set(
            hydratedRows
              .filter(
                (row) =>
                  typeof row.companyId === "string" &&
                  row.companyId.trim() !== "" &&
                  !(row.companyName ?? row.company_name),
              )
              .map((row) => String(row.companyId)),
          ),
        );
        if (missingCompanyIds.length > 0) {
          Promise.allSettled(
            missingCompanyIds.map(async (cid) => {
              const res = await requestApi<Row>(`/api/admin/companies/${cid}`, {
                privateData: true,
                signal: controller.signal,
              });
              const resolvedName =
                typeof res.data?.name === "string" && res.data.name.trim()
                  ? res.data.name.trim()
                  : "";
              if (resolvedName) {
                companyNameCacheRef.current.set(cid, resolvedName);
              }
              return { cid, resolvedName };
            }),
          ).then((results) => {
            if (controller.signal.aborted) return;
            const resolvedMap = new Map<string, string>();
            for (const entry of results) {
              if (entry.status === "fulfilled" && entry.value.resolvedName) {
                resolvedMap.set(entry.value.cid, entry.value.resolvedName);
              }
            }
            if (resolvedMap.size === 0) return;
            setRows((current) =>
              current.map((row) => {
                const cid = typeof row.companyId === "string" ? row.companyId : "";
                const resolvedName = cid ? resolvedMap.get(cid) : undefined;
                if (!resolvedName || row.companyName || row.company_name) return row;
                return { ...row, companyName: resolvedName };
              }),
            );
          });
        }
      }
    }
    load()
      .catch((e) => {
        if (!controller.signal.aborted) setError(person1Error(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [tab, page, pageSize, query, role, locked, status, targetType, suspended, reload, ready]);
  function choose(
    path: string,
    body: Record<string, unknown>,
    label: string,
    needsReason = false,
    subject = "",
  ) {
    setReason("");
    setCommandError("");
    setCommand({ path, body, label, needsReason, subject });
  }
  async function execute() {
    if (!command || pending) return;
    if (command.needsReason && reason.trim().length < 3) {
      setCommandError("Nhập lý do ít nhất 3 ký tự.");
      document.getElementById("admin-reason")?.focus();
      return;
    }
    setPending(true);
    setCommandError("");
    setError("");
    try {
      await requestApi("/api/admin/" + command.path, {
        method: "PATCH",
        privateData: true,
        body: {
          ...command.body,
          ...(command.needsReason
            ? {
                [command.path.startsWith("reports/") ? "resolution" : "reason"]:
                  reason.trim(),
              }
            : {}),
        },
      });
      feedback({
        message:
          "Đã hoàn tất: " +
          command.label +
          (command.subject ? " — " + command.subject : ""),
        tone: "success",
      });
      setCommand(null);
      setReason("");
      setReload((n) => n + 1);
    } catch (e) {
      setCommandError(person1Error(e));
    } finally {
      setPending(false);
    }
  }
  const displayedRows =
    tab === "audit"
        ? rows.filter((row) => row.outcome !== "STARTED")
        : rows;
  const descriptions: Record<Tab, string> = {
    stats: "Nắm bắt hoạt động tuyển dụng và theo dõi hiệu quả chuyển đổi.",
    users: "Quản lý tài khoản và quyền truy cập hệ thống.",
    companies:
      "Quản lý thông tin và trạng thái hoạt động của công ty.",
    "company-verifications":
      "Xét duyệt hồ sơ xác minh doanh nghiệp.",
    jobs:
      "Kiểm duyệt nội dung và xử lý tin tuyển dụng vi phạm.",
    reports: "Tiếp nhận phản ánh và xử lý nội dung vi phạm.",
    audit: "Tra cứu lịch sử quản trị để đối soát khi cần.",
  };
  return (
    <main className="admin-workspace">
      <PageHeader
        title={labels[tab]}
        description={descriptions[tab]}
        action={
          <RefreshButton loading={loading} disabled={pending} onClick={() => setReload(n => n + 1)} />
        }
      />
      {error && rows.length > 0 && <StateFeedback variant="inline-error" description={error} onRetry={() => setReload(n => n + 1)} retryDisabled={loading} />}
      <>
        {tab === "users" && (
          <Form
            className="admin-filters"
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              setPage(1);
              setQuery(email.trim());
            }}
          >
            <label className="field admin-search-field">
              Tìm theo email
              <SearchInput className="admin-search-input" surface="white" inputClassName="input"
                  name="user-search"
                  type="search"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={200}
                  placeholder="Nhập email người dùng…"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="field">
              Vai trò
              <Select
                className="select"
                value={role}
                onChange={(e) => {
                  setRole(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Tất cả vai trò</option>
                {Object.entries(roleLabels).map(([key, label]) => (
                  <option value={key} key={key}>
                    {label}
                  </option>
                ))}
              </Select>
            </label>
            <label className="field">
              Trạng thái
              <Select
                className="select"
                value={locked}
                onChange={(e) => {
                  setLocked(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Tất cả trạng thái</option>
                <option value="false">Đang mở</option>
                <option value="true">Đã khóa</option>
              </Select>
            </label>
            <button className="btn btn-primary" disabled={loading}>
              Tìm người dùng
            </button>
            {(query || role || locked) && (
              <button
                className="btn"
                type="button"
                onClick={() => {
                  setEmail("");
                  setQuery("");
                  setRole("");
                  setLocked("");
                  setPage(1);
                }}
              >
                Xóa bộ lọc
              </button>
            )}
          </Form>
        )}
        {(tab === "companies" || tab === "company-verifications" || tab === "jobs") && (
          <>
            {tab === "companies" && (
              <SegmentedTabs className="admin-status-tabs sliding-tabs-host" role="tablist" aria-label="Lọc nhanh trạng thái công ty" as="div" activeKey={`${status}-${suspended}`}>

                {[
                  { value: "ALL", label: "Tất cả công ty" },
                  { value: "PENDING", label: "Chờ xác minh" },
                  { value: "VERIFIED", label: "Đã xác minh" },
                  { value: "SUSPENDED", label: "Đang đình chỉ" },
                  { value: "REJECTED", label: "Bị từ chối" },
                ].map((item) => {
                  const isActive =
                    item.value === "SUSPENDED"
                      ? suspended === "true"
                      : (status || "ALL") === item.value && suspended !== "true";
                  return (
                    <button
                      key={item.value}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      className={`admin-status-tab ${isActive ? "is-active admin-status-tab-active" : ""}`}
                      onClick={() => {
                        if (item.value === "SUSPENDED") {
                          setSuspended("true");
                          setStatus("ALL");
                        } else {
                          setSuspended("");
                          setStatus(item.value);
                        }
                        setPage(1);
                      }}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </SegmentedTabs>
            )}
            <Form
              className="admin-filters"
              onSubmit={(event: FormEvent) => {
                event.preventDefault();
                setPage(1);
                setQuery(email.trim());
              }}
            >
              <label className="field admin-search-field">
                {tab === "jobs" ? "Tìm tin tuyển dụng" : "Tìm công ty"}
                <SearchInput className="admin-search-input" surface="white" inputClassName="input"
                    name="directory-search"
                    type="search"
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={200}
                    placeholder={
                      tab === "jobs"
                        ? "Tên tin tuyển dụng"
                        : "Tên công ty hoặc mã số thuế"
                    }
                    value={email}
                    onChange={(e) => setEmail(e.target.value)} />
              </label>
              {tab !== "company-verifications" && (
                <>
                  <label className="field">Trạng thái
                    <Select
                      className="select"
                      value={status}
                      onChange={(e) => {
                        setStatus(e.target.value);
                        setPage(1);
                      }}
                    >
                      {tab === "companies" ? <>
                        <option value="ALL">Tất cả</option>
                        <option value="PENDING">Chờ xác minh</option>
                        <option value="VERIFIED">Đã xác minh</option>
                        <option value="REJECTED">Từ chối</option>
                      </> : <>
                        <option value="PENDING_APPROVAL">Chờ duyệt</option>
                        <option value="PUBLISHED">Đang tuyển</option>
                        <option value="DRAFT">Bản nháp</option>
                        <option value="CLOSED">Đã đóng</option>
                        <option value="EXPIRED">Hết hạn</option>
                        <option value="ALL">Tất cả</option>
                      </>}
                    </Select>
                  </label>
                  <label className="field">Gỡ / đình chỉ
                    <Select
                      className="select"
                      value={suspended}
                      onChange={(e) => {
                        setSuspended(e.target.value);
                        setPage(1);
                      }}
                    >
                      <option value="">Tất cả</option>
                      <option value="false">Chưa gỡ / đình chỉ</option>
                      <option value="true">Đã gỡ / đình chỉ</option>
                    </Select>
                  </label>
                </>
              )}
              <button className="btn btn-primary" disabled={loading}>Tìm kiếm</button>
              {(query ||
                (tab === "companies" && (status !== "ALL" || suspended)) ||
                (tab === "company-verifications" && (status !== "PENDING" || suspended)) ||
                (tab === "jobs" && (status !== "PENDING_APPROVAL" || suspended))) && (
                <button
                  className="btn"
                  type="button"
                  onClick={() => {
                    setEmail("");
                    setQuery("");
                    setStatus(
                      tab === "companies"
                        ? "ALL"
                        : tab === "company-verifications"
                          ? "PENDING"
                          : "PENDING_APPROVAL",
                    );
                    setSuspended("");
                    setPage(1);
                  }}
                >
                  Đặt lại
                </button>
              )}
            </Form>
          </>
        )}
        {tab === "reports" && (
          <div
            className="admin-reports-controls pipeline-surface"
            role="region"
            aria-label="Bộ lọc báo cáo vi phạm"
          >
            <div className="admin-reports-control-field">
              <label className="sr-only" htmlFor="admin-report-status">
                Trạng thái
              </label>
              <Select
                id="admin-report-status"
                className="select select-pill"
                data-filtered={Boolean(status)}
                value={status}
                disabled={loading}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Tất cả trạng thái</option>
                {Object.entries(reportStatusLabels).map(([key, label]) => (
                  <option value={key} key={key}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="admin-reports-control-field">
              <label className="sr-only" htmlFor="admin-report-target">
                Đối tượng
              </label>
              <Select
                id="admin-report-target"
                className="select select-pill"
                data-filtered={Boolean(targetType)}
                value={targetType}
                disabled={loading}
                onChange={(e) => {
                  setTargetType(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Tất cả đối tượng</option>
                {Object.entries(targetLabels).map(([key, label]) => (
                  <option value={key} key={key}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
            {(status || targetType) && (
              <button
                type="button"
                className="btn icon-circle-btn icon-circle-danger"
                disabled={loading}
                aria-label="Xóa lọc"
                title="Xóa lọc"
                onClick={() => {
                  setStatus("");
                  setTargetType("");
                  setPage(1);
                }}
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        <section
          className="admin-surface admin-directory"
          aria-label={labels[tab]}
          aria-busy={loading}
        >
          <div className="admin-section-heading">
            <div>
              <h2>
                {tab === "companies"
                  ? suspended === "true"
                    ? "Danh sách công ty đang đình chỉ"
                    : status === "PENDING"
                      ? "Hồ sơ công ty chờ xác minh"
                      : status === "VERIFIED"
                        ? "Danh sách công ty đã xác minh"
                        : status === "REJECTED"
                          ? "Danh sách công ty bị từ chối"
                          : "Danh sách tất cả công ty"
                  : tab === "company-verifications"
                    ? "Hồ sơ công ty chờ xét duyệt"
                    : tab === "jobs"
                      ? status === "PENDING_APPROVAL"
                        ? "Tin tuyển dụng chờ duyệt"
                        : "Danh sách tin tuyển dụng"
                      : tab === "users"
                        ? "Danh sách tài khoản"
                        : tab === "reports"
                          ? "Danh sách báo cáo"
                          : "Lịch sử quản trị"}
              </h2>
              <p>
                {loading
                  ? "Đang cập nhật dữ liệu…"
                  : `${count(total)} kết quả phù hợp`}
              </p>
            </div>
            {!loading && !error && (
              <StatusBadge tone="neutral">
                {`${count(total)} bản ghi`}
              </StatusBadge>
            )}
          </div>
          {loading && !displayedRows.length ? (
            <AdminDataTable tab={tab} rows={[]} loading pending={false} onDetail={handleOpenDetail} onChoose={choose} onEdit={handleStartEdit} />
          ) : error && !displayedRows.length ? (
            <StateFeedback variant="error" description={error} onRetry={() => setReload(n => n + 1)} retryDisabled={loading} />
          ) : displayedRows.length ? (
            <>
              <p className="admin-table-hint">
                Vuốt ngang bảng để xem trạng thái và thao tác.
              </p>
              <AdminDataTable
                tab={tab}
                rows={displayedRows}
                loading={loading}
                pending={pending || loading}
                onDetail={handleOpenDetail}
                onChoose={choose}
                onEdit={handleStartEdit}
              />
            </>
          ) : (
            <EmptyState
              title={
                tab === "audit"
                  ? "Chưa có kết quả xử lý trong trang này"
                  : tab === "company-verifications"
                    ? "Không có hồ sơ công ty chờ duyệt"
                    : tab === "companies" || tab === "jobs"
                      ? "Không có bản ghi phù hợp với bộ lọc"
                      : "Không có dữ liệu phù hợp"
              }
              description={
                tab === "audit" && rows.length === 20
                  ? "Chọn Trang sau để xem các nhật ký tiếp theo."
                  : tab === "company-verifications"
                    ? "Tất cả các yêu cầu đăng ký doanh nghiệp đã được xử lý."
                    : tab === "companies" || tab === "jobs"
                      ? "Thử thay đổi trạng thái hoặc từ khóa tìm kiếm."
                      : "Thử thay đổi bộ lọc hoặc làm mới để xem cập nhật."
              }
            />
          )}
          {detail && (
            <div
              id="admin-detail-panel"
              role="dialog"
              aria-label={
                tab === "companies" || tab === "company-verifications"
                  ? "Hồ sơ doanh nghiệp"
                  : tab === "jobs"
                    ? "Nội dung tin tuyển dụng"
                    : tab === "users"
                      ? "Thông tin tài khoản"
                      : tab === "reports"
                        ? "Chi tiết báo cáo"
                        : "Chi tiết hoạt động"
              }
              tabIndex={-1}
              className="admin-detail-panel-wrapper"
            >
              <div className="admin-detail-panel-heading">
                <h2>
                  {tab === "companies" || tab === "company-verifications"
                    ? "Hồ sơ doanh nghiệp"
                    : tab === "jobs"
                      ? "Nội dung tin tuyển dụng"
                      : tab === "users"
                        ? "Thông tin tài khoản"
                        : tab === "reports"
                          ? "Chi tiết báo cáo"
                          : "Chi tiết hoạt động"}
                </h2>
                <button
                  type="button"
                  className="admin-icon-button"
                  aria-label="Đóng chi tiết"
                  title="Đóng chi tiết"
                  onClick={handleCloseDetail}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
              <AdminDetail
                row={detail}
                tab={tab}
                pending={pending}
                onChoose={choose}
                onClose={handleCloseDetail}
                onEdit={handleStartEdit}
              />
            </div>
          )}
          {!loading && !error && total > 0 && (
            <div className="admin-pagination">
              <div className="admin-pagination-controls">
                <button
                  className="btn btn-secondary admin-pagination-btn"
                  aria-label="Trang trước"
                  disabled={loading || page === 1}
                  onClick={() => {
                    setPage((p) => p - 1);
                    setDetail(null);
                  }}
                >
                  <ChevronLeft size={18} aria-hidden="true" />
                </button>
                <span className="admin-pagination-current" aria-live="polite">
                  {`Trang ${page} / ${Math.max(1, Math.ceil(total / pageSize))}`}
                </span>
                <button
                  className="btn btn-secondary admin-pagination-btn"
                  aria-label="Trang sau"
                  disabled={loading || page * pageSize >= total}
                  onClick={() => {
                    setPage((p) => p + 1);
                    setDetail(null);
                  }}
                >
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              </div>
              <div className="pagination-size">
                <label htmlFor="admin-page-size">Hiển thị</label>
                <Select
                  id="admin-page-size"
                  className="select"
                  value={pageSize}
                  disabled={loading}
                  onChange={(event) => {
                    setPageSize(Number(event.target.value));
                    setPage(1);
                    setDetail(null);
                  }}
                >
                  <option value="10">10 / trang</option>
                  <option value="20">20 / trang</option>
                  <option value="50">50 / trang</option>
                </Select>
              </div>
            </div>
          )}
        </section>
      </>
      {editingCompany && (
        <AdminDialog
          title={`Chỉnh sửa thông tin: ${String(editingCompany.name || "Doanh nghiệp")}`}
          pending={editPending}
          onClose={() => setEditingCompany(null)}
        >
          <Form
            noValidate
            onSubmit={handleSaveCompany}
            className="admin-edit-form"
          >
            <div className="admin-detail-body">

              <div className="admin-form-grid">
                <label className="field">
                  Tên công ty *
                  <input
                    className="input"
                    required
                    value={editForm.name}
                    onChange={(e) =>
                      setEditForm({ ...editForm, name: e.target.value })
                    }
                  />
                </label>
                <label className="field">
                  Mã số thuế
                  <input
                    className="input"
                    value={editForm.taxCode}
                    onChange={(e) =>
                      setEditForm({ ...editForm, taxCode: e.target.value })
                    }
                  />
                </label>
                <label className="field">
                  Website
                  <input
                    className="input"
                    type="url"
                    placeholder="https://example.com"
                    value={editForm.website}
                    onChange={(e) =>
                      setEditForm({ ...editForm, website: e.target.value })
                    }
                  />
                </label>
                <label className="field">
                  Lĩnh vực hoạt động
                  <input
                    className="input"
                    placeholder="VD: Công nghệ thông tin, Bán lẻ..."
                    value={editForm.industry}
                    onChange={(e) =>
                      setEditForm({ ...editForm, industry: e.target.value })
                    }
                  />
                </label>
                <label className="field">
                  Quy mô nhân sự
                  <Select
                    className="select"
                    value={editForm.size}
                    onChange={(e) =>
                      setEditForm({ ...editForm, size: e.target.value })
                    }
                  >
                    <option value="">Chưa chọn</option>
                    <option value="1-10">1-10 nhân viên</option>
                    <option value="11-50">11-50 nhân viên</option>
                    <option value="51-200">51-200 nhân viên</option>
                    <option value="201-500">201-500 nhân viên</option>
                    <option value="500+">500+ nhân viên</option>
                  </Select>
                </label>
                <label className="field" style={{ gridColumn: "1 / -1" }}>
                  Địa chỉ trụ sở
                  <input
                    className="input"
                    value={editForm.address}
                    onChange={(e) =>
                      setEditForm({ ...editForm, address: e.target.value })
                    }
                  />
                </label>
                <label className="field" style={{ gridColumn: "1 / -1" }}>
                  Mô tả công ty
                  <textarea
                    className="textarea"
                    rows={4}
                    value={editForm.description}
                    onChange={(e) =>
                      setEditForm({ ...editForm, description: e.target.value })
                    }
                  />
                </label>
              </div>
            </div>
            <ErrorMessage kind="form">{editError ? <>
                  {editError}
                </> : null}</ErrorMessage>
            <div className="admin-dialog-footer">
              <button
                className="btn"
                type="button"
                disabled={editPending}
                onClick={() => {
                  setEditingCompany(null);
                  setEditError("");
                }}
              >
                Hủy
              </button>
              <button
                className="btn btn-primary"
                type="submit"
                disabled={editPending}
                aria-busy={editPending}
              >
                {editPending ? "Đang lưu…" : "Lưu thay đổi"}
              </button>
            </div>
          </Form>
        </AdminDialog>
      )}
      {command && (
        <AdminDialog
          title={command.label}
          pending={pending}
          onClose={() => {
            setCommand(null);
            setCommandError("");
          }}
        >
          <Form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              return execute();
            }}
          >
            <div className="admin-detail-body">
              <p className="admin-command-subject">{command.subject}</p>
              <p className="admin-data-note">
                Thao tác sẽ được ghi vào nhật ký quản trị. Kiểm tra thông tin
                trước khi xác nhận.
              </p>
              {command.path.endsWith("/moderation") && (
                <p className="admin-data-note">
                  Nội dung sẽ bị ẩn khỏi các trang công khai. Hồ sơ, đơn ứng tuyển
                  và lịch sử liên quan vẫn được giữ lại; có thể khôi phục tại danh
                  sách này.
                </p>
              )}
              {command.needsReason && (
                <label className="field">
                  Lý do / kết quả xử lý
                  <textarea
                    id="admin-reason"
                    className="textarea"
                    name="moderation-reason"
                    maxLength={500}
                    rows={4}
                    disabled={pending}
                    value={reason}
                    onChange={(e) => {
                      setReason(e.target.value);
                      if (commandError) setCommandError("");
                    }}
                    aria-required="true"
                    aria-invalid={!!commandError}
                    aria-describedby={
                      commandError ? "admin-command-error" : undefined
                    }
                    placeholder="Nhập lý do cụ thể để đối soát…"
                  />
                  <span className="admin-character-count">
                    {reason.length}/500 ký tự
                  </span>
                </label>
              )}

            </div>
            <ErrorMessage kind="form" id="admin-command-error">{commandError ? <>
                  {commandError}
                </> : null}</ErrorMessage>
            <div className="admin-dialog-footer">
              <button
                className="btn"
                type="button"
                disabled={pending}
                onClick={() => {
                  setCommand(null);
                  setCommandError("");
                }}
              >
                Quay lại
              </button>
              <button
                className={`btn ${command.needsReason ? "admin-confirm-danger" : "btn-primary"}`}
                type="submit"
                disabled={pending}
                aria-busy={pending}
              >
                {pending ? "Đang xử lý…" : "Xác nhận"}
              </button>
            </div>
          </Form>
        </AdminDialog>
      )}
    </main>
  );
}
