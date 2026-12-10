"use client";
import { useEffect, useRef, useState } from "react";
import { requestApi } from "./apiClientCore";
import { chatConnectionId, chatStreamConnected, nextTypingSequence } from "./chatStream";

type Typist = { connection: string; sequence: number; expires: number; user?: string; company?: string; name: string; active: boolean };
export function useChatTyping(conversation: string | null, account: string, text: string) {
  const entries = useRef(new Map<string, Typist>());
  const [typists, setTypists] = useState<Typist[]>([]);
  const state = useRef({ conversation, text, lastSent: 0, active: false, connected: chatStreamConnected() });
  state.current.conversation = conversation; state.current.text = text;
  const emit = (type: "typing_start" | "typing_stop", id = state.current.conversation) => {
    if (!id) return;
    const body = { type, connection_id: chatConnectionId(), sequence: nextTypingSequence() };
    void requestApi(`/api/chat/chats/${encodeURIComponent(id)}/typing`, {
      method: "POST", body, privateData: true, maxRetries: 0, authRecovery: false,
    }).catch(() => { /* The next heartbeat repairs a lost signal; leases expire. */ });
  };
  const stop = (id = state.current.conversation) => {
    if (state.current.active) emit("typing_stop", id);
    state.current.active = false;
  };
  const refresh = () => setTypists(previous => {
    const next = [...entries.current.values()].filter(t => t.active && t.expires > Date.now() && t.user !== account);
    return previous.length === next.length && previous.every((value, index) => value.connection === next[index].connection && value.sequence === next[index].sequence) ? previous : next;
  });
  const receive = (data: Record<string, unknown>) => {
    if (data.conversation_id !== state.current.conversation || typeof data.connection_id !== "string" || typeof data.sequence !== "number" || typeof data.expires_at !== "string") return;
    if (data.type !== "typing_start" && data.type !== "typing_stop") return;
    const previous = entries.current.get(data.connection_id);
    if (previous && (previous.sequence > data.sequence || (previous.sequence === data.sequence && !(previous.active && data.type === "typing_stop")))) return;
    const expires = Date.parse(data.expires_at);
    if (!Number.isFinite(expires) || expires <= Date.now()) return;
    entries.current.set(data.connection_id, { connection: data.connection_id, sequence: data.sequence, expires: Math.min(expires, Date.now() + 8000), user: typeof data.user_id === "string" ? data.user_id : undefined, company: typeof data.company_id === "string" ? data.company_id : undefined, name: typeof data.display_name === "string" && data.display_name.trim() ? data.display_name : "Người tham gia", active: data.type === "typing_start" });
    refresh();
  };
  const receiveRef = useRef(receive); receiveRef.current = receive;
  const tick = () => {
    const current = state.current;
    if (current.conversation && current.text.trim() && current.connected && document.visibilityState === "visible") {
      if (!current.active || Date.now() - current.lastSent >= 2000) {
        emit("typing_start"); current.active = true; current.lastSent = Date.now();
      }
    } else stop();
  };
  useEffect(() => {
    entries.current.clear(); refresh();
    return () => stop(conversation);
  }, [conversation]);
  useEffect(() => { tick(); }, [text, conversation]);
  useEffect(() => {
    const status = (event: Event) => {
      state.current.connected = !!(event as CustomEvent<{ connected: boolean }>).detail.connected;
      if (!state.current.connected) { state.current.active = false; entries.current.clear(); refresh(); }
      else tick();
    };
    const incoming = (event: Event) => receiveRef.current((event as CustomEvent<Record<string, unknown>>).detail);
    const visibility = () => tick();
    const leave = () => stop();
    const timer = setInterval(() => {
      tick();
      for (const [key, value] of entries.current) if (value.expires < Date.now() - 10000) entries.current.delete(key);
      refresh();
    }, 500);
    window.addEventListener("chat_stream_status", status);
    window.addEventListener("chat_typing_received", incoming);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", leave);
    return () => {
      stop(); clearInterval(timer);
      window.removeEventListener("chat_stream_status", status);
      window.removeEventListener("chat_typing_received", incoming);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", leave);
    };
  }, []);
  const names = [...new Map(typists.filter(t => !t.company).map(t => [t.user || t.connection, t.name])).values()];
  const label = typists.some(t => t.company) ? "Công ty đang nhập…" : names.length ? `${names.slice(0, 2).join(", ")}${names.length > 2 ? ` và ${names.length - 2} người khác` : ""} đang nhập…` : "";
  return { receive, stop, label };
}
