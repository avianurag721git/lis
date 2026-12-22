import { z } from "zod";

export const createInvoiceBodySchema = z.object({
  body: z
    .object({
      /** Preferred: invoice an existing order; the total is taken from the order, never from the client. */
      orderId: z.string().uuid().optional(),
      patientId: z.string().trim().min(1).optional(),
      /** Ad-hoc total (rupees). Only honoured for approvers when no orderId is given. */
      totalAmount: z.number().positive().max(500000).optional()
    })
    .refine((b) => Boolean(b.orderId) || (Boolean(b.patientId) && b.totalAmount !== undefined), {
      message: "orderId, or patientId with totalAmount, is required"
    })
});
