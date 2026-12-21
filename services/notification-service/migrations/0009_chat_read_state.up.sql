CREATE TABLE chat_read_states (
    user_id UUID NOT NULL,
    conversation_id TEXT NOT NULL,
    state_version BIGINT NOT NULL DEFAULT 0,
    read_last BOOLEAN NOT NULL DEFAULT TRUE,
    last_message_id UUID,
    PRIMARY KEY(user_id,conversation_id)
);
