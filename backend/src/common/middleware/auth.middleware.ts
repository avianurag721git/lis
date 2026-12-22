import { NextFunction, Request, Response } from "express";
import { HTTP_STATUS } from "../constants/httpStatus";
import { AppError } from "../errors/AppError";
import { assertJwtTenantMatchesHost } from "../../modules/saas/hostTenant.guard";
import { assertAccessTokenNotRevoked, resolveUserById } from "../../modules/auth/auth.service";
import { resolveEffectivePermissions, normalizeRole } from "../../modules/auth/permissions";

export const PLATFORM_TENANT_ID = "platform";

/**
 * Verifies the Bearer access token, then loads the user from the authoritative store.
 * Role and permissions come from the stored user, never from the token alone, and a
 * token whose user no longer exists is rejected.
 *
 * Tenant: the verified token's tenant is authoritative. The only exception is a
 * platform SUPER_ADMIN (token tenant = "platform") who may switch into a lab tenant with
 * `x-tenant-id`. The header is ignored for every other user.
 */
export const authenticate = (req: Request, _res: Response, next: NextFunction): void => {
  void (async () => {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith("Bearer ")) {
      next(new AppError("Unauthorized", HTTP_STATUS.UNAUTHORIZED, "UNAUTHORIZED"));
      return;
    }

    const token = authHeader.slice("Bearer ".length);

    try {
      const decoded = await assertAccessTokenNotRevoked(token);
      const stored = await resolveUserById(decoded.sub);
      if (!stored || stored.tenantId !== decoded.tenantId) {
        throw new AppError("Invalid or expired token", HTTP_STATUS.UNAUTHORIZED, "INVALID_TOKEN");
      }

      const role = stored.role;
      const permissions = resolveEffectivePermissions(stored);

      req.authUser = {
        userId: stored.id,
        email: stored.email,
        role,
        tenantId: decoded.tenantId,
        permissions,
        ...(stored.name ? { name: stored.name } : {})
      };

      const isPlatformSuperAdmin =
        normalizeRole(role) === "SUPER_ADMIN" && decoded.tenantId === PLATFORM_TENANT_ID;
      const headerTenant = req.header("x-tenant-id")?.trim();
      if (isPlatformSuperAdmin && headerTenant) {
        req.tenantId = headerTenant;
        next();
        return;
      }

      req.tenantId = decoded.tenantId;
      await assertJwtTenantMatchesHost(req, decoded.tenantId);
      next();
    } catch (err) {
      if (err instanceof AppError) {
        next(err);
        return;
      }
      next(new AppError("Invalid or expired token", HTTP_STATUS.UNAUTHORIZED, "INVALID_TOKEN"));
    }
  })();
};
