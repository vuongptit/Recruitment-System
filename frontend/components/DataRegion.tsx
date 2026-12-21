import type { HTMLAttributes, Ref } from "react";

/** The progress lane is outside the dimmed data and reserved even when idle. */
export function DataRegion({ loading, as: Tag = "div", children, table = false, contentRef, ...props }: HTMLAttributes<HTMLElement> & { loading: boolean; as?: "div" | "section"; table?: boolean; contentRef?: Ref<HTMLDivElement> }) {
  return <div className="data-region" data-refreshing={loading || undefined} data-table={table || undefined}>
    <div className="data-region-progress" role={loading ? "progressbar" : undefined} aria-label={loading ? "Đang cập nhật dữ liệu" : undefined} aria-hidden={!loading}><span /></div>
    <Tag {...props} ref={contentRef} aria-busy={loading} className={`data-region-content ${props.className ?? ""}`}>{children}</Tag>
  </div>;
}
