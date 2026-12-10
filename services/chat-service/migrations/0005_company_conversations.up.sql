ALTER TABLE conversations
    ADD COLUMN company_id UUID,
    ADD COLUMN candidate_id UUID;

ALTER TABLE conversations ADD CONSTRAINT company_candidate_pair CHECK (
    (company_id IS NULL AND candidate_id IS NULL) OR
    (company_id IS NOT NULL AND candidate_id IS NOT NULL AND is_group = FALSE)
);
CREATE UNIQUE INDEX uq_company_candidate_chat ON conversations(company_id, candidate_id)
    WHERE company_id IS NOT NULL;
CREATE INDEX idx_company_candidate_chat ON conversations(candidate_id, company_id)
    WHERE company_id IS NOT NULL;

ALTER TABLE conversation_members DROP CONSTRAINT conversation_members_pkey;
ALTER TABLE conversation_members ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE conversation_members ADD COLUMN company_id UUID;
ALTER TABLE conversation_members ADD COLUMN member_key UUID GENERATED ALWAYS AS (COALESCE(user_id, company_id)) STORED;
ALTER TABLE conversation_members ADD CONSTRAINT conversation_member_one_principal CHECK ((user_id IS NULL) <> (company_id IS NULL));
ALTER TABLE conversation_members ADD PRIMARY KEY (conversation_id, member_key);
CREATE INDEX idx_conv_members_company_id ON conversation_members(company_id) WHERE company_id IS NOT NULL;
