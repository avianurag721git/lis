import { db, DbClient } from "../../database/postgres";
import { logger } from "../../common/logger/logger";

/**
 * Usual method / technique per parameter (keyed by lower-cased parameter name). Only a starting point:
 * defaults are written where a parameter has no methodology yet, and each lab edits its own copy.
 */
export const DEFAULT_METHODOLOGY: Record<string, string> = {
  // Haematology
  hemoglobin: "Photometry (SLS-Hb)",
  rbc: "Electrical impedance",
  "rbc count": "Electrical impedance",
  wbc: "Electrical impedance",
  "wbc total count": "Electrical impedance",
  platelet: "Electrical impedance",
  "platelet count": "Electrical impedance",
  mpv: "Electrical impedance",
  mcv: "Electrical impedance",
  "hematocrit (hct)": "Calculated (RBC x MCV)",
  mch: "Calculated",
  mchc: "Calculated",
  rdw: "Calculated (RBC histogram)",
  neutrophils: "Flow cytometry",
  "neutrophils %": "Flow cytometry",
  lymphocytes: "Flow cytometry",
  "lymphocytes %": "Flow cytometry",
  monocytes: "Flow cytometry",
  "monocytes %": "Flow cytometry",
  eosinophils: "Flow cytometry",
  "eosinophils %": "Flow cytometry",
  basophils: "Flow cytometry",
  "neutrophils absolute": "Calculated",
  "lymphocytes absolute": "Calculated",
  esr: "Westergren",
  // Diabetes
  "glucose (fasting)": "GOD-POD",
  hba1c: "HPLC",
  // Kidney
  urea: "Urease-GLDH (kinetic)",
  "blood urea": "Urease-GLDH (kinetic)",
  creatinine: "Jaffe kinetic",
  "serum creatinine": "Jaffe kinetic",
  "uric acid": "Uricase-POD",
  egfr: "Calculated (CKD-EPI 2021)",
  "sodium (na)": "ISE (indirect)",
  "serum sodium": "ISE (indirect)",
  "potassium (k)": "ISE (indirect)",
  "serum potassium": "ISE (indirect)",
  "chloride (cl)": "ISE (indirect)",
  // Liver
  "bilirubin total": "Diazo (DPD)",
  "bilirubin direct": "Diazo",
  "bilirubin indirect": "Calculated (Total - Direct)",
  "ast (sgot)": "IFCC (without P5P)",
  "sgot (ast)": "IFCC (without P5P)",
  "sgot/ast": "IFCC (without P5P)",
  "alt (sgpt)": "IFCC (without P5P)",
  "sgpt (alt)": "IFCC (without P5P)",
  "sgpt/alt": "IFCC (without P5P)",
  "alkaline phosphatase": "IFCC (AMP buffer)",
  alp: "IFCC (AMP buffer)",
  "total protein": "Biuret",
  albumin: "Bromocresol green (BCG)",
  globulin: "Calculated (Total protein - Albumin)",
  "a/g ratio": "Calculated",
  // Lipids
  "total cholesterol": "CHOD-PAP",
  triglycerides: "GPO-PAP",
  hdl: "Direct enzymatic",
  "hdl cholesterol": "Direct enzymatic",
  ldl: "Calculated (Friedewald)",
  vldl: "Calculated (Triglycerides / 5)",
  // Thyroid
  t3: "CLIA",
  t4: "CLIA",
  tsh: "CLIA"
};

/**
 * Fills methodology only where it is NULL: name-based defaults first, then "Calculated" for formula
 * parameters. Scoped to one tenant when `tenantId` is given.
 */
export const applyDefaultMethodologies = async (q: DbClient, tenantId: string | null): Promise<number> => {
  const entries = Object.entries(DEFAULT_METHODOLOGY);
  const names = entries.map(([name]) => name);
  const methods = entries.map(([, method]) => method);
  const byName = await q.query(
    `UPDATE parameters p SET methodology = d.method, updated_at = NOW()
     FROM UNNEST($1::text[], $2::text[]) AS d(name, method)
     WHERE p.methodology IS NULL AND LOWER(TRIM(p.name)) = d.name
       AND ($3::text IS NULL OR p.tenant_id = $3)`,
    [names, methods, tenantId]
  );
  const calculated = await q.query(
    `UPDATE parameters SET methodology = 'Calculated', updated_at = NOW()
     WHERE methodology IS NULL
       AND (input_type = 'FORMULA' OR NULLIF(TRIM(formula), '') IS NOT NULL)
       AND ($1::text IS NULL OR tenant_id = $1)`,
    [tenantId]
  );
  return (byName.rowCount ?? 0) + (calculated.rowCount ?? 0);
};

/**
 * Runs the all-tenant methodology backfill exactly once per database (tracked in `catalog_backfills`),
 * so a lab that later clears a methodology is not overwritten on the next boot.
 */
export const runMethodologyBackfillOnce = async (): Promise<void> => {
  await db.query(
    `CREATE TABLE IF NOT EXISTS catalog_backfills (
       name TEXT PRIMARY KEY,
       applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
     )`
  );
  await db.transaction(async (client) => {
    const claimed = await client.query(
      `INSERT INTO catalog_backfills (name) VALUES ('methodology_defaults_v1') ON CONFLICT (name) DO NOTHING`
    );
    if ((claimed.rowCount ?? 0) === 0) return;
    const updated = await applyDefaultMethodologies(client, null);
    logger.info({ updated }, "default parameter methodologies applied");
  });
};
