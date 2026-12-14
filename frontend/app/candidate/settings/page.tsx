"use client";

import { ErrorMessage } from "@/components/ErrorMessage";
import { Form } from "@/components/Form";
import Link from "next/link";
import { ArrowUpRight, Bell, CalendarDays, FileText, Mail, MessageSquare, Video } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { EmailNotificationSettings } from "@/components/EmailNotificationSettings";
import { AccountSecuritySettings } from "@/components/AccountSecuritySettings";
import styles from "@/components/AccountSettings.module.css";
import { Person1Gate } from "@/components/Person1Gate";
import { useCurrentAccount } from "@/components/SessionGate";
import { ErrorState, LoadingState, PageHeader } from "@/components/ui";
import { requestApi } from "@/lib/apiClientCore";
import { useFeedbackToast } from "@/components/FeedbackToastProvider";

const topics = [
  { key: "applications", label: "Hồ sơ ứng tuyển", description: "Cập nhật khi trạng thái hồ sơ thay đổi.", Icon: FileText },
  { key: "interviews", label: "Lịch phỏng vấn", description: "Lịch mới, nhắc lịch, đổi giờ hoặc hủy lịch.", Icon: CalendarDays },
  { key: "offers", label: "Thư mời nhận việc", description: "Thông báo khi nhận thư mời từ nhà tuyển dụng.", Icon: Mail },
  { key: "messages", label: "Tin nhắn", description: "Báo ở chuông khi có tin nhắn mới.", Icon: MessageSquare },
  { key: "videoCalls", label: "Cuộc gọi video", description: "Hiện lời mời khi có cuộc gọi đến.", Icon: Video },
] as const;

type Preferences = Record<(typeof topics)[number]["key"], boolean>;
const preferencesPath = "/api/notifications/preferences";

export default function CandidateSettingsPage() {
  const account = useCurrentAccount();

  return (
    <Person1Gate role="CANDIDATE">
      {account?.role === "CANDIDATE" && (
        <div className={styles.page} key={account.id}>
          <PageHeader title="Cài đặt tài khoản" action={
            <Link className="btn btn-secondary" href="/candidate/notifications">
              Xem thông báo <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          } />
          <div className={styles.columns}>
            <AccountSecuritySettings accountId={account.id} role="CANDIDATE" />
            <div><section className={styles.card}><h2>Email</h2><EmailNotificationSettings /></section><NotificationPreferences /></div>
          </div>
        </div>
      )}
    </Person1Gate>
  );
}

function NotificationPreferences() {
  const [saved, setSaved] = useState<Preferences | null>(null);
  const [draft, setDraft] = useState<Preferences | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const toast = useFeedbackToast();
  const [feedback, setFeedback] = useState<"error" | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    requestApi<Preferences>(preferencesPath, { privateData: true, signal: controller.signal })
      .then(({ data }) => {
        if (!topics.every(({ key }) => typeof data?.[key] === "boolean")) throw new Error("Invalid notification preferences");
        if (!controller.signal.aborted) { setDraft(data); setSaved(data); }
      })
      .catch(() => { if (!controller.signal.aborted) setLoadFailed(true); });
    return () => controller.abort();
  }, [retry]);

  const changed = draft && topics.some(({ key }) => draft[key] !== saved?.[key]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || !changed || saving) return;
    setSaving(true);
    try {
      const { data } = await requestApi<Preferences>(preferencesPath, { method: "PUT", privateData: true, maxRetries: 0, body: draft });
      setDraft(data);
      setSaved(data);
      setFeedback(null);
      toast({ message: "Đã lưu lựa chọn thông báo.", tone: "success" });
    } catch {
      setFeedback("error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className={styles.card} aria-labelledby="notification-preferences-title">
      <div className={styles.heading}>
        <span className={styles.icon}><Bell size={21} aria-hidden="true" /></span>
        <div>
          <h2 id="notification-preferences-title">Thông báo</h2>
          <p>Chọn nội dung bạn muốn nhận trên CareerHub.</p>
        </div>
      </div>
      {loadFailed ? (
        <ErrorState message="Chưa tải được lựa chọn thông báo." onRetry={() => { setLoadFailed(false); setRetry(value => value + 1); }} />
      ) : draft ? (
        <Form className={styles.preferences} onSubmit={save}>
          <fieldset className={styles.choices} disabled={saving}>
            <legend className={styles.legend}>Chủ đề thông báo</legend>
            {topics.map(({ key, label, description, Icon }) => (
              <label key={key} className={`${styles.row} ${styles.choice}`}>
                <Icon className={styles.rowIcon} size={18} aria-hidden="true" />
                <span className={styles.choiceCopy}>
                  <strong id={`notification-label-${key}`}>{label}</strong>
                  <small id={`notification-description-${key}`}>{description}</small>
                </span>
                <span className={styles.toggle}>
                  <input type="checkbox" checked={draft[key]} aria-labelledby={`notification-label-${key}`} aria-describedby={`notification-description-${key}`} onChange={event => {
                    setDraft({ ...draft, [key]: event.target.checked });
                    setFeedback(null);
                  }} />
                  <span aria-hidden="true" />
                </span>
              </label>
            ))}
          </fieldset>


          <ErrorMessage kind="form">{feedback === "error" ? <>Chưa lưu được lựa chọn. Vui lòng thử lại.</> : null}</ErrorMessage>
          <div className={styles.preferenceActions}>
            <button type="submit" className="btn btn-primary" disabled={!changed || saving}>{saving ? "Đang lưu…" : "Lưu tùy chọn"}</button>
          </div>
        </Form>
      ) : <LoadingState label="Đang tải tùy chọn thông báo" />}
    </section>
  );
}
