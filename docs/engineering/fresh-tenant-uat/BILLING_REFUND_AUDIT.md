# Billing and refund audit

Defects: D20–D23.

## Cancellation (D20)

- From **View bills**, a REFUND_APPROVE user (lab manager) opens a paid bill and chooses "Cancel bill".
- A reason of at least 5 characters is mandatory, and a warning shows the paid and refundable amounts.
- `POST /orders/:orderId/cancel` cancels the order and invoice, then creates a PENDING cashier refund for the amount paid (and a wallet refund for B2B orders).
- A second cancel returns 409. Receptionists get 403.
- The Collect payment screen no longer has an inline cancel; "Cancel order…" opens the bill in View bills.
- Audited as `BILL_CANCELLED` with the reason and the cashier and wallet refund amounts.

## Refund lifecycle (D21)

States: `PENDING → COMPLETED` or `PENDING → REJECTED`.

| Transition | Endpoint | Permission | Rules |
|---|---|---|---|
| List | `GET /cashier/refunds?status=&orderId=` | BILLING_CREATE | Tenant-scoped |
| Record payout | `POST /cashier/refunds/:id/complete` | BILLING_CREATE | Method CASH / UPI / CARD / BANK_TRANSFER. A reference is required for non-cash methods (`REFUND_REFERENCE_REQUIRED`). The row is locked `FOR UPDATE`. Records the cashier and time. Repeating it returns `{ alreadyCompleted: true }` and changes nothing. A REJECTED refund returns 409 |
| Reject | `POST /cashier/refunds/:id/reject` | REFUND_APPROVE | Reason 5–500 characters. PENDING only (otherwise 409 `REFUND_NOT_PENDING`). Reverses the invoice's refunded amount and recomputes the due |

- UI: the bill panel in View bills plus a **Refunds** queue tab with a status filter.
- Audit: `REFUND_COMPLETED` and `REFUND_REJECTED`.

**No gateway is called.** Recording a payout means the cashier confirms that money left the counter or an external channel. The system never claims a gateway refund succeeded. For that reason there is no FAILED state: a recorded out-of-band payout has nothing to fail. If a payout cannot be made, the refund stays PENDING or is rejected with a reason. Gateway refunds (`/refunds`, PRO plan and above, `requireFeature("refunds")`) are a separate, plan-gated path and were not exercised.

## Plan entitlement (D22)

Cancelling a paid bill and recording the refund is a basic obligation, so it is available on every plan, including STARTER. Only gateway-initiated refunds remain plan-gated.

## Idempotency (D23)

- `POST /orders/book` accepts an `Idempotency-Key`, unique per tenant (`order_bookings.idempotency_key` with a partial unique index). A retry with the same key returns 200, the same order and `Idempotent-Replayed: true`. No second order is created.
- Cancel and complete are idempotent as described above.

## Verification

- `e2e/billing-cancel-refund.spec.ts` (demo tenant, 1 passed) covers:
  - Booking replay returns the same order.
  - Collect, then cancel from View bills: the confirm stays disabled until a reason is given.
  - UPI without a reference is blocked; cash payout is recorded.
  - A second complete is a no-op; reject after payout returns 409; a second cancel returns 409; receptionist cancel returns 403.
  - The invoice shows CANCELLED with the refunded amount.
- Final UAT section H on a new STARTER tenant: the receptionist books, the manager collects and cancels in View bills with a reason, and the refund is paid out in cash with a reference. The refund reads back COMPLETED with the cashier recorded, and the receptionist cancel is refused.

## Known limits

- Two ledgers still exist (cashier invoices and the legacy invoices/payments stack). The cashier ledger is the one used by the desk and by this lifecycle.
- Partial refunds are not supported; a cancel refunds the amount paid on the bill.
