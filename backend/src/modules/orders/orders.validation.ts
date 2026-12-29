import { z } from "zod";
import { optionalMobile10Schema } from "../../common/validation/mobileSchema";

export const bookOrderSchema = z.object({
  body: z.object({
    patientId: z.string().uuid().optional(),
    patient: z
      .object({
        name: z.string().trim().min(1).max(120).optional(),
        mobile: optionalMobile10Schema,
        phone: optionalMobile10Schema,
        uhid: z.string().trim().min(1).max(40).optional(),
        gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional().nullable(),
        dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
        ageValue: z.number().int().min(0).max(43800).optional().nullable(),
        ageUnit: z.enum(["DAYS", "MONTHS", "YEARS"]).optional().nullable(),
        ageYears: z.number().int().min(0).max(120).optional().nullable()
      })
      .optional(),
    collectionType: z.enum(["WALK_IN", "HOME_COLLECTION", "B2B_FRANCHISEE"]),
    collectionAddress: z.string().trim().min(5).max(400).optional().nullable(),
    preferredCollectionTime: z.string().trim().max(40).optional().nullable(),
    franchiseeId: z.string().uuid().optional().nullable(),
    referredDoctor: z.string().trim().max(120).optional().nullable(),
    referralDoctorId: z.string().uuid().optional().nullable(),
    discountMinor: z.number().int().min(0).optional(),
    items: z
      .array(
        z.object({
          itemType: z.enum(["TEST", "PACKAGE"]),
          testId: z.string().uuid().optional(),
          packageId: z.string().uuid().optional(),
          quantity: z.number().int().min(1).max(20).optional()
        })
      )
      .min(1, "Select at least one test or package")
  })
});

export const assignCollectorSchema = z.object({
  params: z.object({ orderId: z.string().uuid() }),
  body: z.object({
    phlebotomistUserId: z.string().trim().min(1).max(80).nullable(),
    preferredCollectionTime: z.string().trim().max(40).optional().nullable(),
    collectionAddress: z.string().trim().min(5).max(400).optional().nullable()
  })
});

export const cancelOrderSchema = z.object({
  params: z.object({ orderId: z.string().uuid() }),
  body: z.object({
    reason: z.string().trim().min(3).max(500)
  })
});
