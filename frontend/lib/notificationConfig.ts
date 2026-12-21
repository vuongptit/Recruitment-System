import { Award, Building2, CalendarDays, CircleAlert, FileText, Flag, MessageSquare, Settings, ShieldCheck, Video, type LucideIcon } from "lucide-react";

export interface NotificationConfig {
  icon: LucideIcon;
  bgColor: string;
  textColor: string;
  badgeLabel: string;
}

const configs = {
  report: { icon: Flag, bgColor: "#fff1f2", textColor: "#be123c", badgeLabel: "Báo cáo vi phạm" },
  company: { icon: Building2, bgColor: "#eff6ff", textColor: "#1d4ed8", badgeLabel: "Duyệt công ty" },
  moderation: { icon: ShieldCheck, bgColor: "#f5f3ff", textColor: "#6d28d9", badgeLabel: "Kiểm duyệt" },
  message: { icon: MessageSquare, bgColor: "#ecfdf5", textColor: "#059669", badgeLabel: "Tin nhắn" },
  interview: { icon: CalendarDays, bgColor: "#f5f3ff", textColor: "#7c3aed", badgeLabel: "Lịch phỏng vấn" },
  application: { icon: FileText, bgColor: "#eff6ff", textColor: "#2563eb", badgeLabel: "Ứng tuyển" },
  offer: { icon: Award, bgColor: "#fffbeb", textColor: "#d97706", badgeLabel: "Thư nhận việc" },
  call: { icon: Video, bgColor: "#eef2ff", textColor: "#4f46e5", badgeLabel: "Cuộc gọi video" },
  error: { icon: CircleAlert, bgColor: "#fff1f2", textColor: "#be123c", badgeLabel: "Lỗi hệ thống" },
  system: { icon: Settings, bgColor: "#f1f5f9", textColor: "#475569", badgeLabel: "Hệ thống" },
} satisfies Record<string, NotificationConfig>;

export function getNotificationKind(type: string): keyof typeof configs {
  const value = (type || "").toUpperCase();
  return value.includes("REPORT") ? "report"
    : value.includes("COMPANY") ? "company"
    : value.includes("JOB") && /APPROV|REJECT|MODERAT|PUBLISH/.test(value) ? "moderation"
    : value.includes("MESSAGE") ? "message"
    : value.includes("INTERVIEW") ? "interview"
    : value.includes("APPLICATION") ? "application"
    : value.includes("OFFER") ? "offer"
    : value.includes("VIDEO") || value.includes("CALL") ? "call"
    : value.includes("ERROR") ? "error" : "system";
}

/** The only source of notification icons, colors and badge labels in every view. */
export function getNotificationConfig(type: string): Readonly<NotificationConfig> {
  return configs[getNotificationKind(type)];
}
