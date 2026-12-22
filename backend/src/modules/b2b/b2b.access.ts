import { NextFunction, Request, Response } from "express";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { normalizeRole } from "../auth/permissions";
import { b2bService } from "./b2b.service";

export const isFranchiseeUser = (role: string | undefined): boolean =>
  Boolean(role) && normalizeRole(role as string) === "B2B_FRANCHISEE";

/**
 * Resolve which franchisee the caller may act on. Franchisee users are pinned to the
 * franchisee linked to their account; lab staff must name the franchisee explicitly.
 */
export const resolveFranchiseeScope = async (req: Request, requestedId: string | null | undefined): Promise<string> => {
  const auth = req.authUser;
  if (!auth || !req.tenantId) {
    throw new AppError("Unauthorized", HTTP_STATUS.UNAUTHORIZED, "UNAUTHORIZED");
  }
  if (!isFranchiseeUser(auth.role)) {
    if (!requestedId) {
      throw new AppError("franchiseeId is required", HTTP_STATUS.BAD_REQUEST, "FRANCHISEE_REQUIRED");
    }
    return requestedId;
  }
  const linked = await b2bService.getLinkedFranchiseeId(req.tenantId, auth.userId);
  if (!linked) {
    throw new AppError(
      "Your account is not linked to a franchisee. Ask a lab manager to link it.",
      HTTP_STATUS.FORBIDDEN,
      "FRANCHISEE_LINK_REQUIRED"
    );
  }
  if (requestedId && requestedId !== linked) {
    throw new AppError("You can only access your own franchisee account", HTTP_STATUS.FORBIDDEN, "FRANCHISEE_SCOPE_VIOLATION");
  }
  return linked;
};

/** Blocks franchisee-role users from lab-side administration endpoints. */
export const denyFranchiseeRole = (req: Request, _res: Response, next: NextFunction): void => {
  if (isFranchiseeUser(req.authUser?.role)) {
    next(new AppError("Forbidden", HTTP_STATUS.FORBIDDEN, "FORBIDDEN"));
    return;
  }
  next();
};
