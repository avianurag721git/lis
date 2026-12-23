# Fresh-tenant UAT remediation plan

Source: `UAT-FT-20261223-mxzuy8fi/UAT_REPORT.md` (preserved unchanged as historical evidence).
Progress and test results: `REMEDIATION_PROGRESS.md`.

A defect is closed only when UI, backend, persistence, authorization, validation and a real browser run all pass.
"Test status" is updated in `REMEDIATION_PROGRESS.md` as each item is verified.

## Defect matrix

| ID | Defect (UAT finding) | Root cause | Severity | Backend fix | Frontend fix | Test status |
|---|---|---|---|---|---|---|
| D01 | Signup password UI allows 8 chars, API needs 12 | `OnboardingWizard` hardcodes `minLength={8}`; policy lives only in `auth.validation.ts` | High | Keep `passwordCreateSchema` (12–72) as the single policy; expose it from a shared constant | Shared `PASSWORD_MIN_LENGTH=12`, `MAX=72`; inline rule text; validate before submit; show server error | Planned |
| D02 | Signup success says "Redirecting" and stays on `/signup` | Public branch of the wizard renders a static success block with no navigation and no session | High | none | After trial onboard: sign the new admin in with the just-entered credentials, set tenant, navigate to `/setup` | Planned |
| D03 | Signup claims a "pre-configured LIS" but the catalog is empty | Trial onboard deliberately skips the catalog; first catalog GET seeds it silently | High | See D05 | Success copy and `/setup` checklist explain that the catalog is chosen explicitly | Planned |
| D04 | No first-time onboarding flow / resume | Not implemented | High | `GET /tenants/onboarding` computes step status from real data; `POST /tenants/onboarding/complete` stores `onboardingCompletedAt` | `/setup` page with checklist, progress %, links, resume after refresh/logout; lab managers land on `/setup` until complete | Planned |
| D05 | First `GET /orders/catalog` silently seeds shared starter tests and templates | `listCatalog` calls `ensureDefaultCatalogForTenant` on every read | Critical | Split into `ensureDefaultTemplatesForTenant` (report templates only, needed for PDF) and explicit idempotent `POST /catalog/starter-catalog`; remove catalog mutation from GET | "Install starter catalog" action on Catalog and `/setup`, with explanation | Planned |
| D06 | New tenant finance uses GSTIN `27AABCT1332L000` | Hardcoded in backend/frontend `defaultFinance()` and in the boot-time finance backfill SQL | Critical | Default `labGstin: ""`; backfill writes `''`; existing tenant data is not rewritten | Frontend default `""`; GSTIN placeholder shows format only; invoice omits GSTIN when blank | Planned |
| D07 | Login stays "DiagLab" after selecting the tenant | Login page fetches public branding only for subdomain hosts | Medium | Public branding endpoint already exists | Fetch `/saas-admin/branding/:tenant` when the organization selection changes; show lab name/logo/colors | Planned |
| D08 | Hardcoded branch IDs (`satellite`, `b2b-hub`) leak through localStorage and force Home collection | Frontend-only fake branch list persisted globally across tenants and users | High | No backend branch entity exists (documented limitation) | Branch selection is scoped per tenant+user and never changes the booking collection type; collection type always defaults to Walk-in | Planned |
| D09 | QR verification page branded DIAGLAB | Verify page hardcodes brand; verify API returns no lab identity | Medium | `verifyOrder` returns tenant `labName` and `logoUrl` only for valid tokens (no PHI) | Verify page shows returned lab identity; neutral text when invalid | Planned |
| D10 | Custom test acquired starter analyte ALP | Catalog assign panel pre-selects the first global parameter, so "Assign" attaches whatever is first | High (patient safety) | none (data model correct) | Analyte select starts empty; Assign disabled until a parameter is chosen; assigned list shows remove | Planned |
| D11 | No staff creation UI | Only `POST /auth/register` exists | Critical | Add `is_active`, staff create/update/activate/deactivate endpoints under `/users`, login and token checks reject inactive users, deactivation revokes sessions, audit log | Staff Management page: list, create (role, initial password policy), edit name/role, activate/deactivate | Planned |
| D12 | Catalog UI cannot set test price | `createTest` sends name/code only; no edit UI although `PATCH /catalog/tests/:id` exists | Critical | Price history table + audit on price change | Price on create; editable price in test list; INR display | Planned |
| D13 | First catalog assign did not persist | Same root as D10 plus silent "Assign failed." | Medium | none | Explicit selection, surfaced server error | Planned |
| D14 | No custom report-template creation | Only STANDARD/DETAILED modes + one layout in tenant settings | High | Templates stored as named, versioned layouts per tenant; activate/duplicate/archive; generated PDFs are stored immutably | Report Templates page with list/create/duplicate/activate and the existing live layout editor | Planned (largest item) |
| D15 | 25 settings labels unassociated | Labels without `htmlFor`/`id` | Low | none | Associate labels | Planned |
| D16 | Signup NABL wiped after settings save | Settings form saves default (empty) state when Save is clicked before `/tenants/config` loads | High | none | Disable Save until config has loaded; form initialises only from loaded config | Planned |
| D17 | PDF prints "NABL" badge and accreditation claim without a registration | Badge drawn regardless of registration; default `accreditationLine` claims NABL/ISO 15189 | High (false claim) | NABL badge only when `nablRegNo` set; default accreditation line empty | Settings explain the badge rule | Planned |
| D18 | Age 41 shown in booking, 40 stored, 40.999… in result entry | `ageDaysFromUnit(41)=round(41×365.25)`, then `floor(days/365.25)=40`; result grid prints raw float | High (patient safety) | When age is entered in years, `ageYears` is the entered integer; DOB path uses calendar-year difference, not division | Result entry and pathologist views show the resolved display age | Planned |
| D19 | PDF "40 Y ears" | Text extraction artifact of age defect; rendering fixed with D18 | Low | D18 | — | Planned |
| D20 | Paid bill cannot be cancelled from View bills | Cancel control only rendered in Collect payment for the selected unpaid bill | Critical | Cancel API already records a refund | View bills: paid bill → cancel with mandatory reason, shows paid/refundable amount and refund status | Planned |
| D21 | Refund stays `PENDING`; no completion path | No refund lifecycle API | Critical | Refund states PENDING → COMPLETED / REJECTED (+ FAILED retryable); `POST /cashier/refunds/:id/complete` (cash disbursement confirmation, method, reference) and `/reject`; idempotent; audited | Refund panel in View bills with "Confirm cash refunded" | Planned |
| D22 | STARTER disables refunds | `refunds` feature gates the legacy gateway refund API | Medium | Cashier cancellation refunds are a legal obligation and are not plan-gated; gateway refunds remain plan-gated and documented | UI explains plan restriction only for gateway refunds | Planned |
| D23 | Refund retry created another paid order | Test script booked a new order on each retry (automation defect, not product) | Low | Cancel/complete are idempotent per order/refund | — | Planned (verify) |
| D24 | Phlebotomy title hardcoded "home collection" | Static text | Low | none | Neutral title | Planned |
| D25 | Default branding flash before config loads | Layout renders defaults while `/tenants/config` loads | Low | none | Documented; not fixed in this pass unless time permits | Deferred |
| D26 | Shared demo-tenant defaults (DiagLab in UPI payee, WhatsApp welcome, inventory email subjects) | Hardcoded product strings | Medium | Use tenant branding name where tenant-facing | — | Planned (audit) |

## Stages

1. Signup policy, signup redirect, onboarding status API and `/setup` page (D01–D04).
2. Tenant defaults: GSTIN, accreditation, login branding, branch scoping, QR branding (D06–D09, D16, D17).
3. Catalog: explicit starter catalog, price create/edit with history, safe parameter assignment (D05, D10, D12, D13).
4. Staff management (D11).
5. Age consistency (D18, D19).
6. Billing cancellation and refund lifecycle (D20–D23).
7. Report template management and versioning (D14).
8. Regression tests, builds, then a brand-new fresh-tenant browser UAT with a new execution ID.
