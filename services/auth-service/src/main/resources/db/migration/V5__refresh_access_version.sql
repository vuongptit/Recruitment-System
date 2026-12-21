ALTER TABLE auth.refresh_sessions
  ADD COLUMN access_version BIGINT NOT NULL DEFAULT 0 CHECK (access_version >= 0);

ALTER TABLE auth.refresh_sessions DROP CONSTRAINT ck_refresh_sessions_revocation;
ALTER TABLE auth.refresh_sessions ADD CONSTRAINT ck_refresh_sessions_revocation CHECK (
  (revoked_at IS NULL AND revocation_reason IS NULL)
  OR (revoked_at IS NOT NULL AND revocation_reason IN (
    'ROTATED', 'LOGOUT', 'REUSE_DETECTED', 'PASSWORD_RESET', 'ADMIN_LOCK', 'EXPIRED', 'ACCESS_CHANGED'
  ))
);
