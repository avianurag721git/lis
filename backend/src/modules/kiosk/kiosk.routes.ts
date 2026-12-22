import { Router } from "express";
import rateLimit, { type Options } from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { authenticate } from "../../common/middleware/auth.middleware";
import { attachUserPermissions, requirePermission } from "../../common/middleware/permission.middleware";
import { requireTenant } from "../../common/middleware/tenant.middleware";
import { validate } from "../../common/middleware/validate.middleware";
import { getRedis } from "../../common/cache/redis.client";
import { z } from "zod";
import {
  createMagicLink,
  getMagicReport,
  kioskBook,
  kioskBookSchema,
  kioskCatalog,
  kioskConfirmPayment,
  kioskConfirmPaymentSchema,
  listKioskDevices,
  magicReportSchema,
  registerKioskDevice,
  revokeKioskDevice
} from "./kiosk.controller";
import { requireKioskDevice } from "./kiosk.device";

const publicLimiter = (prefix: string, windowMs: number, max: number) => {
  const redis = getRedis();
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many requests, please wait and try again", code: "KIOSK_RATE_LIMIT" },
    ...(redis
      ? {
          store: new RedisStore({
            prefix,
            sendCommand: (...args: string[]) => redis.call(args[0] as string, ...args.slice(1)) as Promise<never>
          })
        }
      : {})
  } as unknown as Options);
};

/** Booking creates orders/patients — keep it tight per client IP. */
const kioskBookingLimiter = publicLimiter("rl:kiosk-book:", 10 * 60 * 1000, 20);
const kioskReadLimiter = publicLimiter("rl:kiosk-read:", 60 * 1000, 60);
const magicReportLimiter = publicLimiter("rl:magic-report:", 15 * 60 * 1000, 30);

const kioskPublicRouter = Router();
const kioskRouter = Router();

kioskPublicRouter.get("/catalog", kioskReadLimiter, requireKioskDevice, kioskCatalog);
kioskPublicRouter.post("/book", kioskBookingLimiter, requireKioskDevice, kioskBookSchema, kioskBook);
kioskPublicRouter.post(
  "/confirm-payment",
  kioskBookingLimiter,
  requireKioskDevice,
  kioskConfirmPaymentSchema,
  kioskConfirmPayment
);
kioskPublicRouter.get("/magic-report/:token", magicReportLimiter, magicReportSchema, getMagicReport);

const authed = [authenticate, attachUserPermissions, requireTenant] as const;

kioskRouter.post(
  "/magic-link/:orderId",
  ...authed,
  requirePermission("ORDER_CREATE", "BILLING_CREATE", "PATHOLOGIST_VERIFY"),
  validate(z.object({ params: z.object({ orderId: z.string().uuid() }) })),
  createMagicLink
);
kioskRouter.get("/devices", ...authed, requirePermission("SETTINGS_MANAGE"), listKioskDevices);
kioskRouter.post(
  "/devices",
  ...authed,
  requirePermission("SETTINGS_MANAGE"),
  validate(z.object({ body: z.object({ name: z.string().trim().min(2).max(80) }) })),
  registerKioskDevice
);
kioskRouter.delete(
  "/devices/:deviceId",
  ...authed,
  requirePermission("SETTINGS_MANAGE"),
  validate(z.object({ params: z.object({ deviceId: z.string().uuid() }) })),
  revokeKioskDevice
);

export { kioskPublicRouter, kioskRouter };
