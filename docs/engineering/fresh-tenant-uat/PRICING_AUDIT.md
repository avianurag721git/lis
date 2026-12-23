# Pricing audit

Defect: D12. Pricing is part of the catalog; there is one implementation (`catalogRepository.createTest` / `updateTest`).

## Rules

1. Price is entered in rupees in the UI and stored as integer minor units (`price_minor`).
2. A test can be created with a price or left as "Not set". Unpriced active tests block the `/setup` pricing step.
3. Changing an existing non-zero price requires a reason, enforced in the UI and on the server (400 `PRICE_REASON_REQUIRED`).
4. Every price change writes `catalog_price_history` (old price, new price, reason, user, time) in the same transaction. Initial prices are recorded as "Initial price".
5. Price changes are also audited (`UPDATE` on `CatalogTest`, with before/after values and the reason).
6. Order lines snapshot the price at booking, so a price change never alters issued bills. The UI says so in the edit dialog.
7. Deactivated tests cannot be booked or added to a bill (`TEST_INACTIVE`).
8. Only SETTINGS_MANAGE users (lab manager / tenant admin) can change prices.

## 8-step pricing acceptance (final UAT sections C and G, browser)

| # | Step | Result |
|---|---|---|
| 1 | Custom test created with price ₹450 | Shown in the catalog row |
| 2 | Six starter tests priced from "Not set" without a reason | Saved |
| 3 | Glucose changed 150 → 180 without a reason | Refused: "Give a reason for changing an existing price" |
| 4 | Same change with reason "Annual revision" | Saved |
| 5 | Price history dialog | Lists the revision with its reason |
| 6 | Thyroid deactivated | Not offered in booking |
| 7 | Booking glucose + custom test | Bill shows 630 (180 + 450), the current prices |
| 8 | `GET /orders/catalog` (read-only) | `GLU_F:18000`, `CRPQ:45000`, no `THY` |

Run results and screenshots: `FRESH_TENANT_FINAL_UAT.md`.
