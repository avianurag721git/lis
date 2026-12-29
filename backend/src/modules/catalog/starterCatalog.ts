import { randomUUID } from "crypto";
import { db, type DbClient } from "../../database/postgres";
import { applyDefaultMethodologies } from "./methodologyDefaults";
import { installProductionReportCatalog } from "./productionReportCatalog";

type Gender = "ALL" | "MALE" | "FEMALE" | "OTHER";
type StarterRange = { gender: Gender; normalMin: number | null; normalMax: number | null };
type StarterParameter = { name: string; unit: string | null; ranges: StarterRange[] };
type StarterTest = {
  department: string;
  name: string;
  code: string;
  sampleType: string;
  tubeColor: string;
  parameters: StarterParameter[];
};

const all = (min: number | null, max: number | null): StarterRange[] => [{ gender: "ALL", normalMin: min, normalMax: max }];
const bySex = (male: [number | null, number | null], female: [number | null, number | null], other = female): StarterRange[] => [
  { gender: "MALE", normalMin: male[0], normalMax: male[1] },
  { gender: "FEMALE", normalMin: female[0], normalMax: female[1] },
  { gender: "OTHER", normalMin: other[0], normalMax: other[1] }
];

/**
 * Optional starting point a lab may install explicitly. Adult (18–120 y) reference intervals are
 * generic textbook values; every lab must review them against its own analysers and population.
 * Tests are installed WITHOUT prices: the lab sets its own before they can be booked.
 */
export const STARTER_CATALOG: readonly StarterTest[] = [
  {
    department: "Hematology",
    name: "Complete Blood Count (CBC)",
    code: "CBC",
    sampleType: "BLOOD",
    tubeColor: "PURPLE",
    parameters: [
      { name: "Hemoglobin", unit: "g/dL", ranges: bySex([13.5, 17.5], [12.0, 16.0]) },
      { name: "RBC", unit: "million/uL", ranges: bySex([4.5, 5.9], [4.1, 5.1]) },
      { name: "WBC", unit: "/uL", ranges: all(4000, 11000) },
      { name: "Platelet", unit: "/uL", ranges: all(150000, 450000) },
      { name: "Hematocrit (HCT)", unit: "%", ranges: bySex([41, 53], [36, 46]) },
      { name: "MCV", unit: "fL", ranges: all(80, 100) },
      { name: "MCH", unit: "pg", ranges: all(27, 33) },
      { name: "MCHC", unit: "g/dL", ranges: all(32, 36) }
    ]
  },
  {
    department: "Biochemistry",
    name: "Glucose (Fasting)",
    code: "GLU_F",
    sampleType: "BLOOD",
    tubeColor: "GREY",
    parameters: [{ name: "Glucose (Fasting)", unit: "mg/dL", ranges: all(70, 99) }]
  },
  {
    department: "Biochemistry",
    name: "LFT Panel",
    code: "LFT",
    sampleType: "BLOOD",
    tubeColor: "GOLD",
    parameters: [
      { name: "ALT (SGPT)", unit: "U/L", ranges: all(0, 55) },
      { name: "AST (SGOT)", unit: "U/L", ranges: all(0, 40) },
      { name: "ALP", unit: "U/L", ranges: all(44, 147) },
      { name: "Bilirubin Total", unit: "mg/dL", ranges: all(0.3, 1.2) },
      { name: "Albumin", unit: "g/dL", ranges: all(3.5, 5.0) }
    ]
  },
  {
    department: "Biochemistry",
    name: "KFT Panel",
    code: "KFT",
    sampleType: "BLOOD",
    tubeColor: "GOLD",
    parameters: [
      { name: "Urea", unit: "mg/dL", ranges: all(15, 40) },
      { name: "Creatinine", unit: "mg/dL", ranges: bySex([0.7, 1.3], [0.6, 1.1]) }
    ]
  },
  {
    department: "Biochemistry",
    name: "Lipid Profile",
    code: "LIPID",
    sampleType: "BLOOD",
    tubeColor: "GOLD",
    parameters: [
      { name: "Total Cholesterol", unit: "mg/dL", ranges: all(0, 200) },
      { name: "Triglycerides", unit: "mg/dL", ranges: all(0, 150) },
      { name: "HDL", unit: "mg/dL", ranges: bySex([40, null], [50, null], [45, null]) },
      { name: "LDL", unit: "mg/dL", ranges: all(0, 100) }
    ]
  },
  {
    department: "Biochemistry",
    name: "Thyroid Profile",
    code: "THY",
    sampleType: "BLOOD",
    tubeColor: "RED",
    parameters: [{ name: "TSH", unit: "uIU/mL", ranges: all(0.4, 4.0) }]
  },
  {
    department: "Biochemistry",
    name: "Electrolytes",
    code: "EL",
    sampleType: "BLOOD",
    tubeColor: "GREEN",
    parameters: [
      { name: "Sodium (Na)", unit: "mmol/L", ranges: all(135, 145) },
      { name: "Potassium (K)", unit: "mmol/L", ranges: all(3.5, 5.1) },
      { name: "Chloride (Cl)", unit: "mmol/L", ranges: all(98, 107) }
    ]
  }
];

