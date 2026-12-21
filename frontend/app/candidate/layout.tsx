import type { ReactNode } from "react";
import { SessionGate } from "../../components/SessionGate";

export default function CandidateLayout({ children }: { children: ReactNode }) {
  return <SessionGate role="CANDIDATE" publicJobRoutes>{children}</SessionGate>;
}
