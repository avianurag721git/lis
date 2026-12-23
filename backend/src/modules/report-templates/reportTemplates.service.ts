import { randomUUID } from "crypto";
import { db, DbClient } from "../../database/postgres";
import { env } from "../../config/env";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { auditService } from "../audit/audit.service";
import { parseReportLayout, type ReportLayoutConfig } from "../saas/reportLayout.types";
import { tenantService } from "../tenant/tenant.service";

/**
 * Named report templates with immutable versions.
 *
 * - Editing a template publishes a new version; earlier versions are never changed (DB trigger), so a
 *   report issued with version N can always be traced back to exactly what was configured.
 * - Status: DRAFT → ACTIVE ⇄ INACTIVE → ARCHIVED. Only ACTIVE templates are used for new reports.
 * - Applicability: a template with departments applies to reports whose tests all belong to those
 *   departments; otherwise the tenant default (one ACTIVE template) is used.
 * - Templates control layout only. The signer printed on a report always comes from the pathologist who
 *   verified the results, never from the template or the person who configured it.
 */

export type ReportMode = "STANDARD" | "DETAILED";
export type TemplateStatus = "DRAFT" | "ACTIVE" | "INACTIVE" | "ARCHIVED";

export type ReportTemplateSummary = {
  id: string;
  name: string;
  description: string;
  status: TemplateStatus;
  isDefault: boolean;
  departmentIds: string[];
  currentVersion: number;
  reportMode: ReportMode;
  createdAt: string;
  updatedAt: string;
};

export type ReportTemplateVersion = {
  id: string;
  version: number;
  reportMode: ReportMode;
  layout: ReportLayoutConfig;
  changeNote: string;
  createdByUserId: string;
  createdByName: string | null;
  createdAt: string;
};

export type ReportTemplateDetail = ReportTemplateSummary & {
  layout: ReportLayoutConfig;
  currentVersionId: string;
  versions: Array<Omit<ReportTemplateVersion, "layout">>;
  issuedReportCount: number;
};

export type ResolvedReportTemplate = {
  templateId: string | null;
  templateVersionId: string | null;
  templateName: string | null;
  layout: ReportLayoutConfig;
  reportMode: ReportMode;
};

const ensurePg = (): void => {
  if (!env.databaseUrl) {
    throw new AppError("Database not configured", HTTP_STATUS.INTERNAL_SERVER_ERROR, "DB_NOT_CONFIGURED");
  }
};

const iso = (v: unknown): string => new Date(String(v)).toISOString();

const departmentIdsOf = (raw: unknown): string[] => (Array.isArray(raw) ? raw.map(String) : []);

const SUMMARY_SQL = `SELECT t.*, v.report_mode
  FROM report_layout_templates t
  JOIN report_layout_template_versions v
    ON v.tenant_id = t.tenant_id AND v.template_id = t.id AND v.version = t.current_version`;

const mapSummary = (r: Record<string, unknown>): ReportTemplateSummary => ({
  id: String(r.id),
  name: String(r.name),
  description: String(r.description ?? ""),
  status: r.status as TemplateStatus,
  isDefault: Boolean(r.is_default),
  departmentIds: departmentIdsOf(r.department_ids),
  currentVersion: Number(r.current_version),
  reportMode: r.report_mode as ReportMode,
  createdAt: iso(r.created_at),
  updatedAt: iso(r.updated_at)
});

const nameTaken = (err: unknown): boolean => (err as { code?: string }).code === "23505";

const lockTemplate = async (client: DbClient, tenantId: string, templateId: string) => {
  const row = (
    await client.query(`SELECT * FROM report_layout_templates WHERE tenant_id = $1 AND id = $2 FOR UPDATE`, [
      tenantId,
      templateId
    ])
  ).rows[0];
  if (!row) throw new AppError("Report template not found", HTTP_STATUS.NOT_FOUND, "TEMPLATE_NOT_FOUND");
  return row as { id: string; status: TemplateStatus; is_default: boolean; current_version: number; name: string };
};

