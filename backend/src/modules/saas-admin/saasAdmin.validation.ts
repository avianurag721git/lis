import { z } from "zod";
import { SUBSCRIPTION_PLANS, SUBSCRIPTION_STATUSES } from "../saas/saas.types";
import { REGISTER_ROLES } from "../auth/permissions";
import { passwordCreateSchema } from "../auth/auth.validation";

/** Subdomains that belong to the platform or infrastructure and can never be a lab tenant. */
export const RESERVED_SUBDOMAINS = [
  "platform",
  "api",
  "www",
  "admin",
  "app",
  "mail",
  "static",
  "assets",
  "status",
  "support"
] as const;

const subdomainSchema = z
  .string()
  .trim()
  .min(2)
  .max(60)
  .regex(/^[a-z0-9-]+$/)
  .refine((s) => !(RESERVED_SUBDOMAINS as readonly string[]).includes(s), {
    message: "This subdomain is reserved"
  });

/** Staff roles that a lab can be provisioned with. SUPER_ADMIN is never assignable here. */
const assignableRoleSchema = z.enum(REGISTER_ROLES);

export const createTenantAdminSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(120),
    subdomain: subdomainSchema,
    plan: z.enum(SUBSCRIPTION_PLANS).default("STARTER"),
    customDomain: z.string().trim().max(253).nullable().optional(),
    maxUsers: z.number().min(1).max(100000).optional(),
    maxBranches: z.number().min(1).max(10000).optional(),
    enabledModules: z.array(z.string()).optional(),
    featureFlags: z.record(z.string(), z.boolean()).optional(),
    adminName: z.string().trim().min(2).max(120).optional(),
    adminEmail: z.string().trim().email().optional(),
    adminPassword: passwordCreateSchema.optional(),
    seedClinicalCatalog: z.boolean().optional(),
    labAddress: z.string().trim().max(500).optional(),
    nablRegNo: z.string().trim().max(80).optional(),
    phone: z.string().trim().max(50).optional(),
    email: z.string().trim().email().optional()
  })
});

export const updateTenantAdminSchema = z.object({
  params: z.object({ tenantId: z.string().min(1) }),
  body: z.object({
    name: z.string().trim().min(2).max(120).optional(),
    plan: z.enum(SUBSCRIPTION_PLANS).optional(),
    subscriptionStatus: z.enum(SUBSCRIPTION_STATUSES).optional(),
    enabledModules: z.array(z.string()).optional(),
    featureFlags: z.record(z.string(), z.boolean()).optional(),
    maxUsers: z.number().min(1).max(100000).optional(),
    maxBranches: z.number().min(1).max(10000).optional(),
    suspend: z.boolean().optional()
  })
});

export const tenantParamSchema = z.object({
  params: z.object({ tenantId: z.string().min(1) })
});

export const addTenantUserSchema = z.object({
  params: z.object({ tenantId: z.string().min(1) }),
  body: z.object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email(),
    password: passwordCreateSchema,
    role: assignableRoleSchema
  })
});

export const onboardSchema = z.object({
  body: z.object({
    labName: z.string().trim().min(2).max(120),
    subdomain: subdomainSchema,
    plan: z.enum(SUBSCRIPTION_PLANS).default("STARTER"),
    adminName: z.string().trim().min(2).max(120),
    adminEmail: z.string().trim().email(),
    adminPassword: passwordCreateSchema,
    labAddress: z.string().trim().max(500).optional(),
    nablRegNo: z.string().trim().max(80).optional(),
    primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    secondaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()
  })
});

export const publicBrandingSchema = z.object({
  params: z.object({ subdomain: z.string().min(1) })
});
