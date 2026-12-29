import { db } from "../../database/postgres";
import { env } from "../../config/env";
import { logger } from "../../common/logger/logger";

/**
 * Columns/tables backing report passcode expiry + lockout, per-version QR verification and
 * explicit patient-user linkage. Idempotent; applied lazily on first use.
 */
export const REPORT_SECURITY_SQL = `
ALTER TABLE order_bookings ADD COLUMN IF NOT EXISTS report_passcode_expires_at TIMESTAMPTZ NULL;
ALTER TABLE order_bookings ADD COLUMN IF NOT EXISTS report_passcode_failed_attempts INT NOT NULL DEFAULT 0;
ALTER TABLE order_bookings ADD COLUMN IF NOT EXISTS report_passcode_locked_at TIMESTAMPTZ NULL;

ALTER TABLE order_reports ADD COLUMN IF NOT EXISTS is_preliminary BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE order_reports ADD COLUMN IF NOT EXISTS pdf_sha256 TEXT NULL;

CREATE TABLE IF NOT EXISTS report_verifications (
  id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  order_id UUID NOT NULL REFERENCES order_bookings(id) ON DELETE CASCADE,
  version INT NOT NULL,
  verify_token_hash TEXT NOT NULL,
  pdf_sha256 TEXT NOT NULL,
  is_preliminary BOOLEAN NOT NULL DEFAULT FALSE,
  created_by_user_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, order_id, version)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_report_verifications_token ON report_verifications (verify_token_hash);
ALTER TABLE report_verifications ADD COLUMN IF NOT EXISTS template_version_id UUID NULL;
ALTER TABLE report_verifications ADD COLUMN IF NOT EXISTS file_path TEXT NULL;

CREATE TABLE IF NOT EXISTS patient_user_links (
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, user_id, patient_id)
);
`;

let ensured: Promise<void> | null = null;

/** Startup already applied (or verified) this DDL, so lazy callers must not repeat it. */
export const markReportSecuritySchemaEnsured = (): void => {
  ensured = Promise.resolve();
};

export const ensureReportSecuritySchema = (): Promise<void> => {
  if (!env.databaseUrl) return Promise.resolve();
  if (!ensured) {
    const statements = REPORT_SECURITY_SQL.split(/;\s*\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    ensured = (async () => {
      for (const statement of statements) {
        await db.query(statement);
      }
    })().catch((err: unknown) => {
      ensured = null;
      logger.error({ err }, "Failed to apply report security schema");
      throw err;
    });
  }
  return ensured;
};
