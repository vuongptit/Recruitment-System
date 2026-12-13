"use client";

import { useEffect, useRef, useState } from "react";
import { Briefcase, CalendarDays, FileText } from "lucide-react";
import { PageHeader, LoadingState, StatusBadge } from "@/components/ui";
import { StateFeedback } from "@/components/StateFeedback";
import { ProfileSections, profileBlockOrder } from "@/app/candidate/profile/ProfileSections";
import { ChatIdentityAvatar } from "@/components/ChatIdentityAvatar";
import { ExternalPlatformLink } from "@/components/ExternalPlatformLink";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { RecruiterCvAccess } from "@/components/RecruiterCvAccess";
import { StartChatButton } from "@/components/StartChatButton";
import {
  getRecruiterApplicationsFromApi,
  type CandidateApplication,
} from "@/lib/person2Api";
import {
  openCandidateProfileById,
  type RecruiterCandidateProfile,
} from "@/lib/person1Api";
import { ApiClientError, toUserMessage } from "@/lib/apiClientCore";
import { applicationStatusLabel } from "@/lib/recruitmentLabels";

export default function CandidateProfileRecruiterViewPage({
  params,
}: {
  params: { candidateId: string };
}) {
  const [profile, setProfile] = useState<RecruiterCandidateProfile | null>(null);
  const [applications, setApplications] = useState<CandidateApplication[]>([]);
  const [missing, setMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const view = useRef<{ candidateId: string; id: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    if (view.current?.candidateId !== params.candidateId) {
      view.current = { candidateId: params.candidateId, id: crypto.randomUUID() };
    }
    const requestViewId = view.current.id;
    setLoading(true);
    setError("");
    setMissing(false);
    setProfile(null);
    setApplications([]);

    // 1. Load full candidate profile directly as recruiter (no application required)
    const loadProfile = openCandidateProfileById(
      params.candidateId,
      requestViewId,
      controller.signal,
    )
      .then((result) => {
        if (!controller.signal.aborted) {
          setProfile(result.data);
        }
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        if (reason instanceof ApiClientError && reason.code === "PROFILE_NOT_FOUND") {
          setMissing(true);
        } else {
          setError(toUserMessage(reason));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    // 2. Best-effort lookup of any applications submitted by this candidate to the recruiter's company
    const loadApplications = (async () => {
      const matched: CandidateApplication[] = [];
      for (let page = 0; !controller.signal.aborted && page < 5; page++) {
        const response = await getRecruiterApplicationsFromApi(
          { page, size: 100, sort: "APPLIED_AT_DESC" },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        for (const item of response.data) {
          if (item.candidateId === params.candidateId) {
            matched.push(item);
          }
        }
        const totalPages = Number(response.meta?.totalPages);
        if (
          !response.data.length ||
          (Number.isFinite(totalPages) && totalPages > 0
            ? page + 1 >= totalPages
            : response.data.length < 100)
        ) {
          break;
        }
      }
      if (!controller.signal.aborted) {
        setApplications(matched);
      }
    })().catch(() => {
      // Non-blocking: recruiter can still view full profile even without application access.
    });

    void Promise.all([loadProfile, loadApplications]);

    return () => controller.abort();
  }, [params.candidateId, revision]);

  const candidateName = profile?.fullName?.trim() || "Ứng viên";
  const hasDetails = Boolean(
    profile && (profile.summary || profileBlockOrder.some((key) => profile[key].length > 0)),
  );
  const socialLinks = profile
    ? [
        { name: "GitHub", url: profile.githubUrl },
        { name: "LinkedIn", url: profile.linkedinUrl },
        { name: "Portfolio", url: profile.portfolioUrl },
      ].filter((item): item is { name: string; url: string } => Boolean(item.url))
    : [];

  return (
    <main className="stack">
      <PageHeader
        title="Hồ sơ ứng viên"
        description="Xem thông tin nghề nghiệp đầy đủ và trao đổi trực tiếp với ứng viên."
        action={
          !profile || applications.length === 1 ? (
            <div className="btn-group">
              {!profile && !loading ? (
                <StartChatButton
                  recipientId={params.candidateId}
                  name={candidateName}
                  label="Chat ngay"
                  variant="primary"
                />
              ) : null}
              {applications.length === 1 ? (
                <Link
                  className="btn btn-secondary"
                  href={`/recruiter/applications/${applications[0].id}`}
                >
                  Xem đơn ứng tuyển
                </Link>
              ) : null}
            </div>
          ) : undefined
        }
      />

      {loading ? (
        <LoadingState label="Đang tải hồ sơ ứng viên" />
      ) : error ? (
        <StateFeedback
          variant="error"
          description={error}
          onRetry={() => setRevision((value) => value + 1)}
        />
      ) : missing ? (
        <StateFeedback
          variant="empty"
          title="Ứng viên chưa tạo hồ sơ cá nhân"
          description="Ứng viên này chưa cập nhật hồ sơ trên CareerHub. Bạn vẫn có thể nhắn tin trực tiếp để trao đổi."
        />
      ) : profile ? (
        <>
          <section
            className="card"
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 20,
              padding: 24,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 16, minWidth: 0 }}>
              <ChatIdentityAvatar
                size={72}
                identity={{
                  name: candidateName,
                  imageUrl: profile.avatarUrl,
                  description: "Ứng viên",
                  kind: "CANDIDATE",
                }}
              />
              <div style={{ minWidth: 0 }}>
                <h2 style={{ margin: 0 }}>{candidateName}</h2>
                {profile.headline ? (
                  <p style={{ margin: "6px 0 0", color: "var(--muted)" }}>{profile.headline}</p>
                ) : null}
                {socialLinks.length > 0 ? (
                  <nav
                    aria-label="Liên kết cá nhân"
                    style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}
                  >
                    {socialLinks.map((link) => (
                      <ExternalPlatformLink key={link.name} href={link.url}>
                        {link.name}
                      </ExternalPlatformLink>
                    ))}
                  </nav>
                ) : null}
              </div>
            </div>
            <StartChatButton
              recipientId={params.candidateId}
              name={candidateName}
              label="Chat ngay"
              variant="primary"
            />
          </section>

          {hasDetails ? (
            <ProfileSections profile={profile} />
          ) : (
            <section className="card" style={{ display: "flex", alignItems: "center", gap: 12, padding: 20 }}>
              <FileText size={20} aria-hidden="true" />
              <div>
                <strong>Chưa có thông tin nghề nghiệp chi tiết</strong>
                <p className="help" style={{ margin: "4px 0 0" }}>
                  Ứng viên chưa bổ sung kinh nghiệm, học vấn hoặc kỹ năng trên hồ sơ.
                </p>
              </div>
            </section>
          )}

          {applications.length > 0 ? (
            <section className="panel stack">
              <div className="section-head">
                <div>
                  <h2>Đơn ứng tuyển tại công ty bạn</h2>
                  <p className="help">
                    Ứng viên đã nộp {applications.length} hồ sơ vào các vị trí của công ty.
                  </p>
                </div>
                <span className="badge">{applications.length} đơn</span>
              </div>
              <div className="stack">
                {applications.map((app) => (
                  <article
                    key={app.id}
                    className="card"
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 14,
                      padding: 18,
                    }}
                  >
                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <strong style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <Briefcase size={15} aria-hidden="true" />
                        {app.jobTitle}
                      </strong>
                      <span
                        className="help"
                        style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                      >
                        <CalendarDays size={13} aria-hidden="true" />
                        Nộp ngày{" "}
                        {new Date(app.createdAt).toLocaleString("vi-VN", {
                          timeZone: "Asia/Ho_Chi_Minh",
                          hour: "2-digit",
                          minute: "2-digit",
                          day: "2-digit",
                          month: "2-digit",
                          year: "2-digit",
                        })}{" "}
                        · GMT+7
                      </span>
                    </div>
                    <div className="btn-group" style={{ alignItems: "center" }}>
                      <StatusBadge status={app.status}>
                        {applicationStatusLabel(app.status)}
                      </StatusBadge>
                      <RecruiterCvAccess applicationId={app.id} />
                      <Link className="btn" href={`/recruiter/applications/${app.id}`}>
                        Chi tiết đơn
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : null}
    </main>
  );
}
