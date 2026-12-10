"use client";

import { MessagesSkeleton } from "./ChatSkeleton";
import { usePathname } from "next/navigation";
import { SkeletonContent, type SkeletonVariant } from "./LoadingState";

export interface PageContentSkeletonProps { pathname?: string }

export function PageContentSkeleton({ pathname: requestedPathname }: PageContentSkeletonProps) {
  const currentPathname = usePathname();
  const pathname = requestedPathname ?? currentPathname;
  const cleanPath = pathname.split(/[?#]/)[0];
  if (
    /^\/(?:login|register|signup|forgot-password|forrgot-password|reset-password|admin\/login|recruiter\/(?:login|register))\/?$/.test(cleanPath) ||
    /\/(?:calls\/|interviews(?:\/|$)|applications\/[^/]+\/interview(?:\/|$))/.test(cleanPath)
  ) {
    return <main className="home-transition" role="status" aria-label="Đang tải trang"><span className="home-transition-spinner" /></main>;
  }
  if (pathname === "/" || pathname === "/recruiter") return null;
  const jobSearch = /^\/(?:candidate\/jobs|recruiter\/job-search)\/?$/.test(pathname);
  if (jobSearch || /^\/candidate\/profile\/cvs\/?$/.test(pathname)) return <section className="route-loading route-loading-library" data-loading-path={pathname} role="status" aria-label="Đang tải nội dung" aria-busy="true">
    <span className="skeleton-line skeleton-title" /><span className="skeleton-line short" />
    {jobSearch ? <div className="skeleton-card route-loading-search"><span className="skeleton-line" /><span className="skeleton-line short" /></div> : null}
    <div className={jobSearch ? "route-loading-job-layout" : undefined}>
      {jobSearch && <aside className="route-loading-job-filter" aria-hidden="true"><strong>Bộ lọc</strong><p>Hình thức làm việc</p><span>Tất cả</span><span>Toàn thời gian</span><span>Bán thời gian</span><span>Thực tập</span><span>Làm việc từ xa</span><p>Kinh nghiệm</p><span>Tất cả</span><span>Không yêu cầu</span><span>1 năm</span><span>2 năm</span><p>Mức lương (triệu VNĐ)</p></aside>}
      <div><div className="route-loading-filters"><span className="skeleton-line" /><span className="skeleton-line" /><span className="skeleton-line" /></div>
      <div className="route-loading-grid">{[0,1,2,3,4,5].map(index => <div className="skeleton-card route-loading-library-card" key={index}><div className="route-loading-card-heading"><span className="skeleton-line route-loading-avatar" /><div><span className="skeleton-line" /><span className="skeleton-line short" /></div></div><span className="skeleton-line short" /></div>)}</div></div>
    </div>
  </section>;
  const variant: SkeletonVariant = /messages/.test(pathname) ? "chat"
    : /settings|profile|\/new|\/edit/.test(pathname) ? "form"
    : /notifications|applications|bookmarks/.test(pathname) ? "rows"
    : /users|reports|recruiter\/jobs/.test(pathname) ? "table" : "cards";
  if (variant === "chat") return <MessagesSkeleton />;
  return <section className="route-loading" data-loading-path={pathname.split(/[?#]/)[0]} role="status" aria-label="Đang tải trang" aria-live="polite">
    <span className="skeleton-line skeleton-title" /><span className="skeleton-line short" />
    {variant === "cards" ? <><div className="route-loading-grid">{[0,1,2].map(i => <div className="skeleton-card" key={i}><span className="skeleton-line short" /><span className="skeleton-line" /></div>)}</div><div className="skeleton-card skeleton-panel"><SkeletonContent /></div></>
      : <div className={`skeleton-card skeleton-panel route-skeleton-${variant}`}><SkeletonContent variant={variant} /></div>}
    <span className="sr-only">Đang tải nội dung, vui lòng đợi.</span>
  </section>;
}

export const RouteLoading = PageContentSkeleton;
