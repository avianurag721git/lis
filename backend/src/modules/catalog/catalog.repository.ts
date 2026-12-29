import { randomUUID } from "crypto";
import { db } from "../../database/postgres";
import { env } from "../../config/env";
import {
  Department,
  ParameterDetail,
  ParameterInputType,
  ParameterNormalRangeRule,
  Test,
  TestPackage,
  TestParameter,
  TestStudioPayload
} from "./catalog.types";
import {
  aliasFromParameterName,
  topologicalSortParameters,
  validateFormulaSyntax
} from "../lab-results/formula.engine";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { auditService } from "../audit/audit.service";
import { cloneParameter, detachParameterForTest, listOtherTestsSharingParameters } from "./parameterDecoupling";

const ensurePg = (): void => {
  if (!env.databaseUrl) {
    throw new AppError("Database not configured", HTTP_STATUS.INTERNAL_SERVER_ERROR, "DB_NOT_CONFIGURED");
  }
};

const toDays = (years: number | null | undefined, days: number | null | undefined): number | null => {
  if (days != null && Number.isFinite(days)) return Math.round(days);
  if (years != null && Number.isFinite(years)) return Math.round(years * 365.25);
  return null;
};

const mapTestRow = (r: Record<string, unknown>): Test => ({
  id: r.id as string,
  departmentId: r.department_id as string,
  name: r.name as string,
  code: (r.code as string | null) ?? null,
  priceMinor: Number(r.price_minor ?? 0),
  sampleType: (r.sample_type as string) ?? "BLOOD",
  tubeColor: (r.tube_color as string) ?? "PURPLE",
  isActive: r.is_active !== false,
  turnaroundHours: r.turnaround_hours == null ? null : Number(r.turnaround_hours),
  interpretation: (r.interpretation as string | null) ?? null
});

const mapParameterRow = (r: Record<string, unknown>): ParameterDetail => ({
  id: r.id as string,
  name: r.name as string,
  unit: (r.unit as string | null) ?? null,
  valueType: r.value_type as "NUMERIC" | "TEXT",
  inputType: (r.input_type as ParameterInputType) ?? "NUMERIC",
  formula: (r.formula as string | null) ?? null,
  formulaAlias: (r.formula_alias as string | null) ?? null,
  dropdownOptions: Array.isArray(r.dropdown_options) ? (r.dropdown_options as string[]) : [],
  criticalLow: r.critical_low == null ? null : Number(r.critical_low),
  criticalHigh: r.critical_high == null ? null : Number(r.critical_high),
  methodology: (r.methodology as string | null) ?? null,
  analyzerCode: (r.analyzer_code as string | null) ?? null,
  referenceText: (r.reference_text as string | null) ?? null
});

const assertDepartmentOwned = async (tenantId: string, departmentId: string): Promise<void> => {
  const res = await db.query(`SELECT 1 FROM departments WHERE id = $1 AND tenant_id = $2 LIMIT 1`, [
    departmentId,
    tenantId
  ]);
  if (res.rowCount === 0) {
    throw new AppError("Department not found for tenant", HTTP_STATUS.NOT_FOUND, "DEPARTMENT_NOT_FOUND");
  }
};

const assertTestOwned = async (tenantId: string, testId: string): Promise<void> => {
  const res = await db.query(`SELECT 1 FROM tests WHERE id = $1 AND tenant_id = $2 LIMIT 1`, [testId, tenantId]);
  if (res.rowCount === 0) {
    throw new AppError("Test not found for tenant", HTTP_STATUS.NOT_FOUND, "TEST_NOT_FOUND");
  }
};

const assertParameterOwned = async (tenantId: string, parameterId: string): Promise<void> => {
  const res = await db.query(`SELECT 1 FROM parameters WHERE id = $1 AND tenant_id = $2 LIMIT 1`, [
    parameterId,
    tenantId
  ]);
  if (res.rowCount === 0) {
    throw new AppError("Parameter not found for tenant", HTTP_STATUS.NOT_FOUND, "PARAMETER_NOT_FOUND");
  }
};

const deriveCriticalLimitsFromRanges = (
  rules: Array<{ normalMin?: number | null; normalMax?: number | null }>,
  criticalLow: number | null,
  criticalHigh: number | null
): { criticalLow: number | null; criticalHigh: number | null } => {
  const mins = rules.map((r) => r.normalMin).filter((v): v is number => v != null && Number.isFinite(v));
  const maxes = rules.map((r) => r.normalMax).filter((v): v is number => v != null && Number.isFinite(v));
  return {
    criticalLow: criticalLow ?? (mins.length > 0 ? Math.min(...mins) : null),
    criticalHigh: criticalHigh ?? (maxes.length > 0 ? Math.max(...maxes) : null)
  };
};

