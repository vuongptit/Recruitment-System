"use client";
import { useCurrentAccount } from "./SessionGate";
import { StartChatButton } from "./StartChatButton";
import { NavigationLink as Link } from "./NavigationFeedback";
import { MessageSquare } from "lucide-react";

export function CompanyChatButton({ companyId, name, basePath = "/companies" }: { companyId: string; name: string; basePath?: string }) {
  const account = useCurrentAccount();
  if (account === undefined) return <button className="btn btn-secondary" type="button" disabled aria-busy="true"><MessageSquare size={16} aria-hidden="true" />Nhắn tin</button>;
  if (account === null) return <Link className="btn btn-secondary" href={`/login?returnTo=${encodeURIComponent(`${basePath}/${companyId}`)}`}><MessageSquare size={16} aria-hidden="true" />Nhắn tin</Link>;
  return account.role === "CANDIDATE" ? <StartChatButton recipientId={companyId} companyId={companyId} name={name} /> : null;
}
