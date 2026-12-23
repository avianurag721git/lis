# Fresh-tenant acceptance audit

**Execution ID:** `UAT-FT-20261223-mxzuy8fi`  
**Tenant under test:** `uatftmxzuy8fi`  
**Lab name at signup:** UAT Fresh Lab mxzuy8fi  
**Configured brand after settings save:** UAT Brand mxzuy8fi  
**Date:** 23 December 2026  
**Verdict:** **FAIL — a new customer cannot be onboarded without API or developer assistance**

This audit used a newly provisioned tenant. Demo, Apollo, and the other pre-existing login tenants were not reused as the lab under test. Demo credentials were used only as the isolation counterpart. Previous demo happy-path results were not treated as evidence.

Evidence directory: `lis/docs/engineering/fresh-tenant-uat/UAT-FT-20261223-mxzuy8fi/`  
Machine-readable checks: `evidence.json`  
Independent database re-read, browser recapture, PDF re-download, and QR re-check were performed after the first workflow pass.

## Objective

Establish whether DiagLab can onboard an entirely new customer through the product, persist that customer's configuration and clinical/financial records, and keep that tenant isolated, without manual database edits or developer assistance.

## What was executed

1. Confirmed API, database, and Redis health, and that subdomain `uatftmxzuy8fi` was unused.
2. Provisioned the tenant through the public `/signup` wizard.
3. Signed in as the new lab manager in the browser.
4. Configured branding, report mode, catalog, staff, and pathologist identity.
5. Registered a synthetic patient, booked a walk-in order, collected payment, processed the sample, entered results, approved as pathologist, generated the PDF, and verified the QR.
6. Attempted refund of a paid order.
7. Re-read PostgreSQL rows for tenant, users, catalog, templates, patient, order, sample, result, invoice, report, and refund.
8. Rechecked isolation against the demo tenant.
9. Re-downloaded the authorized PDF and compared it with the new tenant's current configuration.

Synthetic identities only. No real patient data was used.

## Verdict against the onboarding objective

The clinical path can be completed on a new tenant after several gaps are bypassed. Unassisted onboarding does **not** succeed.

A lab manager using only the product UI cannot:

- create receptionist, phlebotomist, lab technician, or pathologist accounts
- set a price on a newly created test
- create a custom report template
- keep the NABL number entered at signup after saving tenant settings
- cancel a paid bill from Billing & invoices
- complete a refund after cancellation

Those steps required `POST /auth/register`, `PATCH /catalog/tests`, catalog assignment APIs, and `POST /orders/:id/cancel`. That is developer or API assistance.

## What worked

| Area | Result | Evidence |
|---|---|---|
| Unique tenant provisioning | PASS | `saas_tenants.id=uatftmxzuy8fi`, plan `STARTER`, status `ACTIVE`; admin user persisted |
| Public login list | PASS | New tenant appears on `GET /tenants` |
| Admin browser login | PASS | Lab manager signed in to the new tenant |
| Empty catalog at signup | PASS | Immediately after signup: 0 departments, 0 tests, 0 report templates |
| Patient registration and booking | PASS | Patient `UAT Patient mxzuy8fi` and order `ORD-20261223-0001` persisted under the new tenant |
| Walk-in collection after clearing branch cache | PASS | `collection_type=WALK_IN` |
| Cashier payment | PASS | Invoice `INV-20261223-0001` `PAID`, paid=53100, net=53100 |
| Sample processing | PASS | `ORD-20261223-0001-GOLD-01` reached `RECEIVED_IN_LAB` |
| Result entry and pathologist approval | PASS | Result `PATHOLOGIST_VERIFIED` by Dr UAT Pathologist mxzuy8fi |
| Report generation | PASS | `order_reports` row and verify token persisted |
| QR cryptographic verify | PASS | Signed verify `valid=true`; unsigned verify `valid=false`; browser page showed current version for `ORD-20261223-0001` |
| Settings persistence of brand and DETAILED mode | PASS | After waiting for `/tenants/config`, reload showed `UAT Brand mxzuy8fi` and `DETAILED`; DB and API agree |
| Tenant isolation | PASS | Demo token could not read the new patient or download the new PDF; custom test absent from demo; no shared template IDs; no UAT patient/order rows under demo; JWT tenant won over `x-tenant-id=demo` |

Independent re-read on 23 December 2026 confirmed the clinical order is still `COMPLETED` / `PAID`, the sample is `RECEIVED_IN_LAB`, and the result is `PATHOLOGIST_VERIFIED`.

## Failures

### Onboarding

