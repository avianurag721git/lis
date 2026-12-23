import { z } from "zod";
import { ONBOARDING_STEP_IDS } from "./onboarding.service";

export const acknowledgeOnboardingSchema = z.object({
  body: z.object({
    step: z.enum(ONBOARDING_STEP_IDS)
  })
});
