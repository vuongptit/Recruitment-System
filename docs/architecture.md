# Kiến trúc CareerHub

[Trang dự án](../README.md) / [Tài liệu](README.md) / Kiến trúc

## Luồng dữ liệu

```mermaid
flowchart LR
    Browser[Trình duyệt] --> Web[Next.js]
    Web -->|/api| Gateway[Nginx]
    Gateway --> API[12 API nghiệp vụ]
    API --> PG[(PostgreSQL)]
    API --> Redis[(Redis)]
    API --> Kafka[Kafka]
    Kafka --> Workers[Worker embedding CV và tin]
    Workers --> Vector[(pgvector)]
    API --> ES[(Elasticsearch)]
    API --> Cloud[Cloudinary và LiveKit]
```

Sơ đồ nhóm các API để mô tả đường đi chính của dữ liệu. Mỗi dịch vụ chỉ dùng các kho cần thiết. pgvector là extension trong PostgreSQL. Xem [khởi tạo schema](../infra/postgres/init-schemas.sql) và [định tuyến gateway](../infra/nginx/nginx.conf).

- **Tìm kiếm.** Job Search ghi tin và yêu cầu đồng bộ trong PostgreSQL. BullMQ dùng Redis để chuyển việc lập chỉ mục sang worker. Elasticsearch phục vụ truy vấn. Việc lập chỉ mục lại không tái tạo lịch sử sự kiện Kafka.
- **Thống kê.** Admin nhận sự kiện qua Kafka. Tổng đơn trong kỳ đếm hồ sơ nộp lần đầu trong kỳ. Chuyển sang đã tuyển không làm giảm số đơn đã nộp. Dashboard tính ngày theo GMT+7, bao gồm phần đã trôi qua của hôm nay.
- **Nhắn tin.** Mỗi cặp công ty và ứng viên có một hội thoại dùng chung. Quyền truy cập của nhân viên dựa trên thành viên công ty. Xem [hướng dẫn Chat Service](../services/chat-service/README.md) khi chuyển dữ liệu cũ.
- **Dữ liệu mẫu.** Script local ghi trực tiếp vào các schema trên database trống. Việc nạp này không mô phỏng các sự kiện liên dịch vụ của người dùng thật.

## Quyền sở hữu dữ liệu

| Service | Runtime | PostgreSQL schema / store | Gateway prefix |
| --- | --- | --- | --- |
| Auth | Spring Boot | `auth` | `/auth` |
| Profile | NestJS | `profile` | `/profile` |
| Company | NestJS | `company` | `/companies` |
| Job & Search | NestJS | `job` + Elasticsearch | `/jobs` |
| Application | Spring Boot | `application` | `/applications` |
| Interview | Go + LiveKit | `interview` | `/interviews` |
| Chat | Go + WebSocket | `chat` | `/chat` |
| Notification | Go + SSE | `notification` | `/notifications` |
| Video | Go + LiveKit | `video` | `/calls` |
| Media | NestJS | `media` + Cloudinary | `/files` |
| Admin | Spring Boot | `admin` | `/admin` |
| AI | FastAPI | `ai` + pgvector | `/ai` |

## Auth REST MVC layers

Auth uses `@RestController` for JSON APIs. Its package layout separates
`controller`, `dto`, `service`, `repository` (`jpa`, `jdbc`, `redis`), `model`,
`config`, `security`, `infrastructure.mail`, `exception` and `support`.
Controllers delegate business work to services; repository adapters own persistence.
DTOs define the HTTP representation, and `@RestControllerAdvice` maps errors.

Auth also owns Recruiter account contact (`fullName`, `phone`) at
`GET/PUT /auth/me/recruiter-contact`. The owner is always the authenticated subject;
current durable role/verification/lock checks apply. These fields are not JWT claims.
Candidate career profile data remains exclusively in Profile. Recruiter onboarding
must use Auth contact APIs rather than Candidate Profile APIs.

