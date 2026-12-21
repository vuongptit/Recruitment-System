"use client";

import { type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { SessionGate } from "@/components/SessionGate";

export default function PrivateLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/recruiter" || pathname === "/recruiter/login" || pathname === "/recruiter/register") return <>{children}</>;
  return <SessionGate role="RECRUITER">{children}</SessionGate>;
}
