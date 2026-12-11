"use client";

import { useFieldValidation } from "@/components/useFieldValidation";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Form } from "@/components/Form";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { MotionCheckbox } from "@/components/MotionCheckbox";
import { AuthFrame, GoogleAuthButton, PasswordToggle } from "./AuthFrame";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { signIn, signOut } from "../lib/authSession";
import { toUserMessage } from "../lib/apiClient";
import { loginDestination } from "../lib/person1Api";
import { InlineAlert } from "@/components/InlineAlert";
import { useFeedbackToast } from "@/components/FeedbackToastProvider";

type Portal = "RECRUITER" | "ADMIN";

const portalContent: Record<Portal, { title: string; subtitle: string; home: string; emailLabel: string }> = {
  RECRUITER: {
    title: "Đăng nhập nhà tuyển dụng",
    subtitle: "Đăng nhập để quản lý tin tuyển dụng và ứng viên.",
    home: "/recruiter/jobs",
    emailLabel: "Email công việc",
  },
  ADMIN: {
    title: "Đăng nhập quản trị",
    subtitle: "Cổng quản trị dành riêng cho nhân sự được cấp quyền CareerHub.",
    home: "/admin",
    emailLabel: "Email quản trị",
  },
};

export default function RoleLoginPage({ portal }: { portal: Portal }) {
  const router = useRouter();
  const feedback = useFeedbackToast();
  const content = portalContent[portal];
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [remember, setRemember] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [registerHref, setRegisterHref] = useState("/recruiter/register");

  const validation = useFieldValidation({
    [`${portal}-email`]: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? "" : "Nhập địa chỉ email hợp lệ.",
    [`${portal}-password`]: password ? "" : "Nhập mật khẩu của bạn.",
  });

  useEffect(() => {
    const returnTo = new URLSearchParams(window.location.search).get("returnTo");
    if (portal === "RECRUITER" && returnTo) setRegisterHref(`/recruiter/register?returnTo=${encodeURIComponent(loginDestination(portal, returnTo))}`);
    if (new URLSearchParams(window.location.search).get("logout") === "unconfirmed") {
      setError("Đã xóa phiên trên trình duyệt; máy chủ chưa xác nhận thu hồi phiên cũ. Bạn có thể đăng nhập lại.");
    }
    try {
      const saved = window.localStorage.getItem(`careerhub.remembered-login-email:${portal.toLowerCase()}`);
      setEmail(saved ?? "");
      setRemember(!!saved);
    } catch {
      // Login remains usable when storage is unavailable.
    }
  }, [portal]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!validation.validate()) return;
    setPending(true);
    try {
      const account = await signIn(email.trim(), password);
      if (account.role !== portal) {
        await signOut().catch(() => undefined);
        const actualRole = account.role === "CANDIDATE" ? "ứng viên" : account.role === "RECRUITER" ? "nhà tuyển dụng" : "quản trị viên";
        const message = `Tài khoản này thuộc vai trò ${actualRole}. Hãy dùng đúng trang đăng nhập.`;
        setError(message);
        return;
      }
      try {
        const key = `careerhub.remembered-login-email:${portal.toLowerCase()}`;
        if (remember) window.localStorage.setItem(key, email.trim());
        else window.localStorage.removeItem(key);
      } catch {
        // Login works when browser storage is unavailable.
      }
      const returnTo = new URLSearchParams(window.location.search).get("returnTo");
      feedback({ message: "Đăng nhập thành công!", tone: "success" });
      router.replace(loginDestination(account.role, returnTo));
    } catch (reason) {
      const message = toUserMessage(reason);
      setError(message);
    } finally {
      setPending(false);
    }
  }

  const isAdmin = portal === "ADMIN";
  return <AuthFrame portal={portal} title={content.title} description={content.subtitle}>
    <Form className="auth-form" noValidate onSubmit={submit} onInput={() => setError("")}>
      <div className="auth-field">
        <label htmlFor={`${portal}-email`}>{content.emailLabel}</label>
        <input id={`${portal}-email`} type="email" autoComplete="username" maxLength={320} placeholder={isAdmin ? "Nhập email quản trị" : "name@company.com"} value={email} disabled={pending} onChange={event => setEmail(event.target.value)} {...validation.props(`${portal}-email`)} />
        <ErrorMessage kind="field" id={`${portal}-email-error`}>{validation.error(`${portal}-email`)}</ErrorMessage>
      </div>
      <div className="auth-field">
        <label htmlFor={`${portal}-password`}>Mật khẩu</label>
        <div className="auth-input-wrap">
          <input id={`${portal}-password`} type={visible ? "text" : "password"} autoComplete="current-password" maxLength={128} placeholder="Nhập mật khẩu" value={password} disabled={pending} onChange={event => setPassword(event.target.value)} {...validation.props(`${portal}-password`)} />
          <PasswordToggle visible={visible} onToggle={() => setVisible(value => !value)} disabled={pending} />
        </div>
        <ErrorMessage kind="field" id={`${portal}-password-error`}>{validation.error(`${portal}-password`)}</ErrorMessage>
      </div>
      <div className="auth-options">
        <label><MotionCheckbox checked={remember} disabled={pending} onChange={event => setRemember(event.target.checked)} /><span>Ghi nhớ đăng nhập</span></label>
        <Link href={`/forgot-password?role=${portal}`}>Quên mật khẩu?</Link>
      </div>

      <ErrorMessage kind="form" id="portal-login-error">{error ? <>{error}</> : null}</ErrorMessage>
      <button className="auth-submit" type="submit" disabled={pending} aria-busy={pending}>{pending ? "Đang đăng nhập…" : "Đăng nhập"}</button>
    </Form>
    {isAdmin ? <InlineAlert variant="info">Sử dụng tài khoản quản trị được cấp. Không chia sẻ thông tin đăng nhập với người khác.</InlineAlert> : <>
      <div className="auth-divider"><span>Hoặc tiếp tục với</span></div>
      <GoogleAuthButton href="/auth/google?role=RECRUITER" label="Đăng nhập với Google" disabled={pending} onUnavailable={() => { const message = "Đăng nhập Google chưa được cấu hình cho môi trường này."; setError(message); }} />
      <p className="auth-signup">Chưa có tài khoản? <Link href={registerHref}>Đăng ký ngay</Link></p>
    </>}
  </AuthFrame>;
}
