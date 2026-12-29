import { randomUUID } from "crypto";
import { db } from "../../database/postgres";
import { env } from "../../config/env";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { coerceIsoDate, formatAgeRecord } from "../../common/age/patientAge";
import {
  FormulaContext,
  aliasFromParameterName,
  evaluateFormula,
  topologicalSortParameters
} from "./formula.engine";
import {
  BatchVerifyInput,
  DeltaCheck,
  LabResultEntryDto,
  LabResultStatus,
  PathologistProfile,
  PendingLabResultRow,
  RerunInput,
  SaveDraftInput
} from "./labResult.types";

const ensurePg = (): void => {
  if (!env.databaseUrl) {
    throw new AppError("Database not configured", HTTP_STATUS.INTERNAL_SERVER_ERROR, "DB_NOT_CONFIGURED");
  }
};

const formatRange = (min: number | null, max: number | null, hasUnknownAge = false): string => {
  if (min == null && max == null) return hasUnknownAge ? "No reference range" : "—";
  if (min != null && max == null) return `>= ${min}`;
  if (min == null && max != null) return `<= ${max}`;
  return `${min} - ${max}`;
};

const displayReferenceRange = (
  referenceText: string | null | undefined,
  min: number | null,
  max: number | null,
  hasUnknownAge = false
): string => {
  const custom = referenceText?.trim();
  return custom ? custom : formatRange(min, max, hasUnknownAge);
};

const ageMatchesDays = (ageDays: number, ageMinDays: number | null, ageMaxDays: number | null): boolean => {
  if (ageMinDays != null && ageDays < ageMinDays) return false;
  if (ageMaxDays != null && ageDays >= ageMaxDays) return false;
  return true;
};

type RangeRule = {
  parameterId: string;
  gender: string;
  ageMinDays: number | null;
  ageMaxDays: number | null;
  normalMin: number | null;
  normalMax: number | null;
};

const chooseBestRule = (
  rules: RangeRule[],
  gender: string | null,
  ageDays: number | null
): RangeRule | null => {
  // H8: Unknown age must not default to 30; return no reference range.
  if (ageDays == null || !Number.isFinite(ageDays)) return null;
  const matching = rules.filter((r) => {
    const genderOk = r.gender === "ALL" || (gender != null && r.gender === gender);
    if (!genderOk) return false;
    return ageMatchesDays(ageDays, r.ageMinDays, r.ageMaxDays);
  });
  if (matching.length === 0) return null;
  return (
    matching.sort((a, b) => {
      const ga = gender != null && a.gender === gender ? 0 : 1;
      const gb = gender != null && b.gender === gender ? 0 : 1;
      const wa = a.ageMinDays != null && a.ageMaxDays != null ? a.ageMaxDays - a.ageMinDays : 999_999;
      const wb = b.ageMinDays != null && b.ageMaxDays != null ? b.ageMaxDays - b.ageMinDays : 999_999;
      return ga * 10_000_000 + wa - (gb * 10_000_000 + wb);
    })[0] ?? null
  );
};

const assertSampleReceivedForResult = async (tenantId: string, orderId: string, testId: string): Promise<void> => {
  const linked = await db.query(
    `SELECT s.status
     FROM sample_tests st
     JOIN samples s ON s.id = st.sample_id AND s.tenant_id = st.tenant_id
     WHERE st.tenant_id = $1 AND s.order_id = $2 AND st.test_id = $3
     LIMIT 1`,
    [tenantId, orderId, testId]
  );
  if (linked.rows[0]) {
    if (linked.rows[0].status !== "RECEIVED_IN_LAB") {
      throw new AppError(
        "Results can be entered only after the specimen is received in the laboratory",
        HTTP_STATUS.CONFLICT,
        "SAMPLE_NOT_RECEIVED"
      );
    }
    return;
  }
  const fallback = await db.query(
    `SELECT 1 FROM samples
     WHERE tenant_id = $1 AND order_id = $2 AND status = 'RECEIVED_IN_LAB'
     LIMIT 1`,
    [tenantId, orderId]
  );
  if (!fallback.rows[0]) {
    throw new AppError(
      "Results can be entered only after the specimen is received in the laboratory",
      HTTP_STATUS.CONFLICT,
      "SAMPLE_NOT_RECEIVED"
    );
  }
};

// C1 + H10: Expand both TEST and PACKAGE order items (deduped) and respect sample_tests tube linkage when present.
const ensurePendingLabResults = async (tenantId: string, orderId?: string): Promise<void> => {
  const params: unknown[] = [tenantId];
  let orderFilter = "";
  if (orderId) {
    params.push(orderId);
    orderFilter = " AND o.id = $2";
  }
  const rows = await db.query(
    `WITH expanded_tests AS (
       SELECT oi.order_id, oi.test_id
       FROM order_items oi
       WHERE oi.tenant_id = $1 AND oi.item_type = 'TEST' AND oi.test_id IS NOT NULL
       UNION
       SELECT oi.order_id, tpi.test_id
       FROM order_items oi
       JOIN test_package_items tpi
         ON tpi.package_id = oi.package_id AND tpi.tenant_id = oi.tenant_id
       WHERE oi.tenant_id = $1 AND oi.item_type = 'PACKAGE' AND oi.package_id IS NOT NULL
     )
     SELECT DISTINCT o.id AS order_id, o.patient_id, et.test_id, t.department_id
     FROM order_bookings o
     JOIN expanded_tests et ON et.order_id = o.id
     JOIN tests t ON t.id = et.test_id AND t.tenant_id = o.tenant_id
     WHERE o.tenant_id = $1${orderFilter}
       AND (
         (
           EXISTS (
             SELECT 1 FROM sample_tests st
             JOIN samples s ON s.id = st.sample_id AND s.tenant_id = st.tenant_id
             WHERE st.tenant_id = o.tenant_id AND s.order_id = o.id
           )
           AND EXISTS (
             SELECT 1 FROM sample_tests st
             JOIN samples s ON s.id = st.sample_id AND s.tenant_id = st.tenant_id
             WHERE st.tenant_id = o.tenant_id
               AND s.order_id = o.id
               AND st.test_id = et.test_id
               AND s.status = 'RECEIVED_IN_LAB'
           )
         )
         OR (
           NOT EXISTS (
             SELECT 1 FROM sample_tests st
             JOIN samples s ON s.id = st.sample_id AND s.tenant_id = st.tenant_id
             WHERE st.tenant_id = o.tenant_id AND s.order_id = o.id
           )
           AND EXISTS (
             SELECT 1 FROM samples s
             WHERE s.tenant_id = o.tenant_id
               AND s.order_id = o.id
               AND s.status = 'RECEIVED_IN_LAB'
           )
         )
       )
       AND NOT EXISTS (
         SELECT 1 FROM lab_results lr
         WHERE lr.tenant_id = o.tenant_id AND lr.order_id = o.id AND lr.test_id = et.test_id
       )`,
    params
  );

  for (const row of rows.rows) {
    await db.query(
      `INSERT INTO lab_results (id, tenant_id, order_id, patient_id, test_id, department_id, status)
       VALUES ($1,$2,$3,$4,$5,$6,'PENDING')
       ON CONFLICT (tenant_id, order_id, test_id) DO NOTHING`,
      [randomUUID(), tenantId, row.order_id, row.patient_id, row.test_id, row.department_id]
    );
  }
};

