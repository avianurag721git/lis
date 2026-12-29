import { z } from "zod";
import { safeImageUrlSchema } from "../../common/security/imageUrl.schema";

export const createTenantSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(120),
    subdomain: z.string().trim().min(2).max(60).regex(/^[a-z0-9-]+$/),
    configuration: z.object({
      brandingName: z.string().trim().min(2).max(120),
      logoUrl: safeImageUrlSchema.nullable(),
      reportTemplate: z.enum(["STANDARD", "DETAILED"])
    })
  })
});

export const uploadLogoSchema = z.object({
  body: z.object({
    dataUrl: z
      .string()
      .trim()
      .max(3_000_000)
      .regex(/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/, "Only PNG, JPG, or WebP images are supported"),
    filename: z.string().trim().max(120).optional()
  })
});

export const updateTenantConfigSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(120).optional(),
    brandingName: z.string().trim().min(1).max(120).optional(),
    logoUrl: z.union([z.literal(""), safeImageUrlSchema, z.null()]).optional(),
    reportTemplate: z.enum(["STANDARD", "DETAILED"]).optional(),
    branding: z
      .object({
        logoUrl: z.union([z.literal(""), safeImageUrlSchema, z.null()]).optional(),
        secondaryLogoUrl: z.union([z.literal(""), safeImageUrlSchema, z.null()]).optional(),
        tagline: z.string().trim().max(160).optional(),
        medicalDirector: z.string().trim().max(120).optional(),
        primaryColor: z.string().trim().min(4).max(32).optional(),
        secondaryColor: z.string().trim().min(4).max(32).optional(),
        labHeaderAddress: z.string().trim().max(500).optional(),
        nablRegNo: z.string().trim().max(80).optional(),
        phone: z.string().trim().max(40).optional(),
        email: z.string().trim().max(120).optional(),
        website: z.string().trim().max(200).optional(),
        showNablBadge: z.boolean().optional(),
        showNabhBadge: z.boolean().optional(),
        accreditationLine: z.string().trim().max(300).optional(),
        processedAtLabel: z.string().trim().max(80).optional(),
        reportDisclaimer: z.string().trim().max(1000).optional(),
        reportLayout: z
          .object({
            header: z.unknown().optional(),
            patient: z.unknown().optional(),
            footer: z.unknown().optional()
          })
          .passthrough()
          .optional()
      })
      .optional(),
    settings: z
      .object({
        maxUsers: z.number().int().min(1).max(10000).optional(),
        maxBranches: z.number().int().min(1).max(1000).optional(),
        enabledModules: z.array(z.string().trim().min(1)).optional()
      })
      .optional(),
    finance: z
      .object({
        defaultGstPercent: z.number().min(0).max(40).optional(),
        labGstin: z.string().trim().max(32).optional(),
        currencyCode: z.string().trim().min(3).max(3).optional(),
        invoicePrefix: z.string().trim().min(1).max(16).optional(),
        placeOfSupply: z.string().trim().max(80).optional()
      })
      .optional()
  })
});
