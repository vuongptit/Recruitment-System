import { CompanyClientService } from './company-client.service';
import { HttpStatus, Injectable } from '@nestjs/common';
import { JobStatus, Prisma } from '@prisma/client';
import {
  AiRecommendationClientService,
  AiRecommendationCursorStaleError,
  AiRecommendationInvalidResponseError,
  AiRecommendationUnavailableError,
} from './ai-recommendation-client.service';
import { ApiException } from './common';
import {
  JobRecommendationFallbackReason,
  JobRecommendationItemDto,
  JobRecommendationQueryDto,
  JobRecommendationResultDto,
  JobRecommendationSource,
} from './job-recommendation.dto';
import { JobSearchItemDto } from './job-search.dto';
import {
  JobPreferenceState,
  JobRecommendationPreferences,
  ProfileRecommendationClientService,
  ProfileRecommendationUnavailableError,
} from './profile-recommendation-client.service';
import { PrismaService } from './prisma.service';

const RECOMMENDATION_JOB_SELECT = {
  id: true,
  companyId: true,
  title: true,
  description: true,
  salaryMin: true,
  salaryMax: true,
  isNegotiable: true,
  currency: true,
  location: true,
  jobType: true,
  experienceYears: true,
  skills: true,
  deadline: true,
  publishedAt: true,
} satisfies Prisma.JobSelect;

type RecommendationJob = Prisma.JobGetPayload<{
  select: typeof RECOMMENDATION_JOB_SELECT;
}>;

const LATEST_JOB_ORDER = [
  { publishedAt: { sort: 'desc' as const, nulls: 'last' as const } },
  { id: 'asc' as const },
] satisfies Prisma.JobOrderByWithRelationInput[];

const CV_SHORTLIST_LIMIT = 50;
const GENERIC_ROLE_WORDS = new Set(['nhan', 'vien', 'chuyen', 'ky', 'su', 'sinh', 'intern', 'junior', 'senior', 'hoc', 'student', 'staff']);

function normalizeMatchText(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd').replace(/\s+/g, ' ').trim();
}

