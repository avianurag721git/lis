import { Request, Response, NextFunction } from "express";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { AppError } from "../../common/errors/AppError";
import { auditService } from "../audit/audit.service";
import { clearRefreshTokenCookie, REFRESH_COOKIE_NAME, setRefreshTokenCookie } from "./auth.cookies";
import { changeOwnPassword, loginUser, logoutUser, refreshAccessToken, registerUser, getUserById } from "./auth.service";

const bearerFromReq = (req: Request): string | null => {
  const h = req.headers.authorization;
  if (h?.startsWith("Bearer ")) return h.slice("Bearer ".length);
  return null;
};

const isNativeClient = (req: Request): boolean =>
  String(req.headers["x-diaglab-client"] ?? "").toLowerCase() === "native";

const refreshFromReq = (req: Request): string | null => {
  const fromCookie = (req as Request & { cookies?: Record<string, string> }).cookies?.[REFRESH_COOKIE_NAME];
  if (typeof fromCookie === "string" && fromCookie.length >= 20) return fromCookie;
  const body = req.body as { refreshToken?: string };
  if (typeof body?.refreshToken === "string" && body.refreshToken.length >= 20) return body.refreshToken;
  return null;
};

export const register = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const result = await registerUser({ ...req.body, tenantId: req.tenantId });
    setRefreshTokenCookie(res, result.refreshToken);
    auditService.log({
      userId: result.user.id,
      tenantId: req.tenantId,
      action: "CREATE",
      entity: "User",
      entityId: result.user.id,
      metadata: { email: result.user.email, role: result.user.role }
    });
    // Refresh token travels only in the HttpOnly cookie (never readable by page scripts).
    res.status(HTTP_STATUS.CREATED).json({
      user: result.user,
      accessToken: result.accessToken,
      accessExpiresIn: result.accessExpiresIn,
      ...(isNativeClient(req) ? { refreshToken: result.refreshToken } : {})
    });
  } catch (error) {
    next(error);
  }
};

export const login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    let result;
    try {
      result = await loginUser({ email: req.body?.email, password: req.body?.password, tenantId: req.tenantId });
    } catch (loginError) {
      if (
        loginError instanceof AppError &&
        (loginError.code === "INVALID_CREDENTIALS" || loginError.code === "ACCOUNT_DISABLED")
      ) {
        auditService.log({
          userId: null,
          tenantId: req.tenantId,
          action: loginError.code === "ACCOUNT_DISABLED" ? "LOGIN_BLOCKED_INACTIVE" : "LOGIN_FAILED",
          entity: "User",
          entityId: null,
          metadata: { email }
        });
      }
      throw loginError;
    }
    setRefreshTokenCookie(res, result.refreshToken);
    auditService.log({
      userId: result.user.id,
      tenantId: req.tenantId,
      action: "LOGIN",
      entity: "User",
      entityId: result.user.id,
      metadata: { email: result.user.email }
    });
    res.status(HTTP_STATUS.OK).json({
      user: result.user,
      accessToken: result.accessToken,
      accessExpiresIn: result.accessExpiresIn,
      ...(isNativeClient(req) ? { refreshToken: result.refreshToken } : {})
    });
  } catch (error) {
    next(error);
  }
};

export const refresh = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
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
      ...(isNativeClient(req) ? { refreshToken: tokens.refreshToken } : {})
    });
  } catch (error) {
    next(error);
  }
};

export const me = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authUser = req.authUser;
    if (!authUser) {
      throw new AppError("Unauthorized", HTTP_STATUS.UNAUTHORIZED, "UNAUTHORIZED");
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
            userId: stored.id,
            isActive: stored.isActive,
            mustChangePassword: stored.mustChangePassword
          }
        : authUser
    });
  } catch (error) {
    next(error);
  }
};

export const changePassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authUser = req.authUser;
    if (!authUser) {
      throw new AppError("Unauthorized", HTTP_STATUS.UNAUTHORIZED, "UNAUTHORIZED");
    }
    const body = req.body as { currentPassword: string; newPassword: string };
    const result = await changeOwnPassword(authUser.userId, body.currentPassword, body.newPassword);
    await logoutUser(authUser.userId, { accessToken: bearerFromReq(req) });
    setRefreshTokenCookie(res, result.refreshToken);
    auditService.log({
      userId: authUser.userId,
      tenantId: authUser.tenantId,
      action: "PASSWORD_CHANGED",
      entity: "User",
      entityId: authUser.userId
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

export const logout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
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
      tenantId: authUser.tenantId,
      action: "LOGOUT",
      entity: "User",
      entityId: authUser.userId
    });
    res.status(HTTP_STATUS.OK).json({ message: "Logged out" });
  } catch (error) {
    next(error);
  }
};
