"use client";

import { useEffect, useState } from "react";
import { requestApi } from "@/lib/apiClientCore";
import {
  endInterview,
  interviewScheduleError,
  joinInterviewRoom,
  leaveInterviewRoom,
  listApplicationInterviews,
  type JoinInterviewRoomResponse,
} from "@/lib/interviewApi";
import { useCurrentAccount } from "./SessionGate";
import { EmptyState, ErrorState, PageHeader } from "./ui";
import { SharedVideoRoom } from "./VideoRoom";

export function InterviewVideoRoom({
  interviewId,
  applicationId,
  onLeave,
  onEnd,
  returnLabel = "Rời phòng phỏng vấn",
}: {
  interviewId?: string;
  applicationId?: string;
  returnLabel?: string;
  onLeave: () => void;
  onEnd?: () => void;
}) {
  const account = useCurrentAccount();
  const isRecruiter = account?.role === "RECRUITER";
  const [credentials, setCredentials] = useState<JoinInterviewRoomResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [endError, setEndError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setCredentials(null);

    const connectRoom = async () => {
      try {
        let targetInterviewId = interviewId?.trim() || "";
        if (!targetInterviewId && applicationId) {
          const page = await listApplicationInterviews(applicationId, null, controller.signal);
          const activeOnline = page.data.items.find(
            iv => iv.mode === "ONLINE" && ["IN_PROGRESS", "CONFIRMED", "SCHEDULED"].includes(iv.status),
          );
          if (activeOnline) targetInterviewId = activeOnline.id;
        }

        if (!targetInterviewId) {
          setError("Chưa tìm thấy lịch phỏng vấn trực tuyến đang hoạt động cho hồ sơ này.");
          setLoading(false);
          return;
        }

        let displayName = account?.email
          ? account.email.split("@")[0]
          : account?.role === "RECRUITER"
            ? "Nhà tuyển dụng"
            : "Ứng viên";
        let avatarUrl = "";

        if (account?.role === "CANDIDATE" && account?.id) {
          try {
            const profile = await requestApi<{ fullName?: string; avatarUrl?: string }>(
              `/api/profile/${account.id}`,
              { privateData: true, signal: controller.signal, maxRetries: 0 },
            );
            if (profile.data?.fullName?.trim()) displayName = profile.data.fullName.trim();
            if (profile.data?.avatarUrl) avatarUrl = profile.data.avatarUrl;
          } catch {
            /* fallback to email */
          }
        }

        const res = await joinInterviewRoom(
          targetInterviewId,
          { display_name: displayName, avatar_url: avatarUrl },
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setCredentials(res.data);
        }
      } catch (e) {
        if (!controller.signal.aborted) {
          setError(interviewScheduleError(e));
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    void connectRoom();
    return () => controller.abort();
  }, [account?.email, account?.id, account?.role, applicationId, interviewId, reload]);

  if (loading) {
    return (
      <section className="card stack">
        <PageHeader title="Phòng phỏng vấn trực tuyến" />
        <div
          className="home-transition"
          role="status"
          aria-label="Đang kết nối vào phòng phỏng vấn video…"
          style={{ minHeight: 280, background: "transparent" }}
        >
          <span className="home-transition-spinner" />
        </div>
      </section>
    );
  }

  if (error || !credentials) {
    return (
      <section className="card stack">
        <PageHeader title="Phòng phỏng vấn trực tuyến" />
        <ErrorState
          message={error || "Không thể kết nối vào phòng phỏng vấn trực tuyến."}
          onRetry={() => setReload(v => v + 1)}
        />
        <div className="btn-group">
          <button className="btn" type="button" onClick={onLeave}>
            {returnLabel}
          </button>
        </div>
      </section>
    );
  }

  if (!credentials.token || !credentials.livekit_url) {
    return (
      <section className="card stack">
        <PageHeader title="Phòng phỏng vấn trực tuyến" />
        <EmptyState
          title="Chưa nhận được thông tin kết nối phòng phỏng vấn"
          description="Hãy thử kết nối lại hoặc kiểm tra trạng thái lịch phỏng vấn."
        />
        <div className="btn-group">
          <button className="btn" type="button" onClick={onLeave}>
            {returnLabel}
          </button>
        </div>
      </section>
    );
  }

  return (
    <SharedVideoRoom
      token={credentials.token}
      serverUrl={credentials.livekit_url}
      video={true}
      audio={true}
      leaveLabel={returnLabel}
      endLabel="Kết thúc phỏng vấn"
      statusBanner={
        endError ? (
          <div role="alert" style={{ padding: "8px 14px", background: "#fef2f2", color: "#991b1b", fontSize: 13 }}>
            {endError}
          </div>
        ) : undefined
      }
      header={
        <>
          <strong>Phòng phỏng vấn trực tuyến · Vòng {credentials.interview.roundNumber}</strong>
          <span>Phỏng vấn qua video</span>
        </>
      }
      onLeave={async () => {
        try {
          await leaveInterviewRoom(credentials.interview.id);
        } catch {
          /* ignore leave error */
        }
        onLeave();
      }}
      onEndAll={
        isRecruiter
          ? async () => {
              setEndError("");
              try {
                await endInterview(credentials.interview.id);
                (onEnd ?? onLeave)();
              } catch (cause) {
                setEndError(interviewScheduleError(cause));
                throw cause;
              }
            }
          : undefined
      }
      onDisconnected={onLeave}
    />
  );
}
