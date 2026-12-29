import { createHash } from "crypto";
import { db } from "./postgres";
import { env } from "../config/env";
import { logger } from "../common/logger/logger";

/**
 * Remembers which startup steps this database already has, keyed by a hash of their content.
 * Stored in the database itself, so a restored or fresh database is always re-checked.
 */

const UNDEFINED_TABLE = "42P01";

/** Stable across Windows/Linux checkouts: line endings do not affect the result. */
export const fingerprintOf = (parts: readonly string[]): string => {
  const hash = createHash("sha256");
  for (const part of parts) {
    const text = part.replace(/\r\n/g, "\n");
    hash.update(`${text.length}:${text}\n`);
  }
  return hash.digest("hex");
};

/** False whenever the answer is uncertain, so the caller falls back to the full step. */
export const isBootStepCurrent = async (step: string, fingerprint: string): Promise<boolean> => {
  if (env.dbForceBootChecks) return false;
  try {
    const res = await db.query(`SELECT fingerprint FROM boot_step_state WHERE step = $1`, [step]);
    return res.rows[0]?.fingerprint === fingerprint;
  } catch (err) {
    if ((err as { code?: string }).code !== UNDEFINED_TABLE) {
      logger.warn({ err, step }, "boot state unreadable; running the full step");
    }
    return false;
  }
};

/** Call only after the step fully succeeded. A failure here just means the step runs again next boot. */
export const markBootStepCurrent = async (step: string, fingerprint: string): Promise<void> => {
  try {
    await db.query(
      `CREATE TABLE IF NOT EXISTS boot_step_state (
         step TEXT PRIMARY KEY,
         fingerprint TEXT NOT NULL,
         applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
       )`
    );
    await db.query(
      `INSERT INTO boot_step_state (step, fingerprint) VALUES ($1, $2)
       ON CONFLICT (step) DO UPDATE SET fingerprint = EXCLUDED.fingerprint, applied_at = NOW()`,
      [step, fingerprint]
    );
  } catch (err) {
    logger.warn({ err, step }, "boot state not saved; the step will run again next start");
  }
};
