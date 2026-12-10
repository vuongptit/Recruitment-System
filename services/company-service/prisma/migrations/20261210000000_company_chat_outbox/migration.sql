DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'auth' AND table_name = 'users' AND column_name = 'access_version'
  ) THEN
    RAISE EXCEPTION 'auth.users.access_version is required before company chat outbox migration';
  END IF;
  IF to_regclass('auth.access_version_outbox') IS NULL THEN
    RAISE EXCEPTION 'auth.access_version_outbox is required before company chat outbox migration';
  END IF;
END $$;

ALTER TABLE "company"."companies" ADD COLUMN "chat_projection_version" INTEGER NOT NULL DEFAULT 0;
CREATE TABLE "company"."company_chat_outbox" (
  "event_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "version" INTEGER NOT NULL,
  "payload" JSONB NOT NULL,
  "removed_user_ids" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
  "revoked_versions" JSONB NOT NULL DEFAULT '{}'::JSONB,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "published_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "company_chat_outbox_pkey" PRIMARY KEY ("event_id")
);
CREATE INDEX "company_chat_outbox_pending_idx" ON "company"."company_chat_outbox"("next_attempt_at") WHERE "published_at" IS NULL;
CREATE TABLE "company"."company_chat_snapshot_fingerprints" (
  "company_id" UUID NOT NULL PRIMARY KEY,
  "fingerprint" CHAR(64) NOT NULL,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE "company"."company_chat_refresh_cursor" (
  "id" BOOLEAN NOT NULL PRIMARY KEY DEFAULT TRUE CHECK ("id"),
  "last_company_id" UUID,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "company"."company_chat_refresh_cursor"("id") VALUES (TRUE);
