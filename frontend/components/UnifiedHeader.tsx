"use client";

import type { ReactNode } from "react";
import { ArrowUpRight, BriefcaseBusiness, UserRound } from "lucide-react";
import { NavigationLink as Link } from "./NavigationFeedback";
import { AccountNavigation } from "./AccountNavigation";
import { Logo } from "./Logo";
import { useCurrentAccount } from "./SessionGate";
import { useSiteSettings } from "./SiteSettingsContext";
import { portalEntry, portalHome, portalLabel, publicPortalLink, type AccountRole } from "@/lib/portalRoutes";

export interface UnifiedHeaderProps {
  variant: "public" | "workspace";
  role?: AccountRole;
  roleLabel?: string;
  name?: string;
  avatarUrl?: string | null;
  menuControl?: ReactNode;
}

export function UnifiedHeader({ variant, role = "CANDIDATE", roleLabel, name, avatarUrl, menuControl }: UnifiedHeaderProps) {
  const { siteName } = useSiteSettings();
  const account = useCurrentAccount();
  const otherPortal = role === "RECRUITER" ? "CANDIDATE" : "RECRUITER";
  const OtherPortalIcon = otherPortal === "RECRUITER" ? BriefcaseBusiness : UserRound;
  const otherPortalLabel = `Dành cho ${portalLabel(otherPortal).toLocaleLowerCase("vi")}`;

  return <header className={`topbar unified-header unified-header-${variant} ${variant === "workspace" ? "workspace-header" : ""}`}>
    <div className="topbar-inner unified-header-inner">
      {menuControl && <div className="unified-header-menu">{menuControl}</div>}
      <Link className="brand shell-brand unified-header-brand" href={variant === "workspace" ? portalHome(role) : portalEntry(role)} aria-label={`${siteName} - Trang chủ`}>
        <Logo size={36} />
        <span>{siteName}</span>
      </Link>
      <div className="unified-header-spacer" aria-hidden="true" />
      <div className="unified-header-actions">
        {account === null && role !== "ADMIN" && (
          <a className="unified-portal-link" href={publicPortalLink(otherPortal)}
            target="_blank" rel="noopener noreferrer"
            aria-label={`${otherPortalLabel} (mở tab mới)`} title={`${otherPortalLabel} (mở tab mới)`}>
            <OtherPortalIcon size={17} aria-hidden="true" />
            <span>{otherPortalLabel}</span>
            <ArrowUpRight className="unified-portal-link-arrow" size={13} aria-hidden="true" />
          </a>
        )}
        <AccountNavigation workspace portal={role} name={name} avatarUrl={avatarUrl} />
      </div>
    </div>
  </header>;
}
