"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useCurrentAccount } from "./SessionGate";
import { useEffect, useState } from "react";

const FloatingChatWidget = dynamic(() => import("./FloatingChatWidget").then(module => module.FloatingChatWidget), { ssr: false });


export function DeferredAppTools() {
  const pathname = usePathname();
  const account = useCurrentAccount();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(() => setReady(true), { timeout: 1500 });
      return () => window.cancelIdleCallback(id);
    }
    const id = setTimeout(() => setReady(true), 500);
    return () => clearTimeout(id);
  }, []);
  const authPage = /^\/(?:login|register|signup|forgot-password|forrgot-password|reset-password|admin\/login|recruiter\/(?:login|register))\/?$/.test(pathname);
  if (!ready || authPage || !account || account.role === "ADMIN" || /^\/admin(?:\/|$)/.test(pathname)) {
    return null;
  }
  return <FloatingChatWidget />;
}
