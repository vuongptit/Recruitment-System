DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM conversation_aliases) THEN
        RAISE EXCEPTION 'Cannot remove legacy conversation aliases while migrated history exists';
    END IF;
END $$;
DROP TABLE IF EXISTS conversation_aliases;
