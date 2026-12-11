"use client";

import { useFieldValidation } from "@/components/useFieldValidation";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Form } from "@/components/Form";
import { type FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { MotionCheckbox } from "@/components/MotionCheckbox";
import { AuthFrame, GoogleAuthButton, PasswordToggle } from "../../components/AuthFrame";
import { signIn, signOut } from "../../lib/authSession";
import { toUserMessage } from "../../lib/apiClient";
import { loginDestination } from "../../lib/person1Api";
import { useFeedbackToast } from "@/components/FeedbackToastProvider";

const rememberedEmailKey = "careerhub.remembered-login-email";

export default function LoginPage() {
  const router = useRouter();
  const feedback = useFeedbackToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberEmail, setRememberEmail] = useState(false);
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [registerHref, setRegisterHref] = useState("/register");

  const validation = useFieldValidation({
    [`login-email`]: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? "" : "Nhập địa chỉ email hợp lệ.",
    [`login-password`]: password ? "" : "Nhập mật khẩu của bạn.",
  });

  useEffect(() => {
    const returnTo = new URLSearchParams(window.location.search).get("returnTo");
    if (returnTo) setRegisterHref(`/register?returnTo=${encodeURIComponent(loginDestination("CANDIDATE", returnTo))}`);
    if (new URLSearchParams(window.location.search).get("logout") === "unconfirmed") {
      setError("Đã xóa phiên trên trình duyệt; máy chủ chưa xác nhận thu hồi phiên cũ. Bạn có thể đăng nhập lại.");
    }
    try {
      const savedEmail = window.localStorage.getItem(rememberedEmailKey);
      if (savedEmail) {
        setEmail(savedEmail);
        setRememberEmail(true);
      }
    } catch {
      // Storage can be disabled; login remains fully usable without it.
    }
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!validation.validate()) return;
    const normalizedEmail = email.trim();
    setPending(true);
    try {
      const account = await signIn(normalizedEmail, password);
      if (account.role !== "CANDIDATE") {
        await signOut().catch(() => undefined);
        setError("Trang này dành cho ứng viên. Hãy dùng đúng trang đăng nhập theo vai trò tài khoản.");
        return;
      }
      try {
        if (rememberEmail) window.localStorage.setItem(rememberedEmailKey, normalizedEmail);
        else window.localStorage.removeItem(rememberedEmailKey);
      } catch {
        // Never store credentials or session tokens in browser storage.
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

  return <AuthFrame portal="CANDIDATE" title="Chào mừng quay lại" description="Đăng nhập để tìm việc, quản lý hồ sơ và theo dõi cơ hội của bạn.">
    <Form className="auth-form" noValidate onSubmit={submit} onInput={() => setError("")}>
      <div className="auth-field">
        <label htmlFor="login-email">Email</label>
        <input id="login-email" type="email" autoComplete="username" maxLength={320} placeholder="Nhập địa chỉ email" value={email} disabled={pending} onChange={event => setEmail(event.target.value)} {...validation.props(`login-email`)} />
        <ErrorMessage kind="field" id={`login-email-error`}>{validation.error(`login-email`)}</ErrorMessage>
      </div>
      <div className="auth-field">
        <label htmlFor="login-password">Mật khẩu</label>
        <div className="auth-input-wrap">
          <input id="login-password" type={visible ? "text" : "password"} autoComplete="current-password" maxLength={128} placeholder="Nhập mật khẩu" value={password} disabled={pending} onChange={event => setPassword(event.target.value)} {...validation.props(`login-password`)} />
          <PasswordToggle visible={visible} onToggle={() => setVisible(value => !value)} disabled={pending} />
        </div>
        <ErrorMessage kind="field" id={`login-password-error`}>{validation.error(`login-password`)}</ErrorMessage>
      </div>
      <div className="auth-options">
        <label><MotionCheckbox checked={rememberEmail} disabled={pending} onChange={event => setRememberEmail(event.target.checked)} /><span>Ghi nhớ đăng nhập</span></label>
        <Link href="/forgot-password">Quên mật khẩu?</Link>
      </div>

      <ErrorMessage kind="form" id="login-error">{error ? <>{error}</> : null}</ErrorMessage>
      <button className="auth-submit" type="submit" disabled={pending} aria-busy={pending}>{pending ? "Đang đăng nhập…" : "Đăng nhập"}</button>
    </Form>
    <div className="auth-divider"><span>Hoặc tiếp tục với</span></div>
    <GoogleAuthButton href="/auth/google" label="Đăng nhập với Google" disabled={pending} onUnavailable={() => { const message = "Đăng nhập Google chưa được cấu hình cho môi trường này."; setError(message); }} />
    <p className="auth-signup">Chưa có tài khoản? <Link href={registerHref}>Đăng ký ngay</Link></p>
  </AuthFrame>;
}
