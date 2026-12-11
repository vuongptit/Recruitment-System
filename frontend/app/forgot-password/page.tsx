"use client";
import { useFieldValidation } from "@/components/useFieldValidation";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Form } from "@/components/Form";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { AuthFrame } from "../../components/AuthFrame";
import { useEffect, useState, type FormEvent } from "react";
import { requestApi } from "../../lib/apiClient";
import { publicAuth, person1Error, loginRoute } from "../../lib/person1Api";
import { InlineAlert } from "@/components/InlineAlert";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [portal, setPortal] = useState<"CANDIDATE" | "RECRUITER" | "ADMIN">("CANDIDATE");
  const validation = useFieldValidation({ "forgot-email": /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? "" : "Nhập địa chỉ email hợp lệ." });
  useEffect(() => {
    const role = new URLSearchParams(window.location.search).get("role");
    if (role === "RECRUITER" || role === "ADMIN") setPortal(role);
  }, []);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!validation.validate()) return;
    setPending(true);
    try {
      await requestApi("/api/auth/forgot-password", { ...publicAuth, method: "POST", body: { email: email.trim() } });
      setDone(true);

      setError("");
    } catch (reason) { setError(person1Error(reason)); }
    finally { setPending(false); }
  }
  return <AuthFrame portal={portal} title="Quên mật khẩu?" description="Nhập email của bạn để nhận liên kết đặt lại mật khẩu.">
    <Form className="auth-form" noValidate onSubmit={submit} onInput={() => setError("")}>
      <div className="auth-field">
        <label htmlFor="forgot-email">Email đăng nhập</label>
        <input id="forgot-email" type="email" autoComplete="email" maxLength={200} required placeholder="Nhập email đăng nhập" disabled={pending || done} value={email} onChange={event => setEmail(event.target.value)} {...validation.props("forgot-email")} />
        <ErrorMessage kind="field" id="forgot-email-error">{validation.error("forgot-email")}</ErrorMessage></div>
      {done ? <InlineAlert variant="info">Nếu email đủ điều kiện, bạn sẽ nhận được liên kết đặt lại mật khẩu.</InlineAlert> : null}
      <ErrorMessage kind="form" id="forgot-error">{error || null}</ErrorMessage>
      <button className="auth-submit" type="submit" disabled={pending || done} aria-busy={pending}>{pending ? "Đang gửi…" : done ? "Đã gửi yêu cầu" : "Gửi liên kết đặt lại mật khẩu"}</button>
    </Form>
    <Link className="auth-back-link" href={loginRoute(portal)}>← Quay lại đăng nhập</Link>
  </AuthFrame>;
}
