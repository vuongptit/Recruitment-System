ALTER TABLE notification_settings
    ADD COLUMN applications_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN interviews_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN offers_enabled BOOLEAN NOT NULL DEFAULT TRUE;
