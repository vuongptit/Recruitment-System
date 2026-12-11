"use client";

import { forwardRef, useRef, useState, type FormEvent, type FormHTMLAttributes } from "react";

type FormProps = Omit<FormHTMLAttributes<HTMLFormElement>, "onSubmit"> & {
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void | Promise<unknown>;
};

/** A native form with a synchronous submission lock; existing handlers own validation and data. */
export const Form = forwardRef<HTMLFormElement, FormProps>(function Form({ onSubmit, ...props }, ref) {
  const locked = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  return <form {...props} ref={ref} aria-busy={submitting || props["aria-busy"]} data-submitting={submitting || undefined} onSubmit={async event => {
    if (locked.current) { event.preventDefault(); return; }
    if (!onSubmit) return;
    locked.current = true;
    const form = event.currentTarget;
    try {
      const result = onSubmit(event);
      if (result && typeof result.then === "function") {
        setSubmitting(true);
        await result;
      }
    } finally {
      locked.current = false;
      setSubmitting(false);
      requestAnimationFrame(() => {
        if (!form.isConnected) return;
        const invalid = form.querySelector<HTMLElement>('[aria-invalid="true"]:not([aria-hidden="true"]):not([disabled])');
        invalid?.focus();
      });
    }
  }} />;
});
