import { NextFunction, Request, Response } from "express";
import { AppError } from "../errors/AppError";
import { HTTP_STATUS } from "../constants/httpStatus";
import { UserRole } from "../../modules/auth/auth.types";
import { normalizeRole } from "../../modules/auth/permissions";

export const PLATFORM_TENANT_ID = "platform";

/**
 * Tenant-scoped role gate. LAB_MANAGER is the admin of its own lab and passes
 * any tenant-scoped check; SUPER_ADMIN passes too. Platform-wide endpoints must
 * use `requireSuperAdmin` instead, which is not satisfied by a lab manager.
 */
export const authorize = (...roles: UserRole[]) => {
  const allowed = new Set(roles.map((r) => normalizeRole(r)));

  return (req: Request, _res: Response, next: NextFunction): void => {
    const role = req.authUser?.role;
    if (!role) {
      next(new AppError("Forbidden", HTTP_STATUS.FORBIDDEN, "FORBIDDEN"));
      return;
    }
    const normalized = normalizeRole(role);
    if (normalized === "SUPER_ADMIN" || normalized === "LAB_MANAGER") {
      next();
      return;
    }
    if (!allowed.has(normalized)) {
      next(new AppError("Forbidden", HTTP_STATUS.FORBIDDEN, "FORBIDDEN"));
      return;
    }
    next();
  };
};

/**
 * Platform-only gate. The caller must hold the SUPER_ADMIN role AND their
 * verified token must belong to the platform tenant. A lab manager or a
 * SUPER_ADMIN account scoped to a lab tenant is rejected.
 */
export const requireSuperAdmin = (req: Request, _res: Response, next: NextFunction): void => {
  const authUser = req.authUser;
  if (!authUser) {
    next(new AppError("Unauthorized", HTTP_STATUS.UNAUTHORIZED, "UNAUTHORIZED"));
    return;
  }
  const isSuperAdmin = normalizeRole(authUser.role) === "SUPER_ADMIN";
  if (!isSuperAdmin || authUser.tenantId !== PLATFORM_TENANT_ID) {
    next(new AppError("Forbidden: platform administrator only", HTTP_STATUS.FORBIDDEN, "PLATFORM_ADMIN_REQUIRED"));
    return;
  }
  next();
};
