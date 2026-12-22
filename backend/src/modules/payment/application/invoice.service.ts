import { AppError } from "../../../common/errors/AppError";
import { HTTP_STATUS } from "../../../common/constants/httpStatus";
import { db } from "../../../database/postgres";
import { invoiceRepository } from "../infrastructure/invoice.repository";
import { toInvoiceDto, toMinorUnits, InvoiceResponseDto } from "../domain/payment.dto";

export const invoiceService = {
  /**
   * Server-side source of truth for invoice totals: an order's stored net amount, or (approvers only)
   * an ad-hoc amount for a patient that must belong to the tenant.
   */
  async resolveInvoiceTotal(
    tenantId: string,
    input: { orderId?: string; patientId?: string; totalAmount?: number },
    canSetAdHocTotal: boolean
  ): Promise<{ patientId: string; totalAmount: number }> {
    if (input.orderId) {
      const order = (
        await db.query(
          `SELECT patient_id, net_amount_minor, status, collection_type
           FROM order_bookings WHERE tenant_id = $1 AND id = $2 LIMIT 1`,
          [tenantId, input.orderId]
        )
      ).rows[0];
      if (!order) throw new AppError("Order not found", HTTP_STATUS.NOT_FOUND, "ORDER_NOT_FOUND");
      if (order.status === "CANCELLED") {
        throw new AppError("Order is cancelled", HTTP_STATUS.CONFLICT, "ORDER_CANCELLED");
      }
      if (order.collection_type === "B2B_FRANCHISEE") {
        throw new AppError("B2B orders are wallet settled", HTTP_STATUS.CONFLICT, "WALLET_SETTLED");
      }
      if (input.patientId && input.patientId !== order.patient_id) {
        throw new AppError("Patient does not match order", HTTP_STATUS.BAD_REQUEST, "PATIENT_MISMATCH");
      }
      const netMinor = Number(order.net_amount_minor);
      if (!(netMinor > 0)) {
        throw new AppError("Order has no billable amount", HTTP_STATUS.CONFLICT, "ORDER_NOT_BILLABLE");
      }
      return { patientId: String(order.patient_id), totalAmount: netMinor / 100 };
    }

    if (!canSetAdHocTotal) {
      throw new AppError(
        "Ad-hoc invoice totals require manager approval; invoice an order instead",
        HTTP_STATUS.FORBIDDEN,
        "AD_HOC_INVOICE_NOT_AUTHORIZED"
      );
    }
    if (!input.patientId || input.totalAmount === undefined) {
      throw new AppError("patientId and totalAmount are required", HTTP_STATUS.BAD_REQUEST, "INVOICE_INPUT_REQUIRED");
    }
    const patient = await db.query(`SELECT 1 FROM patients WHERE tenant_id = $1 AND id::text = $2 LIMIT 1`, [
      tenantId,
      input.patientId
    ]);
    if (!patient.rows[0]) {
      throw new AppError("Patient not found", HTTP_STATUS.NOT_FOUND, "PATIENT_NOT_FOUND");
    }
    return { patientId: input.patientId, totalAmount: input.totalAmount };
  },

  async createInvoice(tenantId: string, patientId: string, totalAmount: number): Promise<{ invoice: InvoiceResponseDto }> {
    const totalAmountMinor = toMinorUnits(totalAmount);
    const invoice = await invoiceRepository.insert({ tenantId, patientId, totalAmountMinor });
    return { invoice: toInvoiceDto(invoice) };
  },

  async getInvoiceById(tenantId: string, invoiceId: string): Promise<{ invoice: InvoiceResponseDto }> {
    const invoice = await invoiceRepository.findById(tenantId, invoiceId);
    return { invoice: toInvoiceDto(invoice) };
  }
};
