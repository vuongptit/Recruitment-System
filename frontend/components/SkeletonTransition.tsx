"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** Keep the actual loading frame mounted until its exit finishes. */
export function SkeletonTransition({ loading, skeleton, children }: { loading: boolean; skeleton: ReactNode; children: ReactNode }) {
  const [phase, setPhase] = useState<"loading" | "exiting" | "ready">(loading ? "loading" : "ready");
  const started = useRef(loading ? performance.now() : 0);
  useLayoutEffect(() => {
    if (loading) { started.current = performance.now(); setPhase("loading"); return; }
    if (phase !== "loading") return;
    if (performance.now() - started.current < 150 || matchMedia("(prefers-reduced-motion: reduce)").matches) { setPhase("ready"); return; }
    setPhase("exiting");
  }, [loading, phase]);
  useLayoutEffect(() => {
    if (phase !== "exiting") return;
    const timer = setTimeout(() => setPhase("ready"), 120);
    return () => clearTimeout(timer);
  }, [phase]);
  const showingSkeleton = loading || phase !== "ready";
  return <div className="skeleton-transition" data-phase={phase} aria-busy={showingSkeleton}>
    {showingSkeleton ? <div className="skeleton-transition-frame">{skeleton}</div> : children}
  </div>;
}
