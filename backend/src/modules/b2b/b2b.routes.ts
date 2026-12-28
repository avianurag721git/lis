import express, { Router } from "express";
import { z } from "zod";
import { optionalMobile10Schema } from "../../common/validation/mobileSchema";
import { authenticate } from "../../common/middleware/auth.middleware";
import { attachUserPermissions, requirePermission } from "../../common/middleware/permission.middleware";
import { requireTenant } from "../../common/middleware/tenant.middleware";
import { validate } from "../../common/middleware/validate.middleware";
import { denyFranchiseeRole } from "./b2b.access";
import {
  bulkUpload,
  confirmRecharge,
  createB2BOrder,
  createRecharge,
  getFranchisee,
  getLedger,
  getRateCard,
  linkFranchiseeUser,
  listFranchisees,
  listWallet,
  setRateCard,
  unlinkFranchiseeUser,
  upsertFranchisee,
  walletWebhook
} from "./b2b.controller";

const franchiseeIdParam = z.object({ params: z.object({ franchiseeId: z.string().uuid() }) });

const isoDate = z
  .string()
  .trim()
  .max(40)
  .refine((v) => !Number.isNaN(Date.parse(v)), { message: "Invalid date" });

const dateRangeQuery = z
  .object({
    from: isoDate.optional(),
    to: isoDate.optional(),
    format: z.enum(["json", "csv", "pdf"]).optional()
  })
  .refine((q) => !q.from || !q.to || Date.parse(q.from) <= Date.parse(q.to), {
    message: "'from' must be on or before 'to'"
  });

const upsertSchema = z.object({
  body: z.object({
    id: z.string().uuid().optional(),
    code: z.string().trim().min(2).max(40),
    name: z.string().trim().min(2).max(120),
    contactName: z.string().max(120).optional().nullable(),
    phone: optionalMobile10Schema,
    email: z.string().email().optional().nullable(),
    address: z.string().max(300).optional().nullable(),
    creditLimitMinor: z.number().int().min(0).optional(),
    isActive: z.boolean().optional()
  })
});

const pricesSchema = z.object({
  params: z.object({ franchiseeId: z.string().uuid() }),
  body: z.object({
    tests: z.array(z.object({ testId: z.string().uuid(), priceMinor: z.number().int().positive() })).max(1000).optional(),
    packages: z
      .array(z.object({ packageId: z.string().uuid(), priceMinor: z.number().int().positive() }))
      .max(1000)
      .optional()
  })
});

const rechargeSchema = z.object({
  params: z.object({ franchiseeId: z.string().uuid() }),
  body: z.object({
    amountMinor: z.number().int().positive(),
    gateway: z.enum(["STRIPE", "RAZORPAY"]).optional()
  })
});

const rechargeBodySchema = z.object({
  body: z.object({
    franchiseeId: z.string().uuid().optional(),
    amountMinor: z.number().int().positive(),
    gateway: z.enum(["STRIPE", "RAZORPAY"]).optional()
  })
});

/** Only the provider order / payment-intent id is used; it is verified with the gateway. */
const confirmSchema = z.object({
  params: z.object({ franchiseeId: z.string().uuid() }),
  body: z
    .object({
      providerOrderId: z.string().trim().min(3).max(120).optional(),
      gatewayRef: z.string().trim().min(3).max(120).optional()
    })
    .refine((b) => Boolean(b.providerOrderId || b.gatewayRef), { message: "providerOrderId is required" })
});

const bulkSchema = z.object({
  params: z.object({ franchiseeId: z.string().uuid() }),
  body: z.object({
    csv: z.string().min(10).max(2_000_000)
  })
});

const bulkUploadSchema = z.object({
  body: z.object({
    franchiseeId: z.string().uuid().optional(),
    csv: z.string().min(10).max(2_000_000)
  })
});

