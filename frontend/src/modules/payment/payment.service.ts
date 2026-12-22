import { httpClient } from "../../services/http";
import { withIdempotencyKey } from "./idempotency";

export type InvoiceStatus = "UNPAID" | "PARTIALLY_PAID" | "PAID";
export type ManualPaymentMethod = "CASH" | "UPI" | "CARD";

export type InvoiceDto = {
  id: string;
  tenantId: string;
  patientId: string;
  totalAmount: number;
  paidAmount: number;
  dueAmount: number;
  status: InvoiceStatus;
  createdAt: string;
};

export type PaymentTransactionDto = {
  id: string;
  invoiceId: string;
  amount: number;
  method: ManualPaymentMethod | "ONLINE";
  status: "SUCCESS" | "FAILED" | "PENDING";
  transactionReference: string | null;
  gatewayOrderId?: string | null;
  createdAt: string;
};

/**
 * Every mutating call takes an optional `idempotencyKey`. Pass one key per user action (e.g. created when the
 * pay button is clicked) to make retries safe; when omitted, identical in-flight/failed requests reuse a key.
 */
export const paymentApi = {
  /** Prefer `orderId` (server computes the total). Ad-hoc `patientId` + `totalAmount` requires approver rights. */
  async createInvoice(
    payload: { orderId: string; patientId?: string } | { patientId: string; totalAmount: number },
    idempotencyKey?: string
  ): Promise<{ invoice: InvoiceDto }> {
    return withIdempotencyKey("createInvoice", payload, idempotencyKey, async (headers) => {
      const { data } = await httpClient.post("/invoices", payload, { headers });
      return data;
    });
  },
  async getInvoice(invoiceId: string): Promise<{ invoice: InvoiceDto }> {
    const { data } = await httpClient.get(`/invoices/${invoiceId}`);
    return data;
  },
  async getPaymentHistory(invoiceId: string): Promise<{ transactions: PaymentTransactionDto[] }> {
    const { data } = await httpClient.get(`/invoices/${invoiceId}/payments`);
    return data;
  },
  async addPayment(
    payload: {
      invoiceId: string;
      amount: number;
      method: ManualPaymentMethod;
      transactionReference?: string;
    },
    idempotencyKey?: string
  ): Promise<{ invoice: InvoiceDto; transaction: PaymentTransactionDto }> {
    return withIdempotencyKey("addPayment", payload, idempotencyKey, async (headers) => {
      const { data } = await httpClient.post("/payments", payload, { headers });
      return data;
    });
  },
  async createPaymentOrder(
    payload: {
      invoiceId: string;
      amount: number;
    },
    idempotencyKey?: string
  ): Promise<{ transactionId: string; gatewayOrderId: string; clientSecret: string }> {
    return withIdempotencyKey("createPaymentOrder", payload, idempotencyKey, async (headers) => {
      const { data } = await httpClient.post("/payments/order", payload, { headers });
      return data;
    });
  },
  /** `status` may be "PENDING" while the gateway is still processing; poll again later rather than failing. */
  async verify(
    payload: { gatewayOrderId: string; paymentIntentId: string },
    idempotencyKey?: string
  ): Promise<{ status: string; invoice: InvoiceDto }> {
    return withIdempotencyKey("verify", payload, idempotencyKey, async (headers) => {
      const { data } = await httpClient.post("/payments/verify", payload, { headers });
      return data;
    });
  }
};
