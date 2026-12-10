CREATE TABLE conversation_aliases (
    legacy_id UUID PRIMARY KEY REFERENCES conversations(id) ON DELETE RESTRICT,
    canonical_id UUID NOT NULL REFERENCES conversations(id) ON DELETE RESTRICT,
    CONSTRAINT different_conversation_ids CHECK (legacy_id <> canonical_id)
);
CREATE INDEX idx_conversation_aliases_canonical ON conversation_aliases(canonical_id);
