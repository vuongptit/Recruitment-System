"use client";

import type { ComponentProps } from "react";
import { NavigationLink } from "./NavigationFeedback";
import { useCurrentAccount } from "./SessionGate";
import { publicJobSearchPath } from "@/lib/portalRoutes";

/** Public job discovery preserves the signed-in user's workspace and query. */
export function PublicJobLink({ href, ...props }: ComponentProps<typeof NavigationLink>) {
  const account = useCurrentAccount();
  const target = typeof href === "string" && /^\/candidate\/jobs(?:[/?#]|$)/.test(href)
    ? publicJobSearchPath(account?.role) + href.slice("/candidate/jobs".length) : href;
  return <NavigationLink {...props} href={target} />;
}
