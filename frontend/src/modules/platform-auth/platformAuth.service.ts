/**
 * Platform auth service — calls /platform-auth/* endpoints.
 * These endpoints do not require an x-tenant-id header.
 */
import axios from "axios";
import { env } from "../../utils/env";
import { tokenService } from "../auth/token.service";
import type { LoginResponse } from "../auth/auth.types";

type PlatformLoginInput = {
  email: string;
  password: string;
};

/** Bare axios instance — no tenant header, no auth interceptors for the login call itself. */
const platformHttp = axios.create({
  baseURL: env.apiUrl,
  timeout: 30_000,
  withCredentials: true,
  headers: { "Content-Type": "application/json" }
});

export const SESSION_EXPIRED_PLATFORM_EVENT = "diaglab:platform-session-expired";

// Shared in-flight refresh guard (mirrors the lab httpClient pattern).
let platformRefreshInFlight: Promise<string> | null = null;

const refreshPlatformTokenOnce = (): Promise<string> => {
  if (!platformRefreshInFlight) {
    platformRefreshInFlight = (async () => {
      const memoryRefresh = tokenService.getRefreshToken();
      const response = await axios.post<{ accessToken: string; refreshToken?: string }>(
        `${env.apiUrl}/platform-auth/refresh`,
        memoryRefresh ? { refreshToken: memoryRefresh } : {},
        { withCredentials: true }
      );
      tokenService.setTokens({
        accessToken: response.data.accessToken,
        ...(response.data.refreshToken ? { refreshToken: response.data.refreshToken } : {})
      });
      return response.data.accessToken;
    })().finally(() => {
      platformRefreshInFlight = null;
    });
  }
  return platformRefreshInFlight;
};

// Response interceptor: handle 401 with token refresh.
platformHttp.interceptors.request.use((config) => {
  const token = tokenService.getAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

const isAuthEndpoint = (url?: string): boolean => {
  if (!url) return false;
  return /\/platform-auth\/(login|refresh|logout)(\?|$)/.test(url);
};

const notifySessionExpired = (): void => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_PLATFORM_EVENT));
};

platformHttp.interceptors.response.use(
  (res) => res,
  async (error) => {
    const originalRequest = error.config as
      | { _retry?: boolean; url?: string; headers?: Record<string, string> }
      | undefined;
    const status = error.response?.status as number | undefined;

    if (!originalRequest || status !== 401 || originalRequest._retry || isAuthEndpoint(originalRequest.url)) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;
    try {
      const accessToken = await refreshPlatformTokenOnce();
      originalRequest.headers = {
        ...(originalRequest.headers ?? {}),
        Authorization: `Bearer ${accessToken}`
      };
      return platformHttp(originalRequest);
    } catch {
      tokenService.clear();
      notifySessionExpired();
      return Promise.reject(error);
    }
  }
);

export const platformAuthService = {
  async login(payload: PlatformLoginInput): Promise<LoginResponse> {
    const { data } = await platformHttp.post<LoginResponse>("/platform-auth/login", payload);
    return data;
  },

  async me(): Promise<{
    user: {
      id: string;
      userId?: string;
      email: string;
      name?: string;
      role: string;
      tenantId: string;
      customPermissions?: string[];
      effectivePermissions?: string[];
    };
  }> {
    const { data } = await platformHttp.get<{
      success: boolean;
      user: {
        id: string;
        userId?: string;
        email: string;
        name?: string;
        role: string;
        tenantId: string;
        customPermissions?: string[];
        effectivePermissions?: string[];
      };
    }>("/platform-auth/me");
    return { user: data.user };
  },

  async logout(): Promise<void> {
    await platformHttp.post("/platform-auth/logout");
  }
};
