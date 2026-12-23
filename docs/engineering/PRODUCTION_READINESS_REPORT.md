# Production readiness report

Date: 2026-12-23

## 1. Application overview

DiagLab is a multi-tenant LIS: React/Vite frontend, Express/TypeScript API, PostgreSQL, Redis. Clinical path: register, book, barcode, collect, receive, result entry, pathologist verify, PDF, dispatch. Cashier billing runs beside the clinical path. See `ARCHITECTURE_AUDIT.md`.

## 2. Feature coverage

Inventory rows: 52. Complete after this session’s verification: patient identity conflict, receive-before-results, and the browser happy path for one synthetic order. Most modules remain partial because they were traced in code but not fully exercised. Missing items include password reset, account lockout, patient merge, order list API, sample storage, reflex testing, and auto-verification. Defective areas: dual billing ledgers, incomplete audit coverage, duplicate catalog parameters, and departments named after tests.

## 3. Testing results

| Suite | Result |
| --- | --- |
| `npm run test:unit` | Passed, including new Westgard checks |
| Backend `tsc --noEmit` | Passed |
| Frontend `tsc -b` | Passed |
| Frontend `vite build` | Passed; main chunk 1,852 kB (519 kB gzip) |
| Backend `tsc` build | `backend/dist/server.js` present |
| Playwright happy path | 1 passed |
| API smoke | Login 401, RBAC 403, identity 409, audit create, readiness ok |

Not run: coverage percentages, Supertest matrix, k6, axe, visual baselines, backup restore, load test.

## 4. Defects fixed

| Module | Root cause | Impact | Fix | Verification |
| --- | --- | --- | --- | --- |
| Patients | Shared phone reused a different person’s record | Wrong patient identity | Conflict unless names match | Unit test and API 409 |
| Results | Entry allowed before lab receipt | Results on unreceived samples | Require `RECEIVED_IN_LAB` | Earlier API check |
| Receiving | Receive did not open result rows | Worklist stayed empty | Activate processing on accept | Earlier API check and e2e |
| QC | Hold blocked pathologist only | Technician could approve during QC hold | Check hold on technician approve | Code review; hold scenario not live-tested |
| Pathologist profile | Missing profile invented a license | False signer identity | Empty profile until saved | Code review |
| Reports | Template helpers unauthenticated by permission and defaulted age | Wrong reference context | Permission + required demographics | Earlier API 400 |
| Public track | Booking id alone returned trip details | PHI leak | Require last 4 phone digits | Earlier API 400 |
| Signup | Public page called super-admin onboard | Trial signup broken | Public rate-limited trial route | Invalid payload 400; full onboard not executed |
| Result grid | Calculated values not copied back after save | Technician saw blank calculated results | Apply save response to drafts | Playwright saw 0.7 and 97.575 |
| eGFR catalog | Formula hard-coded age 40 and weight 70 | Wrong eGFR for other ages | CKD-EPI 2021 plus boot SQL | Live formula and recomputed 97.575 |
| Audit | Patient create was not logged | No trail for registration | Audit on create/update, sample collect/receive, result save/approve | Patient create audit row observed |
| Health | Liveness ignored dependencies | Dead DB looked healthy | `/health/ready` | Ready returned ok |
| CI | Deploy job had no runner | Workflow invalid | Added `runs-on` | File inspection |

## 5. Features implemented

No large new modules were added. Changes were corrections to existing workflows: identity, sample-to-result gating, calculated-result display, eGFR formula, audit writers, readiness, trial onboard, cancel control, and public-track second factor.

## 6. Security findings

See `SECURITY_AUDIT.md`. No new unauthenticated clinical dump was confirmed after the track and verify fixes. Outstanding high items: no lockout, no password reset, plaintext demographics, incomplete audit, public trial onboard.

## 7. Performance findings

Frontend production main chunk is about 1.85 MB. API cold start waits on remote schema ensure. No load test was run against Neon.

## 8. UI/UX findings

Order booking, barcode modal, receiving, result grid, and pathologist sign-off worked in the passing Playwright run. Calculated fields now refresh after save. Catalog still shows duplicate LFT parameters and duplicate test names. Department list includes test names. Full responsive and accessibility audit was not completed.

## 9. Outstanding risks

- Password reset and account lockout missing
- Dual cashier and legacy payment ledgers
- Audit still missing for inventory, discounts, and some configuration changes
- Duplicate parameters on LFT
- PHI name/phone/DOB plaintext
- Backup restore untested
- No CI browser or database tests
- Schema boot can warn and continue
- Historical reports and PDF visual QA not rechecked in this continuation beyond QR verification

## 10. Final release recommendation

**READY FOR STAGING / UAT**

The clinical happy path passed in a real browser against the running API, builds passed, and the identity, authorization, calculated-result, and eGFR defects found during that run were fixed and rechecked. The product is not ready for production: authentication recovery, financial ledger unification, backup restore, load, accessibility, and remaining audit gaps are unverified or unfinished. Do not treat this as HIPAA, NABL, or ISO certification.
