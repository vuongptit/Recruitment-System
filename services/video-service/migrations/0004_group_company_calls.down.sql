DROP TABLE IF EXISTS video_outbox;
DROP TABLE IF EXISTS video_webhook_events;
DROP INDEX IF EXISTS idx_video_calls_one_open_conversation;
ALTER TABLE video_call_participants DROP COLUMN IF EXISTS display_name, DROP COLUMN IF EXISTS avatar_url, DROP COLUMN IF EXISTS is_candidate, DROP COLUMN IF EXISTS rejected_at, DROP COLUMN IF EXISTS membership_checked_at;
ALTER TABLE video_calls DROP COLUMN IF EXISTS version, DROP COLUMN IF EXISTS creator_name, DROP COLUMN IF EXISTS creator_avatar_url, DROP COLUMN IF EXISTS opposite_joined_at, DROP COLUMN IF EXISTS last_participant_left_at, DROP COLUMN IF EXISTS reject_deadline;
ALTER TABLE video_calls DROP COLUMN IF EXISTS room_closed_at;
ALTER TABLE video_calls DROP COLUMN IF EXISTS room_close_attempt_at;
ALTER TABLE video_calls DROP COLUMN IF EXISTS call_type;
