"use client";
import { SkeletonTransition } from "./SkeletonTransition";
import { DataRegion } from "@/components/DataRegion";

import { SegmentedTabs } from "@/components/SegmentedTabs";

import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { useEffect, useState, useMemo } from "react";
import { MessageSquare, Check, CheckCheck, RotateCw, ArrowUpRight, Clock, Inbox, Briefcase } from "lucide-react";
import { useCurrentAccount } from "@/components/SessionGate";
import { useNotifications } from "@/components/NotificationProvider";
import { LoadingState, ErrorState, EmptyState } from "@/components/ui";
import { notificationDestination } from "@/lib/notificationState";
import { notificationPresentation } from "@/lib/notificationPresentation";
import { applicationStatusLabel } from "@/lib/recruitmentLabels";
import { portalSection, type AccountRole } from "@/lib/portalRoutes";
import { requestApi } from "@/lib/apiClientCore";
import { conversationIdentity, type ChatIdentityView } from "@/lib/chatIdentity";
import type { ChatConversation } from "@/lib/chatApi";
import { NotificationTypeIcon } from "./NotificationTypeIcon";
import { DemoNotificationButton } from "./DemoNotificationButton";
import { getNotificationConfig } from "@/lib/notificationConfig";

import { notificationRelativeTime } from "@/lib/notificationTime";

type FilterTab = "all" | "unread" | "messages" | "recruitment";

function formatInterviewSchedule(startStr?: unknown, endStr?: unknown): string | null {
  if (typeof startStr !== "string" || !startStr) return null;
  try {
    const start = new Date(startStr);
    if (isNaN(start.getTime())) return null;
    const days = ["Chủ Nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
    const dayOfWeek = days[start.getDay()];
    const dateFormatted = `${dayOfWeek}, ngày ${start.getDate().toString().padStart(2, "0")}/${(start.getMonth() + 1).toString().padStart(2, "0")}/${start.getFullYear()}`;
    const startTime = start.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false });

    if (typeof endStr === "string" && endStr) {
      const end = new Date(endStr);
      if (!isNaN(end.getTime())) {
        const endTime = end.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false });
        return `${startTime} - ${endTime} · ${dateFormatted}`;
      }
    }
    return `${startTime} · ${dateFormatted}`;
  } catch {
    return null;
  }
}

