import { httpClient } from "../../services/http";
import {
  TenantBootstrapResponse,
  TenantBranding,
  TenantFinance,
  TenantSettings
} from "./tenant.types";

export type UpdateTenantConfigInput = {
  name?: string;
  brandingName?: string;
  logoUrl?: string | null;
  reportTemplate?: "STANDARD" | "DETAILED";
  branding?: Partial<TenantBranding>;
  settings?: Partial<TenantSettings>;
  finance?: Partial<TenantFinance>;
};

export const tenantConfigApi = {
  async get(): Promise<TenantBootstrapResponse> {
    const { data } = await httpClient.get<TenantBootstrapResponse>("/tenants/config");
    return data;
  },

  async update(payload: UpdateTenantConfigInput): Promise<TenantBootstrapResponse> {
    const { data } = await httpClient.put<TenantBootstrapResponse>("/tenants/config", payload);
    return data;
  },

  async uploadLogo(file: File): Promise<{ url: string; provider: string }> {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => reject(new Error("Could not read image file"));
      reader.readAsDataURL(file);
    });
    const { data } = await httpClient.post<{ url: string; provider: string }>("/tenants/logo-upload", {
      dataUrl,
      filename: file.name
    });
    return data;
  }
};
