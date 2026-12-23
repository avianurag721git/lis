# Known issues

Date: 2026-12-23

| ID | Severity | Issue | Status |
| --- | --- | --- | --- |
| K1 | Critical | Playwright happy path | Fixed — 1 passed on 2026-12-23 |
| K2 | Critical | Audit log missing for several clinical mutations | Open |
| K3 | High | No password reset | Open |
| K4 | High | No per-account lockout | Open |
| K5 | High | Dual cashier vs legacy payment ledgers | Open |
| K6 | High | Schema ensure can continue after DDL warnings | Open |
| K7 | High | No order list API | Open |
| K8 | High | CI deploy job missing `runs-on` | Fixed |
| K9 | Medium | Patient merge and archive missing | Open |
| K10 | Medium | Report template admin CRUD missing | Open |
| K11 | Medium | Sample storage / aliquot missing | Open |
| K12 | Medium | PHI demographics plaintext | Open |
| K13 | Medium | `ROLE_ACCESS.md` still says pathologists can enter results | Open |
| K14 | Medium | Backup restore untested | Open |
| K15 | Low | `apps/web` and `apps/api` leftover trees | Open |
| K16 | Low | OCR and messaging skip or 503 when unconfigured | Accepted if documented to operators |
| K17 | High | LFT result grid shows duplicate parameters (`SGOT/AST` and `SGOT (AST)`) | Open |
| K18 | High | eGFR formula had hard-coded age and weight | Fixed — CKD-EPI 2021 |
| K19 | Medium | Result grid did not show calculated values after save | Fixed |
| K20 | Medium | Department list includes test names and a department named `he` | Open |
| K21 | Medium | Frontend main bundle is about 1.85 MB | Open |

## Fixed this engagement (pending full regression)

- Shared phone no longer silently merges a different patient name.
- Results cannot be entered before the sample is received in lab.
- Lab receive activates pending results.
- QC hold is checked at technician approval.
- Pathologist profile no longer invents a license number.
- Report template endpoints require permission and demographics.
- Public track requires a phone tail.
- Public trial onboard no longer calls the super-admin-only route.
- Readiness checks database and Redis.
