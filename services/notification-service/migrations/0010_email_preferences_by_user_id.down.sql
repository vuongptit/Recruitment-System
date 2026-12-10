UPDATE notification_email_preferences p SET email = u.email FROM auth.users u WHERE u.id = p.user_id;
UPDATE notification_email_preferences SET email = '' WHERE email IS NULL;
ALTER TABLE notification_email_preferences ALTER COLUMN email SET NOT NULL;
