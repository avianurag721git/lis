import path from "path";
import dotenv from "dotenv";
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

import { randomUUID } from "crypto";
import bcrypt from "bcryptjs";
import { db } from "../database/postgres";
import { defaultReportLayout } from "../modules/saas/reportLayout.types";
import { upsertAuthUserInDatabase } from "../modules/auth/auth.userStore";
import { User } from "../modules/auth/auth.types";
import { ROLE_DEFAULT_PERMISSIONS } from "../modules/auth/permissions";

const PLATFORM_TENANT_ID = "platform";
const PLATFORM_SUBDOMAIN = "platform";

/**
 * Operator bootstrap. Credentials come from the environment, never from source code, and are
 * never printed. Refuses to run in production unless ALLOW_PLATFORM_BOOTSTRAP=true is set.
 */
function requireBootstrapCredentials(): { email: string; password: string } {
  const email = (process.env.SUPER_ADMIN_EMAIL ?? "").trim().toLowerCase();
  const password = process.env.SUPER_ADMIN_PASSWORD ?? "";
  if (!email || !email.includes("@")) {
    throw new Error("SUPER_ADMIN_EMAIL is required");
  }
  if (password.length < 12 || password.length > 72) {
    throw new Error("SUPER_ADMIN_PASSWORD must be 12 to 72 characters");
  }
  return { email, password };
}

