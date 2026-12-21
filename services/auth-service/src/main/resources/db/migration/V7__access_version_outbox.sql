CREATE TABLE auth.access_version_outbox (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  access_version BIGINT NOT NULL CHECK (access_version >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  published_at TIMESTAMPTZ,
  CONSTRAINT uq_access_version_outbox_user_version UNIQUE (user_id, access_version)
);

CREATE INDEX ix_access_version_outbox_pending
  ON auth.access_version_outbox(created_at, id)
  WHERE published_at IS NULL;
