import { StateFeedback } from "./StateFeedback";
import type { ReactNode } from "react";

export function PageHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <h1 className="page-title">{title}</h1>
        {description ? <p className="page-description">{description}</p> : null}
      </div>
      {action ? <div className="page-action">{action}</div> : null}
    </header>
  );
}

export { StatusBadge } from "./StatusBadge";

export function EmptyState({
  title,
  description,
  href,
  action,
}: {
  title: string;
  description: string;
  href?: string;
  action?: string;
}) {
  return <StateFeedback variant="empty" title={title} description={description} href={href} actionLabel={action} />;
}

export { LoadingState } from "./LoadingState";

export function ErrorState({
  message,
  onRetry,
  variant = "error",
}: {
  message: string;
  onRetry?: () => void;
  variant?: "error" | "inline-error";
}) {
  return <StateFeedback variant={variant} description={message} onRetry={onRetry} />;
}

export function Metric({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
      {detail ? <small>{detail}</small> : null}
    </div>
  );
}
