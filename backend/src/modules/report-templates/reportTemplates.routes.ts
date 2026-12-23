import { Router } from "express";
import { authenticate } from "../../common/middleware/auth.middleware";
import { attachUserPermissions, requirePermission } from "../../common/middleware/permission.middleware";
import { authorize } from "../../common/middleware/rbac.middleware";
import { requireTenant } from "../../common/middleware/tenant.middleware";
import { validate } from "../../common/middleware/validate.middleware";
import {
  createTemplateHandler,
  duplicateTemplateHandler,
  getTemplateHandler,
  getTemplateVersionHandler,
  labLayoutHandler,
  listTemplatesHandler,
  publishVersionHandler,
  setDefaultTemplateHandler,
  setTemplateStatusHandler,
  updateTemplateHandler
} from "./reportTemplates.controller";
import {
  createTemplateSchema,
  duplicateTemplateSchema,
  listTemplatesSchema,
  publishVersionSchema,
  setTemplateStatusSchema,
  templateIdSchema,
  templateVersionSchema,
  updateTemplateSchema
} from "./reportTemplates.validation";

const reportTemplatesRouter = Router();
const admin = [
  authenticate,
  attachUserPermissions,
  requireTenant,
  authorize("LAB_MANAGER", "TENANT_ADMIN", "SUPER_ADMIN"),
  requirePermission("SETTINGS_MANAGE")
] as const;

reportTemplatesRouter.get("/", ...admin, validate(listTemplatesSchema), listTemplatesHandler);
reportTemplatesRouter.get("/lab-layout", ...admin, labLayoutHandler);
reportTemplatesRouter.post("/", ...admin, validate(createTemplateSchema), createTemplateHandler);
reportTemplatesRouter.get("/:templateId", ...admin, validate(templateIdSchema), getTemplateHandler);
reportTemplatesRouter.get("/:templateId/versions/:version", ...admin, validate(templateVersionSchema), getTemplateVersionHandler);
reportTemplatesRouter.post("/:templateId/versions", ...admin, validate(publishVersionSchema), publishVersionHandler);
reportTemplatesRouter.patch("/:templateId", ...admin, validate(updateTemplateSchema), updateTemplateHandler);
reportTemplatesRouter.post("/:templateId/duplicate", ...admin, validate(duplicateTemplateSchema), duplicateTemplateHandler);
reportTemplatesRouter.post("/:templateId/status", ...admin, validate(setTemplateStatusSchema), setTemplateStatusHandler);
reportTemplatesRouter.post("/:templateId/default", ...admin, validate(templateIdSchema), setDefaultTemplateHandler);

export { reportTemplatesRouter };
