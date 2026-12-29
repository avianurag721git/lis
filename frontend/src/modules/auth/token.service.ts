import { AuthTokens } from "./auth.types";
import { isNativeApp } from "../../utils/nativeApp";

const ACCESS_TOKEN_KEY = "dlms_access_token";
const REFRESH_TOKEN_KEY = "dlms_refresh_token";

/**
 * Only the short-lived access token is held in JS (sessionStorage). The refresh token is an
 * HttpOnly cookie set by the API and is never readable from page script.
 * The installed phone app cannot rely on that cookie across the WebView origin, so it keeps
 * the refresh token returned to the native client.
 */
let accessTokenMemory: string | null = sessionStorage.getItem(ACCESS_TOKEN_KEY);

export const tokenService = {
  getAccessToken(): string | null {
    return accessTokenMemory;
  },
  getRefreshToken(): string | null {
    if (!isNativeApp()) return null;
    return localStorage.getItem(REFRESH_TOKEN_KEY);
  },
  setTokens(tokens: AuthTokens): void {
    accessTokenMemory = tokens.accessToken;
    sessionStorage.setItem(ACCESS_TOKEN_KEY, tokens.accessToken);
    if (tokens.refreshToken && isNativeApp()) {
      localStorage.setItem(REFRESH_TOKEN_KEY, tokens.refreshToken);
    }
  },
  setAccessToken(accessToken: string, refreshToken?: string): void {
    accessTokenMemory = accessToken;
    sessionStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    if (refreshToken && isNativeApp()) {
      localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
    }
  },
  clear(): void {
    accessTokenMemory = null;
    sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem("dlms_access_token");
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  }
};
