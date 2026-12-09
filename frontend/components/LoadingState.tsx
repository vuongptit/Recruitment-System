"use client";



export type SkeletonVariant = "rows" | "chat" | "form" | "cards" | "table";

export function SkeletonContent({ variant = "rows" }: { variant?: SkeletonVariant }) {
  return <div className={`data-skeleton data-skeleton-${variant}`} aria-hidden="true">
    {Array.from({ length: variant === "chat" ? 5 : variant === "form" ? 4 : 3 }, (_, row) =>
      <div className="data-skeleton-row" key={row}>
        {variant !== "form" && <span className="data-skeleton-icon" />}
        <div><span className="skeleton-line" /><span className="skeleton-line short" /></div>
        {variant === "table" && <span className="skeleton-line short" />}
      </div>)}
  </div>;
}

export function LoadingState({ label = "Đang tải dữ liệu", variant = "rows" }: { label?: string; variant?: SkeletonVariant }) {
  return <div className="loading-state" role="status" aria-live="polite">
    <SkeletonContent variant={variant} /><span>{label}</span>
  </div>;
}
