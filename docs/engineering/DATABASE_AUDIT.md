# Database audit

Date: 2026-12-23  
Engine: PostgreSQL. This session’s API used the configured Neon development database. Docker Postgres was not started (daemon down).

## How schema is applied

`ensureLabOpsSchema()` replays SQL files on every API boot. `backend/database/migrations/001–003` are not part of that boot path. Docker init SQL is a subset. Many DDL failures are logged and skipped, so boot success is not proof that every constraint exists.

## Core tables discovered

| Area | Tables |
| --- | --- |
| Tenancy / SaaS | `saas_tenants`, `subscriptions`, `tenant_usage_metrics` |
| Auth | `auth_users`, `auth_refresh_sessions`, `tenant_user_permissions` |
| Patients | `patients` (UHID unique per tenant; PHI national ID columns added later) |
| Catalog | `departments`, `tests`, `parameters`, `test_parameter_assignments`, `parameter_normal_ranges`, `test_packages`, `test_package_items`, `report_templates`, `report_template_items` |
| Orders / samples | `order_bookings`, `order_items`, `samples`, `sample_tests` |
| Results / reports | `lab_results`, `lab_result_entries`, `panic_alerts`, `pathologist_profiles`, `order_reports`, `report_distributions`, `report_magic_links` |
| QC / inventory | `reagents`, `reagent_deductions`, `control_sample_results`, `qc_holds`, `lab_instruments`, `purchase_orders` |
| Billing | `cashier_invoices`, `cashier_payments`, plus legacy `invoices`, `payment_transactions`, `idempotency_keys`, `refunds`, `ledger_entries` |
| B2B | `b2b_franchisees`, `b2b_prices`, `b2b_package_prices`, `b2b_wallet_transactions`, `referral_doctors` |
| Logistics / kiosk | `home_collection_trips`, `whatsapp_sessions`, `queue_tokens` |
| Audit / jobs | `audit_logs`, `background_jobs`, `operations_job_runs` |

## Integrity observations

1. **Tenant isolation is mostly application-enforced.** Child FKs are typically `REFERENCES parent(id)` without a composite `(tenant_id, id)` key. A missing `tenant_id` predicate in a join can leak or mix rows. Several such joins were patched in this session (order reload, home collection, pathologist reject, pending results, longitudinal history).
2. **Order delete cascades.** `order_items` and `samples` reference `order_bookings` with `ON DELETE CASCADE`. There is no application delete-order API, but a direct SQL delete would destroy clinical children.
3. **Barcode uniqueness** is `UNIQUE (tenant_id, barcode)`.
4. **Patient identity** is unique on `(tenant_id, uhid)` and `(tenant_id, patient_code)`. Phone is not unique, which is correct for households. Reuse now requires a matching name.
5. **Money** is stored as integer minor units (`*_minor BIGINT`).
6. **Audit immutability** is enforced by triggers that reject UPDATE and DELETE on `audit_logs`.
7. **No soft-delete columns** on patients or orders. Cancellation uses status / `cancelled_at`.
8. **Two ledgers.** Cashier tables and `payment_transactions` can represent the same commercial event differently. Reconciliation cron targets the legacy payment stack.
9. **Global unique payment references** (legacy stack) can collide across tenants if references are not tenant-scoped. Not re-verified with a live insert in this continuation.
10. **Timestamps** use `TIMESTAMPTZ`. Dashboard date-boundary correctness was not independently measured.

## Tests not executed

- Referential integrity under concurrent updates
- Deadlock and connection-pool exhaustion
- Migration rollback
- Backup restore
- Large-dataset pagination

Do not run destructive schema tests against the Neon development database used by this workstation.
