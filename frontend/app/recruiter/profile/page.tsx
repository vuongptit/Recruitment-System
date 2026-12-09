"use client";

import Link from "next/link";
import { useEffect, useState, useRef, type FormEvent, type ChangeEvent } from "react";
import {
  User,
  Mail,
  Phone,
  Briefcase,
  FileText,
  Save,
  CheckCircle2,
  AlertCircle,
  Camera,
  Trash2,
  ShieldCheck,
  Loader2,
  ChevronRight,
  Building2,
} from "lucide-react";
import { requestApi } from "@/lib/apiClientCore";
import { AccountSecuritySettings } from "@/components/AccountSecuritySettings";
import { useCurrentAccount } from "@/components/SessionGate";
import { PageHeader, LoadingState } from "@/components/ui";

interface RecruiterProfileData {
  userId: string;
  email: string;
  fullName: string;
  phone: string;
  avatarUrl: string;
  position: string;
  bio: string;
  updatedAt?: string;
}

export default function RecruiterProfilePage() {
  const account = useCurrentAccount();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Profile state
  const [profile, setProfile] = useState<RecruiterProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSuccess, setProfileSuccess] = useState("");
  const [profileError, setProfileError] = useState("");

  // Form fields
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [position, setPosition] = useState("");
  const [bio, setBio] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [avatarInputUrl, setAvatarInputUrl] = useState("");

  useEffect(() => {
    let active = true;
    const fetchProfile = async () => {
      try {
        setLoading(true);
        const res = await requestApi<RecruiterProfileData>("/api/auth/me/recruiter-profile", {
          privateData: true,
        });
        if (!active) return;
        if (res.data) {
          setProfile(res.data);
          setFullName(res.data.fullName || "");
          setPhone(res.data.phone || "");
          setPosition(res.data.position || "");
          setBio(res.data.bio || "");
          setAvatarUrl(res.data.avatarUrl || "");
          setAvatarInputUrl(res.data.avatarUrl || "");
        }
      } catch (err: any) {
        if (!active) return;
        setProfileError(err?.message || "Không thể tải thông tin hồ sơ nhà tuyển dụng");
      } finally {
        if (active) setLoading(false);
      }
    };

    void fetchProfile();
    return () => {
      active = false;
    };
  }, []);

  const handleAvatarFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setProfileError("Vui lòng chọn tệp hình ảnh hợp lệ (PNG, JPG, WEBP)");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setProfileError("Kích thước ảnh tối đa cho phép là 2MB");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setAvatarUrl(result);
      setAvatarInputUrl("");
      setProfileError("");
    };
    reader.onerror = () => {
      setProfileError("Không thể đọc tệp hình ảnh");
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileSuccess("");
    setProfileError("");

    if (!fullName.trim()) {
      setProfileError("Họ và tên không được để trống");
      setSavingProfile(false);
      return;
    }

    try {
      const finalAvatar = avatarUrl || avatarInputUrl;
      const res = await requestApi<RecruiterProfileData>("/api/auth/me/recruiter-profile", {
        method: "PUT",
        privateData: true,
        body: {
          fullName: fullName.trim(),
          phone: phone.trim(),
          position: position.trim(),
          bio: bio.trim(),
          avatarUrl: finalAvatar.trim(),
        },
      });

      if (res.data) {
        setProfile(res.data);
        setProfileSuccess("Cập nhật thông tin cá nhân nhà tuyển dụng thành công!");
        // Dispatch custom event to notify RecruiterShell & WorkspaceShell
        window.dispatchEvent(
          new CustomEvent("recruiter-profile-updated", {
            detail: {
              fullName: res.data.fullName,
              avatarUrl: res.data.avatarUrl,
            },
          })
        );
      }
    } catch (err: any) {
      setProfileError(err?.message || "Có lỗi xảy ra khi cập nhật thông tin");
    } finally {
      setSavingProfile(false);
    }
  };

  const initials = (fullName || account?.email || "NTD")
    .split(/[\s@.]/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

  if (loading) {
    return <LoadingState label="Đang tải thông tin nhà tuyển dụng…" />;
  }

  return (
    <div className="account-profile-container">
      {/* Breadcrumb */}
      <nav className="account-breadcrumb" aria-label="Điều hướng liên kết">
        <Link href="/recruiter/dashboard">Nhà tuyển dụng</Link>
        <ChevronRight size={14} aria-hidden="true" />
        <span aria-current="page">Thông tin cá nhân</span>
      </nav>

      <PageHeader
        eyebrow="NHÀ TUYỂN DỤNG · TÀI KHOẢN"
        title="Thông tin cá nhân & Bảo mật"
        description="Quản lý hồ sơ nhà tuyển dụng, ảnh đại diện, vị trí công tác và cập nhật mật khẩu bảo mật tài khoản."
      />

      <div className="account-profile-layout">
        {/* Profile Card */}
        <div className="account-card">
          <div className="account-card-header">
            <div>
              <h2 className="account-card-title">Hồ sơ cá nhân</h2>
              <p className="account-card-subtitle">
                Thông tin này dùng để hiển thị trên thanh điều hướng, liên hệ với ứng viên và trao đổi tuyển dụng.
              </p>
            </div>
            <span className="badge badge-success">
              <ShieldCheck size={14} style={{ marginRight: 4, display: "inline" }} />
              Nhà tuyển dụng
            </span>
          </div>

          {profileSuccess && (
            <div className="notice notice-success" role="status">
              <CheckCircle2 size={18} />
              <span>{profileSuccess}</span>
            </div>
          )}

          {profileError && (
            <div className="notice notice-danger" role="alert">
              <AlertCircle size={18} />
              <span>{profileError}</span>
            </div>
          )}

          <form onSubmit={handleSaveProfile} className="account-profile-form">
            {/* Avatar Section */}
            <div className="account-avatar-picker-section">
              <div className="account-avatar-display">
                {avatarUrl ? (
                  <img src={avatarUrl} alt="Avatar" className="account-profile-avatar-img" />
                ) : (
                  <div className="account-profile-avatar-initials">{initials}</div>
                )}
              </div>
              <div className="account-avatar-controls">
                <div className="account-avatar-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Camera size={16} />
                    Tải ảnh từ máy
                  </button>
                  {avatarUrl && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm text-danger"
                      onClick={() => {
                        setAvatarUrl("");
                        setAvatarInputUrl("");
                      }}
                    >
                      <Trash2 size={16} />
                      Xóa ảnh
                    </button>
                  )}
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden-file-input"
                  style={{ display: "none" }}
                  onChange={handleAvatarFile}
                />
                <div className="account-avatar-url-input">
                  <span className="text-muted text-xs">Hoặc dán URL ảnh đại diện:</span>
                  <input
                    type="url"
                    className="input input-sm"
                    placeholder="https://example.com/avatar.jpg"
                    value={avatarInputUrl}
                    onChange={(e) => {
                      setAvatarInputUrl(e.target.value);
                      if (e.target.value.trim()) {
                        setAvatarUrl(e.target.value.trim());
                      }
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Form Fields */}
            <div className="account-form-grid">
              <div className="field">
                <label htmlFor="recruiter-full-name">
                  <User size={15} /> Họ và tên <span className="text-danger">*</span>
                </label>
                <input
                  id="recruiter-full-name"
                  type="text"
                  className="input"
                  required
                  placeholder="Ví dụ: Nguyễn Minh Anh"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="recruiter-email">
                  <Mail size={15} /> Email tài khoản
                </label>
                <input
                  id="recruiter-email"
                  type="email"
                  className="input disabled-input"
                  readOnly
                  disabled
                  value={profile?.email || account?.email || ""}
                  title="Email đăng nhập cố định của tài khoản"
                />
                <span className="field-hint">Email đăng nhập duy nhất được liên kết với hồ sơ tuyển dụng.</span>
              </div>

              <div className="field">
                <label htmlFor="recruiter-phone">
                  <Phone size={15} /> Số điện thoại liên hệ
                </label>
                <input
                  id="recruiter-phone"
                  type="tel"
                  className="input"
                  placeholder="Ví dụ: 0912345678"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="recruiter-position">
                  <Briefcase size={15} /> Chức vụ / Vị trí công tác
                </label>
                <input
                  id="recruiter-position"
                  type="text"
                  className="input"
                  placeholder="Ví dụ: Trưởng phòng Nhân sự / HR Manager"
                  value={position}
                  onChange={(e) => setPosition(e.target.value)}
                />
              </div>

              <div className="field full-width">
                <label htmlFor="recruiter-bio">
                  <FileText size={15} /> Giới thiệu / Ghi chú
                </label>
                <textarea
                  id="recruiter-bio"
                  className="textarea"
                  rows={3}
                  placeholder="Giới thiệu đôi nét về bản thân hoặc phương châm làm việc với ứng viên..."
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                />
              </div>
            </div>

            <div className="account-form-actions">
              <button type="submit" className="btn btn-primary" disabled={savingProfile}>
                {savingProfile ? (
                  <>
                    <Loader2 size={16} className="spinner" />
                    Đang lưu…
                  </>
                ) : (
                  <>
                    <Save size={16} />
                    Lưu thông tin cá nhân
                  </>
                )}
              </button>
            </div>
          </form>
        </div>

        {account?.role === "RECRUITER" && <AccountSecuritySettings key={account.id} accountId={account.id} role="RECRUITER" />}
      </div>
    </div>
  );
}
