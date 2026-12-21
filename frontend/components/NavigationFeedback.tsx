"use client";

import NextLink from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, forwardRef, useContext, useState, useTransition, useEffect, useLayoutEffect, useSyncExternalStore, useRef, type ComponentProps, type ReactNode } from "react";
import { subscribeLoading, loadingCount, requestCount } from "@/lib/loadingProgress";
import { useDataEntrance } from "./useDataEntrance";
import { PageContentSkeleton } from "./RouteLoading";

const NavigationContext = createContext({ pending: false, destination: "", authPending: false, setAuthPending: (_value: boolean) => {}, navigate: null as null | ((href: string, replace?: boolean, scroll?: boolean) => void) });

export function useAuthNavigation() { return useContext(NavigationContext); }

export function useNavigationPathname() {
  const pathname = usePathname();
  const { pending, destination } = useContext(NavigationContext);
  return pending && destination ? destination.split(/[?#]/)[0] : pathname;
}

export function NavigationFeedback({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [destination, setDestination] = useState("");
  const [authPending, setAuthPending] = useState(false);
  function navigate(href: string, replace = false, scroll = true) {
    setDestination(href);
    startTransition(() => {
      if (replace) router.replace(href, { scroll });
      else router.push(href, { scroll });
    });
  }
  return <NavigationContext.Provider value={{ pending, destination, authPending, setAuthPending, navigate }}>
    <NavigationProgress pending={pending} destination={destination} />
    {children}
  </NavigationContext.Provider>;
}

// Keep the current route mounted until Next commits, but show immediate feedback.
export function NavigationContent({ children }: { children: ReactNode }) {
  const { pending, destination } = useContext(NavigationContext);
  const pathname = usePathname();
  const changingPage = pending && destination.split(/[?#]/)[0] !== pathname && !["/", "/recruiter"].includes(destination.split(/[?#]/)[0]);
  const [showRouteSkeleton, setShowRouteSkeleton] = useState(false);
  useEffect(() => {
    if (!changingPage) {
      setShowRouteSkeleton(false);
      return;
    }
    // Avoid flashing a second route-level skeleton when the destination chunk commits quickly.
    const timer = window.setTimeout(() => setShowRouteSkeleton(true), 120);
    return () => window.clearTimeout(timer);
  }, [changingPage, destination]);
  const contentRef = useRef<HTMLDivElement>(null);
  useDataEntrance(contentRef);
  useLayoutEffect(() => {
    if (!window.location.hash) contentRef.current?.closest<HTMLElement>("[data-page-scroll]")?.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [pathname]);
  const requests = useSyncExternalStore(subscribeLoading, requestCount, () => 0);
  const [userRefresh, setUserRefresh] = useState(false);
  useEffect(() => {
    if (!userRefresh || requests > 0) return;
    const timer = setTimeout(() => setUserRefresh(false), 180);
    return () => clearTimeout(timer);
  }, [userRefresh, requests]);
  return <div ref={contentRef} className="navigation-content" aria-busy={changingPage} data-user-refresh={userRefresh || undefined} onClickCapture={event => {
    const button = (event.target as HTMLElement).closest('button');
    const label = (button?.getAttribute('aria-label') || button?.textContent || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (button?.closest('[data-refresh-scope="local"]')) return;
    // Lists own their refetch feedback. Do not dim them a second time via the page shell.
    if (contentRef.current?.querySelector('.navigation-route:not([hidden]) .data-region')) return;
    if (button && !button.disabled && /lam moi|tai lai|tim kiem/.test(label)) setUserRefresh(true);
  }}>
    {showRouteSkeleton && <div key={destination} className="navigation-enter"><PageContentSkeleton pathname={destination} /></div>}
    <div className="navigation-route navigation-enter" hidden={showRouteSkeleton}>{children}</div>
  </div>;
}

export const NavigationLink = forwardRef<HTMLAnchorElement, ComponentProps<typeof NextLink>>(function NavigationLink({ onClick, ...props }, ref) {
  const { pending, destination, navigate } = useContext(NavigationContext);
  return <NextLink {...props} ref={ref} data-navigation-pending={pending && destination === props.href ? "true" : undefined} onClick={event => {
    onClick?.(event);
    if (!navigate || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || props.target && props.target !== "_self" || props.download || typeof props.href !== "string") return;
    const target = new URL(props.href, window.location.href);
    if (target.origin !== window.location.origin || target.pathname === window.location.pathname && target.search === window.location.search) return;
    event.preventDefault();
    navigate(target.pathname + target.search + target.hash, props.replace, props.scroll);
  }} />;
});

function NavigationProgress({ pending, destination }: { pending: boolean; destination: string }) {
  const requests = useSyncExternalStore(subscribeLoading, loadingCount, () => 0);
  const busy = pending || requests > 0;
  const [phase, setPhase] = useState("idle");
  useEffect(() => {
    let frame = 0; let nextFrame = 0;
    if (busy) {
      setPhase("reset");
      frame = requestAnimationFrame(() => { nextFrame = requestAnimationFrame(() => setPhase("loading")); });
    } else { setPhase(previous => previous === "idle" ? "idle" : "complete"); }
    return () => { cancelAnimationFrame(frame); cancelAnimationFrame(nextFrame); };
  }, [busy, destination]);
  useEffect(() => {
    if (phase !== "complete") return;
    const timer = setTimeout(() => setPhase("idle"), 300);
    return () => clearTimeout(timer);
  }, [phase]);
  return <div className="navigation-progress" data-phase={phase} aria-hidden="true"><span /></div>;
}