Google sign-in binds the Candidate/Recruiter portal to the Redis OAuth state and
one-time exchange code. The callback completes automatically without selecting a
role. Existing linked users must match that portal; OAuth never changes a stored
account role or auto-links a matching email.

The Next.js cookie proxy establishes HttpOnly access/refresh cookies for password,
OTP verification and Google exchange alike. Browser JSON contains only `user`;
the refresh credential stays under `/api/auth-cookie`. Google exchange preserves
the canonical `/auth/google/exchange` path so the one-time HttpOnly binder reaches
Auth. Session hydration cannot invalidate an in-flight Google exchange or replace
a newer login with an earlier response. Before publishing the Google account or
navigating away from the callback, the browser verifies the cookie-backed identity
through same-origin `/api/auth/me` with no JavaScript Bearer token, refresh or
retry. The returned id and role must match the exchange account. A raw Auth token
response is rejected as a gateway routing error, not accepted as a browser session.

Production TLS terminates at nginx. Public HTTPS `/auth/google/exchange` must
reach the Next cookie proxy, and `/auth/callback` must render the Next page.
The cookie proxy calls `http://api-gateway:8080/auth/google/exchange`; this
unpublished internal listener must reach Auth directly. `google_exchange_upstream`
selects Next for port 443 and Auth for the internal hop to prevent recursion.
Google authorization/provider callback routes remain owned by Auth. See
[production Google session fix](google-oauth-production-fix-2026-10-20.md).

The gateway serves both `/applications` and `/applications/` directly. This avoids
an nginx slash redirect cycling with Next.js trailing-slash canonicalization.

