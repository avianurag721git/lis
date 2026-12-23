import { db } from "../../database/postgres";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { auditService } from "../audit/audit.service";
import { saasTenantRepository } from "../saas/saasTenant.repository";

export const ONBOARDING_STEP_IDS = [
  "organization",
  "location",
  "branding",
  "departments",
  "catalog",
  "pricing",
  "reportTemplates",
  "staff",
  "roles",
  "billing",
  "notifications",
  "review"
] as const;
export type OnboardingStepId = (typeof ONBOARDING_STEP_IDS)[number];

/** Steps with no objective data signal; the lab manager confirms them explicitly. */
export const ACKNOWLEDGEABLE_STEPS: readonly OnboardingStepId[] = ["branding", "billing", "notifications"];

/** A lab cannot be marked live until these are done: it could not issue a correct, billable report otherwise. */
export const REQUIRED_STEPS: readonly OnboardingStepId[] = [
  "organization",
  "location",
  "departments",
  "catalog",
  "pricing",
  "reportTemplates",
  "roles"
];

export type OnboardingStep = {
  id: OnboardingStepId;
  done: boolean;
  required: boolean;
  acknowledgeable: boolean;
  detail: string;
};

export type OnboardingStatus = {
  tenantId: string;
  steps: OnboardingStep[];
  progressPercent: number;
  requiredRemaining: OnboardingStepId[];
  completedAt: string | null;
};

const count = async (sql: string, params: unknown[]): Promise<number> =>
  Number((await db.query(sql, params)).rows[0]?.c ?? 0);

const loadState = async (
  tenantId: string
): Promise<{ acknowledged: OnboardingStepId[]; completedAt: string | null }> => {
  const row = (
    await db.query(`SELECT acknowledged_steps, completed_at FROM tenant_onboarding WHERE tenant_id = $1`, [tenantId])
  ).rows[0];
  const raw = row?.acknowledged_steps;
  const acknowledged = (Array.isArray(raw) ? raw : []).filter((s: unknown): s is OnboardingStepId =>
    ONBOARDING_STEP_IDS.includes(s as OnboardingStepId)
  );
  return { acknowledged, completedAt: row?.completed_at ? new Date(row.completed_at).toISOString() : null };
};

