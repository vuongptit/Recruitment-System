"use client";
import { RefreshCw } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";

export function RefreshButton({
  loading = false,
  disabled,
  iconOnly = true,
  className = "",
  "aria-label": label = "Làm mới",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean; iconOnly?: boolean }) {
  return (
    <button
      {...props}
      type="button"
      className={["btn refresh-button", iconOnly ? "icon-only" : "", className].filter(Boolean).join(" ")}
      disabled={disabled || loading}
      aria-label={label}
      title={props.title ?? label}
      aria-busy={loading}
    >
      <RefreshCw size={16} aria-hidden="true" />
      {!iconOnly && <span>Làm mới</span>}
    </button>
  );
}
