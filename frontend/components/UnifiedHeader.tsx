"use client";

import type { ReactNode } from "react";
import { NavigationLink as Link } from "./NavigationFeedback";
import { AccountNavigation } from "./AccountNavigation";
import { Logo } from "./Logo";
import { useSiteSettings } from "./SiteSettingsContext";
import { portalHome, type AccountRole } from "@/lib/portalRoutes";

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

  return <header className={`topbar unified-header unified-header-${variant} ${variant === "workspace" ? "workspace-header" : ""}`}>
    <div className="topbar-inner unified-header-inner">
      {menuControl && <div className="unified-header-menu">{menuControl}</div>}
      <Link className="brand shell-brand unified-header-brand" href={variant === "workspace" ? portalHome(role) : "/"} aria-label={`${siteName} - Trang chủ`}>
        <Logo size={36} />
        <span>{siteName}</span>
      </Link>
      <div className="unified-header-spacer" aria-hidden="true" />
      <div className="unified-header-actions">
        <AccountNavigation workspace portal={role} name={name} avatarUrl={avatarUrl} />
      </div>
    </div>
  </header>;
}
