import { Router } from "express";
import { authenticate } from "../../common/middleware/auth.middleware";
import { requireSuperAdmin } from "../../common/middleware/rbac.middleware";
import { validate } from "../../common/middleware/validate.middleware";
import {
  addTenantUser,
  checkSubdomainAvailability,
  createTenant,
  getOverview,
  getPublicBranding,
  getSystemHealth,
  getTenantDetails,
  listAllUsers,
  listSubscriptions,
  listTenants,
  onboard,
  updateTenant
} from "./saasAdmin.controller";
import {
  addTenantUserSchema,
  createTenantAdminSchema,
  onboardSchema,
  publicBrandingSchema,
  tenantParamSchema,
  updateTenantAdminSchema
} from "./saasAdmin.validation";

const saasAdminRouter = Router();

/** Platform-only gate for every route that touches more than one tenant. */
const platformOnly = [authenticate, requireSuperAdmin] as const;

/** Public: branding for a lab's login page and subdomain availability (no sensitive data). */
saasAdminRouter.get("/branding/:subdomain", validate(publicBrandingSchema), getPublicBranding);
saasAdminRouter.get("/subdomain-check", checkSubdomainAvailability);

/** Platform administration. Onboarding a new lab is a platform action, not self-service. */
saasAdminRouter.post("/onboard", ...platformOnly, validate(onboardSchema), onboard);
saasAdminRouter.get("/overview", ...platformOnly, getOverview);
saasAdminRouter.get("/tenants", ...platformOnly, listTenants);
saasAdminRouter.get("/tenants/:tenantId/details", ...platformOnly, validate(tenantParamSchema), getTenantDetails);
saasAdminRouter.post("/tenants/:tenantId/users", ...platformOnly, validate(addTenantUserSchema), addTenantUser);
saasAdminRouter.get("/users", ...platformOnly, listAllUsers);
saasAdminRouter.get("/subscriptions", ...platformOnly, listSubscriptions);
saasAdminRouter.get("/system-health", ...platformOnly, getSystemHealth);
saasAdminRouter.post("/tenants", ...platformOnly, validate(createTenantAdminSchema), createTenant);
saasAdminRouter.patch(
  "/tenants/:tenantId",
  ...platformOnly,
  validate(updateTenantAdminSchema),
  updateTenant
);

export { saasAdminRouter };
