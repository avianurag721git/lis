import { Router } from "express";
import { authenticate } from "../../../../common/middleware/auth.middleware";
import { attachUserPermissions, requirePermission } from "../../../../common/middleware/permission.middleware";
import { requireFeature } from "../../../../common/middleware/feature.middleware";
import { requireTenant } from "../../../../common/middleware/tenant.middleware";
import { validate } from "../../../../common/middleware/validate.middleware";
import { getRefundsByInvoiceId, postRefund } from "./refund.controller";
import { createRefundBodySchema } from "./refund.validation";

const refundRouter = Router();

// Refunds move money out; restricted to holders of REFUND_APPROVE.
refundRouter.post(
  "/",
  authenticate,
  attachUserPermissions,
  requireTenant,
  requireFeature("refunds"),
  requirePermission("REFUND_APPROVE"),
  validate(createRefundBodySchema),
  postRefund
);
refundRouter.get(
  "/:invoiceId",
  authenticate,
  attachUserPermissions,
  requireTenant,
  requireFeature("refunds"),
  requirePermission("BILLING_CREATE"),
  getRefundsByInvoiceId
);

export { refundRouter };
