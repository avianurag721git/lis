import { createHash, randomBytes, randomUUID, timingSafeEqual } from "crypto";
import { NextFunction, Request, Response } from "express";
import { db } from "../../database/postgres";
import { env } from "../../config/env";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { ensureBillingSchema } from "../billing/billingSchema";

export type KioskDevice = { id: string; tenantId: string; name: string };

export type KioskDeviceSummary = KioskDevice & { isActive: boolean; createdAt: string; lastSeenAt: string | null };

const sha256 = (value: string): Buffer => createHash("sha256").update(value, "utf8").digest();

/**
 * Optional single-tenant fallback: KIOSK_API_KEY + KIOSK_TENANT_ID from the environment.
 * Per-device keys in `kiosk_devices` are preferred (revocable, tenant-bound).
 */
const envDevice = (presentedKey: string): KioskDevice | null => {
  const configured = process.env.KIOSK_API_KEY?.trim();
  const tenantId = process.env.KIOSK_TENANT_ID?.trim();
  if (!configured || !tenantId) return null;
  return timingSafeEqual(sha256(configured), sha256(presentedKey))
    ? { id: "env-kiosk", tenantId, name: "Environment kiosk key" }
    : null;
};

const mapDevice = (r: Record<string, unknown>): KioskDeviceSummary => ({
  id: String(r.id),
  tenantId: String(r.tenant_id),
  name: String(r.name),
  isActive: Boolean(r.is_active),
  createdAt: new Date(String(r.created_at)).toISOString(),
  lastSeenAt: r.last_seen_at ? new Date(String(r.last_seen_at)).toISOString() : null
});

export const kioskDeviceService = {
  async authenticate(presentedKey: string): Promise<KioskDevice | null> {
    if (!presentedKey || presentedKey.length < 20 || presentedKey.length > 200) return null;
    const fromEnv = envDevice(presentedKey);
    if (fromEnv) return fromEnv;
    if (!env.databaseUrl) return null;
    await ensureBillingSchema();
    const row = (
      await db.query(
        `UPDATE kiosk_devices SET last_seen_at = NOW()
         WHERE key_hash = $1 AND is_active = TRUE
         RETURNING id, tenant_id, name`,
        [sha256(presentedKey).toString("hex")]
      )
    ).rows[0];
    return row ? { id: String(row.id), tenantId: String(row.tenant_id), name: String(row.name) } : null;
  },

  /** Returns the plaintext key exactly once; only its SHA-256 is stored. */
  async register(tenantId: string, name: string, userId: string): Promise<{ device: KioskDeviceSummary; apiKey: string }> {
    await ensureBillingSchema();
    const apiKey = `kiosk_${randomBytes(32).toString("base64url")}`;
    const row = (
      await db.query(
        `INSERT INTO kiosk_devices (id, tenant_id, name, key_hash, created_by_user_id)
         VALUES ($1,$2,$3,$4,$5)
         RETURNING *`,
        [randomUUID(), tenantId, name.trim(), sha256(apiKey).toString("hex"), userId]
      )
    ).rows[0];
    return { device: mapDevice(row), apiKey };
  },

  async list(tenantId: string): Promise<KioskDeviceSummary[]> {
    await ensureBillingSchema();
    const rows = await db.query(`SELECT * FROM kiosk_devices WHERE tenant_id = $1 ORDER BY created_at DESC`, [tenantId]);
    return rows.rows.map(mapDevice);
  },

  async revoke(tenantId: string, id: string): Promise<void> {
    await ensureBillingSchema();
    const result = await db.query(
      `UPDATE kiosk_devices SET is_active = FALSE WHERE tenant_id = $1 AND id = $2 RETURNING id`,
      [tenantId, id]
    );
    if (!result.rows[0]) throw new AppError("Kiosk device not found", HTTP_STATUS.NOT_FOUND, "KIOSK_DEVICE_NOT_FOUND");
  }
};

/** Binds public kiosk requests to a registered device; the tenant comes from the device, never the request. */
export const requireKioskDevice = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const key = req.header("x-kiosk-key")?.trim() ?? "";
    const device = await kioskDeviceService.authenticate(key);
    if (!device) {
      throw new AppError("Kiosk device not authorized", HTTP_STATUS.UNAUTHORIZED, "KIOSK_UNAUTHORIZED");
    }
    res.locals.kioskDevice = device;
    next();
  } catch (err) {
    next(err);
  }
};

export const kioskDeviceOf = (res: Response): KioskDevice => {
  const device = res.locals.kioskDevice as KioskDevice | undefined;
  if (!device) throw new AppError("Kiosk device not authorized", HTTP_STATUS.UNAUTHORIZED, "KIOSK_UNAUTHORIZED");
  return device;
};
