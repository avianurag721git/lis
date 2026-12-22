import { CookieOptions, Response } from "express";
import { env } from "../../config/env";

/** Lab users (tenant portals). */
export const REFRESH_COOKIE_NAME = "dlms_refresh_token";
/** Platform Super Admin portal. Separate name so a lab session can never refresh a platform session. */
export const PLATFORM_REFRESH_COOKIE_NAME = "dlms_platform_refresh_token";

export const refreshCookieOptions = (): CookieOptions => ({
  httpOnly: true,
  secure: env.cookieSecure,
  sameSite: env.cookieSameSite,
  maxAge: env.refreshCookieMaxAgeMs,
  path: env.cookiePath,
  ...(env.cookieDomain ? { domain: env.cookieDomain } : {})
});

export const clearRefreshCookieOptions = (): CookieOptions => ({
  httpOnly: true,
  secure: env.cookieSecure,
  sameSite: env.cookieSameSite,
  path: env.cookiePath,
  ...(env.cookieDomain ? { domain: env.cookieDomain } : {})
});

export const setRefreshTokenCookie = (
  res: Response,
  refreshToken: string,
  name: string = REFRESH_COOKIE_NAME
): void => {
  res.cookie(name, refreshToken, refreshCookieOptions());
};

export const clearRefreshTokenCookie = (res: Response, name: string = REFRESH_COOKIE_NAME): void => {
  res.clearCookie(name, clearRefreshCookieOptions());
};
