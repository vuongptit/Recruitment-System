"use client";

import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { useCallback, useEffect, useRef, useState } from "react";
import { EmptyState, LoadingState, StatusBadge } from "@/components/ui";
import { TransientRecoveryState } from "@/components/TransientRecoveryState";
import { isJobAcceptingApplications } from "@/lib/jobPresentation";
import { ApiClientError } from "../../../lib/apiClient";
import { CANDIDATE_RECOMMENDATION_DEBOUNCE_MS, candidateRecommendationEmptyView } from "../../../lib/candidateRecommendation";
import { getRecruiterCandidateRecommendations, type Job, type RecruiterCandidateRecommendationResult } from "../../../lib/person2Api";
import { InlineAlert } from "@/components/InlineAlert";

const CANDIDATE_LIMIT = 10;

export function RecruiterCandidateRecommendations({ job }: { job: Job }) {
  const [result, setResult] = useState<RecruiterCandidateRecommendationResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [failureCount, setFailureCount] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const pendingRef = useRef(false);
  const available = isJobAcceptingApplications(job);
  const retry = useCallback(() => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setReloadKey((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!available) return;
    let active = true;
    const controller = new AbortController();
    pendingRef.current = true;
    setLoading(true);
    setError(null);
    setResult(null);
    const timer = setTimeout(() => {
      getRecruiterCandidateRecommendations(job.id, { limit: CANDIDATE_LIMIT }, controller.signal)
        .then((response) => {
          if (!active) return;
          setResult(response.data);
          setFailureCount(0);
        })
        .catch((reason: unknown) => {
          if (!active || (reason instanceof ApiClientError && reason.code === "REQUEST_CANCELLED")) return;
          setError(reason);
          setFailureCount((value) => value + 1);
        })
        .finally(() => {
          if (active) { setLoading(false); pendingRef.current = false; }
        });
    }, CANDIDATE_RECOMMENDATION_DEBOUNCE_MS);
    return () => { active = false; clearTimeout(timer); controller.abort(); pendingRef.current = false; };
  }, [available, job.id, reloadKey]);

  const candidates = available && result?.jobId === job.id ? result.items.slice(0, CANDIDATE_LIMIT) : [];
  const empty = available && result?.jobId === job.id && candidates.length === 0 && result.reason ? candidateRecommendationEmptyView(result.reason) : null;
  return (
    <section className="panel" data-motion-item>
      <div className="section-head">
        <div><h2>Ứng viên gợi ý</h2><p className="help">Tối đa {CANDIDATE_LIMIT} ứng viên phù hợp nhất đã cho phép khám phá hồ sơ.</p></div>
        {candidates.length ? <span className="badge">{candidates.length} ứng viên</span> : null}
      </div>
      {!available ? <InlineAlert variant="info">Gợi ý ứng viên chỉ khả dụng khi tin đang công khai và còn hạn nhận hồ sơ.</InlineAlert> : null}
      {available && loading ? <LoadingState label="Đang tìm ứng viên phù hợp" /> : null}
      {available && error ? <TransientRecoveryState error={error} failureCount={failureCount} onRetry={retry} /> : null}
      {!loading && !error && empty ? <div><EmptyState title={empty.title} description={empty.description} />{empty.action === "EDIT_JOB" ? <Link className="btn" href={`/recruiter/jobs/${job.id}/edit`}>{empty.actionLabel}</Link> : <button className="btn" type="button" onClick={retry}>{empty.actionLabel}</button>}</div> : null}
      <div className="candidate-recommendation-grid">
        {candidates.map((candidate) => (
          <article className="card candidate-recommendation-card" key={candidate.candidateId}>
            <div className="section-head"><div><strong>{candidate.fullName}</strong><p className="help">{candidate.headline || "Chưa cập nhật giới thiệu"}</p></div><StatusBadge tone="success">{Math.round(candidate.score * 100)}% phù hợp</StatusBadge></div>
            <meter className="match-meter" min="0" max="1" value={candidate.score} aria-label={`Mức phù hợp của ${candidate.fullName}`} />
            <div className="chip-list">{candidate.skills.map((skill) => <span className="badge badge-neutral" key={skill}>{skill}</span>)}</div>
          </article>
        ))}
      </div>
    </section>
  );
}
