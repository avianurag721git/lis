import { NextFunction, Request, Response, Router } from "express";
import { z } from "zod";
import { authenticate } from "../../common/middleware/auth.middleware";
import { requirePermission } from "../../common/middleware/permission.middleware";
import { requireTenant } from "../../common/middleware/tenant.middleware";
import { validate } from "../../common/middleware/validate.middleware";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { AppError } from "../../common/errors/AppError";
import { analyzerIngestService } from "./analyzerIngest.service";
import { resolveAnalyzerTenantForKey } from "./analyzerConfig";
import { env } from "../../config/env";

const ingestSchema = z.object({
  body: z.object({
    raw: z.string().min(10).max(500_000)
  })
});

/**
 * HTTP helpers for simulator / debugging (TCP gateway is primary path).
 */
export const hl7AstmRouter = Router();

hl7AstmRouter.get("/health", (_req, res) => {
  res.status(HTTP_STATUS.OK).json({
    success: true,
    data: {
      enabled: env.analyzerGatewayEnabled,
      protocols: ["HL7_v2_MLLP", "ASTM_E1394"]
    }
  });
});

const runIngest =
  (tenantOf: (req: Request) => string | undefined, source: string) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tenantId = tenantOf(req);
      if (!tenantId) throw new AppError("Tenant required", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
      const result = await analyzerIngestService.ingestRaw(tenantId, req.body.raw, {
        remoteAddress: req.ip ?? "http",
        source
      });
      res.status(HTTP_STATUS.CREATED).json({ success: true, data: { ingest: result } });
    } catch (err) {
      next(err);
    }
  };

/** Staff upload of an analyzer message (tenant from the user's token). */
hl7AstmRouter.post(
  "/ingest",
  authenticate,
  requireTenant,
  requirePermission("RESULT_ENTRY"),
  validate(ingestSchema),
  runIngest((req) => req.tenantId, "HTTP_USER")
);

/** Analyzer/middleware push: authenticated by a per-device key bound to one tenant (ANALYZER_DEVICE_KEYS). */
const requireDeviceKey = (req: Request, res: Response, next: NextFunction): void => {
  const tenantId = resolveAnalyzerTenantForKey(req.header("x-analyzer-key") ?? undefined);
  if (!tenantId) {
    next(new AppError("Invalid analyzer device key", HTTP_STATUS.UNAUTHORIZED, "ANALYZER_KEY_INVALID"));
    return;
  }
  res.locals.analyzerTenantId = tenantId;
  next();
};

hl7AstmRouter.post(
  "/ingest/device",
  requireDeviceKey,
  validate(ingestSchema),
  runIngest((req) => req.res?.locals.analyzerTenantId as string | undefined, "HTTP_DEVICE")
);
