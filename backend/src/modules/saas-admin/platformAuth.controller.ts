/**
 * Platform Auth Controller
 * Handles login/refresh/me/logout for the SUPER_ADMIN portal.
 * Tenant context is always "platform" — no x-tenant-id or subdomain needed.
 * Uses its own refresh cookie so lab sessions and platform sessions never mix.
 */
import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { AppError } from "../../common/errors/AppError";
import { normalizeRole } from "../auth/permissions";
import type { JwtPayload } from "../auth/auth.types";
import { loginUser, logoutUser, refreshAccessToken, getUserById } from "../auth/auth.service";
import {
  clearRefreshTokenCookie,
  PLATFORM_REFRESH_COOKIE_NAME,
  setRefreshTokenCookie
} from "../auth/auth.cookies";
import { auditService } from "../audit/audit.service";
import { env } from "../../config/env";

const PLATFORM_TENANT_ID = "platform";

const refreshFromReq = (req: Request): string | null => {
  const fromCookie = (req as Request & { cookies?: Record<string, string> }).cookies?.[PLATFORM_REFRESH_COOKIE_NAME];
  if (typeof fromCookie === "string" && fromCookie.length >= 20) return fromCookie;
  const body = req.body as { refreshToken?: string } | undefined;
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

    // Always attempt login against the platform tenant. Lab users cannot authenticate here.
    const result = await loginUser({ tenantId: PLATFORM_TENANT_ID, email, password });

    if (normalizeRole(result.user.role) !== "SUPER_ADMIN") {
      throw new AppError("Access denied. This portal is for platform administrators only.", HTTP_STATUS.FORBIDDEN, "NOT_SUPER_ADMIN");
    }

    setRefreshTokenCookie(res, result.refreshToken, PLATFORM_REFRESH_COOKIE_NAME);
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
      accessExpiresIn: result.accessExpiresIn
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
    const claims = jwt.verify(tokens.accessToken, env.jwtAccessSecret) as JwtPayload;
    if (claims.tenantId !== PLATFORM_TENANT_ID || normalizeRole(claims.role) !== "SUPER_ADMIN") {
      clearRefreshTokenCookie(res, PLATFORM_REFRESH_COOKIE_NAME);
      throw new AppError("Access denied. This portal is for platform administrators only.", HTTP_STATUS.FORBIDDEN, "NOT_SUPER_ADMIN");
    }
    setRefreshTokenCookie(res, tokens.refreshToken, PLATFORM_REFRESH_COOKIE_NAME);
    res.status(HTTP_STATUS.OK).json({
      accessToken: tokens.accessToken,
      accessExpiresIn: tokens.accessExpiresIn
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
    if (normalizeRole(authUser.role) !== "SUPER_ADMIN" || authUser.tenantId !== PLATFORM_TENANT_ID) {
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
    clearRefreshTokenCookie(res, PLATFORM_REFRESH_COOKIE_NAME);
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
