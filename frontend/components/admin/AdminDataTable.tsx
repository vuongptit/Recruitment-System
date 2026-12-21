import { StateFeedback } from "../StateFeedback";
import { LoadingState } from "../LoadingState";

import { DataRegion } from "@/components/DataRegion";
import { ItemActionGroup } from "../ItemActionGroup";
import { ExternalPlatformLink } from "@/components/ExternalPlatformLink";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { TableSkeletonRows } from "../TableSkeletonRows";
import { useState, useEffect } from "react";
import { Award, Ban, Banknote, BriefcaseBusiness, Building2, CalendarDays, CheckCircle2, Clock3, Eye, FileText, Globe, Image as ImageIcon, Info, LockKeyhole, LockKeyholeOpen, MapPin, RotateCcw, ShieldCheck, Tag, UsersRound, Video as VideoIcon, XCircle } from "lucide-react";
import { requestApi } from "../../lib/apiClient";
import { StatusBadge } from "../ui";
import { auditActions, auditOutcomes, auditTitle } from "@/lib/adminAudit";
import { jobStatusLabel } from "../../lib/recruitmentLabels";
import { NotificationTypeIcon } from "../NotificationTypeIcon";
import { getNotificationConfig } from "@/lib/notificationConfig";
import { InlineAlert } from "@/components/InlineAlert";


const companyConfig = getNotificationConfig("company_verification");

export type AdminRow = Record<string, unknown>;
export type AdminTab =
  | "companies"
  | "company-verifications"
  | "jobs"
  | "users"
  | "reports"
  | "audit";
export const roleLabels: Record<string, string> = {
  CANDIDATE: "Ứng viên",
  RECRUITER: "Nhà tuyển dụng",
  ADMIN: "Quản trị viên",
};
export const reportLabels: Record<string, string> = {
  OPEN: "Mới gửi",
  PROCESSING: "Đang xử lý",
  RESOLVED: "Đã xử lý",
  DISMISSED: "Đã bỏ qua",
};
export const targetLabels: Record<string, string> = {
  JOB: "Tin tuyển dụng",
  COMPANY: "Công ty",
  USER: "Tài khoản",
  AUTH: "Tài khoản",
  REPORT: "Báo cáo vi phạm",
};
const text = (value: unknown, fallback = "Chưa cập nhật") =>
  typeof value === "string" && value.trim()
    ? value
    : typeof value === "number"
      ? String(value)
      : fallback;
const date = (value: unknown, withTime = false) => {
  const parsed = new Date(String(value ?? ""));
  return Number.isNaN(parsed.getTime())
    ? "Chưa cập nhật"
    : new Intl.DateTimeFormat("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
        dateStyle: "short",
        ...(withTime ? { timeStyle: "short" as const } : {}),
      }).format(parsed);
};
export const rowTitle = (row: AdminRow) =>
  text(
    row.name ??
      row.title ??
      row.email ??
      row.reason ??
      auditActions[String(row.action)] ??
      row.action,
    String(row.id),
  );

