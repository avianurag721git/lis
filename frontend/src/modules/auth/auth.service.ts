import { httpClient } from "../../services/http";
import { tokenService } from "./token.service";
import { LoginResponse } from "./auth.types";

type LoginInput = {
  email: string;
  password: string;
};

export const authService = {
  async login(payload: LoginInput): Promise<LoginResponse> {
    const { data } = await httpClient.post<LoginResponse>("/auth/login", payload);
    return data;
  },
  async refresh(): Promise<{ accessToken: string; refreshToken?: string }> {
    const refreshToken = tokenService.getRefreshToken();
    const { data } = await httpClient.post<{ accessToken: string; refreshToken?: string }>(
      "/auth/refresh",
      refreshToken ? { refreshToken } : {}
    );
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
      mustChangePassword?: boolean;
    };
  }> {
    const { data } = await httpClient.get<{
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
        mustChangePassword?: boolean;
      };
    }>("/auth/me");
    return { user: data.user };
  },
  /** Returns the replacement access token; the server rotates the refresh cookie and revokes the old token. */
  async changePassword(currentPassword: string, newPassword: string): Promise<{ accessToken: string }> {
    const { data } = await httpClient.post<{ accessToken: string }>("/auth/change-password", {
      currentPassword,
      newPassword
    });
    return data;
  },
  async logout(): Promise<void> {
    await httpClient.post("/auth/logout");
  }
};
