import { createHmac, timingSafeEqual } from "crypto";
import { NextFunction, Request, Response } from "express";
import { env } from "../../config/env";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { logger } from "../../common/logger/logger";

/** Meta app secret used to sign webhook deliveries (X-Hub-Signature-256). */
const appSecret = (): string => process.env.WHATSAPP_APP_SECRET?.trim() ?? "";

/**
 * Business phone_number_id → tenant. Format: `WHATSAPP_TENANT_MAP=1234567890:labA,9876543210:labB`.
 * The legacy single pair WHATSAPP_PHONE_NUMBER_ID + WHATSAPP_DEFAULT_TENANT_ID is honoured only
 * when both are explicitly set.
 */
const parseTenantMap = (): Map<string, string> => {
  const map = new Map<string, string>();
  for (const pair of (process.env.WHATSAPP_TENANT_MAP ?? "").split(",")) {
    const [phoneNumberId, tenantId] = pair.split(":").map((s) => s.trim());
    if (phoneNumberId && tenantId) map.set(phoneNumberId, tenantId);
  }
  if (env.whatsappPhoneNumberId && process.env.WHATSAPP_DEFAULT_TENANT_ID?.trim() && !map.has(env.whatsappPhoneNumberId)) {
    map.set(env.whatsappPhoneNumberId, process.env.WHATSAPP_DEFAULT_TENANT_ID.trim());
  }
  return map;
};

const tenantMap = parseTenantMap();

export const resolveWhatsAppTenant = (phoneNumberId: string | undefined): string | null =>
  phoneNumberId ? tenantMap.get(phoneNumberId) ?? null : null;

/** Default country calling code used to compare 10-digit national numbers stored on patients. */
export const whatsappDefaultCountryCode = (): string =>
  (process.env.WHATSAPP_DEFAULT_COUNTRY_CODE ?? "91").replace(/\D/g, "") || "91";

const rawBodyOf = (req: Request): Buffer | null => {
  if (Buffer.isBuffer(req.body)) return req.body;
  const captured = (req as Request & { rawBody?: unknown }).rawBody;
  return Buffer.isBuffer(captured) ? captured : null;
};

/**
 * Verifies Meta's `X-Hub-Signature-256: sha256=<hex>` HMAC over the exact raw request bytes.
 * Requires the raw body (express.raw on this route, mounted before the global JSON parser, or a
 * `rawBody` captured by the JSON parser's `verify` hook). Fails closed when anything is missing.
 * On success `req.body` is the parsed JSON payload.
 */
export const verifyMetaSignature = (req: Request, res: Response, next: NextFunction): void => {
  const secret = appSecret();
  if (!secret) {
    logger.error("WHATSAPP_APP_SECRET not configured — rejecting WhatsApp webhook");
    res.status(HTTP_STATUS.UNAUTHORIZED).json({ message: "Webhook signature verification not configured" });
    return;
  }
  const raw = rawBodyOf(req);
  if (!raw) {
    logger.error("WhatsApp webhook raw body unavailable — mount the webhook router before express.json()");
    res.status(HTTP_STATUS.UNAUTHORIZED).json({ message: "Unable to verify webhook signature" });
    return;
  }
  const header = req.header("x-hub-signature-256") ?? "";
  const given = header.startsWith("sha256=") ? header.slice("sha256=".length) : "";
  const expected = createHmac("sha256", secret).update(raw).digest("hex");
  const a = Buffer.from(given, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (!/^[0-9a-f]{64}$/i.test(given) || a.length !== b.length || !timingSafeEqual(a, b)) {
    logger.warn({ ip: req.ip }, "WhatsApp webhook signature mismatch");
    res.status(HTTP_STATUS.UNAUTHORIZED).json({ message: "Invalid signature" });
    return;
  }
  if (Buffer.isBuffer(req.body)) {
    try {
      req.body = JSON.parse(raw.toString("utf8")) as unknown;
    } catch {
      res.status(HTTP_STATUS.BAD_REQUEST).json({ message: "Invalid JSON" });
      return;
    }
  }
  next();
};

/** Hub verification handshake token comparison without timing leaks. */
export const verifyTokenMatches = (token: unknown): boolean => {
  // The built-in default token is public; production requires an explicit WHATSAPP_VERIFY_TOKEN.
  const expected = process.env.WHATSAPP_VERIFY_TOKEN?.trim() || (env.nodeEnv !== "production" ? env.whatsappVerifyToken : "");
  if (typeof token !== "string" || !expected) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};
