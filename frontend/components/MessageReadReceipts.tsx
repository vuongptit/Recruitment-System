"use client";

import { useState } from "react";
import type { ChatReadState } from "@/lib/chatApi";

function ReaderAvatar({ state }: { state: ChatReadState }) {
  const [failed, setFailed] = useState(false);
  const name = state.display_name || "Người tham gia";
  const initials = name.trim().split(/\s+/).slice(-2).map(word => word[0]).join("").toUpperCase();
  return <span className="chat-reader-avatar" title={`${name} đã đọc`} aria-label={`${name} đã đọc`}>
    {state.avatar_url && !failed ? <img src={state.avatar_url} alt="" width={14} height={14} onError={() => setFailed(true)} /> : initials}
  </span>;
}

export function MessageReadReceipts({ states }: { states: ChatReadState[] }) {
  if (!states.length) return null;
  return <span className="chat-read-receipts">{states.map(state => <ReaderAvatar key={`${state.company_id ?? state.user_id}:${state.avatar_url || ""}`} state={state} />)}</span>;
}
