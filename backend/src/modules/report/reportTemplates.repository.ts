import { randomUUID } from "crypto";
import { db } from "../../database/postgres";
import { env } from "../../config/env";
import {
  ActiveReportTemplate,
  PatientGender,
  ReportTemplateType,
  TemplateItem
} from "./reportTemplates.types";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";

type TemplateRow = {
  id: string;
  template_type: ReportTemplateType;
  name: string;
  show_reference_range: boolean;
  auto_bold_abnormal: boolean;
  group_by_test: boolean;
};

type TemplateItemRow = {
  parameter_id: string;
  parameter_name: string;
  test_name: string;
  department_name: string;
  unit: string | null;
  sort_index: number;
  show_reference_range_override: boolean | null;
};

type NormalRangeRuleRow = {
  parameter_id: string;
  gender: PatientGender | "ALL";
  age_min: number | null;
  age_max: number | null;
  normal_min: string | number | null;
  normal_max: string | number | null;
};

const ensurePg = (): void => {
  if (!env.databaseUrl) {
    throw new AppError("Database not configured for report templates", HTTP_STATUS.INTERNAL_SERVER_ERROR, "DB_NOT_CONFIGURED");
  }
};

export const reportTemplatesRepository = {
  /**
   * Ensures the two built-in report rendering modes exist for the tenant. This touches only
   * `report_templates`; it never creates departments, tests or parameters.
   */
  async ensureReportTemplateRows(tenantId: string): Promise<void> {
    ensurePg();
    await db.query(
      `INSERT INTO report_templates
         (id, tenant_id, template_type, name, show_reference_range, auto_bold_abnormal, group_by_test)
       VALUES ($1,$2,'STANDARD','Standard Lab Report',TRUE,TRUE,TRUE),
              ($3,$2,'DETAILED','Detailed Lab Report',TRUE,TRUE,TRUE)
       ON CONFLICT (tenant_id, template_type) DO NOTHING`,
      [randomUUID(), tenantId, randomUUID()]
    );
  },

  async getActiveTemplateWithItems(
    tenantId: string,
    templateType: ReportTemplateType
  ): Promise<ActiveReportTemplate> {
    ensurePg();
    await this.ensureReportTemplateRows(tenantId);

    const templateResult = await db.query(
      `SELECT id, template_type, name, show_reference_range, auto_bold_abnormal, group_by_test
       FROM report_templates
       WHERE tenant_id = $1 AND template_type = $2
       LIMIT 1`,
      [tenantId, templateType]
    );
    const templateRow = templateResult.rows[0] as TemplateRow | undefined;
    if (!templateRow) {
      throw new AppError("Active report template not found", HTTP_STATUS.NOT_FOUND, "TEMPLATE_NOT_FOUND");
    }

    /**
     * Core behavior: template includes ALL parameters in the tenant catalog
     * (every department/test/parameter). This makes report generation complete by default.
     *
     * We still keep `report_template_items` for future per-tenant customization,
     * but for now we return the full catalog for best UX and completeness.
     */
    const itemsResult = await db.query(
      `SELECT
         p.id AS parameter_id,
         p.name AS parameter_name,
         t.name AS test_name,
         d.name AS department_name,
         p.unit
       FROM test_parameter_assignments a
       JOIN parameters p ON p.id = a.parameter_id
       JOIN tests t ON t.id = a.test_id
       JOIN departments d ON d.id = t.department_id
       WHERE a.tenant_id = $1
       ORDER BY d.name ASC, t.name ASC, a.sort_index ASC, p.name ASC`,
      [tenantId]
    );

    const rows = itemsResult.rows as Array<Omit<TemplateItemRow, "sort_index" | "show_reference_range_override">>;
    const items: TemplateItem[] = rows.map((r, idx) => ({
      parameterId: r.parameter_id,
      parameterName: r.parameter_name,
      testName: r.test_name,
      departmentName: r.department_name,
      unit: r.unit,
      sortIndex: idx,
      showReferenceRange: templateRow.show_reference_range
    }));

    return {
      templateId: templateRow.id,
      templateType: templateRow.template_type,
      name: templateRow.name,
      showReferenceRange: templateRow.show_reference_range,
      autoBoldAbnormal: templateRow.auto_bold_abnormal,
      groupByTest: templateRow.group_by_test,
      items
    };
  },

  async getNormalRangesForParameters(tenantId: string, parameterIds: string[]): Promise<NormalRangeRuleRow[]> {
    ensurePg();
    if (parameterIds.length === 0) return [];
    const result = await db.query(
      `SELECT parameter_id, gender, age_min, age_max, normal_min, normal_max
       FROM parameter_normal_ranges
       WHERE tenant_id = $1 AND parameter_id = ANY($2::uuid[])`,
      [tenantId, parameterIds]
    );
    return result.rows as NormalRangeRuleRow[];
  }
};

