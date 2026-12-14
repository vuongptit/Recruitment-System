"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useCurrentAccount } from "./SessionGate";
import { requestApi, toUserMessage } from "@/lib/apiClientCore";
import { markChatConversationRead, type ChatReadState } from "@/lib/chatApi";
import { chatConnectionId, setChatStreamConnected } from "@/lib/chatStream";
import { mergeNotifications, notificationDestination, type InboxNotification } from "@/lib/notificationState";
import { notificationPresentation } from "@/lib/notificationPresentation";
import { useToast } from "./ToastProvider";
import { useFeedbackToast } from "./FeedbackToastProvider";
import { IncomingVideoCalls } from "./IncomingVideoCalls";
import { signOut } from "@/lib/authSession";
export type Notification = InboxNotification;

interface NotificationContextValue {
  unreadCount: number;
  unreadMessageCount: number;
  unreadNotificationCount: number;
  notifications: Notification[];
  hasMore: boolean;
  loading: boolean;
  error: string;
  marking: boolean;
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  markConversationAsRead: (conversationId: string) => Promise<ChatReadState | undefined>;
}
const NotificationContext = createContext<NotificationContextValue | null>(null);
export function useNotifications() {
  const context = useContext(NotificationContext);
  if (!context) throw new Error("useNotifications must be used within a NotificationProvider");
  return context;
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const notify = useToast();
  const feedback = useFeedbackToast();
  const account = useCurrentAccount();
  const pathname = usePathname();
  const authPage = /^\/(?:login|register|signup|forgot-password|forrgot-password|reset-password|admin\/login|recruiter\/(?:login|register))\/?$/.test(pathname);
  const accountId = authPage ? undefined : account?.id;
  const inboxVisible = useRef(false);
  inboxVisible.current = /^\/(candidate|recruiter|admin)\/notifications$/.test(pathname);
  const [inboxOwner, setInboxOwner] = useState(accountId);
  const identity = useRef(accountId);
  identity.current = accountId;
  const router = useRouter();
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadMessageCount, setUnreadMessageCount] = useState(0);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const notificationsRef = useRef(notifications);
  notificationsRef.current = notifications;
  const notificationRevision = useRef(0);
  const notificationUpdates = useRef(new Map<string, { revision: number; notification: Notification }>());
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [marking, setMarking] = useState(false);
  const loadLock = useRef(false);
  const mutationLock = useRef(false);
  const countRevision = useRef(0);
 const readRequests = useRef(new Map<string, Promise<ChatReadState | undefined>>());
  const isCurrent = useCallback(() => !!accountId && identity.current === accountId, [accountId]);

  // GET snapshots may finish after a live update or successful read action.
  // Overlay only updates observed after that GET started, without changing its cursor.
  const recordUpdates = useCallback((updates: Notification[]) => {
    for (const notification of updates) {
      notificationUpdates.current.set(notification.id, { revision: ++notificationRevision.current, notification });
    }
    notificationsRef.current = mergeNotifications(notificationsRef.current, updates);
    setNotifications(notificationsRef.current);
  }, []);

  const fetchUnreadCount = useCallback(async () => {
    if (!isCurrent()) return;
    const revision = ++countRevision.current;
    try {
      const [inboxResult, chatResult] = await Promise.allSettled([requestApi<{
        unread_count: number;
        unread_message_count?: number;
        unread_notification_count?: number;
      }>("/api/notifications/unread-count", { privateData: true }),
        requestApi<{unread_count:number}>("/api/chat/unread-count",{privateData:true})]);
      if (isCurrent() && revision === countRevision.current) {
        if (chatResult.status === "fulfilled") setUnreadMessageCount(chatResult.value.data.unread_count);
        if (inboxResult.status !== "fulfilled") return;
        const response=inboxResult.value;
        const total = response.data.unread_count ?? 0;
        const notifs = total;
        setUnreadCount(total);
        setUnreadNotificationCount(notifs);
      }
    } catch { /* Inbox read failures are shown by refresh; keep the last known count. */ }
  }, [isCurrent]);

  const refresh = useCallback(async () => {
    if (!isCurrent() || loadLock.current) return;
    loadLock.current = true; setLoading(true); setError("");
    const startedAt = notificationRevision.current;
    try {
      const response = await requestApi<Notification[]>("/api/notifications", { privateData: true });
      if (!isCurrent()) return;
      const overlay = [...notificationUpdates.current.values()].filter(update => update.revision > startedAt).map(update => update.notification);
      notificationsRef.current = mergeNotifications(response.data ?? [], overlay);
      setNotifications(notificationsRef.current);
      setNextCursor(response.meta?.nextCursor ?? null);
      await fetchUnreadCount();
    } catch (failure) { if (isCurrent()) setError(toUserMessage(failure)); }
    finally { if (isCurrent()) { loadLock.current = false; setLoading(false); } }
  }, [isCurrent, fetchUnreadCount]);

  async function loadMore() {
    if (!isCurrent() || loadLock.current || !nextCursor) return;
    loadLock.current = true; setLoading(true); setError("");
    const startedAt = notificationRevision.current;
    try {
      const response = await requestApi<Notification[]>("/api/notifications", { privateData: true, query: { cursor: nextCursor } });
      if (isCurrent()) {
        const overlay = [...notificationUpdates.current.values()].filter(update => update.revision > startedAt).map(update => update.notification);
        notificationsRef.current = mergeNotifications(mergeNotifications(notificationsRef.current, response.data ?? []), overlay);
        setNotifications(notificationsRef.current);
        setNextCursor(response.meta?.nextCursor ?? null);
      }
    } catch (failure) { if (isCurrent()) setError(toUserMessage(failure)); }
    finally { if (isCurrent()) { loadLock.current = false; setLoading(false); } }
  }

  async function markAsRead(id: string) {
    if (!isCurrent() || mutationLock.current || notifications.find(notification => notification.id === id)?.is_read) return;
    mutationLock.current = true; setMarking(true); setError("");
    try {
      await requestApi(`/api/notifications/${encodeURIComponent(id)}/read`, { method: "PATCH", privateData: true, maxRetries: 0 });
      if (isCurrent()) {
        const latest = notificationsRef.current.find(notification => notification.id === id);
        if (latest) recordUpdates([{ ...latest, is_read: true }]);
      }
      await fetchUnreadCount();
    } catch (failure) { if (isCurrent()) setError(toUserMessage(failure)); }
    finally { if (isCurrent()) { mutationLock.current = false; setMarking(false); } }
  }

  async function markAllAsRead() {
    if (!isCurrent() || mutationLock.current) return;
    const visibleIds = new Set(notifications.map(notification => notification.id));
    mutationLock.current = true; setMarking(true); setError("");
    try {
      await requestApi("/api/notifications/read-all", { method: "PATCH", privateData: true, maxRetries: 0 });
      if (isCurrent()) {
        const updates = [...visibleIds].flatMap(id => {
          const latest = notificationsRef.current.find(notification => notification.id === id);
          return latest ? [{ ...latest, is_read: true }] : [];
        });
        recordUpdates(updates);
      }
      await fetchUnreadCount();
      if (isCurrent()) feedback({ message: "Đã đánh dấu tất cả thông báo là đã đọc.", tone: "success" });
    } catch (failure) { if (isCurrent()) setError(toUserMessage(failure)); }
    finally { if (isCurrent()) { mutationLock.current = false; setMarking(false); } }
  }

  const markConversationAsRead = useCallback((conversationId: string): Promise<ChatReadState | undefined> => {
    if (!isCurrent() || !conversationId) return Promise.resolve(undefined);
    const requestKey = `${accountId}:${conversationId}`;
    const existing = readRequests.current.get(requestKey);
    if (existing) return existing;
    const pending = (async () => {
      try {
        const response = await markChatConversationRead(conversationId);
        if (!isCurrent()) return;
        const readConversationIds = new Set([conversationId, ...(response.data.legacy_ids ?? [])]);
        recordUpdates(notificationsRef.current.filter(n => !n.is_read && typeof n.metadata?.conversation_id === "string" && readConversationIds.has(n.metadata.conversation_id) && Number(n.metadata?.state_version || 0) <= response.data.state_version).map(n => ({...n,is_read:true})));
        window.dispatchEvent(new CustomEvent("chat_conversation_read", { detail: response.data }));
        await fetchUnreadCount();
        return response.data;
      } catch { /* Keep unread state on failure; focus/reconnect can retry. */ }
      finally { readRequests.current.delete(requestKey); }
    })();
    readRequests.current.set(requestKey, pending);
    return pending;
  }, [accountId, isCurrent, recordUpdates, fetchUnreadCount]);
  useEffect(() => {
    identity.current = accountId;
    notificationUpdates.current.clear(); notificationRevision.current = 0; notificationsRef.current = [];
    setNotifications([]); setUnreadCount(0); setUnreadMessageCount(0); setUnreadNotificationCount(0);
    setNextCursor(null); setError("");
    loadLock.current = false; mutationLock.current = false;
    setMarking(false); setLoading(false);
    setInboxOwner(accountId);
    if (!accountId) {
      return () => { identity.current = undefined; ++countRevision.current; };
    }
    // Defer background unread badge fetches briefly on non-inbox routes so primary
    // page data APIs (bookmarks, applications, jobs) get immediate network priority.
    const delayMs = inboxVisible.current ? 0 : 250;
    const timer = window.setTimeout(() => {
      if (!isCurrent()) return;
      void fetchUnreadCount();
      if (inboxVisible.current) void refresh();
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
      identity.current = undefined;
      ++countRevision.current;
    };
  }, [accountId, fetchUnreadCount, refresh, isCurrent]);

  useEffect(() => {
    if (!accountId) return;
    let source: EventSource | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let connectedBefore = false;
    const connectDelayMs = inboxVisible.current ? 0 : 350;
    const connectTimer = window.setTimeout(() => {
      if (!isCurrent()) return;
      // Authentication cookies belong to the frontend origin, including SSE reconnects.
      source = new EventSource(`/api/notifications/stream?connection_id=${encodeURIComponent(chatConnectionId())}`, { withCredentials: true });
      source.addEventListener("notification", event => {
      if (!isCurrent()) return;
      try {
        const notification = JSON.parse((event as MessageEvent).data) as Notification;
        if (typeof notification.id !== "string" || typeof notification.body !== "string" || ["message", "message_read", "chat_message"].includes(notification.type)) return;
        if (notification.type !== "VIDEO_CALL_OFFLINE" && notification.type !== "VIDEO_CALL_ENDED") {
          const previous = notificationsRef.current.find(item => item.id === notification.id);
          if (!notification.inbox_muted && !notification.is_read && notification.type !== "video_call" && !inboxVisible.current && (!previous || previous.body !== notification.body || previous.title !== notification.title)) {
            const presentation = notificationPresentation(notification);
            notify({ title: presentation.title, description: presentation.body, tone: "info", notificationType: presentation.type ?? notification.type, href: notificationDestination(notification, account?.role ?? "CANDIDATE") ?? `/${(account?.role ?? "CANDIDATE").toLowerCase()}/notifications` });
          }
          if (!notification.inbox_muted) recordUpdates([notification]);
          void fetchUnreadCount();
        }
        const callId = notification.metadata?.call_id;
        const conversationId = notification.metadata?.conversation_id;
        if (notification.type === "video_call" && typeof callId === "string" && typeof conversationId === "string") {
          window.dispatchEvent(new CustomEvent("video_call_invitations_changed"));
        }
        if (notification.type === "VIDEO_CALL_OFFLINE" && typeof callId === "string") {
          window.dispatchEvent(new CustomEvent("video_call_offline", { detail: { callId } }));
        }
        if (notification.type === "VIDEO_CALL_ENDED" && typeof callId === "string") {
          window.dispatchEvent(new CustomEvent("video_call_ended", { detail: { callId } }));
        }
      } catch { /* Ignore malformed stream data; the inbox can always be refreshed. */ }
      });
      source.addEventListener("conversation.read", event => {
      if (!isCurrent()) return;
      try {
        const state = JSON.parse((event as MessageEvent).data) as ChatReadState;
        if (typeof state.conversation_id !== "string" || (!state.user_id && !state.company_id) || typeof state.state_version !== "number") return;
        if (state.user_id === accountId || state.read_side_user_ids?.includes(accountId)) {
          const readConversationIds = new Set([state.conversation_id, ...(state.legacy_ids ?? [])]);
          recordUpdates(notificationsRef.current.filter(n => !n.is_read && typeof n.metadata?.conversation_id === "string" && readConversationIds.has(n.metadata.conversation_id) && Number(n.metadata?.state_version || 0) <= state.state_version).map(n => ({ ...n, is_read: true })));
        }
        window.dispatchEvent(new CustomEvent("chat_conversation_read", { detail: state }));
        void fetchUnreadCount();
      } catch { /* Reconnect reconciles the snapshot. */ }
      });
      source.addEventListener("chat.message", event => {
      if (!isCurrent()) return;
      try {
        const message = JSON.parse((event as MessageEvent).data);
        if (typeof message.message_id !== "string" || typeof message.conversation_id !== "string") return;
        window.dispatchEvent(new CustomEvent("chat_message_received", { detail: { ...message, id: message.message_id } }));
        void fetchUnreadCount();
      } catch { /* Ignore malformed frames. */ }
      });
      source.addEventListener("call.updated", event => {
      if (!isCurrent()) return;
      try {
        const call = JSON.parse((event as MessageEvent).data);
        window.dispatchEvent(new CustomEvent("video_call_updated", {detail: call}));
        if (String(call.status).toLowerCase() === "ended") window.dispatchEvent(new CustomEvent("video_call_ended", {detail: {callId: call.id || call.call_id}}));
      } catch { /* Snapshots repair malformed or missed call updates. */ }
      });
      source.addEventListener("session.revoked", () => {
      if (!isCurrent()) return;
      source?.close(); setChatStreamConnected(false);
      void signOut().finally(() => router.replace(account?.role === "RECRUITER" ? "/recruiter/login" : "/login"));
      });
      source.addEventListener("presence", event => {
      if (!isCurrent()) return;
      try {
        const payload = JSON.parse((event as MessageEvent).data) as { user_id?: string; online?: boolean };
        if (typeof payload.user_id === "string" && typeof payload.online === "boolean") {
          window.dispatchEvent(new CustomEvent("user_presence_changed", { detail: payload }));
        }
      } catch { /* Ignore malformed presence event */ }
      });
      for (const type of ["typing_start", "typing_stop"]) source.addEventListener(type, event => {
      if (!isCurrent()) return;
      try { window.dispatchEvent(new CustomEvent("chat_typing_received", { detail: { ...JSON.parse((event as MessageEvent).data), type } })); } catch { /* Invalid ephemeral event. */ }
      });
      source.addEventListener("error", () => setChatStreamConnected(false));
      source.addEventListener("resync_required", () => {
      if (!isCurrent()) return;
      void fetchUnreadCount();
      if (inboxVisible.current) void refresh();
      window.dispatchEvent(new CustomEvent("sse_reconnected"));
      });
      source.addEventListener("connected", () => {
      setChatStreamConnected(true);
      // Only re-fetch counts/inbox on actual reconnects, not on the initial connect right after mount.
      if (connectedBefore) {
        if (inboxVisible.current) void refresh();
        else void fetchUnreadCount();
      }
      connectedBefore = true;
      window.dispatchEvent(new CustomEvent("sse_reconnected"));
      });
      poll = setInterval(() => { if (document.visibilityState === "visible") void fetchUnreadCount(); }, 30000);
    }, connectDelayMs);
    return () => {
      window.clearTimeout(connectTimer);
      source?.close();
      setChatStreamConnected(false);
      if (poll) clearInterval(poll);
    };
  }, [accountId, account?.role, isCurrent, fetchUnreadCount, refresh, recordUpdates, notify, router]);

  const ownsInbox = !!accountId && inboxOwner === accountId;
  return <NotificationContext.Provider value={{ unreadCount: ownsInbox ? unreadCount : 0, unreadMessageCount: ownsInbox ? unreadMessageCount : 0, unreadNotificationCount: ownsInbox ? unreadNotificationCount : 0, notifications: ownsInbox ? notifications : [], hasMore: ownsInbox && !!nextCursor, loading: ownsInbox ? loading : !!accountId, error: ownsInbox ? error : "", marking: ownsInbox && marking, refresh, loadMore, markAsRead, markAllAsRead, markConversationAsRead }}>
    {children}
    {ownsInbox && accountId && <IncomingVideoCalls key={accountId} accountId={accountId} role={account?.role ?? "CANDIDATE"} />}
  </NotificationContext.Provider>;
}
