# Email notifications

New accounts default to email **off (0)**. Enabling the switch saves **1**.
In-app notifications and SSE continue regardless of this preference.

## Settings API

Both routes require the existing authenticated session/JWT:

- `GET /api/notifications/settings`
- `PATCH /api/notifications/settings` with `{ "emailEnabled": 0 }` or `{ "emailEnabled": 1 }`

Response: `{ "data": { "userId": "...", "emailEnabled": 1 } }`.
The user ID and recipient email come from verified JWT claims. Clients cannot supply
another user ID or recipient email. Unknown fields and values other than integer 0/1
are rejected. The email address is refreshed when settings are read or saved.

Migration `0008_notification_email` creates `notification_email_preferences`
(`user_id`, `email_enabled`, `email`, `updated_at`) and extends `notification_logs`
for durable email delivery. `notification_settings` controls in-app topics;
`notification_email_preferences` controls the email channel. Migrations run at startup.

## Kafka and delivery

Saving a notification and queueing its email happen in one PostgreSQL transaction.
Application, interview, chat and video-call invitation consumers use this path.
Transient SSE signals such as call-ended/presence and `conversation.read` do not
create notifications or email deliveries.

Only enabled recipients are queued. The worker checks the latest preference again
before sending, so opting out also suppresses queued mail. Chat notifications may
coalesce in the inbox; email payloads are immutable per-event snapshots.

Delivery keys contain topic, event ID and recipient ID. Kafka replays do not queue
the same email twice. Workers use `FOR UPDATE SKIP LOCKED` and a five-minute recovery
lease; failed sends back off and become `FAILED` after five reported failures.
SMTP is bounded to ten seconds and respects cancellation. Message IDs are stable.
SMTP acceptance followed by a process/database failure is still an at-least-once
boundary; SMTP does not provide a transactional exactly-once guarantee.

## SMTP configuration

The service `.env` and `.env.example` contain references to all eight variables:

```dotenv
SMTP_HOST=${SMTP_HOST}
SMTP_PORT=${SMTP_PORT}
SMTP_USERNAME=${SMTP_USERNAME}
SMTP_PASSWORD=${SMTP_PASSWORD}
SMTP_FROM=${SMTP_FROM}
SMTP_AUTH=${SMTP_AUTH}
SMTP_STARTTLS=${SMTP_STARTTLS}
SMTP_STARTTLS_REQUIRED=${SMTP_STARTTLS_REQUIRED}
```

Local and production Compose configurations pass these values from the deployment
environment. For native execution, export these variables before starting Go, as
with the service's existing database/JWT configuration.

An empty `SMTP_HOST` leaves the worker disabled and queued emails pending.
When SMTP is configured, `SMTP_FROM` must be valid. Port 465 uses implicit TLS;
other ports can negotiate STARTTLS. Required STARTTLS fails closed if unavailable.
The usual submission defaults are port 587, authentication and required STARTTLS.
For a local SMTP sink, explicitly disable authentication and both TLS flags.
Passwords and message bodies are never logged by the email worker.

## Verification

`go test ./internal/... ./cmd/server` covers SMTP protocol delivery to a local sink,
UTF-8/header safety, required TLS, configuration and worker preference/retry behavior.
Database tests opt in with `NOTIFICATION_TEST_DATABASE_URL`; they refuse databases
whose name is not `notification_mail_test`. They cover settings access/validation,
Kafka replay, coalesced chat snapshots, application/interview/video notifications
and opting out before/after queueing. They invoke Kafka processing directly without
requiring a live broker.

Frontend: `tests/e2e/email-notification-settings.spec.ts` verifies desktop/mobile
geometry, keyboard operation, persistence, pending lock, rollback and retry.
Preview requests go to the mock backend; mock settings persist across page reloads
and never send email. Real SMTP credentials or a real inbox were not used in tests.
