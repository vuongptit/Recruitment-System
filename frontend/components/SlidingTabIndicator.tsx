"use client";

import { useLayoutEffect, useRef } from "react";
import { beginLoading } from "@/lib/loadingProgress";

/** One shared pill follows the active button without animating layout dimensions. */
export function SlidingTabIndicator({ activeKey }: { activeKey: string }) {
  const previousKey = useRef(activeKey);
  const indicatorRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const indicator = indicatorRef.current;
    const host = indicator?.parentElement;
    if (!indicator || !host) return;

    const update = () => {
      const active = host.querySelector<HTMLElement>(
        ':scope > button[aria-selected="true"], :scope > button[aria-pressed="true"], :scope > button.is-active, :scope > button.active',
      );
      if (!active) {
        indicator.style.opacity = "0";
        return;
      }

      indicator.style.width = `${active.offsetWidth}px`;
      indicator.style.height = `${active.offsetHeight}px`;
      indicator.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
      indicator.style.opacity = "1";
    };

    let finishTab: (() => void) | undefined;
    let tabTimer: ReturnType<typeof setTimeout> | undefined;
    if (previousKey.current !== activeKey) {
      finishTab = beginLoading();
      tabTimer = setTimeout(finishTab, 180);
      previousKey.current = activeKey;
    }
    update();
    const frame = window.requestAnimationFrame(() => { indicator.dataset.ready = "true"; });
    const observer = new ResizeObserver(update);
    observer.observe(host);
    Array.from(host.children).filter(child => child !== indicator).forEach(child => observer.observe(child));
    return () => {
      if (tabTimer) clearTimeout(tabTimer);
      finishTab?.();
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [activeKey]);

  return <span ref={indicatorRef} className="sliding-tab-indicator" aria-hidden="true" data-ready="false" />;
}
