import { db, DbClient } from "../../database/postgres";
import { logger } from "../../common/logger/logger";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";

const columnCache = new Map<string, string[]>();

/** Column names of `table`, minus `exclude`. Read from the live schema so clones never drop newer columns. */
const copyableColumns = async (q: DbClient, table: string, exclude: string[]): Promise<string[]> => {
  let cols = columnCache.get(table);
  if (!cols) {
    const res = await q.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = $1
       ORDER BY ordinal_position`,
      [table]
    );
    cols = (res.rows as Array<{ column_name: string }>).map((r) => r.column_name);
    columnCache.set(table, cols);
  }
  return cols.filter((c) => !exclude.includes(c));
};

const quoted = (cols: string[]): string => cols.map((c) => `"${c}"`).join(", ");

export type SharingTest = { id: string; name: string };

/** Other tests (besides `testId`) that point at the same parameter record. */
export const listOtherTestsSharingParameters = async (
  tenantId: string,
  testId: string,
  parameterIds: string[]
): Promise<Map<string, SharingTest[]>> => {
  const out = new Map<string, SharingTest[]>();
  if (parameterIds.length === 0) return out;
  const res = await db.query(
    `SELECT a.parameter_id, t.id, t.name
     FROM test_parameter_assignments a
     JOIN tests t ON t.id = a.test_id AND t.tenant_id = a.tenant_id
     WHERE a.tenant_id = $1 AND a.parameter_id = ANY($2::uuid[]) AND a.test_id <> $3
     ORDER BY t.name`,
    [tenantId, parameterIds, testId]
  );
  for (const row of res.rows as Array<{ parameter_id: string; id: string; name: string }>) {
    const list = out.get(row.parameter_id) ?? [];
    list.push({ id: row.id, name: row.name });
    out.set(row.parameter_id, list);
  }
  return out;
};

/** Copies a parameter definition and its reference ranges into a new record; returns the new id. */
export const cloneParameter = async (client: DbClient, tenantId: string, parameterId: string): Promise<string> => {
  const paramCols = await copyableColumns(client, "parameters", ["id", "created_at", "updated_at"]);
  const created = await client.query(
    `INSERT INTO parameters (id, ${quoted(paramCols)})
     SELECT gen_random_uuid(), ${quoted(paramCols)} FROM parameters WHERE tenant_id = $1 AND id = $2
     RETURNING id`,
    [tenantId, parameterId]
  );
  const row = created.rows[0] as { id: string } | undefined;
  if (!row) {
    throw new AppError("Parameter not found", HTTP_STATUS.NOT_FOUND, "PARAMETER_NOT_FOUND");
  }
  const rangeCols = await copyableColumns(client, "parameter_normal_ranges", [
    "id",
    "parameter_id",
    "created_at",
    "updated_at"
  ]);
  await client.query(
    `INSERT INTO parameter_normal_ranges (id, parameter_id, ${quoted(rangeCols)})
     SELECT gen_random_uuid(), $3, ${quoted(rangeCols)} FROM parameter_normal_ranges
     WHERE tenant_id = $1 AND parameter_id = $2`,
    [tenantId, parameterId, row.id]
  );
  return row.id;
};

/**
 * Copy-on-write for a parameter shared by several tests: `testId` gets its own copy (definition,
 * reference ranges, report-template rows) and its results/alerts are moved onto the copy, so later
 * edits for this test no longer change the other tests. Returns the parameter id `testId` now uses
 * (the original id when it was not shared). Must run inside a transaction.
 */
export const detachParameterForTest = async (
  client: DbClient,
  tenantId: string,
  testId: string,
  parameterId: string
): Promise<string> => {
  const links = await client.query(
    `SELECT test_id FROM test_parameter_assignments WHERE tenant_id = $1 AND parameter_id = $2 FOR UPDATE`,
    [tenantId, parameterId]
  );
  const testIds = (links.rows as Array<{ test_id: string }>).map((r) => r.test_id);
  if (!testIds.includes(testId)) {
    throw new AppError("Parameter is not assigned to this test", HTTP_STATUS.NOT_FOUND, "PARAMETER_NOT_IN_TEST");
  }
  if (testIds.length <= 1) return parameterId;

  const newId = await cloneParameter(client, tenantId, parameterId);

  const templateCols = await copyableColumns(client, "report_template_items", [
    "id",
    "parameter_id",
    "created_at",
    "updated_at"
  ]);
  await client.query(
    `INSERT INTO report_template_items (id, parameter_id, ${quoted(templateCols)})
     SELECT gen_random_uuid(), $3, ${quoted(templateCols)} FROM report_template_items
     WHERE tenant_id = $1 AND parameter_id = $2`,
    [tenantId, parameterId, newId]
  );

  await client.query(
    `UPDATE test_parameter_assignments SET parameter_id = $4, updated_at = NOW()
     WHERE tenant_id = $1 AND test_id = $2 AND parameter_id = $3`,
    [tenantId, testId, parameterId, newId]
  );
  await client.query(
    `UPDATE lab_result_entries e SET parameter_id = $4
     FROM lab_results lr
     WHERE lr.id = e.lab_result_id AND lr.tenant_id = e.tenant_id
       AND e.tenant_id = $1 AND lr.test_id = $2 AND e.parameter_id = $3`,
    [tenantId, testId, parameterId, newId]
  );
  await client.query(
    `UPDATE panic_alerts pa SET parameter_id = $4
     FROM lab_results lr
     WHERE lr.id = pa.lab_result_id AND lr.tenant_id = pa.tenant_id
       AND pa.tenant_id = $1 AND lr.test_id = $2 AND pa.parameter_id = $3`,
    [tenantId, testId, parameterId, newId]
  );
  return newId;
};

/**
 * One-time cleanup for catalogs created before parameters were test-owned: every parameter linked
 * to several tests is split so each test owns its copy. The test with the most recorded results keeps
 * the original record. Idempotent — does nothing once no parameter is shared.
 */
export const splitSharedParameters = async (): Promise<number> => {
  const res = await db.query(
    `SELECT a.tenant_id, a.parameter_id, a.test_id,
            (SELECT COUNT(*) FROM lab_result_entries e
               JOIN lab_results lr ON lr.id = e.lab_result_id
              WHERE e.parameter_id = a.parameter_id AND lr.test_id = a.test_id) AS usage
     FROM test_parameter_assignments a
     WHERE (a.tenant_id, a.parameter_id) IN (
       SELECT tenant_id, parameter_id FROM test_parameter_assignments
       GROUP BY tenant_id, parameter_id HAVING COUNT(*) > 1
     )
     ORDER BY a.tenant_id, a.parameter_id, usage DESC, a.created_at ASC, a.test_id ASC`
  );
  const rows = res.rows as Array<{ tenant_id: string; parameter_id: string; test_id: string }>;
  let detached = 0;
  let previousKey = "";
  for (const row of rows) {
    const key = `${row.tenant_id}:${row.parameter_id}`;
    if (key !== previousKey) {
      previousKey = key; // first (most used) test keeps the original record
      continue;
    }
    await db.transaction((client) => detachParameterForTest(client, row.tenant_id, row.test_id, row.parameter_id));
    detached += 1;
  }
  if (detached > 0) {
    logger.info({ detached }, "shared parameters split into test-owned copies");
  }
  return detached;
};
