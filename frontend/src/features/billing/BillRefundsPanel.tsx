import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { billingApi, CashierRefund, REFUND_METHODS, RefundMethod, RefundStatus } from "./billing.service";
import { ordersApi } from "../orders/orders.service";
import { apiErrorMessage } from "../b2b/walletTopup";
import { formatDateTime } from "../../utils/dateFormat";

const money = (minor: number): string =>
  new Intl.NumberFormat(undefined, { style: "currency", currency: "INR" }).format(minor / 100);

const METHOD_LABEL: Record<RefundMethod, string> = {
  CASH: "Cash from counter",
  UPI: "UPI transfer",
  CARD: "Card reversal",
  BANK_TRANSFER: "Bank transfer"
};

const STATUS_LABEL: Record<RefundStatus, string> = {
  PENDING: "Pending payout",
  COMPLETED: "Refunded",
  REJECTED: "Rejected"
};

const when = (iso: string | null): string => (iso ? formatDateTime(iso) : "");

const invalidateBilling = async (qc: ReturnType<typeof useQueryClient>): Promise<void> => {
  await Promise.all([
    qc.invalidateQueries({ queryKey: ["cashier-refunds"] }),
    qc.invalidateQueries({ queryKey: ["cashier-invoices"] }),
    qc.invalidateQueries({ queryKey: ["cashier-bill"] }),
    qc.invalidateQueries({ queryKey: ["cashier-queue"] })
  ]);
};

/** One refund with its payout / reject controls. Completing records a payout the lab already made; it moves no money. */
export const RefundCard = ({
  refund,
  canReject,
  showOrder
}: {
  refund: CashierRefund;
  canReject: boolean;
  showOrder?: boolean;
}): JSX.Element => {
  const qc = useQueryClient();
  const [mode, setMode] = useState<"idle" | "complete" | "reject">("idle");
  const [method, setMethod] = useState<RefundMethod>("CASH");
  const [reference, setReference] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [error, setError] = useState("");

  const complete = useMutation({
    mutationFn: () =>
      billingApi.completeRefund(refund.id, {
        method,
        disbursementReference: reference.trim() || null
      }),
    onSuccess: async () => {
      setMode("idle");
      setError("");
      await invalidateBilling(qc);
    },
    onError: (err) => setError(apiErrorMessage(err, "Could not record the refund"))
  });

  const reject = useMutation({
    mutationFn: () => billingApi.rejectRefund(refund.id, rejectReason.trim()),
    onSuccess: async () => {
      setMode("idle");
      setError("");
      await invalidateBilling(qc);
    },
    onError: (err) => setError(apiErrorMessage(err, "Could not reject the refund"))
  });

  const referenceRequired = method !== "CASH";
  const canSubmitComplete = !complete.isPending && (!referenceRequired || reference.trim().length > 0);

  return (
    <li className="refund-card" data-testid={`refund-${refund.id}`}>
      <div className="refund-card__head">
        <strong>{money(refund.amountMinor)}</strong>
        <span className={`billing-status-pill billing-status-pill--refund-${refund.status.toLowerCase()}`}>
          {STATUS_LABEL[refund.status]}
        </span>
      </div>
      {showOrder ? (
        <p className="refund-card__meta">
          {refund.patientName ?? "Patient"} · {refund.orderNumber ?? ""} · {refund.invoiceNumber ?? ""}
        </p>
      ) : null}
      <p className="refund-card__meta">{refund.reason}</p>
      <p className="refund-card__meta text-muted">
        Raised {when(refund.createdAt)}
        {refund.createdByName ? ` by ${refund.createdByName}` : ""}
      </p>
      {refund.status === "COMPLETED" ? (
        <p className="refund-card__meta">
          Paid out via {refund.method ? METHOD_LABEL[refund.method] : "—"}
          {refund.disbursementReference ? ` · Ref ${refund.disbursementReference}` : ""} · {when(refund.completedAt)}
          {refund.completedByName ? ` by ${refund.completedByName}` : ""}
        </p>
      ) : null}
      {refund.status === "REJECTED" ? (
        <p className="refund-card__meta">
          Rejected {when(refund.rejectedAt)}: {refund.rejectionReason}
        </p>
      ) : null}

      {refund.status === "PENDING" && mode === "idle" ? (
        <div className="refund-card__actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setMode("complete")} data-testid="refund-complete-open">
            Record payout
          </button>
          {canReject ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMode("reject")}>
              Reject
            </button>
          ) : null}
        </div>
      ) : null}

      {refund.status === "PENDING" && mode === "complete" ? (
        <form
          className="refund-card__form"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmitComplete) complete.mutate();
          }}
        >
          <p className="billing-hint">
            Hand over or transfer {money(refund.amountMinor)} first, then record it here. This does not move money by itself.
          </p>
          <label className="form-label">
            How was it refunded?
            <select
              className="form-control"
              value={method}
              onChange={(e) => setMethod(e.target.value as RefundMethod)}
              data-testid="refund-method"
            >
              {REFUND_METHODS.map((m) => (
                <option key={m} value={m}>
                  {METHOD_LABEL[m]}
                </option>
              ))}
            </select>
          </label>
          <label className="form-label">
            {referenceRequired ? "Transaction reference (required)" : "Receipt / note (optional)"}
            <input
              className="form-control"
              value={reference}
              maxLength={120}
              onChange={(e) => setReference(e.target.value)}
              required={referenceRequired}
              data-testid="refund-reference"
            />
          </label>
          <div className="refund-card__actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={!canSubmitComplete} data-testid="refund-complete-submit">
              {complete.isPending ? "Saving…" : `Confirm ${money(refund.amountMinor)} refunded`}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMode("idle")}>
              Back
            </button>
          </div>
        </form>
      ) : null}

      {refund.status === "PENDING" && mode === "reject" ? (
        <form
          className="refund-card__form"
          onSubmit={(e) => {
            e.preventDefault();
            if (rejectReason.trim().length >= 5 && !reject.isPending) reject.mutate();
          }}
        >
          <label className="form-label">
            Why is no refund due?
            <textarea
              className="form-control"
              rows={2}
              maxLength={500}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              required
            />
          </label>
          <div className="refund-card__actions">
            <button
              type="submit"
              className="btn btn-danger btn-sm"
              disabled={rejectReason.trim().length < 5 || reject.isPending}
            >
              {reject.isPending ? "Saving…" : "Reject refund"}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMode("idle")}>
              Back
            </button>
          </div>
        </form>
      ) : null}

      {error ? (
        <p className="billing-alert billing-alert--danger" role="alert">
          {error}
        </p>
      ) : null}
    </li>
  );
};