const assertDepartments = async (client: DbClient, tenantId: string, departmentIds: string[]): Promise<void> => {
  if (departmentIds.length === 0) return;
  const found = (
    await client.query(`SELECT id FROM departments WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, departmentIds])
  ).rows.length;
  if (found !== new Set(departmentIds).size) {
    throw new AppError("One or more departments do not exist in this lab", HTTP_STATUS.BAD_REQUEST, "INVALID_DEPARTMENT");
  }
};

const insertVersion = async (
  client: DbClient,
  tenantId: string,
  templateId: string,
  version: number,
  input: { reportMode: ReportMode; layout: unknown; changeNote: string },
  userId: string
): Promise<string> => {
  const id = randomUUID();
  await client.query(
    `INSERT INTO report_layout_template_versions
       (id, tenant_id, template_id, version, report_mode, layout, change_note, created_by_user_id)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)`,
    [id, tenantId, templateId, version, input.reportMode, JSON.stringify(parseReportLayout(input.layout)), input.changeNote, userId]
  );
  return id;
};

const audit = (
  tenantId: string,
  userId: string,
  action: "CREATE" | "UPDATE",
  templateId: string,
  metadata: Record<string, unknown>
): void => {
  auditService.log({ userId, tenantId, action, entity: "ReportTemplate", entityId: templateId, metadata });
};

export const reportLayoutTemplatesService = {
  async list(tenantId: string, opts: { includeArchived?: boolean } = {}): Promise<ReportTemplateSummary[]> {
    ensurePg();
    const rows = await db.query(
      `${SUMMARY_SQL} WHERE t.tenant_id = $1 ${opts.includeArchived ? "" : "AND t.status <> 'ARCHIVED'"}
       ORDER BY t.is_default DESC, t.status = 'ACTIVE' DESC, lower(t.name)`,
      [tenantId]
    );
    return rows.rows.map(mapSummary);
  },

  async get(tenantId: string, templateId: string): Promise<ReportTemplateDetail> {
    ensurePg();
    const row = (await db.query(`${SUMMARY_SQL} WHERE t.tenant_id = $1 AND t.id = $2`, [tenantId, templateId])).rows[0];
    if (!row) throw new AppError("Report template not found", HTTP_STATUS.NOT_FOUND, "TEMPLATE_NOT_FOUND");
    const [versions, issued] = await Promise.all([
      db.query(
        `SELECT v.id, v.version, v.report_mode, v.layout, v.change_note, v.created_by_user_id, v.created_at, u.name AS created_by_name
         FROM report_layout_template_versions v
         LEFT JOIN auth_users u ON u.id::text = v.created_by_user_id AND u.tenant_id = v.tenant_id
         WHERE v.tenant_id = $1 AND v.template_id = $2
         ORDER BY v.version DESC`,
        [tenantId, templateId]
      ),
      db.query(
        `SELECT COUNT(*)::int AS c FROM report_verifications rv
         JOIN report_layout_template_versions v ON v.id = rv.template_version_id
         WHERE rv.tenant_id = $1 AND v.template_id = $2`,
        [tenantId, templateId]
      )
    ]);
    const current = versions.rows.find((v) => Number(v.version) === Number(row.current_version));
    if (!current) throw new AppError("Template version missing", HTTP_STATUS.INTERNAL_SERVER_ERROR, "TEMPLATE_VERSION_MISSING");
    return {
      ...mapSummary(row),
      layout: parseReportLayout(current.layout),
      currentVersionId: String(current.id),
      issuedReportCount: Number(issued.rows[0]?.c ?? 0),
      versions: versions.rows.map((v) => ({
        id: String(v.id),
        version: Number(v.version),
        reportMode: v.report_mode as ReportMode,
        changeNote: String(v.change_note ?? ""),
        createdByUserId: String(v.created_by_user_id),
        createdByName: (v.created_by_name as string | null) ?? null,
        createdAt: iso(v.created_at)
      }))
    };
  },

  async getVersion(tenantId: string, templateId: string, version: number): Promise<ReportTemplateVersion> {
    ensurePg();
    const v = (
      await db.query(
        `SELECT v.*, u.name AS created_by_name FROM report_layout_template_versions v
         LEFT JOIN auth_users u ON u.id::text = v.created_by_user_id AND u.tenant_id = v.tenant_id
         WHERE v.tenant_id = $1 AND v.template_id = $2 AND v.version = $3`,
        [tenantId, templateId, version]
      )
    ).rows[0];
    if (!v) throw new AppError("Template version not found", HTTP_STATUS.NOT_FOUND, "TEMPLATE_VERSION_NOT_FOUND");
    return {
      id: String(v.id),
      version: Number(v.version),
      reportMode: v.report_mode as ReportMode,
      layout: parseReportLayout(v.layout),
      changeNote: String(v.change_note ?? ""),
      createdByUserId: String(v.created_by_user_id),
      createdByName: (v.created_by_name as string | null) ?? null,
      createdAt: iso(v.created_at)
    };
  },

  /** The lab's current single layout (tenant settings), used to seed the first template of an existing lab. */
  async currentLabLayout(tenantId: string): Promise<{ layout: ReportLayoutConfig; reportMode: ReportMode }> {
    const config = await tenantService.resolveTenantConfiguration(tenantId);
    return {
      layout: parseReportLayout(config.branding?.reportLayout ?? null),
      reportMode: config.reportTemplate === "DETAILED" ? "DETAILED" : "STANDARD"
    };
  },

  async create(
    tenantId: string,
    userId: string,
    input: {
      name: string;
      description?: string;
      reportMode?: ReportMode;
      layout?: unknown;
      departmentIds?: string[];
      startFrom?: "BLANK" | "LAB_LAYOUT";
    }
  ): Promise<ReportTemplateDetail> {
    ensurePg();
    const seed =
      input.layout !== undefined
        ? { layout: input.layout, reportMode: input.reportMode ?? "STANDARD" }
        : input.startFrom === "LAB_LAYOUT"
          ? await this.currentLabLayout(tenantId)
          : { layout: null, reportMode: input.reportMode ?? "STANDARD" };
    const id = randomUUID();
    const departmentIds = [...new Set(input.departmentIds ?? [])];
    try {
      await db.transaction(async (client) => {
        await assertDepartments(client, tenantId, departmentIds);
        await client.query(
          `INSERT INTO report_layout_templates (id, tenant_id, name, description, status, is_default, department_ids, current_version, created_by_user_id)
           VALUES ($1,$2,$3,$4,'DRAFT',FALSE,$5::jsonb,1,$6)`,
          [id, tenantId, input.name.trim(), input.description?.trim() ?? "", JSON.stringify(departmentIds), userId]
        );
        await insertVersion(
          client,
          tenantId,
          id,
          1,
          { reportMode: input.reportMode ?? seed.reportMode, layout: seed.layout, changeNote: "Created" },
          userId
        );
      });
    } catch (err) {
      if (nameTaken(err)) {
        throw new AppError("A template with this name already exists", HTTP_STATUS.CONFLICT, "TEMPLATE_NAME_TAKEN");
      }
      throw err;
    }
    audit(tenantId, userId, "CREATE", id, { name: input.name.trim(), startFrom: input.startFrom ?? "BLANK" });
    return this.get(tenantId, id);
  },

  async duplicate(tenantId: string, userId: string, templateId: string, name: string): Promise<ReportTemplateDetail> {
    const source = await this.get(tenantId, templateId);
    const copy = await this.create(tenantId, userId, {
      name,
      description: source.description,
      reportMode: source.reportMode,
      layout: source.layout,
      departmentIds: source.departmentIds
    });
    audit(tenantId, userId, "CREATE", copy.id, { duplicatedFrom: templateId, sourceVersion: source.currentVersion });
    return copy;
  },

  /** Publishes a new immutable version. Reports issued earlier keep pointing at their version. */
  async publishVersion(
    tenantId: string,
    userId: string,
    templateId: string,
    input: { reportMode: ReportMode; layout: unknown; changeNote: string; expectedVersion?: number }
  ): Promise<ReportTemplateDetail> {
    ensurePg();
    const next = await db.transaction(async (client) => {
      const t = await lockTemplate(client, tenantId, templateId);
      if (t.status === "ARCHIVED") {
        throw new AppError("Archived templates cannot be edited", HTTP_STATUS.CONFLICT, "TEMPLATE_ARCHIVED");
      }
      if (input.expectedVersion !== undefined && input.expectedVersion !== Number(t.current_version)) {
        throw new AppError(
          `Someone else saved version ${t.current_version} while you were editing. Reload and re-apply your changes.`,
          HTTP_STATUS.CONFLICT,
          "TEMPLATE_VERSION_CONFLICT"
        );
      }
      const version = Number(t.current_version) + 1;
      await insertVersion(client, tenantId, templateId, version, input, userId);
      await client.query(
        `UPDATE report_layout_templates SET current_version = $3, updated_at = NOW() WHERE tenant_id = $1 AND id = $2`,
        [tenantId, templateId, version]
      );
      return version;
    });
    audit(tenantId, userId, "UPDATE", templateId, { publishedVersion: next, changeNote: input.changeNote });
    return this.get(tenantId, templateId);
  },

  async updateDetails(
    tenantId: string,
    userId: string,
    templateId: string,
    input: { name?: string; description?: string; departmentIds?: string[] }
  ): Promise<ReportTemplateDetail> {
    ensurePg();
    try {
      await db.transaction(async (client) => {
        const t = await lockTemplate(client, tenantId, templateId);
        if (t.status === "ARCHIVED") {
          throw new AppError("Archived templates cannot be edited", HTTP_STATUS.CONFLICT, "TEMPLATE_ARCHIVED");
        }
        if (input.departmentIds) await assertDepartments(client, tenantId, input.departmentIds);
        await client.query(
          `UPDATE report_layout_templates
           SET name = COALESCE($3, name), description = COALESCE($4, description),
               department_ids = COALESCE($5::jsonb, department_ids), updated_at = NOW()
           WHERE tenant_id = $1 AND id = $2`,
          [
            tenantId,
            templateId,
            input.name?.trim() ?? null,
            input.description?.trim() ?? null,
            input.departmentIds ? JSON.stringify([...new Set(input.departmentIds)]) : null
          ]
        );
      });
    } catch (err) {
      if (nameTaken(err)) {
        throw new AppError("A template with this name already exists", HTTP_STATUS.CONFLICT, "TEMPLATE_NAME_TAKEN");
      }
      throw err;
    }
    audit(tenantId, userId, "UPDATE", templateId, { changes: input });
    return this.get(tenantId, templateId);
  },

  async setStatus(
    tenantId: string,
    userId: string,
    templateId: string,
    status: "ACTIVE" | "INACTIVE" | "ARCHIVED"
  ): Promise<ReportTemplateDetail> {
    ensurePg();
    const from = await db.transaction(async (client) => {
      const t = await lockTemplate(client, tenantId, templateId);
      if (t.status === status) return t.status;
      if (t.status === "ARCHIVED") {
        throw new AppError("Archived templates cannot be reactivated; duplicate it instead", HTTP_STATUS.CONFLICT, "TEMPLATE_ARCHIVED");
      }
      if (t.is_default && status !== "ACTIVE") {
        throw new AppError(
          "This is the default template. Make another template the default first.",
          HTTP_STATUS.CONFLICT,
          "TEMPLATE_IS_DEFAULT"
        );
      }
      await client.query(
        `UPDATE report_layout_templates SET status = $3, updated_at = NOW() WHERE tenant_id = $1 AND id = $2`,
        [tenantId, templateId, status]
      );
      return t.status;
    });
    if (from !== status) audit(tenantId, userId, "UPDATE", templateId, { status: { from, to: status } });
    return this.get(tenantId, templateId);
  },

  async setDefault(tenantId: string, userId: string, templateId: string): Promise<ReportTemplateDetail> {
    ensurePg();
    const previous = await db.transaction(async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`report-template-default:${tenantId}`]);
      const t = await lockTemplate(client, tenantId, templateId);
      if (t.status !== "ACTIVE") {
        throw new AppError("Activate the template before making it the default", HTTP_STATUS.CONFLICT, "TEMPLATE_NOT_ACTIVE");
      }
      const prev = (
        await client.query(
          `UPDATE report_layout_templates SET is_default = FALSE, updated_at = NOW()
           WHERE tenant_id = $1 AND is_default AND id <> $2 RETURNING id`,
          [tenantId, templateId]
        )
      ).rows[0]?.id as string | undefined;
      await client.query(
        `UPDATE report_layout_templates SET is_default = TRUE, updated_at = NOW() WHERE tenant_id = $1 AND id = $2`,
        [tenantId, templateId]
      );
      return prev ?? null;
    });
    audit(tenantId, userId, "UPDATE", templateId, { isDefault: true, previousDefaultId: previous });
    return this.get(tenantId, templateId);
  },

  /**
   * Template for a new report: an ACTIVE template whose departments cover every department on the
   * report (most specific first), else the ACTIVE default, else the lab's legacy single layout.
   */
  async resolveForReport(tenantId: string, departmentIds: string[]): Promise<ResolvedReportTemplate> {
    ensurePg();
    const wanted = [...new Set(departmentIds)];
    const row = (
      await db.query(
        `SELECT t.id AS template_id, t.name, v.id AS version_id, v.layout, v.report_mode
         FROM report_layout_templates t
         JOIN report_layout_template_versions v
           ON v.tenant_id = t.tenant_id AND v.template_id = t.id AND v.version = t.current_version
         WHERE t.tenant_id = $1 AND t.status = 'ACTIVE'
           AND (
             (jsonb_array_length(t.department_ids) > 0 AND t.department_ids @> $2::jsonb)
             OR t.is_default
           )
         ORDER BY (jsonb_array_length(t.department_ids) > 0 AND t.department_ids @> $2::jsonb) DESC,
                  jsonb_array_length(t.department_ids) ASC, t.updated_at DESC
         LIMIT 1`,
        [tenantId, JSON.stringify(wanted)]
      )
    ).rows[0];
    if (row) {
      return {
        templateId: String(row.template_id),
        templateVersionId: String(row.version_id),
        templateName: String(row.name),
        layout: parseReportLayout(row.layout),
        reportMode: row.report_mode as ReportMode
      };
    }
    const legacy = await this.currentLabLayout(tenantId);
    return { templateId: null, templateVersionId: null, templateName: null, ...legacy };
  }
};