const ADULT_MIN_YEARS = 18;
const ADULT_MAX_YEARS = 120;
const DAYS_PER_YEAR = 365.25;

export type StarterInstallResult = {
  testsCreated: number;
  testsSkipped: number;
  testsUpdated?: number;
  parametersCreated: number;
  parametersUpdated?: number;
};

/** Multi-row INSERT: one round trip per table instead of one per row (the database may be remote). */
const insertRows = async (client: DbClient, sql: string, rows: unknown[][], suffix = ""): Promise<void> => {
  const columns = rows[0]?.length;
  if (!columns) return;
  const tuples = rows.map((_, r) => `(${Array.from({ length: columns }, (_, c) => `$${r * columns + c + 1}`).join(",")})`);
  await client.query(`${sql} VALUES ${tuples.join(",")} ${suffix}`, rows.flat());
};

/**
 * Installs the sample-report catalog. Existing prices, custom ranges and edited methods are kept;
 * missing tests and parameters from the live report formats are added.
 */
export const installStarterCatalog = async (tenantId: string): Promise<StarterInstallResult> =>
  installProductionReportCatalog(tenantId);

/** Legacy textbook starter kept for reference; the live installer uses PRODUCTION_REPORT_CATALOG. */
export const installLegacyStarterCatalog = async (tenantId: string): Promise<StarterInstallResult> =>
  db.transaction(async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('starter_catalog:' || $1))`, [tenantId]);
    const result: StarterInstallResult = { testsCreated: 0, testsSkipped: 0, parametersCreated: 0 };

    const departmentNames = [...new Set(STARTER_CATALOG.map((s) => s.department))];
    await insertRows(
      client,
      `INSERT INTO departments (id, tenant_id, name)`,
      departmentNames.map((name) => [randomUUID(), tenantId, name]),
      `ON CONFLICT (tenant_id, name) DO NOTHING`
    );
    const departmentRows = (
      await client.query(`SELECT id, name FROM departments WHERE tenant_id = $1 AND name = ANY($2::text[])`, [
        tenantId,
        departmentNames
      ])
    ).rows as Array<{ id: string; name: string }>;
    const departmentIdByName = new Map(departmentRows.map((d) => [d.name, String(d.id)]));

    const existing = (
      await client.query(`SELECT department_id::text AS department_id, name, upper(code) AS code FROM tests WHERE tenant_id = $1`, [
        tenantId
      ])
    ).rows as Array<{ department_id: string; name: string; code: string | null }>;

    const tests: unknown[][] = [];
    const parameters: unknown[][] = [];
    const assignments: unknown[][] = [];
    const ranges: unknown[][] = [];
    for (const spec of STARTER_CATALOG) {
      const departmentId = departmentIdByName.get(spec.department)!;
      if (existing.some((t) => t.code === spec.code || (t.department_id === departmentId && t.name === spec.name))) {
        result.testsSkipped += 1;
        continue;
      }
      const testId = randomUUID();
      tests.push([testId, tenantId, departmentId, spec.name, spec.code, 0, spec.sampleType, spec.tubeColor, true]);
      result.testsCreated += 1;
      spec.parameters.forEach((param, idx) => {
        // Each installed test owns its parameters; nothing is shared with tests the lab built itself.
        const parameterId = randomUUID();
        const mins = param.ranges.map((r) => r.normalMin).filter((v): v is number => v != null);
        const maxes = param.ranges.map((r) => r.normalMax).filter((v): v is number => v != null);
        const critLow = mins.length > 0 ? Math.min(...mins) : null;
        const critHigh = maxes.length > 0 ? Math.max(...maxes) : null;
        parameters.push([parameterId, tenantId, param.name, param.unit, "NUMERIC", critLow, critHigh]);
        assignments.push([randomUUID(), tenantId, testId, parameterId, (idx + 1) * 10]);
        result.parametersCreated += 1;
        for (const range of param.ranges) {
          ranges.push([
            randomUUID(),
            tenantId,
            parameterId,
            range.gender,
            ADULT_MIN_YEARS,
            ADULT_MAX_YEARS,
            Math.round(ADULT_MIN_YEARS * DAYS_PER_YEAR),
            Math.round(ADULT_MAX_YEARS * DAYS_PER_YEAR),
            range.normalMin,
            range.normalMax
          ]);
        }
      });
    }

    await insertRows(
      client,
      `INSERT INTO tests (id, tenant_id, department_id, name, code, price_minor, sample_type, tube_color, is_active)`,
      tests
    );
    await insertRows(
      client,
      `INSERT INTO parameters (id, tenant_id, name, unit, value_type, critical_low, critical_high)`,
      parameters
    );
    await insertRows(
      client,
      `INSERT INTO test_parameter_assignments (id, tenant_id, test_id, parameter_id, sort_index)`,
      assignments
    );
    await insertRows(
      client,
      `INSERT INTO parameter_normal_ranges
         (id, tenant_id, parameter_id, gender, age_min, age_max, age_min_days, age_max_days, normal_min, normal_max)`,
      ranges
    );

    if (result.testsCreated > 0) {
      await applyDefaultMethodologies(client, tenantId);
    }
    return result;
  });
