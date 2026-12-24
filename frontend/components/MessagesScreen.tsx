"use client";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Form } from "@/components/Form";
import { CurrentConversationCall } from "./CurrentConversationCall";
import { createConversationCall } from "@/lib/videoCallApi";
import { chatStreamConnected } from "@/lib/chatStream";
import { useChatTyping } from "@/lib/useChatTyping";
import { newChatUpload, uploadChatAttachment, type ChatUploadAttempt } from "@/lib/chatAttachment";
import { offerMessageHref, parseOfferLinkMessage, stripOfferLinkTag } from "@/lib/offerMessage";
import { ChatMessageAttachment } from "./ChatMessageAttachment";
import { DataRegion } from "./DataRegion";
import { StateFeedback } from "./StateFeedback";
import { RefreshButton } from "./RefreshButton";
import { SearchInput } from "@/components/SearchInput";

import { portalCall, portalSection, type AccountRole } from "@/lib/portalRoutes";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCurrentAccount } from "@/components/SessionGate";
import { useNotifications } from "@/components/NotificationProvider";
import { ChatSkeleton, MessagesSkeleton } from "./ChatSkeleton";
import { EmptyState, ErrorState } from "@/components/ui";
import { requestApi, toUserMessage } from "@/lib/apiClientCore";
import {
  listChatMessages,
  chatMessageCursor,
  mergeChatReadStates,
  mergeChatConversationSnapshot,
  type ChatReadState,
  mergeConversationMessages,
  parseCallMessage,
  sendChatMessage,
  type ChatConversation,
  type ChatAttachment,
  type ChatMessage,
} from "@/lib/chatApi";
import { conversationIdentity } from "@/lib/chatIdentity";
import { MessageReadReceipts } from "./MessageReadReceipts";
import { ChatIdentityAvatar } from "./ChatIdentityAvatar";
import { NavigationLink as Link } from "./NavigationFeedback";
import { Video, Check, AlertCircle, RotateCw, SendHorizontal, ArrowLeft, Circle, Smile, MessageSquareText, LoaderCircle, UserRound, Building2, Paperclip } from "lucide-react";
import { InlineAlert } from "@/components/InlineAlert";
import { buildChatThread, chatClock, chatDayLabel } from "@/lib/chatThread";

function formatChatTime(dateStr: string): string {
  try {
    const date = new Date(dateStr);
    const now = new Date();
    const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays === 0 && now.getDate() === date.getDate()) {
      return date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
    }
    if (diffDays <= 1) return "Hôm qua";
    if (diffDays < 7) {
      const days = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
      return days[date.getDay()];
    }
    return date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
  } catch {
    return "";
  }
}

function formatFullTime(dateStr: string): string {
  try {
    return new Date(dateStr).toLocaleString("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "2-digit",
    });
  } catch {
    return dateStr;
  }
}

