import { httpClient } from "../../services/http";
import { withIdempotencyKey } from "./idempotency";
import { InvoiceDto } from "./payment.service";

export type RefundDto = {
  id: string;
  invoiceId: string;
  transactionId: string;
  amount: number;
  reason: string | null;
  createdByUserId: string;
  createdAt: string;
};

export const refundApi = {
  async createRefund(
    payload: { transactionId: string; amount: number; reason?: string },
    idempotencyKey?: string
  ): Promise<{
    refund: RefundDto;
    invoice: InvoiceDto;
  }> {
    return withIdempotencyKey("createRefund", payload, idempotencyKey, async (headers) => {
      const { data } = await httpClient.post("/refunds", payload, { headers });
      return data;
    });
  },

  async listByInvoice(invoiceId: string): Promise<{ refunds: RefundDto[] }> {
    const { data } = await httpClient.get(`/refunds/${invoiceId}`);
    return data;
  }
};
