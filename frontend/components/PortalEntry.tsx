"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useCurrentAccount } from "./SessionGate";
import { useAuthNavigation } from "./NavigationFeedback";
import { portalEntry, portalHome, type AccountRole } from "@/lib/portalRoutes";

/** Public entry points never show another role's landing to a signed-in user. */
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
    if (pathname === portalEntry(role) && destination && destination !== pathname && !pending) router.replace(destination);
  }, [destination, pathname, pending, role, router]);
  return children;
}
