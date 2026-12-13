"use client";

import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Banknote,
  BriefcaseBusiness,
  CalendarDays,
  Clock3,
  MapPin,
  Trash2,
} from "lucide-react";
import { DataRegion } from "@/components/DataRegion";
import { InlineAlert } from "@/components/InlineAlert";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { RefreshButton } from "@/components/RefreshButton";
import { EmptyState, ErrorState, LoadingState, PageHeader, StatusBadge } from "@/components/ui";
import { jobTypeLabel } from "@/lib/recruitmentLabels";
import { ApiClientError, toUserMessage } from "../../../lib/apiClient";
import { bookmarkCardView } from "../../../lib/applicationDegradedStates";
import {
  getCandidateBookmarks,
  removeCandidateBookmark,
  type CandidateBookmark,
  type CandidateBookmarkJob,
} from "../../../lib/person2Api";
import styles from "./bookmarks.module.css";

function formatBookmarkSalary(job: CandidateBookmarkJob): string | null {
  if (job.isNegotiable) return "Lương thỏa thuận";
  const min = job.salaryMin ? Number(job.salaryMin) : null;
  const max = job.salaryMax ? Number(job.salaryMax) : null;
  const currency = (job.currency || "VND").toUpperCase();
  const fmt = (value: number) =>
    currency === "VND" && value >= 1_000_000
      ? `${Number((value / 1_000_000).toFixed(1))} triệu`
      : value.toLocaleString("vi-VN");
  if (min && max) return `${fmt(min)} – ${fmt(max)} ${currency}`;
  if (min) return `Từ ${fmt(min)} ${currency}`;
  if (max) return `Đến ${fmt(max)} ${currency}`;
  return null;
}