async function provisionSuperAdminTenant() {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_PLATFORM_BOOTSTRAP !== "true") {
    throw new Error("Refusing to bootstrap the platform tenant in production without ALLOW_PLATFORM_BOOTSTRAP=true");
  }
  const { email: SUPER_ADMIN_EMAIL, password: SUPER_ADMIN_PASS } = requireBootstrapCredentials();
  console.log("=== Provisioning Super Admin Tenant and Master Config ===");

  const branding = {
    logoUrl: null,
    primaryColor: "#0284c7",
    secondaryColor: "#6366f1",
    labHeaderAddress: "Platform Central Operations & Laboratory HQ",
    nablRegNo: "NABL-PLT-0001",
    phone: "+1-800-LIS-ADMIN",
    email: "admin@lis.com",
    website: "www.lis.local",
    showNablBadge: true,
    showNabhBadge: true,
    accreditationLine: "Master Platform Administration · Full System Oversight",
    processedAtLabel: "Platform Central Lab, HQ",
    reportDisclaimer:
      "This is a computer Generated medical diagnostic report that has been validated by Authorized medical practitioner/Doctor, the report does not need physical signature.",
    reportLayout: defaultReportLayout()
  };

  const settings = {
    maxUsers: 99999,
    maxBranches: 999,
    enabledModules: [
      "patients",
      "orders",
      "samples",
      "lab_results",
      "billing",
      "b2b",
      "inventory",
      "pathologist",
      "analytics",
      "hl7_astm"
    ]
  };

  const finance = {
    defaultGstPercent: 18,
    labGstin: "",
    currencyCode: "INR",
    invoicePrefix: "PLT",
    placeOfSupply: "Central HQ"
  };

  const configuration = {
    brandingName: "LIS Platform HQ",
    logoUrl: null,
    reportTemplate: "DETAILED",
    branding,
    settings,
    finance
  };

  const featureFlags = {
    analytics: true,
    refunds: true,
    operations_console: true,
    advanced_audit: true,
    api_bulk: true
  };

  // 1. Upsert saas_tenants
  await db.query(
    `INSERT INTO saas_tenants (
      id, subdomain, name, plan, subscription_status, feature_flags, configuration, branding, settings, created_at, updated_at
    )
    VALUES ($1, $2, $3, 'ENTERPRISE', 'ACTIVE', $4::jsonb, $5::jsonb, $6::jsonb, $7::jsonb, NOW(), NOW())
    ON CONFLICT (id) DO UPDATE SET
      subdomain = EXCLUDED.subdomain,
      name = EXCLUDED.name,
      plan = 'ENTERPRISE',
      subscription_status = 'ACTIVE',
      feature_flags = EXCLUDED.feature_flags,
      configuration = EXCLUDED.configuration,
      branding = EXCLUDED.branding,
      settings = EXCLUDED.settings,
      updated_at = NOW();`,
    [
      PLATFORM_TENANT_ID,
      PLATFORM_SUBDOMAIN,
      "LIS Platform Administration",
      JSON.stringify(featureFlags),
      JSON.stringify(configuration),
      JSON.stringify(branding),
      JSON.stringify(settings)
    ]
  );
  console.log("✓ saas_tenants: Platform tenant configured as ENTERPRISE (Active)");

  // 2. Upsert subscription
  const subRes = await db.query(
    `SELECT id FROM subscriptions WHERE tenant_id = $1 LIMIT 1;`,
    [PLATFORM_TENANT_ID]
  );
  if (subRes.rows.length === 0) {
    await db.query(
      `INSERT INTO subscriptions (
        id, tenant_id, plan, status, current_period_start, current_period_end, cancel_at_period_end, created_at
      )
      VALUES ($1, $2, 'ENTERPRISE', 'ACTIVE', NOW(), NOW() + INTERVAL '10 years', false, NOW());`,
      [randomUUID(), PLATFORM_TENANT_ID]
    );
    console.log("✓ subscriptions: Platform Enterprise subscription created");
  } else {
    await db.query(
      `UPDATE subscriptions 
       SET plan = 'ENTERPRISE', status = 'ACTIVE', current_period_end = NOW() + INTERVAL '10 years'
       WHERE tenant_id = $1;`,
      [PLATFORM_TENANT_ID]
    );
    console.log("✓ subscriptions: Platform subscription updated to ENTERPRISE");
  }

  // 3. Upsert tenant_usage_metrics
  await db.query(
    `INSERT INTO tenant_usage_metrics (tenant_id, active_users, sample_volume_month, updated_at)
     VALUES ($1, 2, 0, NOW())
     ON CONFLICT (tenant_id) DO UPDATE SET
       active_users = EXCLUDED.active_users,
       updated_at = NOW();`,
    [PLATFORM_TENANT_ID]
  );
  console.log("✓ tenant_usage_metrics: Metrics initialized for platform tenant");

  // 4. Upsert Departments for Platform (so clinical / catalog tools work if tested under platform)
  const depCheck = await db.query(
    `SELECT id FROM departments WHERE tenant_id = $1;`,
    [PLATFORM_TENANT_ID]
  );
  if (depCheck.rows.length === 0) {
    await db.query(
      `INSERT INTO departments (id, tenant_id, name, created_at)
       VALUES 
        ($1, $2, 'Central Hematology', NOW()),
        ($3, $2, 'Clinical Biochemistry', NOW()),
        ($4, $2, 'Molecular & Immunology', NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [randomUUID(), PLATFORM_TENANT_ID, randomUUID(), randomUUID()]
    );
    console.log("✓ departments: Default core departments created for platform tenant");
  }

  // 5. Ensure Super Admin Users in auth_users
  const passwordHash = await bcrypt.hash(SUPER_ADMIN_PASS, 12);
  const permissions = [...ROLE_DEFAULT_PERMISSIONS.SUPER_ADMIN];

  const superAdminUser: User = {
    id: "399f04c8-678b-4a0c-90a0-7b07e1146d2b",
    tenantId: PLATFORM_TENANT_ID,
    name: "Platform Super Admin (Owner)",
    email: SUPER_ADMIN_EMAIL,
    passwordHash,
    role: "SUPER_ADMIN",
    customPermissions: permissions,
    refreshTokenHash: null,
    createdAt: new Date().toISOString(),
    isActive: true,
    mustChangePassword: false
  };

  await upsertAuthUserInDatabase(superAdminUser, { updatePassword: true });
  console.log(`✓ auth_users: Super Admin ${SUPER_ADMIN_EMAIL} active`);

  console.log("\n==========================================");
  console.log("SUPER ADMIN TENANT & ACCOUNT SET UP");
  console.log("==========================================");
  console.log("Tenant / Organization ID : platform");
  console.log("Subdomain                : platform");
  console.log("Plan                     : ENTERPRISE");
  console.log(`Owner Email              : ${SUPER_ADMIN_EMAIL}`);
  console.log("Password                 : (taken from SUPER_ADMIN_PASSWORD, not shown)");
  console.log("==========================================\n");

  process.exit(0);
}

provisionSuperAdminTenant().catch((err) => {
  console.error("Failed to provision super admin tenant:", err);
  process.exit(1);
});
