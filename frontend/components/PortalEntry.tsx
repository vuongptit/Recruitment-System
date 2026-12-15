"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useCurrentAccount } from "./SessionGate";
import { useAuthNavigation } from "./NavigationFeedback";
import { portalEntry, portalHome, PUBLIC_PORTAL_VIEW, PUBLIC_PORTAL_VIEW_PARAM, type AccountRole } from "@/lib/portalRoutes";

/** Send signed-in visitors to their workspace unless they requested the public landing. */
export function PortalEntry({ role, children }: { role: AccountRole; children: ReactNode }) {
  const account = useCurrentAccount();
  const router = useRouter();
  const pathname = usePathname();
  const { pending } = useAuthNavigation();
  const destination = account && (account.role !== role || role === "RECRUITER") ? portalHome(account.role) : null;
  // A deliberate navigation wins over the landing page's role redirect,
  // including while the optimistic workspace shell still holds this page.
  useEffect(() => {
    // A cached landing can briefly remain mounted after the URL commits.
    // Only redirect while this component still owns its public entry route.
    const requestedPublicView = new URLSearchParams(window.location.search).get(PUBLIC_PORTAL_VIEW_PARAM) === PUBLIC_PORTAL_VIEW;
    if (pathname === portalEntry(role) && destination && destination !== pathname && !pending && !requestedPublicView) router.replace(destination);
  }, [destination, pathname, pending, role, router]);
  return children;
}
