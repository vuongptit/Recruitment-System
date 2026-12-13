#!/usr/bin/env python3
"""Reconcile job.jobs with Elasticsearch (job_index_sync) and pgvector (job_event_outbox -> Kafka -> ai.job_embeddings).

Safe & idempotent: uses the authoritative outbox and index-sync pipelines of job-search-service
rather than writing raw vectors or bypassing Elasticsearch mapping rules.
"""

from __future__ import annotations

import argparse
import json
import os
import time
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

import psycopg


def _build_outbox_payload(
    *,
    event_id: UUID,
    action: str,
    job_id: UUID,
    company_id: UUID,
    title: str,
    description: str,
    skills: list[str],
    location: str,
    status: str,
    occurred_at: datetime,
    aggregate_version: int,
    requirements: str,
    salary_min: Decimal | None,
    salary_max: Decimal | None,
    job_type: str,
) -> dict[str, Any]:
    iso_ts = occurred_at.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    return {
        "event_id": str(event_id),
        "action": action,
        "job_id": str(job_id),
        "company_id": str(company_id),
        "title": title,
        "description": description,
        "skills": list(skills or []),
        "location": location,
        "status": status,
        "occurred_at": iso_ts,
        "schema_version": 1,
        "aggregate_version": aggregate_version,
        "requirements": requirements,
        "salary_min": f"{salary_min:.2f}" if salary_min is not None else None,
        "salary_max": f"{salary_max:.2f}" if salary_max is not None else None,
        "job_type": job_type,
    }


def _action_for_status(status: str) -> str:
    if status == "CLOSED":
        return "CLOSED"
    if status == "EXPIRED":
        return "EXPIRED"
    return "UPDATED"


def find_unsynced_jobs(conn: psycopg.Connection[Any], *, force_all_es: bool = False) -> list[dict[str, Any]]:
    query = """
        SELECT
            j.id,
            j.company_id,
            j.title,
            j.description,
            j.requirements,
            j.skills,
            j.location,
            j.status::text AS status,
            j.aggregate_version,
            j.salary_min,
            j.salary_max,
            j.job_type::text AS job_type,
            jis.job_id IS NOT NULL AS has_jis_row,
            (jis.completed_at IS NOT NULL AND jis.aggregate_version = j.aggregate_version) AS jis_marked_done,
            jeo.event_id AS outbox_event_id,
            jeo.published_at AS outbox_published_at,
            aje.job_id IS NOT NULL AS has_embedding_row,
            COALESCE(aje.is_active, false) AS embedding_active,
            aje.source_version AS embedding_version
        FROM job.jobs j
        LEFT JOIN job.job_index_sync jis
          ON jis.job_id = j.id
        LEFT JOIN job.job_event_outbox jeo
          ON jeo.job_id = j.id AND jeo.aggregate_version = j.aggregate_version
        LEFT JOIN ai.job_embeddings aje
          ON aje.job_id = j.id
        WHERE
            (
                j.status = 'PUBLISHED'
                AND (
                    aje.job_id IS NULL
                    OR aje.is_active IS DISTINCT FROM true
                    OR jis.job_id IS NULL
                    OR jis.completed_at IS NULL
                    OR jis.aggregate_version < j.aggregate_version
                )
            )
            OR (
                j.status IN ('CLOSED', 'EXPIRED')
                AND COALESCE(aje.is_active, false) = true
            )
            OR (%s AND j.status = 'PUBLISHED')
        ORDER BY j.created_at DESC
    """
    cur = conn.execute(query, (force_all_es,))
    cols = [d.name for d in cur.description]
    return [dict(zip(cols, row)) for row in cur.fetchall()]