export const onboardingService = {
  async status(tenantId: string): Promise<OnboardingStatus> {
    const tenant = await saasTenantRepository.findById(tenantId);
    if (!tenant) throw new AppError("Tenant not found", HTTP_STATUS.NOT_FOUND, "TENANT_NOT_FOUND");
    const { acknowledged, completedAt } = await loadState(tenantId);
    const b = tenant.branding;
    const finance = tenant.configuration.finance;

    const [departments, testsWithParams, activeTests, unpricedTests, activeTemplates, staff, approvers] =
      await Promise.all([
        count(`SELECT COUNT(*)::int AS c FROM departments WHERE tenant_id = $1`, [tenantId]),
        count(
          `SELECT COUNT(DISTINCT t.id)::int AS c FROM tests t
           JOIN test_parameter_assignments a ON a.test_id = t.id AND a.tenant_id = t.tenant_id
           WHERE t.tenant_id = $1 AND t.is_active`,
          [tenantId]
        ),
        count(`SELECT COUNT(*)::int AS c FROM tests WHERE tenant_id = $1 AND is_active`, [tenantId]),
        count(`SELECT COUNT(*)::int AS c FROM tests WHERE tenant_id = $1 AND is_active AND price_minor <= 0`, [
          tenantId
        ]),
        count(
          `SELECT COUNT(*)::int AS c FROM report_layout_templates WHERE tenant_id = $1 AND status = 'ACTIVE'`,
          [tenantId]
        ),
        count(
          `SELECT COUNT(*)::int AS c FROM auth_users
           WHERE tenant_id = $1 AND is_active AND upper(role) NOT IN ('PATIENT', 'SUPER_ADMIN')`,
          [tenantId]
        ),
        count(
          `SELECT COUNT(*)::int AS c FROM auth_users
           WHERE tenant_id = $1 AND is_active AND upper(role) = 'PATHOLOGIST'`,
          [tenantId]
        )
      ]);

    const ack = (id: OnboardingStepId): boolean => acknowledged.includes(id);
    const hasContact = Boolean(b.phone?.trim() || b.email?.trim());
    const checks: Record<OnboardingStepId, { done: boolean; detail: string }> = {
      organization: {
        done: Boolean(tenant.configuration.brandingName?.trim() && b.labHeaderAddress?.trim() && hasContact),
        detail: "Lab name, address and a phone or email shown on reports."
      },
      location: {
        done: Boolean(b.labHeaderAddress?.trim() && finance.placeOfSupply?.trim()),
        detail: "Primary collection site address and state (place of supply) for tax invoices."
      },
      branding: {
        done: Boolean(b.logoUrl) || ack("branding"),
        detail: "Upload a logo and colours, or confirm the defaults."
      },
      departments: { done: departments > 0, detail: `${departments} department(s) configured.` },
      catalog: { done: testsWithParams > 0, detail: `${testsWithParams} active test(s) with parameters.` },
      pricing: {
        done: activeTests > 0 && unpricedTests === 0,
        detail:
          activeTests === 0 ? "No active tests yet." : `${unpricedTests} of ${activeTests} active test(s) have no price.`
      },
      reportTemplates: {
        done: activeTemplates > 0,
        detail: `${activeTemplates} active report template(s).`
      },
      staff: { done: staff > 1, detail: `${staff} active staff account(s).` },
      roles: {
        done: approvers > 0,
        detail: approvers > 0 ? `${approvers} pathologist(s) can approve reports.` : "Add at least one pathologist to approve reports."
      },
      billing: {
        done: ack("billing"),
        detail: "Review GST rate, GSTIN and invoice prefix, then confirm."
      },
      notifications: {
        done: ack("notifications"),
        detail: "Review patient report delivery settings, then confirm."
      },
      review: { done: Boolean(completedAt), detail: "Mark the laboratory as ready for live use." }
    };

    const steps: OnboardingStep[] = ONBOARDING_STEP_IDS.map((id) => ({
      id,
      done: checks[id].done,
      required: REQUIRED_STEPS.includes(id),
      acknowledgeable: ACKNOWLEDGEABLE_STEPS.includes(id),
      detail: checks[id].detail
    }));
    const doneCount = steps.filter((s) => s.done).length;
    return {
      tenantId,
      steps,
      progressPercent: Math.round((doneCount / steps.length) * 100),
      requiredRemaining: steps.filter((s) => s.required && !s.done).map((s) => s.id),
      completedAt
    };
  },

  async acknowledge(tenantId: string, userId: string, step: OnboardingStepId): Promise<OnboardingStatus> {
    if (!ACKNOWLEDGEABLE_STEPS.includes(step)) {
      throw new AppError("This step is completed by configuring it, not by confirmation", HTTP_STATUS.BAD_REQUEST, "STEP_NOT_ACKNOWLEDGEABLE");
    }
    await db.query(
      `INSERT INTO tenant_onboarding (tenant_id, acknowledged_steps, updated_at)
       VALUES ($1, jsonb_build_array($2::text), NOW())
       ON CONFLICT (tenant_id) DO UPDATE
         SET acknowledged_steps = CASE
               WHEN tenant_onboarding.acknowledged_steps ? $2 THEN tenant_onboarding.acknowledged_steps
               ELSE tenant_onboarding.acknowledged_steps || jsonb_build_array($2::text)
             END,
             updated_at = NOW()`,
      [tenantId, step]
    );
    await auditService.log({
      userId,
      tenantId,
      action: "UPDATE",
      entity: "TenantOnboarding",
      entityId: tenantId,
      metadata: { acknowledgedStep: step }
    });
    return this.status(tenantId);
  },

  async complete(tenantId: string, userId: string): Promise<OnboardingStatus> {
    const current = await this.status(tenantId);
    if (current.requiredRemaining.length > 0) {
      throw new AppError(
        `Finish the required setup steps first: ${current.requiredRemaining.join(", ")}`,
        HTTP_STATUS.CONFLICT,
        "ONBOARDING_INCOMPLETE"
      );
    }
    if (current.completedAt) return current;
    await db.query(
      `INSERT INTO tenant_onboarding (tenant_id, completed_at, completed_by_user_id, updated_at)
       VALUES ($1, NOW(), $2, NOW())
       ON CONFLICT (tenant_id) DO UPDATE
         SET completed_at = COALESCE(tenant_onboarding.completed_at, NOW()),
             completed_by_user_id = COALESCE(tenant_onboarding.completed_by_user_id, $2),
             updated_at = NOW()`,
      [tenantId, userId]
    );
    await auditService.log({
      userId,
      tenantId,
      action: "UPDATE",
      entity: "TenantOnboarding",
      entityId: tenantId,
      metadata: { completed: true }
    });
    return this.status(tenantId);
  }
};