const validateRangesAndCriticals = (
  rules: Array<Omit<ParameterNormalRangeRule, "id">>,
  criticalLow: number | null,
  criticalHigh: number | null
): void => {
  if (criticalLow != null && criticalHigh != null && criticalLow >= criticalHigh) {
    throw new AppError("criticalLow must be less than criticalHigh", HTTP_STATUS.BAD_REQUEST, "INVALID_CRITICAL_LIMITS");
  }

  const byGender = new Map<string, Array<{ min: number; max: number }>>();
  for (const r of rules) {
    const minD = toDays(r.ageMin, r.ageMinDays);
    const maxD = toDays(r.ageMax, r.ageMaxDays);
    if (minD != null && maxD != null && minD > maxD) {
      throw new AppError("ageMin must be <= ageMax", HTTP_STATUS.BAD_REQUEST, "INVALID_AGE_RANGE");
    }
    if (r.normalMin != null && r.normalMax != null && r.normalMin > r.normalMax) {
      throw new AppError("normalMin must be <= normalMax", HTTP_STATUS.BAD_REQUEST, "INVALID_NORMAL_RANGE");
    }
    if (criticalLow != null && r.normalMin != null && criticalLow > r.normalMin) {
      throw new AppError(
        `criticalLow (${criticalLow}) must be <= normalMin (${r.normalMin})`,
        HTTP_STATUS.BAD_REQUEST,
        "INVALID_CRITICAL_LIMITS"
      );
    }
    if (criticalHigh != null && r.normalMax != null && criticalHigh < r.normalMax) {
      throw new AppError(
        `criticalHigh (${criticalHigh}) must be >= normalMax (${r.normalMax})`,
        HTTP_STATUS.BAD_REQUEST,
        "INVALID_CRITICAL_LIMITS"
      );
    }

    const lo = minD ?? 0;
    const hi = maxD ?? Number.POSITIVE_INFINITY;
    const list = byGender.get(r.gender) ?? [];
    for (const prev of list) {
      if (lo < prev.max && prev.min < hi) {
        throw new AppError(
          `Overlapping or duplicate age band for gender ${r.gender}`,
          HTTP_STATUS.BAD_REQUEST,
          "OVERLAPPING_RANGE_BAND"
        );
      }
    }
    list.push({ min: lo, max: hi });
    byGender.set(r.gender, list);
  }
};

const validateTestFormulas = async (
  tenantId: string,
  testId: string,
  override?: { id: string; name: string; formulaAlias: string; formula: string | null }
): Promise<void> => {
  const rows = await db.query(
    `SELECT p.id, p.name, p.formula, p.formula_alias
     FROM test_parameter_assignments a
     JOIN parameters p ON p.id = a.parameter_id AND p.tenant_id = a.tenant_id
     WHERE a.tenant_id = $1 AND a.test_id = $2`,
    [tenantId, testId]
  );

  const list: Array<{ id: string; formulaAlias: string; formula: string | null }> = rows.rows.map((r: any) => ({
    id: r.id as string,
    formulaAlias: ((r.formula_alias as string | null) || aliasFromParameterName(r.name as string)).trim(),
    formula: (r.formula as string | null) ?? null
  }));

  if (override) {
    const idx = list.findIndex((x) => x.id === override.id);
    const entry = {
      id: override.id,
      formulaAlias: (override.formulaAlias || aliasFromParameterName(override.name)).trim(),
      formula: override.formula
    };
    if (idx >= 0) list[idx] = entry;
    else list.push(entry);
  }

  // Unique aliases within the test
  const seen = new Set<string>();
  for (const p of list) {
    if (seen.has(p.formulaAlias)) {
      throw new AppError(
        `Duplicate formula alias '${p.formulaAlias}' in test`,
        HTTP_STATUS.BAD_REQUEST,
        "DUPLICATE_FORMULA_ALIAS"
      );
    }
    seen.add(p.formulaAlias);
  }

  // Syntax & unknown dependency checks
  for (const p of list) {
    if (!p.formula || !p.formula.trim()) continue;
    const syntax = validateFormulaSyntax(p.formula);
    if (!syntax.valid) {
      throw new AppError(`Invalid formula for '${p.formulaAlias}': ${syntax.error}`, HTTP_STATUS.BAD_REQUEST, "INVALID_FORMULA");
    }
    for (const dep of syntax.dependencies) {
      if (!seen.has(dep)) {
        throw new AppError(
          `Formula for '${p.formulaAlias}' references unknown parameter alias '${dep}'`,
          HTTP_STATUS.BAD_REQUEST,
          "UNKNOWN_FORMULA_ALIAS"
        );
      }
    }
  }

  // Cycle detection
  const topo = topologicalSortParameters(list);
  if (topo.cycleError) {
    throw new AppError(topo.cycleError, HTTP_STATUS.BAD_REQUEST, "CIRCULAR_FORMULA");
  }
};

