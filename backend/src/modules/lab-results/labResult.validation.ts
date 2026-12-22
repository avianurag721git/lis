import { z } from "zod";
import { safeImageUrlSchema } from "../../common/security/imageUrl.schema";

export const pendingQuerySchema = z.object({
  query: z.object({
    department: z.string().optional(),
    orderId: z.string().uuid().optional()
  })
});

export const saveDraftSchema = z.object({
  body: z.object({
    labResultId: z.string().uuid(),
    technicianNote: z.string().max(1000).optional().nullable(),
    entries: z
      .array(
        z.object({
          parameterId: z.string().uuid(),
          value: z.number().nullable().optional(),
          valueText: z.string().max(120).nullable().optional(),
          criticalAckNote: z.string().max(500).nullable().optional()
        })
      )
      .min(1)
  })
});

export const batchVerifySchema = z.object({
  body: z.object({
    // Signer identity always comes from the stored pathologist profile, never the request.
    labResultIds: z.array(z.string().uuid()).min(1).max(500)
  })
});

export const rerunSchema = z.object({
  body: z.object({
    labResultId: z.string().uuid(),
    instructions: z.string().trim().min(3).max(2000)
  })
});

export const pathologistProfileSchema = z.object({
  body: z.object({
    fullName: z.string().trim().min(2).max(120),
    medicalLicenseNumber: z.string().trim().min(2).max(80),
    digitalSignatureUrl: z.union([z.literal(""), safeImageUrlSchema]).optional().nullable()
  })
});
