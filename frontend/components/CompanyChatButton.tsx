"use client";
import { useEffect, useState } from "react";
import { getPublicJobs } from "@/lib/person2Api";
import { useCurrentAccount } from "./SessionGate";
import { StartChatButton } from "./StartChatButton";

export function CompanyChatButton({ companyId, name }: { companyId: string; name: string }) {
  const account = useCurrentAccount();
  const [recipient, setRecipient] = useState("");
  useEffect(() => {
    setRecipient("");
    if (account?.role !== "CANDIDATE") return;
    const controller = new AbortController();
    getPublicJobs({ companyId, mode: "OFFSET", page: 1, limit: 10, sort: "RELEVANCE" }, controller.signal)
      .then(({ data }) => { if (!controller.signal.aborted) setRecipient(data.find(job => job.companyId === companyId && job.createdBy)?.createdBy ?? ""); })
      .catch(() => { /* No public contact is available from this response. */ });
    return () => controller.abort();
  }, [account?.role, companyId]);
  return recipient ? <StartChatButton recipientId={recipient} name={name} /> : null;
}
