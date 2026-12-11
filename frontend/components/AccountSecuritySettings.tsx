"use client";

import { ErrorMessage } from "@/components/ErrorMessage";
import { Form } from "@/components/Form";
import Link from "next/link";
import { ArrowUpRight, CircleCheck, KeyRound, Mail, ShieldCheck } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { ApiClientError, requestApi } from "@/lib/apiClientCore";
import { passwordError } from "@/lib/person1Api";
import { ErrorState, LoadingState } from "./ui";
import styles from "./AccountSettings.module.css";
import { InlineAlert } from "@/components/InlineAlert";

interface AccountSecurity {
  email: string;
  verified?: boolean;
  hasLocalPassword: boolean;
}

export function AccountSecuritySettings({ accountId, role }: { accountId: string; role: "CANDIDATE" | "RECRUITER" }) {
  const [security, setSecurity] = useState<AccountSecurity | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    requestApi<AccountSecurity>("/api/auth/me", { privateData: true, signal: controller.signal })
      .then(({ data }) => {
        if (typeof data.hasLocalPassword !== "boolean") throw new Error("Missing password capability");
        if (!controller.signal.aborted) setSecurity(data);
      })
      .catch(() => { if (!controller.signal.aborted) setLoadFailed(true); });
    return () => controller.abort();
  }, [accountId, retry]);

  return (
    <section className={styles.card} aria-labelledby="account-security-title">
      <div className={styles.heading}>
        <span className={styles.icon}><ShieldCheck size={21} aria-hidden="true" /></span>
        <div>
          <h2 id="account-security-title">Đăng nhập và bảo mật</h2>
          <p>Phương thức đăng nhập và mật khẩu tài khoản.</p>
        </div>
      </div>
      {loadFailed ? (
        <ErrorState message="Chưa kiểm tra được phương thức đăng nhập." onRetry={() => { setLoadFailed(false); setRetry(value => value + 1); }} />
      ) : security ? (
        <>
          <dl className={styles.identity}>
            <div className={`${styles.row} ${styles.identityRow}`}>
              <dt><Mail size={18} aria-hidden="true" /> Email đăng nhập</dt>
              <dd>{security.email}</dd>
            </div>
            <div className={`${styles.row} ${styles.identityRow}`}>
              <dt><KeyRound size={18} aria-hidden="true" /> Phương thức</dt>
              <dd><span className={styles.method}>{security.hasLocalPassword ? "Email và mật khẩu" : "Google"}</span></dd>
            </div>
            {security.verified && (
              <div className={`${styles.row} ${styles.identityRow}`}>
                <dt><CircleCheck size={18} aria-hidden="true" /> Xác minh email</dt>
                <dd><span className={styles.verified}>Đã xác minh</span></dd>
              </div>
            )}
          </dl>
          {security.hasLocalPassword ? <PasswordForm role={role} onUnavailable={() => setSecurity({ ...security, hasLocalPassword: false })} /> : (
            <div className={styles.googleNote}>
              <p>Mật khẩu được quản lý trên Google.</p>
              <a className="btn btn-secondary" href="https://myaccount.google.com/security" target="_blank" rel="noreferrer">
                Tài khoản Google <ArrowUpRight size={16} aria-hidden="true" />
              </a>
            </div>
          )}
        </>
      ) : <LoadingState label="Đang tải thiết lập bảo mật" />}
    </section>
  );
}

function PasswordForm({ role, onUnavailable }: { role: "CANDIDATE" | "RECRUITER"; onUnavailable: () => void }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const input = new FormData(form);
    const currentPassword = String(input.get("currentPassword") ?? "");
    const newPassword = String(input.get("newPassword") ?? "");
    const message = passwordError(newPassword)
      ?? (newPassword !== input.get("confirmPassword") ? "Mật khẩu xác nhận chưa khớp." : "");
    setSaved(false);
    if (message) { setError(message); return; }
    setSaving(true);
    try {
      await requestApi("/api/auth/me/password", {
        method: "PUT", privateData: true, maxRetries: 0, body: { currentPassword, newPassword },
      });
      form.reset();
      setSaved(true);
      setError("");
    } catch (cause) {
      if (cause instanceof ApiClientError && cause.code === "LOCAL_PASSWORD_UNAVAILABLE") {
        onUnavailable();
      } else {
        setError(cause instanceof ApiClientError && cause.code === "INVALID_CREDENTIALS"
          ? "Mật khẩu hiện tại chưa đúng." : "Chưa đổi được mật khẩu. Vui lòng thử lại.");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={styles.password}>
      <button type="button" className="btn btn-secondary" aria-expanded={open} aria-controls="account-password-form" disabled={saving}
        onClick={() => { setOpen(value => !value); setError(""); setSaved(false); }}>
        {open ? "Đóng biểu mẫu" : "Đổi mật khẩu"}
      </button>
      <div id="account-password-form" hidden={!open}>
        {open && (
          <Form onSubmit={submit} className={styles.passwordForm} aria-describedby="account-password-hint">
            <label>Mật khẩu hiện tại<input name="currentPassword" type="password" autoComplete="current-password" required disabled={saving} /></label>
            <label>Mật khẩu mới<input name="newPassword" type="password" autoComplete="new-password" required disabled={saving} /></label>
            <label>Xác nhận mật khẩu mới<input name="confirmPassword" type="password" autoComplete="new-password" required disabled={saving} /></label>
            <p id="account-password-hint" className={styles.hint}>Ít nhất 8 ký tự, có chữ cái và chữ số.</p>

            {saved && <InlineAlert variant="success">Đã đổi mật khẩu.</InlineAlert>}
            <ErrorMessage kind="form">{error ? <>{error}</> : null}</ErrorMessage>
            <div className={styles.actions}>
              <Link href={role === "RECRUITER" ? "/forgot-password?role=RECRUITER" : "/forgot-password"}>Quên mật khẩu?</Link>
              <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? "Đang cập nhật…" : "Cập nhật mật khẩu"}</button>
            </div>
          </Form>
        )}
      </div>
    </div>
  );
}
