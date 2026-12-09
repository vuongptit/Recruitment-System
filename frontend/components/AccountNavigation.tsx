"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Bell, MessageSquare, LogOut, Plus, ArrowUpRight, Settings } from "lucide-react";
import { useCurrentAccount } from "./SessionGate";
import { signOut } from "../lib/authSession";
import { portalHome, portalLabel, portalSection, type AccountRole } from "../lib/portalRoutes";
import { useNotifications } from "./NotificationProvider";
import { requestApi } from "../lib/apiClientCore";
import { MockRoleSwitcher } from "./MockRoleSwitcher";
import { AiChatHeaderButton } from "./FloatingChatWidget";

export function NotificationBell() {
  const account = useCurrentAccount();
  const { unreadCount } = useNotifications();
  return <Link prefetch={false} href={portalSection(account?.role ?? "CANDIDATE", "notifications")} aria-label={unreadCount > 0 ? `Thông báo, ${unreadCount} chưa đọc` : "Thông báo"} title="Thông báo" className="notification-bell">
    <Bell size={20} strokeWidth={1.7} aria-hidden="true" />
    {unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? "99+" : unreadCount}</span>}
  </Link>;
}

export function MessageNavButton() {
  const account = useCurrentAccount();
  const { unreadMessageCount, notifications } = useNotifications();
  const role = account?.role ?? "CANDIDATE";
  if (role === "ADMIN") return null;

  const count = unreadMessageCount > 0
    ? unreadMessageCount
    : notifications.filter(
        (n) => !n.is_read && (n.type === "new_message" || n.type.toLowerCase().includes("message"))
      ).length;

  return (
    <Link
      prefetch={false}
      className="notification-bell"
      href={portalSection(role, "messages")}
      aria-label={count > 0 ? `Tin nhắn, ${count} chưa đọc` : "Tin nhắn"}
      title="Tin nhắn"
    >
      <MessageSquare size={20} strokeWidth={1.7} aria-hidden="true" />
      {count > 0 && (
        <span className="notification-count">{count > 99 ? "99+" : count}</span>
      )}
    </Link>
  );
}

