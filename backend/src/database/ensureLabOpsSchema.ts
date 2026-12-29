import fs from "fs";
import path from "path";
import { db } from "./postgres";
import { env } from "../config/env";
import { logger } from "../common/logger/logger";
import { splitSharedParameters } from "../modules/catalog/parameterDecoupling";
import { runMethodologyBackfillOnce } from "../modules/catalog/methodologyDefaults";
import { BILLING_HARDENING_DDL, markBillingSchemaEnsured } from "../modules/billing/billingSchema";
import { markReportSecuritySchemaEnsured, REPORT_SECURITY_SQL } from "../modules/pdf-engine/reportSecurity.schema";
import { markSamplesSchemaEnsured, SAMPLES_RECOLLECTION_DDL } from "../modules/samples/samplesSchema";
import { fingerprintOf, isBootStepCurrent, markBootStepCurrent } from "./bootState";

/** Remove `--` line comments (outside single-quoted strings). */
const stripLineComments = (sql: string): string => {
  const lines = sql.split(/\r?\n/);
  return lines
    .map((line) => {
      let out = "";
      let inSingle = false;
      for (let i = 0; i < line.length; i++) {
        if (!inSingle && line[i] === "-" && line[i + 1] === "-") {
          break;
        }
        if (line[i] === "'") {
          if (inSingle && line[i + 1] === "'") {
            out += "''";
            i += 1;
            continue;
          }
          inSingle = !inSingle;
        }
        out += line[i]!;
      }
      return out;
    })
    .join("\n");
};

