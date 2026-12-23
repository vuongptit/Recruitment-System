"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { UnifiedHeader } from "./UnifiedHeader";
import { PublicShell } from "./PublicShell";
import { CandidateWorkspace } from "./CandidateWorkspace";
import { RecruiterShell } from "./RecruiterShell";
import { AdminShell } from "./AdminShell";
import { Menu, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import type { AccountRole } from "@/lib/portalRoutes";
import { useNavigationPathname, useAuthNavigation } from "./NavigationFeedback";
import { useCurrentAccount } from "./SessionGate";


interface WorkspaceMenuState { open: boolean; setOpen: (open: boolean) => void }
const WorkspaceMenuContext = createContext<WorkspaceMenuState>({ open: false, setOpen: () => {} });
const isAdminWorkspace = (path: string) => (path === "/admin" || path.startsWith("/admin/")) && path !== "/admin/login";

export function useWorkspaceMenu() { return useContext(WorkspaceMenuContext); }

export function PersistentAppFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const account = useCurrentAccount();
  const navigationPath = useNavigationPathname();
  const { authPending } = useAuthNavigation();
  const shellPath = navigationPath;
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const isAuthPath = (path: string) => /^\/(?:login|register|signup|forgot-password|forrgot-password|reset-password|auth\/callback|admin\/login|recruiter\/(?:login|register))\/?$/.test(path);
  const authTransition = authPending || (navigationPath !== pathname && isAuthPath(navigationPath));
  const isLoginRoute = isAuthPath(pathname) || authTransition;
  const guestJobs = shellPath === "/candidate/jobs" && !account;
  const workspaceRole: AccountRole | null = guestJobs || /\/login$|\/register$/.test(shellPath) ? null
    : shellPath.startsWith("/candidate/") ? "CANDIDATE"
    : isAdminWorkspace(shellPath) ? "ADMIN"
    : shellPath.startsWith("/recruiter/") && shellPath !== "/recruiter/" ? "RECRUITER" : null;
  const publicRole: AccountRole = pathname.startsWith("/recruiter") ? "RECRUITER" : "CANDIDATE";
  const restrictedAdminLayout = (isAdminWorkspace(pathname) || workspaceRole === "ADMIN") && account?.role !== "ADMIN";

  useEffect(() => {
    if (!isAdminWorkspace(pathname) || account === undefined || account?.role === "ADMIN" || authPending) return;
    const returnTo = pathname + window.location.search;
    router.replace(returnTo === "/admin" ? "/admin/login" : `/admin/login?returnTo=${encodeURIComponent(returnTo)}`);
  }, [account, authPending, pathname, router]);

  useEffect(() => setMenuOpen(false), [pathname]);
  useEffect(() => {
    const compact = window.matchMedia("(max-width: 980px)");
    const closeDesktopMenu = () => { if (!compact.matches) setMenuOpen(false); };
    compact.addEventListener("change", closeDesktopMenu);
    return () => compact.removeEventListener("change", closeDesktopMenu);
  }, []);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setMenuOpen(false); menuButton.current?.focus(); }
      if (event.key !== "Tab") return;
      const items = document.querySelectorAll<HTMLElement>("#workspace-sidebar a[href], #workspace-sidebar button:not(:disabled)");
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); menuButton.current?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); menuButton.current?.focus(); }
      else if (document.activeElement === menuButton.current) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); }
    };
    const priorOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", close);
    document.querySelector<HTMLElement>("#workspace-sidebar [aria-current='page'], #workspace-sidebar a")?.focus();
    return () => { window.removeEventListener("keydown", close); document.body.style.overflow = priorOverflow; };
  }, [menuOpen]);

  const sidebarAction = sidebarCollapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên";
  const menuControl = workspaceRole && <>
    <button ref={menuButton} type="button" className="workspace-menu-button notification-bell" aria-label={menuOpen ? "Đóng menu" : "Mở menu"} aria-expanded={menuOpen} aria-controls="workspace-sidebar" onClick={() => setMenuOpen(open => !open)}>{menuOpen ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}</button>
    <button type="button" className="workspace-sidebar-toggle notification-bell" aria-label={sidebarAction} title={sidebarAction}
      aria-expanded={!sidebarCollapsed} aria-controls="workspace-sidebar" onClick={() => setSidebarCollapsed(collapsed => !collapsed)}>
      {sidebarCollapsed ? <PanelLeftOpen size={20} aria-hidden="true" /> : <PanelLeftClose size={20} aria-hidden="true" />}
    </button>
  </>;
  // NavigationContent owns route loading; a second skeleton here remounted the
  // destination and replayed its loading/entrance animations.
  const routeContent = children;
  const shell = authTransition || restrictedAdminLayout ? <main className="home-transition" role="status" aria-label="Đang tải trang"><span className="home-transition-spinner" /></main> : navigationPath === "/" && pathname !== "/" ? <main className="home-transition" role="status" aria-label="Đang tải trang chủ"><span className="home-transition-spinner" /></main> : guestJobs ? <PublicShell>{routeContent}</PublicShell>
    : workspaceRole === "CANDIDATE" ? <CandidateWorkspace>{routeContent}</CandidateWorkspace>
    : workspaceRole === "RECRUITER" ? <RecruiterShell>{routeContent}</RecruiterShell>
    : workspaceRole === "ADMIN" ? <AdminShell>{routeContent}</AdminShell> : children;
  return <WorkspaceMenuContext.Provider value={{ open: menuOpen, setOpen: setMenuOpen }}>
    <div className="persistent-app-frame" data-sidebar-collapsed={sidebarCollapsed || undefined}>
      {!isLoginRoute && !restrictedAdminLayout && <UnifiedHeader variant={workspaceRole ? "workspace" : "public"} role={workspaceRole ?? publicRole} menuControl={menuControl} showJobNavigation={guestJobs} />}
      {shell}
    </div>
  </WorkspaceMenuContext.Provider>;
}
