import { httpClient } from "../../services/http";

export type SaasOverview = {
  totalTenants: number;
  activeTenants: number;
  mrrUsd: number;
  totalActiveUsers: number;
  totalSampleVolumeMonth: number;
  totalPatients?: number;
  totalOrders?: number;
  totalTests?: number;
  planBreakdown?: Record<"STARTER" | "PRO" | "ENTERPRISE", number>;
};

export type TenantAdminRow = {
  id: string;
  name: string;
  subdomain: string;
  customDomain: string | null;
  plan: "STARTER" | "PRO" | "ENTERPRISE";
  subscriptionStatus: string;
  activeUsers: number;
  maxUsers?: number;
  maxBranches?: number;
  sampleVolumeMonth: number;
  mrrUsd: number;
  enabledModules: string[];
  featureFlags?: Record<string, boolean>;
};

export type GlobalUserRow = {
  id: string;
  tenantId: string;
  tenantName: string;
  email: string;
  name: string;
  role: string;
  createdAt: string;
};

export type SubscriptionRow = {
  id: string;
  tenantId: string;
  tenantName: string;
  plan: string;
  status: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  createdAt: string;
};

export type SystemHealthData = {
  status: "healthy" | "warning" | "degraded";
  database: string;
  uptimeSeconds: number;
  totalOrders: number;
  totalPatients: number;
  totalSamples: number;
  totalTests: number;
};

export type TenantDetailsData = {
  tenant: TenantAdminRow & {
    branding?: unknown;
    finance?: unknown;
    totalTestsConfigured: number;
    createdAt: string;
  };
  subscription: {
    id: string;
    plan: string;
    status: string;
    currentPeriodStart: string;
    currentPeriodEnd: string;
    cancelAtPeriodEnd: boolean;
  } | null;
  users: Array<{
    id: string;
    email: string;
    name: string;
    role: string;
    createdAt: string;
  }>;
  patients: Array<{
    id: string;
    mrn: string;
    name: string;
    phone: string | null;
    gender: string | null;
    dob: string | null;
    createdAt: string;
  }>;
  orders: Array<{
    id: string;
    orderNumber: string;
    patientName: string;
    status: string;
    priority: string;
    totalAmount: number;
    paymentStatus: string;
    createdAt: string;
  }>;
  financials: {
    totalInvoiced: number;
    totalCollected: number;
    totalPending: number;
    invoiceCount: number;
  };
};

export type CreateTenantPayload = {
  name: string;
  subdomain: string;
  plan: "STARTER" | "PRO" | "ENTERPRISE";
  customDomain?: string | null | undefined;
  maxUsers?: number | undefined;
  maxBranches?: number | undefined;
  enabledModules?: string[] | undefined;
  featureFlags?: Record<string, boolean> | undefined;
  adminName?: string | undefined;
  adminEmail?: string | undefined;
  adminPassword?: string | undefined;
  seedClinicalCatalog?: boolean | undefined;
  labAddress?: string | undefined;
  nablRegNo?: string | undefined;
  phone?: string | undefined;
  email?: string | undefined;
};

export type OnboardPayload = {
  labName: string;
  subdomain: string;
  plan: "STARTER" | "PRO" | "ENTERPRISE";
  adminName: string;
  adminEmail: string;
  adminPassword: string;
  labAddress?: string;
  nablRegNo?: string;
  primaryColor?: string;
  secondaryColor?: string;
};

export const saasAdminApi = {
  async getOverview(): Promise<SaasOverview> {
    const { data } = await httpClient.get<{ overview: SaasOverview }>("/saas-admin/overview");
    return data.overview;
  },

  async listTenants(): Promise<TenantAdminRow[]> {
    const { data } = await httpClient.get<{ tenants: TenantAdminRow[] }>("/saas-admin/tenants");
    return data.tenants;
  },

  async getTenantDetails(tenantId: string): Promise<TenantDetailsData> {
    const { data } = await httpClient.get<{ details: TenantDetailsData }>(`/saas-admin/tenants/${tenantId}/details`);
    return data.details;
  },

  async addTenantUser(tenantId: string, user: { name: string; email: string; password: string; role: string }) {
    const { data } = await httpClient.post<{ user: GlobalUserRow }>(`/saas-admin/tenants/${tenantId}/users`, user);
    return data.user;
  },

  async listUsers(): Promise<GlobalUserRow[]> {
    const { data } = await httpClient.get<{ users: GlobalUserRow[] }>("/saas-admin/users");
    return data.users ?? [];
  },

  async listSubscriptions(): Promise<SubscriptionRow[]> {
    const { data } = await httpClient.get<{ subscriptions: SubscriptionRow[] }>("/saas-admin/subscriptions");
    return data.subscriptions ?? [];
  },

  async getSystemHealth(): Promise<SystemHealthData> {
    const { data } = await httpClient.get<{ health: SystemHealthData }>("/saas-admin/system-health");
    return data.health;
  },

  async createTenant(body: CreateTenantPayload) {
    const { data } = await httpClient.post("/saas-admin/tenants", body);
    return data;
  },

  async updateTenant(tenantId: string, body: Record<string, unknown>) {
    const { data } = await httpClient.patch(`/saas-admin/tenants/${tenantId}`, body);
    return data;
  },

  async checkSubdomain(subdomain: string): Promise<boolean> {
    const { data } = await httpClient.get<{ available: boolean }>("/saas-admin/subdomain-check", {
      params: { subdomain }
    });
    return data.available;
  },

  async onboard(payload: OnboardPayload) {
    const { data } = await httpClient.post("/saas-admin/onboard", payload);
    return data as {
      tenant: { id: string; name: string; subdomain: string; loginUrl: string };
      user?: { id: string; email: string; name: string; role: string };
    };
  },

  async trialOnboard(payload: OnboardPayload) {
    const { data } = await httpClient.post("/saas-admin/trial-onboard", payload);
    return data as {
      tenant: { id: string; name: string; subdomain: string; loginUrl: string };
      user?: { id: string; email: string; name: string; role: string };
    };
  }
};