1. **Signup password UI does not match the API policy.** The signup field uses `minLength={8}`. Account creation requires 12 characters. An 8–11 character password can be submitted and is then rejected with `Password must be at least 12 characters`.
2. **Signup success does not enter the LIS.** The success screen says `Redirecting to your pre-configured LIS…` and remains on `/signup`. There is no navigation after public trial onboard.
3. **Signup claims a pre-configured LIS, but trial onboard does not seed a catalog.** Immediately after signup the new tenant had no departments, tests, or report templates.
4. **Login branding stays DiagLab.** After selecting `UAT Fresh Lab mxzuy8fi` / later `UAT Brand mxzuy8fi`, the login heading remained `DiagLab`.

### Hidden defaults and shared starter data

5. **First `GET /orders/catalog` silently seeds a shared starter catalog and two report templates.** After that call the new tenant had Biochemistry, Electrolytes, Hematology, Kidney Function Test (KFT), Lipid Profile, Liver Function Test (LFT), Thyroid Profile, plus STANDARD and DETAILED templates. Booking then showed CBC, Electrolytes, Glucose (Fasting), KFT Panel, LFT Panel, Lipid Profile, Thyroid Profile, and the custom test.
6. **New tenant finance uses the hardcoded GSTIN `27AABCT1332L000` and GST 18%.** Independent DB and settings reload both still show that GSTIN.
7. **Leftover `localStorage.diaglab_active_branch=satellite` changed the new lab's booking form to Home collection / Satellite Lab.** Branch IDs `satellite` and `b2b-hub` are hardcoded in the frontend and are not tenant-specific.
8. **The custom test acquired starter parameter ALP.** Independent DB read: custom test parameters are `ALP` and `UAT Glucose Fasting mxzuy8fi`. The catalog assign panel still defaults to starter analyte ALP.

### Laboratory configuration

9. **No UI to create staff.** Role & Permission Matrix lists the five persisted users and edits permissions. It has no create-staff control. Staff accounts were created through `POST /auth/register`.
10. **Catalog UI cannot set test price.** Create-test sends name and code only. Repository default is `price_minor=0`. Independent catalog page inspection found 0 price editor controls. Price 45000 was set later through `PATCH /catalog/tests`.
11. **Catalog UI assignment did not persist on the first attempt.** Department, test, and parameter rows were created in the UI. Assignment was completed through the catalog API after the UI left 0 assignment rows.
12. **No custom report-template creation.** There is no lab UI or tenant API to create a customer-specific template. The only templates are auto-seeded STANDARD and DETAILED. Settings can switch `reportTemplate` between those two modes.
13. **Tenant settings labels are not associated with inputs.** 25 labels on Tenant & Report Layout are unassociated, which blocks accessible and label-based operation.
14. **NABL number entered at signup was wiped.** Signup stored `UAT-NABL-MXZUY8FI`. After later settings activity, both `branding.nablRegNo` and `configuration.branding.nablRegNo` are empty. Settings reload shows an empty NABL field. The settings save payload sends the current form value, so a save from an unloaded or empty NABL field clears the stored number.
15. **First settings save did not persist.** The first UI save showed success while the database still had the old name and STANDARD. A later retry persisted `UAT Brand mxzuy8fi` and `DETAILED`. Reload persistence of those two fields passed only after waiting for config to load.

### PDF versus the new tenant template

The authorized PDF was re-downloaded and extracted independently.

Present and matching the new tenant:

- Brand `UAT Brand mxzuy8fi`
- Patient `UAT Patient mxzuy8fi`
- Custom department/test/parameter names
- Result value 92
- Pathologist `Dr UAT Pathologist mxzuy8fi` / `UAT-LIC-MXZUY8FI`
- No Demo Lab, Apollo Pathology, or `DiagLab Diagnostics` leak
- No default GSTIN printed on the PDF

Not matching the configured tenant:

16. **PDF does not contain `UAT-NABL-MXZUY8FI`.** Header prints `NABL UAT Brand mxzuy8fi` and the default line `NABL Accredited · ISO 15189:2022 Compliant`.
17. **PDF includes starter analyte ALP 92 U/L** on the custom glucose order.
18. **Age is clinically inconsistent.** Booking UI showed age 41. `patients.age_years` is 40. Result entry displayed `40.99931553730322Y`. PDF text extraction shows `40 Y ears / MALE`. Age 41 converted through 365.25-day years floors back to 40.
19. **QR verification page is branded `DIAGLAB`**, not the new tenant.

`pdf.matches-new-tenant-template` is FAIL. An earlier pass marked this check PASS because it ignored missing NABL, ALP contamination, and the age defect.

### Billing and refunds

