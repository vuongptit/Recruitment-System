"use client";

import { RecruiterJobDetailWorkspace } from "../../RecruiterJobDetailWorkspace";

export default function JobPreviewPage({
  params,
}: {
  params: { jobId: string };
}) {
  return (
    <RecruiterJobDetailWorkspace
      jobId={params.jobId}
      initialTab="details"
    />
  );
}