/** Split SQL on `;` but keep dollar-quoted blocks (plpgsql) intact. */
export const splitSqlStatements = (sql: string): string[] => {
  const cleaned = stripLineComments(sql);
  const statements: string[] = [];
  let current = "";
  let dollarTag: string | null = null;
  let i = 0;

  while (i < cleaned.length) {
    if (dollarTag) {
      const closeIdx = cleaned.indexOf(dollarTag, i);
      if (closeIdx === -1) {
        current += cleaned.slice(i);
        break;
      }
      current += cleaned.slice(i, closeIdx + dollarTag.length);
      i = closeIdx + dollarTag.length;
      dollarTag = null;
      continue;
    }

    const rest = cleaned.slice(i);
    const dollarMatch = rest.match(/^\$[A-Za-z0-9_]*\$/);
    if (dollarMatch) {
      dollarTag = dollarMatch[0];
      current += dollarTag;
      i += dollarTag.length;
      continue;
    }

    const ch = cleaned[i]!;
    if (ch === "'") {
      current += ch;
      i += 1;
      while (i < cleaned.length) {
        current += cleaned[i]!;
        if (cleaned[i] === "'") {
          if (cleaned[i + 1] === "'") {
            current += cleaned[i + 1]!;
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    if (ch === ";") {
      const trimmed = current.trim();
      if (trimmed.length > 0 && !trimmed.startsWith("--")) {
        statements.push(trimmed);
      }
      current = "";
      i += 1;
      continue;
    }

    current += ch;
    i += 1;
  }

  const tail = current.trim();
  if (tail.length > 0 && !tail.startsWith("--")) {
    statements.push(tail);
  }
  return statements;
};

const IGNORABLE_PG_CODES = new Set([
  "42710", // duplicate_object (constraint already exists)
  "42P07", // duplicate_table
  "42701" // duplicate_column
]);

type SchemaStep = {
  label: string;
  statements: readonly string[];
  /** Called once this step's DDL is known to be in place. */
  onEnsured?: () => void;
};

/** `null` when the file is missing, so an incomplete deployment is never recorded as up to date. */
const readSqlFile = (fileName: string, label: string): SchemaStep | null => {
  const sqlPath = path.join(__dirname, "../../database", fileName);
  if (!fs.existsSync(sqlPath)) {
    logger.warn({ sqlPath }, `${label} SQL file missing`);
    return null;
  }
  return { label, statements: splitSqlStatements(fs.readFileSync(sqlPath, "utf8")) };
};

/** Runs statements one by one, tolerating "already exists". Returns how many really failed. */
const applyStatements = async (label: string, statements: readonly string[]): Promise<number> => {
  let failed = 0;
  for (const statement of statements) {
    try {
      await db.query(statement);
    } catch (err: unknown) {
      const code = (err as { code?: string }).code;
      if (code && IGNORABLE_PG_CODES.has(code)) {
        continue;
      }
      failed += 1;
      logger.warn({ err, statement: statement.slice(0, 120) }, `${label} DDL statement skipped/failed`);
    }
  }
  return failed;
};

/** Idempotent column/table patches when SQL files were partially applied. */
const CRITICAL_PATCHES: readonly string[] = [
    `ALTER TABLE patients ADD COLUMN IF NOT EXISTS uhid TEXT`,
    `UPDATE patients SET uhid = patient_code WHERE uhid IS NULL`,
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_patients_tenant_uhid ON patients (tenant_id, uhid)`,
    `ALTER TABLE tests ADD COLUMN IF NOT EXISTS price_minor BIGINT NOT NULL DEFAULT 0`,
    `ALTER TABLE tests ADD COLUMN IF NOT EXISTS sample_type TEXT NOT NULL DEFAULT 'BLOOD'`,
    `ALTER TABLE tests ADD COLUMN IF NOT EXISTS tube_color TEXT NOT NULL DEFAULT 'PURPLE'`,
    `ALTER TABLE parameters ADD COLUMN IF NOT EXISTS formula TEXT NULL`,
    `ALTER TABLE parameters ADD COLUMN IF NOT EXISTS formula_alias TEXT NULL`,
    `ALTER TABLE parameters ADD COLUMN IF NOT EXISTS analyzer_code TEXT NULL`,
    `ALTER TABLE patients ADD COLUMN IF NOT EXISTS date_of_birth DATE NULL`,
    `ALTER TABLE patients ADD COLUMN IF NOT EXISTS age_value INT NULL`,
    `ALTER TABLE patients ADD COLUMN IF NOT EXISTS age_unit TEXT NULL`,
    `ALTER TABLE patients ADD COLUMN IF NOT EXISTS age_days INT NULL`,
    `UPDATE saas_tenants
     SET configuration = configuration || jsonb_build_object(
       'finance',
       COALESCE(configuration->'finance', '{}'::jsonb) || jsonb_build_object(
         'defaultGstPercent', COALESCE((configuration->'finance'->>'defaultGstPercent')::numeric, 18),
         'labGstin', COALESCE(configuration->'finance'->>'labGstin', ''),
         'currencyCode', COALESCE(configuration->'finance'->>'currencyCode', 'INR'),
         'invoicePrefix', COALESCE(configuration->'finance'->>'invoicePrefix', 'INV'),
         'placeOfSupply', COALESCE(configuration->'finance'->>'placeOfSupply', '')
       )
     )
     WHERE configuration->'finance' IS NULL OR configuration->'finance'->>'defaultGstPercent' IS NULL`,
    // Align legacy BASIC plan with STARTER (saas_v2) for volumes created before the rename
    `UPDATE saas_tenants SET plan = 'STARTER' WHERE plan = 'BASIC'`,
    `UPDATE subscriptions SET plan = 'STARTER' WHERE plan = 'BASIC'`,
    `ALTER TABLE saas_tenants DROP CONSTRAINT IF EXISTS saas_tenants_plan_check`,
    `ALTER TABLE saas_tenants ADD CONSTRAINT saas_tenants_plan_check CHECK (plan IN ('STARTER', 'PRO', 'ENTERPRISE'))`,
    `ALTER TABLE saas_tenants ALTER COLUMN plan SET DEFAULT 'STARTER'`,
    `ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_plan_check`,
    `ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_plan_check CHECK (plan IN ('STARTER', 'PRO', 'ENTERPRISE'))`
];

/** Applied in this order (matches docker-entrypoint-initdb.d). */
const SCHEMA_FILES: ReadonlyArray<readonly [fileName: string, label: string]> = [
  ["billing.sql", "billing"],
  ["saas.sql", "saas"],
  ["saas_v2_multitenant.sql", "saas_v2"],
  ["report_templates.sql", "report_templates"],
  ["lab_ops.sql", "lab_ops"],
  ["lab_results.sql", "lab_results"],
  ["lab_results_pathologist.sql", "lab_results_pathologist"],
  ["billing_b2b.sql", "billing_b2b"],
  ["lab_inventory_qc.sql", "lab_inventory_qc"],
  ["lab_inventory_qc_v2.sql", "lab_inventory_qc_v2"],
  ["lab_pathologist_reject.sql", "lab_pathologist_reject"],
  ["billing_discount_approval.sql", "billing_discount_approval"],
  ["hl7_astm.sql", "hl7_astm"],
  ["patient_phi.sql", "patient_phi"],
  ["audit_immutable.sql", "audit_immutable"],
  ["whatsapp_logistics.sql", "whatsapp_logistics"],
  ["home_collection_dispatch.sql", "home_collection_dispatch"],
  ["test_studio.sql", "test_studio"],
  ["hyper_accessible.sql", "hyper_accessible"],
  ["patient_age.sql", "patient_age"],
  ["seed_extensions.sql", "seed_extensions"],
  ["user_permissions.sql", "user_permissions"],
  ["order_lifecycle.sql", "order_lifecycle"],
  ["referral_doctors_v2.sql", "referral_doctors_v2"],
  ["auth_users.sql", "auth_users"],
  ["auth_users_sessions.sql", "auth_users_sessions"],
  ["2026_12_catalog_fixes.sql", "catalog_fixes_2026_12"],
  ["2026_12_sample_report_catalog.sql", "sample_report_catalog_2026_12"]
];

const SCHEMA_STEP = "lab_ops_schema";

/** Row clean-ups inside the SQL files. They also cover rows added since the last boot, so they always run. */
const DATA_STATEMENT = /^(UPDATE|INSERT)\b/i;

const loadSchemaSteps = (): { steps: SchemaStep[]; complete: boolean } => {
  const loaded: Array<SchemaStep | null> = [
    ...SCHEMA_FILES.map(([fileName, label]) => readSqlFile(fileName, label)),
    { label: "critical_patches", statements: CRITICAL_PATCHES },
    { label: "billing_hardening", statements: BILLING_HARDENING_DDL, onEnsured: markBillingSchemaEnsured },
    {
      label: "report_security",
      statements: splitSqlStatements(REPORT_SECURITY_SQL),
      onEnsured: markReportSecuritySchemaEnsured
    },
    { label: "samples_recollection", statements: SAMPLES_RECOLLECTION_DDL, onEnsured: markSamplesSchemaEnsured },
    readSqlFile("2026_12_self_service_onboarding.sql", "self_service_onboarding_2026_12")
  ];
  const steps = loaded.filter((step): step is SchemaStep => step !== null);
  return { steps, complete: steps.length === loaded.length };
};

/** One round trip for all row clean-ups; falls back to one by one so a single failure cannot block the rest. */
const applyDataStatements = async (steps: readonly SchemaStep[]): Promise<void> => {
  const statements = steps.flatMap((step) => step.statements).filter((sql) => DATA_STATEMENT.test(sql.trim()));
  try {
    await db.query(statements.join(";\n"));
  } catch (err) {
    logger.warn({ err }, "batched data clean-up failed; retrying one statement at a time");
    await applyStatements("data clean-up", statements);
  }
};

/**
 * Bring the database schema up to date on boot. The full DDL chain (hundreds of round trips) runs only
 * when its content differs from what this database last applied successfully.
 */
export const ensureLabOpsSchema = async (): Promise<void> => {
  if (!env.databaseUrl) {
    return;
  }

  const { steps, complete } = loadSchemaSteps();
  const fingerprint = fingerprintOf(steps.flatMap((step) => [step.label, ...step.statements]));

  if (complete && (await isBootStepCurrent(SCHEMA_STEP, fingerprint))) {
    await applyDataStatements(steps);
    for (const step of steps) step.onEnsured?.();
    logger.info("database schema unchanged; structure checks skipped");
  } else {
    let failed = 0;
    for (const step of steps) {
      const stepFailed = await applyStatements(step.label, step.statements);
      failed += stepFailed;
      if (stepFailed === 0) step.onEnsured?.();
      logger.info(`${step.label} schema ensured`);
    }
    if (complete && failed === 0) {
      await markBootStepCurrent(SCHEMA_STEP, fingerprint);
    } else {
      logger.warn({ failed, complete }, "schema not fully applied; it will be checked again next start");
    }
  }

  try {
    await splitSharedParameters();
    await runMethodologyBackfillOnce();
  } catch (err) {
    logger.error({ err }, "catalog parameter decoupling/backfill failed");
  }
};
