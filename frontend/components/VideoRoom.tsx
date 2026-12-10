"use client";

import { createContext, useContext, useCallback, useEffect, useRef, useState } from "react";
import type { ChatConversation } from "@/lib/chatApi";
import { getCurrentCompanyMembership } from "@/lib/person2Api";
import { callParticipantName } from "@/lib/callIdentity";
import { useRouter } from "next/navigation";
import {
  LiveKitRoom,
  RoomAudioRenderer,
  VideoTrack,
  isTrackReference,
  useTracks,
  useParticipants,
  useLocalParticipant,
  useRoomContext,
  type TrackReferenceOrPlaceholder,
} from "@livekit/components-react";
import "@livekit/components-styles";
import { Track } from "livekit-client";
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  ScreenShare,
  PhoneOff,
  Loader2,
  Maximize2,
  Minimize2,
  WifiOff,
} from "lucide-react";
import { requestApi, toUserMessage } from "@/lib/apiClientCore";

import { portalSection } from "@/lib/portalRoutes";
import { useCurrentAccount } from "./SessionGate";
import { ErrorState, LoadingState } from "./ui";

interface RoomCredentials {
  token: string;
  livekit_url: string;
  call: { host_id: string; conversation_id: string; status: string };
}

const CallIdentities = createContext<Record<string, string>>({});
function useCallNames(conversationId: string, account: ReturnType<typeof useCurrentAccount>, roster: string) {
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    const controller = new AbortController();
    setNames({});
    if (!account) return;
    void (async () => {
      const next: Record<string, string> = {};
      const conversation = conversationId && conversationId !== "00000000-0000-0000-0000-000000000000"
        ? await requestApi<ChatConversation>(`/api/chat/chats/${encodeURIComponent(conversationId)}`, { privateData: true, signal: controller.signal }).then(r => r.data).catch(() => null) : null;
      if (account.role === "RECRUITER") {
        const company = await getCurrentCompanyMembership(controller.signal).then(r => r.data).catch(() => null);
        if (company?.name) {
          next[account.id] = company.name;
          if (conversation?.company_id === company.companyId) for (const id of conversation.active_company_members ?? []) next[id] = company.name;
        }
      } else if (account.role === "CANDIDATE") {
        const profile = await requestApi<{ fullName?: string }>(`/api/profile/${account.id}`, { privateData: true, signal: controller.signal }).then(r => r.data).catch(() => null);
        if (profile?.fullName?.trim()) next[account.id] = profile.fullName.trim();
      }
      const peer = conversation?.counterpart;
      if (peer?.kind === "COMPANY" && peer.company_id === conversation?.company_id && peer.display_name) {
        for (const id of conversation?.active_company_members ?? []) next[id] = peer.display_name;
      } else if (peer?.user_id && peer.display_name) next[peer.user_id] = peer.display_name;
      if (!controller.signal.aborted) setNames(next);
    })();
    return () => controller.abort();
  }, [conversationId, account?.id, account?.role, roster]);
  return names;
}

