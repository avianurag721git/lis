import { Router } from "express";
import rateLimit, { type Options } from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { z } from "zod";
import { authenticate } from "../../common/middleware/auth.middleware";
import { requirePermission } from "../../common/middleware/permission.middleware";
import { requireTenant } from "../../common/middleware/tenant.middleware";
import { validate } from "../../common/middleware/validate.middleware";
import { reportDownloadRateLimiter } from "../../common/middleware/rateLimit.middleware";
import { getRedis } from "../../common/cache/redis.client";
import {
  claimMyPatientRecord,
  setPatientPortalLink,
  distributeOrderReport,
  downloadOrderReport,
  downloadPresignedReport,
  generateOrderReport,
  listMyReports,
  presignOrderReport,
  unlockReportByPasscode,
  verifyOrderReport,
  viewReportByPasscode
} from "./nablReports.controller";

const orderIdParamSchema = z.object({
  params: z.object({
    orderId: z.string().uuid()
  })
});

const distributeSchema = z.object({
  params: z.object({
    orderId: z.string().uuid()
  }),
  body: z
    .object({
      channels: z.array(z.enum(["WHATSAPP", "SMS", "EMAIL", "WEBHOOK"])).optional()
    })
    .strict()
});

const passcodeParams = z.object({ passcode: z.string().min(20).max(64).regex(/^[A-Za-z0-9_-]+$/) });

const unlockSchema = z.object({
  params: passcodeParams,
  body: z
    .object({
      mobileLast4: z.string().regex(/^\d{4}$/).optional(),
      dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
    })
    .refine((b) => Boolean(b.mobileLast4 || b.dob), { message: "mobileLast4 or dob required" })
});

const portalLinkSchema = z.object({
  params: z.object({ patientId: z.string().uuid() }),
  body: z.object({ userId: z.string().min(1).max(80), linked: z.boolean() }).strict()
});

const redisStore = (prefix: string): Partial<Options> => {
  const redis = getRedis();
  if (!redis) return {};
  return {
    store: new RedisStore({
      prefix,
      sendCommand: (...args: string[]) =>
        redis.call(args[0] as string, ...args.slice(1)) as Promise<boolean | number | string | (boolean | number | string)[]>
    })
  };
};

/** Public magic-link landing: per-IP cap on passcode probing. */
const reportViewRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many report link requests. Try again later.", code: "REPORT_VIEW_RATE_LIMIT" },
  ...redisStore("rl:report-view:")
} as unknown as Options);

/** Second-factor attempts: strict per-IP cap (a per-passcode lockout applies in addition). */
const reportUnlockRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many verification attempts. Try again later.", code: "REPORT_UNLOCK_RATE_LIMIT" },
  ...redisStore("rl:report-unlock:")
} as unknown as Options);

const nablReportsRouter = Router();

nablReportsRouter.get("/my", authenticate, requireTenant, listMyReports);
nablReportsRouter.post(
  "/my/claim/:passcode",
  reportUnlockRateLimiter,
  authenticate,
  requireTenant,
  validate(unlockSchema),
  claimMyPatientRecord
);
nablReportsRouter.put(
  "/patients/:patientId/portal-link",
  authenticate,
  requireTenant,
  requirePermission("PATIENT_MANAGE"),
  validate(portalLinkSchema),
  setPatientPortalLink
);

// Staff (PATHOLOGIST_VERIFY / RESULT_ENTRY / PATIENT_MANAGE) or the linked PATIENT — enforced in the controller.
nablReportsRouter.get(
  "/download/:orderId",
  reportDownloadRateLimiter,
  authenticate,
  requireTenant,
  validate(orderIdParamSchema),
  downloadOrderReport
);
nablReportsRouter.get(
  "/presign/:orderId",
  reportDownloadRateLimiter,
  authenticate,
  requireTenant,
  validate(orderIdParamSchema),
  presignOrderReport
);
nablReportsRouter.get(
  "/presigned/:token",
  reportDownloadRateLimiter,
  downloadPresignedReport
);
nablReportsRouter.post(
  "/generate/:orderId",
  authenticate,
  requireTenant,
  requirePermission("PATHOLOGIST_VERIFY"),
  validate(orderIdParamSchema),
  generateOrderReport
);
nablReportsRouter.post(
  "/distribute/:orderId",
  authenticate,
  requireTenant,
  requirePermission("PATHOLOGIST_VERIFY", "PATIENT_MANAGE"),
  validate(distributeSchema),
  distributeOrderReport
);
nablReportsRouter.get("/verify/:orderId", reportDownloadRateLimiter, validate(orderIdParamSchema), verifyOrderReport);
nablReportsRouter.get("/verify-public/:orderId", reportDownloadRateLimiter, validate(orderIdParamSchema), verifyOrderReport);
nablReportsRouter.get(
  "/view/:passcode",
  reportViewRateLimiter,
  validate(z.object({ params: passcodeParams })),
  viewReportByPasscode
);
nablReportsRouter.post(
  "/view/:passcode/unlock",
  reportUnlockRateLimiter,
  validate(unlockSchema),
  unlockReportByPasscode
);

export { nablReportsRouter };
