"use client";

import { forwardRef, useEffect, useRef, type HTMLAttributes, type ReactNode } from "react";

export interface ErrorMessageProps extends HTMLAttributes<HTMLDivElement> {
  children?: ReactNode;
  /** Field messages sit directly below a control; form messages precede its actions. */
  kind?: "field" | "form";
  hint?: ReactNode;
}

/** Keep this mounted, including when empty, to reserve space and avoid replaying motion. */
export const ErrorMessage = forwardRef<HTMLDivElement, ErrorMessageProps>(function ErrorMessage(
  { children, hint, kind = "form", className, ...props }, forwardedRef,
) {
  const localRef = useRef<HTMLDivElement | null>(null);
  const active = children !== null && children !== undefined && children !== false && children !== "";
  useEffect(() => {
    if (!active || kind !== "form") return;
    const frame = requestAnimationFrame(() => {
      const node = localRef.current;
      if (!node || node.closest("form")?.querySelector('[aria-invalid="true"]')) return;
      const bounds = node.getBoundingClientRect();
      const container = node.closest("dialog, .workspace-main, main");
      const visible = container?.getBoundingClientRect();
      if (bounds.top < Math.max(64, visible?.top ?? 0) || bounds.bottom > Math.min(window.innerHeight, visible?.bottom ?? window.innerHeight)) {
        node.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [active, kind]);
  return <div {...props} ref={node => {
    localRef.current = node;
    if (typeof forwardedRef === "function") forwardedRef(node);
    else if (forwardedRef) forwardedRef.current = node;
  }} className={["error-message", className].filter(Boolean).join(" ")} data-kind={kind} data-active={active || undefined}>
    <div className="error-message-content" aria-live="polite" aria-atomic="true">{children}</div>
    {!active && hint ? <div className="error-message-hint">{hint}</div> : null}
  </div>;
});