export function AdminDataTable({
  tab,
  rows,
  loading = false,
  pending,
  onDetail,
  onChoose,
  onEdit,
}: {
  tab: AdminTab;
  rows: AdminRow[];
  loading?: boolean;
  pending: boolean;
  onDetail: (row: AdminRow) => void;
  onChoose: (
    path: string,
    body: AdminRow,
    label: string,
    needsReason?: boolean,
    subject?: string,
  ) => void;
  onEdit?: (row: AdminRow) => void;
}) {
  const columns =
    tab === "users"
      ? [
          "Tài khoản",
          "Tên người dùng",
          "Vai trò",
          "Trạng thái",
          "Xác minh",
          "Thao tác",
        ]
      : tab === "audit"
        ? ["Hoạt động", "Đối tượng", "Kết quả", "Thời gian", "Chi tiết"]
        : tab === "reports"
          ? [
              "Nội dung phản ánh",
              "Đối tượng",
              "Trạng thái",
              "Ngày gửi",
              "Thao tác",
            ]
          : tab === "companies"
            ? ["Doanh nghiệp", "Lĩnh vực & Quy mô", "Trạng thái", "Ngày tạo", "Thao tác"]
            : tab === "company-verifications"
              ? ["Doanh nghiệp", "Lĩnh vực", "Mã số thuế", "Ngày gửi", "Thao tác"]
              : [
                  "Tin tuyển dụng",
                  "Địa điểm",
                  "Hạn ứng tuyển",
                  "Trạng thái",
                  "Thao tác",
                ];
  return (
    <DataRegion as="div" table loading={loading && rows.length > 0}
      className="admin-table-scroll"
      tabIndex={0}
      role="region"
      aria-label="Danh sách quản trị — cuộn ngang để xem đầy đủ"
    >
      <table className="admin-table refreshable-table" aria-busy={loading}>
        <caption className="sr-only">
          Danh sách {columns[0].toLowerCase()}
        </caption>
        <thead>
          <tr>
            {columns.map((label) => (
              <th scope="col" key={label} className={label === "Thao tác" ? "table-actions-heading" : undefined}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className={loading && rows.length ? "table-refreshing" : undefined}>
          {loading && !rows.length && <TableSkeletonRows columns={columns.length} />}
          {rows.map((row) => {
            const id = String(row.id);
            const subject = tab === "audit" ? auditTitle(row) : rowTitle(row);
            const choose = (
              path: string,
              body: AdminRow,
              label: string,
              needsReason = false,
            ) => onChoose(path, body, label, needsReason, subject);
            return (
              <tr key={id}>
                <td>
                  <div className="admin-record">
                    {tab === "reports" ? <NotificationTypeIcon type="report_created" className="admin-record-avatar" size={18} /> : tab !== "audit" && (
                      <span
                        className={`admin-record-avatar ${tab === "companies" || tab === "company-verifications" ? "admin-company-avatar" : ""}`}
                        style={tab === "companies" || tab === "company-verifications" ? { background: companyConfig.bgColor, color: companyConfig.textColor } : undefined}
                        aria-hidden="true"
                      >
                        {(tab === "companies" || tab === "company-verifications") &&
                        typeof (row.logoUrl ?? (row.logo as Record<string, unknown> | undefined)?.url) === "string" &&
                        /^https?:\/\//.test(String(row.logoUrl ?? (row.logo as Record<string, unknown> | undefined)?.url)) ? (
                          <img
                            src={String(row.logoUrl ?? (row.logo as Record<string, unknown> | undefined)?.url)}
                            alt=""
                            width={36}
                            height={36}
                            loading="lazy"
                          />
                        ) : tab === "users" ? (
                          text(row.email).slice(0, 1).toUpperCase()
                        ) : tab === "jobs" ? (
                          <BriefcaseBusiness size={18} />
                        ) : (
                          <Building2 size={18} />
                        )}
                      </span>
                    )}
                    <div>
                      <strong>{subject}</strong>
                      <small>
                        {tab === "companies" || tab === "company-verifications"
                          ? text(row.taxCode, "Chưa có mã số thuế")
                          : tab === "jobs"
                            ? text(
                                row.companyName ?? row.company_name,
                                "Doanh nghiệp tuyển dụng",
                              )
                            : tab === "users"
                              ? text(row.locked_reason, "")
                              : tab === "reports"
                                ? text(row.description, "")
                                : typeof row.reason === "string" &&
                                    row.reason.trim()
                                  ? `Lý do: ${row.reason}`
                                  : "Không có ghi chú"}
                      </small>
                    </div>
                  </div>
                </td>
                {tab === "users" ? (
                  <>
                    <td>
                      {text(
                        row.fullName ?? row.full_name ?? row.name,
                        "Chưa cập nhật",
                      )}
                    </td>
                    <td>
                      <StatusBadge tone="neutral">
                        {roleLabels[String(row.role)] || "Chưa rõ vai trò"}
                      </StatusBadge>
                    </td>
                    <td>
                      <StatusBadge tone={row.is_locked ? "danger" : "success"}>
                        {row.is_locked ? "Đã khóa" : "Đang mở"}
                      </StatusBadge>
                    </td>
                    <td>
                      <StatusBadge
                        tone={row.is_verified ? "success" : "warning"}
                      >
                        {row.is_verified ? "Đã xác minh" : "Chưa xác minh"}
                      </StatusBadge>
                    </td>
                  </>
                ) : tab === "audit" ? (
                  <>
                    <td>
                      <strong className="admin-target-label">
                        {text(
                          row.target_label,
                          "Chưa lấy được thông tin đối tượng",
                        )}
                      </strong>
                      <small className="admin-cell-subtitle">
                        {targetLabels[String(row.target_type)] ||
                          "Đối tượng quản trị"}
                        {row.target_role && roleLabels[String(row.target_role)]
                          ? ` · ${roleLabels[String(row.target_role)]}`
                          : ""}
                      </small>
                    </td>
                    <td>
                      <StatusBadge
                        tone={
                          String(row.outcome).includes("FAIL")
                            ? "danger"
                            : ["SUCCESS", "SUCCEEDED"].includes(
                                  String(row.outcome),
                                )
                              ? "success"
                              : row.outcome === "UNKNOWN"
                                ? "warning"
                                : "neutral"
                        }
                      >
                        {auditOutcomes[String(row.outcome)] || "Chưa xác định kết quả"}
                      </StatusBadge>
                    </td>
                    <td className="admin-nowrap">
                      {date(row.created_at, true)}
                    </td>
                  </>
                ) : tab === "reports" ? (
                  <>
                    <td>
                      {targetLabels[String(row.target_type)] ||
                        "Chưa rõ loại đối tượng"}
                    </td>
                    <td>
                      <StatusBadge
                        tone={
                          row.status === "OPEN" || row.status === "PROCESSING"
                            ? "warning"
                            : "neutral"
                        }
                      >
                        {reportLabels[String(row.status)] || "Chưa rõ trạng thái"}
                      </StatusBadge>
                    </td>
                    <td className="admin-nowrap">{date(row.created_at)}</td>
                  </>
                ) : tab === "companies" ? (
                  <>
                    <td>
                      <strong>{text(row.industry)}</strong>
                      {row.size ? (
                        <small className="admin-cell-subtitle">
                          {String(row.size)} nhân sự
                        </small>
                      ) : null}
                    </td>
                    <td>
                      <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                        <StatusBadge tone={row.verifiedStatus === "VERIFIED" ? "success" : row.verifiedStatus === "REJECTED" ? "danger" : "warning"}>
                          {row.verifiedStatus === "VERIFIED" ? "Đã xác minh" : row.verifiedStatus === "REJECTED" ? "Từ chối" : "Chờ xác minh"}
                        </StatusBadge>
                        {row.isSuspended ? (
                          <StatusBadge tone="danger">Đình chỉ</StatusBadge>
                        ) : null}
                      </div>
                    </td>
                    <td className="admin-nowrap">
                      {date(row.createdAt ?? row.created_at)}
                    </td>
                  </>
                ) : tab === "company-verifications" ? (
                  <>
                    <td>{text(row.industry)}</td>
                    <td><code>{text(row.taxCode)}</code></td>
                    <td className="admin-nowrap">{date(row.createdAt ?? row.created_at)}</td>
                  </>
                ) : (
                  <>
                    <td>{text(row.location)}</td>
                    <td className="admin-nowrap">{date(row.deadline)}</td>
                    <td>
                      <StatusBadge tone={row.isSuspended ? "danger" : row.status === "PUBLISHED" ? "success" : row.status === "REJECTED" ? "danger" : "warning"}>
                        {row.isSuspended ? "Đã gỡ" : jobStatusLabel(String(row.status))}
                      </StatusBadge>
                    </td>
                  </>
                )}
                <td className="table-actions-cell">
                  <div className="admin-row-actions">
                    <button
                      type="button"
                      className="admin-icon-button"
                      aria-label={`Xem chi tiết ${subject}`}
                      title="Xem chi tiết"
                      onClick={() => onDetail(row)}
                    >
                      <Eye size={17} aria-hidden="true" />
                    </button>
                    {(tab === "companies" || tab === "company-verifications") && onEdit && (
                      <ItemActionGroup label={subject} disabled={pending} onEdit={() => onEdit(row)} />
                    )}
                    {(tab === "companies" || tab === "company-verifications") && row.verifiedStatus === "PENDING" && (
                      <>
                        <button
                          type="button"
                          className="admin-icon-button admin-icon-restore"
                          aria-label={`Duyệt công ty ${subject}`}
                          title="Duyệt công ty"
                          disabled={pending}
                          onClick={() =>
                            choose(
                              `companies/${id}/verify`,
                              { decision: "APPROVE" },
                              "Duyệt công ty",
                            )
                          }
                        >
                          <CheckCircle2 size={16} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="admin-icon-button admin-icon-suspend"
                          aria-label={`Từ chối công ty ${subject}`}
                          title="Từ chối công ty"
                          disabled={pending}
                          onClick={() =>
                            choose(
                              `companies/${id}/verify`,
                              { decision: "REJECT" },
                              "Từ chối công ty",
                              true,
                            )
                          }
                        >
                          <XCircle size={16} aria-hidden="true" />
                        </button>
                      </>
                    )}
                    {tab === "jobs" && row.status === "PENDING_APPROVAL" && (
                      <>
                        <button
                          type="button"
                          className="admin-icon-button admin-icon-restore"
                          aria-label={`Duyệt tin ${subject}`}
                          title="Duyệt tin"
                          disabled={pending}
                          onClick={() =>
                            choose(`jobs/${id}/approve`, {}, "Duyệt tin")
                          }
                        >
                          <CheckCircle2 size={16} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="admin-icon-button admin-icon-suspend"
                          aria-label={`Từ chối tin ${subject}`}
                          title="Từ chối tin"
                          disabled={pending}
                          onClick={() =>
                            choose(`jobs/${id}/reject`, {}, "Từ chối tin", true)
                          }
                        >
                          <XCircle size={16} aria-hidden="true" />
                        </button>
                      </>
                    )}
                    {(tab === "companies" || tab === "company-verifications" || tab === "jobs") && (
                      <button
                        type="button"
                        className={`admin-icon-button ${row.isSuspended ? "admin-icon-restore" : "admin-icon-suspend"}`}
                        disabled={pending || typeof row.aggregateVersion !== "number"}
                        aria-label={`${row.isSuspended ? (tab === "jobs" ? "Khôi phục tin tuyển dụng" : "Khôi phục công ty") : (tab === "jobs" ? "Gỡ tin tuyển dụng" : "Đình chỉ công ty")} ${subject}`}
                        title={typeof row.aggregateVersion !== "number" ? "Thiếu phiên bản dữ liệu để cập nhật an toàn" : row.isSuspended ? (tab === "jobs" ? "Khôi phục tin tuyển dụng" : "Khôi phục công ty") : (tab === "jobs" ? "Gỡ tin tuyển dụng" : "Đình chỉ công ty")}
                        onClick={() => {
                          const suspended = !row.isSuspended;
                          choose(
                            `${tab === "company-verifications" ? "companies" : tab}/${id}/moderation`,
                            { suspended, expectedVersion: row.aggregateVersion, operationId: crypto.randomUUID() },
                            suspended ? (tab === "jobs" ? "Gỡ tin tuyển dụng" : "Đình chỉ công ty") : (tab === "jobs" ? "Khôi phục tin tuyển dụng" : "Khôi phục công ty"),
                            true,
                          );
                        }}
                      >
                        {row.isSuspended ? <RotateCcw size={16} aria-hidden="true" /> : <Ban size={16} aria-hidden="true" />}

                      </button>
                    )}
                    {tab === "users" && (
                      <button
                        type="button"
                        className={`admin-icon-button ${row.is_locked ? "admin-icon-restore" : "admin-icon-suspend"}`}
                        aria-label={`${row.is_locked ? "Mở khóa tài khoản" : "Khóa tài khoản"} ${subject}`}
                        title={
                          row.role === "ADMIN"
                            ? "Không thể khóa tài khoản quản trị viên"
                            : row.is_locked
                              ? "Mở khóa tài khoản"
                              : "Khóa tài khoản"
                        }
                        disabled={pending || row.role === "ADMIN"}
                        onClick={() =>
                          choose(
                            `users/${id}/lock`,
                            { locked: !row.is_locked },
                            row.is_locked
                              ? "Mở khóa tài khoản"
                              : "Khóa tài khoản",
                            !row.is_locked,
                          )
                        }
                      >
                        {row.is_locked ? <LockKeyholeOpen size={16} aria-hidden="true" /> : <LockKeyhole size={16} aria-hidden="true" />}
                      </button>
                    )}
                    {tab === "reports" && row.status === "OPEN" && (
                      <>
                        <button
                          type="button"
                          className="admin-icon-button"
                          aria-label={`Bỏ qua báo cáo ${subject}`}
                          title="Bỏ qua báo cáo"
                          disabled={pending}
                          onClick={() =>
                            choose(
                              `reports/${id}`,
                              {
                                status: "DISMISSED",
                                expectedVersion: row.version,
                              },
                              "Bỏ qua báo cáo",
                              true,
                            )
                          }
                        >
                          <XCircle size={16} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="admin-icon-button admin-icon-suspend"
                          aria-label={`Xử lý báo cáo ${subject}`}
                          title={
                            row.target_type === "USER"
                              ? "Chấp nhận báo cáo và khóa tài khoản"
                              : row.target_type === "COMPANY"
                                ? "Chấp nhận báo cáo và đình chỉ công ty"
                                : "Chấp nhận báo cáo và gỡ tin tuyển dụng"
                          }
                          disabled={pending}
                          onClick={() =>
                            choose(
                              `reports/${id}`,
                              {
                                status: "RESOLVED",
                                expectedVersion: row.version,
                              },
                              row.target_type === "USER"
                                ? "Chấp nhận báo cáo và khóa tài khoản"
                                : row.target_type === "COMPANY"
                                  ? "Chấp nhận báo cáo và đình chỉ công ty"
                                  : "Chấp nhận báo cáo và gỡ tin tuyển dụng",
                              true,
                            )
                          }
                        >
                          <CheckCircle2 size={16} aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </DataRegion>
  );
}

export function AdminCompanyDetail({
  row,
  pending = false,
  onChoose,
  onClose,
  onEdit,
}: {
  row: AdminRow;
  pending?: boolean;
  onChoose?: (
    path: string,
    body: AdminRow,
    label: string,
    needsReason?: boolean,
    subject?: string,
  ) => void;
  onClose?: () => void;
  onEdit?: (row: AdminRow) => void;
}) {
  const [subTab, setSubTab] = useState<"overview" | "members" | "jobs">("overview");
  const [jobs, setJobs] = useState<AdminRow[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [jobsError, setJobsError] = useState("");
  const [jobsReload, setJobsReload] = useState(0);

  const id = String(row.id || "");

  useEffect(() => {
    if (subTab === "jobs" && id) {
      setJobsLoading(true);
      setJobsError("");
      requestApi<AdminRow[] | { items?: AdminRow[] }>(
        `/api/admin/jobs?companyId=${id}`,
        { privateData: true },
      )
        .then((res) => {
          const payload = res.data;
          const items = Array.isArray(payload) ? payload : payload?.items ?? [];
          setJobs(items);
        })
        .catch(() => setJobsError("Chưa tải được tin tuyển dụng."))
        .finally(() => setJobsLoading(false));
    }
  }, [subTab, id, jobsReload]);

  const members = Array.isArray(row.members)
    ? (row.members as Array<{
        id: string;
        userId: string;
        role: string;
        joinedAt: string;
      }>)
    : [];
  const name = String(row.name || "Doanh nghiệp");
  const taxCode = text(row.taxCode);
  const industry = text(row.industry);
  const size = text(row.size);
  const address = text(row.address);
  const website =
    typeof row.website === "string" && row.website.trim()
      ? row.website.trim()
      : null;
  const description = text(row.description);
  const verifiedStatus = String(row.verifiedStatus || "PENDING");
  const rejectReason =
    typeof row.rejectReason === "string" && row.rejectReason.trim()
      ? row.rejectReason.trim()
      : null;
  const suspensionReason =
    typeof row.suspensionReason === "string" && row.suspensionReason.trim()
      ? row.suspensionReason.trim()
      : null;
  const isSuspended = Boolean(row.isSuspended);
  const ownerName = text(
    row.ownerName || row.ownerEmail || row.email,
    "Đang đồng bộ thành viên",
  );
  const createdAt = row.createdAt;
  const updatedAt = row.updatedAt;

  const logoUrl =
    (row.logo as { url?: string } | undefined)?.url ||
    (typeof row.logoUrl === "string" ? row.logoUrl : null);

  const rawMedia = Array.isArray(row.media)
    ? (row.media as Array<{
        url: string;
        type?: string;
        sortOrder?: number;
      }>)
    : [];

  const verifiedStatusLabels: Record<string, string> = {
    VERIFIED: "Đã xác minh",
    PENDING: "Chờ xác minh",
    REJECTED: "Đã từ chối",
    UNVERIFIED: "Chưa xác minh",
  };

  const statusTone: "warning" | "success" | "danger" | "neutral" =
    isSuspended
      ? "danger"
      : row.verifiedStatus === "VERIFIED"
        ? "success"
        : row.verifiedStatus === "REJECTED"
          ? "danger"
          : "warning";

  const statusLabel = isSuspended
    ? "Đã đình chỉ"
    : verifiedStatusLabels[verifiedStatus] || "Chờ xác minh";

  return (
    <div className="admin-company-detail">
{/* Sub tabs navigation */}
      <SegmentedTabs className="admin-detail-subtabs sliding-tabs-host" role="tablist" aria-label="Mục chi tiết doanh nghiệp" as="div" activeKey={subTab}>

        <button
          type="button"
          role="tab"
          aria-selected={subTab === "overview"}
          className={`admin-detail-subtab ${subTab === "overview" ? "is-active" : ""}`}
          onClick={() => setSubTab("overview")}
        >
          <Building2 size={15} aria-hidden="true" />
          <span>Thông tin chung</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "members"}
          className={`admin-detail-subtab ${subTab === "members" ? "is-active" : ""}`}
          onClick={() => setSubTab("members")}
        >
          <UsersRound size={15} aria-hidden="true" />
          <span>Thành viên & HR {members.length ? `(${members.length})` : ""}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "jobs"}
          className={`admin-detail-subtab ${subTab === "jobs" ? "is-active" : ""}`}
          onClick={() => setSubTab("jobs")}
        >
          <BriefcaseBusiness size={15} aria-hidden="true" />
          <span>Tin tuyển dụng {jobs.length ? `(${jobs.length})` : ""}</span>
        </button>
</SegmentedTabs>

      <div className="tab-panel-motion">
      {subTab === "overview" && (
        <>
          {/* 4 Overview metric cards */}
          <section className="admin-company-metrics" aria-label="Tóm tắt công ty">
            <div className="admin-company-metric-card">
              <span className="metric-label">Trạng thái</span>
              <strong className={`metric-value tone-${statusTone}`}>
                {statusLabel}
              </strong>
              <span className="metric-sub">Xác minh doanh nghiệp</span>
            </div>
            <div className="admin-company-metric-card">
              <span className="metric-label">Lĩnh vực</span>
              <strong className="metric-value">{industry}</strong>
              <span className="metric-sub">Thông tin doanh nghiệp</span>
            </div>
            <div className="admin-company-metric-card">
              <span className="metric-label">Người đại diện / Sở hữu</span>
              <strong className="metric-value">{ownerName}</strong>
              <span className="metric-sub">Quyền quản lý công ty</span>
            </div>
            <div className="admin-company-metric-card">
              <span className="metric-label">Quy mô</span>
              <strong className="metric-value">
                {size !== "Chưa cập nhật" ? `${size} nhân sự` : "Chưa cập nhật"}
              </strong>
              <span className="metric-sub">Quy mô nhân sự</span>
            </div>
          </section>

          {/* Main 2-column layout */}
          <div className="admin-company-layout">
            {/* Left Column */}
            <div className="admin-company-main">
              {/* Header */}
              <div className="admin-company-header">
                <div className="admin-company-brand">
                  {logoUrl ? (
                    <img
                      src={logoUrl}
                      alt={`Logo ${name}`}
                      className="admin-company-logo-avatar"
                    />
                  ) : (
                    <div className="admin-company-logo-fallback" aria-hidden="true">
                      <Building2 size={32} />
                    </div>
                  )}
                  <div className="admin-company-title-wrap">
                    <h2>{name}</h2>
                    <p className="admin-company-meta">
                      MST {taxCode} · Chủ sở hữu {ownerName}
                    </p>
                  </div>
                </div>
                <StatusBadge tone={statusTone}>{statusLabel}</StatusBadge>
              </div>

              {/* Legal Notice */}
              <InlineAlert variant="info">
                <strong>Hồ sơ pháp lý</strong>
                <p>
                  Đổi tên hoặc mã số thuế khi đã xác minh sẽ đưa công ty về trạng
                  thái chờ duyệt.
                </p>
              </InlineAlert>

              {/* Status Notice */}
              {verifiedStatus === "PENDING" && !isSuspended && (
                <InlineAlert variant="warning" aria-live="polite">
                  <strong>Đang chờ xác minh</strong>
                  <p>Hồ sơ đã được gửi và đang chờ Admin xem xét.</p>
                </InlineAlert>
              )}
              {verifiedStatus === "VERIFIED" && !isSuspended && (
                <InlineAlert variant="success" aria-live="polite">
                  <strong>Đã xác minh</strong>
                  <p>
                    Hồ sơ công ty đã được kiểm duyệt và xác thực hợp lệ trên hệ thống.
                  </p>
                </InlineAlert>
              )}
              {verifiedStatus === "REJECTED" && !isSuspended && (
                <InlineAlert variant="error" aria-live="polite">
                  <strong>Đã từ chối xác minh</strong>
                  <p>Hồ sơ doanh nghiệp đã bị từ chối yêu cầu xác thực.</p>
                  {rejectReason && (
                    <p className="admin-notice-reason">
                      <strong>Lý do từ chối:</strong> {rejectReason}
                    </p>
                  )}
                </InlineAlert>
              )}
              {isSuspended && (
                <InlineAlert variant="error" aria-live="polite">
                  <strong>Doanh nghiệp đang bị đình chỉ</strong>
                  <p>Công ty đang tạm thời bị ẩn khỏi hệ thống.</p>
                  {suspensionReason && (
                    <p className="admin-notice-reason">
                      <strong>Lý do đình chỉ:</strong> {suspensionReason}
                    </p>
                  )}
                </InlineAlert>
              )}

              {/* Fact items list */}
              <dl className="admin-company-facts">
                <div className="admin-fact-row">
                  <dt>
                    <Building2 size={16} aria-hidden="true" /> Lĩnh vực
                  </dt>
                  <dd>{industry}</dd>
                </div>
                <div className="admin-fact-row">
                  <dt>
                    <UsersRound size={16} aria-hidden="true" /> Quy mô
                  </dt>
                  <dd>
                    {size !== "Chưa cập nhật"
                      ? `${size} nhân sự`
                      : "Chưa cập nhật"}
                  </dd>
                </div>
                <div className="admin-fact-row">
                  <dt>
                    <MapPin size={16} aria-hidden="true" /> Địa chỉ
                  </dt>
                  <dd>{address}</dd>
                </div>
                <div className="admin-fact-row">
                  <dt>
                    <Globe size={16} aria-hidden="true" /> Trang web
                  </dt>
                  <dd>
                    {website ? (
                      <ExternalPlatformLink
                        href={
                          website.startsWith("http")
                            ? website
                            : `https://${website}`
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="admin-text-link"
                      >
                        {website} 
                      </ExternalPlatformLink>
                    ) : (
                      "Chưa cập nhật"
                    )}
                  </dd>
                </div>
                <div className="admin-fact-row">
                  <dt>
                    <FileText size={16} aria-hidden="true" /> Mã số thuế
                  </dt>
                  <dd>{taxCode}</dd>
                </div>
                <div className="admin-fact-row full-width">
                  <dt>
                    <Info size={16} aria-hidden="true" /> Giới thiệu
                  </dt>
                  <dd className="admin-company-description">{description}</dd>
                </div>
                {Boolean(createdAt) && (
                  <div className="admin-fact-row">
                    <dt>
                      <CalendarDays size={16} aria-hidden="true" /> Ngày gửi hồ sơ
                    </dt>
                    <dd>{date(createdAt, true)}</dd>
                  </div>
                )}
                {Boolean(updatedAt) && (
                  <div className="admin-fact-row">
                    <dt>
                      <CalendarDays size={16} aria-hidden="true" /> Cập nhật gần nhất
                    </dt>
                    <dd>{date(updatedAt, true)}</dd>
                  </div>
                )}
                {typeof row.aggregateVersion === "number" && (
                  <div className="admin-fact-row">
                    <dt>
                      <FileText size={16} aria-hidden="true" /> Phiên bản dữ liệu
                    </dt>
                    <dd>{String(row.aggregateVersion)}</dd>
                  </div>
                )}
              </dl>
            </div>

            {/* Right Column: Media */}
            <div className="admin-company-side">
              <div className="admin-side-card">
                <div className="admin-side-head">
                  <h3>Thư viện hình ảnh và video</h3>
                  <p>Ảnh đại diện, không gian làm việc và tư liệu công ty.</p>
                </div>

                {/* Logo Preview */}
                <div className="admin-media-group">
                  <span className="admin-media-group-label">Logo công ty</span>
                  {logoUrl ? (
                    <div className="admin-logo-card">
                      <img
                        src={logoUrl}
                        alt={`Logo ${name}`}
                        className="admin-logo-large-preview"
                      />
                      <ExternalPlatformLink
                        href={logoUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="admin-icon-link"
                      >
                        Xem ảnh gốc 
                      </ExternalPlatformLink>
                    </div>
                  ) : (
                    <div className="admin-media-empty-item">
                      <Building2 size={24} aria-hidden="true" />
                      <span>Chưa cập nhật logo</span>
                    </div>
                  )}
                </div>

                {/* Gallery */}
                <div className="admin-media-group">
                  <div className="admin-media-group-head">
                    <span className="admin-media-group-label">
                      Hình ảnh & Video ({rawMedia.length})
                    </span>
                  </div>
                  {rawMedia.length > 0 ? (
                    <div className="admin-media-grid">
                      {rawMedia.map((item, idx) => (
                        <div key={item.url || idx} className="admin-media-item">
                          {item.type === "VIDEO" ? (
                            <video
                              controls
                              preload="metadata"
                              className="admin-media-video"
                            >
                              <source src={item.url} />
                            </video>
                          ) : (
                            <ExternalPlatformLink
                              href={item.url}
                              target="_blank"
                              rel="noreferrer"
                              className="admin-media-thumb-link"
                              title="Xem ảnh gốc"
                            >
                              <img
                                src={item.url}
                                alt={`Ảnh ${idx + 1}`}
                                loading="lazy"
                                className="admin-media-thumb"
                              />
                              <span className="admin-media-zoom">

                              </span>
                            </ExternalPlatformLink>
                          )}
                          <span className="admin-media-tag">
                            {item.type === "VIDEO" ? (
                              <>
                                <VideoIcon size={11} /> Video
                              </>
                            ) : (
                              <>
                                <ImageIcon size={11} /> Ảnh
                              </>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="admin-media-empty-state">
                      <ImageIcon size={28} aria-hidden="true" />
                      <p>Doanh nghiệp chưa bổ sung ảnh hoặc video giới thiệu.</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {subTab === "members" && (
        <div className="admin-members-list">
          {members.length > 0 ? (
            members.map((m) => (
              <div key={m.id} className="admin-member-card">
                <div className="admin-member-info">
                  <div className="admin-member-avatar" aria-hidden="true">
                    {m.role === "OWNER" ? "👑" : "👤"}
                  </div>
                  <div className="admin-member-details">
                    <strong>Mã tài khoản: {m.userId}</strong>
                    <small>Gia nhập: {date(m.joinedAt, true)}</small>
                  </div>
                </div>
                <StatusBadge tone={m.role === "OWNER" ? "primary" : "neutral"}>
                  {m.role === "OWNER" ? "Chủ sở hữu (OWNER)" : "Thành viên (MEMBER)"}
                </StatusBadge>
              </div>
            ))
          ) : (
            <div className="admin-media-empty-state">
              <UsersRound size={28} aria-hidden="true" />
              <p>Chưa có danh sách thành viên chi tiết cho doanh nghiệp này.</p>
            </div>
          )}
        </div>
      )}

      {subTab === "jobs" && (
        <DataRegion loading={jobsLoading && jobs.length > 0} className="admin-jobs-list">
          {jobsError && <StateFeedback variant={jobs.length ? "inline-error" : "error"} description={jobsError} onRetry={() => setJobsReload(n => n + 1)} />}
          {jobsLoading && !jobs.length ? <LoadingState /> : jobs.length > 0 ? (
            jobs.map((job) => (
              <div key={String(job.id)} className="admin-job-item">
                <div className="admin-job-info">
                  <strong>{String(job.title ?? job.name ?? "Tin tuyển dụng")}</strong>
                  <small>
                    {text(job.location, "Chưa rõ địa điểm")} · Hạn nộp: {date(job.deadline)} · Đăng ngày: {date(job.createdAt ?? job.created_at)}
                  </small>
                </div>
                <StatusBadge tone={job.isSuspended ? "danger" : job.status === "PUBLISHED" ? "success" : job.status === "REJECTED" ? "danger" : "warning"}>
                  {job.isSuspended ? "Đã gỡ" : jobStatusLabel(String(job.status))}
                </StatusBadge>
              </div>
            ))
          ) : !jobsError && (
            <div className="admin-media-empty-state">
              <BriefcaseBusiness size={28} aria-hidden="true" />
              <p>Doanh nghiệp chưa đăng tin tuyển dụng nào.</p>
            </div>
          )}
        </DataRegion>
      )}
      </div>

      {/* Action Bar */}
      <div className="admin-detail-actions-bar">
        <div className="admin-detail-action-buttons">
          {onChoose && verifiedStatus === "PENDING" && (
            <>
              <button
                type="button"
                className="btn admin-approve"
                disabled={pending}
                onClick={() =>
                  onChoose(
                    `companies/${id}/verify`,
                    { decision: "APPROVE" },
                    "Duyệt công ty",
                    false,
                    name,
                  )
                }
              >
                <CheckCircle2 size={16} aria-hidden="true" />
                Duyệt công ty
              </button>
              <button
                type="button"
                className="btn admin-danger"
                disabled={pending}
                onClick={() =>
                  onChoose(
                    `companies/${id}/verify`,
                    { decision: "REJECT" },
                    "Từ chối công ty",
                    true,
                    name,
                  )
                }
              >
                <XCircle size={16} aria-hidden="true" />
                Từ chối
              </button>
            </>
          )}
          {onChoose && (
            <button
              type="button"
              className={`btn ${isSuspended ? "admin-approve" : "admin-danger"}`}
              disabled={pending || typeof row.aggregateVersion !== "number"}
              title={
                typeof row.aggregateVersion !== "number"
                  ? "Thiếu phiên bản dữ liệu để cập nhật an toàn"
                  : undefined
              }
              onClick={() => {
                const suspended = !isSuspended;
                onChoose(
                  `companies/${id}/moderation`,
                  {
                    suspended,
                    expectedVersion: row.aggregateVersion,
                    operationId: crypto.randomUUID(),
                  },
                  suspended ? "Đình chỉ công ty" : "Khôi phục công ty",
                  true,
                  name,
                );
              }}
            >
              {isSuspended ? (
                <RotateCcw size={15} aria-hidden="true" />
              ) : (
                <Ban size={15} aria-hidden="true" />
              )}
              {isSuspended ? "Khôi phục" : "Đình chỉ"}
            </button>
          )}
          {onEdit && (
            <ItemActionGroup label={String(row.name || row.id)} onEdit={() => onEdit(row)} />
          )}
        </div>
        {onClose && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
          >
            Đóng chi tiết
          </button>
        )}
      </div>
    </div>
  );
}

function formatJobContent(value: unknown) {
  if (!value) {
    return <p className="admin-job-empty">Chưa có thông tin</p>;
  }
  if (Array.isArray(value)) {
    return (
      <div className="admin-job-prose">
        {value.map((item, idx) => (
          <div key={idx} className="admin-job-line admin-job-bullet">
            <span className="admin-job-dot" aria-hidden="true">•</span>
            <span>{String(item)}</span>
          </div>
        ))}
      </div>
    );
  }
  const text = String(value).trim();
  if (!text) {
    return <p className="admin-job-empty">Chưa có thông tin</p>;
  }
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return <p className="admin-job-empty">Chưa có thông tin</p>;
  }

  return (
    <div className="admin-job-prose">
      {lines.map((line, idx) => {
        const isBullet = /^[•\-*+]\s*/.test(line);
        const cleanLine = isBullet ? line.replace(/^[•\-*+]\s*/, "") : line;
        return (
          <div
            key={idx}
            className={
              isBullet
                ? "admin-job-line admin-job-bullet"
                : "admin-job-line admin-job-paragraph"
            }
          >
            {isBullet && (
              <span className="admin-job-dot" aria-hidden="true">
                •
              </span>
            )}
            <span>{cleanLine}</span>
          </div>
        );
      })}
    </div>
  );
}

function formatSalary(row: AdminRow): string {
  if (row.isNegotiable) return "Lương thỏa thuận";
  const numMin =
    row.salaryMin !== null && row.salaryMin !== undefined
      ? Number(row.salaryMin)
      : null;
  const numMax =
    row.salaryMax !== null && row.salaryMax !== undefined
      ? Number(row.salaryMax)
      : null;
  const currency = String(row.currency || "VND");

  if (numMin && numMax) {
    if (currency === "VND" && numMin >= 1000000 && numMax >= 1000000) {
      return `${(numMin / 1000000).toLocaleString("vi-VN")} - ${(numMax / 1000000).toLocaleString("vi-VN")} triệu ${currency}`;
    }
    return `${numMin.toLocaleString("vi-VN")} – ${numMax.toLocaleString("vi-VN")} ${currency}`;
  }
  if (numMin) {
    if (currency === "VND" && numMin >= 1000000) {
      return `Từ ${(numMin / 1000000).toLocaleString("vi-VN")} triệu ${currency}`;
    }
    return `Từ ${numMin.toLocaleString("vi-VN")} ${currency}`;
  }
  if (numMax) {
    if (currency === "VND" && numMax >= 1000000) {
      return `Lên đến ${(numMax / 1000000).toLocaleString("vi-VN")} triệu ${currency}`;
    }
    return `Lên đến ${numMax.toLocaleString("vi-VN")} ${currency}`;
  }
  return "Lương thỏa thuận";
}

function formatExperience(years: unknown): string {
  if (years === undefined || years === null || years === "")
    return "Chưa cập nhật";
  const num = Number(years);
  if (isNaN(num)) return String(years);
  if (num === 0) return "Không yêu cầu KN";
  return `Từ ${num} năm kinh nghiệm`;
}

function formatDeadline(val: unknown): string {
  if (!val) return "Chưa cập nhật";
  const s = String(val).slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return s.split("-").reverse().join("/");
  }
  return String(val);
}

export function AdminJobDetail({
  row,
  pending = false,
  onChoose,
  onClose,
}: {
  row: AdminRow;
  pending?: boolean;
  onChoose?: (
    path: string,
    body: AdminRow,
    label: string,
    needsReason?: boolean,
    subject?: string,
  ) => void;
  onClose?: () => void;
}) {
  const id = String(row.id || "");
  const title = String(row.title || row.name || "Tin tuyển dụng");
  const companyName = row.companyName ? String(row.companyName) : null;
  const companyId = row.companyId ? String(row.companyId) : null;
  const isSuspended = Boolean(row.isSuspended);
  const status = String(row.status || "PENDING_APPROVAL");

  const statusLabels: Record<string, string> = {
    PUBLISHED: "Đang xuất bản",
    PENDING_APPROVAL: "Chờ phê duyệt",
    REJECTED: "Đã từ chối",
    DRAFT: "Bản nháp",
    CLOSED: "Đã đóng",
  };

  const statusTone: "warning" | "success" | "danger" | "neutral" =
    isSuspended
      ? "danger"
      : status === "PUBLISHED"
        ? "success"
        : status === "REJECTED"
          ? "danger"
          : status === "PENDING_APPROVAL"
            ? "warning"
            : "neutral";

  const statusLabel = isSuspended
    ? "Đã gỡ bỏ"
    : statusLabels[status] || "Chờ phê duyệt";

  const rawSkills: string[] = Array.isArray(row.skills)
    ? (row.skills as string[])
    : typeof row.skills === "string"
      ? (row.skills as string).split(",").map((s) => s.trim()).filter(Boolean)
      : [];

  const jobTypeMap: Record<string, string> = {
    FULL_TIME: "Toàn thời gian",
    PART_TIME: "Bán thời gian",
    CONTRACT: "Hợp đồng",
    INTERNSHIP: "Thực tập sinh",
    FREELANCE: "Tự do",
    REMOTE: "Làm việc từ xa",
  };

  const jobTypeDisplay =
    jobTypeMap[String(row.jobType || row.type || "")] ||
    String(row.jobType || row.type || "Toàn thời gian");

  return (
    <div className="admin-job-detail">
      {/* 1. Hero Header */}
      <div className="admin-job-hero">
        <div className="admin-job-hero-main">
          <div className="admin-job-icon-wrap" aria-hidden="true">
            <BriefcaseBusiness size={28} />
          </div>
          <div className="admin-job-hero-content">
            <div className="admin-job-title-row">
              <h2>{title}</h2>
              <StatusBadge tone={statusTone}>{statusLabel}</StatusBadge>
            </div>
            {companyName ? (
              <div className="admin-job-hero-meta">
                <span className="admin-job-company">
                  <Building2 size={15} aria-hidden="true" />
                  <strong>{companyName}</strong>
                </span>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* 2. TopCV 4 Highlight Metric Cards */}
      <section className="admin-job-metrics" aria-label="Điểm nhấn tin tuyển dụng">
        <div className="admin-job-metric-card">
          <div className="admin-job-metric-icon icon-salary">
            <Banknote size={22} aria-hidden="true" />
          </div>
          <div className="admin-job-metric-body">
            <span className="admin-job-metric-label">Mức lương</span>
            <strong className="admin-job-metric-value salary-highlight">
              {formatSalary(row)}
            </strong>
            <span className="admin-job-metric-sub">
              {row.isNegotiable ? "Có thể thương lượng" : "Thu nhập cạnh tranh"}
            </span>
          </div>
        </div>

        <div className="admin-job-metric-card">
          <div className="admin-job-metric-icon icon-location">
            <MapPin size={22} aria-hidden="true" />
          </div>
          <div className="admin-job-metric-body">
            <span className="admin-job-metric-label">Địa điểm</span>
            <strong className="admin-job-metric-value">
              {row.location ? String(row.location) : "Chưa cập nhật"}
            </strong>
            <span className="admin-job-metric-sub">{jobTypeDisplay}</span>
          </div>
        </div>

        <div className="admin-job-metric-card">
          <div className="admin-job-metric-icon icon-exp">
            <BriefcaseBusiness size={22} aria-hidden="true" />
          </div>
          <div className="admin-job-metric-body">
            <span className="admin-job-metric-label">Kinh nghiệm</span>
            <strong className="admin-job-metric-value">
              {formatExperience(row.experienceYears)}
            </strong>
            <span className="admin-job-metric-sub">Yêu cầu kinh nghiệm</span>
          </div>
        </div>

        <div className="admin-job-metric-card">
          <div className="admin-job-metric-icon icon-deadline">
            <CalendarDays size={22} aria-hidden="true" />
          </div>
          <div className="admin-job-metric-body">
            <span className="admin-job-metric-label">Hạn ứng tuyển</span>
            <strong className="admin-job-metric-value">
              {formatDeadline(row.deadline)}
            </strong>
            <span className="admin-job-metric-sub">Hạn nộp hồ sơ</span>
          </div>
        </div>
      </section>

      {/* 3. Moderation Notice Alerts */}
      {status === "PENDING_APPROVAL" && !isSuspended && (
        <InlineAlert variant="warning" aria-live="polite">
          <strong>⏳ Tin tuyển dụng đang chờ phê duyệt</strong>
          <p>
            Tin tuyển dụng do nhà tuyển dụng đăng tải đang chờ Quản trị viên xem
            xét nội dung và phê duyệt để xuất bản công khai.
          </p>
        </InlineAlert>
      )}
      {status === "PUBLISHED" && !isSuspended && (
        <InlineAlert variant="success" aria-live="polite">
          <strong>✅ Tin tuyển dụng đang hoạt động</strong>
          <p>
            Tin đã được duyệt và đang xuất bản trên hệ thống. Ứng viên có thể xem
            và nộp hồ sơ ứng tuyển.
          </p>
        </InlineAlert>
      )}
      {status === "REJECTED" && !isSuspended && (
        <InlineAlert variant="error" aria-live="polite">
          <strong>❌ Tin tuyển dụng đã bị từ chối</strong>
          <p>Tin không đạt tiêu chuẩn phê duyệt hoặc vi phạm chính sách đăng tuyển.</p>
          {Boolean(row.rejectionReason) && (
            <p className="admin-notice-reason">
              <strong>Lý do từ chối:</strong> {String(row.rejectionReason)}
            </p>
          )}
        </InlineAlert>
      )}
      {isSuspended && (
        <InlineAlert variant="error" aria-live="polite">
          <strong>🚫 Tin tuyển dụng đang bị gỡ bỏ</strong>
          <p>Tin đã bị tạm dừng hiển thị đối với ứng viên và cộng đồng.</p>
          {Boolean(row.suspensionReason) && (
            <p className="admin-notice-reason">
              <strong>Lý do gỡ:</strong> {String(row.suspensionReason)}
            </p>
          )}
        </InlineAlert>
      )}

      {/* 4. TopCV 2-Column Body Layout */}
      <div className="admin-job-layout">
        {/* Left Column: Job Description, Requirements, Benefits */}
        <div className="admin-job-main-column">
          {/* Section: Mô tả công việc */}
          <div className="admin-job-card">
            <h3 className="admin-job-section-title">
              <FileText size={18} aria-hidden="true" />
              Mô tả công việc
            </h3>
            {formatJobContent(row.description)}
          </div>

          {/* Section: Yêu cầu ứng viên */}
          <div className="admin-job-card">
            <h3 className="admin-job-section-title">
              <CheckCircle2 size={18} aria-hidden="true" />
              Yêu cầu ứng viên
            </h3>
            {formatJobContent(row.requirements)}
          </div>

          {/* Section: Quyền lợi được hưởng */}
          <div className="admin-job-card">
            <h3 className="admin-job-section-title">
              <Award size={18} aria-hidden="true" />
              Quyền lợi được hưởng
            </h3>
            {formatJobContent(row.benefits)}
          </div>

          {/* Section: Địa điểm làm việc */}
          {Boolean(row.location) && (
            <div className="admin-job-card">
              <h3 className="admin-job-section-title">
                <MapPin size={18} aria-hidden="true" />
                Địa điểm làm việc
              </h3>
              <p style={{ margin: 0, fontSize: "14.5px", color: "#334155" }}>
                {String(row.location)}
              </p>
            </div>
          )}
        </div>

        {/* Right Column: Key facts, Skills, Admin Audit */}
        <div className="admin-job-side-column">
          {/* Thông tin chung */}
          <div className="admin-job-card">
            <h3 className="admin-job-section-title">
              <Info size={18} aria-hidden="true" />
              Thông tin chung
            </h3>
            <dl className="admin-job-facts-list">
              <div className="admin-job-fact-item">
                <div className="admin-job-fact-icon">
                  <UsersRound size={17} aria-hidden="true" />
                </div>
                <div className="admin-job-fact-content">
                  <dt>Số lượng tuyển dụng</dt>
                  <dd>
                    {row.quantity ? `${row.quantity} người` : "Không giới hạn"}
                  </dd>
                </div>
              </div>

              <div className="admin-job-fact-item">
                <div className="admin-job-fact-icon">
                  <Clock3 size={17} aria-hidden="true" />
                </div>
                <div className="admin-job-fact-content">
                  <dt>Hình thức làm việc</dt>
                  <dd>{jobTypeDisplay}</dd>
                </div>
              </div>

              <div className="admin-job-fact-item">
                <div className="admin-job-fact-icon">
                  <BriefcaseBusiness size={17} aria-hidden="true" />
                </div>
                <div className="admin-job-fact-content">
                  <dt>Cấp bậc</dt>
                  <dd>{row.level ? String(row.level) : "Nhân viên"}</dd>
                </div>
              </div>

              <div className="admin-job-fact-item">
                <div className="admin-job-fact-icon">
                  <CalendarDays size={17} aria-hidden="true" />
                </div>
                <div className="admin-job-fact-content">
                  <dt>Hạn nộp hồ sơ</dt>
                  <dd>{formatDeadline(row.deadline)}</dd>
                </div>
              </div>

              {Boolean(row.publishedAt) && (
                <div className="admin-job-fact-item">
                  <div className="admin-job-fact-icon">
                    <CalendarDays size={17} aria-hidden="true" />
                  </div>
                  <div className="admin-job-fact-content">
                    <dt>Ngày xuất bản</dt>
                    <dd>{date(row.publishedAt)}</dd>
                  </div>
                </div>
              )}
            </dl>
          </div>

          {/* Kỹ năng liên quan */}
          {rawSkills.length > 0 && (
            <div className="admin-job-card">
              <h3 className="admin-job-section-title">
                <Tag size={18} aria-hidden="true" />
                Kỹ năng chuyên môn
              </h3>
              <div className="admin-job-skills-wrap">
                {rawSkills.map((skill, idx) => (
                  <span key={idx} className="admin-job-skill-pill">
                    #{skill}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Thông tin đối soát & Quản trị */}
          <div className="admin-job-card">
            <h3 className="admin-job-section-title">
              <ShieldCheck size={18} aria-hidden="true" />
              Thông tin kiểm duyệt & Đối soát
            </h3>
            <dl className="admin-job-audit-table">
              <dt>Mã tin tuyển dụng</dt>
              <dd><code>{id}</code></dd>

              {Boolean(companyId) && (
                <>
                  <dt>Mã công ty</dt>
                  <dd><code>{companyId}</code></dd>
                </>
              )}

              {Boolean(row.createdBy) && (
                <>
                  <dt>Người đăng</dt>
                  <dd><code>{String(row.createdBy)}</code></dd>
                </>
              )}

              <dt>Phiên bản dữ liệu</dt>
              <dd>v{typeof row.aggregateVersion === "number" ? row.aggregateVersion : 1}</dd>

              {Boolean(row.createdAt) && (
                <>
                  <dt>Ngày tạo</dt>
                  <dd>{date(row.createdAt, true)}</dd>
                </>
              )}

              {Boolean(row.updatedAt) && (
                <>
                  <dt>Cập nhật lần cuối</dt>
                  <dd>{date(row.updatedAt, true)}</dd>
                </>
              )}
            </dl>
          </div>
        </div>
      </div>

      {/* 5. Moderation Action Bar */}
      <div className="admin-detail-actions-bar">
        <div className="admin-detail-action-buttons">
          {onChoose && status === "PENDING_APPROVAL" && (
            <>
              <button
                type="button"
                className="btn admin-approve"
                disabled={pending}
                onClick={() =>
                  onChoose(
                    `jobs/${id}/approve`,
                    {},
                    "Duyệt tin tuyển dụng",
                    false,
                    title,
                  )
                }
              >
                <CheckCircle2 size={16} aria-hidden="true" />
                Duyệt tin tuyển dụng
              </button>
              <button
                type="button"
                className="btn admin-danger"
                disabled={pending}
                onClick={() =>
                  onChoose(
                    `jobs/${id}/reject`,
                    {},
                    "Từ chối tin tuyển dụng",
                    true,
                    title,
                  )
                }
              >
                <XCircle size={16} aria-hidden="true" />
                Từ chối tin
              </button>
            </>
          )}

          {onChoose && (
            <button
              type="button"
              className={`btn ${isSuspended ? "admin-approve" : "admin-danger"}`}
              disabled={pending || typeof row.aggregateVersion !== "number"}
              title={
                typeof row.aggregateVersion !== "number"
                  ? "Thiếu phiên bản dữ liệu để cập nhật an toàn"
                  : undefined
              }
              onClick={() => {
                const suspended = !isSuspended;
                onChoose(
                  `jobs/${id}/moderation`,
                  {
                    suspended,
                    expectedVersion: row.aggregateVersion,
                    operationId: crypto.randomUUID(),
                  },
                  suspended ? "Gỡ tin tuyển dụng" : "Khôi phục tin tuyển dụng",
                  true,
                  title,
                );
              }}
            >
              {isSuspended ? (
                <>
                  <RotateCcw size={14} aria-hidden="true" />
                  Khôi phục tin
                </>
              ) : (
                <>
                  <Ban size={14} aria-hidden="true" />
                  Gỡ tin tuyển dụng
                </>
              )}
            </button>
          )}
        </div>

        {onClose && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
          >
            Đóng chi tiết
          </button>
        )}
      </div>
    </div>
  );
}

export function AdminDetail({
  row,
  tab,
  pending = false,
  onChoose,
  onClose,
  onEdit,
}: {
  row: AdminRow;
  tab: AdminTab;
  pending?: boolean;
  onChoose?: (
    path: string,
    body: AdminRow,
    label: string,
    needsReason?: boolean,
    subject?: string,
  ) => void;
  onClose?: () => void;
  onEdit?: (row: AdminRow) => void;
}) {
  if (tab === "companies" || tab === "company-verifications") {
    return (
      <AdminCompanyDetail
        row={row}
        pending={pending}
        onChoose={onChoose}
        onClose={onClose}
        onEdit={onEdit}
      />
    );
  }

  if (tab === "jobs") {
    return (
      <AdminJobDetail
        row={row}
        pending={pending}
        onChoose={onChoose}
        onClose={onClose}
      />
    );
  }

  const fields =
    tab === "users"
      ? [
          ["email", "Email"],
          ["fullName", "Tên người dùng"],
          ["role", "Vai trò"],
          ["locked_reason", "Lý do khóa"],
        ]
      : tab === "reports"
        ? [
            ["target_type", "Đối tượng"],
            ["target_id", "Mã đối tượng"],
            ["description", "Nội dung"],
            ["resolution", "Kết quả xử lý"],
            ["status", "Trạng thái"],
          ]
        : [
            ["target_label", "Tên đối tượng / email"],
            ["target_type", "Loại đối tượng"],
            ...(row.target_role
              ? [["target_role", "Vai trò tài khoản"]]
              : []),
            ["admin_label", "Người thực hiện"],
            ["reason", "Lý do / ghi chú"],
            ["outcome", "Kết quả"],
            ["created_at", "Thời gian"],
          ];
  return (
    <div className="admin-detail-body">
      <h3>{tab === "audit" ? auditTitle(row) : rowTitle(row)}</h3>
      {tab === "audit" && (
        <p className="admin-data-note">
          Tên và email được tra cứu theo thông tin hiện tại. Mã định danh gốc
          nằm trong mục Thông tin đối soát.
        </p>
      )}
      <dl className="admin-detail-fields">
        {fields.map(([key, label]) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>
              {key === "fullName"
                ? text(
                    row.fullName ?? row.full_name ?? row.name,
                    "Chưa cập nhật",
                  )
                : key === "deadline"
                ? date(row[key])
                : key === "created_at"
                  ? date(row[key], true)
                  : typeof row[key] === "boolean"
                    ? row[key]
                      ? "Có"
                      : "Không"
                    : key === "role" || key === "target_role"
                      ? roleLabels[String(row[key])] || "Chưa rõ vai trò"
                      : key === "target_type"
                        ? targetLabels[String(row[key])] ||
                          "Chưa rõ loại đối tượng"
                        : key === "status"
                          ? tab === "reports"
                            ? reportLabels[String(row[key])] ||
                              "Chưa rõ trạng thái"
                            : jobStatusLabel(String(row[key]))
                          : key === "outcome"
                            ? auditOutcomes[String(row[key])] ||
                              "Chưa xác định kết quả"
                            : text(row[key])}
            </dd>
          </div>
        ))}
      </dl>
      {tab === "audit" && (
        <details className="admin-data-details">
          <summary>Thông tin đối soát</summary>
          <dl className="admin-detail-fields">
            {[
              ["id", "Mã nhật ký"],
              ["operation_id", "Mã thao tác"],
              ["target_id", "Mã đối tượng"],
              ["admin_id", "Mã người thực hiện"],
            ].map(([key, label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{text(row[key])}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      {tab === "reports" && row.status === "PROCESSING" && (
        <p className="admin-data-note">
          Báo cáo đang chờ đối soát. Kiểm tra nhật ký và trạng thái tài khoản
          trước khi tiếp tục.
        </p>
      )}
      {tab === "reports" && row.target_type !== "USER" && (
        <p className="admin-data-note">
          Khi chấp nhận báo cáo này, tin tuyển dụng sẽ được gỡ khỏi phần công khai
          hoặc công ty sẽ bị đình chỉ. Dữ liệu và lịch sử ứng tuyển được giữ lại.
        </p>
      )}
      {onClose && (
        <div className="admin-dialog-footer">
          <button type="button" className="btn" onClick={onClose}>
            Đóng chi tiết
          </button>
        </div>
      )}
    </div>
  );
}
