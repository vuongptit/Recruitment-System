"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Person1Gate } from "../../components/Person1Gate";
import "./admin.css";
export default function AdminLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/admin/login") return <>{children}</>;
  return <Person1Gate role="ADMIN">{children}</Person1Gate>;
}
