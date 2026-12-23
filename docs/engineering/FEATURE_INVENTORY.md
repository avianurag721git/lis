# Feature inventory

Date: 2026-12-23  
Classification is based on tracing frontend, API, schema, validation, and authorization. A button or route alone is not “complete”. Automated tests are **Pass** only where a test was actually executed in this session. UI tests are **Pass** only where the browser workflow was observed.

Legend: FE/BE/DB = Implemented / Partial / Missing. Status = Complete / Partial / Defective / Missing.

| Module | Feature | Frontend | Backend | Database | Validation | Authorization | Automated Tests | UI Tests | Status | Priority |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Auth | Tenant login, JWT access + refresh cookie | Implemented | Implemented | Implemented | Implemented | Implemented | Pass (unit permissions; API login/401) | Partial (login reached booking) | Partial | Critical |
| Auth | Logout and refresh rotation | Implemented | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Partial | High |
| Auth | Password reset / forgot password | Missing | Missing | Missing | Missing | Missing | Missing | Missing | Missing | High |
| Auth | Account lockout after failed logins | Missing | Missing | Missing | Missing | Missing | Missing | Missing | Missing | High |
| Auth | Public PATIENT self-registration | Implemented | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Partial | Medium |
| Auth | RBAC permissions and custom overrides | Implemented | Implemented | Implemented | Implemented | Implemented | Pass (permissions unit) | Missing | Partial | Critical |
| Patients | Register, search, UHID | Implemented | Implemented | Implemented | Implemented | Implemented | Pass (identity unit; API create) | Partial | Partial | Critical |
| Patients | Shared phone, different name must not merge | Implemented | Implemented | Implemented | Implemented | Implemented | Pass (unit + API 409) | Missing | Complete | Critical |
| Patients | Update demographics | Implemented | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Partial | High |
| Patients | Longitudinal history | Implemented | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Partial | High |
| Patients | National ID encrypt/mask; reveal limited to lab manager | Partial | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Partial | Critical |
| Patients | Patient merge | Missing | Missing | Missing | Missing | Missing | Missing | Missing | Missing | Medium |
| Patients | Soft delete / archive | Missing | Missing | Missing | Missing | Missing | Missing | Missing | Missing | Medium |
| Catalog | Departments, tests, parameters, ranges, packages | Implemented | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Partial | Critical |
| Catalog | Test studio formulas | Implemented | Implemented | Implemented | Implemented | Implemented | Pass (formula engine unit) | Missing | Partial | High |
| Catalog | Historical reports snapshot ranges | Partial | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Partial | Critical |
| Orders | Book tests/packages, barcodes | Implemented | Implemented | Implemented | Implemented | Implemented | Missing (API book succeeded earlier) | Partial | Partial | Critical |
| Orders | Home collection | Implemented | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Partial | High |
| Orders | Cancel order | Partial (billing desk, refund permission) | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Partial | High |
| Orders | Order list / search API | Missing | Missing | Missing | Missing | Missing | Missing | Missing | Missing | High |
| Orders | Add-on after booking | Partial (cashier adjust) | Partial | Implemented | Implemented | Implemented | Missing | Missing | Partial | Medium |
| Samples | Collect, transit, receive, reject, recollect | Implemented | Implemented | Implemented | Implemented | Implemented | Missing | Partial | Partial | Critical |
| Samples | Barcode uniqueness and Code128 stickers | Implemented | Implemented | Implemented | Implemented | Implemented | Missing | Partial | Partial | Critical |
| Samples | Results open only after RECEIVED_IN_LAB | Implemented | Implemented | Implemented | Implemented | Implemented | Missing (API verified earlier) | Missing | Complete | Critical |
| Samples | Storage location / aliquot / archival | Missing | Missing | Missing | Missing | Missing | Missing | Missing | Missing | Medium |
| Results | Manual entry, draft, calculated params | Implemented | Implemented | Implemented | Implemented | Implemented | Pass (formula unit) | Missing | Partial | Critical |
| Results | Reference range, H/L/CRITICAL from catalog | Implemented | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Partial | Critical |
| Results | Critical acknowledgment before tech approve | Implemented | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Partial | Critical |
| Results | Technician approve then pathologist verify | Implemented | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Partial | Critical |
| Results | QC hold blocks technician and pathologist | Partial | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Partial | Critical |
| Results | Analyzer HL7/ASTM ingest | Implemented | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Partial | High |
| Results | Auto-verification rules | Missing | Missing | Missing | Missing | Missing | Missing | Missing | Missing | Medium |
| Results | Reflex testing | Missing | Missing | Missing | Missing | Missing | Missing | Missing | Missing | Medium |
| QC | Controls, Westgard, Levey-Jennings, holds | Implemented | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Partial | High |
| QC | Instrument calibration records | Partial | Partial | Implemented | Partial | Implemented | Missing | Missing | Partial | Medium |
| Reports | NABL PDF, QR token, passcode portal | Implemented | Implemented | Implemented | Implemented | Implemented | Pass (layout unit) | Missing | Partial | Critical |
| Reports | Template admin CRUD HTTP | Missing | Partial (read/evaluate) | Implemented | Implemented | Implemented | Missing | Missing | Partial | Medium |
| Reports | WhatsApp/SMS/email dispatch | Partial | Partial (skips if unconfigured) | Implemented | Implemented | Implemented | Missing | Missing | Partial | High |
| Billing | Cashier invoice, GST, split pay, PDF | Implemented | Implemented | Implemented | Implemented | Implemented | Pass (discount unit) | Missing | Partial | Critical |
| Billing | Refunds | Partial | Partial (legacy + cancel) | Implemented | Implemented | Implemented | Missing | Missing | Partial | Critical |
| Billing | Legacy Stripe invoice stack | Missing (redirected) | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Defective | High |
| B2B | Franchisee wallet, rate card, bulk orders | Implemented | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Partial | High |
| Inventory | Reagents, POs, deductions | Implemented | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Partial | High |
| Analytics | Dashboard, TAT, referrals, rejections | Implemented | Implemented | Implemented | Implemented | Implemented | Pass (dashboard view unit) | Missing | Partial | Medium |
| Audit | Immutable audit log viewer | Implemented | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Partial | Critical |
| Audit | Coverage of clinical mutations | Partial | Partial | Implemented | Missing | Implemented | Missing | Missing | Defective | Critical |
| Kiosk | Device-bound booking and magic report | Implemented | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Partial | High |
| OCR | Prescription parse | Partial | Partial (503 without key) | Missing | Implemented | Implemented | Missing | Missing | Partial | Low |
| Logistics | Home collection tracking with phone tail | Implemented | Implemented | Implemented | Implemented | Implemented | Missing (API 400 without tail) | Missing | Partial | High |
| SaaS | Tenant admin, trial onboard | Implemented | Implemented | Implemented | Implemented | Implemented | Missing | Missing | Partial | High |
| Ops | Health liveness and readiness | Missing | Implemented | Implemented | Missing | Missing | Missing (ready returned ok) | Missing | Partial | High |
| AI | Co-pathologist assist | Partial | Partial (fallback if no provider) | Missing | Implemented | Implemented | Missing | Missing | Partial | Low |

## Counts (this inventory)

- Rows classified: 52
- Complete: 2 (identity conflict, receive-before-results). Both were verified at API level, not by a full browser suite.
- Partial: 39
- Defective: 2 (dual billing, incomplete audit)
- Missing: 9

These counts will change after the Playwright run and remaining module tests.
