"use client";

import { NavigationLink as Link, useNavigationPathname, useAuthNavigation } from "./NavigationFeedback";
import { useEffect, useState, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { MessageSquare, LogOut, ArrowUpRight, Settings, UserRound, FileText, ChevronDown } from "lucide-react";
import { NotificationPopover } from "./NotificationPopover";
import { useCurrentAccount } from "./SessionGate";
import { signOut } from "../lib/authSession";
import { portalLabel, portalSection, type AccountRole } from "../lib/portalRoutes";
import { useNotifications } from "./NotificationProvider";
import { requestApi } from "../lib/apiClientCore";

export function NotificationBell() {
  return <NotificationPopover />;
}

export function MessageNavButton() {
  const pathname = useNavigationPathname();
  const account = useCurrentAccount();
  const { unreadMessageCount } = useNotifications();
  const role = account?.role ?? "CANDIDATE";
  if (role === "ADMIN") return null;

  const count = unreadMessageCount;

  return (
    <Link
      prefetch={false}
      className="notification-bell"
      href={portalSection(role, "messages")}
      aria-label={count > 0 ? `Tin nhắn, ${count} chưa đọc` : "Tin nhắn"}
      title="Tin nhắn"
      aria-current={pathname === portalSection(role, "messages") ? "page" : undefined}
      onClick={event => { if (pathname === portalSection(role, "messages")) event.preventDefault(); }}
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
  const pathname = useNavigationPathname();
  const router = useRouter();
  const { setAuthPending } = useAuthNavigation();
  const [pending, setPending] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const [loadedProfile, setLoadedProfile] = useState<{ fullName?: string; avatarUrl?: string } | null>(null);

  const role = account?.role ?? portal;
  useEffect(() => { setMenuOpen(false); }, [pathname, account?.id]);
  const profileHref = `/${role.toLowerCase()}/profile`;
  const settingsHref = role === "CANDIDATE" ? "/candidate/settings" : profileHref;
  const viewProfileHref = role === "RECRUITER" ? "/recruiter/company" : profileHref;
  const { navigate } = useAuthNavigation();
  const selectAccountPage = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setMenuOpen(false);
    if (navigate) navigate(href);
    else router.push(href);
  };
  const candidateLinks = [{ label: "Tìm việc làm", href: "/candidate/jobs" }, { label: "Công ty", href: account?.role === "CANDIDATE" ? "/candidate/companies" : "/companies" }];
  const links = workspace ? []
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
    setAuthPending(true);
    try { await signOut(); window.location.replace(destination); }
    catch { window.location.replace(destination + "?logout=unconfirmed"); }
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
      {account === undefined ? <span className="account-skeleton" aria-label="Đang kiểm tra tài khoản" /> : account ? <>
        <NotificationBell />
        <MessageNavButton />
        <DropdownMenu.Root open={menuOpen} onOpenChange={setMenuOpen} modal={false}>
        <DropdownMenu.Trigger asChild>
        <button type="button" className="account-identity" aria-label="Menu tài khoản" title={displayName ? `${displayName} (${account.email})` : account.email}>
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
          <ChevronDown className="account-menu-chevron" size={14} aria-hidden="true" />
        </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="account-dropdown" align="end" sideOffset={10} collisionPadding={12} aria-labelledby={undefined} aria-label="Tài khoản">
            {role !== "ADMIN" && <DropdownMenu.Item asChild><Link onClick={event => selectAccountPage(event, viewProfileHref)} className="account-dropdown-item" href={viewProfileHref}><UserRound size={16} aria-hidden="true" />{role === "RECRUITER" ? "Xem hồ sơ công ty" : "Xem hồ sơ"}</Link></DropdownMenu.Item>}
            {role === "CANDIDATE" && <DropdownMenu.Item asChild><Link onClick={event => selectAccountPage(event, "/candidate/profile/cvs")} className="account-dropdown-item" href="/candidate/profile/cvs"><FileText size={16} aria-hidden="true" />Quản lý CV</Link></DropdownMenu.Item>}
            <DropdownMenu.Item asChild><Link onClick={event => selectAccountPage(event, settingsHref)} className="account-dropdown-item" href={settingsHref}><Settings size={16} aria-hidden="true" />Cài đặt tài khoản</Link></DropdownMenu.Item>
            <DropdownMenu.Separator className="account-dropdown-separator" />
            <DropdownMenu.Item asChild disabled={pending} onSelect={() => void logout()}><button className="account-dropdown-item logout-button" type="button" disabled={pending} aria-busy={pending}><LogOut size={16} aria-hidden="true" />{pending ? "Đang thoát…" : "Đăng xuất"}</button></DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </> : <>
        {portal === "CANDIDATE" && <Link prefetch={false} className="recruiter-entry portal-switch" href="/recruiter">Nhà tuyển dụng <ArrowUpRight size={14} aria-hidden="true" /></Link>}
        <Link className="btn btn-ghost" href={portal === "RECRUITER" ? "/recruiter/login" : portal === "ADMIN" ? "/admin/login" : "/login"}>Đăng nhập</Link>
        {portal !== "ADMIN" && <Link className="btn btn-primary" href={portal === "RECRUITER" ? "/recruiter/register" : "/register"}>Đăng ký</Link>}
      </>}
    </div>
  </>;
}
