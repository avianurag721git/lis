# End-to-end workflow results

Date: 2026-12-23  
Environment: local Vite `http://127.0.0.1:5173`, API `http://127.0.0.1:5000`, Neon development database, Upstash Redis. Synthetic patients only.

## Automated browser workflow

Command: `npx playwright test --reporter=list`  
Result: **1 passed** in 3.5 minutes. `test-results/.last-run.json` status `passed`.

Workflow executed:

1. Receptionist login
2. New synthetic patient on Order booking
3. LFT and KFT added
4. Order booked and tube barcodes rendered (`ORD-…`)
5. Phlebotomist collect via API
6. Lab technician rapid-scan receive
7. LFT result entry, draft save, Bilirubin Indirect calculated as 0.7
8. Technician approve
9. KFT result entry, draft save, eGFR calculated as 97.575 for male age 40 creatinine 1.0
10. Technician approve
11. Pathologist sign-off
12. QR verify token accepted; bare order id rejected

## Failures observed before the passing run

| Failure | Cause | Resolution |
| --- | --- | --- |
| Login page stuck previously | API was down | API restarted |
| Search placeholder mismatch | Stale selector | Spec updated |
| Gender select timed out | `getByLabel(..., exact)` does not match a wrapping label that includes option text | Use combobox role |
| Close button strict-mode | Sidebar “Close navigation” | Close inside the dialog |
| Bilirubin Indirect stayed blank | Grid did not copy server-calculated values back into drafts | Result grid now applies save response |
| Technician approve message missed | Neon latency exceeded 15s | Wait up to 45s |
| eGFR was 97.222 | Catalog formula hard-coded age 40 and weight 70 | Formula replaced with CKD-EPI 2021; boot SQL repairs the same pattern |

## API checks in this session

- Bad password: 401
- Receptionist `GET /lab-results/pending`: 403
- Patient create: 201, UHID issued
- Same phone, different name: 409
- Patient create wrote an audit row with user, action, entity, id, UHID, timestamp
- `/health` and `/health/ready`: database ok, Redis ok
- Pending eGFR formula is CKD-EPI 2021 after catalog update and boot SQL

## Workflows not fully executed in the browser

- Rejected specimen and recollection
- Critical-value acknowledgment UI
- Billing partial payment and refund
- Multi-user concurrency
- Network failure recovery
- PDF visual comparison against fixtures
- Kiosk, OCR, inventory screens

Those remain open. The passing happy path does not prove them.
