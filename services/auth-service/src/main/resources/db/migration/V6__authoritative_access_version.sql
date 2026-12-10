ALTER TABLE auth.users
  ADD COLUMN access_version BIGINT NOT NULL DEFAULT 0
  CHECK (access_version >= 0);
