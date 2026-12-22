import express, { Router } from "express";
import { authenticate } from "../../../../common/middleware/auth.middleware";
import { attachUserPermissions, requirePermission } from "../../../../common/middleware/permission.middleware";
import { requireTenant } from "../../../../common/middleware/tenant.middleware";
import { validate } from "../../../../common/middleware/validate.middleware";
import { paymentWebhook, postPayment, postPaymentOrder, postVerifyPayment } from "./payment.controller";
import { addPaymentSchema, createPaymentOrderSchema, verifyPaymentSchema } from "./payment.validation";

const paymentRouter = Router();
const paymentWebhookRouter = Router();
const billingAccess = [authenticate, attachUserPermissions, requireTenant, requirePermission("BILLING_CREATE")] as const;

paymentRouter.post("/", ...billingAccess, validate(addPaymentSchema), postPayment);
paymentRouter.post("/order", ...billingAccess, validate(createPaymentOrderSchema), postPaymentOrder);
paymentRouter.post("/verify", ...billingAccess, validate(verifyPaymentSchema), postVerifyPayment);

paymentWebhookRouter.post("/webhook", express.raw({ type: "application/json" }), paymentWebhook);

export { paymentRouter, paymentWebhookRouter };
