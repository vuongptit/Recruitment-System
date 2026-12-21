"use client";
import { ItemActionGroup } from "./ItemActionGroup";

import { companyMemberRoleLabel } from "@/lib/recruitmentLabels";

import { useEffect, useState } from "react";
import { ConfirmationDialog } from "./ConfirmationDialog";
import { useCurrentAccount } from "./SessionGate";
import { ErrorState, LoadingState, StatusBadge } from "./ui";
import { toUserMessage } from "../lib/apiClient";
import { canManageCompanyAsOwner, roleAfterOwnershipTransfer, withoutRemovedMember } from "../lib/companyMembership";
import { type CompanyMember, type CompanyMemberRole, getCompanyMembers, getCurrentCompanyMembership, removeCompanyMember, transferCompanyOwnership } from "../lib/person2Api";
import { InlineAlert } from "@/components/InlineAlert";
import { useFeedbackToast } from "@/components/FeedbackToastProvider";

type PendingAction = { kind: "TRANSFER" | "REMOVE"; member: CompanyMember };

export function CompanyMemberManagement({ companyId, onRoleChange }: {
  companyId: string;
  onRoleChange: (role: CompanyMemberRole | null) => void;
}) {
  const account = useCurrentAccount();
  const [role, setRole] = useState<CompanyMemberRole | null>(null);
  const [members, setMembers] = useState<CompanyMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [actionError, setActionError] = useState("");
  const feedback = useFeedbackToast();
  const [pending, setPending] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    getCurrentCompanyMembership(controller.signal)
      .then(async (membershipResponse) => {
        if (!active) return;
        const nextRole = membershipResponse.data.memberRole;
        setRole(nextRole);
        onRoleChange(nextRole);
        if (!canManageCompanyAsOwner(nextRole)) {
          setMembers([]);
          return;
        }
        const memberResponse = await getCompanyMembers(companyId, controller.signal);
        if (active) setMembers(memberResponse.data);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setRole(null);
        setMembers([]);
        onRoleChange(null);
        setLoadError(reason);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [companyId, onRoleChange, reloadKey]);

  async function confirmAction(actionOverride?: PendingAction, beforeCommit?: () => Promise<void>) {
    if ((!actionOverride && !pendingAction) || pending) return false;
    const action = (actionOverride ?? pendingAction)!;
    setPending(true);
    setActionError("");

    try {
      if (action.kind === "REMOVE") {
        const response = await removeCompanyMember(companyId, action.member.userId);
        await beforeCommit?.();
        setMembers((current) => withoutRemovedMember(current, response.data.removedUserId));
        feedback({ message: "Đã xóa thành viên khỏi công ty.", tone: "success" });
      } else {
        const response = await transferCompanyOwnership(companyId, action.member.userId);
        setMembers(response.data);
        const safeRole = roleAfterOwnershipTransfer(role ?? "OWNER");
        setRole(safeRole);
        onRoleChange(safeRole);
        setMembers([]);
        feedback({ message: "Đã chuyển quyền sở hữu công ty.", tone: "success" });
        try {
          const latest = await getCurrentCompanyMembership();
          setRole(latest.data.memberRole);
          onRoleChange(latest.data.memberRole);
        } catch {
          setActionError("Đã chuyển quyền nhưng chưa tải lại được vai trò. Các thao tác của chủ sở hữu hiện chưa khả dụng.");
        }
      }
      setPendingAction(null);
    } catch (reason: unknown) {
      setActionError(toUserMessage(reason));
      return false;
    } finally {
      setPending(false);
    }
  }

  const canManage = canManageCompanyAsOwner(role);
  return (
    <section className="panel company-members" aria-labelledby="company-members-title">
      <div className="section-head">
        <div><p className="eyebrow">ĐỘI NGŨ TUYỂN DỤNG</p><h2 id="company-members-title">Thành viên công ty</h2><p className="help">Chủ sở hữu có thể mời, xóa thành viên hoặc chuyển quyền quản lý công ty.</p></div>
        {role ? <StatusBadge tone={role === "OWNER" ? "success" : "neutral"}>{companyMemberRoleLabel(role)}</StatusBadge> : null}
      </div>
      <ConfirmationDialog
        open={pendingAction !== null}
        title={pendingAction?.kind === "TRANSFER" ? "Chuyển quyền sở hữu?" : "Xóa thành viên?"}
        description={
          pendingAction?.kind === "TRANSFER"
            ? `Sau xác nhận, bạn sẽ chuyển quyền quản lý công ty cho ${
                pendingAction.member.fullName || pendingAction.member.email || "thành viên này"
              } và bạn sẽ trở thành thành viên.`
            : `Thành viên ${
                pendingAction?.member.fullName || pendingAction?.member.email || ""
              } sẽ mất quyền truy cập dữ liệu công ty.`
        }
        confirmLabel={pendingAction?.kind === "TRANSFER" ? "Chuyển quyền sở hữu" : "Xóa thành viên"}
        pending={pending}
        onConfirm={() => { void confirmAction(); }}
        onCancel={() => { if (!pending) setPendingAction(null); }}
      />

      {actionError ? <InlineAlert variant="error"><strong>Chưa hoàn tất thao tác.</strong> {actionError}</InlineAlert> : null}
      {loading ? <LoadingState label="Đang tải vai trò và thành viên" /> : null}
      {loadError ? <ErrorState message={toUserMessage(loadError)} onRetry={() => setReloadKey((value) => value + 1)} /> : null}
      {!loading && !loadError && !canManage ? <InlineAlert variant="info"><strong>Vai trò thành viên</strong><p>Bạn có thể xem hồ sơ công ty. Việc mời, xóa thành viên và chuyển quyền quản lý dành cho chủ sở hữu.</p></InlineAlert> : null}
      {!loading && !loadError && canManage ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Người dùng</th><th>Vai trò</th><th>Tham gia</th><th>Thao tác</th></tr></thead>
            <tbody>{members.map((member) => {
              const displayName =
                member.fullName?.trim() ||
                (member.userId === account?.id ? account?.email : undefined) ||
                member.email ||
                member.userId;
              const subText =
                member.email && member.fullName && member.fullName.trim() !== member.email
                  ? member.email
                  : member.userId === displayName
                    ? null
                    : member.userId;
              const initial = (member.fullName?.trim() || member.email || "U")
                .slice(0, 1)
                .toUpperCase();

              return (
                <tr key={member.userId}>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                      {member.avatarUrl ? (
                        <img
                          src={member.avatarUrl}
                          alt=""
                          style={{
                            width: "36px",
                            height: "36px",
                            borderRadius: "50%",
                            objectFit: "cover",
                            flexShrink: 0,
                          }}
                        />
                      ) : (
                        <span
                          className="account-avatar"
                          aria-hidden="true"
                          style={{ flexShrink: 0 }}
                        >
                          {initial}
                        </span>
                      )}
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ display: "block", wordBreak: "break-word" }}>
                          {displayName}
                        </strong>
                        {subText ? (
                          <span
                            className="help"
                            style={{ display: "block", fontSize: "12px", wordBreak: "break-all" }}
                          >
                            {subText}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </td>
                  <td><StatusBadge tone={member.role === "OWNER" ? "success" : "neutral"}>{companyMemberRoleLabel(member.role)}</StatusBadge></td>
                  <td>{new Date(member.joinedAt).toLocaleDateString("vi-VN")}</td>
                  <td>{member.role === "MEMBER" ? <div className="btn-group">
                    <button className="btn btn-secondary" type="button" onClick={() => setPendingAction({ kind: "TRANSFER", member })}>Chuyển quyền sở hữu</button>
                    <ItemActionGroup label={member.fullName || member.email || ""} disabled={pending} onDelete={beforeCommit => confirmAction({ kind: "REMOVE", member }, beforeCommit)} />
                  </div> : <span className="help">Chủ sở hữu hiện tại</span>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
