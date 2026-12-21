import { JobDetailScreen } from "@/components/JobDetailScreen";

export default function CandidateJobDetailPage({ params, searchParams }: { params: { jobId: string }; searchParams: { source?: string; from?: string } }) {
  return <JobDetailScreen params={params} searchParams={searchParams} />;
}
