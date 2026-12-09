"use client";

import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { PageHeader } from "@/components/ui";
import { Person1Gate } from "@/components/Person1Gate";
import { EmailNotificationSettings } from "@/components/EmailNotificationSettings";
import { Bell, ShieldCheck } from "lucide-react";
import styles from "./Settings.module.css";

export default function CandidateSettingsPage() {
  return <Person1Gate role="CANDIDATE">
    <main className={styles.page}>
      <PageHeader eyebrow="ỨNG VIÊN" title="Cài đặt tài khoản" description="Quản lý thông báo và bảo mật tài khoản." />
      <div className={styles.cards}>
      <section className={styles.card} aria-labelledby="notification-settings-title">
        <div className={styles.heading}><span className={styles.icon}><Bell size={20} aria-hidden="true" /></span><h2 id="notification-settings-title">Thông báo</h2></div>
        <EmailNotificationSettings />
      </section>
      <section className={styles.card} aria-labelledby="security-settings-title">
        <div className={styles.heading}><span className={styles.icon}><ShieldCheck size={20} aria-hidden="true" /></span><h2 id="security-settings-title">Bảo mật</h2></div>
        <div className={styles.settingRow}><div><h3>Mật khẩu đăng nhập</h3><p>Nhận liên kết qua email để đặt lại mật khẩu của bạn.</p></div><Link className={`btn btn-secondary ${styles.securityAction}`} href="/forgot-password">Đặt lại mật khẩu</Link></div>
      </section>
      </div>
    </main>
  </Person1Gate>;
}
