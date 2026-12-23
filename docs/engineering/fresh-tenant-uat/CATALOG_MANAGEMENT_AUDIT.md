# Catalog management audit

Defects: D03, D05, D10, D12, D13.

## Behaviour now

| Concern | Implementation |
|---|---|
| Reads never write | `GET /orders/catalog` and `GET /catalog/*` no longer call the seeding routine. Only report templates needed for PDF rendering are ensured (`ensureDefaultTemplatesForTenant`) |
| Starter catalog is explicit | `POST /catalog/starter-catalog` (SETTINGS_MANAGE), exposed as "Install starter catalog" on the catalog page. 7 tests (CBC, fasting glucose, LFT, KFT, lipid profile, thyroid profile, electrolytes) with generic adult ranges. Installed **without prices**. Idempotent under an advisory lock; create-only: never modifies an existing test, price or range. Each installed test owns its parameters, so nothing is shared with tests the lab built |
| Catalog list | `GET /catalog/tests` with search, department and status filters and pagination; UI table with price, TAT, status, edit, price history, activate/deactivate and a link to parameters |
| Duplicates | Same name in a department or same code → 409 `TEST_EXISTS` with the clashing test named; also enforced on code edits |
| Parameter assignment | The analyte select starts empty ("Choose a parameter…"); Assign is disabled until one is chosen; server errors are shown; assigned list has remove. This is the fix for the ALP contamination seen in the UAT |
| Inactive tests | Not bookable: excluded from the booking catalog, the B2B rate card filters `is_active`, and `cashier.adjustItems` rejects them with `TEST_INACTIVE` |
| Accessibility | Create-form labels are associated with their inputs (`htmlFor`/`id`) |

## Verification

- Browser, final UAT section C on a new tenant:
  - The catalog is empty after two reads (section A).
  - The starter install adds 7 tests; a second install adds 0.
  - A custom department, test with price, parameter and assignment are created in the UI.
  - Creating the same test again is refused.
  - The analyte select starts empty.
  - Thyroid is deactivated and absent from the booking search (section G).
- Readback: `GET /orders/catalog` lists only active tests with their prices.

## Known limits

- Package price history is recorded, but there is no UI viewer for packages yet.
- Starter reference ranges are generic adult values. Labs must review them; the UI says so.
