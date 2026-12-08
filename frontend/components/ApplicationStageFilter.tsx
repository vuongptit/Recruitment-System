"use client";

import type { ApplicationStatus } from "@/lib/demoData";
import { APPLICATION_STATUSES } from "@/lib/applicationStateMachine";
import { applicationStatusLabel } from "@/lib/recruitmentLabels";
import styles from "./ApplicationStageFilter.module.css";
import { History } from "lucide-react";

export function ApplicationStageFilter({ value, onChange, counts, disabled }: {
  value: "ALL" | ApplicationStatus;
  onChange: (value: "ALL" | ApplicationStatus) => void;
  counts?: Partial<Record<"ALL" | ApplicationStatus, number>>;
  disabled?: boolean;
}) {
  return <nav className={styles.filters} aria-label="Lọc theo bước tuyển dụng">
    {(["ALL", ...APPLICATION_STATUSES] as const).map((status) => <button key={status} type="button" disabled={disabled} className={value === status ? styles.selected : ""} aria-pressed={value === status} onClick={() => onChange(status)}>
      {status === "ALL" ? "Tất cả" : applicationStatusLabel(status)}{counts?.[status] !== undefined ? <span>{counts[status]}</span> : null}
    </button>)}
  </nav>;
}
