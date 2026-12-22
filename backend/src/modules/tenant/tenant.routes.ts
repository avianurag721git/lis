import { Router } from "express";
import { validate } from "../../common/middleware/validate.middleware";
import { authenticate } from "../../common/middleware/auth.middleware";
import { requireSuperAdmin } from "../../common/middleware/rbac.middleware";
import { requireTenant } from "../../common/middleware/tenant.middleware";
import { createTenant, getTenantConfig, listLoginTenants, updateTenantConfig } from "./tenant.controller";
import { createTenantSchema, updateTenantConfigSchema } from "./tenant.validation";

const tenantRouter = Router();

/** Public list of active labs for the login screen (id + display name only). */
tenantRouter.get("/", listLoginTenants);
/** Creating a lab is a platform action. */
tenantRouter.post("/", authenticate, requireSuperAdmin, validate(createTenantSchema), createTenant);
tenantRouter.get("/config", authenticate, requireTenant, getTenantConfig);
tenantRouter.put("/config", authenticate, requireTenant, validate(updateTenantConfigSchema), updateTenantConfig);

export { tenantRouter };
