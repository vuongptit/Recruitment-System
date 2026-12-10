ALTER TABLE messages ADD COLUMN attachment JSONB;
ALTER TABLE messages ADD CONSTRAINT messages_attachment_object CHECK (attachment IS NULL OR jsonb_typeof(attachment) = 'object');
-- Durable bind-before-use reservations, including interrupted sends.
CREATE TABLE chat_file_bindings (
 conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 client_message_id UUID NOT NULL,
 sender_id UUID NOT NULL,
 file_id UUID NOT NULL,
 attachment JSONB NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','committed','abandoned','released')),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(conversation_id,client_message_id)
);
