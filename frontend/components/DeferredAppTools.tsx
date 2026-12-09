"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useCurrentAccount } from "./SessionGate";

const FloatingChatWidget = dynamic(() => import("./FloatingChatWidget").then(module => module.FloatingChatWidget), { ssr: false });


export function DeferredAppTools() {
  const pathname = usePathname();
  const account = useCurrentAccount();
  const authPage = /^\/(?:login|register|signup|forgot-password|forrgot-password|reset-password|admin\/login|recruiter\/(?:login|register))\/?$/.test(pathname);
  return <>
    {!authPage && account?.role === "CANDIDATE" && <FloatingChatWidget />}
    
  </>;
}
