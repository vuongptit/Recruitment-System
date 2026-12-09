DROP TABLE IF EXISTS chat_outbox;
DROP INDEX IF EXISTS idx_messages_cursor;
DROP INDEX IF EXISTS idx_members_unread;
ALTER TABLE conversation_members DROP COLUMN read_last, DROP COLUMN last_message_id, DROP COLUMN state_version, DROP COLUMN read_at;
ALTER TABLE messages DROP COLUMN state_version;
ALTER TABLE conversations DROP COLUMN state_version;