export const catalogRepository = {
  async listDepartments(tenantId: string): Promise<Department[]> {
    ensurePg();
    const result = await db.query(
      `SELECT id, name FROM departments WHERE tenant_id = $1 ORDER BY name ASC`,
      [tenantId]
    );
    return result.rows.map((r: { id: string; name: string }) => ({ id: r.id, name: r.name }));
  },

  async createDepartment(tenantId: string, name: string): Promise<Department> {
    ensurePg();
    const id = randomUUID();
    const cleaned = name.trim();
    const result = await db.query(
      `INSERT INTO departments (id, tenant_id, name) VALUES ($1,$2,$3)
       ON CONFLICT (tenant_id, name) DO UPDATE SET updated_at = NOW()
       RETURNING id, name`,
      [id, tenantId, cleaned]
    );
    const row = result.rows[0] as { id: string; name: string } | undefined;
    if (!row) {
      throw new AppError("Department create failed", HTTP_STATUS.INTERNAL_SERVER_ERROR, "DEPARTMENT_CREATE_FAILED");
    }
    return { id: row.id, name: row.name };
  },

  async listTestsForDepartment(tenantId: string, departmentId: string): Promise<Test[]> {
    ensurePg();
    const result = await db.query(
      `SELECT id, department_id, name, code, price_minor, sample_type, tube_color, is_active, turnaround_hours, interpretation
       FROM tests
       WHERE tenant_id = $1 AND department_id = $2
       ORDER BY name ASC`,
      [tenantId, departmentId]
    );
    return result.rows.map((r: Record<string, unknown>) => mapTestRow(r));
  },

  async createTest(
    tenantId: string,
    input: {
      departmentId: string;
      name: string;
      code?: string | null;
      priceMinor?: number;
      sampleType?: string;
      tubeColor?: string;
      turnaroundHours?: number | null;
      interpretation?: string | null;
    },
    actorUserId: string
  ): Promise<Test> {
    ensurePg();
    await assertDepartmentOwned(tenantId, input.departmentId);
    const id = randomUUID();
    const cleaned = input.name.trim();
    const code = input.code?.trim() ? input.code.trim().toUpperCase() : null;
    const priceMinor = input.priceMinor ?? 0;
    const sampleType = input.sampleType?.trim() || "BLOOD";
    const tubeColor = input.tubeColor?.trim() || "PURPLE";
    const duplicate = await db.query(
      `SELECT name, code FROM tests
       WHERE tenant_id = $1 AND ((department_id = $2 AND lower(name) = lower($3)) OR ($4::text IS NOT NULL AND upper(code) = $4))
       LIMIT 1`,
      [tenantId, input.departmentId, cleaned, code]
    );
    if (duplicate.rows[0]) {
      const clash = duplicate.rows[0] as { name: string; code: string | null };
      throw new AppError(
        code && clash.code?.toUpperCase() === code
          ? `Test code ${code} is already used by "${clash.name}"`
          : `A test named "${clash.name}" already exists in this department`,
        HTTP_STATUS.CONFLICT,
        "TEST_EXISTS"
      );
    }
    const created = await db.transaction(async (client) => {
      const result = await client.query(
        `INSERT INTO tests (id, tenant_id, department_id, name, code, price_minor, sample_type, tube_color, is_active, turnaround_hours, interpretation)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,TRUE,$9,$10)
         RETURNING id, department_id, name, code, price_minor, sample_type, tube_color, is_active, turnaround_hours, interpretation`,
        [id, tenantId, input.departmentId, cleaned, code, priceMinor, sampleType, tubeColor, input.turnaroundHours ?? null, input.interpretation?.trim() || null]
      );
      if (priceMinor > 0) {
        await client.query(
          `INSERT INTO catalog_price_history (id, tenant_id, item_type, item_id, old_price_minor, new_price_minor, reason, changed_by_user_id)
           VALUES ($1,$2,'TEST',$3,NULL,$4,'Initial price',$5)`,
          [randomUUID(), tenantId, id, priceMinor, actorUserId]
        );
      }
      return mapTestRow(result.rows[0]);
    });
    auditService.log({
      userId: actorUserId,
      tenantId,
      action: "CREATE",
      entity: "CatalogTest",
      entityId: id,
      metadata: { name: created.name, code: created.code, priceMinor: created.priceMinor, departmentId: created.departmentId }
    });
    return created;
  },

  async updateTest(
    tenantId: string,
    testId: string,
    input: Partial<{
      name: string;
      code: string | null;
      priceMinor: number;
      sampleType: string;
      tubeColor: string;
      isActive: boolean;
      turnaroundHours: number | null;
      interpretation: string | null;
      priceChangeReason: string;
    }>,
    actorUserId: string
  ): Promise<Test> {
    ensurePg();
    await assertTestOwned(tenantId, testId);
    const updated = await db.transaction(async (client) => {
      const existingRes = await client.query(
        `SELECT id, department_id, name, code, price_minor, sample_type, tube_color, is_active, turnaround_hours, interpretation
         FROM tests WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
        [tenantId, testId]
      );
      const cur = mapTestRow(existingRes.rows[0]);
      const nextCode = input.code !== undefined ? input.code?.trim().toUpperCase() || null : cur.code;
      if (nextCode && nextCode !== cur.code) {
        const clash = await client.query(
          `SELECT name FROM tests WHERE tenant_id = $1 AND upper(code) = $2 AND id <> $3 LIMIT 1`,
          [tenantId, nextCode, testId]
        );
        if (clash.rows[0]) {
          throw new AppError(`Test code ${nextCode} is already used by "${clash.rows[0].name}"`, HTTP_STATUS.CONFLICT, "TEST_EXISTS");
        }
      }
      const nextPrice = input.priceMinor !== undefined ? input.priceMinor : cur.priceMinor;
      if (nextPrice !== cur.priceMinor && cur.priceMinor > 0 && !input.priceChangeReason?.trim()) {
        throw new AppError("Give a reason for changing an existing price", HTTP_STATUS.BAD_REQUEST, "PRICE_REASON_REQUIRED");
      }
      const result = await client.query(
        `UPDATE tests
         SET name = $3, code = $4, price_minor = $5, sample_type = $6, tube_color = $7,
             is_active = $8, turnaround_hours = $9, interpretation = $10, updated_at = NOW()
         WHERE tenant_id = $1 AND id = $2
         RETURNING id, department_id, name, code, price_minor, sample_type, tube_color, is_active, turnaround_hours, interpretation`,
        [
          tenantId,
          testId,
          input.name?.trim() || cur.name,
          nextCode,
          nextPrice,
          input.sampleType?.trim() || cur.sampleType,
          input.tubeColor?.trim() || cur.tubeColor,
          input.isActive ?? cur.isActive,
          input.turnaroundHours !== undefined ? input.turnaroundHours : cur.turnaroundHours,
          input.interpretation !== undefined ? input.interpretation?.trim() || null : cur.interpretation
        ]
      );
      // Order lines snapshot their price at booking, so this never alters issued bills.
      if (nextPrice !== cur.priceMinor) {
        await client.query(
          `INSERT INTO catalog_price_history (id, tenant_id, item_type, item_id, old_price_minor, new_price_minor, reason, changed_by_user_id)
           VALUES ($1,$2,'TEST',$3,$4,$5,$6,$7)`,
          [randomUUID(), tenantId, testId, cur.priceMinor, nextPrice, input.priceChangeReason?.trim() || null, actorUserId]
        );
      }
      return { before: cur, after: mapTestRow(result.rows[0]) };
    });
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const key of ["name", "code", "priceMinor", "sampleType", "tubeColor", "isActive", "turnaroundHours", "interpretation"] as const) {
      if (updated.before[key] !== updated.after[key]) changes[key] = { from: updated.before[key], to: updated.after[key] };
    }
    if (Object.keys(changes).length > 0) {
      auditService.log({
        userId: actorUserId,
        tenantId,
        action: "UPDATE",
        entity: "CatalogTest",
        entityId: testId,
        metadata: { changes, ...(input.priceChangeReason ? { reason: input.priceChangeReason } : {}) }
      });
    }
    return updated.after;
  },

  async listAllTests(
    tenantId: string,
    query: { q?: string; departmentId?: string; status?: "active" | "inactive" | "all"; page: number; pageSize: number }
  ): Promise<{ items: Array<Test & { departmentName: string; parameterCount: number }>; total: number }> {
    ensurePg();
    const where = ["t.tenant_id = $1"];
    const params: unknown[] = [tenantId];
    if (query.q?.trim()) {
      params.push(`%${query.q.trim().toLowerCase()}%`);
      where.push(`(lower(t.name) LIKE $${params.length} OR lower(coalesce(t.code, '')) LIKE $${params.length})`);
    }
    if (query.departmentId) {
      params.push(query.departmentId);
      where.push(`t.department_id = $${params.length}`);
    }
    if (query.status === "active") where.push("t.is_active");
    if (query.status === "inactive") where.push("NOT t.is_active");
    const whereSql = where.join(" AND ");
    const total = Number(
      (await db.query(`SELECT COUNT(*)::int AS c FROM tests t WHERE ${whereSql}`, params)).rows[0]?.c ?? 0
    );
    params.push(query.pageSize, (query.page - 1) * query.pageSize);
    const rows = await db.query(
      `SELECT t.id, t.department_id, t.name, t.code, t.price_minor, t.sample_type, t.tube_color, t.is_active,
              t.turnaround_hours, t.interpretation, d.name AS department_name,
              (SELECT COUNT(*)::int FROM test_parameter_assignments a WHERE a.tenant_id = t.tenant_id AND a.test_id = t.id) AS parameter_count
       FROM tests t JOIN departments d ON d.id = t.department_id AND d.tenant_id = t.tenant_id
       WHERE ${whereSql}
       ORDER BY d.name ASC, t.name ASC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    return {
      items: rows.rows.map((r: Record<string, unknown>) => ({
        ...mapTestRow(r),
        departmentName: String(r.department_name),
        parameterCount: Number(r.parameter_count ?? 0)
      })),
      total
    };
  },

  async listPriceHistory(
    tenantId: string,
    itemType: "TEST" | "PACKAGE",
    itemId: string
  ): Promise<Array<{ id: string; oldPriceMinor: number | null; newPriceMinor: number; reason: string | null; changedByUserId: string; changedByName: string | null; changedAt: string }>> {
    ensurePg();
    const rows = await db.query(
      `SELECT h.id, h.old_price_minor, h.new_price_minor, h.reason, h.changed_by_user_id, u.name AS changed_by_name, h.changed_at
       FROM catalog_price_history h
       LEFT JOIN auth_users u ON u.id::text = h.changed_by_user_id AND u.tenant_id = h.tenant_id
       WHERE h.tenant_id = $1 AND h.item_type = $2 AND h.item_id = $3
       ORDER BY h.changed_at DESC`,
      [tenantId, itemType, itemId]
    );
    return rows.rows.map((r: Record<string, unknown>) => ({
      id: String(r.id),
      oldPriceMinor: r.old_price_minor == null ? null : Number(r.old_price_minor),
      newPriceMinor: Number(r.new_price_minor),
      reason: (r.reason as string | null) ?? null,
      changedByUserId: String(r.changed_by_user_id),
      changedByName: (r.changed_by_name as string | null) ?? null,
      changedAt: new Date(r.changed_at as string).toISOString()
    }));
  },

  // H4: Test Packages CRUD
  async listPackages(tenantId: string): Promise<TestPackage[]> {
    ensurePg();
    const pkgs = await db.query(
      `SELECT id, name, code, price_minor FROM test_packages WHERE tenant_id = $1 ORDER BY name ASC`,
      [tenantId]
    );
    const items = await db.query(
      `SELECT package_id, test_id FROM test_package_items WHERE tenant_id = $1`,
      [tenantId]
    );
    const byPkg = new Map<string, string[]>();
    for (const row of items.rows as Array<{ package_id: string; test_id: string }>) {
      const list = byPkg.get(row.package_id) ?? [];
      list.push(row.test_id);
      byPkg.set(row.package_id, list);
    }
    return pkgs.rows.map((p: any) => ({
      id: p.id as string,
      name: p.name as string,
      code: (p.code as string | null) ?? null,
      priceMinor: Number(p.price_minor ?? 0),
      testIds: byPkg.get(p.id as string) ?? []
    }));
  },

  async createPackage(
    tenantId: string,
    input: { name: string; code?: string | null; priceMinor: number; testIds: string[] }
  ): Promise<TestPackage> {
    ensurePg();
    const uniqueTestIds = Array.from(new Set(input.testIds));
    for (const tid of uniqueTestIds) {
      await assertTestOwned(tenantId, tid);
    }
    const id = randomUUID();
    await db.transaction(async (client) => {
      await client.query(
        `INSERT INTO test_packages (id, tenant_id, name, code, price_minor)
         VALUES ($1,$2,$3,$4,$5)`,
        [id, tenantId, input.name.trim(), input.code?.trim() || null, input.priceMinor]
      );
      for (const tid of uniqueTestIds) {
        await client.query(
          `INSERT INTO test_package_items (id, tenant_id, package_id, test_id)
           VALUES ($1,$2,$3,$4)
           ON CONFLICT (tenant_id, package_id, test_id) DO NOTHING`,
          [randomUUID(), tenantId, id, tid]
        );
      }
    });
    return {
      id,
      name: input.name.trim(),
      code: input.code?.trim() || null,
      priceMinor: input.priceMinor,
      testIds: uniqueTestIds
    };
  },

  async updatePackage(
    tenantId: string,
    packageId: string,
    input: { name: string; code?: string | null; priceMinor: number; testIds: string[] },
    actorUserId?: string
  ): Promise<TestPackage> {
    ensurePg();
    const existing = await db.query(
      `SELECT price_minor FROM test_packages WHERE id = $1 AND tenant_id = $2 LIMIT 1`,
      [packageId, tenantId]
    );
    if (existing.rowCount === 0) {
      throw new AppError("Package not found", HTTP_STATUS.NOT_FOUND, "PACKAGE_NOT_FOUND");
    }
    const previousPrice = Number(existing.rows[0].price_minor ?? 0);
    const uniqueTestIds = Array.from(new Set(input.testIds));
    for (const tid of uniqueTestIds) {
      await assertTestOwned(tenantId, tid);
    }
    await db.transaction(async (client) => {
      await client.query(
        `UPDATE test_packages SET name = $3, code = $4, price_minor = $5, updated_at = NOW()
         WHERE tenant_id = $1 AND id = $2`,
        [tenantId, packageId, input.name.trim(), input.code?.trim() || null, input.priceMinor]
      );
      if (actorUserId && previousPrice !== input.priceMinor) {
        await client.query(
          `INSERT INTO catalog_price_history (id, tenant_id, item_type, item_id, old_price_minor, new_price_minor, reason, changed_by_user_id)
           VALUES ($1,$2,'PACKAGE',$3,$4,$5,NULL,$6)`,
          [randomUUID(), tenantId, packageId, previousPrice, input.priceMinor, actorUserId]
        );
      }
      await client.query(`DELETE FROM test_package_items WHERE tenant_id = $1 AND package_id = $2`, [
        tenantId,
        packageId
      ]);
      for (const tid of uniqueTestIds) {
        await client.query(
          `INSERT INTO test_package_items (id, tenant_id, package_id, test_id)
           VALUES ($1,$2,$3,$4)
           ON CONFLICT (tenant_id, package_id, test_id) DO NOTHING`,
          [randomUUID(), tenantId, packageId, tid]
        );
      }
    });
    return {
      id: packageId,
      name: input.name.trim(),
      code: input.code?.trim() || null,
      priceMinor: input.priceMinor,
      testIds: uniqueTestIds
    };
  },

  async deletePackage(tenantId: string, packageId: string): Promise<void> {
    ensurePg();
    const res = await db.query(`DELETE FROM test_packages WHERE tenant_id = $1 AND id = $2`, [tenantId, packageId]);
    if (res.rowCount === 0) {
      throw new AppError("Package not found", HTTP_STATUS.NOT_FOUND, "PACKAGE_NOT_FOUND");
    }
  },

  async listAllParameters(
    tenantId: string
  ): Promise<Array<{ id: string; name: string; unit: string | null; valueType: "NUMERIC" | "TEXT" }>> {
    ensurePg();
    const result = await db.query(
      `SELECT id, name, unit, value_type FROM parameters WHERE tenant_id = $1 ORDER BY name ASC`,
      [tenantId]
    );
    return result.rows.map((r: { id: string; name: string; unit: string | null; value_type: "NUMERIC" | "TEXT" }) => ({
      id: r.id,
      name: r.name,
      unit: r.unit,
      valueType: r.value_type
    }));
  },

  async createParameter(
    tenantId: string,
    input: {
      name: string;
      unit?: string | null;
      valueType?: "NUMERIC" | "TEXT";
      inputType?: ParameterInputType;
      formula?: string | null;
      formulaAlias?: string | null;
      dropdownOptions?: string[];
      criticalLow?: number | null;
      criticalHigh?: number | null;
      methodology?: string | null;
      analyzerCode?: string | null;
      referenceText?: string | null;
    }
  ): Promise<ParameterDetail> {
    ensurePg();
    const id = randomUUID();
    const cleaned = input.name.trim();
    const unit = input.unit?.trim() ? input.unit.trim() : null;
    // M3: Derive value_type consistently from inputType
    const inputType = input.inputType ?? (input.valueType === "TEXT" ? "TEXT" : "NUMERIC");
    const valueType =
      input.valueType ?? (inputType === "TEXT" || inputType === "DROPDOWN" ? "TEXT" : "NUMERIC");
    // H2: Always keep a formulaAlias (default from name)
    const formulaAlias = input.formulaAlias?.trim() || aliasFromParameterName(cleaned);
    const formula = input.formula?.trim() || null;

    if (formula) {
      const syntax = validateFormulaSyntax(formula);
      if (!syntax.valid) {
        throw new AppError(`Invalid formula: ${syntax.error}`, HTTP_STATUS.BAD_REQUEST, "INVALID_FORMULA");
      }
    }

    const result = await db.query(
      `INSERT INTO parameters
       (id, tenant_id, name, unit, value_type, input_type, formula, formula_alias,
        dropdown_options, critical_low, critical_high, methodology, analyzer_code, reference_text)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,$14)
       RETURNING *`,
      [
        id,
        tenantId,
        cleaned,
        unit,
        valueType,
        inputType,
        formula,
        formulaAlias,
        JSON.stringify(input.dropdownOptions ?? []),
        input.criticalLow ?? null,
        input.criticalHigh ?? null,
        input.methodology?.trim() || null,
        input.analyzerCode?.trim() || null,
        input.referenceText?.trim() || null
      ]
    );
    return mapParameterRow(result.rows[0]);
  },

  async getParameterById(tenantId: string, parameterId: string): Promise<ParameterDetail | null> {
    ensurePg();
    const result = await db.query(`SELECT * FROM parameters WHERE tenant_id = $1 AND id = $2`, [
      tenantId,
      parameterId
    ]);
    return result.rows[0] ? mapParameterRow(result.rows[0]) : null;
  },

  async updateParameter(
    tenantId: string,
    parameterId: string,
    input: Partial<{
      name: string;
      unit: string | null;
      valueType: "NUMERIC" | "TEXT";
      inputType: ParameterInputType;
      formula: string | null;
      formulaAlias: string | null;
      dropdownOptions: string[];
      criticalLow: number | null;
      criticalHigh: number | null;
      methodology: string | null;
      analyzerCode: string | null;
      referenceText: string | null;
    }>,
    preloadedExisting?: ParameterDetail
  ): Promise<ParameterDetail> {
    ensurePg();
    const existing = preloadedExisting ?? (await this.getParameterById(tenantId, parameterId));
    if (!existing) {
      throw new AppError("Parameter not found", HTTP_STATUS.NOT_FOUND, "PARAMETER_NOT_FOUND");
    }

    const name = input.name?.trim() ?? existing.name;
    const unit = input.unit !== undefined ? input.unit : existing.unit;
    const inputType = input.inputType ?? existing.inputType;
    // M3: Set value_type from submitted inputType (switching TEXT->NUMERIC updates value_type)
    const valueType =
      input.valueType ?? (inputType === "TEXT" || inputType === "DROPDOWN" ? "TEXT" : "NUMERIC");
    const formula = input.formula !== undefined ? (input.formula?.trim() || null) : existing.formula;
    // H2: Always keep formulaAlias for every parameter
    const formulaAlias =
      input.formulaAlias !== undefined
        ? (input.formulaAlias?.trim() || aliasFromParameterName(name))
        : (existing.formulaAlias || aliasFromParameterName(name));

    if (formula) {
      const syntax = validateFormulaSyntax(formula);
      if (!syntax.valid) {
        throw new AppError(`Invalid formula: ${syntax.error}`, HTTP_STATUS.BAD_REQUEST, "INVALID_FORMULA");
      }
    }

    // H6: Validate formula references & alias uniqueness across all tests using this parameter
    const assignedTests = await db.query(
      `SELECT test_id FROM test_parameter_assignments WHERE tenant_id = $1 AND parameter_id = $2`,
      [tenantId, parameterId]
    );
    for (const row of assignedTests.rows as Array<{ test_id: string }>) {
      await validateTestFormulas(tenantId, row.test_id, {
        id: parameterId,
        name,
        formulaAlias,
        formula
      });
    }

    const result = await db.query(
      `UPDATE parameters SET
         name = $3, unit = $4, value_type = $5, input_type = $6,
         formula = $7, formula_alias = $8, dropdown_options = $9::jsonb,
         critical_low = $10, critical_high = $11, methodology = $12, analyzer_code = $13,
         reference_text = $14, updated_at = NOW()
       WHERE tenant_id = $1 AND id = $2
       RETURNING *`,
      [
        tenantId,
        parameterId,
        name,
        unit,
        valueType,
        inputType,
        formula,
        formulaAlias,
        JSON.stringify(input.dropdownOptions ?? existing.dropdownOptions),
        input.criticalLow !== undefined ? input.criticalLow : existing.criticalLow,
        input.criticalHigh !== undefined ? input.criticalHigh : existing.criticalHigh,
        input.methodology !== undefined ? input.methodology : existing.methodology,
        input.analyzerCode !== undefined ? input.analyzerCode : existing.analyzerCode,
        input.referenceText !== undefined ? input.referenceText : existing.referenceText
      ]
    );
    return mapParameterRow(result.rows[0]);
  },

  async getTestStudio(tenantId: string, testId: string): Promise<TestStudioPayload | null> {
    ensurePg();
    const testRow = await db.query(
      `SELECT t.*, d.name AS department_name
       FROM tests t
       JOIN departments d ON d.id = t.department_id AND d.tenant_id = t.tenant_id
       WHERE t.tenant_id = $1 AND t.id = $2`,
      [tenantId, testId]
    );
    if (!testRow.rows[0]) return null;

    const t = testRow.rows[0];
    // H11: Tenant-scoped join
    const params = await db.query(
      `SELECT p.*, a.id AS assignment_id, a.test_id, a.sort_index
       FROM test_parameter_assignments a
       JOIN parameters p ON p.id = a.parameter_id AND p.tenant_id = a.tenant_id
       WHERE a.tenant_id = $1 AND a.test_id = $2
       ORDER BY a.sort_index ASC, p.name ASC`,
      [tenantId, testId]
    );

    const paramIds = (params.rows as Array<{ id: string }>).map((r) => r.id);
    const [sharing, rangesByParam] = await Promise.all([
      listOtherTestsSharingParameters(tenantId, testId, paramIds),
      this.listRangesForParameters(tenantId, paramIds)
    ]);
    const parameters = params.rows.map((row) => {
      const detail = mapParameterRow(row);
      return {
        id: detail.id,
        assignmentId: row.assignment_id as string,
        testId: row.test_id as string,
        name: detail.name,
        unit: detail.unit,
        valueType: detail.valueType,
        inputType: detail.inputType,
        formula: detail.formula,
        formulaAlias: detail.formulaAlias,
        dropdownOptions: detail.dropdownOptions,
        criticalLow: detail.criticalLow,
        criticalHigh: detail.criticalHigh,
        methodology: detail.methodology,
        analyzerCode: detail.analyzerCode,
        referenceText: detail.referenceText,
        ranges: rangesByParam.get(detail.id) ?? [],
        sharedWithTests: sharing.get(detail.id) ?? []
      };
    });

    return {
      test: mapTestRow(t),
      departmentName: t.department_name as string,
      parameters
    };
  },

  async createParameterForTest(
    tenantId: string,
    testId: string,
    input: {
      name: string;
      unit?: string | null;
      inputType?: ParameterInputType;
      formula?: string | null;
      formulaAlias?: string | null;
      dropdownOptions?: string[];
      criticalLow?: number | null;
      criticalHigh?: number | null;
      methodology?: string | null;
      analyzerCode?: string | null;
      referenceText?: string | null;
      sortIndex?: number;
      reuseExisting?: boolean;
      ranges?: Array<Omit<ParameterNormalRangeRule, "id">>;
    }
  ): Promise<ParameterDetail> {
    ensurePg();
    // H11: Verify test belongs to tenant
    await assertTestOwned(tenantId, testId);

    const derived = input.ranges?.length
      ? deriveCriticalLimitsFromRanges(input.ranges, input.criticalLow ?? null, input.criticalHigh ?? null)
      : { criticalLow: input.criticalLow ?? null, criticalHigh: input.criticalHigh ?? null };

    if (input.ranges?.length) {
      validateRangesAndCriticals(input.ranges, derived.criticalLow, derived.criticalHigh);
    }

    // M4: `reuseExisting` starts from an existing definition (same name+unit in this lab). If that
    // parameter belongs to another test, this test gets its own copy so the two stay independent.
    let parameter: ParameterDetail | null = null;
    if (input.reuseExisting) {
      const existing = await db.query(
        `SELECT p.*, EXISTS (
           SELECT 1 FROM test_parameter_assignments a
           WHERE a.tenant_id = p.tenant_id AND a.parameter_id = p.id AND a.test_id = $4
         ) AS on_this_test
         FROM parameters p
         WHERE p.tenant_id = $1 AND LOWER(p.name) = LOWER($2) AND COALESCE(LOWER(p.unit), '') = COALESCE(LOWER($3), '')
         ORDER BY on_this_test DESC
         LIMIT 1`,
        [tenantId, input.name.trim(), input.unit?.trim() ?? null, testId]
      );
      const row = existing.rows[0] as (Record<string, unknown> & { on_this_test: boolean }) | undefined;
      if (row?.on_this_test) {
        parameter = mapParameterRow(row);
      } else if (row) {
        const copyId = await db.transaction((client) => cloneParameter(client, tenantId, row.id as string));
        parameter = await this.getParameterById(tenantId, copyId);
      }
    }

    const formulaAlias = (input.formulaAlias?.trim() || aliasFromParameterName(input.name.trim()));
    // H6: Validate formula & alias uniqueness before persisting
    await validateTestFormulas(tenantId, testId, {
      id: parameter?.id ?? "__new__",
      name: input.name.trim(),
      formulaAlias,
      formula: input.formula?.trim() || null
    });

    if (!parameter) {
      parameter = await this.createParameter(tenantId, {
        ...input,
        criticalLow: derived.criticalLow,
        criticalHigh: derived.criticalHigh
      });
    }

    await this.assignParameterToTest(tenantId, {
      testId,
      parameterId: parameter.id,
      ...(input.sortIndex != null ? { sortIndex: input.sortIndex } : {})
    });
    if (input.ranges?.length) {
      await this.replaceRangesForParameter(tenantId, parameter.id, input.ranges);
    }
    return parameter;
  },

  async saveParameterStudio(
    tenantId: string,
    parameterId: string,
    input: {
      parameter?: Partial<{
        name: string;
        unit: string | null;
        inputType: ParameterInputType;
        formula: string | null;
        formulaAlias: string | null;
        dropdownOptions: string[];
        criticalLow: number | null;
        criticalHigh: number | null;
        methodology: string | null;
        analyzerCode: string | null;
        referenceText: string | null;
      }>;
      ranges?: Array<Omit<ParameterNormalRangeRule, "id">>;
      /** Test being edited. Unless `applyToAllTests`, a shared parameter is copied for this test first. */
      testId?: string;
      applyToAllTests?: boolean;
    }
  ): Promise<ParameterDetail> {
    if (input.testId && !input.applyToAllTests) {
      const testId = input.testId;
      await assertTestOwned(tenantId, testId);
      parameterId = await db.transaction((client) => detachParameterForTest(client, tenantId, testId, parameterId));
    }
    const existing = await this.getParameterById(tenantId, parameterId);
    if (!existing) {
      throw new AppError("Parameter not found", HTTP_STATUS.NOT_FOUND, "PARAMETER_NOT_FOUND");
    }
    const rawCritLow =
      input.parameter?.criticalLow !== undefined ? input.parameter.criticalLow : existing.criticalLow;
    const rawCritHigh =
      input.parameter?.criticalHigh !== undefined ? input.parameter.criticalHigh : existing.criticalHigh;

    const derived = input.ranges?.length
      ? deriveCriticalLimitsFromRanges(input.ranges, rawCritLow, rawCritHigh)
      : { criticalLow: rawCritLow, criticalHigh: rawCritHigh };

    if (input.ranges) {
      validateRangesAndCriticals(input.ranges, derived.criticalLow, derived.criticalHigh);
    }

    const parameterPatch =
      input.parameter || derived.criticalLow !== existing.criticalLow || derived.criticalHigh !== existing.criticalHigh
        ? {
            ...(input.parameter ?? {}),
            criticalLow: derived.criticalLow,
            criticalHigh: derived.criticalHigh
          }
        : undefined;

    const updated = parameterPatch ? await this.updateParameter(tenantId, parameterId, parameterPatch, existing) : existing;

    if (input.ranges) {
      await this.replaceRangesForParameter(tenantId, parameterId, input.ranges, updated);
    }
    return updated;
  },

  async listParametersForTest(tenantId: string, testId: string): Promise<TestParameter[]> {
    ensurePg();
    const result = await db.query(
      `SELECT
         p.id AS parameter_id,
         a.id AS assignment_id,
         a.test_id,
         p.name,
         p.unit,
         p.value_type,
         p.input_type
       FROM test_parameter_assignments a
       JOIN parameters p ON p.id = a.parameter_id AND p.tenant_id = a.tenant_id
       WHERE a.tenant_id = $1 AND a.test_id = $2
       ORDER BY a.sort_index ASC, p.name ASC`,
      [tenantId, testId]
    );
    return result.rows.map(
      (r: {
        parameter_id: string;
        assignment_id: string;
        test_id: string;
        name: string;
        unit: string | null;
        value_type: "NUMERIC" | "TEXT";
        input_type: ParameterInputType;
      }) => ({
        id: r.parameter_id,
        assignmentId: r.assignment_id,
        testId: r.test_id,
        name: r.name,
        unit: r.unit,
        valueType: r.value_type,
        inputType: r.input_type
      })
    );
  },

  async assignParameterToTest(
    tenantId: string,
    input: { testId: string; parameterId: string; sortIndex?: number }
  ): Promise<void> {
    ensurePg();
    // H11: Verify both test and parameter belong to tenant
    await assertTestOwned(tenantId, input.testId);
    await assertParameterOwned(tenantId, input.parameterId);
    const sortIndex = Number.isInteger(input.sortIndex) ? (input.sortIndex as number) : 0;
    await db.transaction(async (client) => {
      // A parameter already used by another test is copied, so each test keeps its own configuration.
      const usedElsewhere = await client.query(
        `SELECT 1 FROM test_parameter_assignments
         WHERE tenant_id = $1 AND parameter_id = $2 AND test_id <> $3
           AND NOT EXISTS (
             SELECT 1 FROM test_parameter_assignments
             WHERE tenant_id = $1 AND parameter_id = $2 AND test_id = $3
           )
         LIMIT 1`,
        [tenantId, input.parameterId, input.testId]
      );
      const parameterId = usedElsewhere.rows.length
        ? await cloneParameter(client, tenantId, input.parameterId)
        : input.parameterId;
      await client.query(
        `INSERT INTO test_parameter_assignments (id, tenant_id, test_id, parameter_id, sort_index)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (tenant_id, test_id, parameter_id) DO UPDATE SET
           sort_index = EXCLUDED.sort_index,
           updated_at = NOW()`,
        [randomUUID(), tenantId, input.testId, parameterId, sortIndex]
      );
    });
  },

  async unassignParameterFromTest(tenantId: string, input: { testId: string; parameterId: string }): Promise<void> {
    ensurePg();
    await db.query(
      `DELETE FROM test_parameter_assignments WHERE tenant_id = $1 AND test_id = $2 AND parameter_id = $3`,
      [tenantId, input.testId, input.parameterId]
    );
  },

  async listRangesForParameters(
    tenantId: string,
    parameterIds: string[]
  ): Promise<Map<string, ParameterNormalRangeRule[]>> {
    const out = new Map<string, ParameterNormalRangeRule[]>();
    if (parameterIds.length === 0) return out;
    ensurePg();
    const result = await db.query(
      `SELECT id, parameter_id, gender, age_min, age_max, age_min_days, age_max_days, normal_min, normal_max
       FROM parameter_normal_ranges
       WHERE tenant_id = $1 AND parameter_id = ANY($2::uuid[])
       ORDER BY gender ASC, COALESCE(age_min_days, age_min * 365) ASC NULLS FIRST, COALESCE(age_max_days, age_max * 365) ASC NULLS LAST`,
      [tenantId, parameterIds]
    );
    for (const r of result.rows as Array<{
      id: string;
      parameter_id: string;
      gender: string;
      age_min: number | null;
      age_max: number | null;
      age_min_days: number | null;
      age_max_days: number | null;
      normal_min: string | number | null;
      normal_max: string | number | null;
    }>) {
      const list = out.get(r.parameter_id) ?? [];
      list.push({
        id: r.id,
        gender: r.gender as ParameterNormalRangeRule["gender"],
        ageMin: r.age_min,
        ageMax: r.age_max,
        ageMinDays: r.age_min_days,
        ageMaxDays: r.age_max_days,
        normalMin: r.normal_min == null ? null : Number(r.normal_min),
        normalMax: r.normal_max == null ? null : Number(r.normal_max)
      });
      out.set(r.parameter_id, list);
    }
    return out;
  },

  async listRangesForParameter(tenantId: string, parameterId: string): Promise<ParameterNormalRangeRule[]> {
    const map = await this.listRangesForParameters(tenantId, [parameterId]);
    return map.get(parameterId) ?? [];
  },

  async replaceRangesForParameter(
    tenantId: string,
    parameterId: string,
    rules: Array<Omit<ParameterNormalRangeRule, "id">>,
    preloadedParam?: ParameterDetail
  ): Promise<void> {
    ensurePg();
    if (!preloadedParam) {
      await assertParameterOwned(tenantId, parameterId);
    }
    const param = preloadedParam ?? (await this.getParameterById(tenantId, parameterId));
    // M1: Validate ranges & criticals
    validateRangesAndCriticals(rules, param?.criticalLow ?? null, param?.criticalHigh ?? null);

    await db.transaction(async (client) => {
      await client.query(`DELETE FROM parameter_normal_ranges WHERE tenant_id = $1 AND parameter_id = $2`, [
        tenantId,
        parameterId
      ]);

      if (rules.length === 0) return;

      const values: unknown[] = [];
      const tuples: string[] = [];
      rules.forEach((rule, idx) => {
        const base = idx * 10;
        tuples.push(
          `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6},$${base + 7},$${base + 8},$${base + 9},$${base + 10})`
        );
        values.push(
          randomUUID(),
          tenantId,
          parameterId,
          rule.gender,
          rule.ageMin != null ? Math.floor(rule.ageMin) : null,
          rule.ageMax != null ? Math.ceil(rule.ageMax) : null,
          toDays(rule.ageMin, rule.ageMinDays),
          toDays(rule.ageMax, rule.ageMaxDays),
          rule.normalMin,
          rule.normalMax
        );
      });

      await client.query(
        `INSERT INTO parameter_normal_ranges
         (id, tenant_id, parameter_id, gender, age_min, age_max, age_min_days, age_max_days, normal_min, normal_max)
         VALUES ${tuples.join(",")}`,
        values
      );
    });
  }
};
