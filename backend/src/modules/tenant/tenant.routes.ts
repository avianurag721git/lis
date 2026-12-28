import { Router } from "express";
import { validate } from "../../common/middleware/validate.middleware";
import { authenticate } from "../../common/middleware/auth.middleware";
import { requireSuperAdmin } from "../../common/middleware/rbac.middleware";
import { requireTenant } from "../../common/middleware/tenant.middleware";
import { createTenant, getTenantConfig, listLoginTenants, updateTenantConfig, uploadTenantLogo } from "./tenant.controller";
import { createTenantSchema, updateTenantConfigSchema, uploadLogoSchema } from "./tenant.validation";
import { attachUserPermissions, requirePermission } from "../../common/middleware/permission.middleware";
import { acknowledgeOnboardingStep, completeOnboarding, getOnboardingStatus } from "./onboarding.controller";
import { acknowledgeOnboardingSchema } from "./onboarding.validation";

const tenantRouter = Router();
const settingsManager = [authenticate, attachUserPermissions, requireTenant, requirePermission("SETTINGS_MANAGE")] as const;

/** Public list of active labs for the login screen (id + display name only). */
tenantRouter.get("/", listLoginTenants);
/** Creating a lab is a platform action. */
tenantRouter.post("/", authenticate, requireSuperAdmin, validate(createTenantSchema), createTenant);
tenantRouter.get("/config", authenticate, requireTenant, getTenantConfig);
tenantRouter.put("/config", authenticate, requireTenant, validate(updateTenantConfigSchema), updateTenantConfig);
tenantRouter.post("/logo-upload", ...settingsManager, validate(uploadLogoSchema), uploadTenantLogo);
tenantRouter.get("/onboarding", ...settingsManager, getOnboardingStatus);
tenantRouter.post(
  "/onboarding/acknowledge",
  ...settingsManager,
  validate(acknowledgeOnboardingSchema),
  acknowledgeOnboardingStep
);
tenantRouter.post("/onboarding/complete", ...settingsManager, completeOnboarding);

export { tenantRouter };