function ParticipantTile({
  trackRef,
  account,
  compact = false,
  style,
}: {
  trackRef: TrackReferenceOrPlaceholder;
  account: ReturnType<typeof useCurrentAccount>;
  compact?: boolean;
  style?: React.CSSProperties;
}) {
  const p = trackRef.participant;
  const names = useContext(CallIdentities);
  const displayName = callParticipantName(p.identity, p.name, p.isLocal, names);

  let avatarUrl = "";
  try {
    if (p.metadata) {
      const meta = JSON.parse(p.metadata);
      if (typeof meta.avatar_url === "string") avatarUrl = meta.avatar_url;
    }
  } catch {
    /* ignore */
  }

  const isReference = isTrackReference(trackRef);
  const hasActiveVideo =
    isReference && trackRef.publication && !trackRef.publication.isMuted && !!trackRef.publication.track;
  const isSpeaking = p.isSpeaking;
  const isMuted = !p.isMicrophoneEnabled;

  return (
    <div
      style={{
        background: "#3c4043",
        borderRadius: compact ? 10 : 12,
        overflow: "hidden",
        position: "relative",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: "100%",
        height: "100%",
        boxShadow: "0 4px 20px rgba(0, 0, 0, 0.25)",
        ...style,
      }}
    >
      {/* Active Video Feed */}
      {hasActiveVideo && isReference ? (
        <VideoTrack
          trackRef={trackRef}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
          }}
        />
      ) : (
        /* Google Meet Placeholder when Camera is OFF */
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: compact ? 8 : 14,
            userSelect: "none",
          }}
        >
          <div
            style={{
              width: compact ? 48 : 96,
              height: compact ? 48 : 96,
              borderRadius: "50%",
              background: isSpeaking ? "#15803d" : "#00875a",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              boxShadow: isSpeaking
                ? compact
                  ? "0 0 0 3px rgba(34, 197, 94, 0.4), 0 0 0 6px rgba(34, 197, 94, 0.2)"
                  : "0 0 0 6px rgba(34, 197, 94, 0.4), 0 0 0 12px rgba(34, 197, 94, 0.2)"
                : "0 4px 12px rgba(0,0,0,0.2)",
              transition: "box-shadow 0.2s ease, background 0.2s ease",
              overflow: "hidden",
            }}
          >
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            ) : (
              <span
                style={{
                  fontSize: compact ? 18 : 34,
                  fontWeight: 600,
                  color: "#fff",
                  textTransform: "uppercase",
                  letterSpacing: 1,
                }}
              >
                {displayName.slice(0, 2)}
              </span>
            )}
          </div>
          <span style={{ color: "#e8eaed", fontSize: compact ? 12 : 16, fontWeight: 500 }}>
            {displayName} {p.isLocal ? "(Bạn)" : ""}
          </span>
        </div>
      )}

      {/* Bottom-left Name Pill */}
      <div
        style={{
          position: "absolute",
          bottom: compact ? 6 : 12,
          left: compact ? 6 : 12,
          background: "rgba(0, 0, 0, 0.65)",
          backdropFilter: "blur(6px)",
          color: "#fff",
          padding: compact ? "3px 8px" : "6px 12px",
          borderRadius: 6,
          fontSize: compact ? 11 : 13,
          fontWeight: 500,
          display: "flex",
          alignItems: "center",
          gap: 5,
          pointerEvents: "none",
          zIndex: 2,
          maxWidth: "calc(100% - 16px)",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {isMuted ? (
          <MicOff size={compact ? 12 : 15} color="#ea4335" />
        ) : (
          <Mic size={compact ? 12 : 15} color={isSpeaking ? "#22c55e" : "#e8eaed"} />
        )}
        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
          {displayName} {p.isLocal ? "(Bạn)" : ""}
        </span>
      </div>
    </div>
  );
}

function ScreenShareStage({
  trackRef,
  account,
}: {
  trackRef: TrackReferenceOrPlaceholder;
  account: ReturnType<typeof useCurrentAccount>;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement === stageRef.current);
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  const toggleFullscreen = () => {
    if (!stageRef.current) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void stageRef.current.requestFullscreen();
    }
  };

  const p = trackRef.participant;
  const names = useContext(CallIdentities);
  const presenterName = callParticipantName(p.identity, p.name, p.isLocal, names);

  const isReference = isTrackReference(trackRef);

  return (
    <div
      ref={stageRef}
      style={{
        flex: 1,
        minWidth: 0,
        height: "100%",
        background: "#111315",
        borderRadius: 12,
        overflow: "hidden",
        position: "relative",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxShadow: "0 4px 24px rgba(0, 0, 0, 0.4)",
      }}
    >
      {isReference ? (
        <VideoTrack
          trackRef={trackRef}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "contain",
          }}
        />
      ) : (
        <div style={{ color: "#9aa0a6", fontSize: 14 }}>Đang tải màn hình chia sẻ…</div>
      )}

      {/* Top-right Fullscreen Toggle */}
      <button
        type="button"
        onClick={toggleFullscreen}
        title={isFullscreen ? "Thu nhỏ màn hình" : "Toàn màn hình trình chiếu"}
        style={{
          position: "absolute",
          top: 14,
          right: 14,
          background: "rgba(0, 0, 0, 0.6)",
          backdropFilter: "blur(6px)",
          color: "#fff",
          border: "none",
          borderRadius: 8,
          padding: 8,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: "pointer",
          zIndex: 5,
          transition: "background 0.15s ease",
        }}
      >
        {isFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
      </button>

      {/* Bottom-left Presenter Pill */}
      <div
        style={{
          position: "absolute",
          bottom: 14,
          left: 14,
          background: "rgba(0, 0, 0, 0.75)",
          backdropFilter: "blur(8px)",
          color: "#fff",
          padding: "6px 14px",
          borderRadius: 8,
          fontSize: 13,
          fontWeight: 500,
          display: "flex",
          alignItems: "center",
          gap: 8,
          zIndex: 5,
          pointerEvents: "none",
        }}
      >
        <span style={{ fontSize: 15 }}>💻</span>
        <span>
          {presenterName} {p.isLocal ? "(Bạn)" : ""} đang chia sẻ màn hình
        </span>
      </div>
    </div>
  );
}

