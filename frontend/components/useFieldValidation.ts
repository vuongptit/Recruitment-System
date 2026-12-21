"use client";

import { useState } from "react";

/** Validate on submit, then keep errors in sync with the fields the user edits. */
export function useFieldValidation(issues: Record<string, string | undefined>) {
  const [attempted, setAttempted] = useState(false);
  const error = (id: string) => attempted ? issues[id] || "" : "";
  return {
    error,
    validate() {
      setAttempted(true);
      return !Object.values(issues).some(Boolean);
    },
    reset() { setAttempted(false); },
    props(id: string, help?: string) {
      return {
        "aria-invalid": !!error(id),
        "aria-describedby": [help, error(id) ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined,
      };
    },
  };
}
