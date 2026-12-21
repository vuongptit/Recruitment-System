"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AudioTrack,
  CarouselLayout,
  ConnectionStateToast,
  ControlBar,
  FocusLayoutContainer,
  FocusToggle,
  GridLayout,
  LayoutContextProvider,
  LiveKitRoom,
  ParticipantTile,
  RoomAudioRenderer,
  TrackMutedIndicator,
  VideoTrack,
  isTrackReference,
  useCreateLayoutContext,
  useMaybeTrackRefContext,
  useParticipants,
  usePinnedTracks,
  useRoomContext,
  useTracks,
  type TrackReferenceOrPlaceholder,
} from "@livekit/components-react";
import "@livekit/components-styles";
import { Track } from "livekit-client";
import { Loader2, PhoneOff, WifiOff } from "lucide-react";
import type { ChatConversation } from "@/lib/chatApi";
import { callParticipantName } from "@/lib/callIdentity";
import { getCurrentCompanyMembership } from "@/lib/person2Api";
import { requestApi, toUserMessage } from "@/lib/apiClientCore";
import { portalSection } from "@/lib/portalRoutes";
import { useCurrentAccount } from "./SessionGate";
import { ErrorState } from "./ui";

interface RoomCredentials {
  token: string;
  livekit_url: string;
  call: { host_id: string; conversation_id: string; status: string };
}

interface CallIdentityContextValue {
  names: Record<string, string>;
  avatars: Record<string, string>;
}

const CallIdentities = createContext<CallIdentityContextValue>({ names: {}, avatars: {} });

function useCallIdentities(
  conversationId: string,
  account: ReturnType<typeof useCurrentAccount>,
  roster: string,
): CallIdentityContextValue {
  const [state, setState] = useState<CallIdentityContextValue>({ names: {}, avatars: {} });
  useEffect(() => {
    const controller = new AbortController();
    setState({ names: {}, avatars: {} });
    if (!account) return;
    void (async () => {
      const names: Record<string, string> = {};
      const avatars: Record<string, string> = {};
      const conversation =
        conversationId && conversationId !== "00000000-0000-0000-0000-000000000000"
          ? await requestApi<ChatConversation>(`/api/chat/chats/${encodeURIComponent(conversationId)}`, {
              privateData: true,
              signal: controller.signal,
            })
              .then(r => r.data)
              .catch(() => null)
          : null;
      if (account.role === "RECRUITER") {
        const company = await getCurrentCompanyMembership(controller.signal).then(r => r.data).catch(() => null);
        if (company?.name) {
          names[account.id] = company.name;
          if (conversation?.company_id === company.companyId) {
            for (const id of conversation.active_company_members ?? []) names[id] = company.name;
          }
        }
      } else if (account.role === "CANDIDATE") {
        const profile = await requestApi<{ fullName?: string; avatarUrl?: string }>(`/api/profile/${account.id}`, {
          privateData: true,
          signal: controller.signal,
        })
          .then(r => r.data)
          .catch(() => null);
        if (profile?.fullName?.trim()) names[account.id] = profile.fullName.trim();
        if (profile?.avatarUrl) avatars[account.id] = profile.avatarUrl;
      }
      const peer = conversation?.counterpart;
      if (peer?.kind === "COMPANY" && peer.company_id === conversation?.company_id && peer.display_name) {
        for (const id of conversation?.active_company_members ?? []) {
          names[id] = peer.display_name;
          if (peer.avatar_url) avatars[id] = peer.avatar_url;
        }
      } else if (peer?.user_id && peer.display_name) {
        names[peer.user_id] = peer.display_name;
        if (peer.avatar_url) avatars[peer.user_id] = peer.avatar_url;
      }
      if (!controller.signal.aborted) setState({ names, avatars });
    })();
    return () => controller.abort();
  }, [conversationId, account?.id, account?.role, roster]);
  return state;
}