20. **A paid bill cannot be cancelled from the billing UI.** View bills can open paid invoice `INV-20261223-0003`, but that view has Print PDF only and no Cancel order control. After payment, the order leaves the Collect payment queue, which is the only place Cancel order exists. Independent browser check: paid refund patient visible on View bills, cancel control absent.
21. **Refund persistence required the cancel API.** `POST /orders/3c170e2e-6f2e-4e2c-83bf-34fe4c6175e3/cancel` cancelled `ORD-20261223-0005`, set invoice `INV-20261223-0003` to `CANCELLED`, and inserted `cashier_refunds.amount_minor=53100`.
22. **The refund remains `PENDING`.** No product path updates `cashier_refunds` to `COMPLETED`. Analytics and SaaS revenue only count `COMPLETED` refunds.
23. **STARTER plan has `refundsFeature=false`.** The legacy `/refunds` API is gated on the refunds feature. A new STARTER customer cannot use that refund stack.
24. **Earlier unpaid cancellations produced no refund rows**, which is expected, but those attempts did not prove paid-order refund. Paid-order refund was proven only after the independent API cancel.

### Other product defects found during the run

25. **Phlebotomy page title is hardcoded `Phlebotomist — home collection`** even when the order under test was walk-in.
26. **Several authenticated screens briefly render default branding** (`Diagnostic Lab Management System`, tenant slug, empty catalog) before `/tenants/config` returns. After wait, branding recovered to `UAT Brand mxzuy8fi`. This is a load-order defect, not proof that settings failed to persist.

## Assistance that was required

| Gap | What the UI could not do | What was used instead |
|---|---|---|
| Staff accounts | No create-staff screen | `POST /auth/register` as lab manager |
| Test price | No price field; UI create stored 0 | `PATCH /catalog/tests` |
| Parameter assignment | First UI assign left 0 rows | Catalog assign API |
| Reference ranges | UI save left incomplete confirmation | Catalog API confirmation |
| Paid-order refund | View bills has no cancel; paid bills leave the collect queue | `POST /orders/:id/cancel` |
| Custom report template | No create path | Not completed; only auto-seeded STANDARD/DETAILED exist |

No manual SQL inserts or updates were used to make the tenant work.

## Isolation result

Isolation of clinical and report data held:

- Demo token `GET` of the new patient: HTTP 404
- Demo token download of the new report: HTTP 404
- New tenant patient list contained no demo-like leaks
- Custom test name absent from demo
- Shared report template IDs with demo: 0
- UAT patient/order rows under demo: 0
- New-tenant JWT with `x-tenant-id=demo` still returned `UAT Patient mxzuy8fi`

Isolation does **not** mean the new tenant is free of shared product defaults. The starter catalog, default GSTIN, DiagLab login brand, hardcoded branch IDs, and DIAGLAB QR page are shared product dependencies.

## Recovered automation misses

These are recorded so they are not mistaken for product results:

- The first results-entry wait timed out because the pending `<option>` was not visible. A later pass selected the attached option and completed approval.
- Early billing and receiving screenshots were taken while the UI still showed Processing or Loading. Later database re-reads are the persistence results.
- The first sample barcode scrape matched the patient UHID. The retry used `ORD-20261223-0001-GOLD-01`.
- An early settings-reload check ran before config loaded and falsely looked like a persistence failure. After waiting for `/tenants/config`, brand and DETAILED reloaded correctly. NABL remained empty because the database value is empty.
- An early booking screenshot showed Tests (0) because the catalog had not loaded. After wait, the booking UI showed LFT Panel and the other starter tests.

`uat.complete-unhandled` remains in `evidence.json` as a recovered script timeout, not as a clinical-path failure.

## Database persistence snapshot

Independent re-read of tenant `uatftmxzuy8fi`:

- Branding name: `UAT Brand mxzuy8fi`
- Report template: `DETAILED`
- NABL: empty
- GSTIN: `27AABCT1332L000`
- Users: lab manager, receptionist, phlebotomist, lab tech, pathologist
- Custom test `UAT Glucose mxzuy8fi` price 45000, plus 7 starter tests
- Templates: STANDARD `Standard Lab Report`, DETAILED `Detailed Lab Report`
- Clinical order `ORD-20261223-0001`: `COMPLETED` / `PAID`
- Sample `ORD-20261223-0001-GOLD-01`: `RECEIVED_IN_LAB`
- Result: `PATHOLOGIST_VERIFIED`
- Invoice `INV-20261223-0001`: `PAID` 53100
- Refund order `ORD-20261223-0005`: `CANCELLED`
- Refund: 53100, status `PENDING`

## Conclusion

The LIS can create a new tenant, authenticate its admin, and, after API assistance, run one synthetic order through payment, sample receipt, result entry, pathologist approval, PDF generation, and QR verification. Tenant clinical data stayed isolated from demo.

The LIS cannot currently onboard an entirely new customer without assistance. Staff creation, test pricing, reliable catalog assignment, custom report templates, NABL retention, paid-bill cancellation in the UI, and refund completion are not available as a complete self-serve path. Shared starter catalog data, default GSTIN, cached branch IDs, and DiagLab branding also leak into the new tenant.

**Acceptance result: FAIL.**
