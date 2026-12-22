import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { logger } from "../../common/logger/logger";
import { env } from "../../config/env";
import { saasTenantRepository } from "../saas/saasTenant.repository";
import { subscriptionRepository } from "../saas/subscription.repository";
import { SubscriptionPlan } from "../saas/saas.types";
import { tenantRepository } from "./tenant.repository";
import { RESERVED_SUBDOMAINS } from "../saas-admin/saasAdmin.validation";
import { Tenant } from "./tenant.types";

type CreateTenantInput = {
  name: string;
  subdomain: string;
  configuration: Tenant["configuration"];
};

type TenantLoginOption = {
  id: string;
  label: string;
};

export const tenantService = {
  async createTenant(input: CreateTenantInput): Promise<Tenant> {
    if (RESERVED_SUBDOMAINS.includes(input.subdomain.toLowerCase() as (typeof RESERVED_SUBDOMAINS)[number])) {
      throw new AppError("This subdomain is reserved", HTTP_STATUS.BAD_REQUEST, "SUBDOMAIN_RESERVED");
    }
    const existing = tenantRepository.findBySubdomain(input.subdomain);
    const existingInDb = await saasTenantRepository.findBySubdomain(input.subdomain);
    if (existing || existingInDb) {
      throw new AppError("Subdomain already in use", HTTP_STATUS.CONFLICT, "SUBDOMAIN_EXISTS");
    }
    const tenant = tenantRepository.create(input);
    // The SaaS registry is the source of truth when a database is configured. A failure here
    // must surface as an error, never as a silent "201 Created" for a half-made tenant.
    if (env.databaseUrl) {
      try {
        await saasTenantRepository.upsertFromTenant(tenant, "STARTER");
        await subscriptionRepository.createInitialSubscription(tenant.id, "STARTER");
      } catch (err) {
        logger.error({ err, tenantId: tenant.id }, "SaaS registry write failed");
        throw new AppError("Could not create tenant", HTTP_STATUS.INTERNAL_SERVER_ERROR, "TENANT_PERSIST_FAILED");
      }
    }
    return tenant;
  },

  getTenantConfig(tenantId: string): Tenant["configuration"] {
    const tenant = tenantRepository.findById(tenantId);
    if (!tenant) {
      throw new AppError("Tenant not found", HTTP_STATUS.NOT_FOUND, "TENANT_NOT_FOUND");
    }
    return tenant.configuration;
  },

  async resolveTenantConfiguration(tenantId: string): Promise<Tenant["configuration"]> {
    const row = await saasTenantRepository.findById(tenantId);
    if (row) {
      return row.configuration;
    }
    return this.getTenantConfig(tenantId);
  },

  async upgradePlan(tenantId: string, plan: SubscriptionPlan): Promise<void> {
    const tenant = tenantRepository.findById(tenantId);
    const pgRow = await saasTenantRepository.findById(tenantId);
    if (!tenant && !pgRow) {
      throw new AppError("Tenant not found", HTTP_STATUS.NOT_FOUND, "TENANT_NOT_FOUND");
    }
    try {
      if (tenant) {
        await saasTenantRepository.upsertFromTenant(tenant, plan);
      } else {
        await saasTenantRepository.setPlan(tenantId, plan);
      }
    } catch (err) {
      logger.warn({ err, tenantId }, "plan sync skipped");
    }
    try {
      await subscriptionRepository.createInitialSubscription(tenantId, plan);
    } catch (err) {
      logger.warn({ err, tenantId }, "subscription row insert skipped");
    }
  },

  /**
   * Labs offered on the login screen. Only active labs; the platform tenant is excluded (it
   * has its own portal). Returns id and label only: no contact details or internal config.
   */
  async listLoginTenants(): Promise<TenantLoginOption[]> {
    const options = new Map<string, TenantLoginOption>();

    const pgTenants = await saasTenantRepository.listAll();
    for (const row of pgTenants) {
      if (row.id === "platform") continue;
      if (row.subscriptionStatus === "SUSPENDED" || row.subscriptionStatus === "CANCELED") continue;
      const displayName = row.configuration?.brandingName?.trim() || row.name;
      options.set(row.id, { id: row.id, label: `${displayName} (${row.subdomain})` });
    }

    for (const row of tenantRepository.listAll()) {
      if (row.id === "platform" || options.has(row.id)) continue;
      const displayName = row.configuration?.brandingName?.trim() || row.name;
      options.set(row.id, { id: row.id, label: `${displayName} (${row.subdomain})` });
    }

    if (env.authSeedDemoUser && !options.has(env.authSeedTenantId)) {
      options.set(env.authSeedTenantId, {
        id: env.authSeedTenantId,
        label: `Demo Tenant (${env.authSeedTenantId})`
      });
    }

    return Array.from(options.values());
  }
};
