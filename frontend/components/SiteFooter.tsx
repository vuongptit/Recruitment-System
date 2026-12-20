"use client";

import { Mail, Phone } from "lucide-react";
import { type AccountRole } from "@/lib/portalRoutes";
import { NavigationLink as Link } from "./NavigationFeedback";
import { Logo } from "./Logo";
import { useCurrentAccount } from "./SessionGate";
import { DEFAULT_SITE_SETTINGS, useSiteSettings } from "./SiteSettingsContext";
import styles from "./SiteFooter.module.css";

export function SiteFooter({ portal }: { portal: AccountRole }) {
  const account = useCurrentAccount();
  const { siteName, siteSlogan, settings, footerText, contactPhone, contactEmail } = useSiteSettings();
  const email = contactEmail.trim();
  const admin = portal === "ADMIN";
  const recruiter = portal === "RECRUITER";
  const signedIn = account?.role === portal;

  return <footer className={`careerhub-footer ${styles.footer}`}>
    <div className={styles.inner}>
      <div className={styles.grid}>
        <div className={styles.brand}>
          <div className={styles.signature}><span aria-hidden="true"><Logo size={36} /></span>{siteName}</div>
          <p>{siteSlogan}</p>
        </div>
        <nav aria-label="Liên kết cuối trang" className={styles.links}>
          {admin ? <>
            <div>
              <h2>Quản trị</h2>
              {signedIn ? <>
                <Link href="/admin">Tổng quan</Link>
                <Link href="/admin/users">Quản lý người dùng</Link>
                <Link href="/admin/companies">Quản lý công ty</Link>
              </> : <Link href="/admin/login">Đăng nhập quản trị</Link>}
            </div>
            {signedIn && <div>
              <h2>Kiểm duyệt</h2>
              <Link href="/admin/company-verifications">Duyệt công ty</Link>
              <Link href="/admin/jobs">Duyệt tin tuyển dụng</Link>
              <Link href="/admin/reports">Báo cáo vi phạm</Link>
            </div>}
          </> : recruiter ? <>
            <div>
              <h2>Tuyển dụng</h2>
              <Link href="/recruiter">Trang chủ</Link>
              <Link href="/recruiter#solutions">Giải pháp tuyển dụng</Link>
              <Link href="/recruiter#how-it-works">Quy trình tuyển dụng</Link>
            </div>
            <div>
              <h2>Doanh nghiệp</h2>
              {signedIn ? <>
                <Link href="/recruiter/jobs">Quản lý tin tuyển dụng</Link>
                <Link href="/recruiter/applications">Hồ sơ ứng tuyển</Link>
                <Link href="/recruiter/company">Hồ sơ công ty</Link>
              </> : <>
                <Link href="/recruiter/login">Đăng nhập</Link>
                {settings.allowUserRegistration !== false && <Link href="/recruiter/register">Bắt đầu tuyển dụng</Link>}
              </>}
            </div>
          </> : <>
            <div>
              <h2>Khám phá</h2>
              <Link href="/">Trang chủ</Link>
              <Link href="/candidate/jobs">Tìm việc làm</Link>
              <Link href={signedIn ? "/candidate/companies" : "/companies"}>Khám phá công ty</Link>
            </div>
            <div>
              <h2>Ứng viên</h2>
              <Link href="/candidate/profile/cvs">Quản lý CV</Link>
              <Link href="/candidate/bookmarks">Việc làm đã lưu</Link>
              <Link href="/candidate/applications">Đơn ứng tuyển</Link>
            </div>
          </>}
        </nav>
        <div className={styles.support}>
          <h2>Hỗ trợ</h2>
          {email && email !== DEFAULT_SITE_SETTINGS.contactEmail && <a href={`mailto:${email}`}><Mail size={16} aria-hidden="true" />{email}</a>}
          {contactPhone && <a href={`tel:${contactPhone.replace(/[^+\d]/g, "")}`}><Phone size={16} aria-hidden="true" />{contactPhone}</a>}
          {signedIn && <Link href={admin ? "/admin/audit" : recruiter ? "/recruiter/reports" : "/candidate/reports"}>{admin ? "Nhật ký hoạt động" : "Báo cáo vi phạm"}</Link>}
          {!signedIn && <Link href={`/forgot-password?role=${portal}`}>Quên mật khẩu</Link>}
        </div>
      </div>
      <div className={styles.bottom}>
        <span>© {new Date().getFullYear()} {siteName}</span>
        <span>{footerText}</span>
      </div>
    </div>
  </footer>;
}
