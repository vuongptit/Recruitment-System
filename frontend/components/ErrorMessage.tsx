"use client";

import {
  forwardRef,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
} from "react";

export interface ErrorMessageProps extends HTMLAttributes<HTMLDivElement> {
  children?: ReactNode;
  /** Field messages sit directly below a control; form messages precede its actions. */
  kind?: "field" | "form";
  hint?: ReactNode;
}

type CollapsePhase = "hidden" | "entering" | "open" | "exiting";

const EXIT_DURATION_MS = 180;
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function hasVisiblePreviousSibling(node: HTMLElement): boolean {
  let prev = node.previousElementSibling;
  while (prev) {
    if (window.getComputedStyle(prev).display !== "none") return true;
    prev = prev.previousElementSibling;
  }
  return false;
}

function measureParentVerticalGap(node: HTMLDivElement | null): number {
  const parent = node?.parentElement;
  if (!parent || !node || !hasVisiblePreviousSibling(node)) return 0;
  const style = window.getComputedStyle(parent);
  const isVerticalFlex = style.display.includes("flex") && style.flexDirection.startsWith("column");
  const isGrid = style.display.includes("grid");
  if (!isVerticalFlex && !isGrid) return 0;
  const parsed = Number.parseFloat(style.rowGap);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/** Keeps the live-region element mounted while collapsing to zero height and gap when empty. */
export const ErrorMessage = forwardRef<HTMLDivElement, ErrorMessageProps>(function ErrorMessage(
  { children, hint, kind = "form", className, style, ...props },
  forwardedRef,
) {
  const localRef = useRef<HTMLDivElement | null>(null);
  const active = children !== null && children !== undefined && children !== false && children !== "";
  const hasHint = hint !== null && hint !== undefined && hint !== false && hint !== "";
  const visible = active || hasHint;

  const [phase, setPhase] = useState<CollapsePhase>(() => (visible ? "open" : "hidden"));
  const [collapseGap, setCollapseGap] = useState(0);
  const phaseRef = useRef<CollapsePhase>(phase);
  phaseRef.current = phase;
  const lastChildrenRef = useRef<ReactNode>(active ? children : null);
  const prevVisibleRef = useRef(visible);

  if (active) {
    lastChildrenRef.current = children;
  }

  useIsomorphicLayoutEffect(() => {
    const wasVisible = prevVisibleRef.current;
    prevVisibleRef.current = visible;
    if (visible === wasVisible) return;

    if (visible) {
      if (prefersReducedMotion() || phaseRef.current === "exiting") {
        setPhase("open");
        return;
      }
      setCollapseGap(measureParentVerticalGap(localRef.current));
      setPhase("entering");
      let frame2 = 0;
      const frame1 = requestAnimationFrame(() => {
        // Force style flush on the collapsed frame before transitioning to 1fr.
        void localRef.current?.offsetHeight;
        frame2 = requestAnimationFrame(() => {
          setPhase("open");
        });
      });
      return () => {
        cancelAnimationFrame(frame1);
        if (frame2) cancelAnimationFrame(frame2);
      };
    }

    if (prefersReducedMotion()) {
      lastChildrenRef.current = null;
      setCollapseGap(0);
      setPhase("hidden");
      return;
    }

    setCollapseGap(measureParentVerticalGap(localRef.current));
    setPhase("exiting");
    const timer = window.setTimeout(() => {
      lastChildrenRef.current = null;
      setPhase("hidden");
    }, EXIT_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [visible]);

  useEffect(() => {
    if (!active || kind !== "form" || phase !== "open") return;
    const frame = requestAnimationFrame(() => {
      const node = localRef.current;
      if (!node || node.closest("form")?.querySelector('[aria-invalid="true"]')) return;
      const bounds = node.getBoundingClientRect();
      if (bounds.height === 0) return;
      const container = node.closest("dialog, .workspace-main, main");
      const visibleRect = container?.getBoundingClientRect();
      if (
        bounds.top < Math.max(64, visibleRect?.top ?? 0) ||
        bounds.bottom > Math.min(window.innerHeight, visibleRect?.bottom ?? window.innerHeight)
      ) {
        node.scrollIntoView({
          behavior: prefersReducedMotion() ? "auto" : "smooth",
          block: "center",
        });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [active, kind, phase]);

  const mergedStyle: CSSProperties | undefined =
    collapseGap > 0
      ? ({
          ...style,
          "--em-collapse-margin": `${-collapseGap}px`,
        } as CSSProperties)
      : style;

  const content = active ? children : phase === "exiting" ? lastChildrenRef.current : null;

  return (
    <div
      {...props}
      ref={(node) => {
        localRef.current = node;
        if (typeof forwardedRef === "function") forwardedRef(node);
        else if (forwardedRef) forwardedRef.current = node;
      }}
      style={mergedStyle}
      className={["error-message", className].filter(Boolean).join(" ")}
      data-kind={kind}
      data-active={active || undefined}
      data-has-hint={hasHint || undefined}
      data-state={phase}
    >
      <div className="error-message-inner">
        <div className="error-message-content" aria-live="polite" aria-atomic="true">
          {content}
        </div>
        {!active && hasHint ? <div className="error-message-hint">{hint}</div> : null}
      </div>
    </div>
  );
});
