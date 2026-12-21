"use client";
import { SegmentedTabs } from "@/components/SegmentedTabs";

import type { ApplicationStatus } from "@/lib/demoData";
import { APPLICATION_STATUSES } from "@/lib/applicationStateMachine";
import { applicationStatusLabel } from "@/lib/recruitmentLabels";
import styles from "./ApplicationStageFilter.module.css";



export function ApplicationStageFilter({ value, onChange, counts, disabled }: {
  value: "ALL" | ApplicationStatus;
  onChange: (value: "ALL" | ApplicationStatus) => void;
  counts?: Partial<Record<"ALL" | ApplicationStatus, number>>;
  disabled?: boolean;
}) {
  return <SegmentedTabs className={`${styles.filters} sliding-tabs-host`} aria-label="Lọc theo bước tuyển dụng" as="nav" activeKey={value}>
    
    {(["ALL", ...APPLICATION_STATUSES] as const).map((status) => <button key={status} type="button" disabled={disabled} className={value === status ? styles.selected : ""} aria-pressed={value === status} onClick={() => onChange(status)}>
      {status === "ALL" ? "Tất cả" : applicationStatusLabel(status)}{counts?.[status] !== undefined ? <span>{counts[status]}</span> : null}
    </button>)}
  </SegmentedTabs>;
}