export default function CandidateBookmarksPage() {
  const [bookmarks, setBookmarks] = useState<CandidateBookmark[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [removing, setRemoving] = useState<string | null>(null);
  const [status, setStatus] = useState("");

  async function remove(jobId: string) {
    if (removing) return;
    setRemoving(jobId);
    setError("");
    setStatus("");
    try {
      await removeCandidateBookmark(jobId);
      setBookmarks((items) => items.filter((item) => item.jobId !== jobId));
      setStatus("Đã bỏ lưu việc làm.");
    } catch (reason) {
      setError(toUserMessage(reason));
    } finally {
      setRemoving(null);
    }
  }

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    getCandidateBookmarks(controller.signal)
      .then((response) => {
        if (active) {
          setBookmarks(response.data);
          setLoading(false);
        }
      })
      .catch((reason: unknown) => {
        if (active && !(reason instanceof ApiClientError && reason.code === "REQUEST_CANCELLED")) {
          setError(toUserMessage(reason));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [reloadKey]);

  return (
    <main className="stack">
      <PageHeader
        eyebrow="CƠ HỘI CỦA BẠN"
        title="Việc làm đã lưu"
        description="Xem lại những cơ hội bạn đã lưu để ứng tuyển."
        action={
          <div className="btn-group">
            <RefreshButton
              loading={loading}
              onClick={() => setReloadKey((value) => value + 1)}
            />
            <Link className="btn btn-primary" href="/candidate/jobs">
              Tìm thêm việc
            </Link>
          </div>
        }
      />
      {error ? (
        <ErrorState
          message={error}
          onRetry={() => setReloadKey((value) => value + 1)}
        />
      ) : null}
      {status ? <InlineAlert variant="success">{status}</InlineAlert> : null}
      {loading && !bookmarks.length ? (
        <LoadingState label="Đang tải việc làm đã lưu" />
      ) : null}
      {!loading && !error && bookmarks.length === 0 ? (
        <EmptyState
          title="Chưa lưu việc làm"
          description="Những tin bạn đánh dấu sẽ xuất hiện ở đây."
          href="/candidate/jobs"
          action="Khám phá việc làm"
        />
      ) : null}
      {bookmarks.length > 0 ? (
        <p className={styles.summaryCount} role="status">
          {bookmarks.length} việc làm đã lưu
        </p>
      ) : null}
      <DataRegion
        as="section"
        className={styles.list}
        loading={loading && bookmarks.length > 0}
        aria-label="Danh sách việc làm đã lưu"
      >
        {bookmarks.map((bookmark) => {
          const view = bookmarkCardView(bookmark);
          const canOpen = Boolean(view.available && bookmark.job?.exists);
          const salaryLabel = bookmark.job ? formatBookmarkSalary(bookmark.job) : null;
          const skills = (bookmark.job?.skills ?? []).slice(0, 5);
          const deadlineLabel = bookmark.job?.deadline
            ? new Date(bookmark.job.deadline).toLocaleDateString("vi-VN")
            : null;
          const savedLabel = new Date(bookmark.createdAt).toLocaleDateString("vi-VN");
          const isRemoving = removing === bookmark.jobId;

          return (
            <article className={styles.card} key={bookmark.id}>
              <div className={styles.header}>
                <div className={styles.titleGroup}>
                  <h2 className={styles.title}>
                    {canOpen ? (
                      <Link href={`/candidate/jobs/${bookmark.jobId}`}>{view.title}</Link>
                    ) : (
                      view.title
                    )}
                  </h2>
                  <p className={styles.savedDate}>
                    <CalendarDays size={13} aria-hidden="true" />
                    Lưu ngày {savedLabel}
                  </p>
                </div>
                <StatusBadge
                  tone={view.available ? (canOpen ? "success" : "warning") : "neutral"}
                >
                  {view.available ? (canOpen ? "Đang khả dụng" : "Đã đóng") : "Tạm gián đoạn"}
                </StatusBadge>
              </div>

              {!canOpen ? (
                <p className={styles.degradedNote}>{view.description}</p>
              ) : null}

              {bookmark.job ? (
                <div className={styles.metaRow} role="list" aria-label="Thông tin việc làm">
                  {salaryLabel ? (
                    <span className={styles.salaryItem} role="listitem">
                      <Banknote size={15} aria-hidden="true" />
                      {salaryLabel}
                    </span>
                  ) : null}
                  {bookmark.job.location ? (
                    <span className={styles.metaItem} role="listitem">
                      <MapPin size={15} aria-hidden="true" />
                      {bookmark.job.location}
                    </span>
                  ) : null}
                  {bookmark.job.jobType ? (
                    <span className={styles.metaItem} role="listitem">
                      <BriefcaseBusiness size={15} aria-hidden="true" />
                      {jobTypeLabel(bookmark.job.jobType)}
                    </span>
                  ) : null}
                  {deadlineLabel ? (
                    <span className={styles.metaItem} role="listitem">
                      <Clock3 size={15} aria-hidden="true" />
                      Hạn nộp {deadlineLabel}
                    </span>
                  ) : null}
                </div>
              ) : null}

              <div className={styles.footer}>
                <div className={styles.skills} role="list" aria-label="Kỹ năng yêu cầu">
                  {skills.map((skill) => (
                    <span className={styles.skillPill} role="listitem" key={skill}>
                      {skill}
                    </span>
                  ))}
                </div>
                <div className={styles.actions}>
                  <button
                    className="btn icon-circle-btn icon-circle-danger"
                    type="button"
                    disabled={removing !== null}
                    aria-busy={isRemoving}
                    aria-label="Bỏ lưu"
                    title="Bỏ lưu"
                    onClick={() => void remove(bookmark.jobId)}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                  {canOpen ? (
                    <Link
                      className="btn btn-primary"
                      href={`/candidate/jobs/${bookmark.jobId}`}
                    >
                      Xem việc làm
                      <ArrowUpRight size={15} aria-hidden="true" />
                    </Link>
                  ) : null}
                  {!view.available ? (
                    <button
                      className="btn"
                      type="button"
                      onClick={() => setReloadKey((value) => value + 1)}
                    >
                      Thử đồng bộ lại
                    </button>
                  ) : null}
                </div>
              </div>
            </article>
          );
        })}
      </DataRegion>
    </main>
  );
}
