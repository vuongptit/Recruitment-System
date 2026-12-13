"use client";

import { usePathname } from "next/navigation";

export type SkeletonVariant = "rows" | "chat" | "form" | "cards" | "table";

export function inferSkeletonVariant(pathname: string): SkeletonVariant {
  const cleanPath = (pathname || "").split(/[?#]/)[0];
  if (/messages/.test(cleanPath)) return "chat";
  if (/settings|profile|\/new|\/edit|\/offer/.test(cleanPath)) return "form";
  if (/notifications|applications|bookmarks/.test(cleanPath)) return "rows";
  if (/users|reports|recruiter\/jobs/.test(cleanPath)) return "table";
  return "cards";
}

export function SkeletonContent({ variant = "rows" }: { variant?: SkeletonVariant }) {
  if (variant === "cards") {
    return (
      <div className="data-skeleton data-skeleton-cards" aria-hidden="true">
        {[0, 1, 2].map((index) => (
          <div className="skeleton-card" key={index}>
            <span className="skeleton-line short" />
            <span className="skeleton-line" />
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className={`data-skeleton data-skeleton-${variant}`} aria-hidden="true">
      {Array.from({ length: variant === "chat" ? 5 : variant === "form" ? 4 : 3 }, (_, row) => (
        <div className="data-skeleton-row" key={row}>
          {variant !== "form" && <span className="data-skeleton-icon" />}
          <div>
            <span className="skeleton-line" />
            <span className="skeleton-line short" />
          </div>
          {variant === "table" && <span className="skeleton-line short" />}
        </div>
      ))}
    </div>
  );
}

export function LoadingState({
  label = "Đang tải dữ liệu",
  variant,
}: {
  label?: string;
  variant?: SkeletonVariant;
}) {
  const pathname = usePathname();
  const resolvedVariant = variant ?? inferSkeletonVariant(pathname);
  return (
    <div className="loading-state" role="status" aria-live="polite">
      <SkeletonContent variant={resolvedVariant} />
      <span>{label}</span>
    </div>
  );
}
