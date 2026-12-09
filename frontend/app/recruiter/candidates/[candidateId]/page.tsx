"use client";

import { useEffect, useRef, useState } from "react";
import { PageHeader, LoadingState } from "@/components/ui";
import { StateFeedback } from "@/components/StateFeedback";
import { ProfileSections } from "@/app/candidate/profile/ProfileSections";
import { ChatIdentityAvatar } from "@/components/ChatIdentityAvatar";
import { ExternalPlatformLink } from "@/components/ExternalPlatformLink";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { getRecruiterApplicationsFromApi } from "@/lib/person2Api";
import { openCandidateProfile, type RecruiterCandidateProfile } from "@/lib/person1Api";
import { toUserMessage } from "@/lib/apiClientCore";
import { StartChatButton } from "@/components/StartChatButton";

export default function CandidateProfileRecruiterViewPage({ params }: { params: { candidateId: string } }) {
  const [profile, setProfile] = useState<RecruiterCandidateProfile | null>(null);
  const [applicationId, setApplicationId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const view = useRef<{ candidateId: string; id: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    if (view.current?.candidateId !== params.candidateId) view.current = { candidateId: params.candidateId, id: crypto.randomUUID() };
    const requestViewId = view.current.id;
    setLoading(true); setError(""); setProfile(null); setApplicationId("");
    void (async () => {
      // Only inspect applications already authorized for this recruiter. The
      // profile endpoint rechecks ownership before returning any profile data.
      for (let page = 0; !controller.signal.aborted; page++) {
        const response = await getRecruiterApplicationsFromApi({ page, size: 100, sort: "APPLIED_AT_DESC" }, controller.signal);
        if (controller.signal.aborted) return;
        const application = response.data.find(item => item.candidateId === params.candidateId);
        if (application) {
          const result = await openCandidateProfile(application.id, requestViewId, controller.signal);
          if (!controller.signal.aborted) { setProfile(result.data); setApplicationId(application.id); }
          return;
        }
        const totalPages = Number(response.meta?.totalPages);
        if (!response.data.length || (Number.isFinite(totalPages) && totalPages > 0 ? page + 1 >= totalPages : response.data.length < 100)) return;
      }
    })().catch(reason => { if (!controller.signal.aborted) setError(toUserMessage(reason)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [params.candidateId, revision]);

  return <main>
    <PageHeader title="Hồ sơ ứng viên" action={applicationId && profile ? <div className="btn-group"><StartChatButton recipientId={params.candidateId} name={profile.fullName || "ứng viên"} /><Link className="btn btn-secondary" href={`/recruiter/applications/${applicationId}`}>Xem đơn ứng tuyển</Link></div> : undefined} />
    {loading ? <LoadingState label="Đang tải hồ sơ ứng viên" /> : error ? <StateFeedback variant="error" description={error} onRetry={() => setRevision(value => value + 1)} /> : profile ? <>
      <section className="card" style={{ display: "flex", alignItems: "center", gap: 16, padding: 24, marginBottom: 24 }}>
        <ChatIdentityAvatar size={64} identity={{ name: profile.fullName || "Ứng viên", imageUrl: profile.avatarUrl, description: "Ứng viên", kind: "CANDIDATE" }} />
        <div><h2>{profile.fullName || "Ứng viên"}</h2>{profile.headline && <p>{profile.headline}</p>}
          <nav aria-label="Liên kết cá nhân" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {[{ name: "GitHub", url: profile.githubUrl }, { name: "LinkedIn", url: profile.linkedinUrl }, { name: "Portfolio", url: profile.portfolioUrl }].map(link => link.url ? <ExternalPlatformLink key={link.name} href={link.url}>{link.name}</ExternalPlatformLink> : null)}
          </nav>
        </div>
      </section>
      <ProfileSections profile={profile} />
    </> : <StateFeedback variant="empty" title="Chưa có hồ sơ được chia sẻ" description="Bạn có thể xem hồ sơ khi ứng viên đã nộp đơn vào công ty của bạn." href="/recruiter/applications" actionLabel="Xem đơn ứng tuyển" />}
  </main>;
}
