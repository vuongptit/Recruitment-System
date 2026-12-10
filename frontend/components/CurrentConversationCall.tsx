"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { PhoneCall } from "lucide-react";
import { getConversationCall, isOpenCall, type VideoCallSnapshot } from "@/lib/videoCallApi";
import { portalCall, type AccountRole } from "@/lib/portalRoutes";
import { toUserMessage } from "@/lib/apiClientCore";
import { NavigationLink } from "./NavigationFeedback";

export function CurrentConversationCall({ conversationId, role }: { conversationId: string; role: AccountRole }) {
  const [call, setCall] = useState<VideoCallSnapshot | null>(null);
  const [error, setError] = useState("");
  const current = useRef({ conversationId, callId: "", version: -1, request: 0 });
  const refresh = useCallback(async () => {
    const request = ++current.current.request;
    try {
      const result = await getConversationCall(conversationId);
      if (current.current.conversationId !== conversationId || request !== current.current.request) return;
      const version = result.data?.version ?? 0;
      if (result.data && result.data.id === current.current.callId && version < current.current.version) return;
      current.current.callId = result.data?.id ?? "";
      current.current.version = version;
      setCall(isOpenCall(result.data) ? result.data : null); setError("");
    } catch (reason) {
      if (current.current.conversationId === conversationId && request === current.current.request) setError(toUserMessage(reason));
    }
  }, [conversationId]);
  useEffect(() => {
    current.current = { conversationId, callId: "", version: -1, request: 0 }; setCall(null); setError("");
    const changed = () => { if (document.visibilityState === "visible") void refresh(); };
    const event = (event: Event) => {
      const value = (event as CustomEvent<VideoCallSnapshot>).detail;
      if (value?.conversation_id !== conversationId) return;
      if (value.id === current.current.callId && value.version < current.current.version) return;
      if (value.id === current.current.callId && !isOpenCall(value)) setCall(null);
      void refresh();
    };
    void refresh();
    const timer = setInterval(changed, 15000);
    window.addEventListener("video_call_updated", event);
    window.addEventListener("sse_reconnected", changed);
    window.addEventListener("focus", changed);
    document.addEventListener("visibilitychange", changed);
    return () => {
      ++current.current.request; clearInterval(timer);
      window.removeEventListener("video_call_updated", event);
      window.removeEventListener("sse_reconnected", changed);
      window.removeEventListener("focus", changed);
      document.removeEventListener("visibilitychange", changed);
    };
  }, [conversationId, refresh]);
  if (!call) return error ? <div role="status" className="chat-current-call-error">Chưa kiểm tra được cuộc gọi. <button type="button" className="btn btn-ghost" onClick={() => void refresh()}>Thử lại</button></div> : null;
  return <aside className="chat-current-call" aria-label="Cuộc gọi đang diễn ra">
    <PhoneCall size={20} aria-hidden="true" />
    <div><strong>{call.status.toLowerCase() === "waiting" ? "Đang chờ tham gia cuộc gọi" : "Cuộc gọi đang diễn ra"}</strong><span>{call.participant_count ?? 0} người đang tham gia</span></div>
    {call.can_join !== false && <NavigationLink className="btn btn-primary" href={`${portalCall(role, call.id)}?chat=${encodeURIComponent(conversationId)}`}>Tham gia</NavigationLink>}
  </aside>;
}
