import { db, type DbClient } from "../../database/postgres";
import { ensureBillingSchema } from "./billingSchema";

/** UTC calendar day as YYYYMMDD, matching the existing ORD-/INV- number formats. */
export const utcDayKey = (date: Date = new Date()): string => date.toISOString().slice(0, 10).replace(/-/g, "");

/**
 * Atomically allocate the next value of a per-tenant counter (row-locked via UPSERT).
 * `seedHighWater` is only consulted the first time a (tenant, scope, period) row is created,
 * so numbering continues above any identifiers issued by the old COUNT(*)+1 scheme.
 * When called with a transaction client the counter row stays locked until commit.
 */
export const allocateCounter = async (
  client: DbClient,
  tenantId: string,
  scope: string,
  period: string,
  seedHighWater: () => Promise<number>
): Promise<number> => {
  await ensureBillingSchema();
  const bumped = await client.query(
    `UPDATE billing_counters SET value = value + 1, updated_at = NOW()
     WHERE tenant_id = $1 AND scope = $2 AND period = $3
     RETURNING value`,
    [tenantId, scope, period]
  );
  if (bumped.rows[0]) return Number(bumped.rows[0].value);

  const highWater = Math.max(0, Math.floor(await seedHighWater()));
  const inserted = await client.query(
    `INSERT INTO billing_counters (tenant_id, scope, period, value)
     VALUES ($1, $2, $3, $4 + 1)
     ON CONFLICT (tenant_id, scope, period)
     DO UPDATE SET value = billing_counters.value + 1, updated_at = NOW()
     RETURNING value`,
    [tenantId, scope, period, highWater]
  );
  return Number(inserted.rows[0].value);
};

/** Highest numeric suffix among `column` values matching `^prefix\d+$` for the tenant. */
export const maxNumericSuffix = async (
  client: DbClient,
  table: "order_bookings" | "cashier_invoices" | "patients",
  column: "order_number" | "invoice_number" | "uhid",
  tenantId: string,
  prefix: string
): Promise<number> => {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const result = await client.query(
    `SELECT COALESCE(MAX(substring(${column} FROM '(\\d+)$')::bigint), 0) AS hw
     FROM ${table}
     WHERE tenant_id = $1 AND ${column} ~ $2`,
    [tenantId, `^${escaped}\\d+$`]
  );
  return Number(result.rows[0]?.hw ?? 0);
};

export const isUniqueViolation = (err: unknown): boolean => (err as { code?: string })?.code === "23505";

export const nextDailyNumber = async (
  tenantId: string,
  kind: "ORD" | "INV",
  client: DbClient = db
): Promise<string> => {
  const day = utcDayKey();
  const prefix = `${kind}-${day}-`;
  const value = await allocateCounter(client, tenantId, kind, day, () =>
    kind === "ORD"
      ? maxNumericSuffix(client, "order_bookings", "order_number", tenantId, prefix)
      : maxNumericSuffix(client, "cashier_invoices", "invoice_number", tenantId, prefix)
  );
  return `${prefix}${String(value).padStart(4, "0")}`;
};
