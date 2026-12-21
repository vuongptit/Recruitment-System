"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { StateFeedback } from "./StateFeedback";
import { useFeedbackToast } from "./FeedbackToastProvider";
import { getEmailNotificationPreference, setEmailNotificationPreference } from "@/lib/notificationPreferences";
import { toUserMessage } from "@/lib/apiClient";
import styles from "@/app/candidate/settings/Settings.module.css";

export function EmailNotificationSettings() {
  const [enabled, setEnabled] = useState<0 | 1 | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const feedback = useFeedbackToast();
  const busy = useRef(false);
  const mounted = useRef(true);
  const loadController = useRef<AbortController>();
  const load = useCallback(() => {
    loadController.current?.abort();
    const controller = new AbortController(); loadController.current = controller;
    setLoading(true); setLoadError("");
    getEmailNotificationPreference(controller.signal).then(response => {
      if (controller.signal.aborted) return;
      if (response.data.emailEnabled !== 0 && response.data.emailEnabled !== 1) throw new Error("Invalid email preference");
      setEnabled(response.data.emailEnabled);
    }).catch(reason => { if (!controller.signal.aborted) setLoadError(toUserMessage(reason)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
  }, []);
  useEffect(() => {
    mounted.current = true; load();
    return () => { mounted.current = false; loadController.current?.abort(); };
  }, [load]);

  async function toggle() {
    if (busy.current || loading || enabled === null) return;
    const previous = enabled, next = previous === 1 ? 0 : 1;
    busy.current = true; setEnabled(next); setSaving(true); setSaveError("");
    try {
      const response = await setEmailNotificationPreference(next);
      if (response.data.emailEnabled !== 0 && response.data.emailEnabled !== 1) throw new Error("Invalid email preference");
      if (mounted.current) { setEnabled(response.data.emailEnabled); feedback({ message: response.data.emailEnabled ? "Đã bật thông báo qua email." : "Đã tắt thông báo qua email.", tone: "success" }); }
    } catch (reason) {
      if (mounted.current) { setEnabled(previous); setSaveError(toUserMessage(reason)); }
    } finally { busy.current = false; if (mounted.current) setSaving(false); }
  }
  return <>
    <div className={styles.settingRow}>
      <div><h3 id="email-notification-label">Nhận thông báo qua email</h3><p id="email-notification-description">Nhận email khi có tin nhắn, lịch phỏng vấn hoặc cập nhật mới.</p></div>
      <button type="button" role="switch" className={`${styles.toggle} ${loading ? styles.loading : ""}`} aria-labelledby="email-notification-label" aria-describedby="email-notification-description" aria-checked={enabled === 1} aria-busy={saving} disabled={loading || saving || enabled === null || !!loadError} onClick={() => void toggle()}><span className={styles.thumb}>{saving && <LoaderCircle size={14} className={styles.spinner} aria-hidden="true" />}</span></button>
    </div>
    {loadError && <StateFeedback variant="inline-error" description={loadError} onRetry={load} />}
    {saveError && <StateFeedback variant="inline-error" title="Chưa lưu được tùy chọn" description={saveError} onRetry={() => void toggle()} />}
  </>;
}
