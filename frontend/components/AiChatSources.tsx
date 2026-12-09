import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { AI_CHAT_SOURCES, type AiChatSource } from "../lib/aiChatConversation";

export function AiChatSources({
  sources,
  className,
  onNavigate,
}: {
  sources?: readonly AiChatSource[];
  className: string;
  onNavigate?: () => void;
}) {
  if (!sources?.length) return null;
  return (
    <nav aria-label="Nguồn tham khảo">
      {sources.map((source) => {
        const { label, href } = AI_CHAT_SOURCES[source];
        return <Link key={source} href={href} className={className} onClick={onNavigate}>{label}</Link>;
      })}
    </nav>
  );
}
