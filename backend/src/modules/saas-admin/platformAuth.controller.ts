/**
 * Platform Auth Controller
 * Handles login/refresh/me/logout for the SUPER_ADMIN portal.
 * Tenant context is always "platform" — no x-tenant-id or subdomain needed.
 */
import { NextFunction, Request, Response } from "express";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { AppError } from "../../common/errors/AppError";
import { normalizeRole } from "../auth/permissions";
import {
  loginUser,
  logoutUser,
  refreshAccessToken,
  getUserById
} from "../auth/auth.service";
import {
  clearRefreshTokenCookie,
  REFRESH_COOKIE_NAME,
  setRefreshTokenCookie
} from "../auth/auth.cookies";
import { auditService } from "../audit/audit.service";

const PLATFORM_TENANT_ID = "platform";

const refreshFromReq = (req: Request): string | null => {
  const fromCookie = (req as Request & { cookies?: Record<string, string> }).cookies?.[REFRESH_COOKIE_NAME];
  if (typeof fromCookie === "string" && fromCookie.length >= 20) return fromCookie;
  const body = req.body as { refreshToken?: string };
  if (typeof body?.refreshToken === "string" && body.refreshToken.length >= 20) return body.refreshToken;
  return null;
};

const bearerFromReq = (req: Request): string | null => {
  const h = req.headers.authorization;
  if (h?.startsWith("Bearer ")) return h.slice("Bearer ".length);
  return null;
};

export const platformLogin = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { email, password } = req.body as { email: string; password: string };

    // Always attempt login against the platform tenant.
    const result = await loginUser({ tenantId: PLATFORM_TENANT_ID, email, password });

    // Enforce SUPER_ADMIN: reject any non-platform user who somehow shares the email.
    if (normalizeRole(result.user.role) !== "SUPER_ADMIN") {
      throw new AppError("Access denied. This portal is for platform administrators only.", HTTP_STATUS.FORBIDDEN, "NOT_SUPER_ADMIN");
    }

    setRefreshTokenCookie(res, result.refreshToken);
    auditService.log({
      userId: result.user.id,
      tenantId: PLATFORM_TENANT_ID,
      action: "LOGIN",
      entity: "User",
      entityId: result.user.id,
      metadata: { email: result.user.email, portal: "platform" }
    });

    res.status(HTTP_STATUS.OK).json({
      user: result.user,
      accessToken: result.accessToken,
      accessExpiresIn: result.accessExpiresIn,
      refreshToken: result.refreshToken
    });
  } catch (error) {
    next(error);
  }
};

export const platformRefresh = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const refreshToken = refreshFromReq(req);
    if (!refreshToken) {
      throw new AppError("Refresh token required", HTTP_STATUS.UNAUTHORIZED, "REFRESH_TOKEN_REQUIRED");
    }
    const tokens = await refreshAccessToken(refreshToken);
    setRefreshTokenCookie(res, tokens.refreshToken);
    res.status(HTTP_STATUS.OK).json({
      accessToken: tokens.accessToken,
      accessExpiresIn: tokens.accessExpiresIn,
      refreshToken: tokens.refreshToken
    });
  } catch (error) {
    next(error);
  }
};

export const platformMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authUser = req.authUser;
    if (!authUser) {
      throw new AppError("Unauthorized", HTTP_STATUS.UNAUTHORIZED, "UNAUTHORIZED");
    }
    if (normalizeRole(authUser.role) !== "SUPER_ADMIN") {
      throw new AppError("Forbidden", HTTP_STATUS.FORBIDDEN, "FORBIDDEN");
    }
    const stored = getUserById(authUser.userId);
    res.status(HTTP_STATUS.OK).json({
      success: true,
      user: stored
        ? {
            id: stored.id,
            tenantId: stored.tenantId,
            name: stored.name,
            email: stored.email,
            role: stored.role,
            customPermissions: stored.customPermissions,
            effectivePermissions: authUser.permissions,
            userId: stored.id
          }
        : authUser
    });
  } catch (error) {
    next(error);
  }
};

export const platformLogout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authUser = req.authUser;
    if (!authUser) {
      throw new AppError("Unauthorized", HTTP_STATUS.UNAUTHORIZED, "UNAUTHORIZED");
    }
    await logoutUser(authUser.userId, {
      accessToken: bearerFromReq(req),
      refreshToken: refreshFromReq(req)
    });
    clearRefreshTokenCookie(res);
    auditService.log({
      userId: authUser.userId,
      tenantId: PLATFORM_TENANT_ID,
      action: "LOGOUT",
      entity: "User",
      entityId: authUser.userId,
      metadata: { portal: "platform" }
    });
    res.status(HTTP_STATUS.OK).json({ message: "Logged out" });
  } catch (error) {
    next(error);
  }
};
