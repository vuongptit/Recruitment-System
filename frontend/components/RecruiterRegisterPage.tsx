"use client";
import { useFieldValidation } from "@/components/useFieldValidation";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Form } from "@/components/Form";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { MotionCheckbox } from "@/components/MotionCheckbox";
import { AuthFrame, GoogleAuthButton, PasswordToggle } from "./AuthFrame";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { requestApi } from "../lib/apiClient";
import { loginDestination, passwordError, person1Error, publicAuth, verifyRegistration } from "../lib/person1Api";
import { InlineAlert } from "@/components/InlineAlert";
import { useFeedbackToast } from "./FeedbackToastProvider";

export default function RecruiterRegisterPage() {
  const router = useRouter();
  const feedback = useFeedbackToast();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [registrationId, setRegistrationId] = useState("");
  const [otp, setOtp] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [verified, setVerified] = useState(false);
  const [destination, setDestination] = useState("/recruiter/jobs");
  const [loginHref, setLoginHref] = useState("/recruiter/login");
  const validation = useFieldValidation(registrationId ? { "recruiter-otp": /^[0-9]{6}$/.test(otp) ? "" : "Nhập mã xác minh gồm 6 chữ số." } : {
    "recruiter-name": name.trim().length >= 2 && name.trim().length <= 160 ? "" : "Họ tên cần từ 2 đến 160 ký tự.",
    "recruiter-email": /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? "" : "Nhập email công việc hợp lệ.",
    "recruiter-phone": /^[0-9+(). -]{6,32}$/.test(phone.trim()) && /^(?:\D*\d){6,15}\D*$/.test(phone.trim()) ? "" : "Nhập số điện thoại hợp lệ, có từ 6 đến 15 chữ số.",
    "recruiter-password": passwordError(password) ?? "",
    "recruiter-confirm": password === confirm ? "" : "Hai mật khẩu chưa trùng nhau.",
    "recruiter-terms": accepted ? "" : "Bạn cần đồng ý với Điều khoản sử dụng và Chính sách bảo mật.",
  });
  useEffect(() => {
    const returnTo = new URLSearchParams(window.location.search).get("returnTo");
    setDestination(loginDestination("RECRUITER", returnTo));
    if (returnTo) setLoginHref(`/recruiter/login?returnTo=${encodeURIComponent(loginDestination("RECRUITER", returnTo))}`);
  }, []);

  async function saveContact() {
    await requestApi("/api/auth/me/recruiter-contact", { method: "PUT", privateData: true, body: { fullName: name.trim(), phone: phone.trim() } });
    router.replace(destination);
  }

  async function retryContact() {
    if (pending) return;
    setPending(true); setError("");
    try { await saveContact(); }
    catch (reason) { setError(person1Error(reason)); }
    finally { setPending(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || verified) return;
    setNotice("");
    if (!validation.validate()) return;
    setPending(true);
    try {
      if (registrationId) {
        const account = await verifyRegistration(email.trim(), registrationId, otp);
        setVerified(true);
        if (account.role !== "RECRUITER") { setNotice("Tài khoản được xác minh với vai trò khác. Vui lòng đăng nhập qua đúng cổng."); return; }
        try {
          await saveContact();
        } catch {
          setNotice("Tài khoản đã xác minh, nhưng chưa lưu được tên và số điện thoại. Hãy lưu lại thông tin liên hệ để hoàn tất.");
        }
      } else {
        const result = await requestApi<{ registrationId: string }>("/api/auth/register", { ...publicAuth, method: "POST", body: { email: email.trim(), password, role: "RECRUITER" } });
        setRegistrationId(result.data.registrationId); setPassword(""); setConfirm("");
        validation.reset();
        feedback({ message: "Mã xác minh có hiệu lực 5 phút. Kiểm tra hộp thư email công việc.", tone: "info" });
      }
      setError("");
    } catch (reason) { setError(person1Error(reason)); }
    finally { setPending(false); }
  }

  async function resend() {
    if (pending || !registrationId) return;
    setPending(true); setNotice("");
    try {
      await requestApi("/api/auth/otp/resend", { ...publicAuth, method: "POST", body: { email: email.trim(), registrationId } });
      feedback({ message: "Đã gửi lại mã xác minh. Tối đa 3 lần mỗi giờ.", tone: "info" });
      setError("");
    } catch (reason) { setError(person1Error(reason)); }
    finally { setPending(false); }
  }

  const otpStage = !!registrationId;
  if (verified) return <AuthFrame portal="RECRUITER" title="Tài khoản nhà tuyển dụng đã xác minh" description="Tài khoản của bạn đã sẵn sàng để quản lý hoạt động tuyển dụng.">
    {notice ? <InlineAlert variant="warning">{notice}</InlineAlert> : null}
    {notice ? <button className="auth-submit" type="button" onClick={() => void retryContact()} disabled={pending}>{pending ? "Đang lưu…" : "Lưu lại thông tin liên hệ"}</button> : null}
    <ErrorMessage kind="form">{error ? <>{error}</> : null}</ErrorMessage>
    <Link className="auth-submit" href={destination}>Tiếp tục đến khu vực tuyển dụng →</Link>
  </AuthFrame>;

  return <AuthFrame portal="RECRUITER" title={otpStage ? "Xác minh email nhà tuyển dụng" : "Đăng ký tài khoản nhà tuyển dụng"} description={otpStage ? `Nhập mã OTP 6 số đã gửi đến ${email}.` : "Tạo tài khoản để đăng tin tuyển dụng và tìm kiếm ứng viên phù hợp."}>
    <Form className="auth-form" noValidate onSubmit={submit} onInput={() => setError("")}>
      {!otpStage ? <>
        <div className="auth-field"><label htmlFor="recruiter-name">Họ và tên</label><input id="recruiter-name" autoComplete="name" maxLength={160} value={name} onChange={event => setName(event.target.value)} placeholder="Nhập họ và tên" disabled={pending} {...validation.props("recruiter-name")} /><ErrorMessage kind="field" id="recruiter-name-error">{validation.error("recruiter-name")}</ErrorMessage></div>
        <div className="auth-field"><label htmlFor="recruiter-email">Email công việc</label><input id="recruiter-email" type="email" autoComplete="email" maxLength={320} value={email} onChange={event => setEmail(event.target.value)} placeholder="name@company.com" disabled={pending} {...validation.props("recruiter-email")} /><ErrorMessage kind="field" id="recruiter-email-error">{validation.error("recruiter-email")}</ErrorMessage></div>
        <div className="auth-field"><label htmlFor="recruiter-phone">Số điện thoại</label><input id="recruiter-phone" type="tel" autoComplete="tel" maxLength={32} value={phone} onChange={event => setPhone(event.target.value)} placeholder="Nhập số điện thoại liên hệ" disabled={pending} {...validation.props("recruiter-phone")} /><ErrorMessage kind="field" id="recruiter-phone-error">{validation.error("recruiter-phone")}</ErrorMessage></div>
        <div className="auth-field"><label htmlFor="recruiter-password">Mật khẩu</label><div className="auth-input-wrap"><input id="recruiter-password" type={showPassword ? "text" : "password"} autoComplete="new-password" maxLength={128} value={password} onChange={event => setPassword(event.target.value)} placeholder="Tạo mật khẩu" disabled={pending} {...validation.props("recruiter-password", "recruiter-password-help")} /><PasswordToggle visible={showPassword} disabled={pending} onToggle={() => setShowPassword(value => !value)} /></div><ErrorMessage kind="field" id="recruiter-password-error">{validation.error("recruiter-password")}</ErrorMessage></div>
        <div className="auth-field"><label htmlFor="recruiter-confirm">Xác nhận mật khẩu</label><div className="auth-input-wrap"><input id="recruiter-confirm" type={showPassword ? "text" : "password"} autoComplete="new-password" maxLength={128} value={confirm} onChange={event => setConfirm(event.target.value)} placeholder="Nhập lại mật khẩu" disabled={pending} {...validation.props("recruiter-confirm")} /><PasswordToggle visible={showPassword} disabled={pending} onToggle={() => setShowPassword(value => !value)} /></div><ErrorMessage kind="field" id="recruiter-confirm-error">{validation.error("recruiter-confirm")}</ErrorMessage></div>
        <p id="recruiter-password-help" className="auth-help">Ít nhất 8 ký tự, có chữ và số</p>
        <label className="auth-terms"><MotionCheckbox checked={accepted} disabled={pending} onChange={event => setAccepted(event.target.checked)} id="recruiter-terms" {...validation.props("recruiter-terms")} /><span>Tôi đồng ý với <Link href="/terms">Điều khoản dịch vụ</Link> và <Link href="/privacy">Chính sách bảo mật</Link> của CareerHub.</span></label><ErrorMessage kind="field" id="recruiter-terms-error">{validation.error("recruiter-terms")}</ErrorMessage>
      </> : <>
        <div className="auth-field"><label htmlFor="recruiter-otp">Mã xác minh OTP</label><input className="auth-otp-input" id="recruiter-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus value={otp} onChange={event => setOtp(event.target.value.replace(/\D/g, ""))} placeholder="000000" disabled={pending} {...validation.props("recruiter-otp")} /><ErrorMessage kind="field" id="recruiter-otp-error">{validation.error("recruiter-otp")}</ErrorMessage></div>
        <p className="auth-help">Mã xác minh có hiệu lực 5 phút kể từ khi gửi.</p>
      </>}

      {notice ? <InlineAlert variant="info">{notice}</InlineAlert> : null}
      <ErrorMessage kind="form">{error ? <>{error}</> : null}</ErrorMessage>
      <button className="auth-submit" type="submit" disabled={pending} aria-busy={pending}>{pending ? "Đang xử lý…" : otpStage ? "Xác minh tài khoản" : "Đăng ký"}</button>
      {otpStage ? <button className="auth-resend" type="button" onClick={() => void resend()} disabled={pending}>Gửi lại mã xác minh</button> : null}
    </Form>
    {!otpStage ? <>
      <div className="auth-divider"><span>Hoặc</span></div>
      <GoogleAuthButton href="/auth/google?role=RECRUITER" label="Đăng ký với Google" disabled={pending} onUnavailable={() => setError("Đăng ký Google chưa được cấu hình cho môi trường này.")} />
      <p className="auth-signup">Đã có tài khoản? <Link href={loginHref}>Đăng nhập</Link></p>
    </> : null}
  </AuthFrame>;
}
