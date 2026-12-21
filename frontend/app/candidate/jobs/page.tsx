import { JobSearchScreen } from "@/components/JobSearchScreen";

export default function CandidateJobsPage({ searchParams }: { searchParams?: Record<string, string | string[] | undefined> }) {
  return <JobSearchScreen searchParams={searchParams} />;
}
