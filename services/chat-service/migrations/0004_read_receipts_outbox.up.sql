ALTER TABLE conversations ADD COLUMN state_version BIGINT NOT NULL DEFAULT 0;
ALTER TABLE messages ADD COLUMN state_version BIGINT NOT NULL DEFAULT 0;
ALTER TABLE conversation_members
    ADD COLUMN read_last BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN last_message_id UUID REFERENCES messages(id) ON DELETE SET NULL,
    ADD COLUMN state_version BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN read_at TIMESTAMPTZ;

-- Existing conversations start read; do not resurrect historical notifications.
UPDATE conversation_members cm SET last_message_id = (
    SELECT m.id FROM messages m WHERE m.conversation_id=cm.conversation_id
    ORDER BY m.created_at DESC, m.id DESC LIMIT 1
), read_at=CURRENT_TIMESTAMP;
CREATE INDEX idx_members_unread ON conversation_members(user_id) WHERE read_last=FALSE;
CREATE INDEX idx_messages_cursor ON messages(conversation_id, created_at DESC, id DESC);

CREATE TABLE chat_outbox (
    id BIGSERIAL PRIMARY KEY,
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    event_id UUID NOT NULL UNIQUE,
    event_type TEXT NOT NULL,
    payload JSONB NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    published_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_chat_outbox_pending ON chat_outbox(id) WHERE published_at IS NULL;
