# Release checklist

Date: 2026-12-23

| Gate | Status | Evidence |
| --- | --- | --- |
| Frontend build | Pass | `vite build` completed |
| Backend build | Pass | `backend/dist/server.js` present; `tsc --noEmit` exit 0 |
| Unit tests | Pass | `npm run test:unit` |
| Browser happy path | Pass | Playwright 1 passed |
| Auth negative checks | Partial | Bad password 401; lockout and reset missing |
| Authorization | Partial | Receptionist blocked from results; full role matrix not automated |
| Patient identity | Pass for phone conflict | API 409 |
| Sample traceability | Pass for happy path | Barcode collect and receive in Playwright |
| Result calculation | Pass for LFT indirect bilirubin and CKD-EPI eGFR | Browser values 0.7 and 97.575 |
| Report verify | Pass for QR token | Playwright |
| Billing consistency | Not verified this session | Dual ledger remains |
| Audit immutability | Partial | Patient create logged; trigger exists; coverage incomplete |
| Security review | Partial | Source review only |
| Accessibility | Not run | |
| Load test | Not run | Do not load-test the shared Neon database |
| Backup restore | Not run | Docker daemon was down |
| CI | Partial | Unit tests and builds; no Playwright; deploy placeholder |

## Before production

1. Disable demo seed and set production secrets.
2. Add password reset and account lockout.
3. Decide the system of record for payments and retire or isolate the other ledger.
4. Finish audit writers for remaining clinical and financial mutations.
5. Remove duplicate catalog parameters and misnamed departments.
6. Run staging UAT for reject/recollect, critical values, refunds, and PDF print.
7. Prove backup restore on a non-production database.
8. Add Playwright to CI against a disposable database.
