import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../../common/middleware/auth.middleware";
import { attachUserPermissions, requirePermission } from "../../common/middleware/permission.middleware";
import { requireTenant } from "../../common/middleware/tenant.middleware";
import { validate } from "../../common/middleware/validate.middleware";
import { safeImageUrlSchema } from "../../common/security/imageUrl.schema";
import { uploadImageBodySchema } from "../../common/storage/imageUpload";
import {
  getProfile,
  getReviewQueue,
  putProfile,
  rejectRerun,
  uploadSignatureImage,
  verifyBatch,
  verifySingle
} from "./pathologist.controller";

// Signer identity (name, licence, signature) is taken from the stored pathologist profile only;
// any such fields in the request body are ignored by the controller.
const verifySingleSchema = z.object({
  body: z.object({
    labResultId: z.string().uuid(),
    clinicalImpression: z.string().trim().max(2000).optional().nullable()
  })
});

const verifyBatchSchema = z.object({
  body: z
    .object({
      orderIds: z.array(z.string().uuid()).max(200).optional(),
      labResultIds: z.array(z.string().uuid()).max(500).optional()
    })
    .refine((b) => (b.orderIds?.length ?? 0) > 0 || (b.labResultIds?.length ?? 0) > 0, {
      message: "orderIds or labResultIds required"
    })
});

const rejectSchema = z.object({
  body: z.object({
    labResultId: z.string().uuid(),
    note: z.string().trim().min(3).max(2000),
    recollect: z.boolean().optional()
  })
});

const profileSchema = z.object({
  body: z.object({
    fullName: z.string().trim().min(2).max(120),
    medicalLicenseNumber: z.string().trim().min(2).max(80),
    digitalSignatureUrl: z.union([z.literal(""), safeImageUrlSchema]).optional().nullable()
  })
});

const pathologistRouter = Router();
const authed = [authenticate, attachUserPermissions, requireTenant] as const;

pathologistRouter.get("/review-queue", ...authed, requirePermission("PATHOLOGIST_VERIFY"), getReviewQueue);
pathologistRouter.post("/verify-single", ...authed, requirePermission("PATHOLOGIST_VERIFY"), validate(verifySingleSchema), verifySingle);
pathologistRouter.post("/verify-batch", ...authed, requirePermission("PATHOLOGIST_VERIFY"), validate(verifyBatchSchema), verifyBatch);
pathologistRouter.post("/reject-rerun", ...authed, requirePermission("PATHOLOGIST_VERIFY"), validate(rejectSchema), rejectRerun);
pathologistRouter.get("/profile", ...authed, requirePermission("PATHOLOGIST_VERIFY"), getProfile);
pathologistRouter.put("/profile", ...authed, requirePermission("PATHOLOGIST_VERIFY"), validate(profileSchema), putProfile);
pathologistRouter.post(
  "/signature-upload",
  ...authed,
  requirePermission("PATHOLOGIST_VERIFY"),
  validate(uploadImageBodySchema),
  uploadSignatureImage
);

export { pathologistRouter };
