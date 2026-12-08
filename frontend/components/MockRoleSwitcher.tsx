"use client";

import { useEffect, useState } from "react";
import { FlaskConical } from "lucide-react";
import type { AccountRole } from "@/lib/portalRoutes";
import { portalHome } from "@/lib/portalRoutes";

const labels: Record<AccountRole, string> = {
  CANDIDATE: "Ứng viên",
  RECRUITER: "Nhà tuyển dụng",
  ADMIN: "Quản trị viên",
};

export function MockRoleSwitcher() {
  const [role, setRole] = useState<AccountRole | "">("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch("/api/mock/session", { cache: "no-store" })
      .then(response => response.ok ? response.json() : null)
      .then(value => { if (active && value?.data?.enabled) setRole(value.data.role); })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  if (!role) return null;
  async function changeRole(nextRole: AccountRole) {
    if (nextRole === role || busy) return;
    setBusy(true);
    try {
      const response = await fetch("/api/mock/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: nextRole }),
      });
      if (!response.ok) throw new Error("Không thể chuyển vai trò demo");
      setRole(nextRole);
      const destination = nextRole === "CANDIDATE" ? "/candidate/dashboard"
        : nextRole === "RECRUITER" ? "/recruiter/dashboard" : portalHome(nextRole);
      window.location.assign(destination);
    } finally {
      setBusy(false);
    }
  }

  return <label className="mock-role-control" title="Dữ liệu giả lập chỉ dùng để xem giao diện local">
    <FlaskConical size={14} aria-hidden="true" />
    <span className="mock-role-label">Demo</span>
    <select aria-label="Chọn vai trò demo" value={role} disabled={busy} onChange={event => void changeRole(event.target.value as AccountRole)}>
      {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select>
  </label>;
}
