import { db, DbClient } from "../../database/postgres";
import { env } from "../../config/env";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { auditService } from "../audit/audit.service";
import { ensureBillingSchema } from "../billing/billingSchema";
import type { CashierRefund, RefundMethod } from "./cashier.types";

/**
 * Cashier refund lifecycle. Cancelling a paid bill (or reducing it below what was collected)
 * creates a PENDING refund; the money is only recorded as handed back when a staff member
 * completes it with the disbursement method. This records an out-of-band disbursement
 * (cash from the drawer, a UPI/bank transfer made by the lab); it never calls a payment gateway.
 *
 *   PENDING ──complete──▶ COMPLETED   (terminal; repeat calls are no-ops)
 *   PENDING ──reject────▶ REJECTED    (terminal; amount is reversed out of the invoice)
 */

const ensurePg = (): void => {
  if (!env.databaseUrl) {
    throw new AppError("Database not configured", HTTP_STATUS.INTERNAL_SERVER_ERROR, "DB_NOT_CONFIGURED");
  }
};

const iso = (v: unknown): string | null => (v ? new Date(String(v)).toISOString() : null);

const mapRefund = (r: Record<string, unknown>): CashierRefund => ({
  id: String(r.id),
  invoiceId: String(r.invoice_id),
  invoiceNumber: (r.invoice_number as string | null) ?? null,
  orderId: String(r.order_id),
  orderNumber: (r.order_number as string | null) ?? null,
  patientName: (r.patient_name as string | null) ?? null,
  amountMinor: Number(r.amount_minor),
  reason: String(r.reason),
  status: r.status as CashierRefund["status"],
  method: (r.method as RefundMethod | null) ?? null,
  disbursementReference: (r.disbursement_reference as string | null) ?? null,
  createdByUserId: String(r.created_by_user_id),
  createdByName: (r.created_by_name as string | null) ?? null,
  createdAt: iso(r.created_at)!,
  completedByUserId: (r.completed_by_user_id as string | null) ?? null,
  completedByName: (r.completed_by_name as string | null) ?? null,
  completedAt: iso(r.completed_at),
  rejectedByUserId: (r.rejected_by_user_id as string | null) ?? null,
  rejectedAt: iso(r.rejected_at),
  rejectionReason: (r.rejection_reason as string | null) ?? null
});

const SELECT_REFUND = `SELECT cr.*, ci.invoice_number, o.order_number, ci.patient_name,
         cu.name AS created_by_name, du.name AS completed_by_name
  FROM cashier_refunds cr
  LEFT JOIN cashier_invoices ci ON ci.id = cr.invoice_id AND ci.tenant_id = cr.tenant_id
  LEFT JOIN order_bookings o ON o.id = cr.order_id AND o.tenant_id = cr.tenant_id
  LEFT JOIN auth_users cu ON cu.id::text = cr.created_by_user_id AND cu.tenant_id = cr.tenant_id
  LEFT JOIN auth_users du ON du.id::text = cr.completed_by_user_id AND du.tenant_id = cr.tenant_id`;

const loadRefund = async (client: DbClient, tenantId: string, refundId: string): Promise<CashierRefund> => {
  const row = (await client.query(`${SELECT_REFUND} WHERE cr.tenant_id = $1 AND cr.id = $2`, [tenantId, refundId]))
    .rows[0];
  if (!row) throw new AppError("Refund not found", HTTP_STATUS.NOT_FOUND, "REFUND_NOT_FOUND");
  return mapRefund(row);
};

const lockRefund = async (client: DbClient, tenantId: string, refundId: string) => {
  const row = (
    await client.query(`SELECT * FROM cashier_refunds WHERE tenant_id = $1 AND id = $2 FOR UPDATE`, [tenantId, refundId])
  ).rows[0];
  if (!row) throw new AppError("Refund not found", HTTP_STATUS.NOT_FOUND, "REFUND_NOT_FOUND");
  return row as { id: string; status: string; amount_minor: string; invoice_id: string; order_id: string };
};

