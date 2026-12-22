import { Router } from "express";
import { authenticate } from "../../common/middleware/auth.middleware";
import { requireTenant } from "../../common/middleware/tenant.middleware";
import { validate } from "../../common/middleware/validate.middleware";
import { evaluateReportParameters, getActiveReportTemplateForPatient } from "./report.controller";
import { activeTemplateQuerySchema, evaluateReportParametersSchema } from "./reportTemplates.validation";

/**
 * Report template helpers only. Report PDFs are produced exclusively by the NABL engine
 * (/api/reports) from pathologist-verified results; there is no client-supplied report generator.
 */
const reportRouter = Router();

reportRouter.get(
  "/templates/active",
  authenticate,
  requireTenant,
  validate(activeTemplateQuerySchema),
  getActiveReportTemplateForPatient
);
reportRouter.post(
  "/evaluate",
  authenticate,
  requireTenant,
  validate(evaluateReportParametersSchema),
  evaluateReportParameters
);

export { reportRouter };
