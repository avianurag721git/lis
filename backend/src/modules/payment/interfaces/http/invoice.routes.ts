import { Router } from "express";
import { authenticate } from "../../../../common/middleware/auth.middleware";
import { attachUserPermissions, requirePermission } from "../../../../common/middleware/permission.middleware";
import { requireTenant } from "../../../../common/middleware/tenant.middleware";
import { validate } from "../../../../common/middleware/validate.middleware";
import { getInvoiceById, getInvoicePayments, postInvoice } from "./invoice.controller";
import { createInvoiceBodySchema } from "./invoice.validation";

const invoiceRouter = Router();
const billingAccess = [authenticate, attachUserPermissions, requireTenant, requirePermission("BILLING_CREATE")] as const;

invoiceRouter.post("/", ...billingAccess, validate(createInvoiceBodySchema), postInvoice);
invoiceRouter.get("/:id", ...billingAccess, getInvoiceById);
invoiceRouter.get("/:id/payments", ...billingAccess, getInvoicePayments);

export { invoiceRouter };
