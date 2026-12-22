import { Router } from "express";
import { authenticate } from "../../common/middleware/auth.middleware";
import { attachUserPermissions, requirePermission } from "../../common/middleware/permission.middleware";
import { requireFeature } from "../../common/middleware/feature.middleware";
import { requireSuperAdmin } from "../../common/middleware/rbac.middleware";
import { requireTenant } from "../../common/middleware/tenant.middleware";
import { auditTrail } from "../../common/middleware/audit.middleware";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { operationsService } from "./operations.service";

const operationsRouter = Router();
const authed = [authenticate, attachUserPermissions, requireFeature("operations_console")] as const;

/** Lab-scoped: reconciles missing report PDFs for the caller's own tenant only. */
operationsRouter.post(
  "/reports/generate",
  ...authed,
  requireTenant,
  requirePermission("SETTINGS_MANAGE"),
  auditTrail("REPORT_GENERATED", "Report"),
  async (req, res) => {
    const result = await operationsService.triggerReportGeneration({
      tenantId: req.tenantId as string,
      ...(req.authUser?.userId ? { userId: req.authUser.userId } : {})
    });
    res.status(HTTP_STATUS.OK).json(result);
  }
);

/** Platform-wide report reconciliation across all tenants. */
operationsRouter.post(
  "/reports/generate-all",
  ...authed,
  requireSuperAdmin,
  auditTrail("REPORT_GENERATED", "Report"),
  async (req, res) => {
    const result = await operationsService.triggerReportGeneration({
      allTenants: true,
      ...(req.authUser?.userId ? { userId: req.authUser.userId } : {})
    });
    res.status(HTTP_STATUS.OK).json(result);
  }
);

/** Stripe reconciliation spans every tenant's pending payments: platform admins only. */
operationsRouter.post(
  "/payments/process",
  ...authed,
  requireSuperAdmin,
  auditTrail("PAYMENT_ACTION", "Payment"),
  async (_req, res) => {
    const result = await operationsService.triggerPaymentProcess();
    res.status(HTTP_STATUS.OK).json(result);
  }
);

operationsRouter.get(
  "/status",
  ...authed,
  requireTenant,
  requirePermission("SETTINGS_MANAGE"),
  async (req, res) => {
    const status = await operationsService.getOperationsStatus(req.tenantId as string);
    res.status(HTTP_STATUS.OK).json(status);
  }
);

export { operationsRouter };
