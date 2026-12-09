import type { ReactNode } from "react";

export function ApiSessionBoundary({ children }: { children: ReactNode }) {
  // Session changes update the route content without remounting the shared shell.
  return <>{children}</>;
}
