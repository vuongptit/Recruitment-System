"""PostgreSQL/pgvector access for match scoring."""

from __future__ import annotations

import logging
import math
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol
from uuid import UUID

import psycopg

logger = logging.getLogger(__name__)


class MatchStoreUnavailable(RuntimeError):
    """Raised when a match result cannot safely be read from the vector store."""


@dataclass(frozen=True, slots=True)
class MatchResult:
    score: float | None
    reason: str | None


class MatchRepository(Protocol):
    def calculate(self, cv_id: UUID, job_id: UUID) -> MatchResult: ...

    def calculate_batch(
        self, cv_id: UUID, job_ids: Sequence[UUID]
    ) -> dict[UUID, float]: ...


class ReadinessProbe(Protocol):
    def check(self) -> None: ...


class PsycopgMatchRepository:
    _MATCH_QUERY = """
        WITH cv AS (
            SELECT vector, model_name
            FROM ai.cv_embeddings
            WHERE cv_id = %s
        ),
        job AS (
            SELECT vector, model_name
            FROM ai.job_embeddings
            WHERE job_id = %s AND is_active
        )
        SELECT
            EXISTS (SELECT 1 FROM cv) AS cv_exists,
            EXISTS (SELECT 1 FROM job) AS job_exists,
            (SELECT model_name FROM cv) AS cv_model_name,
            (SELECT model_name FROM job) AS job_model_name,
            (
                SELECT 1.0 - ((cv.vector <=> job.vector) / 2.0)
                FROM cv CROSS JOIN job
            ) AS score
    """

    def __init__(
        self,
        database_url: str,
        *,
        connect_timeout_seconds: int,
        statement_timeout_ms: int,
    ) -> None:
        self._database_url = database_url
        self._connect_timeout_seconds = connect_timeout_seconds
        self._statement_timeout_ms = statement_timeout_ms

    def calculate(self, cv_id: UUID, job_id: UUID) -> MatchResult:
        try:
            with psycopg.connect(
                self._database_url,
                connect_timeout=self._connect_timeout_seconds,
            ) as connection:
                with connection.cursor() as cursor:
                    cursor.execute(
                        "SELECT set_config('statement_timeout', %s, true)",
                        (str(self._statement_timeout_ms),),
                    )
                    cursor.execute(self._MATCH_QUERY, (cv_id, job_id))
                    row = cursor.fetchone()
        except psycopg.Error as error:
            logger.warning(
                "AI match vector query failed (%s)",
                type(error).__name__,
            )
            raise MatchStoreUnavailable from error

        if row is None:
            raise MatchStoreUnavailable

        cv_exists, job_exists, cv_model_name, job_model_name, raw_score = row
        if not cv_exists and not job_exists:
            return MatchResult(
                score=None,
                reason="CV_AND_JOB_EMBEDDINGS_NOT_FOUND",
            )
        if not cv_exists:
            return MatchResult(score=None, reason="CV_EMBEDDING_NOT_FOUND")
        if not job_exists:
            return MatchResult(score=None, reason="JOB_EMBEDDING_NOT_FOUND")
        if cv_model_name != job_model_name:
            return MatchResult(score=None, reason="EMBEDDING_MODEL_MISMATCH")
        if raw_score is None:
            raise MatchStoreUnavailable

        score = float(raw_score)
        if not math.isfinite(score) or score < 0.0 or score > 1.0:
            raise MatchStoreUnavailable
        return MatchResult(score=score, reason=None)

    def calculate_batch(
        self, cv_id: UUID, job_ids: Sequence[UUID]
    ) -> dict[UUID, float]:
        """Read-only batch cosine similarity between one CV and up to 10 jobs."""
        unique_ids = list(dict.fromkeys(job_ids))[:10]
        if not unique_ids:
            return {}
        try:
            with psycopg.connect(
                self._database_url,
                connect_timeout=self._connect_timeout_seconds,
            ) as connection:
                with connection.cursor() as cursor:
                    cursor.execute(
                        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"
                    )
                    cursor.execute(
                        "SELECT set_config('statement_timeout', %s, true)",
                        (str(self._statement_timeout_ms),),
                    )
                    rows = cursor.execute(
                        """
                        WITH cv AS (
                            SELECT vector, model_name
                            FROM ai.cv_embeddings
                            WHERE cv_id = %s AND is_active
                        )
                        SELECT
                            j.job_id,
                            (1.0 - ((cv.vector <=> j.vector) / 2.0))::double precision AS score
                        FROM cv
                        JOIN ai.job_embeddings AS j
                          ON j.job_id = ANY(%s::uuid[])
                         AND j.is_active
                         AND j.model_name = cv.model_name
                        """,
                        (cv_id, unique_ids),
                    ).fetchall()
        except psycopg.Error as error:
            logger.warning(
                "AI batch match vector query failed (%s)",
                type(error).__name__,
            )
            return {}

        scores: dict[UUID, float] = {}
        for job_id, raw_score in rows:
            if isinstance(job_id, UUID) and raw_score is not None:
                score = float(raw_score)
                if math.isfinite(score) and 0.0 <= score <= 1.0:
                    scores[job_id] = score
        return scores

    def get_job_market_stats(
        self,
        *,
        location: str | None = None,
        query: str | None = None,
        job_type: str | None = None,
    ) -> dict[str, object] | None:
        """Read-only aggregate salary & count statistics on published CareerHub jobs."""
        predicates = [
            "j.status = 'PUBLISHED'",
            "j.is_suspended = FALSE",
            "j.deadline >= CURRENT_DATE",
        ]
        params: dict[str, object] = {}
        if location:
            predicates.append("j.location ILIKE %(location_like)s")
            escaped_loc = (
                location.replace("\\", "\\\\")
                .replace("%", "\\%")
                .replace("_", "\\_")
            )
            params["location_like"] = f"%{escaped_loc}%"
        if query:
            escaped_q = (
                query.replace("\\", "\\\\")
                .replace("%", "\\%")
                .replace("_", "\\_")
            )
            params["query_like"] = f"%{escaped_q}%"
            predicates.append(
                "(j.title ILIKE %(query_like)s "
                "OR j.description ILIKE %(query_like)s "
                "OR array_to_string(j.skills, ' ') ILIKE %(query_like)s)"
            )
        if job_type:
            predicates.append("j.job_type::text = %(job_type)s")
            params["job_type"] = job_type
        where_sql = " AND ".join(predicates)

        try:
            with psycopg.connect(
                self._database_url,
                connect_timeout=self._connect_timeout_seconds,
            ) as connection:
                with connection.cursor() as cursor:
                    cursor.execute(
                        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"
                    )
                    cursor.execute(
                        "SELECT set_config('statement_timeout', %s, true)",
                        (str(self._statement_timeout_ms),),
                    )
                    summary = cursor.execute(
                        f"""
                        SELECT
                            count(*)::int AS total_published,
                            count(*) FILTER (WHERE j.is_negotiable)::int AS negotiable_count,
                            count(*) FILTER (
                                WHERE NOT j.is_negotiable
                                  AND j.salary_min IS NOT NULL
                                  AND j.salary_max IS NOT NULL
                            )::int AS fixed_salary_count
                        FROM job.jobs AS j
                        WHERE {where_sql}
                        """,
                        params,
                    ).fetchone()
                    if summary is None:
                        return None
                    total_published, negotiable_count, fixed_salary_count = summary

                    currency_rows = cursor.execute(
                        f"""
                        SELECT
                            trim(j.currency) AS currency,
                            count(*)::int AS job_count,
                            round(avg((j.salary_min + j.salary_max) / 2.0))::bigint AS avg_salary,
                            min(j.salary_min)::bigint AS min_salary,
                            max(j.salary_max)::bigint AS max_salary
                        FROM job.jobs AS j
                        WHERE {where_sql}
                          AND NOT j.is_negotiable
                          AND j.salary_min IS NOT NULL
                          AND j.salary_max IS NOT NULL
                        GROUP BY trim(j.currency)
                        ORDER BY job_count DESC
                        """,
                        params,
                    ).fetchall()
        except psycopg.Error as error:
            logger.warning(
                "AI job market stats query failed (%s)",
                type(error).__name__,
            )
            return None

        by_currency = [
            {
                "currency": str(curr),
                "jobCount": int(cnt),
                "avgSalary": int(avg_sal),
                "minSalary": int(min_sal),
                "maxSalary": int(max_sal),
            }
            for curr, cnt, avg_sal, min_sal, max_sal in currency_rows
            if avg_sal is not None
        ]
        if total_published == 0:
            return {
                "hasData": False,
                "noDataReason": "NO_MATCHING_PUBLISHED_JOBS",
                "totalPublished": 0,
                "negotiableCount": 0,
                "fixedSalaryCount": 0,
                "byCurrency": [],
            }
        return {
            "hasData": bool(by_currency),
            "noDataReason": None if by_currency else "NO_FIXED_SALARY_DATA",
            "totalPublished": int(total_published),
            "negotiableCount": int(negotiable_count),
            "fixedSalaryCount": int(fixed_salary_count),
            "byCurrency": by_currency,
        }

    def check(self) -> None:
        try:
            with psycopg.connect(
                self._database_url,
                connect_timeout=self._connect_timeout_seconds,
            ) as connection:
                with connection.cursor() as cursor:
                    cursor.execute(
                        "SELECT set_config('statement_timeout', %s, true)",
                        (str(self._statement_timeout_ms),),
                    )
                    cursor.execute(
                        """
                        SELECT
                            EXISTS (
                                SELECT 1 FROM pg_extension
                                WHERE extname = 'vector'
                            ),
                            to_regclass('ai.cv_embeddings') IS NOT NULL,
                            to_regclass('ai.job_embeddings') IS NOT NULL,
                            to_regclass(
                                'ai.recommendation_generations'
                            ) IS NOT NULL
                        """
                    )
                    storage = cursor.fetchone()
                    if storage != (True, True, True, True):
                        raise MatchStoreUnavailable
                    cursor.execute(
                        """
                        SELECT
                            count(*) = 2
                            AND count(*) FILTER (
                                WHERE target_type IN ('JOBS', 'CVS')
                                  AND generation > 0
                            ) = 2
                        FROM ai.recommendation_generations
                        """
                    )
                    generations = cursor.fetchone()
                    cursor.execute(
                        """
                        SELECT count(*) = 4
                        FROM pg_trigger
                        WHERE NOT tgisinternal
                          AND tgenabled IN ('O', 'A')
                          AND tgfoid =
                            'ai.bump_recommendation_generation()'::regprocedure
                          AND (
                            (
                                tgrelid = 'ai.job_embeddings'::regclass
                                AND tgname =
                                  'job_embeddings_recommendation_generation'
                                AND tgtype = 29
                            )
                            OR (
                                tgrelid = 'ai.job_embeddings'::regclass
                                AND tgname =
                                  'job_embeddings_recommendation_truncate'
                                AND tgtype = 32
                            )
                            OR (
                                tgrelid = 'ai.cv_embeddings'::regclass
                                AND tgname =
                                  'cv_embeddings_recommendation_truncate'
                                AND tgtype = 32
                            )
                            OR (
                                tgrelid = 'ai.cv_embeddings'::regclass
                                AND tgname =
                                  'cv_embeddings_recommendation_generation'
                                AND tgtype = 29
                            )
                          )
                        """
                    )
                    triggers = cursor.fetchone()
        except psycopg.Error as error:
            logger.warning(
                "AI vector store readiness check failed (%s)",
                type(error).__name__,
            )
            raise MatchStoreUnavailable from error

        if generations != (True,) or triggers != (True,):
            raise MatchStoreUnavailable
