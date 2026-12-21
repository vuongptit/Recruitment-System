"use client";

import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

export type InlineAlertVariant = "success" | "error" | "warning" | "info";

export interface InlineAlertProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  variant?: InlineAlertVariant;
  children: ReactNode;
  onClose?: () => void;
  closeLabel?: string;
}

const icons = { success: CheckCircle2, error: AlertCircle, warning: AlertTriangle, info: Info };

/** Inline feedback only; notification events retain their type-specific toast icons. */
export const InlineAlert = forwardRef<HTMLDivElement, InlineAlertProps>(function InlineAlert(
  { variant = "info", children, onClose, closeLabel = "Đóng thông báo", className, role, ...props }, ref,
) {
  const Icon = icons[variant];
  return <div {...props} ref={ref} className={["inline-alert", className].filter(Boolean).join(" ")} data-variant={variant} role={role ?? (variant === "error" || variant === "warning" ? "alert" : "status")} aria-atomic="true">
    <Icon className="inline-alert-icon" size={18} aria-hidden="true" />
    <div className="inline-alert-content">{children}</div>
    {onClose && <button className="inline-alert-close" type="button" onClick={onClose} aria-label={closeLabel} title={closeLabel}><X size={16} aria-hidden="true" /></button>}
  </div>;
});
