"use client";

import { NavigationContent } from "./NavigationFeedback";
import type { ReactNode } from "react";
import { SiteFooter } from "./SiteFooter";
import { type AccountRole } from "@/lib/portalRoutes";

export interface PublicLayoutProps { children: ReactNode; portal?: AccountRole }

export function PublicShell({ children, portal = "CANDIDATE" }: PublicLayoutProps) {
  return <div className={`app-shell public-shell ${portal === "RECRUITER" ? "recruiter-public" : "candidate-public"}`} data-portal={portal.toLowerCase()}>
    <a className="skip-link" href="#public-content">Bỏ qua điều hướng</a>
    <div className="public-scroll-region" data-page-scroll tabIndex={-1}>
      <div id="public-content" className="content-wrap workspace-inset" tabIndex={-1}><NavigationContent>{children}</NavigationContent></div>
      <SiteFooter portal={portal} />
    </div>
  </div>;
}
