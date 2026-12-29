import { db } from "../../database/postgres";
import { env } from "../../config/env";
import { logger } from "../../common/logger/logger";

/**
 * Idempotent DDL for sample recollection links. Safe to run on every boot;
 * also invoked lazily by the samples recollection service.
 */
export const SAMPLES_RECOLLECTION_DDL: readonly string[] = [
  `ALTER TABLE samples ADD COLUMN IF NOT EXISTS recollected_from_sample_id UUID NULL`,
  `ALTER TABLE samples ADD COLUMN IF NOT EXISTS replaced_by_sample_id UUID NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_samples_recollected_from
     ON samples (tenant_id, recollected_from_sample_id)
     WHERE recollected_from_sample_id IS NOT NULL`
];

const IGNORABLE_PG_CODES = new Set(["42710", "42P07", "42701", "23505"]);

let ensured: Promise<void> | null = null;

/** Startup already applied (or verified) this DDL, so lazy callers must not repeat it. */
export const markSamplesSchemaEnsured = (): void => {
  ensured = Promise.resolve();
};

export const ensureSamplesSchema = (): Promise<void> => {
  if (!env.databaseUrl) return Promise.resolve();
  ensured ??= (async () => {
    for (const statement of SAMPLES_RECOLLECTION_DDL) {
      try {
        await db.query(statement);
      } catch (err: unknown) {
        const code = (err as { code?: string }).code;
        if (code && IGNORABLE_PG_CODES.has(code)) continue;
        logger.warn({ err, statement: statement.slice(0, 120) }, "samples recollection DDL statement failed");
      }
    }
  })();
  return ensured;
};
