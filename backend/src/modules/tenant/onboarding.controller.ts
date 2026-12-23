import { NextFunction, Request, Response } from "express";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { onboardingService, OnboardingStepId } from "./onboarding.service";

const ctx = (req: Request): { tenantId: string; userId: string } => {
  if (!req.tenantId || !req.authUser) {
    throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
  }
  return { tenantId: req.tenantId, userId: req.authUser.userId };
};

export const getOnboardingStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.setHeader("Cache-Control", "no-store");
    res.status(HTTP_STATUS.OK).json({ onboarding: await onboardingService.status(ctx(req).tenantId) });
  } catch (err) {
    next(err);
  }
};

export const acknowledgeOnboardingStep = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { tenantId, userId } = ctx(req);
    const step = (req.body as { step: OnboardingStepId }).step;
    res.status(HTTP_STATUS.OK).json({ onboarding: await onboardingService.acknowledge(tenantId, userId, step) });
  } catch (err) {
    next(err);
  }
};

export const completeOnboarding = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { tenantId, userId } = ctx(req);
    res.status(HTTP_STATUS.OK).json({ onboarding: await onboardingService.complete(tenantId, userId) });
  } catch (err) {
    next(err);
  }
};
