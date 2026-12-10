-- Preferences only require user_id; delivery resolves the current Auth address.
-- Retain existing addresses for rollback compatibility.
ALTER TABLE notification_email_preferences ALTER COLUMN email DROP NOT NULL;
