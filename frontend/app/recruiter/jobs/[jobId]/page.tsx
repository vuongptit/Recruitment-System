"use client";

import { RecruiterJobDetailWorkspace } from "../RecruiterJobDetailWorkspace";

export default function RecruiterJobPipelinePage({
  params,
}: {
  params: { jobId: string };
}) {
  return (
    <RecruiterJobDetailWorkspace
      jobId={params.jobId}
      initialTab="applications"
    />
  );
}
