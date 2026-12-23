# Tenant defaults audit

Defects: D06–D09, D17, D24, D26.

| Item | Before (UAT) | Now | Existing tenants |
|---|---|---|---|
| Default GSTIN | Every new lab got `27AABCT1332L000` (backend and frontend defaults, boot backfill) | Empty. The invoice omits the GSTIN line when blank. The field validates GSTIN structure when filled (`gstin.ts`) | Stored values are not rewritten |
| Accreditation line | Default text claimed NABL / ISO 15189 | Empty by default | Not rewritten |
| NABL badge on PDF | Drawn regardless of registration | Drawn only when `nablRegNo` is set. Signup and settings explain the rule | Labs with a registration number keep the badge |
| Login branding | Product name until a subdomain host was used | Login fetches public branding when the organization selection changes | — |
| QR verification page | Hardcoded product brand | `verifyOrder` returns the lab name and logo for valid tokens only (no PHI); invalid tokens show neutral text | — |
| Branch selection | Fake branch ids (`satellite`, `b2b-hub`) shared across tenants and users, forcing Home collection | Selection scoped per tenant and user; booking always defaults to Walk-in. There is still no backend branch entity (documented limit) | — |
| Phlebotomy title (D24) | "Home collection" | "Sample collection" with neutral subtitle | — |
| Kiosk UPI payee (D26) | Product-named default payee | `KIOSK_UPI_VPA` defaults to empty; the kiosk shows "pay at the desk" when unset instead of a QR to someone else's account | Configured payees unchanged |
| Product strings (D26) | DiagLab in tenant-facing strings | None remain in `backend/src` or `frontend/src` tenant-facing UI; remaining matches are internal storage keys, dev-only secrets defaults, and the platform super-admin console title | — |

## Verification

- Unit: `onboardingRules.test.ts` asserts `defaultFinance().labGstin === ""`, empty accreditation line and NABL number, and GSTIN validation.
- Browser: final UAT section B (new tenant settings show blank GSTIN, NABL number and accreditation; saving keeps GSTIN blank; login shows the new lab name) and section G (issued PDF has the lab name, no NABL text, no borrowed GSTIN, no product brand; public verify page shows the lab).
