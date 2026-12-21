DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM conversations WHERE company_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Cannot remove company conversation columns while company chats exist';
    END IF;
END $$;
DROP INDEX IF EXISTS idx_company_candidate_chat;
DROP INDEX IF EXISTS uq_company_candidate_chat;
ALTER TABLE conversations DROP CONSTRAINT IF EXISTS company_candidate_pair;
ALTER TABLE conversations DROP COLUMN IF EXISTS candidate_id, DROP COLUMN IF EXISTS company_id;
DROP INDEX IF EXISTS idx_conv_members_company_id;
ALTER TABLE conversation_members DROP CONSTRAINT conversation_member_one_principal;
ALTER TABLE conversation_members DROP CONSTRAINT conversation_members_pkey;
ALTER TABLE conversation_members DROP COLUMN member_key, DROP COLUMN company_id;
ALTER TABLE conversation_members ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE conversation_members ADD PRIMARY KEY (conversation_id, user_id);
