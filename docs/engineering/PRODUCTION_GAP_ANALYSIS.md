# Production gap analysis

Date: 2026-12-23

## Must close before production

1. **Clinical browser workflow not yet proven green.** Playwright happy path previously failed on stale selectors. A re-run is in progress or pending record.
2. **Audit coverage is incomplete.** Login, pathologist actions, recollection, order book/cancel, and cashier payment are logged. Patient create/update, sample collect/receive, result draft/approve, inventory, and discounts are not consistently logged.
3. **No password reset and no account lockout.** Credential rate limiting exists (30 / 15 min) but is not a per-account lockout.
4. **Dual billing stacks.** Production UI uses cashier. Legacy `/payments` and reconciliation still exist and can diverge.
5. **Schema boot can swallow DDL errors.** A production deploy needs a verified migration, not only “API started”.
6. **PHI.** National ID is encrypted. Name, phone, and date of birth are plaintext. This is a control gap, not a certification claim.
7. **Backup/restore was not tested.** Docker daemon was down; no restore evidence exists.
8. **CI does not run Playwright or database tests.** Deploy job is a placeholder and currently lacks `runs-on`.

## Should close before a wide rollout

- Order list API and UI worklist for reception.
- Patient merge with audit.
- Report template administration.
- Critical-value escalation beyond acknowledgment.
- WhatsApp/SMS only when credentials exist; document the skip behavior for operators.
- OCR and AI must stay human-reviewed. They already fail closed or fall back; do not auto-release.

## Acceptable for staging / UAT

The core pipeline exists: book, barcode, collect, receive, result entry, pathologist sign-off, PDF, cashier. Staging can proceed after the browser happy path and the audit gaps are addressed, with demo seed disabled and production secrets set.

## Out of current scope unless a lab asks

FHIR server, aliquot freezers, auto-verification, and multi-branch inside one tenant.
