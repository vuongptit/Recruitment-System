"use client";

import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { Briefcase, Building2, ChevronRight, MapPin, Wallet } from "lucide-react";
import {
  resolveAiChatJobDetailHref,
  type AiChatJobCard,
} from "../lib/aiChatConversation";
import type { AccountRole } from "../lib/portalRoutes";
import styles from "./AiChatJobCards.module.css";

export function AiChatJobCards({
  jobs,
  role = "CANDIDATE",
}: {
  jobs: readonly AiChatJobCard[];
  role?: AccountRole;
}) {
  if (!jobs.length) return null;

  return (
    <div className={styles.list} role="list" aria-label="Danh sách việc làm liên quan">
      {jobs.map((job) => (
        <Link
          key={job.id}
          href={resolveAiChatJobDetailHref(job.id, role)}
          className={styles.card}
        >
          <div className={styles.header}>
            <p className={styles.title}>{job.title}</p>
            {typeof job.matchScore === "number" ? (
              <span className={styles.matchBadge}>
                Phù hợp {job.matchScore}%
              </span>
            ) : null}
          </div>

          {job.companyName ? (
            <div className={styles.companyRow}>
              <Building2 size={13} className={styles.companyIcon} aria-hidden="true" />
              <span>{job.companyName}</span>
            </div>
          ) : null}

          <div className={styles.metaRow}>
            {job.salary ? (
              <span className={`${styles.chip} ${styles.salaryChip}`}>
                <Wallet size={12} aria-hidden="true" />
                {job.salary}
              </span>
            ) : null}
            {job.location ? (
              <span className={styles.chip}>
                <MapPin size={12} aria-hidden="true" />
                {job.location}
              </span>
            ) : null}
            {job.jobType ? (
              <span className={styles.chip}>
                <Briefcase size={12} aria-hidden="true" />
                {job.jobType}
              </span>
            ) : null}
          </div>

          <div className={styles.footer}>
            <span>Xem chi tiết</span>
            <ChevronRight size={14} aria-hidden="true" />
          </div>
        </Link>
      ))}
    </div>
  );
}
