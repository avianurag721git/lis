# Remediation progress — fresh-tenant onboarding

Source of defects: `UAT-FT-20261223-mxzuy8fi/` (preserved, read-only). Plan: `REMEDIATION_PLAN.md`.

Status legend: DONE (code in workspace + typechecks), VERIFIED (automated test or browser evidence), OPEN.

## Stage status

| Stage | Scope | Status |
|---|---|---|
| 1 | Signup password policy (12–72), confirm field, auto sign-in → `/setup` | DONE (unit-tested policy) |
| 1 | 12-step `/setup` checklist computed from real data (`GET /tenants/onboarding`) | DONE |
| 2 | No default GSTIN / accreditation; invoices snapshot tenant GSTIN; NABL badge only when reg no. set | DONE (unit-tested defaults + GSTIN) |
| 2 | Tenant-branded login + QR verify; channel view replaces fake branch IDs | DONE |
| 3 | Catalog GET no longer seeds; explicit idempotent `POST /catalog/starter-catalog` | DONE |
| 3 | Catalog list (search/filter/paginate), price edit with reason, activate/deactivate, price history, TAT | DONE |
| 3 | Duplicate test → 409 `TEST_EXISTS`; assign analyte select starts empty (ALP contamination fix) | DONE |
| 3 | Package price history | DONE (no UI viewer for packages yet) |
| 4 | Staff management `/settings/staff`: create (temporary password shown once, forced change), edit role, deactivate/reactivate (sessions revoked), reset password, last-manager guard | VERIFIED (`e2e/staff-management.spec.ts`, 1 passed) |
| 8 | Audit sanitizer drops credential keys and patient identity keys (name/phone/mobile/DOB/address) at any depth; audit rows reference patients by id/UHID only | VERIFIED (unit: `onboardingRules.test.ts`) |
| 8 | D26: no tenant-facing "DiagLab" strings remain in `backend/src` / `frontend/src` (only internal storage keys and the platform super-admin console title) | DONE |
| 8 | `npm run test:unit` exit 0; `npm run build` exit 0 (backend tsc + frontend vite); backend and frontend `tsc --noEmit` clean. No lint script/config exists in the repo | VERIFIED |
| 5 | Report template builder `/settings/report-templates`: create (blank / from lab layout), duplicate, live preview + version preview, activate/deactivate, default, archive, department applicability, immutable versions (DB trigger), optimistic version check; PDF uses resolved template and records `template_version_id`; each issued PDF stored under its own key (`report_verifications.file_path`); signer always the verifying pathologist (`SIGNER_PROFILE_INCOMPLETE` if missing, never the requester) | VERIFIED (`e2e/report-templates.spec.ts`, 20 steps, 1 passed) |
| 5 | Tenant settings no longer has a second layout editor / mode selector; it links to Report templates (legacy layout remains the fallback until a template is active, so existing tenants are unchanged) | DONE |
| 6 | Age: DOB calendar math, integer completed years everywhere, normalized days for ranges, compact display in result/pathologist UIs, eGFR uses integer age | DONE (unit-tested) |
| 7 | Booking idempotency (`Idempotency-Key` on `POST /orders/book`, unique per tenant, replay returns same order) | VERIFIED (`e2e/billing-cancel-refund.spec.ts`) |
| 7 | Cancel paid bill from View bills (mandatory reason, confirm) → PENDING refund; Refunds tab; payout record (method, reference, cashier, time); reject with reason (reverses invoice refunded amount); audit `BILL_CANCELLED` / `REFUND_COMPLETED` / `REFUND_REJECTED` | VERIFIED (`e2e/billing-cancel-refund.spec.ts`, 1 passed) |
| 7 | STARTER entitlement: cashier cancel/refund recording is core on all plans; gateway refunds remain PRO+ (`requireFeature("refunds")`) | DONE (decision) |
| 8 | Final UAT run `UAT-FT-FINAL-20261223-r1` found a new defect: "Install starter catalog" made ~150 sequential queries (>30 s on the remote DB), so the browser's 30 s request timeout fired, showed an error and did not refresh, although the server completed. Fixed: install is set-based (multi-row inserts, ~8 round trips); the UI refreshes the list after an error and explains that re-installing only adds missing tests. r1 evidence kept as a failed run | DONE |
| 8 | Server enforces a reason when an existing non-zero price changes (400 `PRICE_REASON_REQUIRED`); previously UI-only | DONE |
| 8 | Catalog create-form labels associated with inputs (`htmlFor`/`id`) | DONE |
| 8 | Tests, docs, browser UAT on new tenant | IN PROGRESS (run r2) |

## Migration / schema

- `backend/database/2026_12_self_service_onboarding.sql` is applied at boot by `ensureLabOpsSchema`
  (after `ensureSamplesSchema`). Adds `order_bookings.idempotency_key` + unique partial index.
- The same migration adds refund lifecycle columns to `cashier_refunds` (`method`, `disbursement_reference`,
  `completed_by_user_id`, `completed_at`, `rejected_by_user_id`, `rejected_at`, `rejection_reason`, `updated_at`).
- Boot log shows a pre-existing `lab_results_status_check` violation from an older migration (existing rows
  in the shared dev DB); it is logged and boot continues. Not introduced by this remediation — investigate
  before production.

## Environment note

The dev database is remote (Neon); single API calls take 5–20 s. E2E specs use long timeouts accordingly.
Run with `E2E_SKIP_WEB_SERVER=1 npx playwright test <spec>` when servers are already running.

Several `tsx watch src/server.ts` processes for this repo are running on the workstation (one from 21 Dec
owns port 5000). Each restarts on any backend file edit and re-runs the boot schema DDL against the shared
database; the others fail to bind but still run the DDL. Run r2 of the final UAT failed because
`GET /tenants/onboarding` exceeded the browser's 30 s timeout while that DDL was running. Do not edit backend
files during a UAT run, and stop stale watchers before relying on timings.

Final UAT: `UAT_FINAL=1 UAT_EXEC_ID=<id> E2E_SKIP_WEB_SERVER=1 npx playwright test e2e/fresh-tenant-final-uat.spec.ts`.
Re-running with the same `UAT_EXEC_ID` resumes after the last passed section (state in the OS temp dir;
evidence without passwords in `docs/engineering/fresh-tenant-uat/<id>/`).

## Exact next steps

1. Known (pre-existing, not fixed): `nginx.conf` proxies browser navigations to `/billing`, `/orders` etc. to
   Express, so a hard refresh on those SPA routes in production may return JSON. Vite dev bypasses HTML.
   `/report-templates` was added to both proxy lists.
2. Finish the final UAT (run r3) and record results in `FRESH_TENANT_FINAL_UAT.md`.
3. Update readiness report, release checklist, feature inventory, API inventory and testing strategy.
