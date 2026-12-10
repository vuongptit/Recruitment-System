ALTER TABLE video_calls ADD COLUMN IF NOT EXISTS version BIGINT NOT NULL DEFAULT 1;
ALTER TABLE video_calls ADD COLUMN IF NOT EXISTS creator_name TEXT NOT NULL DEFAULT '';
ALTER TABLE video_calls ADD COLUMN IF NOT EXISTS creator_avatar_url TEXT NOT NULL DEFAULT '';
ALTER TABLE video_calls ADD COLUMN IF NOT EXISTS opposite_joined_at TIMESTAMPTZ;
ALTER TABLE video_calls ADD COLUMN IF NOT EXISTS last_participant_left_at TIMESTAMPTZ;
ALTER TABLE video_calls ADD COLUMN IF NOT EXISTS reject_deadline TIMESTAMPTZ;
ALTER TABLE video_calls ADD COLUMN IF NOT EXISTS room_closed_at TIMESTAMPTZ;
ALTER TABLE video_calls ADD COLUMN IF NOT EXISTS room_close_attempt_at TIMESTAMPTZ;
ALTER TABLE video_calls ADD COLUMN IF NOT EXISTS call_type TEXT NOT NULL DEFAULT 'personal';
ALTER TABLE video_call_participants ALTER COLUMN joined_at DROP DEFAULT;
ALTER TABLE video_call_participants ALTER COLUMN joined_at DROP NOT NULL;
ALTER TABLE video_call_participants ADD COLUMN IF NOT EXISTS display_name TEXT NOT NULL DEFAULT '';
ALTER TABLE video_call_participants ADD COLUMN IF NOT EXISTS avatar_url TEXT NOT NULL DEFAULT '';
ALTER TABLE video_call_participants ADD COLUMN IF NOT EXISTS is_candidate BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE video_call_participants ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;
ALTER TABLE video_call_participants ADD COLUMN IF NOT EXISTS membership_checked_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS idx_video_calls_one_open_conversation ON video_calls(conversation_id) WHERE conversation_id IS NOT NULL AND call_type='company' AND status IN ('waiting','active');
CREATE TABLE IF NOT EXISTS video_outbox (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 event_type TEXT NOT NULL,
 aggregate_id UUID NOT NULL,
 recipients UUID[] NOT NULL DEFAULT '{}',
 payload JSONB NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 published_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_video_outbox_unpublished ON video_outbox(created_at) WHERE published_at IS NULL;
CREATE TABLE IF NOT EXISTS video_webhook_events(event_id TEXT PRIMARY KEY, received_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