export const cashierRefundsService = {
  async list(
    tenantId: string,
    opts: { status?: "PENDING" | "COMPLETED" | "REJECTED"; orderId?: string; limit?: number } = {}
  ): Promise<CashierRefund[]> {
    ensurePg();
    await ensureBillingSchema();
    const params: unknown[] = [tenantId];
    const where = ["cr.tenant_id = $1"];
    if (opts.status) {
      params.push(opts.status);
      where.push(`cr.status = $${params.length}`);
    }
    if (opts.orderId) {
      params.push(opts.orderId);
      where.push(`cr.order_id = $${params.length}`);
    }
    params.push(Math.min(Math.max(opts.limit ?? 100, 1), 200));
    const rows = await db.query(
      `${SELECT_REFUND} WHERE ${where.join(" AND ")} ORDER BY cr.created_at DESC LIMIT $${params.length}`,
      params
    );
    return rows.rows.map(mapRefund);
  },

  async complete(
    tenantId: string,
    userId: string,
    refundId: string,
    input: { method: RefundMethod; disbursementReference?: string | null }
  ): Promise<{ refund: CashierRefund; alreadyCompleted: boolean }> {
    ensurePg();
    await ensureBillingSchema();
    const reference = input.disbursementReference?.trim() || null;
    if (input.method !== "CASH" && !reference) {
      throw new AppError(
        "Enter the transaction reference of the UPI, card or bank refund you made",
        HTTP_STATUS.BAD_REQUEST,
        "REFUND_REFERENCE_REQUIRED"
      );
    }
    const outcome = await db.transaction(async (client) => {
      const row = await lockRefund(client, tenantId, refundId);
      if (row.status === "COMPLETED") return { alreadyCompleted: true };
      if (row.status === "REJECTED") {
        throw new AppError("This refund was rejected and cannot be paid out", HTTP_STATUS.CONFLICT, "REFUND_REJECTED");
      }
      await client.query(
        `UPDATE cashier_refunds
         SET status = 'COMPLETED', method = $3, disbursement_reference = $4,
             completed_by_user_id = $5, completed_at = NOW(), updated_at = NOW()
         WHERE tenant_id = $1 AND id = $2`,
        [tenantId, refundId, input.method, reference, userId]
      );
      return { alreadyCompleted: false, amountMinor: Number(row.amount_minor), orderId: row.order_id, invoiceId: row.invoice_id };
    });
    if (!outcome.alreadyCompleted) {
      auditService.log({
        userId,
        tenantId,
        action: "REFUND_COMPLETED",
        entity: "CashierRefund",
        entityId: refundId,
        metadata: {
          amountMinor: outcome.amountMinor,
          method: input.method,
          disbursementReference: reference,
          orderId: outcome.orderId,
          invoiceId: outcome.invoiceId
        }
      });
    }
    return { refund: await loadRefund(db, tenantId, refundId), alreadyCompleted: outcome.alreadyCompleted };
  },

  async reject(tenantId: string, userId: string, refundId: string, reason: string): Promise<CashierRefund> {
    ensurePg();
    await ensureBillingSchema();
    const outcome = await db.transaction(async (client) => {
      const row = await lockRefund(client, tenantId, refundId);
      if (row.status !== "PENDING") {
        throw new AppError(
          row.status === "COMPLETED" ? "This refund has already been paid out" : "This refund was already rejected",
          HTTP_STATUS.CONFLICT,
          "REFUND_NOT_PENDING"
        );
      }
      const amount = Number(row.amount_minor);
      await client.query(
        `UPDATE cashier_refunds
         SET status = 'REJECTED', rejected_by_user_id = $3, rejected_at = NOW(), rejection_reason = $4, updated_at = NOW()
         WHERE tenant_id = $1 AND id = $2`,
        [tenantId, refundId, userId, reason]
      );
      // The money stays with the lab, so the invoice no longer counts it as refunded.
      await client.query(
        `UPDATE cashier_invoices
         SET refunded_amount_minor = GREATEST(0, refunded_amount_minor - $3),
             due_amount_minor = CASE WHEN status = 'CANCELLED' THEN 0
                                     ELSE GREATEST(0, net_amount_minor - (paid_amount_minor - GREATEST(0, refunded_amount_minor - $3))) END,
             updated_at = NOW()
         WHERE tenant_id = $1 AND id = $2`,
        [tenantId, row.invoice_id, amount]
      );
      return { amountMinor: amount, orderId: row.order_id, invoiceId: row.invoice_id };
    });
    auditService.log({
      userId,
      tenantId,
      action: "REFUND_REJECTED",
      entity: "CashierRefund",
      entityId: refundId,
      metadata: { ...outcome, reason }
    });
    return loadRefund(db, tenantId, refundId);
  }
};
