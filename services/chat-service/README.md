# Chat Service

This service handles real-time chat functionality using WebSockets.

## Requirements
- Go 1.25+
- PostgreSQL
- Redpanda/Kafka

## Environment Variables
- `DATABASE_URL`: PostgreSQL connection string
- `KAFKA_BROKERS`: Comma-separated list of Kafka brokers
- `JWT_PUBLIC_KEY`: Path to the JWT public key (or use `JWT_JWKS_URI`)
- `JWT_JWKS_URI`: URI for JWKS to verify tokens
- `JWT_ISSUER`: Expected issuer (default: `https://auth.recruitment.local`)
- `JWT_AUDIENCE`: Expected audience (default: `recruitment-api`)
- `ALLOWED_ORIGINS`: Comma-separated list of allowed CORS origins
- `PORT`: Service port (default: 8080)

## Running
```bash
go run cmd/server/main.go
```

## Testing
```bash
go test ./...
```

JWT access tokens use RS256, `typ=JWT`, an Auth RFC 7638 key thumbprint in `kid`, UUIDv4 `sub`/`jti`, a system role, `iat`, `exp`, `revocation_scheme: v1` and a nonnegative `session_version`. Chat checks `auth:user_version:{uuid}` and `auth:token_blacklist:{jti}` in Redis on HTTP operations and WebSocket activity. Missing Redis version state returns 503. Legacy tokens without revocation claims are accepted only as version 0 and still require a Redis version key.

Conversation reads use only Chat tables. After membership authorization, direct
conversation responses include a viewer-specific optional `counterpart`:
`{kind: COMPANY|CANDIDATE, display_name, avatar_url?, user_id?, company_id?}`.
New company threads use `company_id` without a synthetic `user_id`; legacy
direct threads retain the recruiter `user_id`. Candidate viewers see the
current recruiter's company name/logo; recruiter
viewers see the candidate's current name/avatar. Group titles remain unchanged.
The persisted shared title is never overwritten with one viewer's peer name.

Chat uses the durable company identity/member projection in its own database;
it does not call Company during requests. Candidate profile enrichment still
uses the internal Profile endpoint. Configure `PROFILE_SERVICE_URL` and
`PROFILE_INTERNAL_API_KEY`; no user bearer is forwarded. No cross-service
database join or public user-directory endpoint is used. Missing profiles leave
chat/history/send available with a title fallback.
Responses containing viewer-specific identity use `Cache-Control: private, no-store`.

## Shared company conversations

New direct chats use one unique `(company_id, candidate_id)` conversation. Its
`conversation_members` rows are the candidate `user_id` and a separate
company `company_id`; `member_key` identifies the shared read state. A
recruiter's current company membership is checked against the versioned local
projection on every read, write, unread count, and read action. The persisted message
`sender_id` remains the actual employee ID. A candidate may open the company
thread with `POST /chats` and `company_id`; a recruiter may open it with the
candidate in `member_ids`. Concurrent opens converge through the database
unique index. Group chats retain their existing personal membership model.

Company writes complete versioned snapshots to its transactional outbox and
publishes `company.chat-identity.v1`. Chat applies snapshots idempotently and
ignores stale versions. Bootstrap remains closed until the ordered completion
marker arrives. If the projection is unavailable, company access fails closed
with 503. Message events contain current employee IDs for realtime delivery; only
the opposite side receives new-message notifications. One company read state
is shared by all current employees. The candidate sees the company name/logo
under `counterpart.company_id`, without treating it as a user ID;
the recruiter sees the candidate profile. Message `sender_id` and optional
`sender_name` identify which employee replied. Video calls invite current
online employees, while the chat remains shared.

### Existing production chats

Run migrations 0005 and 0006 before switching traffic. Legacy direct chats
must be linked before normal writes resume. `conversation_aliases` makes old
conversation IDs resolve to the canonical company chat, while old message IDs,
outbox rows, and notification links stay intact. History reads combine canonical
and aliased messages in timestamp order. The migration conservatively marks a
merged pair unread once, so no historical unread message is lost.

Drain the Chat outbox before migration; the dry run blocks conversations with
unpublished events so stale recipient lists cannot be delivered afterward.
Prepare a reviewed CSV with header `recruiter_id,company_id`, including
employees who have left. Current `company_members` alone is insufficient for
former employees; company invitations and job creator records can help, but
ambiguous IDs must be resolved against trusted records. Take a database backup
and pause chat writes. Set `CHAT_MIGRATION_DATABASE_URL` to the chat database
connection string, then run from `services/chat-service`:

```bash
go run ./cmd/migrate-company-chats --map path/to/recruiter-company.csv
go run ./cmd/migrate-company-chats --map path/to/recruiter-company.csv --apply --maintenance
```

The first command makes no writes and lists every proposed link or blocker.
The apply command refuses any unmapped or ambiguous legacy direct chat and
commits the links as one transaction. Do not run it against live chat writers;
it has not been run against production data by this repository change.

## Typing, attachments and call names

- `POST /chats/{conversation_id}/typing` accepts `type`, tab `connection_id` and
  increasing per-tab `sequence`. Chat authorizes each event against its current
  membership projection and publishes `chat:typing:v1` through Redis. The
  notification SSE lifecycle channel stops only the disconnected tab after its
  last presence lease expires. Events expire after eight seconds. Candidates see
  company typing without employee names; coworkers see employee names from the
  company projection.
- Message POST and WS `chat_message` optionally accept `file_id`. A message may
  contain one attachment with optional text. Media confirms `CHAT_ATTACHMENT`
  ownership, ACTIVE state and metadata; Chat stores verified `attachment` data
  in history/outbox, never a temporary URL. Existing text messages remain valid.
- `POST /chats/{conversation_id}/messages/{message_id}/attachment/download-url`
  authorizes current conversation access, then requests a private Media URL for
  the original uploader's file. Removed employees cannot request new URLs;
  already issued Media URLs retain their existing short expiry.
- Configure `MEDIA_SERVICE_URL` and `MEDIA_INTERNAL_API_KEY` with the Chat key
  configured in Media. Migration `0007` adds attachment storage and durable
  bind reservations. Interrupted reservations become abandoned after 24 hours;
  a five-minute worker releases their references. Committed references remain.
- Frontend uploads PDF/DOC/DOCX/JPG/PNG/WEBP up to 10 MiB directly to the signed
  Cloudinary capability, retains upload checkpoints on errors and retries message
  sends with the same client ID. VideoRoom resolves camera and screen-share names
  from authorized conversation/company/profile responses; UUID is never a label.

Roll out Company access-name projection and Media configuration first, then Chat
with migration `0007`, notification consumer, and frontend. Existing clients can
continue text messaging and ignore typing frames. A rollback must retain `0007`
and stored attachment data. No production migrations or deployment were performed
as part of this change. Live Cloudinary upload/download and PostgreSQL integration
checks require their dedicated environments; browser fixtures do not verify them.

Chat preview uses `POST /chats/{conversation_id}/messages/{message_id}/attachment/download-url?inline=true`. It performs the same participant and attachment ownership checks, then forwards `inline: true` to Media Service. The response remains JSON `{ data: { url, expiresAt } }`; browsers load PDF/image bytes directly from Cloudinary. Without the query, URLs retain attachment download behavior.
