import { getNotificationConfig, getNotificationKind } from "@/lib/notificationConfig";

export function NotificationTypeIcon({ type, className, size = 20 }: { type: string; className: string; size?: number }) {
  const config = getNotificationConfig(type);
  const Icon = config.icon;
  return <span className={className} data-notification-kind={getNotificationKind(type)} style={{ background: config.bgColor, color: config.textColor }} aria-hidden="true"><Icon size={size} strokeWidth={1.8} /></span>;
}
