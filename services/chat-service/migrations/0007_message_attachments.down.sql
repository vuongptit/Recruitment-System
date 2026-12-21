DROP TABLE chat_file_bindings;
ALTER TABLE messages DROP CONSTRAINT messages_attachment_object;
ALTER TABLE messages DROP COLUMN attachment;