const loadHistoricalValues = async (
  tenantId: string,
  patientId: string,
  parameterId: string,
  excludeLabResultId: string
): Promise<number[]> => {
  const result = await db.query(
    `SELECT e.value_numeric
     FROM lab_result_entries e
     JOIN lab_results lr ON lr.id = e.lab_result_id
     WHERE e.tenant_id = $1
       AND lr.patient_id = $2
       AND e.parameter_id = $3
       AND e.value_numeric IS NOT NULL
       AND lr.id <> $4
       AND lr.status IN ('TECHNICIAN_APPROVED', 'PATHOLOGIST_APPROVED', 'PATHOLOGIST_VERIFIED')
     ORDER BY e.updated_at DESC
     LIMIT 3`,
    [tenantId, patientId, parameterId, excludeLabResultId]
  );
  return result.rows.map((r: { value_numeric: string | number }) => Number(r.value_numeric));
};

const computeDelta = (current: number, history: number[]): DeltaCheck | null => {
  if (history.length === 0) return null;
  const previousValue = history[0]!;
  if (previousValue === 0) return null;
  const changePercentage = ((current - previousValue) / Math.abs(previousValue)) * 100;
  if (Math.abs(changePercentage) <= 20) return null;
  return {
    previousValue,
    changePercentage: Math.round(changePercentage * 100) / 100,
    flag: "HIGH_VARIANCE"
  };
};

