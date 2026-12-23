# Architecture audit

Date: 2026-12-23  
Source of truth: repository inspection plus a running local stack (Neon PostgreSQL, Upstash Redis, API on port 5000, Vite on port 5173).

## What this product is

DiagLab is a multi-tenant Laboratory Information System. One deployment serves many labs. Each request is scoped by `tenant_id`. Staff work inside one tenant. Super admins manage tenants from a platform portal.

The clinical pipeline is:

`BOOKED → COLLECTED → IN_LAB → PROCESSING → VERIFIED → DISPATCHED`

Money runs in parallel through the cashier desk (GST invoices, split tenders) or a B2B prepaid wallet.

## Runtime stack (verified)

| Layer | Implementation |
| --- | --- |
| Frontend | React 19, Vite 8, React Router 7, TanStack Query, Tailwind. Workspace: `frontend/`. |
| API | Node.js 26, Express 5, TypeScript, Zod, Pino, Socket.IO. Workspace: `backend/`. |
| Database | PostgreSQL via `pg`. Local `.env` points at Neon. Schema is applied on API boot by `ensureLabOpsSchema()`. |
| Cache / rate limits | Redis via `ioredis`. Local `.env` points at Upstash (`rediss://`). |
| Optional | MongoDB models exist but boot continues when `MONGODB_URI` is unset. Confirmed in this session: “tenant document models use PostgreSQL only”. |
| Payments | Cashier ledger is the production path. A legacy Stripe/payment-invoice stack is still mounted. |
| Reports | PDFKit NABL-style engine, AES-256-GCM at rest, QR verification token. |
| Analyzers | TCP HL7/ASTM gateway (port 5055 in the running process). |
| Deploy files | `docker-compose.yml` (Nginx + API + Postgres 16 + Redis 7, Docker secrets). CI is GitHub Actions. Cloudflare Pages / Render are not configured in this repository. |

`apps/web` and `apps/api` are leftover copies and are not npm workspaces. The running product is `frontend/` + `backend/`.

## Request path

`backend/src/app.ts` mounts helmet, CORS, cookie parser, raw-body webhooks, JSON, tenant resolution, SaaS entitlements, and a Redis-backed rate limiter before routes. Protected routes use JWT authentication, permission checks, Zod validation, then a service that queries PostgreSQL with `tenant_id`.

The SPA (`frontend/src/services/http.ts`) sends `Authorization` and `x-tenant-id`, and retries once after `/auth/refresh`.

## Boot

`server.ts` validates production secrets, applies schema, loads the auth user cache, starts HTTP, Socket.IO, the analyzer TCP server, and payment reconciliation crons. Schema ensure against Neon took about two minutes in this session. The process does not listen until that finishes, so a cold start looks like a dead API.

## Health

`GET /health` is liveness only. `GET /health/ready` now checks PostgreSQL (`SELECT 1`) and Redis (`PING`). Both returned `ok` on 2026-12-23.

## Auth model

Roles: `SUPER_ADMIN`, `LAB_MANAGER`, `RECEPTIONIST`, `PHLEBOTOMIST`, `LAB_TECH`, `PATHOLOGIST`, `B2B_FRANCHISEE`, `PATIENT`.

Permissions are resolved from the role, then replaced entirely when a user has an explicit custom permission array. Lab managers and super admins always pass permission checks. Pathologists do **not** have `RESULT_ENTRY` (four-eyes). `ROLE_ACCESS.md` still says pathologists can enter results; the code is the source of truth.

Passwords are bcrypt (cost 12). Refresh tokens are rotated and reuse revokes the user’s sessions. Access tokens can be blacklisted in Redis.

## Known architectural risks

1. SQL files are replayed on every boot. `ensureLabOpsSchema` warns and continues on many DDL errors, so a partial schema can look healthy.
2. `backend/database/migrations/` is not executed by Docker or boot. Docker init also omits auth, permissions, and later catalog fixes until the API starts.
3. Two billing stacks (`cashier_*` and `payment_*`) can diverge.
4. Child foreign keys are usually by UUID only, not composite `(tenant_id, id)`. Isolation is an application concern.
5. Deleting an `order_bookings` row cascades clinical and billing children.
6. There is no soft-delete column. Cancellation uses `cancelled_at`.
7. CI previously built only. It now runs unit tests. It still does not run Playwright or a database.

## Deployment note

This machine has Docker installed but the Docker daemon was not running, and Docker Desktop was not at the default path. Verification used the configured Neon and Upstash development services, not a local container.
