"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useCurrentAccount } from "./SessionGate";
import { scopedDestination } from "@/lib/portalRoutes";
import { PageContentSkeleton } from "./RouteLoading";

export function LegacyPortalRedirect() {
  const account = useCurrentAccount();
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    if (account === undefined) return;
    const destination = scopedDestination(account?.role ?? "CANDIDATE", pathname) + window.location.search + window.location.hash;
    router.replace(account ? destination : `/login?returnTo=${encodeURIComponent(destination)}`);
  }, [account, pathname, router]);
  return <PageContentSkeleton pathname={pathname} />;
}
