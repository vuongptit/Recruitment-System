"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MessageSquare } from "lucide-react";
import { createConversation } from "@/lib/chatApi";
import { toUserMessage } from "@/lib/apiClientCore";
import { useCurrentAccount } from "./SessionGate";
import { InlineAlert } from "./InlineAlert";
import { portalSection } from "@/lib/portalRoutes";

export function StartChatButton({ recipientId, name, companyId }: { recipientId: string; name: string; companyId?: string }) {
  const account = useCurrentAccount();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const locked = useRef(false);
  const [error, setError] = useState("");
  if (!account || account.role === "ADMIN" || (!companyId && account.id === recipientId) || !recipientId) return null;
  async function start() {
    if (locked.current || !account) return;
    locked.current = true;
    setPending(true); setError("");
    try {
      const response = await createConversation(`Chat với ${name}`, companyId ? [] : [recipientId], false, undefined, companyId);
      router.push(`${portalSection(account.role, "messages")}?chat=${encodeURIComponent(response.data.id)}`);
    } catch (reason) { setError(toUserMessage(reason)); }
    finally { locked.current = false; setPending(false); }
  }
  return <div className="start-chat-action"><button type="button" className="btn btn-secondary" disabled={pending} aria-busy={pending} onClick={() => void start()}><MessageSquare size={16} aria-hidden="true" />{pending ? "Đang mở…" : "Nhắn tin"}</button>{error && <InlineAlert variant="error">{error}</InlineAlert>}</div>;
}
