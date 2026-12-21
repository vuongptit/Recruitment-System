BEGIN;

ALTER TABLE "company"."company_audit_logs"
    DROP CONSTRAINT "company_audit_logs_action_shape_check",
    ADD CONSTRAINT "company_audit_logs_action_shape_check" CHECK (
        (
            "action" = 'VERIFICATION_APPROVED'
            AND "target_user_id" IS NULL
            AND "from_verification_status" IS NOT DISTINCT FROM 'PENDING'
            AND "to_verification_status" IS NOT DISTINCT FROM 'VERIFIED'
            AND "reason" IS NULL
        )
        OR
        (
            "action" = 'VERIFICATION_REJECTED'
            AND "target_user_id" IS NULL
            AND "from_verification_status" IS NOT DISTINCT FROM 'PENDING'
            AND "to_verification_status" IS NOT DISTINCT FROM 'REJECTED'
            AND "reason" IS NOT NULL
            AND "reason" ~ '[^[:space:]]'
        )
        OR
        (
            "action" = 'OWNERSHIP_TRANSFERRED'
            AND "target_user_id" IS NOT NULL
            AND "actor_id" <> "target_user_id"
            AND "from_verification_status" IS NULL
            AND "to_verification_status" IS NULL
            AND "reason" IS NULL
        )
        OR
        (
            "action" IN ('SUSPENDED', 'RESTORED')
            AND "target_user_id" IS NULL
            AND "from_verification_status" IS NULL
            AND "to_verification_status" IS NULL
            AND "reason" IS NOT NULL
            AND "reason" ~ '[^[:space:]]'
        )
    );

COMMIT;
