"use client";

import { NavigationLink as Link, NavigationContent } from "./NavigationFeedback";
import type { ReactNode } from "react";
import { useSiteSettings } from "./SiteSettingsContext";
import { useCurrentAccount } from "./SessionGate";
import { AiAssistantTrigger } from "./AiAssistantTrigger";
import type { AccountRole } from "@/lib/portalRoutes";

export interface PublicLayoutProps { children: ReactNode; portal?: AccountRole }

export function PublicShell({ children, portal = "CANDIDATE" }: PublicLayoutProps) {
  const account = useCurrentAccount();
  const { siteName } = useSiteSettings();
  return <div className={`app-shell public-shell ${portal === "RECRUITER" ? "recruiter-public" : "candidate-public"}`} data-portal={portal.toLowerCase()}>
    <a className="skip-link" href="#public-content">Bỏ qua điều hướng</a>
    <div className="public-scroll-region" data-page-scroll>
      <div id="public-content" className="content-wrap workspace-inset" tabIndex={-1}><NavigationContent>{children}</NavigationContent></div>
      <footer className="public-footer"><div><strong>{siteName}<span className="brand-dot">.</span></strong><p>{portal === "RECRUITER" ? "Xây dựng đội ngũ. Cùng nhau tiến xa." : "Cơ hội phù hợp. Tương lai rộng mở."}</p></div><nav aria-label="Liên kết cuối trang">
        {portal === "RECRUITER" ? <><Link href="/recruiter#solutions">Giải pháp tuyển dụng</Link><Link href="/recruiter/login">Đăng nhập</Link><Link href="/recruiter/register">Bắt đầu tuyển dụng</Link></> : <><Link href="/candidate/jobs">Tìm việc làm</Link><Link href={account?.role === "CANDIDATE" ? "/candidate/companies" : "/companies"}>Khám phá doanh nghiệp</Link><Link href="/candidate/profile/cvs">Tạo CV</Link><Link href="/recruiter">Nhà tuyển dụng</Link></>}
        {account?.role === "CANDIDATE" && portal === "CANDIDATE" && <AiAssistantTrigger />}
      </nav></footer>
    </div>
  </div>;
}
