"use client";
import { DataRegion } from "@/components/DataRegion";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { useEffect, useState } from "react";
import { Person1Gate } from "@/components/Person1Gate";
import { ErrorState, Metric, PageHeader } from "@/components/ui";
import { SkeletonContent } from "@/components/LoadingState";
import { requestApi, toUserMessage } from "../../../lib/apiClient";
import type { InterviewPage } from "../../../lib/interviewApi";
import { getApplications, getCandidateBookmarks } from "../../../lib/person2Api";
import { ArrowRight, Bookmark, MapPin } from "lucide-react";
import type { CandidateBookmark } from "../../../lib/person2Api";

function Dashboard() {
  const [counts, setCounts] = useState<{
    saved: number;
    applied: number;
    interviews: string;
    recentSaved: CandidateBookmark[];
  } | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    Promise.all([
      getCandidateBookmarks(controller.signal),
      getApplications(undefined, controller.signal),
      requestApi<InterviewPage>("/api/interviews/my", {
        privateData: true,
        signal: controller.signal,
        query: { period: "UPCOMING", limit: 20 },
      }),
    ])
      .then(([saved, applied, interviews]) => {
        if (!controller.signal.aborted) {
          setCounts({
            saved: saved.data.length,
            applied: applied.data.length,
            interviews: `${interviews.data.items.length}${interviews.data.nextCursor ? "+" : ""}`,
            recentSaved: saved.data
              .filter((item) => item.job?.exists)
              .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
              .slice(0, 3),
          });
        }
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setError(toUserMessage(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [reload]);

  return (
    <main className="candidate-dashboard">
      <PageHeader
        eyebrow="ỨNG VIÊN · TỔNG QUAN"
        title="Tổng quan ứng viên"
        description="Theo dõi tiến trình tìm việc và các cơ hội đang quan tâm."
        action={
          <Link className="btn btn-primary" href="/candidate/jobs">
            Tìm việc phù hợp
          </Link>
        }
      />
      {error ? (
        <ErrorState
          variant={counts ? "inline-error" : "error"}
          message={error}
          onRetry={() => setReload((n) => n + 1)}
        />
      ) : null}
      {!counts && !error ? (
        <div role="status" aria-live="polite" aria-label="Đang tải tổng quan ứng viên">
          <div className="route-loading-grid" style={{ marginTop: 0 }} aria-hidden="true">
            {[0, 1, 2].map((index) => (
              <div className="skeleton-card" key={index} style={{ padding: 20 }}>
                <span className="skeleton-line short" style={{ height: 12, marginBottom: 12 }} />
                <span className="skeleton-line" style={{ width: "36%", height: 24 }} />
              </div>
            ))}
          </div>
          <section className="panel saved-jobs-panel">
            <div className="section-head saved-jobs-heading">
              <div>
                <p className="eyebrow">CƠ HỘI BẠN ĐANG THEO DÕI</p>
                <h2>Việc đã lưu gần đây</h2>
              </div>
              <Link className="saved-jobs-all" href="/candidate/bookmarks">
                Xem tất cả <ArrowRight size={15} />
              </Link>
            </div>
            <SkeletonContent variant="rows" />
          </section>
        </div>
      ) : counts ? (
        <>
          <DataRegion
            loading={loading && !!counts}
            as="section"
            className="metric-grid metric-grid-3"
            aria-label="Thống kê của tôi"
          >
            <Link className="metric-link" href="/candidate/bookmarks">
              <Metric label="Việc đã lưu" value={String(counts.saved)} />
              <ArrowRight className="metric-arrow" size={17} aria-hidden="true" />
            </Link>
            <Link className="metric-link" href="/candidate/applications">
              <Metric label="Hồ sơ đã nộp" value={String(counts.applied)} />
              <ArrowRight className="metric-arrow" size={17} aria-hidden="true" />
            </Link>
            <Link className="metric-link" href="/candidate/interviews">
              <Metric label="Phỏng vấn sắp tới" value={counts.interviews} />
              <ArrowRight className="metric-arrow" size={17} aria-hidden="true" />
            </Link>
          </DataRegion>
          <section className="panel saved-jobs-panel">
            <div className="section-head saved-jobs-heading">
              <div>
                <p className="eyebrow">CƠ HỘI BẠN ĐANG THEO DÕI</p>
                <h2>Việc đã lưu gần đây</h2>
              </div>
              <Link className="saved-jobs-all" href="/candidate/bookmarks">
                Xem tất cả <ArrowRight size={15} />
              </Link>
            </div>
            {counts.recentSaved.length === 0 ? (
              <p className="saved-jobs-empty">Các tin bạn lưu sẽ xuất hiện ở đây.</p>
            ) : (
              <div className="saved-jobs-list">
                {counts.recentSaved.map((bookmark) => (
                  <Link
                    className="saved-job"
                    href={`/candidate/jobs/${bookmark.jobId}`}
                    key={bookmark.id}
                  >
                    <span className="saved-job-icon">
                      <Bookmark size={17} aria-hidden="true" />
                    </span>
                    <span className="saved-job-copy">
                      <strong>{bookmark.job?.title ?? "Tin tuyển dụng"}</strong>
                      <span>
                        {bookmark.job?.location ? (
                          <>
                            <MapPin size={14} aria-hidden="true" />
                            {bookmark.job.location}
                          </>
                        ) : (
                          "Đã lưu vào danh sách của bạn"
                        )}
                      </span>
                    </span>
                    <ArrowRight className="saved-job-arrow" size={17} aria-hidden="true" />
                  </Link>
                ))}
              </div>
            )}
          </section>
        </>
      ) : null}
    </main>
  );
}

export default function CandidateDashboardPage() {
  return (
    <Person1Gate role="CANDIDATE">
      <Dashboard />
    </Person1Gate>
  );
}
