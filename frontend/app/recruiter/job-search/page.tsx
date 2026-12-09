import { JobSearchScreen } from "@/components/JobSearchScreen";

export default function RecruiterJobSearchPage({ searchParams }: { searchParams?: Record<string, string | string[] | undefined> }) {
  return <JobSearchScreen audience="RECRUITER" searchParams={searchParams} />;
}
