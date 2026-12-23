import { httpClient } from "../../services/http";

export type OnboardingStepId =
  | "organization"
  | "location"
  | "branding"
  | "departments"
  | "catalog"
  | "pricing"
  | "reportTemplates"
  | "staff"
  | "roles"
  | "billing"
  | "notifications"
  | "review";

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

export const ONBOARDING_QUERY_KEY = ["tenant-onboarding"] as const;

export const onboardingApi = {
  async status(): Promise<OnboardingStatus> {
    const { data } = await httpClient.get<{ onboarding: OnboardingStatus }>("/tenants/onboarding");
    return data.onboarding;
  },
  async acknowledge(step: OnboardingStepId): Promise<OnboardingStatus> {
    const { data } = await httpClient.post<{ onboarding: OnboardingStatus }>("/tenants/onboarding/acknowledge", { step });
    return data.onboarding;
  },
  async complete(): Promise<OnboardingStatus> {
    const { data } = await httpClient.post<{ onboarding: OnboardingStatus }>("/tenants/onboarding/complete");
    return data.onboarding;
  }
};