function GoogleMeetConference({
  callId,
  conversationId,
  backHref,
}: {
  callId: string;
  conversationId: string;
  backHref: string;
}) {
  const router = useRouter();
  const room = useRoomContext();
  const account = useCurrentAccount();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled } = useLocalParticipant();
  const participants = useParticipants();
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false }
  );

  const [ending, setEnding] = useState(false);
  const [networkWarning, setNetworkWarning] = useState(false);
  const endingRef = useRef(false);
  const [canEnd, setCanEnd] = useState(false);
  const [callError, setCallError] = useState("");
  const [gridPage, setGridPage] = useState(0);
  const [shareIndex, setShareIndex] = useState(0);
  const [smallScreen, setSmallScreen] = useState(false);

  const backHrefRef = useRef(backHref);
  backHrefRef.current = backHref;
  const conversationIdRef = useRef(conversationId);
  conversationIdRef.current = conversationId;

  const leaveCall = useCallback(async (endForAll = false) => {
    if (endingRef.current) return;
    endingRef.current = true; setEnding(true); setCallError("");
    try {
      await requestApi(`/api/calls/${encodeURIComponent(callId)}/${endForAll ? "end" : "leave"}`, {
        method: "POST", privateData: true, maxRetries: 0,
      });
      room.disconnect(); router.replace(backHrefRef.current);
    } catch (reason) { setCallError(toUserMessage(reason)); endingRef.current = false; setEnding(false); }
  }, [callId, room, router]);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 600px)");
    const resized = () => setSmallScreen(query.matches); resized();
    query.addEventListener("change", resized);
    return () => query.removeEventListener("change", resized);
  }, []);
  useEffect(() => {
    let active = true;
    void requestApi<{can_end?: boolean; creator_id?: string; host_id?: string}>(`/api/calls/${encodeURIComponent(callId)}`, {privateData:true,maxRetries:0})
      .then(result => { if (active) setCanEnd(result.data.can_end === true || (result.data.creator_id ?? result.data.host_id) === account?.id); })
      .catch(() => {});
    const leave = () => {
      if (!endingRef.current) void fetch(`/api/calls/${encodeURIComponent(callId)}/leave`, {method:"POST",credentials:"include",keepalive:true}).catch(() => {});
    };
    const offline = () => setNetworkWarning(true);
    const online = () => setNetworkWarning(false);
    window.addEventListener("pagehide", leave);
    window.addEventListener("offline", offline); window.addEventListener("online", online);
    return () => {
      active = false; leave();
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("offline", offline); window.removeEventListener("online", online);
    };
  }, [callId, account?.id]);

  // Separate screen share tracks and camera tracks
  const cameraTracks = tracks.filter((t) => t.source === Track.Source.Camera);
  const screenShareTracks = tracks.filter((t) => t.source === Track.Source.ScreenShare);
  const isPresenting = screenShareTracks.length > 0;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        background: "#202124",
        overflow: "hidden",
        position: "relative",
      }}
    >
      {/* Network Warning Banner */}
      {networkWarning && (
        <div
          style={{
            position: "absolute",
            top: 14,
            left: "50%",
            transform: "translateX(-50%)",
            background: "#d93025",
            color: "#fff",
            padding: "8px 18px",
            borderRadius: 24,
            fontSize: 13,
            fontWeight: 500,
            display: "flex",
            alignItems: "center",
            gap: 8,
            zIndex: 100,
            boxShadow: "0 4px 16px rgba(0,0,0,0.3)",
          }}
        >
          <WifiOff size={16} />
          <span>Mất kết nối mạng. Đang thử kết nối lại…</span>
        </div>
      )}

      {/* Video Content Workspace */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "16px 20px",
          boxSizing: "border-box",
          width: "100%",
          overflow: "hidden",
        }}
      >
        {isPresenting ? (
          /* Presentation Stage Layout (Screen Share Largest) */
          <div
            style={{
              display: "flex",
              flexDirection: smallScreen ? "column" : "row",
              width: "100%",
              height: "100%",
              gap: 16,
              alignItems: "stretch",
            }}
          >
            {/* Main Stage (Screen Share) */}
            <ScreenShareStage trackRef={screenShareTracks[Math.min(shareIndex, screenShareTracks.length - 1)]} account={account} />

            {/* Right Filmstrip (Camera Tracks) */}
            <div
              style={{
                width: smallScreen ? "100%" : 260,
                minWidth: 0,
                maxWidth: smallScreen ? undefined : 280,
                maxHeight: smallScreen ? 130 : undefined,
                display: "flex",
                flexDirection: smallScreen ? "row" : "column",
                gap: 12,
                overflow: "auto",
                paddingRight: 4,
              }}
            >
              {cameraTracks.map((t) => (
                <div
                  key={`${t.participant.identity}-${t.source}`}
                  style={{
                    width: "100%",
                    height: 150,
                    minHeight: 150,
                    flexShrink: 0,
                  }}
                >
                  <ParticipantTile trackRef={t} account={account} compact={true} />
                </div>
              ))}
            </div>
          </div>
        ) : (
          /* Normal Balanced Grid Layout */
          <div
            style={{
              display: "grid",
              gridTemplateColumns: cameraTracks.length <= 1 ? "minmax(0, 1fr)" : smallScreen || cameraTracks.length === 2 ? "repeat(2, minmax(0, 1fr))" : "repeat(3, minmax(0, 1fr))",
              gap: 16,
              width: "100%",
              height: "100%",
              maxHeight: "100%",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {cameraTracks.slice(Math.min(gridPage, Math.max(0, Math.ceil(cameraTracks.length / 6) - 1)) * 6, (Math.min(gridPage, Math.max(0, Math.ceil(cameraTracks.length / 6) - 1)) + 1) * 6).map((t) => (
              <div
                key={`${t.participant.identity}-${t.source}`}
                style={{
                  width: "100%",
                  height: "100%",
                  minHeight: 0,
                  maxHeight: cameraTracks.length <= 1 ? "calc(100dvh - 190px)" : "100%",
                  aspectRatio: cameraTracks.length <= 1 ? "16 / 9" : undefined,
                  margin: "0 auto",
                }}
              >
                <ParticipantTile trackRef={t} account={account} />
              </div>
            ))}
          </div>
        )}
      </div>

      {callError && <p role="alert" style={{color:"#fca5a5",padding:8}}>{callError}</p>}
      {screenShareTracks.length > 1 && <select aria-label="Chọn màn hình chia sẻ" value={shareIndex} onChange={event => setShareIndex(Number(event.target.value))}>{screenShareTracks.map((track,index) => <option key={track.participant.identity} value={index}>{index + 1}</option>)}</select>}
      {!isPresenting && cameraTracks.length > 6 && <nav aria-label="Trang người tham gia" style={{display:"flex",justifyContent:"center",gap:12,color:"white"}}><button disabled={gridPage===0} onClick={()=>setGridPage(value=>value-1)}>Trước</button><span>{gridPage+1}/{Math.ceil(cameraTracks.length/6)}</span><button disabled={(gridPage+1)*6>=cameraTracks.length} onClick={()=>setGridPage(value=>value+1)}>Sau</button></nav>}
      {/* Bottom Control Bar (Google Meet Style) */}
      <footer
        style={{
          height: 80,
          minHeight: 80,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 16,
          background: "#202124",
          padding: "0 24px",
          borderTop: "1px solid rgba(255, 255, 255, 0.08)",
          zIndex: 10,
        }}
      >
        {/* Mic Toggle */}
        <button
          type="button"
          onClick={() => void localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled)}
          title={isMicrophoneEnabled ? "Tắt micro" : "Bật micro"}
          style={{
            width: 48,
            height: 48,
            borderRadius: "50%",
            border: "none",
            background: isMicrophoneEnabled ? "#3c4043" : "#ea4335",
            color: "#fff",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            transition: "all 0.15s ease",
          }}
        >
          {isMicrophoneEnabled ? <Mic size={20} /> : <MicOff size={20} />}
        </button>

        {/* Camera Toggle */}
        <button
          type="button"
          onClick={() => void localParticipant.setCameraEnabled(!isCameraEnabled)}
          title={isCameraEnabled ? "Tắt camera" : "Bật camera"}
          style={{
            width: 48,
            height: 48,
            borderRadius: "50%",
            border: "none",
            background: isCameraEnabled ? "#3c4043" : "#ea4335",
            color: "#fff",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            transition: "all 0.15s ease",
          }}
        >
          {isCameraEnabled ? <Video size={20} /> : <VideoOff size={20} />}
        </button>

        {/* Screen Share Toggle */}
        <button
          type="button"
          onClick={() => void localParticipant.setScreenShareEnabled(!isScreenShareEnabled)}
          title={isScreenShareEnabled ? "Dừng chia sẻ màn hình" : "Chia sẻ màn hình"}
          style={{
            width: 48,
            height: 48,
            borderRadius: "50%",
            border: "none",
            background: isScreenShareEnabled ? "#1a73e8" : "#3c4043",
            color: "#fff",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            transition: "all 0.15s ease",
          }}
        >
          <ScreenShare size={20} />
        </button>

        {canEnd && <button type="button" className="btn" disabled={ending} onClick={() => { if (window.confirm("Kết thúc cuộc gọi cho tất cả mọi người?")) void leaveCall(true); }} style={{background:"#b91c1c",color:"white"}}>Kết thúc cho tất cả</button>}
        {/* Leave only this participant. */}
        <button
          type="button"
          onClick={() => void leaveCall()}
          disabled={ending}
          title="Rời cuộc gọi"
          style={{
            height: 48,
            borderRadius: 24,
            padding: "0 22px",
            border: "none",
            background: "#ea4335",
            color: "#fff",
            display: "flex",
            alignItems: "center",
            gap: 8,
            cursor: ending ? "not-allowed" : "pointer",
            fontWeight: 600,
            fontSize: 14,
            opacity: ending ? 0.7 : 1,
            transition: "all 0.15s ease",
          }}
        >
          {ending ? <Loader2 size={18} className="spinner" /> : <PhoneOff size={18} />}
          <span>{ending ? "Đang kết thúc…" : "Rời cuộc gọi"}</span>
        </button>
      </footer>
    </div>
  );
}

