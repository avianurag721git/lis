# UI/UX audit

Date: 2026-12-23

## What was actually opened

Playwright completed the receptionist booking screen, barcode dialog, lab receiving, result grid, and pathologist sign-off. Calculated Bilirubin Indirect and eGFR appeared after save once the grid was fixed to apply the server response.

The booking page showed duplicate catalog rows for LFT and KFT, and the result grid showed both `SGOT/AST` and `SGOT (AST)`. Department filter included departments named after tests.

## Not yet completed in the browser

Responsive widths 320–1920, axe accessibility, visual baselines, and click-through of every page were not finished in this continuation. Those remain open.

## Known UI defects from source and prior runs

1. E2E selectors drifted from the live booking, receiving, and pathologist screens. Spec updated; result pending.
2. `PaymentPage.tsx` is unused; `/payments` redirects to `/billing`.
3. Order cancel was API-only until a billing-desk control was added for `REFUND_APPROVE`. Not browser-verified.
4. Operations Stripe reconcile was visible to users who would receive 403. Hidden unless super admin. Not browser-verified.
5. Public track page now asks for the last 4 digits before fetching. Not browser-verified.
6. Patient save errors now surface the server message.

## Design notes

The app already has role-specific desks (booking, phlebotomy, receiving, results, pathologist, cashier). A full visual redesign is not justified. Fixes should target broken controls, missing feedback, and permission-hidden actions.

## Accessibility

No axe run was executed. Keyboard and contrast remain unverified.
