import { Router } from "express";
import { authenticate } from "../../common/middleware/auth.middleware";
import { attachUserPermissions, requirePermission } from "../../common/middleware/permission.middleware";
import { requireTenant } from "../../common/middleware/tenant.middleware";
import { validate } from "../../common/middleware/validate.middleware";
import { evaluateReportParameters, getActiveReportTemplateForPatient } from "./report.controller";
import { activeTemplateQuerySchema, evaluateReportParametersSchema } from "./reportTemplates.validation";

/**
 * Report template helpers only. Report PDFs are produced exclusively by the NABL engine
 * (/api/reports) from pathologist-verified results; there is no client-supplied report generator.
 */
const reportRouter = Router();

const authed = [authenticate, attachUserPermissions, requireTenant] as const;

reportRouter.get(
  "/templates/active",
  ...authed,
  requirePermission("RESULT_ENTRY", "PATHOLOGIST_VERIFY", "SETTINGS_MANAGE"),
  validate(activeTemplateQuerySchema),
  getActiveReportTemplateForPatient
);
reportRouter.post(
  "/evaluate",
  ...authed,
  requirePermission("RESULT_ENTRY", "PATHOLOGIST_VERIFY", "SETTINGS_MANAGE"),
  validate(evaluateReportParametersSchema),
  evaluateReportParameters
);

export { reportRouter };