function roleWords(value: string): string[] {
  return [...new Set((normalizeMatchText(value).match(/[\p{L}\p{N}+#]+/gu) ?? [])
    .filter(word => word.length >= 2 && !GENERIC_ROLE_WORDS.has(word)))];
}

@Injectable()
export class JobRecommendationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly profiles: ProfileRecommendationClientService,
    private readonly ai: AiRecommendationClientService,
    private readonly companies: CompanyClientService,
  ) {}

  isConfigured(): boolean {
    return this.ai.isConfigured();
  }

  async recommend(
    candidateId: string,
    authorization: string,
    query: JobRecommendationQueryDto,
    now = new Date(),
  ): Promise<JobRecommendationResultDto> {
    if (query.strategy === 'PROFILE_CV') {
      if (query.cursor !== undefined) this.throwCursorStale();
      return this.personalized(candidateId, authorization, query, now);
    }
    if (query.selectedCvId !== undefined) {
      throw new ApiException('VALIDATION_ERROR', 'CV selection requires PROFILE_CV', HttpStatus.BAD_REQUEST);
    }
    const isContinuation = query.cursor !== undefined;
    let cvId: string;
    try {
      const cv = await this.profiles.getPreferredCv(
        candidateId,
        authorization,
      );
      if (!cv) {
        if (isContinuation) this.throwCursorStale();
        return this.preferenceThenLatest(
          candidateId,
          authorization,
          query,
          JobRecommendationFallbackReason.NO_ACTIVE_CV,
          now,
        );
      }
      cvId = cv.cvId;
    } catch (error) {
      if (!(error instanceof ProfileRecommendationUnavailableError)) {
        throw error;
      }
      if (isContinuation) this.throwUnavailable();
      return this.preferenceThenLatest(
        candidateId,
        authorization,
        query,
        JobRecommendationFallbackReason.PROFILE_UNAVAILABLE,
        now,
      );
    }

    let recommendation;
    try {
      recommendation = await this.ai.recommendJobs(cvId, query);
    } catch (error) {
      if (error instanceof AiRecommendationCursorStaleError) {
        if (isContinuation) this.throwCursorStale();
        return this.preferenceThenLatest(
          candidateId,
          authorization,
          query,
          JobRecommendationFallbackReason.AI_RESPONSE_INVALID,
          now,
        );
      }
      if (error instanceof AiRecommendationInvalidResponseError) {
        if (isContinuation) this.throwUnavailable();
        return this.preferenceThenLatest(
          candidateId,
          authorization,
          query,
          JobRecommendationFallbackReason.AI_RESPONSE_INVALID,
          now,
        );
      }
      if (error instanceof AiRecommendationUnavailableError) {
        if (isContinuation) this.throwUnavailable();
        return this.preferenceThenLatest(
          candidateId,
          authorization,
          query,
          JobRecommendationFallbackReason.AI_UNAVAILABLE,
          now,
        );
      }
      throw error;
    }
    if (recommendation.items.length === 0) {
      if (recommendation.reason === null) {
        if (isContinuation) this.throwUnavailable();
        return this.preferenceThenLatest(
          candidateId,
          authorization,
          query,
          JobRecommendationFallbackReason.AI_RESPONSE_INVALID,
          now,
        );
      }
      if (isContinuation) this.throwCursorStale();
      return this.preferenceThenLatest(
        candidateId,
        authorization,
        query,
        JobRecommendationFallbackReason.AI_NOT_READY,
        now,
      );
    }

    const jobs = await this.prisma.job.findMany({
      select: RECOMMENDATION_JOB_SELECT,
      where: {
        ...await this.activeFilters(query, now),
        id: { in: recommendation.items.map(({ jobId }) => jobId) },
      },
    });
    const jobsById = new Map(jobs.map((job) => [job.id, job]));
    const items = recommendation.items.flatMap(({ jobId, score }) => {
      const job = jobsById.get(jobId);
      return job ? [this.toItem(job, score)] : [];
    });
    if (items.length === 0) {
      if (isContinuation) this.throwCursorStale();
      return this.preferenceThenLatest(
        candidateId,
        authorization,
        query,
        JobRecommendationFallbackReason.AI_RESULTS_STALE,
        now,
      );
    }
    return {
      items,
      nextCursor: recommendation.nextCursor,
      source: JobRecommendationSource.AI,
      fallbackReason: null,
    };
  }

  private async personalized(
    candidateId: string,
    authorization: string,
    query: JobRecommendationQueryDto,
    now: Date,
  ): Promise<JobRecommendationResultDto> {
    const tolerateProfileUnavailable = (error: unknown): null => {
      if (error instanceof ProfileRecommendationUnavailableError) return null;
      throw error;
    };
    const [profile, selection, active] = await Promise.all([
      this.profiles.getMatchingProfile(candidateId, authorization).catch(tolerateProfileUnavailable),
      this.profiles.getCvSelection(candidateId, authorization, query.selectedCvId).catch(tolerateProfileUnavailable),
      this.activeFilters(query, now),
    ]);
    const cv = selection?.selected;
    if (query.selectedCvId && !selection) this.throwUnavailable();
    if (query.selectedCvId && !cv) {
      throw new ApiException('CV_NOT_FOUND', 'The selected CV is not available', HttpStatus.NOT_FOUND);
    }
    const cvCandidates = cv ? await this.ai.recommendJobs(cv.cvId, { ...query, limit: CV_SHORTLIST_LIMIT })
      .catch((error: unknown) => {
        if (error instanceof AiRecommendationUnavailableError || error instanceof AiRecommendationInvalidResponseError || error instanceof AiRecommendationCursorStaleError) return null;
        throw error;
      }) : null;
    const scores = cvCandidates?.items ?? [];
    const profileSkills = profile?.skills ?? [];
    const skillNames = new Set(profileSkills.map(normalizeMatchText));
    const roles = (profile?.roles ?? []).map(roleWords).filter(words => words.length > 0);
    const cvJobs = scores.length ? await this.prisma.job.findMany({
      select: RECOMMENDATION_JOB_SELECT,
      where: { ...active, id: { in: scores.map(item => item.jobId) } },
    }) : [];
    const jobs = new Map(cvJobs.map(job => [job.id, job]));
    const limit = Math.min(10, query.limit);
    // The AI client validates descending scores. Preserve that order even if SQL returns rows out of order.
    const matchedItems: JobRecommendationItemDto[] = [];
    for (const { jobId, score } of scores) {
      const job = jobs.get(jobId);
      if (!job) continue;
      matchedItems.push(this.toItem(job, score));
      if (matchedItems.length === limit) break;
    }
    // Only fill the initial three cards. Expanded results must have a CV score.
    const remaining = Math.min(3, limit) - matchedItems.length;
    const supplementalJobs = remaining > 0 ? await this.prisma.job.findMany({
      select: RECOMMENDATION_JOB_SELECT,
      where: { ...active, id: { notIn: matchedItems.map(item => item.id) } },
      orderBy: LATEST_JOB_ORDER,
      take: remaining,
    }) : [];
    // Profile matches are annotations only, including on unscored recent listings.
    const items = [...matchedItems, ...supplementalJobs.map(job => this.toItem(job, null))].map(item => {
      const skills = [...new Map(item.skills.filter(skill => skillNames.has(normalizeMatchText(skill)))
        .map(skill => [normalizeMatchText(skill), skill])).values()];
      const title = new Set(roleWords(item.title));
      const role = roles.some(words => words.every(word => title.has(word)));
      return { ...item, match: { skills, role, cv: item.score !== null } };
    });
    return {
      items,
      nextCursor: null,
      source: matchedItems.length ? JobRecommendationSource.AI : JobRecommendationSource.LATEST,
      fallbackReason: cv ? null : JobRecommendationFallbackReason.NO_ACTIVE_CV,
      context: {
        cvTitle: cv?.title ?? null,
        selectedCvId: cv?.cvId ?? null,
        cvOptions: selection?.options ?? [],
        cvCompared: matchedItems.length > 0,
        profileCompletion: profile?.completion ?? null,
        profileSkills,
      },
    };
  }

  private throwCursorStale(): never {
    throw new ApiException(
      'RECOMMENDATION_CURSOR_STALE',
      'Recommendation cursor is stale',
      HttpStatus.CONFLICT,
    );
  }

  private throwUnavailable(): never {
    throw new ApiException(
      'RECOMMENDATION_UNAVAILABLE',
      'Recommendation service is temporarily unavailable',
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }

  private async latest(
    query: JobRecommendationQueryDto,
    fallbackReason: JobRecommendationFallbackReason,
    now: Date,
  ): Promise<JobRecommendationResultDto> {
    const jobs = await this.prisma.job.findMany({
      select: RECOMMENDATION_JOB_SELECT,
      where: await this.activeFilters(query, now),
      orderBy: LATEST_JOB_ORDER,
      take: query.limit,
    });
    return {
      items: jobs.map((job) => this.toItem(job, null)),
      nextCursor: null,
      source: JobRecommendationSource.LATEST,
      fallbackReason,
    };
  }

  private async preferenceThenLatest(
    candidateId: string,
    authorization: string,
    query: JobRecommendationQueryDto,
    fallbackReason: JobRecommendationFallbackReason,
    now: Date,
  ): Promise<JobRecommendationResultDto> {
    let preferences: JobRecommendationPreferences;
    try {
      preferences = await this.profiles.getJobPreferences(
        candidateId,
        authorization,
      );
    } catch (error) {
      if (!(error instanceof ProfileRecommendationUnavailableError)) {
        throw error;
      }
      return this.latest(query, fallbackReason, now);
    }

    if (preferences.state !== JobPreferenceState.ENABLED) {
      return this.latest(query, fallbackReason, now);
    }
    const preferenceFilters = this.preferenceFilters(preferences, query);
    if (preferenceFilters.length === 0) {
      return this.latest(query, fallbackReason, now);
    }

    const baseFilters = await this.activeFilters(query, now);
    const result = await this.prisma.$transaction(async (transaction) => {
      const matching = await transaction.job.findMany({
        select: RECOMMENDATION_JOB_SELECT,
        where: {
          AND: [baseFilters, { OR: preferenceFilters }],
        },
        orderBy: LATEST_JOB_ORDER,
        take: query.limit,
      });
      if (matching.length === query.limit) {
        return { jobs: matching, hasPreferenceMatch: true };
      }

      const matchingIds = matching.map(({ id }) => id);
      const latest = await transaction.job.findMany({
        select: RECOMMENDATION_JOB_SELECT,
        where: matchingIds.length === 0
          ? baseFilters
          : {
            AND: [baseFilters, { id: { notIn: matchingIds } }],
          },
        orderBy: LATEST_JOB_ORDER,
        take: query.limit - matching.length,
      });
      return {
        jobs: [...matching, ...latest],
        hasPreferenceMatch: matching.length > 0,
      };
    }, {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });

    return {
      items: result.jobs.map((job) => this.toItem(job, null)),
      nextCursor: null,
      source: result.hasPreferenceMatch
        ? JobRecommendationSource.PREFERENCES
        : JobRecommendationSource.LATEST,
      fallbackReason,
    };
  }

  private preferenceFilters(
    preferences: JobRecommendationPreferences,
    query: JobRecommendationQueryDto,
  ): Prisma.JobWhereInput[] {
    const filters: Prisma.JobWhereInput[] = preferences.targetRoles.map(
      (role) => ({
        title: {
          equals: role,
          mode: Prisma.QueryMode.insensitive,
        },
      }),
    );

    if (query.location === undefined) {
      filters.push(...preferences.preferredLocations.map((location) => ({
        location: {
          equals: location,
          mode: Prisma.QueryMode.insensitive,
        },
      })));
    }
    if (
      query.jobType === undefined &&
      preferences.preferredJobTypes.length > 0
    ) {
      filters.push({
        jobType: { in: [...preferences.preferredJobTypes] },
      });
    }
    if (
      query.salaryMin === undefined &&
      preferences.minimumSalary !== null
    ) {
      filters.push({
        OR: [
          { isNegotiable: true },
          {
            currency: 'VND',
            salaryMax: {
              gte: new Prisma.Decimal(preferences.minimumSalary),
            },
          },
        ],
      });
    }
    return filters;
  }

  private async activeFilters(
    query: JobRecommendationQueryDto,
    now: Date,
  ): Promise<Prisma.JobWhereInput> {
    const today = new Date(now);
    today.setUTCHours(0, 0, 0, 0);
    return {
      status: JobStatus.PUBLISHED,
      isSuspended: false,
      companyId: { notIn: await this.companies.suspendedCompanyIds() },
      deadline: { gte: today },
      ...(query.location !== undefined
        ? {
          location: {
            equals: query.location,
            mode: Prisma.QueryMode.insensitive,
          },
        }
        : {}),
      ...(query.salaryMin !== undefined
        ? {
          OR: [
            { isNegotiable: true },
            { salaryMax: { gte: query.salaryMin } },
          ],
        }
        : {}),
      ...(query.jobType !== undefined
        ? { jobType: query.jobType }
        : {}),
    };
  }

  private toItem(
    job: RecommendationJob,
    score: number | null,
  ): JobSearchItemDto {
    return {
      id: job.id,
      companyId: job.companyId,
      title: job.title,
      description: job.description,
      salaryMin: job.salaryMin?.toString() ?? null,
      salaryMax: job.salaryMax?.toString() ?? null,
      isNegotiable: job.isNegotiable,
      currency: job.currency,
      location: job.location,
      jobType: job.jobType,
      experienceYears: job.experienceYears,
      skills: job.skills,
      deadline: job.deadline.toISOString().slice(0, 10),
      publishedAt: job.publishedAt?.toISOString() ?? null,
      companyName: null,
      score,
    };
  }
}
