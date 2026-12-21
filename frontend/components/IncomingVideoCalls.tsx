"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { requestApi, toUserMessage } from "@/lib/apiClientCore";
import { isOpenCall, respondVideoCall, type VideoCallSnapshot } from "@/lib/videoCallApi";
import { portalCall, type AccountRole } from "@/lib/portalRoutes";
import { ChatIdentityAvatar } from "./ChatIdentityAvatar";
import { InlineAlert } from "./InlineAlert";

export function IncomingVideoCalls({ accountId, role }: { accountId: string; role: AccountRole }) {
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const [calls, setCalls] = useState<VideoCallSnapshot[]>([]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const revision = useRef(0);
  const dismissedIds = useRef(new Set<string>());
  const isHidden = (item: VideoCallSnapshot) =>
    dismissedIds.current.has(item.id) || pathnameRef.current.includes(`/calls/${item.id}`);

  useEffect(() => {
    let alive = true;
    dismissedIds.current.clear();
    const refresh = async () => {
      const started = ++revision.current;
      try {
        const result = await requestApi<VideoCallSnapshot[]>("/api/calls/invitations", { privateData: true, maxRetries: 0 });
        if (alive && revision.current === started) {
          setCalls((result.data ?? []).filter(call => isOpenCall(call) && call.can_reject !== false && !isHidden(call)));
        }
      } catch { /* Reconnect and polling retry; an existing invitation is not proof of closure. */ }
    };
    const changed = () => { if (document.visibilityState === "visible") void refresh(); };
    const update = (event: Event) => {
      const call = (event as CustomEvent<VideoCallSnapshot>).detail;
      if (!call?.id) return;
      ++revision.current;
      setCalls(previous => previous.filter(item => item.id !== call.id || item.version > call.version));
      void refresh();
    };
    void refresh();
    const timer = setInterval(changed, 15000);
    window.addEventListener("video_call_updated", update);
    window.addEventListener("sse_reconnected", changed);
    window.addEventListener("focus", changed);
    return () => {
      alive = false; ++revision.current; clearInterval(timer);
      window.removeEventListener("video_call_updated", update);
      window.removeEventListener("sse_reconnected", changed);
      window.removeEventListener("focus", changed);
    };
  }, [accountId]);
  const call = calls.find(item => !isHidden(item));
  async function respond(accept: boolean) {
    if (!call || lock.current) return;
    lock.current = true; setPending(true); setError("");
    dismissedIds.current.add(call.id);
    try {
      if (!accept) await respondVideoCall(call.id, "reject");
      setCalls(previous => previous.filter(item => item.id !== call.id));
      if (accept) router.push(`${portalCall(role, call.id)}?chat=${encodeURIComponent(call.conversation_id)}`);
    } catch (reason) {
      if (!accept) dismissedIds.current.delete(call.id);
      setError(toUserMessage(reason));
    }
    finally { lock.current = false; setPending(false); }
  }
  if (!call) return null;
  const name = call.caller?.display_name || call.creator_name || (role === "CANDIDATE" ? "Công ty" : "Ứng viên");
  return <aside className="incoming-video-call" role="region" aria-label="Cuộc gọi đến" data-incoming-video-call>
    <ChatIdentityAvatar size={48} identity={{ name, imageUrl: call.caller?.avatar_url || call.avatar_url || null, kind: role === "CANDIDATE" ? "COMPANY" : "CANDIDATE", description: "Người gọi" }} />
    <div className="incoming-video-call-content"><strong>{name}</strong><span>Cuộc gọi video đến{calls.length > 1 ? ` · ${calls.length - 1} lời mời khác` : ""}</span>
      <div className="incoming-video-call-actions"><button type="button" disabled={pending} className="btn incoming-call-reject" onClick={() => void respond(false)}>Từ chối</button><button type="button" disabled={pending} className="btn btn-primary" onClick={() => void respond(true)}>{pending ? "Đang xử lý…" : "Chấp nhận"}</button></div>
      {error && <InlineAlert variant="error">{error}</InlineAlert>}
    </div>
  </aside>;
}
