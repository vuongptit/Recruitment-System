import type { InputHTMLAttributes } from "react";

type MotionCheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

export function MotionCheckbox(props: MotionCheckboxProps) {
  return <span className="motion-checkbox">
    <input {...props} type="checkbox" />
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="m5 12 4 4L19 6" />
    </svg>
  </span>;
}