function AvatarParticipantTile({ trackRef: propTrackRef }: { trackRef?: TrackReferenceOrPlaceholder }) {
  const contextTrackRef = useMaybeTrackRefContext();
  const trackRef = propTrackRef ?? contextTrackRef;
  const { names, avatars } = useContext(CallIdentities);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const participant = trackRef?.participant;
  let metaAvatar = "";
  try {
    if (participant?.metadata) {
      const meta = JSON.parse(participant.metadata);
      if (typeof meta?.avatar_url === "string") metaAvatar = meta.avatar_url;
    }
  } catch {
    /* ignore malformed metadata */
  }
  const avatarUrl = metaAvatar || (participant ? avatars[participant.identity] || "" : "");

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUrl]);

  if (!trackRef || !participant) return null;

  const isScreenShare = trackRef.source === Track.Source.ScreenShare;
  const displayName = callParticipantName(participant.identity, participant.name, participant.isLocal, names);
  const initials = displayName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part[0] ?? "")
    .join("")
    .toUpperCase() || displayName.slice(0, 2).toUpperCase();

  return (
    <ParticipantTile trackRef={trackRef}>
      {isTrackReference(trackRef) &&
      (trackRef.publication?.kind === "video" ||
        trackRef.source === Track.Source.Camera ||
        trackRef.source === Track.Source.ScreenShare) ? (
        <VideoTrack trackRef={trackRef} />
      ) : isTrackReference(trackRef) ? (
        <AudioTrack trackRef={trackRef} />
      ) : null}

      {!isScreenShare && (
        <div className="lk-participant-placeholder">
          <div className="shared-video-placeholder">
            <div className="shared-video-avatar">
              {avatarUrl && !avatarFailed ? (
                <img src={avatarUrl} alt={displayName} onError={() => setAvatarFailed(true)} />
              ) : (
                <span>{initials}</span>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="lk-participant-metadata">
        <div className="lk-participant-metadata-item">
          {isScreenShare ? (
            <span className="lk-participant-name">
              {displayName}
              {participant.isLocal ? " (Bạn)" : ""} đang chia sẻ màn hình
            </span>
          ) : (
            <>
              <TrackMutedIndicator
                trackRef={{ participant, source: Track.Source.Microphone }}
                show="muted"
              />
              <span className="lk-participant-name">
                {displayName}
                {participant.isLocal ? " (Bạn)" : ""}
              </span>
            </>
          )}
        </div>
        <FocusToggle trackRef={trackRef} className="lk-participant-metadata-item" />
      </div>
    </ParticipantTile>
  );
}

export interface SharedVideoRoomProps {
  token: string;
  serverUrl: string;
  video?: boolean;
  audio?: boolean;
  header?: React.ReactNode;
  statusBanner?: React.ReactNode;
  names?: Record<string, string>;
  avatars?: Record<string, string>;
  leaveLabel?: string;
  endLabel?: string;
  onLeave: () => Promise<void> | void;
  onEndAll?: () => Promise<void> | void;
  onDisconnected?: () => void;
  onError?: (error: Error) => void;
  children?: React.ReactNode;
}

function SharedVideoStage({
  header,
  statusBanner,
  leaveLabel = "Rời cuộc gọi",
  endLabel = "Kết thúc cuộc gọi",
  onLeave,
  onEndAll,
}: Pick<SharedVideoRoomProps, "header" | "statusBanner" | "leaveLabel" | "endLabel" | "onLeave" | "onEndAll">) {
  const room = useRoomContext();
  const layoutContext = useCreateLayoutContext();
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false },
  );
  const focusTracks = usePinnedTracks(layoutContext);
  const focusTrack = focusTracks[0];
  const lastAutoFocusedScreenShare = useRef<TrackReferenceOrPlaceholder | null>(null);

  useEffect(() => {
    const screenShareTracks = tracks
      .filter(isTrackReference)
      .filter(track => track.source === Track.Source.ScreenShare && track.publication.isSubscribed !== false);
    if (screenShareTracks.some(track => track.publication.isSubscribed) && !lastAutoFocusedScreenShare.current) {
      layoutContext.pin.dispatch?.({ msg: "set_pin", trackReference: screenShareTracks[0] });
      lastAutoFocusedScreenShare.current = screenShareTracks[0];
    } else if (
      lastAutoFocusedScreenShare.current &&
      !screenShareTracks.some(
        track => track.publication.trackSid === lastAutoFocusedScreenShare.current?.publication?.trackSid,
      )
    ) {
      layoutContext.pin.dispatch?.({ msg: "clear_pin" });
      lastAutoFocusedScreenShare.current = null;
    }
  }, [tracks, layoutContext.pin]);

  const [busyAction, setBusyAction] = useState<"leave" | "end" | null>(null);
  const actionLock = useRef(false);

  const triggerLeave = async () => {
    if (actionLock.current) return;
    actionLock.current = true;
    setBusyAction("leave");
    try {
      await onLeave();
      room.disconnect();
    } catch {
      actionLock.current = false;
      setBusyAction(null);
    }
  };

  const triggerEndAll = async () => {
    if (!onEndAll || actionLock.current) return;
    actionLock.current = true;
    setBusyAction("end");
    try {
      await onEndAll();
      room.disconnect();
    } catch {
      actionLock.current = false;
      setBusyAction(null);
    }
  };

  const carouselTracks = focusTrack
    ? tracks.filter(
        track =>
          !(track.participant.identity === focusTrack.participant.identity && track.source === focusTrack.source),
      )
    : [];

  return (
    <LayoutContextProvider value={layoutContext}>
      <div className="shared-video-shell">
        {header ? <div className="shared-video-header">{header}</div> : null}
        {statusBanner}
        <div className="shared-video-stage">
          {focusTrack ? (
            <div className="lk-focus-layout-wrapper" style={{ height: "100%" }}>
              <FocusLayoutContainer>
                <CarouselLayout tracks={carouselTracks}>
                  <AvatarParticipantTile />
                </CarouselLayout>
                <AvatarParticipantTile trackRef={focusTrack} />
              </FocusLayoutContainer>
            </div>
          ) : (
            <div className="lk-grid-layout-wrapper" style={{ height: "100%" }}>
              <GridLayout tracks={tracks}>
                <AvatarParticipantTile />
              </GridLayout>
            </div>
          )}
        </div>
        <footer className="shared-video-controls">
          <ControlBar
            variation="minimal"
            controls={{ microphone: true, camera: true, screenShare: true, chat: false, leave: false }}
            saveUserChoices={true}
          />
          <div className="shared-video-actions">
            {onEndAll ? (
              <button
                type="button"
                className="shared-video-end-btn"
                disabled={busyAction !== null}
                onClick={() => void triggerEndAll()}
              >
                {busyAction === "end" ? <Loader2 size={16} className="spinner" /> : <PhoneOff size={16} />}
                <span>{busyAction === "end" ? "Đang kết thúc…" : endLabel}</span>
              </button>
            ) : (
              <button
                type="button"
                className="shared-video-leave-btn"
                disabled={busyAction !== null}
                onClick={() => void triggerLeave()}
                title={leaveLabel}
              >
                {busyAction === "leave" ? <Loader2 size={16} className="spinner" /> : <PhoneOff size={16} />}
                <span>{busyAction === "leave" ? "Đang rời…" : leaveLabel}</span>
              </button>
            )}
          </div>
        </footer>
        <RoomAudioRenderer />
        <ConnectionStateToast />
      </div>
    </LayoutContextProvider>
  );
}

export function SharedVideoRoom({
  token,
  serverUrl,
  video = false,
  audio = true,
  header,
  statusBanner,
  names = {},
  avatars = {},
  leaveLabel,
  endLabel,
  onLeave,
  onEndAll,
  onDisconnected,
  onError,
  children,
}: SharedVideoRoomProps) {
  return (
    <LiveKitRoom
      token={token}
      serverUrl={serverUrl}
      connect={true}
      video={video}
      audio={audio}
      data-lk-theme="default"
      className="shared-video-room"
      onDisconnected={onDisconnected}
      onError={onError}
    >
      <CallIdentities.Provider value={{ names, avatars }}>
        <SharedVideoStage
          header={header}
          statusBanner={statusBanner}
          leaveLabel={leaveLabel}
          endLabel={endLabel}
          onLeave={onLeave}
          onEndAll={onEndAll}
        />
        {children}
      </CallIdentities.Provider>
    </LiveKitRoom>
  );
}

function ScopedCallRoom({
  callId,
  credentials,
  backHref,
  onRejoin,
}: {
  callId: string;
  credentials: RoomCredentials;
  backHref: string;
  onRejoin: () => void;
}) {
  const router = useRouter();
  const account = useCurrentAccount();
  const [canEnd, setCanEnd] = useState(
    () => Boolean(account?.id && credentials.call.host_id === account.id),
  );
  const [networkWarning, setNetworkWarning] = useState(false);
  const [callError, setCallError] = useState("");
  const [roomError, setRoomError] = useState("");
  const [roster, setRoster] = useState("");
  const endingRef = useRef(false);

  const conversationId = credentials.call.conversation_id;
  const { names, avatars } = useCallIdentities(conversationId, account, roster);
  const scoped = Boolean(conversationId && conversationId !== "00000000-0000-0000-0000-000000000000");

  const leaveCall = useCallback(
    async (endForAll = false) => {
      if (endingRef.current) return;
      endingRef.current = true;
      setCallError("");
      try {
        await requestApi(`/api/calls/${encodeURIComponent(callId)}/${endForAll ? "end" : "leave"}`, {
          method: "POST",
          privateData: true,
          maxRetries: 0,
        });
        router.replace(backHref);
      } catch (reason) {
        endingRef.current = false;
        setCallError(toUserMessage(reason));
        throw reason;
      }
    },
    [backHref, callId, router],
  );

  const syncCallStatus = useCallback(
    async (notifyIfStillOpen = false) => {
      if (endingRef.current) return;
      try {
        const result = await requestApi<{
          status?: string;
          can_end?: boolean;
          creator_id?: string;
          host_id?: string;
        }>(`/api/calls/${encodeURIComponent(callId)}`, { privateData: true, maxRetries: 0 });
        if (endingRef.current) return;
        const status = String(result.data.status ?? "").toLowerCase();
        if (status === "ended" || status === "rejected") {
          endingRef.current = true;
          router.replace(backHref);
          return;
        }
        setCanEnd(
          result.data.can_end === true ||
            (result.data.creator_id ?? result.data.host_id) === account?.id,
        );
        if (notifyIfStillOpen) {
          setRoomError("Kết nối phòng gọi đã bị gián đoạn. Bấm Thử lại để kết nối lại.");
        }
      } catch {
        if (notifyIfStillOpen && !endingRef.current) {
          setRoomError("Mất kết nối tới phòng gọi. Kiểm tra mạng và bấm Thử lại để kết nối lại.");
        }
      }
    },
    [account?.id, backHref, callId, router],
  );

  const handleRoomDisconnected = useCallback(() => {
    if (endingRef.current) return;
    void syncCallStatus(true);
  }, [syncCallStatus]);

  useEffect(() => {
    void syncCallStatus(false);

    const leaveOnUnload = () => {
      if (!endingRef.current) {
        void fetch(`/api/calls/${encodeURIComponent(callId)}/leave`, {
          method: "POST",
          credentials: "include",
          keepalive: true,
        }).catch(() => {});
      }
    };
    const offline = () => setNetworkWarning(true);
    const online = () => {
      setNetworkWarning(false);
      void syncCallStatus(false);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void syncCallStatus(false);
      }
    };
    window.addEventListener("pagehide", leaveOnUnload);
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      leaveOnUnload();
      window.removeEventListener("pagehide", leaveOnUnload);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [callId, syncCallStatus]);

  if (roomError) {
    return (
      <div className="shared-video-state">
        <ErrorState
          message={roomError}
          onRetry={() => {
            setRoomError("");
            onRejoin();
          }}
        />
        <button
          type="button"
          className="btn"
          onClick={() => {
            endingRef.current = true;
            router.replace(backHref);
          }}
          style={{ marginTop: 16 }}
        >
          Quay lại cuộc trò chuyện
        </button>
      </div>
    );
  }

  return (
    <SharedVideoRoom
      token={credentials.token}
      serverUrl={credentials.livekit_url}
      video={false}
      audio={true}
      names={{ ...names, ...(scoped ? { "*": "scoped" } : {}) }}
      avatars={avatars}
      statusBanner={
        <>
          {networkWarning && (
            <div className="shared-video-banner" role="status">
              <WifiOff size={16} />
              <span>Mất kết nối mạng. Đang thử kết nối lại…</span>
            </div>
          )}
          {callError && (
            <div className="shared-video-banner" role="alert">
              <span>{callError}</span>
            </div>
          )}
        </>
      }
      onLeave={() => leaveCall(false)}
      onEndAll={canEnd ? () => leaveCall(true) : undefined}
      onDisconnected={handleRoomDisconnected}
      onError={() =>
        setRoomError("Không thể kết nối camera, micro hoặc phòng gọi. Hãy kiểm tra quyền thiết bị và kết nối mạng.")
      }
    >
      <CallRosterSync onRoster={setRoster} />
    </SharedVideoRoom>
  );
}

function CallRosterSync({ onRoster }: { onRoster: (value: string) => void }) {
  const roster = useParticipants()
    .map(person => person.identity)
    .sort()
    .join(",");
  useEffect(() => {
    onRoster(roster);
  }, [onRoster, roster]);
  return null;
}

export function VideoRoom({ callId }: { callId: string }) {
  const router = useRouter();
  const account = useCurrentAccount();
  const [credentials, setCredentials] = useState<RoomCredentials | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  const messagePath = portalSection(account?.role ?? "CANDIDATE", "messages");
  const conversationId = credentials?.call.conversation_id;
  const backHref = conversationId ? `${messagePath}?chat=${encodeURIComponent(conversationId)}` : messagePath;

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
          const profile = await requestApi<{ fullName?: string; avatarUrl?: string }>(`/api/profile/${account.id}`, {
            privateData: true,
            signal: controller.signal,
            maxRetries: 0,
          });
          if (profile.data?.fullName?.trim()) displayName = profile.data.fullName.trim();
          if (profile.data?.avatarUrl) avatarUrl = profile.data.avatarUrl;
        } catch {
          /* fallback to email name */
        }
      }

      try {
        const response = await requestApi<RoomCredentials>(`/api/calls/${encodeURIComponent(callId)}/join`, {
          method: "POST",
          privateData: true,
          body: { display_name: displayName, avatar_url: avatarUrl },
          signal: controller.signal,
          maxRetries: 0,
        });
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
      <div className="shared-video-state">
        <ErrorState message={error} onRetry={() => setRevision(v => v + 1)} />
        <button type="button" className="btn" onClick={() => router.replace(backHrefRef.current)} style={{ marginTop: 16 }}>
          Quay lại cuộc trò chuyện
        </button>
      </div>
    );
  }

  if (!credentials) {
    return (
      <div className="shared-video-state" role="status" aria-label="Đang chuẩn bị phòng gọi…">
        <span className="home-transition-spinner" />
        <span style={{ fontSize: 13 }}>Đang chuẩn bị phòng gọi…</span>
      </div>
    );
  }

  return (
    <ScopedCallRoom
      callId={callId}
      credentials={credentials}
      backHref={backHref}
      onRejoin={() => setRevision(v => v + 1)}
    />
  );
}