const createOrderSchema = z.object({
  body: z.object({
    franchiseeId: z.string().uuid().optional(),
    patientId: z.string().uuid().optional(),
    patient: z
      .object({
        name: z.string().min(1).max(120).optional(),
        phone: optionalMobile10Schema,
        mobile: optionalMobile10Schema,
        gender: z.enum(["MALE", "FEMALE", "OTHER"]).nullable().optional(),
        ageYears: z.number().int().min(0).max(130).nullable().optional()
      })
      .optional(),
    items: z
      .array(
        z.object({
          itemType: z.enum(["TEST", "PACKAGE"]),
          testId: z.string().uuid().optional(),
          packageId: z.string().uuid().optional(),
          quantity: z.number().int().min(1).max(20).optional()
        })
      )
      .min(1),
    referredDoctor: z.string().max(120).optional().nullable()
  })
});

const ledgerSchema = z.object({
  params: z.object({ franchiseeId: z.string().uuid() }),
  query: dateRangeQuery
});

const linkUserSchema = z.object({
  params: z.object({ franchiseeId: z.string().uuid() }),
  body: z.object({ userId: z.string().trim().min(1).max(120) })
});

const unlinkUserSchema = z.object({
  params: z.object({ franchiseeId: z.string().uuid(), userId: z.string().trim().min(1).max(120) })
});

const b2bRouter = Router();
const authed = [authenticate, attachUserPermissions, requireTenant] as const;
const walletAccess = requirePermission("B2B_WALLET_MANAGE");
/** Lab-side administration (franchisee master data, credit limits, rate cards, user links). */
const labAdmin = [requirePermission("SETTINGS_MANAGE"), denyFranchiseeRole] as const;

b2bRouter.get("/franchisees", ...authed, walletAccess, listFranchisees);
b2bRouter.post("/franchisees", ...authed, ...labAdmin, validate(upsertSchema), upsertFranchisee);
b2bRouter.get("/franchisees/:franchiseeId", ...authed, walletAccess, validate(franchiseeIdParam), getFranchisee);
b2bRouter.get("/franchisees/:franchiseeId/rate-card", ...authed, walletAccess, validate(franchiseeIdParam), getRateCard);
b2bRouter.put("/franchisees/:franchiseeId/rate-card", ...authed, ...labAdmin, validate(pricesSchema), setRateCard);
b2bRouter.post("/franchisees/:franchiseeId/users", ...authed, ...labAdmin, validate(linkUserSchema), linkFranchiseeUser);
b2bRouter.delete(
  "/franchisees/:franchiseeId/users/:userId",
  ...authed,
  ...labAdmin,
  validate(unlinkUserSchema),
  unlinkFranchiseeUser
);
b2bRouter.get(
  "/franchisees/:franchiseeId/wallet",
  ...authed,
  walletAccess,
  validate(z.object({ params: z.object({ franchiseeId: z.string().uuid() }), query: dateRangeQuery })),
  listWallet
);
b2bRouter.post("/franchisees/:franchiseeId/wallet/recharge", ...authed, walletAccess, validate(rechargeSchema), createRecharge);
b2bRouter.post("/franchisees/:franchiseeId/wallet/confirm", ...authed, walletAccess, validate(confirmSchema), confirmRecharge);
b2bRouter.post("/franchisees/:franchiseeId/bulk-orders", ...authed, walletAccess, validate(bulkSchema), bulkUpload);

b2bRouter.post(
  "/orders/create",
  ...authed,
  requirePermission("B2B_WALLET_MANAGE", "ORDER_CREATE"),
  validate(createOrderSchema),
  createB2BOrder
);
b2bRouter.post("/orders/bulk-upload", ...authed, walletAccess, validate(bulkUploadSchema), bulkUpload);
b2bRouter.post("/wallet/recharge", ...authed, walletAccess, validate(rechargeBodySchema), createRecharge);
b2bRouter.get("/ledger/:franchiseeId", ...authed, walletAccess, validate(ledgerSchema), getLedger);

/**
 * Gateway webhook. Must be mounted before express.json() so the raw body is available for
 * signature verification; express.raw accepts any content type here because gateways vary.
 */
const b2bWalletWebhookRouter = Router();
b2bWalletWebhookRouter.post("/webhook", express.raw({ type: () => true, limit: "1mb" }), walletWebhook);

export { b2bRouter, b2bWalletWebhookRouter };
