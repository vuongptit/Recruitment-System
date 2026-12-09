"use client";

import { NavigationLink as Link, NavigationContent, useNavigationPathname } from "./NavigationFeedback";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Flag, type LucideIcon } from "lucide-react";
import { AiAssistantTrigger } from "./AiAssistantTrigger";
import { useSiteSettings } from "./SiteSettingsContext";
import { useNotifications } from "./NotificationProvider";
import { portalHome, portalSection, type AccountRole } from "@/lib/portalRoutes";
import { useWorkspaceMenu } from "./PersistentAppFrame";

export interface WorkspaceLink { href: string; label: string; icon: LucideIcon; exact?: boolean; aliases?: string[] }
const WorkspaceContext = createContext(false);

export interface DashboardLayoutProps {
  children: ReactNode; role: "candidate" | "recruiter" | "admin"; title: string;
  navigationLabel: string; links: WorkspaceLink[]; showNavigation: boolean;
  name?: string; avatarUrl?: string | null;
}

export function WorkspaceShell(props: DashboardLayoutProps) {
  const nested = useContext(WorkspaceContext);
  if (nested) return <>{props.children}</>;
  return <WorkspaceContext.Provider value={true}><WorkspaceContent {...props} /></WorkspaceContext.Provider>;
}

function WorkspaceContent({ children, role, title, navigationLabel, links, showNavigation, name, avatarUrl }: DashboardLayoutProps) {
  const { siteName, footerText } = useSiteSettings();
  const { unreadCount, unreadMessageCount, notifications } = useNotifications();
  const pathname = usePathname();
  const activePathname = useNavigationPathname();
  const router = useRouter();
  const { open: menuOpen, setOpen: setMenuOpen } = useWorkspaceMenu();
  const roleKey = role.toUpperCase() as AccountRole;
  const brandHref = roleKey === "CANDIDATE" ? portalEntry(roleKey) : portalHome(roleKey);
  const navigationRef = useRef<HTMLElement>(null);
  const [highlight, setHighlight] = useState({ top: 0, height: 0 });
  useLayoutEffect(() => {
    const nav = navigationRef.current;
    if (!nav) return;
    const measure = () => {
      const active = nav.querySelector<HTMLElement>('.workspace-nav-link[aria-current="page"]:not([data-home="true"])');
      setHighlight(active ? { top: active.offsetTop, height: active.offsetHeight } : { top: 0, height: 0 });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [activePathname, showNavigation, menuOpen]);
  return <div data-portal={role} className={`app-shell workspace-shell ${role === "candidate" ? "candidate-workspace" : `${role}-shell`} ${menuOpen ? "workspace-menu-open" : ""}`}>
    <a className="skip-link" href="#workspace-content">Bỏ qua điều hướng</a>
    <div className="workspace-body">
      {menuOpen && <button className="workspace-menu-overlay" type="button" aria-label="Đóng menu điều hướng" onClick={() => setMenuOpen(false)} />}
      {showNavigation && <aside id="workspace-sidebar" className={`workspace-sidebar ${role}-sidebar`}>
        <nav ref={navigationRef} className={`workspace-navigation ${role === "candidate" ? "candidate-side-nav" : ""}`} aria-label={navigationLabel}>
          <span className="workspace-nav-highlight" aria-hidden="true" style={{ height: highlight.height, transform: `translateY(${highlight.top}px)`, opacity: highlight.height ? 1 : 0 }} />
          {links.map(({ href, label, icon: Icon, exact, aliases }) => {
            const active = activePathname === href || (!exact && activePathname.startsWith(href + "/")) || !!aliases?.some(alias => activePathname.startsWith(alias));
            const isMessage = href.endsWith("/messages");
            const isNotification = href.endsWith("/notifications");
            const msgCount = unreadMessageCount > 0 ? unreadMessageCount : (
              notifications.filter(n => !n.is_read && (n.type === "new_message" || n.type.toLowerCase().includes("message"))).length
            );
            const count = isMessage ? msgCount : (isNotification ? unreadCount : 0);
            return (
              <Link key={href} className="workspace-nav-link" data-home={href === portalHome(roleKey) ? "true" : undefined} href={href} onMouseEnter={() => { if (href !== pathname) router.prefetch(href); }} onFocus={() => { if (href !== pathname) router.prefetch(href); }} aria-current={active ? "page" : undefined} onClick={() => setMenuOpen(false)}>
                <Icon size={19} strokeWidth={1.7} aria-hidden="true" />
                <span>{label}</span>
                {count > 0 && <span className="workspace-nav-badge">{count > 99 ? "99+" : count}</span>}
              </Link>
            );
          })}
          {role !== "admin" && <Link prefetch={false} href={portalSection(roleKey, "reports")} className="workspace-nav-link workspace-report-link" aria-current={activePathname === portalSection(roleKey, "reports") ? "page" : undefined} onClick={() => setMenuOpen(false)}><Flag size={19} strokeWidth={1.7} aria-hidden="true" /><span>Báo cáo vi phạm</span></Link>}
          {role === "candidate" && pathname !== "/candidate/ai" && !/\/interviews\/.*\/room$/.test(pathname) && <div className="workspace-ai-dock"><AiAssistantTrigger onOpen={() => setMenuOpen(false)} /></div>}
        </nav>
      </aside>}
      <div id="workspace-content" data-page-scroll tabIndex={-1} className={`workspace-content workspace-inset ${role === "candidate" ? "candidate-content" : "content"}`}><div className="workspace-page"><NavigationContent>{children}</NavigationContent></div><footer className="workspace-footer"><span>{siteName} · {title}</span><span>{footerText}</span></footer></div>
    </div>
  </div>;
}