def sync_jobs(
    database_url: str,
    *,
    apply: bool,
    force_all_es: bool = False,
    wait_seconds: int = 0,
) -> int:
    with psycopg.connect(database_url, connect_timeout=10) as conn:
        targets = find_unsynced_jobs(conn, force_all_es=force_all_es)
        print(f"[SCAN] Found {len(targets)} job(s) requiring sync.")
        for item in targets:
            print(
                f"  - {item['id']} | v={item['aggregate_version']} | status={item['status']} | "
                f"embedding_active={item['embedding_active']} | outbox_event={item['outbox_event_id']} | "
                f"title={item['title']!r}"
            )

        if not apply or not targets:
            if not apply:
                print("[DRY-RUN] No changes written. Pass --apply to execute.")
            return 0

        now = datetime.now(UTC)
        requeued_es = 0
        requeued_outbox = 0
        inserted_outbox = 0

        with conn.transaction():
            for item in targets:
                job_id: UUID = item["id"]
                agg_ver: int = item["aggregate_version"]
                status: str = item["status"]

                # 1. Requeue Elasticsearch projection via job.job_index_sync
                conn.execute(
                    """
                    INSERT INTO job.job_index_sync AS current (
                        job_id,
                        aggregate_version,
                        generation,
                        dispatch_attempts,
                        processing_attempts,
                        next_attempt_at,
                        updated_at
                    ) VALUES (%s, %s, 1, 0, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    ON CONFLICT (job_id) DO UPDATE
                    SET aggregate_version = EXCLUDED.aggregate_version,
                        generation = current.generation + 1,
                        dispatch_attempts = 0,
                        processing_attempts = 0,
                        next_attempt_at = CURRENT_TIMESTAMP,
                        lease_owner = NULL,
                        lease_expires_at = NULL,
                        completed_at = NULL,
                        failed_at = NULL,
                        last_error = NULL,
                        updated_at = CURRENT_TIMESTAMP
                    """,
                    (job_id, agg_ver),
                )
                requeued_es += 1

                # 2. Requeue or insert Kafka outbox event for ai-job-embedding-worker
                needs_vector = (status == "PUBLISHED" and not item["embedding_active"]) or (
                    status in ("CLOSED", "EXPIRED") and item["embedding_active"]
                )
                if not needs_vector:
                    continue

                if item["outbox_event_id"] is not None:
                    conn.execute(
                        """
                        UPDATE job.job_event_outbox
                        SET published_at = NULL,
                            attempts = 0,
                            next_attempt_at = CURRENT_TIMESTAMP,
                            lease_owner = NULL,
                            lease_expires_at = NULL,
                            last_error = NULL
                        WHERE event_id = %s
                        """,
                        (item["outbox_event_id"],),
                    )
                    requeued_outbox += 1
                else:
                    event_id = uuid4()
                    action = _action_for_status(status)
                    payload = _build_outbox_payload(
                        event_id=event_id,
                        action=action,
                        job_id=job_id,
                        company_id=item["company_id"],
                        title=item["title"],
                        description=item["description"],
                        skills=item["skills"],
                        location=item["location"],
                        status=status,
                        occurred_at=now,
                        aggregate_version=agg_ver,
                        requirements=item["requirements"],
                        salary_min=item["salary_min"],
                        salary_max=item["salary_max"],
                        job_type=item["job_type"],
                    )
                    conn.execute(
                        """
                        INSERT INTO job.job_event_outbox (
                            event_id,
                            job_id,
                            aggregate_version,
                            action,
                            topic,
                            event_key,
                            payload,
                            attempts,
                            next_attempt_at,
                            created_at
                        ) VALUES (
                            %s, %s, %s, %s::"job"."JobEventAction", 'job-events',
                            %s, %s::jsonb, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
                        )
                        """,
                        (
                            event_id,
                            job_id,
                            agg_ver,
                            action,
                            job_id,
                            json.dumps(payload, ensure_ascii=False),
                        ),
                    )
                    inserted_outbox += 1

        print(
            f"[APPLIED] Requeued ES index sync={requeued_es}, "
            f"requeued outbox={requeued_outbox}, inserted outbox={inserted_outbox}."
        )

    if wait_seconds > 0 and targets:
        target_ids = [t["id"] for t in targets if t["status"] == "PUBLISHED"]
        deadline = time.monotonic() + wait_seconds
        while time.monotonic() < deadline:
            time.sleep(2.5)
            with psycopg.connect(database_url, connect_timeout=10) as conn:
                es_done, outbox_done, vec_done = conn.execute(
                    """
                    SELECT
                        count(*) FILTER (
                            WHERE EXISTS (
                                SELECT 1 FROM job.job_index_sync jis
                                WHERE jis.job_id = j.id AND jis.completed_at IS NOT NULL
                            )
                        ),
                        count(*) FILTER (
                            WHERE EXISTS (
                                SELECT 1 FROM job.job_event_outbox jeo
                                WHERE jeo.job_id = j.id
                                  AND jeo.aggregate_version = j.aggregate_version
                                  AND jeo.published_at IS NOT NULL
                            )
                        ),
                        count(*) FILTER (
                            WHERE EXISTS (
                                SELECT 1 FROM ai.job_embeddings aje
                                WHERE aje.job_id = j.id AND aje.is_active = true
                            )
                        )
                    FROM job.jobs j
                    WHERE j.id = ANY(%s)
                    """,
                    (target_ids,),
                ).fetchone()
            print(
                f"[WAIT] Published targets={len(target_ids)} -> "
                f"es_indexed={es_done}/{len(target_ids)}, "
                f"kafka_published={outbox_done}/{len(target_ids)}, "
                f"pgvector_embedded={vec_done}/{len(target_ids)}"
            )
            if (
                es_done == len(target_ids)
                and outbox_done == len(target_ids)
                and vec_done == len(target_ids)
            ):
                print("[DONE] All target jobs are 100% synced in Elasticsearch and pgvector!")
                return 0
        print("[WARN] Timed out waiting for background workers to finish all items.")
        return 1
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--database-url",
        default=os.getenv("DATABASE_URL", ""),
        help="PostgreSQL connection string (defaults to DATABASE_URL env var).",
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Execute updates (without --apply, runs in read-only scan mode).",
    )
    parser.add_argument(
        "--force-all-es",
        action="store_true",
        help="Also force Elasticsearch re-sync for all PUBLISHED jobs.",
    )
    parser.add_argument(
        "--wait-seconds",
        type=int,
        default=45,
        help="Seconds to poll until job-search-service and ai-job-embedding-worker complete.",
    )
    args = parser.parse_args()
    if not args.database_url:
        raise SystemExit("DATABASE_URL or --database-url is required")
    return sync_jobs(
        args.database_url,
        apply=args.apply,
        force_all_es=args.force_all_es,
        wait_seconds=args.wait_seconds,
    )


if __name__ == "__main__":
    raise SystemExit(main())
