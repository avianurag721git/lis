import { Router } from "express";
import { authenticate } from "../../common/middleware/auth.middleware";
import { attachUserPermissions, requirePermission } from "../../common/middleware/permission.middleware";
import { authorize } from "../../common/middleware/rbac.middleware";
import { requireTenant } from "../../common/middleware/tenant.middleware";
import { validate } from "../../common/middleware/validate.middleware";
import {
  createStaffHandler,
  getRoleDefaultsHandler,
  listTenantUsersHandler,
  patchUserPermissionsHandler,
  resetStaffPasswordHandler,
  setStaffActiveHandler,
  updateStaffHandler
} from "./users.controller";
import {
  createStaffSchema,
  patchUserPermissionsSchema,
  roleDefaultsParamsSchema,
  setStaffActiveSchema,
  staffUserParamsSchema,
  updateStaffSchema
} from "./users.validation";

const usersRouter = Router();
const tenantAdmin = authorize("LAB_MANAGER", "TENANT_ADMIN", "SUPER_ADMIN");
const staffManager = [
  authenticate,
  attachUserPermissions,
  requireTenant,
  tenantAdmin,
  requirePermission("SETTINGS_MANAGE")
] as const;

usersRouter.get("/profile", authenticate, attachUserPermissions, (req, res) => {
  res.status(200).json({ profile: req.authUser });
});

usersRouter.get("/", authenticate, attachUserPermissions, requireTenant, tenantAdmin, listTenantUsersHandler);
usersRouter.post("/", ...staffManager, validate(createStaffSchema), createStaffHandler);
usersRouter.patch("/:userId", ...staffManager, validate(updateStaffSchema), updateStaffHandler);
usersRouter.post("/:userId/active", ...staffManager, validate(setStaffActiveSchema), setStaffActiveHandler);
usersRouter.post("/:userId/reset-password", ...staffManager, validate(staffUserParamsSchema), resetStaffPasswordHandler);
usersRouter.get(
  "/role-defaults/:role",
  authenticate,
  attachUserPermissions,
  requireTenant,
  tenantAdmin,
  validate(roleDefaultsParamsSchema),
  getRoleDefaultsHandler
);
usersRouter.patch(
  "/:userId/permissions",
  ...staffManager,
  validate(patchUserPermissionsSchema),
  patchUserPermissionsHandler
);

export { usersRouter };
