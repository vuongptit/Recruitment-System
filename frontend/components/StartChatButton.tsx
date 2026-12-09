"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { MessageSquare } from "lucide-react";
import { createConversation } from "@/lib/chatApi";
import { toUserMessage } from "@/lib/apiClientCore";
import { useCurrentAccount } from "./SessionGate";
import { InlineAlert } from "./InlineAlert";

export function StartChatButton({ recipientId, name }: { recipientId: string; name: string }) {
  const account = useCurrentAccount();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  if (!account || account.role === "ADMIN" || account.id === recipientId || !recipientId) return null;
  async function start() {
    if (pending || !account) return;
    setPending(true); setError("");
    try {
      const response = await createConversation(`Chat với ${name}`, [recipientId], false);
      router.push(`/${account.role.toLowerCase()}/messages?chat=${encodeURIComponent(response.data.id)}`);
    } catch (reason) { setError(toUserMessage(reason)); }
    finally { setPending(false); }
  }
  return <div className="start-chat-action"><button type="button" className="btn btn-secondary" disabled={pending} aria-busy={pending} onClick={() => void start()}><MessageSquare size={16} aria-hidden="true" />{pending ? "Đang mở…" : "Nhắn tin"}</button>{error && <InlineAlert variant="error">{error}</InlineAlert>}</div>;
}
