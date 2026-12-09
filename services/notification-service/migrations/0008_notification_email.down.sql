DROP TABLE IF EXISTS notification_email_preferences;
-- Archive duplicate (notification_id, channel) history before rollback if chat has coalesced deliveries.
DROP INDEX IF EXISTS notification_logs_email_pending_idx;
DROP INDEX IF EXISTS notification_logs_delivery_key_channel_key;
ALTER TABLE notification_logs DROP COLUMN IF EXISTS delivery_key,
    DROP COLUMN IF EXISTS subject, DROP COLUMN IF EXISTS body,
    DROP COLUMN IF EXISTS next_attempt_at, DROP COLUMN IF EXISTS claimed_at;
ALTER TABLE notification_logs ADD CONSTRAINT notification_logs_notification_id_channel_key UNIQUE(notification_id,channel);
