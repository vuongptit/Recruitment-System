import type { ReactNode } from "react";
import { AlertTriangle, Inbox } from "lucide-react";
import { NavigationLink as Link } from "./NavigationFeedback";
import { InlineAlert } from "./InlineAlert";

export type StateFeedbackProps = {
  variant: "error" | "empty" | "inline-error";
  title?: string;
  description?: string;
  icon?: ReactNode;
  onRetry?: () => void;
  retryDisabled?: boolean;
  actionLabel?: string;
  href?: string;
  children?: ReactNode;
};

export function StateFeedback({ variant, title, description, icon, onRetry, retryDisabled, actionLabel, href, children }: StateFeedbackProps) {
  if (variant === "inline-error") return <InlineAlert variant="error">
    {title && <strong>{title}</strong>}
    {description && <p>{description}</p>}
    {children}
    {onRetry ? <button className="state-feedback-action" type="button" disabled={retryDisabled} onClick={onRetry}>{actionLabel ?? "Tải lại"}</button>
      : href && actionLabel ? <Link className="state-feedback-action" href={href}>{actionLabel}</Link> : null}
  </InlineAlert>;
  const error = variant !== "empty";
  return <div className="state-feedback" data-variant={variant} role={error ? "alert" : "status"}>
    <span className="state-feedback-icon" aria-hidden="true">{icon ?? (error ? <AlertTriangle size={24} /> : <Inbox size={24} />)}</span>
    <div className="state-feedback-copy">
      <h3>{title ?? (error ? "Chưa tải được dữ liệu" : "Chưa có dữ liệu")}</h3>
      {description && <p>{description}</p>}
      {children}
    </div>
    {onRetry ? <button className="state-feedback-action" type="button" disabled={retryDisabled} onClick={onRetry}>{actionLabel ?? "Thử lại"}</button>
      : href && actionLabel ? <Link className="state-feedback-action" href={href}>{actionLabel}</Link> : null}
  </div>;
}
