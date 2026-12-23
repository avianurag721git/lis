import { defaultFinance } from "../saas/saas.types";
import { saasTenantRepository } from "../saas/saasTenant.repository";

/** Resolve the tenant's configured default GST % (ERP finance setting). */
export const resolveTenantDefaultGst = async (tenantId: string): Promise<number> => {
  try {
    return await saasTenantRepository.getDefaultGstPercent(tenantId);
  } catch {
    return defaultFinance().defaultGstPercent;
  }
};

/** GSTIN snapshot for a new invoice; blank when the tenant has not configured one. */
export const resolveTenantLabGstin = async (tenantId: string): Promise<string> => {
  try {
    return await saasTenantRepository.getLabGstin(tenantId);
  } catch {
    return "";
  }
};
