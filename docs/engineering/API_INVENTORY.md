# API inventory

Date: 2026-12-23  
Mounts are from `backend/src/app.ts`. Most clinical routers are also aliased under `/api/...`.

Authorization column is the route guard. Object-level tenant checks live in services and were not exhaustively fuzzed.

## Public / unauthenticated

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/health` | none | Liveness only |
| GET | `/health/ready` | none | DB + Redis. Verified ok this session |
| GET | `/tenants` | none | Login tenant list |
| GET | `/saas-admin/branding/:subdomain` | none | Public branding |
| GET | `/saas-admin/subdomain-check` | none | |
| POST | `/saas-admin/trial-onboard` | rate limited | Public trial. Invalid body returned 400 earlier. Full onboard not executed |
| POST | `/auth/login` | tenant + rate limit | |
| POST | `/auth/register` | tenant; PATIENT public, staff gated | |
| POST | `/auth/refresh` | refresh token | |
| POST | `/platform-auth/login` | rate limited | Super admin portal |
| GET | `/verify/:orderId` | rate limited | Requires QR token; bare id is invalid |
| GET | `/api/reports/verify/:orderId` | rate limited | Same verifier |
| GET | `/api/reports/view/:passcode` | rate limited | Magic link |
| POST | `/api/reports/view/:passcode/unlock` | rate limited | Last-4 or DOB |
| GET | `/api/logistics/track/:bookingId` | rate limited | Requires `phoneTail` |
| GET/POST | `/api/kiosk/*` public | device key + rate limit | Catalog, book, confirm payment, magic report |
| POST | `/payments/webhook` | Stripe signature | Raw body |
| POST | `/api/b2b/wallet/webhook` | signature | |
| GET/POST | `/api/whatsapp/webhook` | Meta verify/signature | |
| GET | `/hl7-astm/health` | none | Gateway status |
| POST | `/hl7-astm/ingest/device` | `x-analyzer-key` | |

## Authenticated clinical and business

| Prefix | Representative operations | Permission |
| --- | --- | --- |
| `/auth/me`, `/auth/logout` | session | authenticated |
| `/patients` | list, get, create/search, register, update, longitudinal history | `PATIENT_MANAGE` |
| `/orders` | catalog, book, cancel, pipeline, home collection | `ORDER_CREATE` / `REFUND_APPROVE` / clinical roles |
| `/samples` | list, collect, transit, receive, rapid-scan, reject/recollect | collect / receive |
| `/lab-results` | pending, save draft, technician approve, rerun | `RESULT_ENTRY` |
| `/pathologist` | queue, verify, reject, profile | `PATHOLOGIST_VERIFY` |
| `/api/reports` | generate, download, presign, distribute, my reports | verify / staff / patient |
| `/reports` | active template, evaluate | result / verify / settings |
| `/cashier` | queue, bill, adjust, invoice, pay, PDF | `BILLING_CREATE` |
| `/billing` | legacy billing queue/invoice | `BILLING_CREATE` |
| `/invoices`, `/payments`, `/refunds` | legacy payment stack | billing access |
| `/b2b` | franchisees, wallet, bulk orders | wallet / lab admin |
| `/inventory` | reagents, POs, QC controls, LJ, holds, instruments | reagent / QC |
| `/catalog` | departments, tests, packages, studio, ranges | settings for writes |
| `/analytics` | dashboard, TAT, referrals, pipeline | `ANALYTICS_VIEW` |
| `/audit-logs` | list; mutations rejected | `SETTINGS_MANAGE` |
| `/users` | list, permission patch | lab admin |
| `/operations` | report regen, Stripe reconcile, status | settings / super admin |
| `/api/ocr/parse-prescription` | OCR | order or patient |
| `/api/ai` | co-pathologist | authenticated clinical |
| `/saas-admin/*` except public | tenant admin | platform super admin |
| `/referral-doctors` | search, frequent, create | booking roles |

## Added by the fresh-tenant remediation (2026-12-23)

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/tenants/onboarding` | SETTINGS_MANAGE | 12-step status computed from real data |
| POST | `/tenants/onboarding/acknowledge` | SETTINGS_MANAGE | Branding / billing / notifications review |
| POST | `/tenants/onboarding/complete` | SETTINGS_MANAGE | 409 until required steps are done |
| POST | `/catalog/starter-catalog` | SETTINGS_MANAGE | Optional, idempotent, create-only, unpriced |
| GET | `/catalog/tests` | SETTINGS_MANAGE | Search / department / status / pagination |
| GET | `/catalog/tests/:testId/price-history` | SETTINGS_MANAGE | Old/new price, reason, user, time |
| PATCH | `/catalog/tests/:testId` | SETTINGS_MANAGE | Changing a non-zero price needs `priceChangeReason` (400 `PRICE_REASON_REQUIRED`) |
| GET / POST | `/users` | lab manager / tenant admin | List, create staff (one-time temporary password) |
| PATCH | `/users/:userId` | lab manager / tenant admin | Name, role |
| POST | `/users/:userId/active` | lab manager / tenant admin | Deactivate revokes sessions |
| POST | `/users/:userId/reset-password` | lab manager / tenant admin | New one-time password |
| POST | `/auth/change-password` | authenticated | The only call allowed with a temporary password |
| GET / POST | `/report-templates` | manager roles + SETTINGS_MANAGE | List, create (BLANK / LAB_LAYOUT) |
| GET | `/report-templates/lab-layout` | same | Current tenant layout |
| GET / PATCH | `/report-templates/:id` | same | Detail with versions and issued count; name, description, departments |
| GET | `/report-templates/:id/versions/:version` | same | Immutable version |
| POST | `/report-templates/:id/versions` | same | Publish N+1 with change note; 409 on version conflict |
| POST | `/report-templates/:id/duplicate`, `/status`, `/default` | same | Default must be ACTIVE; default cannot be archived |
| POST | `/orders/book` | ORDER_CREATE | Accepts `Idempotency-Key`; replay returns the same order |
| GET | `/cashier/refunds` | BILLING_CREATE | Filter by status / order |
| POST | `/cashier/refunds/:refundId/complete` | BILLING_CREATE | Record out-of-band payout; idempotent |
| POST | `/cashier/refunds/:refundId/reject` | REFUND_APPROVE | PENDING only; reason required |

## Response shape

Successful clinical handlers generally return `{ success: true, data }`. Errors return `{ success: false, message, code }` and, outside production, a stack. Production hides 500 internals. Development still returns stacks, which is acceptable only on non-public hosts.

## Gaps versus a complete API test matrix

Not every route was called. Negative tests executed earlier: bad password 401, unauthenticated patients 401, receptionist lab-results 403, report template without demographics 400, public track without phone tail 400, identity conflict 409.

Missing from the product API: order list, self-service password reset (staff reset by a manager now exists), patient merge. Report template CRUD was added (see above).
