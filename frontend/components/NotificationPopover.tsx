"use client";
import { SegmentedTabs } from "@/components/SegmentedTabs";

import * as Popover from "@radix-ui/react-popover";
import { Bell, CheckCheck, Inbox, ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { notificationDestination } from "@/lib/notificationState";
import { notificationPresentation } from "@/lib/notificationPresentation";
import { notificationRelativeTime } from "@/lib/notificationTime";
import { portalSection } from "@/lib/portalRoutes";
import { useCurrentAccount } from "./SessionGate";
import { useNotifications } from "./NotificationProvider";
import { NavigationLink as Link } from "./NavigationFeedback";
import { NotificationTypeIcon } from "./NotificationTypeIcon";
import { InlineAlert } from "@/components/InlineAlert";


export function NotificationPopover() {
  const account = useCurrentAccount();
  const { notifications, unreadCount, loading, error, marking, refresh, markAsRead, markAllAsRead } = useNotifications();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState("all");
  const [now, setNow] = useState(Date.now());
  useEffect(() => { setOpen(false); setTab("all"); }, [pathname, account?.id]);
  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(interval);
  }, [open]);
  const role = account?.role ?? "CANDIDATE";
  const allHref = portalSection(role, "notifications");
  const items = notifications.filter(item => tab !== "unread" || !item.is_read).slice(0, 6);
  if (pathname === allHref || pathname === `${allHref}/`) return <button type="button" className="notification-bell notification-popover-trigger notification-current-page" aria-current="page" aria-label="Thông báo · Về đầu trang" title="Đang xem thông báo · Về đầu trang" onClick={() => {
    const heading = document.getElementById("notifications-title");
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  }}><Bell size={20} strokeWidth={1.7} aria-hidden="true" />{unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? "99+" : unreadCount}</span>}</button>;
  return <Popover.Root open={open} onOpenChange={next => { setOpen(next); if (next) void refresh(); }}>
    <Popover.Trigger asChild><button type="button" aria-label={unreadCount > 0 ? `Thông báo, ${unreadCount} chưa đọc` : "Thông báo"} title="Thông báo" className="notification-bell notification-popover-trigger">
      <Bell size={20} strokeWidth={1.7} aria-hidden="true" />{unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? "99+" : unreadCount}</span>}
    </button></Popover.Trigger>
    <Popover.Portal><Popover.Content className="notification-popover" align="end" sideOffset={12} collisionPadding={12} aria-label="Thông báo mới">
      <div className="notification-popover-heading"><h2>Thông báo {unreadCount > 0 && <span>{unreadCount} mới</span>}</h2>
        <button type="button" className="notification-popover-read-all" aria-label="Đánh dấu tất cả thông báo đã đọc" title="Đánh dấu tất cả thông báo đã đọc" disabled={!unreadCount || marking || loading} onClick={() => void markAllAsRead()}><CheckCheck size={16} aria-hidden="true" /><span>{marking ? "Đang xử lý…" : "Đánh dấu đã đọc"}</span></button>
      </div>
      <SegmentedTabs className="notification-popover-tabs sliding-tabs-host" role="tablist" aria-label="Lọc thông báo nhanh" as="div" activeKey={tab}>

        {[{ value: "all", label: "Tất cả" }, { value: "unread", label: "Chưa đọc" }].map(item => <button type="button" key={item.value} role="tab" aria-selected={tab === item.value} tabIndex={tab === item.value ? 0 : -1} onClick={() => setTab(item.value)} onKeyDown={event => { if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) { event.preventDefault(); const next = event.key === "Home" ? "all" : event.key === "End" ? "unread" : item.value === "all" ? "unread" : "all"; setTab(next); const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("button"); buttons?.[next === "all" ? 0 : 1]?.focus(); } }}>{item.label}</button>)}
      </SegmentedTabs>
      <div className="notification-popover-feed tab-panel-motion" aria-busy={loading}>
        {error && <InlineAlert variant="error"><p>{error}</p><button className="btn" type="button" onClick={() => void refresh()}>Thử lại</button></InlineAlert>}
        {loading && !notifications.length && <div className="notification-popover-empty" role="status"><span className="skeleton-line" /><span className="skeleton-line short" /><span className="sr-only">Đang tải thông báo</span></div>}
        {!loading && !error && items.length === 0 && <div className="notification-popover-empty"><Inbox size={26} aria-hidden="true" /><strong>{tab === "unread" ? "Bạn đã đọc hết thông báo" : "Chưa có thông báo"}</strong><p>Các cập nhật mới sẽ xuất hiện tại đây.</p></div>}
        {items.map(item => { const presentation = notificationPresentation(item); return <Link key={item.id} href={notificationDestination(item, role) ?? allHref} className={`notification-popover-item ${!item.is_read ? "is-unread" : ""}`} onClick={() => { if (!item.is_read) void markAsRead(item.id); setOpen(false); }}>
          <NotificationTypeIcon type={presentation.type ?? item.type} className="notification-popover-item-icon" size={17} />
          <span className="notification-popover-item-copy"><strong>{presentation.title}</strong><span>{presentation.body}</span><time dateTime={item.created_at}>{notificationRelativeTime(item.created_at, now)}</time></span>
          {!item.is_read && <span className="notification-popover-dot" aria-label="Chưa đọc" />}
        </Link>; })}
      </div>
      <div className="notification-popover-footer"><Link href={allHref} onClick={() => setOpen(false)}>Xem tất cả thông báo <ArrowRight size={15} aria-hidden="true" /></Link></div>
    </Popover.Content></Popover.Portal>
  </Popover.Root>;
}
