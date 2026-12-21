# Video Service

This service handles WebRTC video calls using LiveKit.

## Requirements
- Go 1.25+
- PostgreSQL
- Redpanda/Kafka
- LiveKit Server

## Environment Variables
- `DATABASE_URL`: PostgreSQL connection string
- `KAFKA_BROKERS`: Comma-separated list of Kafka brokers
- `JWT_PUBLIC_KEY`: Path to the JWT public key (or use `JWT_JWKS_URI`)
- `JWT_JWKS_URI`: URI for JWKS to verify tokens
- `JWT_ISSUER`: Expected issuer (default: `https://auth.recruitment.local`)
- `JWT_AUDIENCE`: Expected audience (default: `recruitment-api`)
- `LIVEKIT_URL`: LiveKit server URL
- `LIVEKIT_API_KEY`: LiveKit API Key
- `LIVEKIT_API_SECRET`: LiveKit API Secret

Company conversation calls use the internal Chat access endpoint; configure
`CHAT_SERVICE_URL` and the same `VIDEO_INTERNAL_API_KEY` in Chat and Video.
LiveKit webhooks may POST to `/calls/webhooks/livekit` (public URL
`/api/calls/webhooks/livekit`) or `/api/video/webhooks/livekit`. The service
verifies webhook signatures with `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`.
LiveKit participant polling also reconciles open company rooms every five
seconds when webhook delivery is unavailable.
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

JWT access tokens must use RS256, `typ=JWT`, an Auth RFC 7638 key thumbprint in `kid`, UUIDv4 `sub`/`jti`, a system role, `iat` and `exp`. Email and display name are optional; Auth does not include them in canonical access tokens.
