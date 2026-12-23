# Competitive LIS benchmark

Date: 2026-12-23  
Benchmarks are public product descriptions only: CrelioHealth LIS pages, OpenELIS Global feature lists, Clinisys Harvest / Orchard materials. No proprietary implementation was copied.

| Capability | DiagLab | Classification |
| --- | --- | --- |
| Patient registration and search | UHID, phone, name search | Already implemented correctly for a single-site lab |
| Duplicate detection | Phone reuse now conflicts on different names | Implemented but needs improvement (no merge, no fuzzy match) |
| Patient history | Longitudinal endpoint and UI hooks | Implemented but needs improvement |
| Test ordering, packages | Booking + packages | Already implemented correctly |
| Profiles / panels as first-class catalog | Tests have parameters; packages exist | Partially implemented |
| Add-on tests | Cashier can add items | Partially implemented |
| Order cancellation | API + billing desk for refund approvers | Implemented but needs improvement |
| Priority / STAT orders | Not a first-class order flag in the booking API reviewed | Missing |
| Referrals | Referral doctors and analytics | Already implemented correctly |
| Outsourced tests | B2B franchisee flow, not a full send-out lab module | Partially implemented |
| Accessioning and barcodes | Auto tubes, Code128, receive scan | Already implemented correctly |
| Sample rejection and recollection | Implemented with audit on recollection | Already implemented correctly |
| Sample storage / aliquot / archive | No location model | Missing |
| Department worklists | Pending results by department | Implemented but needs improvement |
| Analyzer integration | HL7 v2 MLLP and ASTM TCP plus HTTP ingest | Implemented but needs improvement (no outbound ORU proven here) |
| Result entry and formulas | Grid + formula engine | Already implemented correctly |
| Auto-verification | Not present | Missing |
| Reflex testing | Not present | Missing |
| Critical values | Catalog thresholds, panic alerts, ack required | Implemented but needs improvement (escalation workflow thin) |
| Result approval | Tech then pathologist, four-eyes | Already implemented correctly |
| QC / Westgard / LJ | Controls, rules, chart endpoint, holds | Implemented but needs improvement (not browser-tested) |
| PDF reports, QR verify, passcode portal | NABL engine | Already implemented correctly at design level; visual PDF QA not finished |
| Report template builder | Templates in DB; no admin CRUD UI/API | Partially implemented |
| Billing, discounts, GST | Cashier desk | Implemented but needs improvement (dual ledger) |
| Inventory and suppliers | Reagents and purchase orders | Partially implemented |
| Multi-tenant SaaS | Tenant header, SaaS admin | Already implemented correctly |
| Multi-branch inside one tenant | Not a first-class branch model | Missing / not the same as multi-tenant |
| Audit trail | Immutable table; incomplete writers | Partially implemented |
| HL7/FHIR hospital integration | Inbound analyzer only | Partially implemented |
| Patient portal | Passcode / magic link / account reports | Implemented but needs improvement |

## What to build next (product, not clone)

Prioritize patient safety and money: complete audit writers, unify or clearly isolate billing ledgers, password recovery and lockout, order worklist API, and QC-to-release enforcement tests. Do not add FHIR, aliquot storage, or auto-verification until a lab operating procedure defines the rules.