The internal `/auth/users` directory uses a typed DTO and follows
`AdminUserDirectoryController → AdminUserDirectoryService → AdminUserDirectoryRepository`.
The service rechecks durable admin role and bounds pagination; the repository
uses parameterized SQL with escaped literal email search. Endpoint paths,
JSON field names, JWT contracts and existing transaction boundaries are preserved.
See [Auth Service structure](../services/auth-service/README.md#rest-mvc-structure).

## Phỏng vấn và gọi video

Interview quản lý lịch, người tham gia, xác nhận và quyền vào phòng phỏng vấn trực tuyến.
Video quản lý cuộc gọi từ hội thoại. Hai luồng dùng LiveKit với mã định danh riêng.
Cuộc hẹn trực tiếp sử dụng địa điểm. Trình duyệt hiển thị thời gian theo GMT+7.
Cấu hình kết nối phòng trực tuyến được mô tả trong [hướng dẫn dịch vụ ngoài](credentials.md).

## Admin REST MVC layers

Admin dashboard exposes `GET /admin/stats/snapshot` for current counts and
`GET /admin/stats/activity` for completed UTC-day activity. Current counts use
the owning services' APIs plus Admin-owned report queries; unavailable sources
are represented explicitly. Date presets and previous-period comparison apply
only to activity. All-time means recorded event history, with monthly series;
it does not imply a complete baseline for data predating event ingestion.

Admin follows Auth's layer layout with `@RestController`, validated DTOs, services,
JDBC repositories, model records, configuration, security filters and infrastructure adapters.
Controllers delegate all privileged decisions and persistence work to services.
Moderation, reports, audit and statistics have separate endpoints/services; HTTP
gateway calls, Kafka consumption, scheduled aggregation and CSV/XLSX generation
have explicit owners. The JDBC/Flyway stack, append-only audit, report version
checks, event idempotency and existing REST/upstream/Kafka contracts are preserved.
See [Admin Service structure](../services/admin-service/README.md#rest-mvc-structure).

Audit presentation enriches account/actor IDs through bounded Admin-only Auth
identity batches, and company/job IDs through owner detail APIs. The original
append-only entries remain unchanged. Current labels are optional so an
unavailable source does not hide authorized audit history.

## Kafka event contracts

Kafka payloads are topic-specific; there is no implemented global camelCase
envelope. New consumers must follow the producer contract and lock it with a
contract test before implementation.

### `job-events` v1

The Kafka key is the canonical `job_id` UUID. Job & Search publishes this exact
16-field flat snake_case value:

```json
{
  "event_id": "uuid",
  "action": "CREATED | UPDATED | CLOSED | EXPIRED",
  "job_id": "uuid",
  "company_id": "uuid",
  "title": "string",
  "description": "string",
  "skills": ["string"],
  "location": "string",
  "status": "DRAFT | PENDING_APPROVAL | PUBLISHED | CLOSED | EXPIRED",
  "occurred_at": "ISO-8601 timestamp with timezone",
  "schema_version": 1,
  "aggregate_version": 1,
  "requirements": "string",
  "salary_min": "fixed two-decimal string | null",
  "salary_max": "fixed two-decimal string | null",
  "job_type": "FULL_TIME | PART_TIME | REMOTE | INTERNSHIP"
}
```

The AI consumer rejects the obsolete camelCase envelope and unknown fields.
Salary strings map to `NUMERIC(15,2)` in both the Job source of truth and the AI
filtering projection.

The Job mutation and immutable outbox event are one PostgreSQL transaction.
Publication is independent from BullMQ/Elasticsearch, and Admin reindex only
rebuilds Elasticsearch. Delivery is at-least-once: `event_id` is stable for
deduplication and the positive monotonic `aggregate_version` orders each Job.
The publisher prevents a later version from overtaking an unpublished earlier
version, renews its database lease during Kafka I/O, bounds each Kafka request
and retry sequence, then defers failures with capped exponential backoff.

Rollout precondition: the outbox migration intentionally does not auto-backfill
historical events. A populated database needs a reviewed baseline/replay before
the producer is enabled. Automated cleanup/retention for published outbox rows
is not implemented yet.

| Topic | Producer | Consumer | Contract status |
| --- | --- | --- | --- |
| `job-events` | Job & Search | AI, Admin | Exact 16-field snake_case v1; transactional outbox |
| `cv-events` | Profile | AI | Profile private v1; transactional outbox, no signed download URL in events |
| `application-events` | Application | Notification, Admin | Topic-specific contract; verify before new consumers |
| `interview-events` | Interview | Notification | Exact 15-field SCHEDULED v1; transactional outbox; see Interview README |
| `chat-events` | Chat | Notification | Implemented Go producer/consumer contract; verified with browser SSE |

Kafka is the asynchronous cross-service transport. Chat delivers browser messages
over WebSocket and Notification pushes inbox updates over SSE. Redis supports Auth
OTP/OAuth/session data and the services' configured cache/queue mechanisms; Go Chat
does not use the former Socket.IO runtime. MongoDB remains in local Compose for
compatibility and is not the current Go Chat data store.

## Frontend portal boundaries

Candidate, Recruiter and Admin have separate navigation, home destinations and
scoped messages/notifications/report/call routes. A workspace logo never points
to another portal's public landing. Legacy shared URLs resolve into the signed-in
account's portal and preserve validated return destinations. Candidate layout
guards private children before their data effects run; public job browsing remains
available to anonymous visitors. API authorization remains authoritative.

The notification provider persists outside the private page reset boundary, loads
inbox data on demand and keeps a single SSE subscription across route changes.
Its rendered state is account-owned, and pending requests retain session revision
checks. See [frontend portals and verification](frontend-portals-2026-10-22.md).

### Khám phá công ty trong khu vực ứng viên

`/candidate/companies` và `/candidate/companies/[companyId]` dùng chung nội dung
với hồ sơ công khai `/companies`, nhưng giữ layout và điều hướng ứng viên.
Company Service quyết định công ty nào được công khai qua các API chỉ trả
VERIFIED. Trang chi tiết render động để kiểm tra lại trạng thái công khai.
Job Search Service sẵn có bộ lọc `companyId` trong `GET /jobs/search`; frontend
truyền bộ lọc ở mọi trang kết quả và chỉ hiển thị các tin PUBLISHED còn hạn.
Link việc làm mang `source=COMPANY_PAGE` để giữ đúng nguồn khi ứng tuyển.