function NotificationsList({ accountId, role }: { accountId: string; role: AccountRole }) {
  const {
    notifications,
    loading,
    error,
    marking,
    refresh,
    hasMore,
    loadMore,
    markAsRead,
    markAllAsRead,
    unreadCount,
  } = useNotifications();

  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const [conversations, setConversations] = useState<Map<string, ChatConversation>>(new Map());

  // Load chat conversations to resolve counterpart identity and avatar
  useEffect(() => {
    let active = true;
    void requestApi<ChatConversation[]>("/api/chat/chats", { privateData: true })
      .then((res) => {
        if (!active || !res.data) return;
        const map = new Map<string, ChatConversation>();
        for (const conv of res.data) {
          map.set(conv.id, conv);
        }
        setConversations(map);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [role]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const counts = useMemo(() => {
    const total = notifications.length;
    const unread = notifications.filter((n) => !n.is_read).length;
    const messages = notifications.filter(
      (n) => n.type === "new_message" || n.type.toLowerCase().includes("message")
    ).length;
    const recruitment = notifications.filter(
      (n) =>
        n.type.toLowerCase().includes("application") ||
        n.type.toLowerCase().includes("interview") ||
        (n.type.toLowerCase().includes("offer") || (role === "ADMIN" && /report|approval|company/.test(n.type.toLowerCase())))
    ).length;
    return { total, unread, messages, recruitment };
  }, [notifications, role]);

  const filteredNotifications = useMemo(() => {
    switch (activeTab) {
      case "unread":
        return notifications.filter((n) => !n.is_read);
      case "messages":
        return notifications.filter(
          (n) => n.type === "new_message" || n.type.toLowerCase().includes("message")
        );
      case "recruitment":
        return notifications.filter(
          (n) =>
            n.type.toLowerCase().includes("application") ||
            n.type.toLowerCase().includes("interview") ||
            n.type.toLowerCase().includes("offer") ||
            (role === "ADMIN" && /report|approval|company/.test(n.type.toLowerCase()))
        );
      case "all":
      default:
        return notifications;
    }
  }, [notifications, activeTab, role]);

  return (
    <main className="notifications-wrapper">
      {/* Header section */}
      <div className="notifications-header">
        <div className="notifications-title-area">
          <h1 id="notifications-title" tabIndex={-1}>
            Thông báo
            {counts.unread > 0 && (
              <span className="notifications-badge-pill">
                {counts.unread} chưa đọc
              </span>
            )}
          </h1>
          <p className="notifications-subtitle page-description">
            {role === "ADMIN" ? "Theo dõi cập nhật cần xử lý trong hệ thống." : role === "RECRUITER" ? "Nắm bắt cập nhật tuyển dụng và phản hồi từ ứng viên." : "Theo dõi phản hồi tuyển dụng và cơ hội của bạn."}
          </p>
        </div>

        <div className="notifications-actions">
          <DemoNotificationButton />
          <button
            type="button"
            className="btn btn-secondary btn-notif-action"
            onClick={() => void refresh()}
            disabled={loading}
            title="Làm mới danh sách"
          >
            <RotateCw size={15} className={loading ? "spin" : ""} />
            Làm mới
          </button>
          <button
            type="button"
            className="btn btn-primary btn-notif-action"
            onClick={() => void markAllAsRead()}
            disabled={!unreadCount || loading || marking}
            title="Đánh dấu tất cả thông báo là đã đọc"
          >
            <CheckCheck size={16} />
            {marking ? "Đang xử lý…" : "Đã đọc tất cả"}
          </button>
        </div>
      </div>

      {/* Filter Tabs */}
      <SegmentedTabs className="notifications-filter-bar sliding-tabs-host" role="tablist" aria-label="Lọc thông báo" as="div" activeKey={activeTab}>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "all"}
          className={`notifications-tab ${activeTab === "all" ? "active" : ""}`}
          onClick={() => setActiveTab("all")}
        >
          Tất cả
          <span className="notifications-tab-count">{counts.total}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "unread"}
          className={`notifications-tab ${activeTab === "unread" ? "active" : ""}`}
          onClick={() => setActiveTab("unread")}
        >
          Chưa đọc
          {counts.unread > 0 && (
            <span className="notifications-tab-count">
              {counts.unread}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "messages"}
          className={`notifications-tab ${activeTab === "messages" ? "active" : ""}`}
          onClick={() => setActiveTab("messages")}
        >
          <MessageSquare size={14} />
          Tin nhắn
          {counts.messages > 0 && (
            <span className="notifications-tab-count">{counts.messages}</span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "recruitment"}
          className={`notifications-tab ${activeTab === "recruitment" ? "active" : ""}`}
          onClick={() => setActiveTab("recruitment")}
        >
          <Briefcase size={14} />
          {role === "ADMIN" ? "Kiểm duyệt" : "Tuyển dụng & Hồ sơ"}
          {counts.recruitment > 0 && (
            <span className="notifications-tab-count">{counts.recruitment}</span>
          )}
        </button>
      </SegmentedTabs>

      {/* Main Content List */}
      <SkeletonTransition loading={loading && !notifications.length} skeleton={<LoadingState label="Đang tải thông báo…" />}>
      <DataRegion as="section" loading={loading && notifications.length > 0} className="notifications-list tab-panel-motion" aria-label="Danh sách thông báo">
        {error && <ErrorState variant={notifications.length ? "inline-error" : "error"} message={error} onRetry={() => void refresh()} />}


        {!filteredNotifications.length && !loading && !error && (
          <EmptyState title={activeTab === "unread" ? "Bạn đã đọc hết thông báo" : "Chưa có thông báo trong nhóm này"} description="Thông báo mới sẽ xuất hiện tại đây." />
        )}

        {filteredNotifications.map((notification) => {
          const destination = notificationDestination(notification, role);
          const presentation = notificationPresentation(notification);
          const config = getNotificationConfig(notification.type);
          const timeFormatted = notificationRelativeTime(notification.created_at);

          const isMessageType = notification.type === "new_message" || notification.type.toLowerCase().includes("message");
          const isInterviewType = notification.type.toLowerCase().includes("interview");
          const isApplicationType = notification.type.toLowerCase().includes("application");
          const isOfferType = notification.type.toLowerCase().includes("offer");
          const isVideoCallType = notification.type === "video_call" || notification.type.toLowerCase().includes("video");

          // Extract sender info for message notification
          const convId = typeof notification.metadata?.conversation_id === "string" ? notification.metadata.conversation_id : null;
          const conv = convId ? conversations.get(convId) : undefined;
          const identity: ChatIdentityView | null = conv ? conversationIdentity(conv, accountId) : null;
          const metaSenderName = typeof notification.metadata?.sender_name === "string" ? notification.metadata.sender_name : null;
          const senderName = identity?.name || metaSenderName || (
            presentation.title.startsWith("Tin nhắn mới từ ")
              ? presentation.title.replace("Tin nhắn mới từ ", "")
              : (role === "CANDIDATE" ? "Nhà tuyển dụng" : "Ứng viên")
          );
          const senderRole = identity?.description || (role === "CANDIDATE" ? "Nhà tuyển dụng" : "Ứng viên");
          const senderAvatar = identity?.imageUrl;
          const senderInitial = (senderName || "U").trim().slice(0, 1).toUpperCase();

          // Interview schedule format
          const scheduleFormatted = isInterviewType
            ? formatInterviewSchedule(notification.metadata?.scheduled_start, notification.metadata?.scheduled_end)
            : null;

          // Application status label
          const toStatus = typeof notification.metadata?.to_status === "string" ? notification.metadata.to_status : "";
          const statusLabel = toStatus ? applicationStatusLabel(toStatus) : "";

          // Display title
          const cardTitle = isMessageType
            ? `Tin nhắn mới từ ${senderName}`
            : presentation.title;

          // Action link button text
          const actionText = isMessageType
            ? "Mở cuộc trò chuyện"
            : isInterviewType
            ? "Xem chi tiết lịch phỏng vấn"
            : isOfferType
            ? "Xem thư nhận việc"
            : isVideoCallType
            ? "Tham gia cuộc gọi"
            : "Xem chi tiết";

          const targetUrl = destination || (isMessageType && convId ? `${portalSection(role, "messages")}?chat=${convId}` : null);

          return (
            <article
              key={notification.id}
              className={`notification-card ${!notification.is_read ? "unread" : ""}`}
            >
              <NotificationTypeIcon type={notification.type} className="notification-icon-box" />

              <div className="notification-content">
                <div className="notification-meta-row">
                  <span className="notification-category-tag" style={{ background: config.bgColor, color: config.textColor }}>{config.badgeLabel}</span>
                  <span className="notification-time">
                    <Clock size={12} />
                    {timeFormatted}
                  </span>
                  {!notification.is_read && (
                    <span className="notification-unread-dot" title="Chưa đọc" aria-label="Chưa đọc" />
                  )}
                </div>

                <h3>{cardTitle}</h3>

                <p className="notification-body">{presentation.body}</p>
                {scheduleFormatted && <p className="notification-inline-detail">{scheduleFormatted}</p>}
                {statusLabel && statusLabel !== "Chưa rõ trạng thái" && <span className="notification-inline-detail">{statusLabel}</span>}

                <div className="notification-footer-actions notification-row-actions">
                  {targetUrl && <Link href={targetUrl} className="btn-notif-action notification-detail-link" aria-label={`${actionText}: ${cardTitle}`} onClick={() => { if (!notification.is_read) void markAsRead(notification.id); }}>Xem chi tiết <ArrowUpRight size={14} aria-hidden="true" /></Link>}
                  {!notification.is_read && (
                    <button
                      type="button"
                      className="btn-notif-action btn-notif-ghost notification-mark-read"
                      disabled={marking}
                      onClick={() => void markAsRead(notification.id)}
                      title="Đánh dấu đã đọc"
                    >
                      <Check size={14} />
                      Đánh dấu đã đọc
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        })}

        {hasMore && (
          <div style={{ textAlign: "center", paddingTop: 12 }}>
            <button
              type="button"
              className="btn btn-secondary btn-notif-action"
              disabled={loading}
              onClick={() => void loadMore()}
            >
              {loading ? "Đang tải thêm…" : "Tải thêm thông báo cũ hơn"}
            </button>
          </div>
        )}
      </DataRegion></SkeletonTransition>
    </main>
  );
}

export default function NotificationsScreen() {
  const account = useCurrentAccount();
  return account ? <NotificationsList accountId={account.id} role={account.role} /> : <main className="notifications-wrapper"><LoadingState /></main>;
}