export function AccountNavigation({
  workspace = false,
  portal = "CANDIDATE",
  name,
  avatarUrl,
}: {
  workspace?: boolean;
  portal?: AccountRole;
  name?: string;
  avatarUrl?: string | null;
}) {
  const account = useCurrentAccount();
  const pathname = usePathname();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const [loadedProfile, setLoadedProfile] = useState<{ fullName?: string; avatarUrl?: string } | null>(null);

  const role = account?.role ?? portal;
  const candidateLinks = [{ label: "Tìm việc làm", href: "/candidate/jobs" }, { label: "Công ty", href: account?.role === "CANDIDATE" ? "/candidate/companies" : "/companies" }];
  const candidateDiscovery = workspace && role === "CANDIDATE" && (pathname.startsWith("/candidate/jobs") || pathname.startsWith("/candidate/companies"));
  const links = workspace ? role === "CANDIDATE" ? (candidateDiscovery ? candidateLinks : []) : role === "ADMIN" ? [{ label: "Trung tâm quản trị", href: portalHome(role) }] : []
    : portal === "RECRUITER" ? [{ label: "Giải pháp tuyển dụng", href: "/recruiter#solutions" }, { label: "Quy trình", href: "/recruiter#how-it-works" }]
      : candidateLinks;
  const prefetchNavigation = (href: string) => {
    if (href === pathname || href.includes("#")) return;
    router.prefetch(href);
  };

  useEffect(() => {
    setAvatarError(false);
  }, [avatarUrl, loadedProfile?.avatarUrl]);

  useEffect(() => {
    if (name !== undefined || !account) return;
    let active = true;

    if (account.role === "RECRUITER") {
      void requestApi<{ fullName?: string; avatarUrl?: string }>("/api/auth/me/recruiter-profile", {
        privateData: true,
        timeoutMs: 5000,
      }).then(res => {
        if (active && res.data) setLoadedProfile(res.data);
      }).catch(() => {});
    } else if (account.role === "ADMIN") {
      void requestApi<{ fullName?: string; avatarUrl?: string }>("/api/admin/profile", {
        privateData: true,
        timeoutMs: 5000,
      }).then(res => {
        if (active && res.data) setLoadedProfile(res.data);
      }).catch(() => {});
    } else if (account.role === "CANDIDATE") {
      void requestApi<{ fullName?: string; avatarUrl?: string }>(`/api/profile/${account.id}`, {
        privateData: true,
        timeoutMs: 5000,
      }).then(res => {
        if (active && res.data) setLoadedProfile(res.data);
      }).catch(() => {});
    }

    const handleRecruiterUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<{ fullName?: string; avatarUrl?: string }>;
      if (customEvent.detail) setLoadedProfile(customEvent.detail);
    };

    const handleAdminUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<{ fullName?: string; avatarUrl?: string }>;
      if (customEvent.detail) setLoadedProfile(customEvent.detail);
    };

    const handleCandidateUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<{ fullName?: string; avatarUrl?: string }>;
      if (customEvent.detail) setLoadedProfile(customEvent.detail);
    };

    window.addEventListener("recruiter-profile-updated", handleRecruiterUpdate);
    window.addEventListener("admin-profile-updated", handleAdminUpdate);
    window.addEventListener("candidate-profile-updated", handleCandidateUpdate);
    return () => {
      active = false;
      window.removeEventListener("recruiter-profile-updated", handleRecruiterUpdate);
      window.removeEventListener("admin-profile-updated", handleAdminUpdate);
      window.removeEventListener("candidate-profile-updated", handleCandidateUpdate);
    };
  }, [name, account?.id, account?.role]);

  async function logout() {
    if (pending) return;
    const destination = role === "ADMIN" ? "/admin/login" : role === "RECRUITER" ? "/recruiter/login" : "/login";
    setPending(true);
    try { await signOut(); router.replace(destination); }
    catch { router.replace(destination + "?logout=unconfirmed"); }
    finally { setPending(false); }
  }

  const rawName = name !== undefined ? name : loadedProfile?.fullName;
  const rawAvatarUrl = avatarUrl !== undefined ? avatarUrl : loadedProfile?.avatarUrl;

  const effectiveName = rawName?.trim();
  const emailUsername = account?.email ? account.email.split("@")[0] : "";
  const displayName = effectiveName
    ? (effectiveName.includes("@") && effectiveName === account?.email ? emailUsername : effectiveName)
    : emailUsername;

  const initial = (displayName || account?.email || "U").trim().slice(0, 1).toUpperCase();
  const effectiveAvatar = !avatarError && rawAvatarUrl?.trim() ? rawAvatarUrl.trim() : null;

  return <>
    <nav className="top-nav" aria-label="Điều hướng chính">
      {account === undefined ? <span className="account-skeleton" aria-hidden="true" /> : links.map(item => <Link key={item.href} href={item.href} onMouseEnter={() => prefetchNavigation(item.href)} onFocus={() => prefetchNavigation(item.href)} aria-current={pathname === item.href || (/\/(?:companies|jobs)$/.test(item.href) && pathname.startsWith(item.href + "/")) ? "page" : undefined}>{item.label}</Link>)}
    </nav>
    <div className="profile-chip">
      <MockRoleSwitcher />
      {account === undefined ? <span className="account-skeleton" aria-label="Đang kiểm tra tài khoản" /> : account ? <>
        {role === "RECRUITER" && <Link className="btn btn-primary header-create-job" href="/recruiter/jobs/new"><Plus size={17} aria-hidden="true" />Đăng tin</Link>}
        <NotificationBell />
        <MessageNavButton />
        <AiChatHeaderButton />
        <Link prefetch={false} className="account-identity" href={role === "CANDIDATE" ? "/candidate/profile" : role === "RECRUITER" ? "/recruiter/profile" : "/admin/profile"} title={displayName ? `${displayName} (${account.email})` : account.email}>
          {effectiveAvatar ? (
            <img
              className="account-avatar"
              src={effectiveAvatar}
              alt="Ảnh đại diện"
              width={36}
              height={36}
              decoding="async"
              onError={() => setAvatarError(true)}
            />
          ) : (
            <span className="account-avatar" aria-hidden="true">{initial}</span>
          )}
          <span className="account-copy"><strong>{displayName}</strong><small>{portalLabel(role)}</small></span>
        </Link>
        {role === "CANDIDATE" ? <Link
          prefetch={false}
          href="/candidate/settings"
          aria-label="Cài đặt tài khoản"
          aria-current={pathname === "/candidate/settings" || pathname.startsWith("/candidate/settings/") ? "page" : undefined}
          title="Cài đặt tài khoản"
          className="notification-bell account-settings"
        ><Settings size={20} strokeWidth={1.7} aria-hidden="true" /></Link> : null}
        <button className="notification-bell logout-button" type="button" disabled={pending} onClick={() => void logout()} aria-label={pending ? "Đang thoát…" : "Đăng xuất"} title="Đăng xuất"><LogOut size={19} aria-hidden="true" /></button>
      </> : <>
        {portal === "CANDIDATE" && <Link prefetch={false} className="recruiter-entry portal-switch" href="/recruiter">Nhà tuyển dụng <ArrowUpRight size={14} aria-hidden="true" /></Link>}
        <Link className="btn btn-ghost" href={portal === "RECRUITER" ? "/recruiter/login" : portal === "ADMIN" ? "/admin/login" : "/login"}>Đăng nhập</Link>
        {portal !== "ADMIN" && <Link className="btn btn-primary" href={portal === "RECRUITER" ? "/recruiter/register" : "/register"}>Đăng ký</Link>}
      </>}
    </div>
  </>;
}
