import { db } from "../../database/postgres";
import { env } from "../../config/env";
import { logger } from "../../common/logger/logger";

/**
 * Idempotent DDL for billing / B2B / kiosk hardening (counters, recharge orders,
 * franchisee user links, kiosk devices, payment idempotency, refunds, cancellation).
 * Safe to run on every boot; also invoked lazily by the services that depend on it.
 */
export const BILLING_HARDENING_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS billing_counters (
     tenant_id TEXT NOT NULL,
     scope TEXT NOT NULL,
     period TEXT NOT NULL,
     value BIGINT NOT NULL,
     updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     PRIMARY KEY (tenant_id, scope, period)
   )`,
  `CREATE TABLE IF NOT EXISTS b2b_wallet_recharges (
     id UUID PRIMARY KEY,
     tenant_id TEXT NOT NULL,
     franchisee_id UUID NOT NULL REFERENCES b2b_franchisees(id) ON DELETE CASCADE,
     gateway TEXT NOT NULL CHECK (gateway IN ('STRIPE', 'RAZORPAY', 'DEV')),
     provider_order_id TEXT NOT NULL,
     amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
     currency TEXT NOT NULL DEFAULT 'INR',
     status TEXT NOT NULL DEFAULT 'CREATED' CHECK (status IN ('CREATED', 'PAID', 'FAILED')),
     provider_payment_id TEXT NULL,
     created_by_user_id TEXT NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     paid_at TIMESTAMPTZ NULL,
     UNIQUE (gateway, provider_order_id)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_b2b_wallet_recharges_franchisee
     ON b2b_wallet_recharges (tenant_id, franchisee_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS b2b_franchisee_users (
     tenant_id TEXT NOT NULL,
     user_id TEXT NOT NULL,
     franchisee_id UUID NOT NULL REFERENCES b2b_franchisees(id) ON DELETE CASCADE,
     created_by_user_id TEXT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     PRIMARY KEY (tenant_id, user_id)
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_b2b_wallet_tx_gateway_ref
     ON b2b_wallet_transactions (tenant_id, gateway_ref) WHERE gateway_ref IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS kiosk_devices (
     id UUID PRIMARY KEY,
     tenant_id TEXT NOT NULL,
     name TEXT NOT NULL,
     key_hash TEXT NOT NULL UNIQUE,
     is_active BOOLEAN NOT NULL DEFAULT TRUE,
     created_by_user_id TEXT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     last_seen_at TIMESTAMPTZ NULL
   )`,
  `ALTER TABLE queue_tokens ADD COLUMN IF NOT EXISTS payment_claim_reference TEXT NULL`,
  `ALTER TABLE queue_tokens ADD COLUMN IF NOT EXISTS kiosk_device_id TEXT NULL`,
  `ALTER TABLE cashier_payments ADD COLUMN IF NOT EXISTS idempotency_key TEXT NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_cashier_payments_idempotency
     ON cashier_payments (tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL`,
  `ALTER TABLE cashier_invoices ADD COLUMN IF NOT EXISTS refunded_amount_minor BIGINT NOT NULL DEFAULT 0`,
  `ALTER TABLE cashier_invoices DROP CONSTRAINT IF EXISTS cashier_invoices_status_check`,
  `ALTER TABLE cashier_invoices ADD CONSTRAINT cashier_invoices_status_check
     CHECK (status IN ('UNPAID', 'PARTIALLY_PAID', 'PAID', 'PENDING_APPROVAL', 'CANCELLED'))`,
  `CREATE TABLE IF NOT EXISTS cashier_refunds (
     id UUID PRIMARY KEY,
     tenant_id TEXT NOT NULL,
     invoice_id UUID NOT NULL REFERENCES cashier_invoices(id) ON DELETE CASCADE,
     order_id UUID NOT NULL,
     amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
     reason TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'COMPLETED', 'REJECTED')),
     created_by_user_id TEXT NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS idx_cashier_refunds_order ON cashier_refunds (tenant_id, order_id)`,
  `ALTER TABLE order_bookings ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ NULL`,
  `ALTER TABLE order_bookings ADD COLUMN IF NOT EXISTS cancelled_by_user_id TEXT NULL`,
  `ALTER TABLE order_bookings ADD COLUMN IF NOT EXISTS cancel_reason TEXT NULL`
];

const IGNORABLE_PG_CODES = new Set(["42710", "42P07", "42701", "23505"]);

let ensured: Promise<void> | null = null;

/** Startup already applied (or verified) this DDL, so lazy callers must not repeat it. */
export const markBillingSchemaEnsured = (): void => {
  ensured = Promise.resolve();
};

export const ensureBillingSchema = (): Promise<void> => {
  if (!env.databaseUrl) return Promise.resolve();
  ensured ??= (async () => {
    for (const statement of BILLING_HARDENING_DDL) {
      try {
        await db.query(statement);
      } catch (err: unknown) {
        const code = (err as { code?: string }).code;
        if (code && IGNORABLE_PG_CODES.has(code)) continue;
        logger.warn({ err, statement: statement.slice(0, 120) }, "billing hardening DDL statement failed");
      }
    }
  })();
  return ensured;
};
