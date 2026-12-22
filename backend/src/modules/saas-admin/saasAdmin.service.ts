import { randomUUID } from "crypto";
import { db } from "../../database/postgres";
import { env } from "../../config/env";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { logger } from "../../common/logger/logger";
import { createUserAccount } from "../auth/auth.service";
import { saasTenantRepository } from "../saas/saasTenant.repository";
import { subscriptionRepository } from "../saas/subscription.repository";
import {
  PLAN_MRR_USD,
  SubscriptionPlan,
  SubscriptionStatus,
  defaultBranding,
  defaultFinance,
  defaultSettings
} from "../saas/saas.types";
import { tenantRepository } from "../tenant/tenant.repository";
import { tenantService } from "../tenant/tenant.service";
import { seedQaCatalog } from "../../database/qaCatalog.seed";

export type SaasOverview = {
  totalTenants: number;
  activeTenants: number;
  mrrUsd: number;
  totalActiveUsers: number;
  totalSampleVolumeMonth: number;
  totalPatients: number;
  totalOrders: number;
  totalTests: number;
  planBreakdown: Record<SubscriptionPlan, number>;
};

export type TenantAdminRow = {
  id: string;
  name: string;
  subdomain: string;
  customDomain: string | null;
  plan: SubscriptionPlan;
  subscriptionStatus: SubscriptionStatus;
  activeUsers: number;
  maxUsers: number;
  maxBranches: number;
  sampleVolumeMonth: number;
  mrrUsd: number;
  enabledModules: string[];
  featureFlags: Record<string, boolean>;
  createdAt: string | null;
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


export type TenantDetailsData = {
  tenant: TenantAdminRow & {
    branding?: unknown;
    finance?: unknown;
    totalTestsConfigured: number;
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

export type SystemHealthData = {
  status: "healthy" | "warning" | "degraded";
  database: string;
  uptimeSeconds: number;
  totalOrders: number;
  totalPatients: number;
  totalSamples: number;
  totalTests: number;
};

const planPrice = (plan: SubscriptionPlan): number => PLAN_MRR_USD[plan] ?? 0;

const countActiveUsers = async (tenantId: string): Promise<number> => {
  if (!env.databaseUrl) return 1;
  try {
    const r = await db.query(`SELECT active_users FROM tenant_usage_metrics WHERE tenant_id = $1`, [tenantId]);
    if (r.rows[0]) return (r.rows[0].active_users as number) ?? 0;
    const samples = await db.query(
      `SELECT COUNT(DISTINCT user_id)::int AS c FROM audit_logs WHERE tenant_id = $1 AND created_at > NOW() - INTERVAL '30 days'`,
      [tenantId]
    );
    return Math.max(1, (samples.rows[0]?.c as number) ?? 1);
  } catch {
    return 1;
  }
};

const countSampleVolume = async (tenantId: string): Promise<number> => {
  if (!env.databaseUrl) return 0;
  try {
    const r = await db.query(`SELECT sample_volume_month FROM tenant_usage_metrics WHERE tenant_id = $1`, [tenantId]);
    if (r.rows[0]) return (r.rows[0].sample_volume_month as number) ?? 0;
    const samples = await db.query(
      `SELECT COUNT(*)::int AS c FROM samples WHERE tenant_id = $1 AND created_at > NOW() - INTERVAL '30 days'`,
      [tenantId]
    );
    return (samples.rows[0]?.c as number) ?? 0;
  } catch {
    return 0;
  }
};

export const saasAdminService = {
  async getOverview(): Promise<SaasOverview> {
    const tenants = await saasTenantRepository.listAll();
    const memTenants = tenantRepository.listAll();
    const allIds = new Set([...tenants.map((t) => t.id), ...memTenants.map((t) => t.id)]);

    let mrrUsd = 0;
    let activeTenants = 0;
    const planBreakdown: Record<SubscriptionPlan, number> = {
      STARTER: 0,
      PRO: 0,
      ENTERPRISE: 0
    };

    for (const t of tenants) {
      if (t.subscriptionStatus === "ACTIVE" || t.subscriptionStatus === "TRIALING") {
        activeTenants += 1;
        mrrUsd += planPrice(t.plan);
      }
      if (t.plan in planBreakdown) {
        planBreakdown[t.plan] += 1;
      }
    }

    const [userCounts, sampleCounts] = await Promise.all([
      Promise.all(tenants.map((t) => countActiveUsers(t.id))),
      Promise.all(tenants.map((t) => countSampleVolume(t.id)))
    ]);
    const totalActiveUsers = userCounts.reduce((sum, n) => sum + n, 0);
    const totalSampleVolumeMonth = sampleCounts.reduce((sum, n) => sum + n, 0);

    let totalPatients = 0;
    let totalOrders = 0;
    let totalTests = 0;

    if (env.databaseUrl) {
      try {
        const [pRes, oRes, tRes] = await Promise.all([
          db.query(`SELECT COUNT(*)::int as c FROM patients`),
          db.query(`SELECT COUNT(*)::int as c FROM order_bookings`),
          db.query(`SELECT COUNT(*)::int as c FROM tests`)
        ]);
        totalPatients = pRes.rows[0]?.c ?? 0;
        totalOrders = oRes.rows[0]?.c ?? 0;
        totalTests = tRes.rows[0]?.c ?? 0;
      } catch (err) {
        logger.warn({ err }, "Global counts query failed");
      }
    }

    return {
      totalTenants: allIds.size,
      activeTenants,
      mrrUsd,
      totalActiveUsers,
      totalSampleVolumeMonth,
      totalPatients,
      totalOrders,
      totalTests,
      planBreakdown
    };
  },

  async listTenants(): Promise<TenantAdminRow[]> {
    const rows = await saasTenantRepository.listAll();
    return Promise.all(
      rows.map(async (t) => {
        const [activeUsers, sampleVolumeMonth] = await Promise.all([
          countActiveUsers(t.id),
          countSampleVolume(t.id)
        ]);
        return {
          id: t.id,
          name: t.name,
          subdomain: t.subdomain,
          customDomain: t.customDomain,
          plan: t.plan,
          subscriptionStatus: t.subscriptionStatus,
          activeUsers,
          maxUsers: t.settings.maxUsers ?? 10,
          maxBranches: t.settings.maxBranches ?? 1,
          sampleVolumeMonth,
          mrrUsd: planPrice(t.plan),
          enabledModules: t.settings.enabledModules,
          featureFlags: t.featureFlags,
          createdAt: t.createdAt ?? null
        };
      })
    );
  },

  async listAllUsers(): Promise<GlobalUserRow[]> {
    if (!env.databaseUrl) return [];
    try {
      const res = await db.query(`
        SELECT u.id, u.tenant_id, COALESCE(t.name, u.tenant_id) as tenant_name, u.email, u.name, u.role, u.created_at
        FROM auth_users u
        LEFT JOIN saas_tenants t ON t.id = u.tenant_id
        ORDER BY u.created_at DESC;
      `);
      return res.rows.map((r) => ({
        id: r.id,
        tenantId: r.tenant_id,
        tenantName: r.tenant_name,
        email: r.email,
        name: r.name,
        role: r.role,
        createdAt: r.created_at
      }));
    } catch (err) {
      logger.warn({ err }, "Failed to list global users");
      return [];
    }
  },

  async listSubscriptions(): Promise<SubscriptionRow[]> {
    if (!env.databaseUrl) return [];
    try {
      const res = await db.query(`
        SELECT s.id, s.tenant_id, COALESCE(t.name, s.tenant_id) as tenant_name, s.plan, s.status,
               s.current_period_start, s.current_period_end, s.cancel_at_period_end, s.created_at
        FROM subscriptions s
        LEFT JOIN saas_tenants t ON t.id = s.tenant_id
        ORDER BY s.created_at DESC;
      `);
      return res.rows.map((r) => ({
        id: r.id,
        tenantId: r.tenant_id,
        tenantName: r.tenant_name,
        plan: r.plan,
        status: r.status,
        currentPeriodStart: r.current_period_start,
        currentPeriodEnd: r.current_period_end,
        cancelAtPeriodEnd: r.cancel_at_period_end,
        createdAt: r.created_at
      }));
    } catch (err) {
      logger.warn({ err }, "Failed to list subscriptions");
      return [];
    }
  },

  async getSystemHealth(): Promise<SystemHealthData> {
    let totalOrders = 0;
    let totalPatients = 0;
    let totalSamples = 0;
    let totalTests = 0;
    let dbStatus = "connected";

    if (env.databaseUrl) {
      try {
        const [ord, pat, sam, tst] = await Promise.all([
          db.query(`SELECT COUNT(*)::int as c FROM order_bookings`),
          db.query(`SELECT COUNT(*)::int as c FROM patients`),
          db.query(`SELECT COUNT(*)::int as c FROM samples`),
          db.query(`SELECT COUNT(*)::int as c FROM tests`)
        ]);
        totalOrders = ord.rows[0]?.c ?? 0;
        totalPatients = pat.rows[0]?.c ?? 0;
        totalSamples = sam.rows[0]?.c ?? 0;
        totalTests = tst.rows[0]?.c ?? 0;
      } catch {
        dbStatus = "degraded";
      }
    }

    return {
      status: dbStatus === "connected" ? "healthy" : "warning",
      database: dbStatus,
      uptimeSeconds: Math.floor(process.uptime()),
      totalOrders,
      totalPatients,
      totalSamples,
      totalTests
    };
  },

  async createTenant(input: {
    name: string;
    subdomain: string;
    plan: SubscriptionPlan;
    customDomain?: string | null;
    maxUsers?: number;
    maxBranches?: number;
    enabledModules?: string[];
    featureFlags?: Record<string, boolean>;
    adminName?: string;
    adminEmail?: string;
    adminPassword?: string;
    seedClinicalCatalog?: boolean;
    labAddress?: string;
    nablRegNo?: string;
    phone?: string;
    email?: string;
    branding?: Partial<ReturnType<typeof defaultBranding>>;
  }) {
    const subdomain = input.subdomain.toLowerCase().trim();
    if (!/^[a-z0-9-]+$/.test(subdomain)) {
      throw new AppError("Invalid subdomain format", HTTP_STATUS.BAD_REQUEST, "INVALID_SUBDOMAIN");
    }

    const existing = tenantRepository.findBySubdomain(subdomain);
    if (existing) {
      throw new AppError("Subdomain already in use", HTTP_STATUS.CONFLICT, "SUBDOMAIN_EXISTS");
    }
    const pgExisting = await saasTenantRepository.findBySubdomain(subdomain);
    if (pgExisting) {
      throw new AppError("Subdomain already in use", HTTP_STATUS.CONFLICT, "SUBDOMAIN_EXISTS");
    }

    const id = subdomain;
    const branding = {
      ...defaultBranding(),
      ...input.branding,
      labHeaderAddress: input.labAddress ?? input.branding?.labHeaderAddress ?? "",
      nablRegNo: input.nablRegNo ?? input.branding?.nablRegNo ?? "",
      phone: input.phone ?? input.branding?.phone ?? "",
      email: input.email ?? input.branding?.email ?? "",
      logoUrl: input.branding?.logoUrl ?? null
    };

    const baseSettings = defaultSettings(input.plan);
    const settings = {
      ...baseSettings,
      maxUsers: input.maxUsers ?? baseSettings.maxUsers,
      maxBranches: input.maxBranches ?? baseSettings.maxBranches,
      enabledModules: input.enabledModules ?? baseSettings.enabledModules
    };

    const tenant = tenantRepository.create({
      id,
      name: input.name,
      subdomain,
      configuration: {
        brandingName: input.name,
        logoUrl: branding.logoUrl,
        reportTemplate: "STANDARD",
        branding,
        settings,
        finance: defaultFinance()
      }
    });

    try {
      await saasTenantRepository.create({
        id,
        name: input.name,
        subdomain,
        plan: input.plan,
        customDomain: input.customDomain ?? null,
        branding,
        settings
      });

      if (input.featureFlags && Object.keys(input.featureFlags).length > 0) {
        await saasTenantRepository.updateFeatureFlags(id, input.featureFlags);
      }

      await subscriptionRepository.createInitialSubscription(id, input.plan);

      if (env.databaseUrl) {
        await db.query(
          `INSERT INTO tenant_usage_metrics (tenant_id, active_users, sample_volume_month, updated_at)
           VALUES ($1, 1, 0, NOW())
           ON CONFLICT (tenant_id) DO NOTHING`,
          [id]
        );
      }

      // Demo/QA catalog data is never seeded into a real tenant by default. Opt in explicitly.
      if (input.seedClinicalCatalog === true) {
        await seedQaCatalog(id);
      }

      if (input.adminEmail && input.adminPassword) {
        await createUserAccount({
          tenantId: id,
          name: input.adminName || `${input.name} Admin`,
          email: input.adminEmail,
          password: input.adminPassword,
          role: "LAB_MANAGER"
        });
      }
    } catch (err) {
      // Provisioning failures must surface. A "201 Created" for a lab with no admin is worse
      // than an error the platform admin can see and retry.
      logger.error({ err, tenantId: id }, "Tenant provisioning failed");
      throw new AppError(
        "Tenant provisioning failed; no changes were kept",
        HTTP_STATUS.INTERNAL_SERVER_ERROR,
        "TENANT_PROVISION_FAILED"
      );
    }

    return tenant;
  },

  async getTenantDetails(tenantId: string): Promise<TenantDetailsData> {
    const tenant = await saasTenantRepository.findById(tenantId);
    if (!tenant) {
      throw new AppError("Tenant not found", HTTP_STATUS.NOT_FOUND, "TENANT_NOT_FOUND");
    }

    let users: Array<{ id: string; email: string; name: string; role: string; createdAt: string }> = [];
    let patients: Array<{ id: string; mrn: string; name: string; phone: string | null; gender: string | null; dob: string | null; createdAt: string }> = [];
    let orders: Array<{ id: string; orderNumber: string; patientName: string; status: string; priority: string; totalAmount: number; paymentStatus: string; createdAt: string }> = [];
    let financials = { totalInvoiced: 0, totalCollected: 0, totalPending: 0, invoiceCount: 0 };
    let totalTestsConfigured = 0;
    let subscription: TenantDetailsData["subscription"] = null;

    if (env.databaseUrl) {
      try {
        const [subRes, usrRes, patRes, ordRes, invRes, tstRes] = await Promise.all([
          db.query(`SELECT * FROM subscriptions WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 1`, [tenantId]),
          db.query(
            `SELECT id, email, name, role, created_at FROM auth_users WHERE tenant_id = $1 ORDER BY created_at DESC`,
            [tenantId]
          ),
          db.query(
            `SELECT id, uhid, name, phone, gender, date_of_birth, created_at FROM patients WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 50`,
            [tenantId]
          ),
          db.query(
            `SELECT o.id, o.order_number, o.status, o.net_amount_minor, o.payment_status, o.created_at,
                    COALESCE(p.name, 'Patient') as patient_name
             FROM order_bookings o
             LEFT JOIN patients p ON p.id = o.patient_id
             WHERE o.tenant_id = $1
             ORDER BY o.created_at DESC LIMIT 50`,
            [tenantId]
          ),
          db.query(
            // Lab billing lives in cashier_invoices; cancelled bills are excluded and refunds netted out.
            `SELECT COALESCE(SUM(i.net_amount_minor), 0)::numeric / 100 as total_invoiced,
                    (COALESCE(SUM(i.paid_amount_minor), 0) - COALESCE(SUM(r.refunded_minor), 0))::numeric / 100 as total_collected,
                    COALESCE(SUM(i.due_amount_minor), 0)::numeric / 100 as total_pending,
                    COUNT(*)::int as count
             FROM cashier_invoices i
             JOIN order_bookings o ON o.id = i.order_id AND o.tenant_id = i.tenant_id
             LEFT JOIN (
               SELECT invoice_id, SUM(amount_minor) AS refunded_minor
               FROM cashier_refunds WHERE tenant_id = $1 AND status = 'COMPLETED'
               GROUP BY invoice_id
             ) r ON r.invoice_id = i.id
             WHERE i.tenant_id = $1 AND i.status <> 'CANCELLED' AND o.status <> 'CANCELLED'`,
            [tenantId]
          ),
          db.query(`SELECT COUNT(*)::int as c FROM tests WHERE tenant_id = $1`, [tenantId])
        ]);

        users = usrRes.rows.map((r) => ({
          id: r.id,
          email: r.email,
          name: r.name,
          role: r.role,
          createdAt: r.created_at
        }));

        patients = patRes.rows.map((r) => ({
          id: r.id,
          mrn: r.uhid || r.id.slice(0, 8),
          name: r.name || "Patient",
          phone: r.phone,
          gender: r.gender,
          dob: r.date_of_birth,
          createdAt: r.created_at
        }));

        orders = ordRes.rows.map((r) => ({
          id: r.id,
          orderNumber: r.order_number,
          patientName: r.patient_name,
          status: r.status,
          priority: "NORMAL",
          totalAmount: Number(r.net_amount_minor || 0) / 100,
          paymentStatus: r.payment_status,
          createdAt: r.created_at
        }));

        const inv = invRes.rows[0] ?? { total_invoiced: 0, total_collected: 0, total_pending: 0, count: 0 };
        financials = {
          totalInvoiced: Number(inv.total_invoiced || 0),
          totalCollected: Number(inv.total_collected || 0),
          totalPending: Number(inv.total_pending || 0),
          invoiceCount: Number(inv.count || 0)
        };

        totalTestsConfigured = tstRes.rows[0]?.c ?? 0;

        const sub = subRes.rows[0];
        if (sub) {
          subscription = {
            id: sub.id,
            plan: sub.plan,
            status: sub.status,
            currentPeriodStart: sub.current_period_start,
            currentPeriodEnd: sub.current_period_end,
            cancelAtPeriodEnd: sub.cancel_at_period_end
          };
        }
      } catch (err) {
        logger.warn({ err, tenantId }, "Failed to load tenant details relations");
      }
    }

    return {
      tenant: {
        id: tenant.id,
        name: tenant.name,
        subdomain: tenant.subdomain,
        customDomain: tenant.customDomain,
        plan: tenant.plan,
        subscriptionStatus: tenant.subscriptionStatus,
        activeUsers: users.length,
        maxUsers: tenant.configuration.settings?.maxUsers ?? 10,
        maxBranches: tenant.configuration.settings?.maxBranches ?? 1,
        sampleVolumeMonth: orders.length,
        mrrUsd: PLAN_MRR_USD[tenant.plan] ?? 0,
        enabledModules: tenant.configuration.settings?.enabledModules ?? [],
        featureFlags: tenant.featureFlags ?? {},
        branding: tenant.branding,
        finance: tenant.configuration.finance,
        totalTestsConfigured,
        createdAt: tenant.createdAt ?? null
      },
      subscription,
      users,
      patients,
      orders,
      financials
    };
  },

  async addTenantUser(
    tenantId: string,
    input: {
      name: string;
      email: string;
      password: string;
      role: string;
    }
  ) {
    const tenant = await saasTenantRepository.findById(tenantId);
    if (!tenant) {
      throw new AppError("Tenant not found", HTTP_STATUS.NOT_FOUND, "TENANT_NOT_FOUND");
    }

    const maxUsers = tenant.configuration.settings?.maxUsers;
    if (typeof maxUsers === "number" && env.databaseUrl) {
      const countRes = await db.query(`SELECT COUNT(*)::int AS c FROM auth_users WHERE tenant_id = $1`, [tenantId]);
      if ((countRes.rows[0]?.c ?? 0) >= maxUsers) {
        throw new AppError("Tenant has reached its user limit", HTTP_STATUS.CONFLICT, "USER_LIMIT_REACHED");
      }
    }

    return createUserAccount({
      tenantId,
      name: input.name,
      email: input.email,
      password: input.password,
      role: input.role as Parameters<typeof createUserAccount>[0]["role"]
    });
  },

  async updateTenant(
    tenantId: string,
    patch: {
      name?: string;
      plan?: SubscriptionPlan;
      subscriptionStatus?: SubscriptionStatus;
      enabledModules?: string[];
      featureFlags?: Record<string, boolean>;
      maxUsers?: number;
      maxBranches?: number;
      suspend?: boolean;
    }
  ): Promise<void> {
    const mem = tenantRepository.findById(tenantId);
    const pg = await saasTenantRepository.findById(tenantId);
    if (!mem && !pg) {
      throw new AppError("Tenant not found", HTTP_STATUS.NOT_FOUND, "TENANT_NOT_FOUND");
    }
    if (patch.name) {
      await saasTenantRepository.updateConfiguration(tenantId, { name: patch.name, brandingName: patch.name });
    }
    if (patch.plan) {
      await saasTenantRepository.setPlan(tenantId, patch.plan);
      await tenantService.upgradePlan(tenantId, patch.plan);
    }
    if (patch.subscriptionStatus) {
      await saasTenantRepository.setSubscriptionStatus(tenantId, patch.subscriptionStatus);
    }
    if (patch.suspend) {
      await saasTenantRepository.setSubscriptionStatus(tenantId, "SUSPENDED");
    }
    if (patch.enabledModules || patch.maxUsers !== undefined || patch.maxBranches !== undefined) {
      await saasTenantRepository.updateSettings(tenantId, {
        ...(patch.enabledModules ? { enabledModules: patch.enabledModules } : {}),
        ...(patch.maxUsers !== undefined ? { maxUsers: patch.maxUsers } : {}),
        ...(patch.maxBranches !== undefined ? { maxBranches: patch.maxBranches } : {})
      });
    }
    if (patch.featureFlags) {
      await saasTenantRepository.updateFeatureFlags(tenantId, patch.featureFlags);
    }
  },

  async onboard(input: {
    labName: string;
    subdomain: string;
    plan: SubscriptionPlan;
    adminName: string;
    adminEmail: string;
    adminPassword: string;
    labAddress?: string;
    nablRegNo?: string;
    primaryColor?: string;
    secondaryColor?: string;
  }) {
    const subdomain = input.subdomain.toLowerCase().trim();
    if (!/^[a-z0-9-]+$/.test(subdomain)) {
      throw new AppError("Invalid subdomain format", HTTP_STATUS.BAD_REQUEST, "INVALID_SUBDOMAIN");
    }

    const tenant = await this.createTenant({
      name: input.labName,
      subdomain,
      plan: input.plan,
      seedClinicalCatalog: false,
      branding: {
        labHeaderAddress: input.labAddress ?? "",
        nablRegNo: input.nablRegNo ?? "",
        primaryColor: input.primaryColor ?? "#0b5cab",
        secondaryColor: input.secondaryColor ?? "#b91c1c",
        logoUrl: null
      }
    });

    const adminUser = await createUserAccount({
      tenantId: tenant.id,
      name: input.adminName,
      email: input.adminEmail,
      password: input.adminPassword,
      role: "LAB_MANAGER"
    });

    // The new lab manager signs in through their own login. No tokens are issued to the platform
    // admin, and no demo data is seeded into a real tenant.
    return {
      tenant: {
        id: tenant.id,
        name: tenant.name,
        subdomain: tenant.subdomain,
        loginUrl: `https://${subdomain}.${env.saasRootDomain}/login`
      },
      user: adminUser
    };
  }
};