export function VideoRoom({ callId }: { callId: string }) {
  const router = useRouter();
  const account = useCurrentAccount();
  const [credentials, setCredentials] = useState<RoomCredentials | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  const messagePath = portalSection(account?.role ?? "CANDIDATE", "messages");
  const conversationId = credentials?.call.conversation_id;
  const backHref = conversationId
    ? `${messagePath}?chat=${encodeURIComponent(conversationId)}`
    : messagePath;

  const backHrefRef = useRef(backHref);
  backHrefRef.current = backHref;

  useEffect(() => {
    const controller = new AbortController();
    setCredentials(null);
    setError("");

    const joinRoom = async () => {
      let displayName = account?.email ? account.email.split("@")[0] : "User";
      let avatarUrl = "";

      if (account?.role === "CANDIDATE" && account?.id) {
        try {
          const profile = await requestApi<{ fullName?: string; avatarUrl?: string }>(
            `/api/profile/${account.id}`,
            { privateData: true, signal: controller.signal, maxRetries: 0 }
          );
          if (profile.data?.fullName?.trim()) {
            displayName = profile.data.fullName.trim();
          }
          if (profile.data?.avatarUrl) {
            avatarUrl = profile.data.avatarUrl;
          }
        } catch {
          /* fallback to email name */
        }
      }

      try {
        const response = await requestApi<RoomCredentials>(
          `/api/calls/${encodeURIComponent(callId)}/join`,
          {
            method: "POST",
            privateData: true,
            body: { display_name: displayName, avatar_url: avatarUrl },
            signal: controller.signal,
            maxRetries: 0,
          }
        );
        if (!controller.signal.aborted) {
          setCredentials(response.data);
        }
      } catch (failure) {
        if (!controller.signal.aborted) {
          setError(toUserMessage(failure));
        }
      }
    };

    void joinRoom();

    const handleEnded = (event: Event) => {
      if ((event as CustomEvent<{ callId: string }>).detail?.callId !== callId) return;
      router.replace(backHrefRef.current);
    };

    const handleOffline = (event: Event) => {
      if ((event as CustomEvent<{ callId: string }>).detail?.callId !== callId) return;
      setError("Người nhận hiện chưa trực tuyến. Bạn có thể nhắn tin để hẹn lại.");
    };

    window.addEventListener("video_call_rejected", handleEnded);
    window.addEventListener("video_call_ended", handleEnded);
    window.addEventListener("video_call_offline", handleOffline);

    return () => {
      controller.abort();
      window.removeEventListener("video_call_rejected", handleEnded);
      window.removeEventListener("video_call_ended", handleEnded);
      window.removeEventListener("video_call_offline", handleOffline);
    };
  }, [callId, revision, account?.id, account?.role, account?.email, router]);

  if (error) {
    return (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          height: "100%",
          background: "#202124",
          padding: 24,
        }}
      >
        <ErrorState message={error} onRetry={() => setRevision((v) => v + 1)} />
        <button
          type="button"
          className="btn"
          onClick={() => router.replace(backHrefRef.current)}
          style={{ marginTop: 16 }}
        >
          Quay lại cuộc trò chuyện
        </button>
      </div>
    );
  }

  if (!credentials) {
    return (
      <div
        style={{
          display: "flex",
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          height: "100%",
          background: "#202124",
        }}
      >
        <LoadingState label="Đang chuẩn bị phòng gọi…" />
      </div>
    );
  }

  return (
    <LiveKitRoom
      video={false}
      audio={true}
      token={credentials.token}
      serverUrl={credentials.livekit_url}
      data-lk-theme="default"
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        flex: 1,
        minHeight: 0,
        background: "#202124",
      }}
      onError={() =>
        setError(
          "Không thể kết nối camera, micro hoặc phòng gọi. Hãy kiểm tra quyền thiết bị và kết nối mạng."
        )
      }
    >
      <CallIdentityProvider conversationId={credentials.call.conversation_id}>
      <GoogleMeetConference
        callId={callId}
        conversationId={credentials.call.conversation_id}
        backHref={backHref}
      />
      </CallIdentityProvider>
      <RoomAudioRenderer />
    </LiveKitRoom>
  );
}

function CallIdentityProvider({ conversationId, children }: { conversationId: string; children: React.ReactNode }) {
  const account = useCurrentAccount();
  const roster = useParticipants().map(person => person.identity).sort().join(",");
  const names = useCallNames(conversationId, account, roster);
  const scoped = conversationId && conversationId !== "00000000-0000-0000-0000-000000000000";
  return <CallIdentities.Provider value={{ ...names, ...(scoped ? { "*": "scoped" } : {}) }}>{children}</CallIdentities.Provider>;
}
