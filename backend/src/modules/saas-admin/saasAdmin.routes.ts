import { Router } from "express";
import { authenticate } from "../../common/middleware/auth.middleware";
import { authorize } from "../../common/middleware/rbac.middleware";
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

/** Public onboarding & branding (no auth) */
saasAdminRouter.post("/onboard", validate(onboardSchema), onboard);
saasAdminRouter.get("/branding/:subdomain", validate(publicBrandingSchema), getPublicBranding);
saasAdminRouter.get("/subdomain-check", checkSubdomainAvailability);

/** Super Admin portal */
saasAdminRouter.get("/overview", authenticate, authorize("SUPER_ADMIN"), getOverview);
saasAdminRouter.get("/tenants", authenticate, authorize("SUPER_ADMIN"), listTenants);
saasAdminRouter.get("/tenants/:tenantId/details", authenticate, authorize("SUPER_ADMIN"), validate(tenantParamSchema), getTenantDetails);
saasAdminRouter.post("/tenants/:tenantId/users", authenticate, authorize("SUPER_ADMIN"), validate(addTenantUserSchema), addTenantUser);
saasAdminRouter.get("/users", authenticate, authorize("SUPER_ADMIN"), listAllUsers);
saasAdminRouter.get("/subscriptions", authenticate, authorize("SUPER_ADMIN"), listSubscriptions);
saasAdminRouter.get("/system-health", authenticate, authorize("SUPER_ADMIN"), getSystemHealth);
saasAdminRouter.post("/tenants", authenticate, authorize("SUPER_ADMIN"), validate(createTenantAdminSchema), createTenant);
saasAdminRouter.patch(
  "/tenants/:tenantId",
  authenticate,
  authorize("SUPER_ADMIN"),
  validate(updateTenantAdminSchema),
  updateTenant
);

export { saasAdminRouter };
