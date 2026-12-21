CREATE TABLE notification_email_preferences (
    user_id UUID PRIMARY KEY,
    email_enabled SMALLINT NOT NULL DEFAULT 0 CHECK (email_enabled IN (0, 1)),
    email VARCHAR(320) NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Delivery payloads must be immutable: unread chat notifications are coalesced.
ALTER TABLE notification_logs
    DROP CONSTRAINT IF EXISTS notification_logs_notification_id_channel_key,
    ADD COLUMN delivery_key TEXT,
    ADD COLUMN subject TEXT,
    ADD COLUMN body TEXT,
    ADD COLUMN next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN claimed_at TIMESTAMPTZ;
UPDATE notification_logs SET delivery_key = notification_id::text WHERE delivery_key IS NULL;
UPDATE notification_logs l SET subject=n.title,body=n.body FROM notifications n
    WHERE l.notification_id=n.id AND l.channel='EMAIL';
ALTER TABLE notification_logs ALTER COLUMN delivery_key SET NOT NULL;
CREATE UNIQUE INDEX notification_logs_delivery_key_channel_key ON notification_logs(delivery_key, channel);
CREATE INDEX notification_logs_email_pending_idx ON notification_logs(next_attempt_at)
    WHERE channel = 'EMAIL' AND status IN ('PENDING', 'SENDING');
