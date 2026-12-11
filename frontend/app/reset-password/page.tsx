"use client";
import { useFieldValidation } from "@/components/useFieldValidation";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Form } from "@/components/Form";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { AuthFrame } from "../../components/AuthFrame";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { requestApi } from "../../lib/apiClient";
import { publicAuth, passwordError, person1Error } from "../../lib/person1Api";
import { InlineAlert } from "@/components/InlineAlert";
export default function ResetPasswordPage() {
  const token = useRef("");
  const [tokenReady, setTokenReady] = useState(false);
  const read = useRef(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const validation = useFieldValidation({ "reset-password": passwordError(password) ?? "", "reset-confirm": password === confirm ? "" : "Hai mật khẩu chưa trùng nhau." });
  useEffect(() => {
    if (read.current) return;
    read.current = true;
    token.current =
      new URLSearchParams(location.hash.slice(1)).get("token") ??
      new URLSearchParams(location.search).get("token") ??
      "";
    history.replaceState(null, "", location.pathname);
    setTokenReady(!!token.current);
    if (!token.current)
      setError("Liên kết không hợp lệ. Hãy yêu cầu đặt lại mật khẩu.");
  }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending || !token.current) return;
    if (!validation.validate()) return;
    setPending(true);

    try {
      await requestApi("/api/auth/reset-password", {
        ...publicAuth,
        method: "POST",
        body: { token: token.current, newPassword: password },
      });
      token.current = "";
      setTokenReady(false);
      setPassword("");
      setConfirm("");
      setDone(true);

      setError("");
    } catch (e) {
      setError(person1Error(e));
    } finally {
      setPending(false);
    }
  }
  return <AuthFrame title="Đặt lại mật khẩu" description="Chọn mật khẩu mới để tiếp tục sử dụng tài khoản CareerHub.">
    <Form className="auth-form" noValidate onSubmit={submit} onInput={() => setError("")}>
{done ? <InlineAlert variant="success">Mật khẩu đã được cập nhật. Hãy đăng nhập lại.</InlineAlert> : <>
        <div className="auth-field"><label htmlFor="reset-password">Mật khẩu mới</label><input id="reset-password" type="password" autoComplete="new-password" required maxLength={128} disabled={pending} value={password} onChange={event => setPassword(event.target.value)} {...validation.props("reset-password", "reset-password-help")} /><ErrorMessage kind="field" id="reset-password-error">{validation.error("reset-password")}</ErrorMessage></div>
        <div className="auth-field"><label htmlFor="reset-confirm">Nhập lại mật khẩu</label><input id="reset-confirm" type="password" autoComplete="new-password" required maxLength={128} disabled={pending} value={confirm} onChange={event => setConfirm(event.target.value)} {...validation.props("reset-confirm")} /><ErrorMessage kind="field" id="reset-confirm-error">{validation.error("reset-confirm")}</ErrorMessage></div>
        <p id="reset-password-help" className="auth-help">Ít nhất 8 ký tự, có chữ và số</p>
      <ErrorMessage kind="form">{error || null}</ErrorMessage>
        <button className="auth-submit" type="submit" disabled={pending || !tokenReady} aria-busy={pending}>{pending ? "Đang lưu…" : "Lưu mật khẩu"}</button>
      </>}

    </Form>
    <p className="auth-signup"><Link href="/login">Đăng nhập</Link></p>
    <Link className="auth-back-link" href="/forgot-password">Yêu cầu liên kết mới</Link>
  </AuthFrame>;
}