const enrichAndPersistEntries = async (input: {
  tenantId: string;
  userId: string;
  labResultId: string;
  patientId: string;
  patientGender: string | null;
  patientAgeYears: number | null;
  patientAgeDays: number | null;
  entries: SaveDraftInput["entries"];
  status: LabResultStatus;
  technicianNote?: string | null;
}): Promise<LabResultEntryDto[]> => {
  // Load all parameters for this lab result's test (H11: tenant-scoped join)
  const testParams = await db.query(
    `SELECT p.id, p.name, p.unit, p.input_type, p.dropdown_options, p.methodology, p.reference_text,
            p.formula, COALESCE(NULLIF(p.formula_alias, ''), '') AS formula_alias,
            p.critical_low, p.critical_high
     FROM lab_results lr
     JOIN test_parameter_assignments a ON a.test_id = lr.test_id AND a.tenant_id = lr.tenant_id
     JOIN parameters p ON p.id = a.parameter_id AND p.tenant_id = a.tenant_id
     WHERE lr.tenant_id = $1 AND lr.id = $2
     ORDER BY a.sort_index ASC, p.name ASC`,
    [input.tenantId, input.labResultId]
  );

  const parameterMeta = testParams.rows.map((r: any) => ({
    id: r.id as string,
    name: r.name as string,
    unit: (r.unit as string | null) ?? null,
    inputType: ((r.input_type as string) || "NUMERIC") as LabResultEntryDto["inputType"],
    dropdownOptions: Array.isArray(r.dropdown_options) ? (r.dropdown_options as string[]) : [],
    methodology: (r.methodology as string | null) ?? null,
    referenceText: (r.reference_text as string | null) ?? null,
    formula: (r.formula as string | null) ?? null,
    formulaAlias: (r.formula_alias as string) || aliasFromParameterName(r.name as string),
    criticalLow: r.critical_low == null ? null : Number(r.critical_low),
    criticalHigh: r.critical_high == null ? null : Number(r.critical_high)
  }));

  const metaById = new Map(parameterMeta.map((p) => [p.id, p]));
  const valueByParamId = new Map<string, number | null>();
  const textByParamId = new Map<string, string | null>();
  const ackByParamId = new Map<string, string | null>();

  for (const e of input.entries) {
    const meta = metaById.get(e.parameterId);
    // H1: For formula parameters, always ignore client-sent values
    if (meta?.formula) {
      valueByParamId.set(e.parameterId, null);
    } else {
      valueByParamId.set(e.parameterId, e.value ?? null);
    }
    const textVal = e.valueText ?? null;
    // H9: Validate dropdown values against configured options server-side
    if (
      meta?.inputType === "DROPDOWN" &&
      textVal != null &&
      textVal.trim() !== "" &&
      meta.dropdownOptions.length > 0 &&
      !meta.dropdownOptions.includes(textVal)
    ) {
      throw new AppError(
        `Invalid option '${textVal}' for parameter '${meta.name}'. Allowed: ${meta.dropdownOptions.join(", ")}`,
        HTTP_STATUS.BAD_REQUEST,
        "INVALID_DROPDOWN_OPTION"
      );
    }
    textByParamId.set(e.parameterId, textVal);
    ackByParamId.set(e.parameterId, e.criticalAckNote ?? null);
  }

  // C2: Include patient AGE and SEX in formula context
  const sexCode =
    input.patientGender === "MALE" ? "M" : input.patientGender === "FEMALE" ? "F" : null;
  const aliasValues: FormulaContext = {
    AGE: input.patientAgeYears ?? null,
    SEX: sexCode
  };
  for (const p of parameterMeta) {
    if (p.formula) continue;
    const v = valueByParamId.get(p.id);
    if (v != null && Number.isFinite(v)) {
      aliasValues[p.formulaAlias] = v;
    }
  }

  // H6: Evaluate formulas in topological dependency order; H1: always set computed or null
  const { sorted: evalOrder } = topologicalSortParameters(parameterMeta);
  for (const p of evalOrder) {
    if (!p.formula) continue;
    const calculated = evaluateFormula(p.formula, aliasValues);
    const rounded = calculated != null ? Math.round(calculated * 1000) / 1000 : null;
    valueByParamId.set(p.id, rounded);
    aliasValues[p.formulaAlias] = rounded;
  }

  const rangesResult = await db.query(
    `SELECT parameter_id, gender,
            COALESCE(age_min_days, CASE WHEN age_min IS NOT NULL THEN ROUND(age_min * 365.25)::INT ELSE NULL END) AS age_min_days,
            COALESCE(age_max_days, CASE WHEN age_max IS NOT NULL THEN ROUND(age_max * 365.25)::INT ELSE NULL END) AS age_max_days,
            normal_min, normal_max
     FROM parameter_normal_ranges
     WHERE tenant_id = $1 AND parameter_id = ANY($2::uuid[])`,
    [input.tenantId, parameterMeta.map((p) => p.id)]
  );
  const allRules: RangeRule[] = rangesResult.rows.map((r: any) => ({
    parameterId: r.parameter_id,
    gender: r.gender,
    ageMinDays: r.age_min_days == null ? null : Number(r.age_min_days),
    ageMaxDays: r.age_max_days == null ? null : Number(r.age_max_days),
    normalMin: r.normal_min == null ? null : Number(r.normal_min),
    normalMax: r.normal_max == null ? null : Number(r.normal_max)
  }));

  const hasUnknownAge = input.patientAgeDays == null;
  const out: LabResultEntryDto[] = [];

  for (const p of parameterMeta) {
    const numeric = valueByParamId.get(p.id) ?? null;
    const best = chooseBestRule(
      allRules.filter((r) => r.parameterId === p.id),
      input.patientGender,
      input.patientAgeDays
    );
    const referenceMin = best?.normalMin ?? null;
    const referenceMax = best?.normalMax ?? null;
    const referenceRange = displayReferenceRange(p.referenceText, referenceMin, referenceMax, hasUnknownAge);

    let isAbnormal = false;
    let flag: "H" | "L" | "CRITICAL" | null = null;
    if (numeric != null) {
      if (referenceMin != null && numeric < referenceMin) {
        isAbnormal = true;
        flag = "L";
      }
      if (referenceMax != null && numeric > referenceMax) {
        isAbnormal = true;
        flag = "H";
      }
    }

    // Critical flags: use configured criticalLow/criticalHigh, falling back to reference low/high limits.
    // Anything strictly below low is CRITICAL LOW; anything strictly above high is CRITICAL HIGH.
    const effectiveCritLow = p.criticalLow ?? referenceMin;
    const effectiveCritHigh = p.criticalHigh ?? referenceMax;
    let isCritical = false;
    let criticalDirection: "LOW" | "HIGH" | null = null;
    if (numeric != null) {
      if (effectiveCritLow != null && numeric < effectiveCritLow) {
        isCritical = true;
        isAbnormal = true;
        flag = "CRITICAL";
        criticalDirection = "LOW";
      }
      if (effectiveCritHigh != null && numeric > effectiveCritHigh) {
        isCritical = true;
        isAbnormal = true;
        flag = "CRITICAL";
        criticalDirection = "HIGH";
      }
    }

    const history =
      numeric != null ? await loadHistoricalValues(input.tenantId, input.patientId, p.id, input.labResultId) : [];
    const deltaCheck = numeric != null ? computeDelta(numeric, history) : null;

    const entryId = randomUUID();
    const existing = await db.query(
      `SELECT id, value_numeric, is_critical, critical_ack_note
       FROM lab_result_entries
       WHERE tenant_id = $1 AND lab_result_id = $2 AND parameter_id = $3
       LIMIT 1`,
      [input.tenantId, input.labResultId, p.id]
    );
    const prevRow = existing.rows[0] as
      | { id: string; value_numeric: string | number | null; is_critical: boolean; critical_ack_note: string | null }
      | undefined;
    const id = prevRow?.id ?? entryId;
    const prevValue = prevRow?.value_numeric == null ? null : Number(prevRow.value_numeric);
    const valueChanged = prevValue !== numeric;

    // M5: Clear old critical_ack_note when value changes unless a new note is supplied
    const submittedAck = ackByParamId.get(p.id) ?? null;
    const effectiveAck = valueChanged ? submittedAck : (submittedAck ?? prevRow?.critical_ack_note ?? null);

    await db.query(
      `INSERT INTO lab_result_entries
       (id, tenant_id, lab_result_id, parameter_id, value_numeric, value_text, is_calculated,
        is_abnormal, is_critical, critical_direction, flag, reference_min, reference_max,
        delta_previous_value, delta_change_percentage, delta_flag, critical_ack_note,
        snapshot_parameter_name, snapshot_unit, snapshot_methodology, snapshot_formula_alias,
        snapshot_critical_low, snapshot_critical_high, snapshot_reference_range)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
       ON CONFLICT (tenant_id, lab_result_id, parameter_id) DO UPDATE SET
         value_numeric = EXCLUDED.value_numeric,
         value_text = EXCLUDED.value_text,
         is_calculated = EXCLUDED.is_calculated,
         is_abnormal = EXCLUDED.is_abnormal,
         is_critical = EXCLUDED.is_critical,
         critical_direction = EXCLUDED.critical_direction,
         flag = EXCLUDED.flag,
         reference_min = EXCLUDED.reference_min,
         reference_max = EXCLUDED.reference_max,
         delta_previous_value = EXCLUDED.delta_previous_value,
         delta_change_percentage = EXCLUDED.delta_change_percentage,
         delta_flag = EXCLUDED.delta_flag,
         critical_ack_note = EXCLUDED.critical_ack_note,
         snapshot_parameter_name = EXCLUDED.snapshot_parameter_name,
         snapshot_unit = EXCLUDED.snapshot_unit,
         snapshot_methodology = EXCLUDED.snapshot_methodology,
         snapshot_formula_alias = EXCLUDED.snapshot_formula_alias,
         snapshot_critical_low = EXCLUDED.snapshot_critical_low,
         snapshot_critical_high = EXCLUDED.snapshot_critical_high,
         snapshot_reference_range = EXCLUDED.snapshot_reference_range,
         updated_at = NOW()`,
      [
        id,
        input.tenantId,
        input.labResultId,
        p.id,
        numeric,
        textByParamId.get(p.id) ?? null,
        Boolean(p.formula),
        isAbnormal,
        isCritical,
        criticalDirection,
        flag,
        referenceMin,
        referenceMax,
        deltaCheck?.previousValue ?? null,
        deltaCheck?.changePercentage ?? null,
        deltaCheck?.flag ?? null,
        effectiveAck,
        p.name,
        p.unit,
        p.methodology,
        p.formulaAlias,
        p.criticalLow,
        p.criticalHigh,
        referenceRange
      ]
    );

    // M5: Dedupe panic alerts — only insert when newly critical or critical value changed
    if (isCritical && numeric != null && (!prevRow?.is_critical || valueChanged)) {
      await db.query(
        `INSERT INTO panic_alerts (id, tenant_id, lab_result_id, parameter_id, value_numeric, message, created_by_user_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          randomUUID(),
          input.tenantId,
          input.labResultId,
          p.id,
          numeric,
          `PANIC (${criticalDirection ?? "CRITICAL"}): ${p.name} = ${numeric}`,
          input.userId
        ]
      );
    }

    out.push({
      id,
      parameterId: p.id,
      parameterName: p.name,
      unit: p.unit,
      inputType: p.inputType,
      dropdownOptions: p.dropdownOptions,
      formulaAlias: p.formulaAlias,
      formula: p.formula,
      methodology: p.methodology,
      value: numeric,
      valueText: textByParamId.get(p.id) ?? null,
      isCalculated: Boolean(p.formula),
      isAbnormal,
      isCritical,
      criticalDirection,
      flag,
      referenceMin,
      referenceMax,
      referenceRange,
      criticalLow: p.criticalLow,
      criticalHigh: p.criticalHigh,
      deltaCheck,
      criticalAckNote: effectiveAck
    });
  }

  await db.query(
    `UPDATE lab_results
     SET status = $3, technician_note = COALESCE($4, technician_note), updated_at = NOW()
     WHERE tenant_id = $1 AND id = $2`,
    [input.tenantId, input.labResultId, input.status, input.technicianNote ?? null]
  );

  return out;
};

const mapPendingRow = async (tenantId: string, row: any): Promise<PendingLabResultRow> => {
  const isVerified = row.status === "PATHOLOGIST_VERIFIED";
  const entriesResult = await db.query(
    `SELECT
       e.id AS entry_id,
       p.id AS parameter_id,
       p.name AS parameter_name,
       p.unit,
       p.input_type,
       p.dropdown_options,
       p.formula,
       COALESCE(NULLIF(p.formula_alias, ''), '') AS formula_alias,
       p.critical_low,
       p.critical_high,
       p.methodology,
       p.reference_text,
       e.value_numeric,
       e.value_text,
       e.is_calculated,
       e.is_abnormal,
       e.is_critical,
       e.critical_direction,
       e.flag,
       e.reference_min,
       e.reference_max,
       e.delta_previous_value,
       e.delta_change_percentage,
       e.delta_flag,
       e.critical_ack_note,
       e.snapshot_parameter_name,
       e.snapshot_unit,
       e.snapshot_methodology,
       e.snapshot_formula_alias,
       e.snapshot_critical_low,
       e.snapshot_critical_high,
       e.snapshot_reference_range
     FROM lab_results lr
     JOIN test_parameter_assignments a ON a.test_id = lr.test_id AND a.tenant_id = lr.tenant_id
     JOIN parameters p ON p.id = a.parameter_id AND p.tenant_id = a.tenant_id
     LEFT JOIN lab_result_entries e ON e.lab_result_id = lr.id AND e.parameter_id = p.id AND e.tenant_id = lr.tenant_id
     WHERE lr.tenant_id = $1 AND lr.id = $2
     ORDER BY a.sort_index ASC, p.name ASC`,
    [tenantId, row.id]
  );

  const paramIds = entriesResult.rows.map((e: any) => e.parameter_id as string);
  const rangesResult =
    !isVerified && paramIds.length > 0
      ? await db.query(
          `SELECT parameter_id, gender,
                  COALESCE(age_min_days, CASE WHEN age_min IS NOT NULL THEN ROUND(age_min * 365.25)::INT ELSE NULL END) AS age_min_days,
                  COALESCE(age_max_days, CASE WHEN age_max IS NOT NULL THEN ROUND(age_max * 365.25)::INT ELSE NULL END) AS age_max_days,
                  normal_min, normal_max
           FROM parameter_normal_ranges
           WHERE tenant_id = $1 AND parameter_id = ANY($2::uuid[])`,
          [tenantId, paramIds]
        )
      : { rows: [] as any[] };
  const allRules: RangeRule[] = rangesResult.rows.map((r: any) => ({
    parameterId: r.parameter_id,
    gender: r.gender,
    ageMinDays: r.age_min_days == null ? null : Number(r.age_min_days),
    ageMaxDays: r.age_max_days == null ? null : Number(r.age_max_days),
    normalMin: r.normal_min == null ? null : Number(r.normal_min),
    normalMax: r.normal_max == null ? null : Number(r.normal_max)
  }));
  const patientGender = row.patient_gender as "MALE" | "FEMALE" | "OTHER" | null;
  const patientAgeDays = row.patient_age_days != null ? Number(row.patient_age_days) : null;
  const hasUnknownAge = patientAgeDays == null;

  const entries: LabResultEntryDto[] = entriesResult.rows.map((e: any) => {
    // H5: Verified reports render strictly from snapshot columns (fallback to live only for pre-migration rows)
    const paramName = isVerified
      ? ((e.snapshot_parameter_name as string | null) ?? (e.parameter_name as string))
      : (e.parameter_name as string);
    const unit = isVerified
      ? (e.snapshot_parameter_name != null ? (e.snapshot_unit as string | null) : (e.unit as string | null))
      : (e.unit as string | null);
    const methodology = isVerified
      ? (e.snapshot_parameter_name != null
          ? (e.snapshot_methodology as string | null)
          : ((e.methodology as string | null) ?? null))
      : ((e.methodology as string | null) ?? null);
    const alias = isVerified
      ? ((e.snapshot_formula_alias as string | null) ?? ((e.formula_alias as string) || aliasFromParameterName(paramName)))
      : ((e.formula_alias as string) || aliasFromParameterName(paramName));
    const criticalLow = isVerified && e.snapshot_parameter_name != null
      ? (e.snapshot_critical_low == null ? null : Number(e.snapshot_critical_low))
      : (e.critical_low == null ? null : Number(e.critical_low));
    const criticalHigh = isVerified && e.snapshot_parameter_name != null
      ? (e.snapshot_critical_high == null ? null : Number(e.snapshot_critical_high))
      : (e.critical_high == null ? null : Number(e.critical_high));

    let referenceMin = e.reference_min == null ? null : Number(e.reference_min);
    let referenceMax = e.reference_max == null ? null : Number(e.reference_max);
    if (!isVerified && referenceMin == null && referenceMax == null) {
      const best = chooseBestRule(
        allRules.filter((r) => r.parameterId === e.parameter_id),
        patientGender,
        patientAgeDays
      );
      referenceMin = best?.normalMin ?? null;
      referenceMax = best?.normalMax ?? null;
    }
    const referenceRange =
      isVerified && e.snapshot_reference_range != null
        ? (e.snapshot_reference_range as string)
        : displayReferenceRange(e.reference_text as string | null, referenceMin, referenceMax, hasUnknownAge);

    const deltaCheck: DeltaCheck | null =
      e.delta_flag === "HIGH_VARIANCE" && e.delta_previous_value != null
        ? {
            previousValue: Number(e.delta_previous_value),
            changePercentage: Number(e.delta_change_percentage),
            flag: "HIGH_VARIANCE"
          }
        : null;
    return {
      id: (e.entry_id as string | null) ?? `draft:${row.id}:${e.parameter_id}`,
      parameterId: e.parameter_id,
      parameterName: paramName,
      unit,
      inputType: ((e.input_type as string) || "NUMERIC") as LabResultEntryDto["inputType"],
      dropdownOptions: Array.isArray(e.dropdown_options) ? (e.dropdown_options as string[]) : [],
      formulaAlias: alias,
      formula: e.formula,
      methodology,
      value: e.value_numeric == null ? null : Number(e.value_numeric),
      valueText: e.value_text,
      isCalculated: Boolean(e.is_calculated ?? e.formula),
      isAbnormal: Boolean(e.is_abnormal),
      isCritical: Boolean(e.is_critical),
      criticalDirection: (e.critical_direction as "LOW" | "HIGH" | null) ?? null,
      flag: (e.flag as "H" | "L" | "CRITICAL" | null) ?? null,
      referenceMin,
      referenceMax,
      referenceRange,
      criticalLow,
      criticalHigh,
      deltaCheck,
      criticalAckNote: e.critical_ack_note
    };
  });

  const sampleStatus = row.sample_status as string | null;
  const sampleQuality =
    row.sample_rejection_reason
      ? String(row.sample_rejection_reason)
      : sampleStatus === "RECEIVED_IN_LAB" || sampleStatus === "COLLECTED" || sampleStatus === "IN_TRANSIT"
        ? "Adequate"
        : sampleStatus === "REJECTED"
          ? "Inadequate"
          : null;

  return {
    labResultId: row.id,
    orderId: row.order_id,
    orderNumber: row.order_number,
    patientId: row.patient_id,
    patientName: row.patient_name,
    patientUhid: row.patient_uhid,
    patientPhone: row.patient_phone ?? null,
    patientGender: row.patient_gender,
    patientAgeYears: row.patient_age_years != null ? Number(row.patient_age_years) : null,
    patientAgeCompact: formatAgeRecord(
      {
        dateOfBirth: coerceIsoDate(row.patient_dob as Date | string | null | undefined),
        ageDays: row.patient_age_days != null ? Number(row.patient_age_days) : null
      },
      { compact: true }
    ),
    patientDob: coerceIsoDate(row.patient_dob as Date | string | null | undefined),
    testId: row.test_id,
    testName: row.test_name,
    testInterpretation: (row.test_interpretation as string | null) ?? null,
    testSampleType: row.test_sample_type ?? null,
    departmentId: row.department_id,
    departmentName: row.department_name,
    status: row.status,
    technicianNote: row.technician_note,
    referredDoctor: row.referral_doctor_name ?? row.referred_doctor ?? null,
    sampleCollectedAt: row.sample_collected_at ? new Date(row.sample_collected_at).toISOString() : null,
    sampleReceivedAt: row.sample_received_at ? new Date(row.sample_received_at).toISOString() : null,
    sampleType: row.sample_type ?? row.test_sample_type ?? null,
    sampleQuality,
    verifiedAt: row.verified_at ? new Date(row.verified_at).toISOString() : null,
    pathologistName: row.pathologist_name ?? null,
    pathologistLicense: row.pathologist_license ?? null,
    pathologistSignatureUrl: row.pathologist_signature_url ?? null,
    pathologistUserId: row.pathologist_user_id ?? null,
    approvedByUserId: row.approved_by_user_id ?? null,
    entries
  };
};

/** Completed years: calendar `age()` for a DOB, otherwise the entered age (see `yearsFromAgeDays`). */
export const PATIENT_AGE_YEARS_SQL = `CASE
                WHEN p.date_of_birth IS NOT NULL THEN EXTRACT(YEAR FROM age(CURRENT_DATE, p.date_of_birth))::int
                WHEN p.age_days IS NOT NULL THEN FLOOR((p.age_days + 0.5) / 365.25)::int
                ELSE p.age_years
              END`;

/** Range-matching age in days; mirrors `normalizedAgeDaysFromDob` in common/age/patientAge.ts. */
export const PATIENT_AGE_DAYS_SQL = `CASE
                WHEN p.date_of_birth IS NOT NULL THEN
                  ROUND(EXTRACT(YEAR FROM age(CURRENT_DATE, p.date_of_birth)) * 365.25)::int
                  + LEAST(GREATEST(CURRENT_DATE - (p.date_of_birth
                      + make_interval(years => EXTRACT(YEAR FROM age(CURRENT_DATE, p.date_of_birth))::int))::date, 0), 364)
                WHEN p.age_days IS NOT NULL THEN p.age_days
                WHEN p.age_years IS NOT NULL THEN ROUND(p.age_years * 365.25)::int
                ELSE NULL
              END`;

const pendingSelectSql = `SELECT lr.*, o.order_number,
              p.name AS patient_name, COALESCE(p.uhid, p.patient_code) AS patient_uhid, p.phone AS patient_phone,
              p.gender AS patient_gender, p.date_of_birth AS patient_dob,
              ${PATIENT_AGE_YEARS_SQL} AS patient_age_years,
              ${PATIENT_AGE_DAYS_SQL} AS patient_age_days,
              t.name AS test_name, t.interpretation AS test_interpretation, t.sample_type AS test_sample_type, d.name AS department_name,
              rd.name AS referral_doctor_name, o.referred_doctor,
              (SELECT MIN(s.collected_at) FROM samples s WHERE s.order_id = o.id AND s.tenant_id = o.tenant_id) AS sample_collected_at,
              (SELECT MIN(s.received_at) FROM samples s WHERE s.order_id = o.id AND s.tenant_id = o.tenant_id) AS sample_received_at,
              (SELECT s.sample_type FROM samples s WHERE s.order_id = o.id AND s.tenant_id = o.tenant_id ORDER BY s.collected_at NULLS LAST LIMIT 1) AS sample_type,
              (SELECT s.status FROM samples s WHERE s.order_id = o.id AND s.tenant_id = o.tenant_id ORDER BY s.collected_at NULLS LAST LIMIT 1) AS sample_status,
              (SELECT s.rejection_reason FROM samples s WHERE s.order_id = o.id AND s.tenant_id = o.tenant_id ORDER BY s.collected_at NULLS LAST LIMIT 1) AS sample_rejection_reason`;

const pendingFromSql = `FROM lab_results lr
       JOIN order_bookings o ON o.id = lr.order_id
       JOIN patients p ON p.id = lr.patient_id
       JOIN tests t ON t.id = lr.test_id AND t.tenant_id = lr.tenant_id
       JOIN departments d ON d.id = lr.department_id AND d.tenant_id = lr.tenant_id
       LEFT JOIN referral_doctors rd ON rd.id = o.referral_doctor_id AND rd.tenant_id = o.tenant_id`;

export const labResultService = {
  async listPending(
    tenantId: string,
    filters: { department?: string; orderId?: string }
  ): Promise<PendingLabResultRow[]> {
    ensurePg();
    await ensurePendingLabResults(tenantId);

    const params: unknown[] = [tenantId];
    let where = `lr.tenant_id = $1 AND lr.status IN ('PENDING', 'PROCESSING', 'DRAFT')`;
    if (filters.orderId) {
      params.push(filters.orderId);
      where += ` AND lr.order_id = $${params.length}`;
    }
    if (filters.department) {
      params.push(filters.department);
      where += ` AND (d.name ILIKE $${params.length} OR d.id::text = $${params.length})`;
    }

    const result = await db.query(
      `${pendingSelectSql}
       ${pendingFromSql}
       WHERE ${where}
       ORDER BY lr.updated_at DESC
       LIMIT 100`,
      params
    );

    const out: PendingLabResultRow[] = [];
    for (const row of result.rows) {
      out.push(await mapPendingRow(tenantId, row));
    }
    return out;
  },

  async saveDraft(tenantId: string, userId: string, input: SaveDraftInput): Promise<PendingLabResultRow> {
    ensurePg();
    const lr = await db.query(
      `SELECT lr.*, p.gender AS patient_gender,
              ${PATIENT_AGE_YEARS_SQL} AS patient_age_years,
              ${PATIENT_AGE_DAYS_SQL} AS patient_age_days
       FROM lab_results lr
       JOIN patients p ON p.id = lr.patient_id
       WHERE lr.tenant_id = $1 AND lr.id = $2 LIMIT 1`,
      [tenantId, input.labResultId]
    );
    const row = lr.rows[0];
    if (!row) {
      throw new AppError("Lab result not found", HTTP_STATUS.NOT_FOUND, "LAB_RESULT_NOT_FOUND");
    }
    if (row.status === "TECHNICIAN_APPROVED" || row.status === "PATHOLOGIST_APPROVED" || row.status === "PATHOLOGIST_VERIFIED") {
      throw new AppError("Result already approved", HTTP_STATUS.CONFLICT, "ALREADY_APPROVED");
    }

    await assertSampleReceivedForResult(tenantId, row.order_id, row.test_id);

    // First entry into work: PENDING → PROCESSING and auto-deduct reagent lot
    if (row.status === "PENDING") {
      await db.query(
        `UPDATE lab_results SET status = 'PROCESSING', updated_at = NOW() WHERE tenant_id = $1 AND id = $2`,
        [tenantId, input.labResultId]
      );
      const { reagentService } = await import("../inventory/reagent.service.js");
      await reagentService.deductForLabResult(tenantId, input.labResultId, row.test_id);
    }

    // Ensure critical acks when critical
    await enrichAndPersistEntries({
      tenantId,
      userId,
      labResultId: input.labResultId,
      patientId: row.patient_id,
      patientGender: row.patient_gender,
      patientAgeYears: row.patient_age_years != null ? Number(row.patient_age_years) : null,
      patientAgeDays: row.patient_age_days != null ? Number(row.patient_age_days) : null,
      entries: input.entries,
      status: "DRAFT",
      technicianNote: input.technicianNote ?? null
    });

    const pending = await this.listPending(tenantId, { orderId: row.order_id });
    const matched = pending.find((p) => p.labResultId === input.labResultId);
    if (!matched) {
      throw new AppError("Failed to reload lab result", HTTP_STATUS.INTERNAL_SERVER_ERROR, "RELOAD_FAILED");
    }
    return matched;
  },

  async technicianApprove(tenantId: string, userId: string, input: SaveDraftInput): Promise<PendingLabResultRow> {
    ensurePg();
    const draft = await this.saveDraft(tenantId, userId, input);

    const criticalWithoutAck = draft.entries.filter((e) => e.isCritical && !e.criticalAckNote?.trim());
    if (criticalWithoutAck.length > 0) {
      throw new AppError(
        `Critical values require acknowledgment: ${criticalWithoutAck.map((e) => e.parameterName).join(", ")}`,
        HTTP_STATUS.BAD_REQUEST,
        "CRITICAL_ACK_REQUIRED"
      );
    }

    const { qcService } = await import("../inventory/qc.service.js");
    await qcService.assertVerificationAllowed(tenantId, [input.labResultId]);

    await db.query(
      `UPDATE lab_results
       SET status = 'TECHNICIAN_APPROVED', approved_by_user_id = $3, approved_at = NOW(), updated_at = NOW()
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, input.labResultId, userId]
    );

    // Ensure reagent consumption even if PROCESSING deduct was skipped
    const { reagentService } = await import("../inventory/reagent.service.js");
    const lrRow = (
      await db.query(`SELECT test_id FROM lab_results WHERE tenant_id = $1 AND id = $2`, [
        tenantId,
        input.labResultId
      ])
    ).rows[0];
    if (lrRow?.test_id) {
      await reagentService.deductForLabResult(tenantId, input.labResultId, lrRow.test_id);
    }

    const refreshed = await db.query(
      `${pendingSelectSql}
       ${pendingFromSql}
       WHERE lr.tenant_id = $1 AND lr.id = $2`,
      [tenantId, input.labResultId]
    );
    return mapPendingRow(tenantId, refreshed.rows[0]);
  },

  async listPathologistQueue(tenantId: string): Promise<PendingLabResultRow[]> {
    ensurePg();
    const result = await db.query(
      `${pendingSelectSql}
       ${pendingFromSql}
       WHERE lr.tenant_id = $1 AND lr.status = 'TECHNICIAN_APPROVED'
       ORDER BY lr.approved_at DESC NULLS LAST
       LIMIT 100`,
      [tenantId]
    );
    const out: PendingLabResultRow[] = [];
    for (const row of result.rows) {
      out.push(await mapPendingRow(tenantId, row));
    }
    return out;
  },

  async getById(tenantId: string, labResultId: string): Promise<PendingLabResultRow | null> {
    ensurePg();
    const result = await db.query(
      `${pendingSelectSql}
       ${pendingFromSql}
       WHERE lr.tenant_id = $1 AND lr.id = $2
       LIMIT 1`,
      [tenantId, labResultId]
    );
    if (!result.rows[0]) return null;
    return mapPendingRow(tenantId, result.rows[0]);
  },

  async listVerifiedForOrder(tenantId: string, orderId: string): Promise<PendingLabResultRow[]> {
    ensurePg();
    const result = await db.query(
      `${pendingSelectSql}
       ${pendingFromSql}
       WHERE lr.tenant_id = $1 AND lr.order_id = $2 AND lr.status = 'PATHOLOGIST_VERIFIED'
       ORDER BY lr.verified_at ASC NULLS LAST`,
      [tenantId, orderId]
    );
    const out: PendingLabResultRow[] = [];
    for (const row of result.rows) {
      const mapped = await mapPendingRow(tenantId, row);
      // Reports must not include placeholder catalog rows without entered values
      out.push({
        ...mapped,
        entries: mapped.entries.filter(
          (e) =>
            !e.id.startsWith("draft:") &&
            (e.value != null || Boolean(e.valueText?.trim() && e.valueText.trim() !== "—"))
        )
      });
    }
    return out;
  },

  async getPathologistProfile(tenantId: string, userId: string): Promise<PathologistProfile> {
    ensurePg();
    const result = await db.query(
      `SELECT user_id, full_name, medical_license_number, digital_signature_url
       FROM pathologist_profiles WHERE tenant_id = $1 AND user_id = $2 LIMIT 1`,
      [tenantId, userId]
    );
    if (result.rows[0]) {
      return {
        userId: result.rows[0].user_id,
        fullName: result.rows[0].full_name,
        medicalLicenseNumber: result.rows[0].medical_license_number,
        digitalSignatureUrl: result.rows[0].digital_signature_url
      };
    }
    return {
      userId,
      fullName: "",
      medicalLicenseNumber: "",
      digitalSignatureUrl: null
    };
  },

  async upsertPathologistProfile(
    tenantId: string,
    userId: string,
    input: { fullName: string; medicalLicenseNumber: string; digitalSignatureUrl?: string | null }
  ): Promise<PathologistProfile> {
    ensurePg();
    await db.query(
      `INSERT INTO pathologist_profiles (user_id, tenant_id, full_name, medical_license_number, digital_signature_url)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (tenant_id, user_id) DO UPDATE SET
         full_name = EXCLUDED.full_name,
         medical_license_number = EXCLUDED.medical_license_number,
         digital_signature_url = EXCLUDED.digital_signature_url,
         updated_at = NOW()`,
      [userId, tenantId, input.fullName, input.medicalLicenseNumber, input.digitalSignatureUrl ?? null]
    );
    return this.getPathologistProfile(tenantId, userId);
  },

  async batchVerify(
    tenantId: string,
    userId: string,
    input: BatchVerifyInput
  ): Promise<{ verified: PendingLabResultRow[]; profile: PathologistProfile }> {
    ensurePg();
    if (!input.labResultIds?.length) {
      throw new AppError("labResultIds required", HTTP_STATUS.BAD_REQUEST, "IDS_REQUIRED");
    }

    const { qcService } = await import("../inventory/qc.service.js");
    await qcService.assertVerificationAllowed(tenantId, input.labResultIds);

    // Signer details come only from the stored profile; request-supplied values are ignored.
    const profile = await this.getPathologistProfile(tenantId, userId);
    const signatureUrl = profile.digitalSignatureUrl;
    const license = profile.medicalLicenseNumber;
    const name = profile.fullName;

    const verified: PendingLabResultRow[] = [];
    for (const id of input.labResultIds) {
      const existing = await db.query(
        `SELECT status, approved_by_user_id FROM lab_results WHERE tenant_id = $1 AND id = $2 LIMIT 1`,
        [tenantId, id]
      );
      if (!existing.rows[0]) {
        throw new AppError(`Lab result not found: ${id}`, HTTP_STATUS.NOT_FOUND, "LAB_RESULT_NOT_FOUND");
      }
      if (existing.rows[0].status !== "TECHNICIAN_APPROVED") {
        throw new AppError(`Result ${id} is not TECHNICIAN_APPROVED`, HTTP_STATUS.CONFLICT, "INVALID_STATUS");
      }
      if (existing.rows[0].approved_by_user_id === userId) {
        throw new AppError(
          "You cannot verify results you approved as technician (four-eyes rule)",
          HTTP_STATUS.FORBIDDEN,
          "SELF_VERIFICATION_FORBIDDEN"
        );
      }
      await db.query(
        `UPDATE lab_results
         SET status = 'PATHOLOGIST_VERIFIED',
             pathologist_user_id = $3,
             pathologist_signature_url = $4,
             pathologist_license = $5,
             pathologist_name = $6,
             verified_at = NOW(),
             updated_at = NOW()
         WHERE tenant_id = $1 AND id = $2`,
        [tenantId, id, userId, signatureUrl, license, name]
      );
      const refreshed = await db.query(
        `${pendingSelectSql}
         ${pendingFromSql}
         WHERE lr.tenant_id = $1 AND lr.id = $2`,
        [tenantId, id]
      );
      verified.push(await mapPendingRow(tenantId, refreshed.rows[0]));
    }
    return { verified, profile };
  },

  async requestRerun(tenantId: string, userId: string, input: RerunInput): Promise<PendingLabResultRow> {
    ensurePg();
    if (!input.instructions?.trim()) {
      throw new AppError("instructions required", HTTP_STATUS.BAD_REQUEST, "INSTRUCTIONS_REQUIRED");
    }
    const existing = await db.query(`SELECT status FROM lab_results WHERE tenant_id = $1 AND id = $2 LIMIT 1`, [
      tenantId,
      input.labResultId
    ]);
    if (!existing.rows[0]) {
      throw new AppError("Lab result not found", HTTP_STATUS.NOT_FOUND, "LAB_RESULT_NOT_FOUND");
    }
    if (existing.rows[0].status !== "TECHNICIAN_APPROVED" && existing.rows[0].status !== "DRAFT") {
      throw new AppError("Only technician-approved/draft results can be sent for rerun", HTTP_STATUS.CONFLICT, "INVALID_STATUS");
    }
    await db.query(
      `UPDATE lab_results
       SET status = 'DRAFT',
           rerun_instructions = $3,
           pathologist_user_id = $4,
           technician_note = TRIM(BOTH E'\n' FROM CONCAT(COALESCE(technician_note, ''), E'\n[RERUN] ', $3)),
           updated_at = NOW()
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, input.labResultId, input.instructions.trim(), userId]
    );
    const refreshed = await db.query(
      `${pendingSelectSql}
       ${pendingFromSql}
       WHERE lr.tenant_id = $1 AND lr.id = $2`,
      [tenantId, input.labResultId]
    );
    return mapPendingRow(tenantId, refreshed.rows[0]);
  },

  /** Create pending results and promote to PROCESSING with reagent deduction (rapid-scan / receive). */
  async activateProcessingForOrder(tenantId: string, orderId: string, userId: string): Promise<number> {
    ensurePg();
    await ensurePendingLabResults(tenantId, orderId);
    const pending = await db.query(
      `SELECT id, test_id FROM lab_results
       WHERE tenant_id = $1 AND order_id = $2 AND status = 'PENDING'`,
      [tenantId, orderId]
    );
    const { reagentService } = await import("../inventory/reagent.service.js");
    let activated = 0;
    for (const row of pending.rows) {
      await db.query(
        `UPDATE lab_results SET status = 'PROCESSING', updated_at = NOW() WHERE tenant_id = $1 AND id = $2`,
        [tenantId, row.id]
      );
      await reagentService.deductForLabResult(tenantId, row.id, row.test_id);
      activated += 1;
    }
    if (activated > 0) {
      const { emitLabResultQueueUpdate } = await import("../../realtime/sampleEvents.js");
      emitLabResultQueueUpdate(tenantId, { orderId, activatedBy: userId, count: activated });
    }
    return activated;
  }
};