function ChatInterface({ accountId, role }: { accountId: string; role: AccountRole }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const selectedId = searchParams.get("chat");
  const { markConversationAsRead } = useNotifications();

  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const thread = useMemo(() => buildChatThread(messages.filter(message => !parseCallMessage(message.content))), [messages]);
  const [inputText, setInputText] = useState("");
  const [conversationQuery, setConversationQuery] = useState("");
  const [composerTools, setComposerTools] = useState<"emoji" | "replies" | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [readStates, setReadStates] = useState<Record<string, ChatReadState[]>>({});
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [connected, setConnected] = useState(chatStreamConnected);
  const typing = useChatTyping(selectedId, accountId, inputText);
  const [upload, setUpload] = useState<ChatUploadAttempt | null>(null);
  const [uploadStep, setUploadStep] = useState("");
  const [uploading, setUploading] = useState(false);
  const uploadController = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => { setUpload(null); setUploadStep(""); setUploading(false); return () => uploadController.current?.abort(); }, [selectedId]);
  async function prepareAttachment(attempt: ChatUploadAttempt) {
    uploadController.current?.abort();
    const controller = new AbortController(); uploadController.current = controller;
    setUploading(true); setActionError("");
    try { await uploadChatAttachment(attempt, controller.signal, setUploadStep); if (!controller.signal.aborted) { setUpload({ ...attempt }); setUploadStep("Tệp sẵn sàng gửi"); } }
    catch (reason) { if (!controller.signal.aborted) { setActionError(toUserMessage(reason)); setUploadStep("Tải tệp chưa hoàn tất"); } }
    finally { if (!controller.signal.aborted) setUploading(false); }
  }
  const [startingCall, setStartingCall] = useState(false);
  const [listError, setListError] = useState("");
  const [messageError, setMessageError] = useState("");
  const [actionError, setActionError] = useState("");
  const [revision, setRevision] = useState(0);

  const [onlineUsers, setOnlineUsers] = useState<Record<string, boolean>>({});

  const listRequestSequence = useRef(0);
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;

  const mounted = useRef(true);
  const loadLock = useRef(false);
  const sendLock = useRef(false);
  const callLock = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pinnedToBottom = useRef(true);
  const inputRef = useRef<HTMLInputElement>(null);
  const initialHistory = useRef(true);
  const historyReady = useRef(false);
  const messagesRef = useRef(messages); messagesRef.current=messages;
  const requestedReadTarget = useRef(new Map<string,string>());
  const readVisibleRef = useRef<() => void>(() => {});
  const historySentinel = useRef<HTMLDivElement>(null);
  const historyAnchor = useRef<{conversationId:string; height:number; top:number} | null>(null);
  const historyBottomPending = useRef<string | null>(null);
  const nextHistoryCursor = useRef<string | null>(null);
  const receiveMessageRef = useRef<(message: ChatMessage) => void>(() => {});
  const readVisible = useCallback(() => {
    const id = selectedRef.current;
    if (!id || !historyReady.current || document.visibilityState !== "visible" || !document.hasFocus()) return;
    const latest = [...messagesRef.current].reverse().find(message => message.conversation_id===id && message.status!=="sending" && message.status!=="failed");
    const target=latest?.id ?? "empty";
    if (requestedReadTarget.current.get(id)===target) return;
    requestedReadTarget.current.set(id,target);
    void markConversationAsRead(id).then(state=>{
      if (!state && requestedReadTarget.current.get(id)===target) requestedReadTarget.current.delete(id);
      if (state && selectedRef.current===id) {
        const persisted = messagesRef.current.filter(message=>message.conversation_id===id && message.status!=="sending" && message.status!=="failed");
        const readIndex=persisted.findIndex(message=>message.id===state.last_message_id);
        if (readIndex>=0 && readIndex<persisted.length-1) {requestedReadTarget.current.delete(id);requestAnimationFrame(()=>readVisibleRef.current());}
      }
    });
  }, [markConversationAsRead]);
  readVisibleRef.current=readVisible;
  const mergeReadSnapshot = useCallback((id: string, states: ChatReadState[]) => {
    setReadStates(current => ({ ...current, [id]: mergeChatReadStates(current[id] ?? [], states) }));
  }, []);
  useEffect(() => {
    const onRead = (event: Event) => {
      const state = (event as CustomEvent<ChatReadState>).detail;
      if (!state?.conversation_id || (!state.user_id && !state.company_id)) return;
      mergeReadSnapshot(state.conversation_id, [state]);
      setConversations(current => current.map(c => c.id === state.conversation_id && (state.company_id ?? state.user_id) === (c.company_id && c.candidate_id !== accountId ? c.company_id : accountId) && (c.state_version ?? 0) <= state.state_version ? {...c, read_last: true, unread_count: 0, state_version: state.state_version} : c));
    };
    const onMessage = (event: Event) => receiveMessageRef.current((event as CustomEvent<ChatMessage>).detail);
    window.addEventListener("chat_conversation_read", onRead);
    window.addEventListener("chat_message_received", onMessage);
    window.addEventListener("focus", readVisible);
    document.addEventListener("visibilitychange", readVisible);
    return () => {
      window.removeEventListener("chat_conversation_read", onRead);
      window.removeEventListener("chat_message_received", onMessage);
      window.removeEventListener("focus", readVisible);
      document.removeEventListener("visibilitychange", readVisible);
    };
  }, [accountId, mergeReadSnapshot, readVisible]);

  const scrollToLatest = (behavior: ScrollBehavior = "smooth") => {
    pinnedToBottom.current = true;
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior }));
  };

  const selected = conversations.find((conversation) => conversation.id === selectedId);
  const canVideoCall = selected?.can_video_call ?? Boolean(selected?.company_id);
  const selectedMemberId = selected?.company_id && selected?.candidate_id !== accountId ? selected.company_id : accountId;
  const selectedIdentity = selected ? conversationIdentity(selected, accountId) : null;
  const peerProfileHref = role === "RECRUITER" && selectedIdentity?.kind === "CANDIDATE" && selected?.counterpart?.user_id
    ? `/recruiter/candidates/${encodeURIComponent(selected.counterpart.user_id)}`
    : role === "CANDIDATE" && selectedIdentity?.kind === "COMPANY" && selected?.counterpart?.company_id
      ? `/candidate/companies/${encodeURIComponent(selected.counterpart.company_id)}` : null;
  const peerProfileLabel = role === "RECRUITER" ? "Xem hồ sơ ứng viên" : "Xem hồ sơ công ty";

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Fetch conversation list
  const fetchConversations = useCallback(async () => {
    const requestSequence = ++listRequestSequence.current;
    setLoading(true);
    setListError("");
    try {
      const response = await requestApi<ChatConversation[]>("/api/chat/chats", { privateData: true });
      if (mounted.current && listRequestSequence.current === requestSequence) {
        setConversations(current => (response.data ?? []).map(snapshot => mergeChatConversationSnapshot(current.find(c => c.id === snapshot.id), snapshot)));
 for (const conversation of response.data ?? []) mergeReadSnapshot(conversation.id, conversation.read_states ?? []);
        setListError("");
        setLoading(false);
      }
    } catch (error) {
      if (mounted.current && listRequestSequence.current === requestSequence) setListError(toUserMessage(error));
    } finally {
      if (mounted.current && listRequestSequence.current === requestSequence) setLoading(false);
    }
  }, [mergeReadSnapshot]);

  useEffect(() => {
    void fetchConversations();
  }, [fetchConversations]);


  const presenceIdsKey = conversations.map(conversation => conversation.id).sort().join(",");
  useEffect(() => {
    const ids = presenceIdsKey.split(",").filter(Boolean);
    if (!ids.length) return;
    let active = true;
    let pending = false;
    const checkOnline = async () => {
      if (pending) return;
      pending = true;
      try {
        const batches: string[][] = [];
        for (let offset=0;offset<ids.length;offset+=100) batches.push(ids.slice(offset,offset+100));
        const results = await Promise.all(batches.map(batch => requestApi<{statuses:Record<string,boolean>}>("/api/chat/presence", {privateData:true,maxRetries:0,query:{conversation_ids:batch.join(",")}})));
        if (active) setOnlineUsers(Object.assign({}, ...results.map(result=>result.data.statuses)));
      } catch { if (active) setOnlineUsers({}); }
      finally { pending = false; }
    };
    const refresh = () => { if (document.visibilityState === "visible") void checkOnline(); };
    void checkOnline();
    const timer = setInterval(refresh,30000);
    window.addEventListener("user_presence_changed", refresh);
    window.addEventListener("sse_reconnected", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false; clearInterval(timer);
      window.removeEventListener("user_presence_changed", refresh);
      window.removeEventListener("sse_reconnected", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [presenceIdsKey]);

  // Reset thread on conversation switch
  useEffect(() => {
    setMessages([]);
    setHasMore(false);
    setActionError("");
    setInputText("");
    initialHistory.current = true;
    historyReady.current = false;
    pinnedToBottom.current = true;
    setLoadingOlder(false); setOlderError("");
    nextHistoryCursor.current = null; historyAnchor.current = null; historyBottomPending.current = null;
  }, [selectedId, markConversationAsRead]);

  // Load message history for selected conversation
  useEffect(() => {
    const controller = new AbortController();
    setMessageError("");
    loadLock.current = false;
    if (!selectedId) {
      setLoadingMessages(false);
      return;
    }
    setLoadingMessages(true);
    const wasAtLatest = !scrollRef.current || scrollRef.current.scrollHeight - scrollRef.current.scrollTop - scrollRef.current.clientHeight <= 48;
    Promise.all([
      listChatMessages(selectedId, undefined, controller.signal),
      requestApi<ChatConversation>(`/api/chat/chats/${encodeURIComponent(selectedId)}`, {privateData:true,signal:controller.signal}),
    ]).then(([response, snapshot]) => {
        if (controller.signal.aborted) return;
        if (snapshot.data.id !== selectedId) {
          router.replace(`${portalSection(role, "messages")}?chat=${encodeURIComponent(snapshot.data.id)}`, { scroll: false });
          void fetchConversations();
          return;
        }
        setConversations(current => current.some(conversation => conversation.id === selectedId)
          ? current.map(conversation => conversation.id === selectedId ? mergeChatConversationSnapshot(conversation, snapshot.data) : conversation)
          : [...current, snapshot.data]);
        mergeReadSnapshot(selectedId, snapshot.data.read_states ?? []);
        setMessageError("");
        setMessages((current) => mergeConversationMessages(selectedId, current, response.data ?? []));
        nextHistoryCursor.current = response.meta?.nextCursor ?? ((response.data ?? []).length === 20 ? chatMessageCursor(response.data[0]) : null);
        setHasMore(!!nextHistoryCursor.current);
        setLoadingMessages(false);
        if (initialHistory.current) {
          initialHistory.current = false;
          historyBottomPending.current = selectedId;
        } else if (wasAtLatest) {
          historyBottomPending.current = selectedId;
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) setMessageError(toUserMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingMessages(false);
          requestAnimationFrame(() => inputRef.current?.focus());
        }
      });
    return () => controller.abort();
  }, [selectedId, revision, mergeReadSnapshot, readVisible]);

  // Refresh identity quietly after returning to the tab; presence polling and
  // read receipts must not keep an old company logo pinned in the open thread.
  useEffect(() => {
    const controller = new AbortController();
    let refreshing = false;
    const refreshIdentity = async () => {
      if (!selectedId || refreshing || document.visibilityState !== "visible") return;
      refreshing = true;
      try {
        const { data } = await requestApi<ChatConversation>(`/api/chat/chats/${encodeURIComponent(selectedId)}`, { privateData: true, signal: controller.signal });
        if (!controller.signal.aborted) {
          setConversations(current => current.map(conversation => conversation.id === selectedId ? mergeChatConversationSnapshot(conversation, data) : conversation));
          mergeReadSnapshot(selectedId, data.read_states ?? []);
        }
      } catch { /* Keep the last authorized identity on a background failure. */ }
      finally { refreshing = false; }
    };
    window.addEventListener("focus", refreshIdentity);
    return () => { controller.abort(); window.removeEventListener("focus", refreshIdentity); };
  }, [selectedId, mergeReadSnapshot]);

  // Older pages retain the thread and its scroll anchor.
  const loadOlder = useCallback(async () => {
    if (!selectedId || loadingMessages || !historyReady.current || !hasMore || loadLock.current || !nextHistoryCursor.current) return;
    const conversationId = selectedId;
    loadLock.current = true; setLoadingOlder(true); setOlderError("");
    try {
      const response = await listChatMessages(conversationId, nextHistoryCursor.current);
      if (!mounted.current || selectedRef.current !== conversationId) return;
      const container = scrollRef.current;
      if (container) historyAnchor.current = {conversationId,height:container.scrollHeight,top:container.scrollTop};
      setMessages(current => mergeConversationMessages(conversationId, response.data ?? [], current));
      nextHistoryCursor.current = response.meta?.nextCursor ?? ((response.data ?? []).length === 20 ? chatMessageCursor(response.data[0]) : null);
      setHasMore(!!nextHistoryCursor.current);
    } catch (error) {
      if (mounted.current && selectedRef.current === conversationId) setOlderError(toUserMessage(error));
    } finally {
      if (mounted.current && selectedRef.current === conversationId) { loadLock.current = false; setLoadingOlder(false); }
    }
  }, [selectedId, loadingMessages, hasMore]);
  useLayoutEffect(() => {
    const anchor=historyAnchor.current,container=scrollRef.current;
    if (anchor && container && anchor.conversationId===selectedRef.current) {
      container.scrollTop=anchor.top+container.scrollHeight-anchor.height; historyAnchor.current=null;
    }
    // Measure committed message DOM, including the reserved media frames.
    if (container && historyBottomPending.current === selectedRef.current && selectedRef.current) {
      historyBottomPending.current = null;
      pinnedToBottom.current = true;
      container.scrollTop = container.scrollHeight;
      historyReady.current = true;
      requestAnimationFrame(readVisible);
    }
  }, [messages, readVisible]);
  useEffect(() => {
    const target=historySentinel.current,root=scrollRef.current;
    if (!target || !root || !hasMore || loadingOlder || olderError || loadingMessages) return;
    const observer=new IntersectionObserver(entries => {if(entries.some(entry=>entry.isIntersecting)) void loadOlder();}, {root,rootMargin:"64px 0px 0px",threshold:0});
    observer.observe(target);return()=>observer.disconnect();
  }, [selectedId,hasMore,loadingOlder,olderError,loadingMessages,loadOlder]);

  receiveMessageRef.current = message => {
    if (!message || typeof message.content!=="string") return;
    const currentId=selectedRef.current,container=scrollRef.current;
    const atLatest=!!container && container.scrollHeight-container.scrollTop-container.clientHeight<=48;
    if (currentId===message.conversation_id) {
      setMessages(current=>mergeConversationMessages(currentId,current,[{...message,status:"sent"}]));
      if (atLatest) {scrollToLatest("auto");if (document.visibilityState==="visible" && document.hasFocus()) requestAnimationFrame(readVisible);}
    }
    if (typeof message.state_version === "number" && message.id && !message.id.startsWith("opt-") && message.sender_id && !parseCallMessage(message.content)) {
      const conversation = conversationsRef.current.find(c => c.id === message.conversation_id);
      const isCompanySender = Boolean(conversation?.company_id && message.sender_id !== conversation.candidate_id);
      mergeReadSnapshot(message.conversation_id, [{
        conversation_id: message.conversation_id,
        ...(isCompanySender ? { company_id: conversation!.company_id } : { user_id: message.sender_id }),
        read_last: true,
        last_message_id: message.id,
        state_version: message.state_version,
        read_at: message.created_at,
      }]);
    }
    setConversations(current=>current.map(c=>c.id===message.conversation_id ? {
      ...c,
      ...(Date.parse(message.created_at)>=Date.parse(c.updated_at) ? {updated_at:message.created_at,last_message_content:stripOfferLinkTag(message.content) || (message.attachment ? "Đã gửi tệp" : "")} : {}),
      ...((message.state_version ?? 0) >= (c.state_version ?? 0) ? {state_version:message.state_version,read_last:(message.sender_id===accountId || (c.company_id && c.candidate_id !== accountId && message.sender_id !== c.candidate_id)) ? true : false,unread_count:(message.sender_id===accountId || (c.company_id && c.candidate_id !== accountId && message.sender_id !== c.candidate_id)) ? 0 : 1} : {}),
    }:c).sort((a,b)=>Date.parse(b.updated_at)-Date.parse(a.updated_at)));
    if (!conversationsRef.current.some(c=>c.id===message.conversation_id)) void fetchConversations();
  };
  useEffect(() => {
    const resync=()=>{requestedReadTarget.current.clear();void fetchConversations();if(selectedRef.current) setRevision(v=>v+1);};
    window.addEventListener("sse_reconnected",resync);return()=>window.removeEventListener("sse_reconnected",resync);
  }, [fetchConversations]);

  useEffect(() => {
    const status = (event: Event) => setConnected(!!(event as CustomEvent<{ connected: boolean }>).detail.connected);
    window.addEventListener("chat_stream_status", status);
    return () => window.removeEventListener("chat_stream_status", status);
  }, []);

  // Reconcile the selected thread across chat and SSE replicas, including a
  // colleague connected to another node. Message IDs keep this idempotent.
  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      listChatMessages(selectedId, undefined, controller.signal)
        .then((response) => {
          if (!controller.signal.aborted) {
            for (const message of response.data ?? []) receiveMessageRef.current(message);
            setMessageError("");
          }
        })
        .catch(() => {});
    }, 15000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [selectedId]);

  // Send message with optimistic update and focus retention
  async function sendMessageContent(contentToSend: string, clientMsgId: string, retry?: ChatMessage, attachment?: ChatAttachment) {
    if (!selectedId || (!contentToSend.trim() && !attachment) || sendLock.current) return;
    sendLock.current = true;
    const conversationId = selectedId;
    const trimmed = contentToSend.trim();

    // 1. Optimistic message placed immediately into UI
    const tempMessage: ChatMessage = {
      id: `opt-${clientMsgId}`,
      conversation_id: conversationId,
      sender_id: accountId,
      content: trimmed,
      attachment,
      client_message_id: clientMsgId,
      created_at: retry?.created_at ?? new Date().toISOString(),
      status: "sending",
    };
    setMessages((current) => mergeConversationMessages(conversationId, current, [tempMessage]));
    scrollToLatest();

    // Keep the draft until the server confirms the send. New input entered
    // while the request is pending must survive the response.
    const sentDraft = inputText.trim() === trimmed ? inputText : null;
    const sentUpload = attachment && upload?.attachment?.file_id === attachment.file_id ? upload : null;
    requestAnimationFrame(() => inputRef.current?.focus());

    setActionError("");
    try {
      const response = await sendChatMessage(conversationId, trimmed, clientMsgId, attachment?.file_id);
      if (!mounted.current || selectedRef.current !== conversationId) return;
      if (sentDraft !== null) setInputText(current => current === sentDraft ? "" : current);
      if (sentUpload) setUpload(current => current === sentUpload ? null : current);

      receiveMessageRef.current({ ...response.data, client_message_id: clientMsgId, status: "sent" });
      scrollToLatest();
      requestAnimationFrame(readVisible);
    } catch (error) {
      if (mounted.current && selectedRef.current === conversationId) {
        // 4. Mark as failed on error
        setMessages((current) =>
          current.map((m) =>
            m.client_message_id === clientMsgId && m.status === "sending"
              ? { ...m, status: "failed", error: toUserMessage(error) }
              : m
          )
        );
      }
    } finally {
      sendLock.current = false;
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }

  function handleSend() {
    if (uploading || (upload && !upload.attachment) || (!inputText.trim() && !upload?.attachment)) return;
    const attachment = upload?.attachment;
    const failed = messagesRef.current.findLast(message => message.conversation_id === selectedId &&
      message.status === "failed" && message.content === inputText.trim() &&
      message.attachment?.file_id === attachment?.file_id);
    return sendMessageContent(inputText, failed?.client_message_id ?? crypto.randomUUID(), failed, attachment);
  }

  function handleRetry(msg: ChatMessage) {
    void sendMessageContent(msg.content, msg.client_message_id ?? crypto.randomUUID(), msg, msg.attachment);
  }

  async function startCall() {
    if (!selectedId || !canVideoCall || callLock.current) return;
    callLock.current = true; setStartingCall(true); setActionError("");
    try {
      const response = await createConversationCall(selectedId);
      router.push(`${portalCall(role, response.data.id || response.data.call_id!)}?chat=${encodeURIComponent(selectedId)}`);
    } catch (error) { if (mounted.current) setActionError(toUserMessage(error)); }
    finally { callLock.current = false; if (mounted.current) setStartingCall(false); }
  }
  return (
    <main style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>

      <div
        className="messages-workspace"
        style={{
          padding: 0,
          overflow: "hidden",
          display: "flex",
          width: "100%",
          height: "100%",
          flex: 1,
          minHeight: 0,
          background: "white",
        }}
      >
        {/* Left column: Conversations list */}
        <section
          className={`messages-list ${selectedId ? "hide-on-mobile" : ""}`}
          data-refresh-scope="local"
          aria-label="Danh sách hội thoại"
          style={{
            flex: "0 0 320px",
            minWidth: 0,
            borderRight: "1px solid var(--line)",
            display: "flex",
            flexDirection: "column",
            background: "white",
          }}
        >
          <div
            style={{
              padding: "16px 18px",
              borderBottom: "none",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              background: "white",
            }}
          >
            <h2 style={{ fontSize: 17, margin: 0, fontWeight: 700 }}>Đoạn chat</h2>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>

              <RefreshButton iconOnly className="chat-list-refresh" loading={loading} onClick={() => void fetchConversations()} aria-label="Làm mới đoạn chat" />
            </div>
          </div>

          <SearchInput className="conversation-search" surface="subtle" aria-label="Tìm kiếm hội thoại" placeholder="Tìm cuộc trò chuyện" value={conversationQuery} onChange={event => setConversationQuery(event.target.value)} type="search" />
          <div className="chat-list-body">
          <DataRegion loading={loading && conversations.length > 0} className="chat-conversation-feed" style={{ flex: 1, overflowY: "auto" }}>

            {loading && !conversations.length && <ChatSkeleton list />}
            {listError && <StateFeedback variant={conversations.length ? "inline-error" : "error"} description={listError} onRetry={() => void fetchConversations()} />}
            {!loading && !listError && !conversations.length && (
              <div style={{ padding: 24 }}>
                <EmptyState
                  title="Chưa có cuộc trò chuyện"
                  description="Mở chi tiết việc làm hoặc hồ sơ ứng tuyển để bắt đầu trao đổi."
                />
              </div>
            )}
            {conversationQuery.trim() && !conversations.some(conversation => `${conversationIdentity(conversation, accountId).name} ${conversation.last_message_content || ""}`.toLocaleLowerCase("vi").includes(conversationQuery.trim().toLocaleLowerCase("vi"))) && <p className="conversation-no-results" role="status">Không tìm thấy hội thoại phù hợp.</p>}
            {conversations.filter(conversation => `${conversationIdentity(conversation, accountId).name} ${conversation.last_message_content || ""}`.toLocaleLowerCase("vi").includes(conversationQuery.trim().toLocaleLowerCase("vi"))).map((conversation) => {
              const identity = conversationIdentity(conversation, accountId);
              const peerIds = conversation.company_id
                ? conversation.candidate_id === accountId ? conversation.active_company_members ?? [] : conversation.candidate_id ? [conversation.candidate_id] : []
                : (conversation.members ?? []).filter(id => id !== accountId);
              const peerOnline = onlineUsers[conversation.id];
              const isSelected = selectedId === conversation.id;
              const isUnread = conversation.read_last === false || Boolean(conversation.unread_count);
              const preview = (conversation.last_message_content ? stripOfferLinkTag(conversation.last_message_content) : "") || identity.description;
              const timeDisplay = formatChatTime(conversation.updated_at);

              return (
                <button
                  key={conversation.id}
                  type="button"
                  className="chat-conversation-item"
                  aria-pressed={isSelected}
                  data-unread={isUnread || undefined}
                  onClick={() =>
                    router.replace(
                      `${portalSection(role, "messages")}?chat=${encodeURIComponent(conversation.id)}`,
                      { scroll: false }
                    )
                  }
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    width: "100%",
                    padding: "14px 16px",
                    border: 0,
                    textAlign: "left",
                    cursor: "pointer",
                    transition: "background 0.15s ease",
                  }}
                >
                  <div style={{ position: "relative" }}>
                    <ChatIdentityAvatar identity={identity} size={46} />
                    {peerOnline && (
                      <span
                        style={{
                          position: "absolute",
                          bottom: 0,
                          right: 0,
                          width: 12,
                          height: 12,
                          borderRadius: "50%",
                          background: "#22c55e",
                          border: "2px solid white",
                        }}
                        title="Đang hoạt động"
                      />
                    )}
                  </div>
                  <div className="chat-identity-copy" style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                      <strong
                        style={{
                          fontSize: 14,
                          fontWeight: isUnread ? 700 : 600,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          maxWidth: 160,
                        }}
                      >
                        {identity.name}
                      </strong>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                        <small style={{ fontSize: 12, color: "#94a3b8", fontWeight: 400 }}>{timeDisplay}</small>
                        {isUnread && (
                          <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--danger)", display: "inline-block" }} title="Tin nhắn mới" />
                        )}
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: 12,
                        color: isSelected ? "var(--primary)" : isUnread ? "var(--text)" : "var(--muted)",
                        fontWeight: isUnread ? 600 : 400,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        display: "block",
                      }}
                    >
                      {preview}
                    </span>
                  </div>
                </button>
              );
            })}
          </DataRegion>
          </div>
        </section>

        {/* Right column: Active Chat Thread */}
        <section
          className={`messages-thread ${!selectedId ? "hide-on-mobile" : ""}`}
          aria-label="Nội dung cuộc trò chuyện"
          style={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            background: "white",
          }}
        >
          {selectedId ? (
            <>
              {/* Thread Header */}
              <div
                className="chat-thread-header"

              >
                <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                  <button
                    className="btn show-on-mobile"
                    type="button"
                    onClick={() => router.replace(portalSection(role, "messages"), { scroll: false })}
                    style={{ padding: "6px 8px", marginRight: -4 }}
                    aria-label="Quay lại"
                  >
                    <ArrowLeft size={18} />
                  </button>
                  {selectedIdentity && <ChatIdentityAvatar identity={selectedIdentity} size={42} />}
                  <div style={{ minWidth: 0 }}>
                    <h2
                      style={{
                        margin: 0,
                        fontSize: 16,
                        fontWeight: 700,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {selectedIdentity?.name || "Cuộc trò chuyện"}
                    </h2>
                    {(() => {
                      const peerIds = selected?.company_id
                        ? selected.candidate_id === accountId ? selected.active_company_members ?? [] : selected.candidate_id ? [selected.candidate_id] : []
                        : (selected?.members ?? []).filter(id => id !== accountId);
                      const isOnline = selectedId ? onlineUsers[selectedId] : undefined;
                      return (
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <Circle size={8} fill={isOnline ? "#22c55e" : "#94a3b8"} color="transparent" />
                          <small style={{ color: "var(--muted)", fontSize: 12 }}>
                            {isOnline === undefined ? "Chưa xác định trạng thái" : isOnline ? "Đang hoạt động" : "Không trực tuyến"}
                          </small>
                        </div>
                      );
                    })()}
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {peerProfileHref && <Link className="chat-header-profile-link" href={peerProfileHref} aria-label={peerProfileLabel} title={peerProfileLabel}>
                    {role === "RECRUITER" ? <UserRound size={16} /> : <Building2 size={16} />}<span>{peerProfileLabel}</span>
                  </Link>}
                  {canVideoCall && <button
                    className="btn chat-video-button"
                    type="button"
                    aria-label={startingCall ? "Đang gọi video" : "Gọi video"}
                    title="Gọi video"
                    onClick={() => void startCall()}
                    disabled={!selected || startingCall}
                    style={{
                      borderRadius: 20,
                      padding: "8px 16px",
                      fontSize: 13,
                      gap: 6,
                    }}
                  >
                    <Video size={16} />
                    <span>{startingCall ? "Đang gọi..." : "Gọi video"}</span>
                  </button>}
                </div>
              </div>

              {canVideoCall && selectedId && <CurrentConversationCall key={selectedId} conversationId={selectedId} role={role} />}
              {/* Message scroll container */}
              <div
                className="chat-message-stream" aria-busy={loadingMessages}
                onScroll={() => { const node=scrollRef.current; if (!node || !historyReady.current) return; pinnedToBottom.current=node.scrollHeight-node.scrollTop-node.clientHeight<=48; if (node.scrollTop<=64 && !olderError) void loadOlder(); if (pinnedToBottom.current) readVisible(); }} data-refreshing={loadingMessages && messages.length > 0 || undefined}
                ref={scrollRef}

                aria-label="Tin nhắn trong hội thoại"
              >
                <div ref={historySentinel} className="chat-history-sentinel" aria-hidden="true" />
                {loadingOlder && <div className="chat-history-loader" role="status" aria-label="Đang tải tin nhắn cũ"><LoaderCircle size={16} /></div>}
                {olderError && <InlineAlert variant="error">{olderError}<button type="button" onClick={() => void loadOlder()}>Thử lại</button></InlineAlert>}
                {loadingMessages && !messages.length && <ChatSkeleton />}
                {messageError && (
                  <ErrorState
                    message={messageError}
                    onRetry={() => setRevision((v) => v + 1)}
                  />
                )}
                {!loadingMessages && !messageError && !messages.length && (
                  <div style={{ margin: "auto", textAlign: "center" }}>
                    <EmptyState
                      title="Chưa có tin nhắn nào"
                      description="Hãy gửi lời chào đầu tiên để bắt đầu cuộc trò chuyện!"
                    />
                  </div>
                )}

                {(() => {
                  const peerReadStates = (readStates[selectedId ?? ""] ?? []).filter(state => (state.company_id ?? state.user_id) !== selectedMemberId);
                  const messagePositions = new Map(messages.map((message, index) => [message.id, index]));
                  const lastPeerReadIndex = Math.max(-1, ...peerReadStates.map(state => messagePositions.get(state.last_message_id ?? "") ?? -1));
                  const lastUnreadSentMessage = messages.findLast((message, index) =>
                    index > lastPeerReadIndex && (message.sender_id === accountId || (selected?.company_id && selected.candidate_id !== accountId && message.sender_id !== selected.candidate_id)) &&
                    message.status !== "sending" && message.status !== "failed" && !parseCallMessage(message.content)
                  );
                  return thread.map(({ message, position, startsGroup, endsGroup, dateDivider }) => {
                    const isMe = message.sender_id === accountId || Boolean(selected?.company_id && selected.candidate_id !== accountId && message.sender_id !== selected.candidate_id);
                    const divider = dateDivider && <time className="chat-date-divider" dateTime={message.created_at}>{chatDayLabel(message.created_at)}</time>;

                  // 2. Render standard Chat Bubble
                  const isFailed = message.status === "failed";
                  const isSending = message.status === "sending";
                  const parsedOffer = parseOfferLinkMessage(message.content);
                  const readers = peerReadStates.filter(state => state.last_message_id === message.id);
                  const showSent = isMe && message.id === lastUnreadSentMessage?.id && !readers.length;

                  return (
                    <Fragment key={message.client_message_id || message.id}>
                    {divider}
                    <article
                      className="chat-message" data-message-id={message.id} data-outgoing={isMe}
                      data-cluster={position} data-group-start={startsGroup}
                      data-message-status={message.status ?? "delivered"}

                    >
                      {!isMe && <span className="chat-message-avatar-slot">{endsGroup && selectedIdentity && <ChatIdentityAvatar identity={selectedIdentity} size={28} />}</span>}
                      {isMe && isFailed && <button type="button" className="chat-retry-button" aria-label="Thử gửi lại tin nhắn" title={message.error || "Thử gửi lại tin nhắn"} onClick={() => handleRetry(message)}><RotateCw size={16} aria-hidden="true" /><span className="sr-only">Thử lại</span></button>}

                      <div
                        className="chat-message-content"
                      >
                        {startsGroup && role === "RECRUITER" && selected?.company_id && message.sender_id !== selected.candidate_id && <span className="chat-message-author">{message.sender_name || (message.sender_id === accountId ? "Bạn" : "Nhân viên công ty")}</span>}
                        <div
                          className="chat-bubble" data-failed={isFailed || undefined} data-sending={isSending || undefined} tabIndex={0}
                          aria-label={`${parsedOffer.text}. ${formatFullTime(message.created_at)}`}

                        >
                          {parsedOffer.text}
                          {parsedOffer.offerLink && (
                            <div style={{ marginTop: 8 }}>
                              <Link
                                className="btn btn-secondary"
                                href={offerMessageHref(role, parsedOffer.offerLink.offerId, parsedOffer.offerLink.applicationId)}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 6,
                                  fontSize: 13,
                                  padding: "6px 12px",
                                  background: isMe ? "rgba(255,255,255,0.95)" : undefined,
                                  color: isMe ? "#0f172a" : undefined,
                                }}
                              >
                                {role === "RECRUITER" ? "Mở & chỉnh sửa thư mời →" : "Xem thư mời nhận việc →"}
                              </Link>
                            </div>
                          )}
                          {message.attachment && <ChatMessageAttachment message={message} />}
                          <time className="chat-message-time" dateTime={message.created_at}>{chatClock(message.created_at)}</time>
                        </div>

                        {readers.length > 0 && <div className="chat-seen-marker"><MessageReadReceipts states={readers} /></div>}
                        {isMe && (isSending || isFailed || showSent) && <div className="chat-message-receipt-row">
                          {isMe && (isSending || isFailed || showSent) && <span className="chat-send-status">
                            {isSending ? <Circle size={12} aria-label="Đang gửi" /> : isFailed ? <span role="status" className="chat-send-error"><AlertCircle size={12} /> Chưa gửi được</span> : <Check size={13} aria-label="Đã gửi" />}
                          </span>}
                        </div>}
                      </div>
                    </article>
                    </Fragment>
                  );
                });
                })()}
              </div>

              <div className="chat-typing" role="status" aria-live="polite">{typing.label}</div>
              {/* Message Input Form */}
              <Form
                className="chat-composer"
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  return handleSend();
                }}

              >
                <input type="file" ref={fileInput} hidden accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp" onChange={event => {
                  const file = event.target.files?.[0]; event.target.value = ""; if (!file) return;
                  try { const attempt = newChatUpload(file); setUpload(attempt); void prepareAttachment(attempt); } catch (reason) { setActionError(toUserMessage(reason)); }
                }} />
                {upload && <div className="chat-upload-draft"><span>{upload.file.name} ? {uploadStep}</span>
                  {!uploading && !upload.attachment && <button type="button" className="btn" onClick={() => void prepareAttachment(upload)}>Thử tải lại</button>}
                  <button type="button" className="btn" onClick={() => { uploadController.current?.abort(); setUpload(null); setUploading(false); setUploadStep(""); }}>Bỏ tệp</button>
                </div>}
                <div className="chat-composer-tools">
                  <button type="button" aria-label="Đính kèm tệp" onClick={() => fileInput.current?.click()}><Paperclip size={18} aria-hidden="true" /><span>Tệp</span></button>

                  <button type="button" aria-label="Chọn emoji" aria-expanded={composerTools === "emoji"} onClick={() => setComposerTools(composerTools === "emoji" ? null : "emoji")}><Smile size={18} /></button>
                  <button type="button" aria-label="Mẫu câu nhanh" aria-expanded={composerTools === "replies"} onClick={() => setComposerTools(composerTools === "replies" ? null : "replies")}><MessageSquareText size={18} /><span>Mẫu câu</span></button>
                </div>
                {composerTools && <div className="chat-composer-options" role="group" aria-label={composerTools === "emoji" ? "Emoji" : "Mẫu câu nhanh"}>
                  {(composerTools === "emoji" ? ["😊", "👍", "🙏", "👋", "🎉"] : ["Cảm ơn bạn đã chia sẻ thông tin.", "Mình có thể trao đổi vào thời gian nào?", "Hẹn gặp bạn ở buổi phỏng vấn!"]).map(text => <button type="button" key={text} onClick={() => { setInputText(value => value + (value ? " " : "") + text); setComposerTools(null); inputRef.current?.focus(); }}>{text}</button>)}
                </div>}

                <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  <input
                    ref={inputRef}
                    id="chat-message"
                    onFocus={readVisible}
                    className="input chat-message-input"
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                    placeholder="Nhập tin nhắn... (Nhấn Enter để gửi)"
                    autoComplete="off"
                  />
                  <ErrorMessage kind="form">{actionError ? <>
                    {actionError}
                  </> : null}</ErrorMessage>
                  <button
                    className="btn btn-primary chat-send-button"
                    type="submit"
                    disabled={uploading || (!!upload && !upload.attachment) || (!inputText.trim() && !upload?.attachment)}
                    style={{
                      borderRadius: "50%",
                      width: 42,
                      height: 42,
                      padding: 0,
                      display: "grid",
                      placeItems: "center",
                      flexShrink: 0,
                    }}
                    title="Gửi tin nhắn"
                    aria-label="Gửi tin nhắn"
                  >
                    <SendHorizontal size={18} />
                  </button>
                </div>
              </Form>
            </>
          ) : (
            <div style={{ margin: "auto", textAlign: "center", padding: 32 }}>
              <EmptyState
                title="Chọn một cuộc trò chuyện"
                description="Chọn một cuộc hội thoại ở danh sách bên trái để bắt đầu nhắn tin và gọi video."
              />
            </div>
          )}
        </section>
        {selectedId && !selectedIdentity && <aside className="chat-context-panel" aria-hidden="true"><span className="skeleton-line" /><span className="skeleton-line short" /></aside>}
        {selectedId && selectedIdentity && <aside className="chat-context-panel" aria-label="Thông tin cuộc trò chuyện">
          <p className="eyebrow">ĐANG TRAO ĐỔI VỚI</p>
          <ChatIdentityAvatar identity={selectedIdentity} size={64} />
          <h2>{selectedIdentity.name}</h2><p>{selectedIdentity.description}</p>
          {peerProfileHref && <Link className="btn btn-secondary" href={peerProfileHref}>{peerProfileLabel}</Link>}
        </aside>}
      </div>
    </main>
  );
}

export default function MessagesScreen() {
  const account = useCurrentAccount();
  if (account?.role === "CANDIDATE" || account?.role === "RECRUITER") {
    return <ChatInterface key={account.id} accountId={account.id} role={account.role} />;
  }
  return <MessagesSkeleton />;
}
