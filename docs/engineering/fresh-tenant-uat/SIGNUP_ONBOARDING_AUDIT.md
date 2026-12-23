# Signup and onboarding audit

Defects: D01–D04, D15, D16 (`REMEDIATION_PLAN.md`). Historical evidence: `UAT-FT-20261223-mxzuy8fi/` (unchanged).

## What changed

| Area | Before (UAT) | Now |
|---|---|---|
| Password policy | UI allowed 8 characters; API required 12 | One policy (`passwordCreateSchema`, 12–72 characters) used by signup, staff creation and change-password. The UI shows the rule inline, validates before submit, and keeps "Launch my LIS" disabled while the password is too short or the confirmation differs |
| Confirmation | none | Required "Confirm password" field; mismatch shows "Passwords do not match." |
| After signup | Static "Redirecting…" message, stayed on `/signup` | Signs the new lab manager in with the credentials just entered and navigates to `/setup`. If sign-in fails, a button leads to `/login?next=/setup` |
| Catalog claim | "Pre-configured LIS" with an empty catalog | Copy no longer claims a pre-configured catalog; `/setup` and the catalog page explain the optional starter catalog |
| First-run flow | none | `/setup`: 12 steps computed from real data (`GET /tenants/onboarding`), progress %, resume at any time, "Mark as reviewed" for steps without an objective signal (branding, billing, notifications), "Mark laboratory ready" (`POST /tenants/onboarding/complete`) only when the required steps are done |
| Settings wipe (D16) | Saving before config loaded overwrote NABL with empty values | Save buttons stay disabled until `/tenants/config` has loaded |
| Labels (D15) | 25 settings labels not associated | Settings labels use `htmlFor`/`id`; catalog create-form labels were associated in this pass as well |

Required go-live steps: organization, location, departments, catalog, pricing, report templates, roles (at least one active pathologist).
Optional: branding, staff (>1 account), billing review, report delivery review.

## Verification

- Unit: `backend/src/modules/tenant/onboardingRules.test.ts` (policy boundaries 11/12/72/73), `onboarding.test.ts`.
- Browser: final UAT section A (11-character password refused in the UI, mismatch refused, valid signup lands on `/setup`, catalog and pricing steps start as not done) and section F (all steps reached from real configuration, lab marked ready, 100%). See `FRESH_TENANT_FINAL_UAT.md`.

## Known limits

- The trial endpoint has no email verification or CAPTCHA; it is rate limited only.
- The default-branding flash before `/tenants/config` loads (D25) is deferred.
