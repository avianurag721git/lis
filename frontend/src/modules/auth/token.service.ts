import { AuthTokens } from "./auth.types";

const ACCESS_TOKEN_KEY = "dlms_access_token";

/**
 * Only the short-lived access token is held in JS (sessionStorage). The refresh token is an
 * HttpOnly cookie set by the API and is never readable from page script.
 */
let accessTokenMemory: string | null = sessionStorage.getItem(ACCESS_TOKEN_KEY);

export const tokenService = {
  getAccessToken(): string | null {
    return accessTokenMemory;
  },
  setTokens(tokens: AuthTokens): void {
    accessTokenMemory = tokens.accessToken;
    sessionStorage.setItem(ACCESS_TOKEN_KEY, tokens.accessToken);
  },
  setAccessToken(accessToken: string): void {
    accessTokenMemory = accessToken;
    sessionStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
  },
  clear(): void {
    accessTokenMemory = null;
    sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem("dlms_access_token");
    localStorage.removeItem("dlms_refresh_token");
  }
};
