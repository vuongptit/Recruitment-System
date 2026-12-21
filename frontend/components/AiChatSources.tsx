import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { resolveAiChatSourceLink, type AiChatSource } from "../lib/aiChatConversation";
import type { AccountRole } from "../lib/portalRoutes";

export function AiChatSources({
  sources,
  className,
  role = "CANDIDATE",
  onNavigate,
}: {
  sources?: readonly AiChatSource[];
  className: string;
  role?: AccountRole;
  onNavigate?: () => void;
}) {
  if (!sources?.length) return null;
  const resolved = sources
    .map((source) => {
      const target = resolveAiChatSourceLink(source, role);
      return target ? { source, ...target } : null;
    })
    .filter((item): item is { source: AiChatSource; label: string; href: string } => item !== null);
  if (!resolved.length) return null;
  return (
    <nav aria-label="Nguồn tham khảo">
      {resolved.map(({ source, label, href }) => (
        <Link key={source} href={href} className={className} onClick={onNavigate}>{label}</Link>
      ))}
    </nav>
  );
}
