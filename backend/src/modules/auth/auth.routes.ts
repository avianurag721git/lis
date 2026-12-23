import { NextFunction, Request, Response, Router } from "express";
import {
  authCredentialRateLimiter,
  authSessionRateLimiter
} from "../../common/middleware/rateLimit.middleware";
import { authenticate } from "../../common/middleware/auth.middleware";
import { requireTenant } from "../../common/middleware/tenant.middleware";
import { validate } from "../../common/middleware/validate.middleware";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { hasPermission, normalizeRole } from "./permissions";
import { changePassword, login, logout, me, refresh, register } from "./auth.controller";
import { changePasswordSchema, loginSchema, refreshSchema, registerSchema } from "./auth.validation";

const authRouter = Router();

/**
 * Public signup may only create PATIENT accounts. Any staff role requires an authenticated
 * caller acting inside the same lab: a LAB_MANAGER (or platform SUPER_ADMIN) for a
 * LAB_MANAGER account, and SETTINGS_MANAGE for other staff.
 */
const requireStaffCreator = (req: Request, res: Response, next: NextFunction): void => {
  const role = (req.body as { role?: string } | undefined)?.role;
  if (role === "PATIENT") {
    next();
    return;
  }
  authenticate(req, res, (err?: unknown) => {
    if (err) {
      next(err);
      return;
    }
    const actor = req.authUser;
    const actorRole = actor ? normalizeRole(actor.role) : null;
    const sameTenant = actorRole === "SUPER_ADMIN" || actor?.tenantId === req.tenantId;
    const allowed =
      Boolean(actor) &&
      sameTenant &&
      (role === "LAB_MANAGER"
        ? actorRole === "SUPER_ADMIN" || actorRole === "LAB_MANAGER"
        : actorRole === "SUPER_ADMIN" || actorRole === "LAB_MANAGER" || hasPermission(actor!, "SETTINGS_MANAGE"));
    if (!allowed) {
      next(new AppError("Forbidden: cannot create this account", HTTP_STATUS.FORBIDDEN, "FORBIDDEN"));
      return;
    }
    next();
  });
};

authRouter.post(
  "/register",
  authCredentialRateLimiter,
  requireTenant,
  validate(registerSchema),
  requireStaffCreator,
  register
);
authRouter.post("/login", authCredentialRateLimiter, requireTenant, validate(loginSchema), login);
authRouter.post("/refresh", authSessionRateLimiter, validate(refreshSchema), refresh);
authRouter.get("/me", authenticate, requireTenant, me);
authRouter.post("/logout", authSessionRateLimiter, authenticate, requireTenant, logout);
authRouter.post(
  "/change-password",
  authCredentialRateLimiter,
  authenticate,
  requireTenant,
  validate(changePasswordSchema),
  changePassword
);

export { authRouter };