/** Cancel-bill control and refund history for one bill in View bills. */
export const BillRefundsPanel = ({
  orderId,
  orderStatus,
  netPaidMinor,
  canCancel,
  canReject,
  onMessage
}: {
  orderId: string;
  orderStatus: string | undefined;
  netPaidMinor: number;
  canCancel: boolean;
  canReject: boolean;
  onMessage: (msg: string) => void;
}): JSX.Element => {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  const { data: refunds = [] } = useQuery({
    queryKey: ["cashier-refunds", "order", orderId],
    queryFn: () => billingApi.refunds({ orderId })
  });

  const cancel = useMutation({
    mutationFn: () => ordersApi.cancel(orderId, reason.trim()),
    onSuccess: async (result) => {
      setOpen(false);
      setReason("");
      setError("");
      onMessage(
        result.cashierRefundMinor > 0
          ? `Bill cancelled. A refund of ${money(result.cashierRefundMinor)} is pending — record the payout below once it is handed over.`
          : "Bill cancelled. Nothing was collected, so no refund is owed."
      );
      await invalidateBilling(qc);
    },
    onError: (err) => setError(apiErrorMessage(err, "Could not cancel this bill"))
  });

  const cancellable = orderStatus !== "CANCELLED" && orderStatus !== "COMPLETED";

  return (
    <section className="billing-section" aria-label="Cancellation and refunds">
      {orderStatus === "CANCELLED" ? (
        <p className="billing-alert billing-alert--warn">This bill has been cancelled.</p>
      ) : null}
      {orderStatus === "COMPLETED" ? (
        <p className="text-muted billing-hint">Reports for this order are complete, so the bill can no longer be cancelled.</p>
      ) : null}

      {canCancel && cancellable && !open ? (
        <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)} data-testid="bill-cancel-open">
          Cancel bill
        </button>
      ) : null}

      {canCancel && cancellable && open ? (
        <form
          className="refund-card__form"
          onSubmit={(e) => {
            e.preventDefault();
            if (reason.trim().length >= 5 && !cancel.isPending) cancel.mutate();
          }}
        >
          <p className="billing-alert billing-alert--warn">
            Cancelling stops all work on this order.
            {netPaidMinor > 0
              ? ` ${money(netPaidMinor)} collected will be owed back to the patient as a pending refund.`
              : " No payment was collected."}
          </p>
          <label className="form-label">
            Reason for cancelling (required)
            <textarea
              className="form-control"
              rows={2}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              data-testid="bill-cancel-reason"
            />
          </label>
          <div className="refund-card__actions">
            <button
              type="submit"
              className="btn btn-danger"
              disabled={reason.trim().length < 5 || cancel.isPending}
              data-testid="bill-cancel-confirm"
            >
              {cancel.isPending ? "Cancelling…" : "Confirm cancellation"}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
              Keep bill
            </button>
          </div>
        </form>
      ) : null}

      {error ? (
        <p className="billing-alert billing-alert--danger" role="alert">
          {error}
        </p>
      ) : null}

      {refunds.length > 0 ? (
        <>
          <h3 className="billing-section-title">Refunds</h3>
          <ul className="refund-list">
            {refunds.map((r) => (
              <RefundCard key={r.id} refund={r} canReject={canReject} />
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
};

/** Tenant-wide list of refunds, defaulting to those still waiting for payout. */
export const RefundsQueue = ({ canReject }: { canReject: boolean }): JSX.Element => {
  const [status, setStatus] = useState<RefundStatus | "">("PENDING");
  const { data: refunds = [], isLoading, error } = useQuery({
    queryKey: ["cashier-refunds", "list", status],
    queryFn: () => billingApi.refunds(status ? { status } : {})
  });
  return (
    <div className="card" style={{ padding: 16 }}>
      <div className="billing-desk-queue-head">
        <h2 className="card-title">Refunds</h2>
        <label className="form-label" style={{ minWidth: 180 }}>
          Status
          <select
            className="form-control"
            value={status}
            onChange={(e) => setStatus(e.target.value as RefundStatus | "")}
            data-testid="refund-status-filter"
          >
            <option value="PENDING">Pending payout</option>
            <option value="COMPLETED">Refunded</option>
            <option value="REJECTED">Rejected</option>
            <option value="">All</option>
          </select>
        </label>
      </div>
      {isLoading ? <p className="text-muted">Loading refunds…</p> : null}
      {error ? <p className="billing-alert billing-alert--danger">{apiErrorMessage(error, "Could not load refunds")}</p> : null}
      {!isLoading && refunds.length === 0 ? <p className="billing-queue-empty">No refunds in this list.</p> : null}
      <ul className="refund-list">
        {refunds.map((r) => (
          <RefundCard key={r.id} refund={r} canReject={canReject} showOrder />
        ))}
      </ul>
    </div>
  );
};
