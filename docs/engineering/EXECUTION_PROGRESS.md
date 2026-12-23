# Execution progress

Date: 2026-12-23

## Completed

- Repository discovery and engineering docs under `docs/engineering/`.
- Unit tests, including Westgard, passed.
- Backend and frontend typecheck passed.
- Frontend production build passed. Backend dist present.
- API readiness passed after schema boot.
- Playwright happy path passed after selector, calculated-result, timeout, and eGFR fixes.
- Patient create audit verified live.
- Hard-coded eGFR formula replaced with CKD-EPI 2021.

## Remaining

- Password reset and account lockout.
- Broader audit coverage and duplicate catalog cleanup.
- Billing ledger reconciliation.
- Browser tests for reject/recollect, critical values, billing, kiosk, inventory.
- Accessibility, visual regression, load test, backup restore.
- CI Playwright against a disposable database.

## Test commands

```
npm run test:unit
npx tsc -p backend/tsconfig.json --noEmit
npx tsc -b frontend
npm run build
npx playwright test --reporter=list
```

API and Vite must already be listening, or Playwright will start them. Schema boot against Neon takes about two minutes.

## Next action

Staging UAT of the workflows listed as not executed in `E2E_WORKFLOW_RESULTS.md`. Do not mark the release production-ready until `RELEASE_CHECKLIST.md` production items are closed.
