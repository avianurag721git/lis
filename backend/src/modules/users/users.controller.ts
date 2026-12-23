import { NextFunction, Request, Response } from "express";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { AppError } from "../../common/errors/AppError";
import { StaffRole, usersService } from "./users.service";
import { routeParam } from "../../common/http/routeParam";

const ok = <T>(res: Response, data: T, status: number = HTTP_STATUS.OK): void => {
  res.status(status).json({ success: true, data });
};

export const listTenantUsersHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      res.status(HTTP_STATUS.BAD_REQUEST).json({ success: false, message: "Tenant required" });
      return;
    }
    ok(res, { users: await usersService.listTenantStaff(req.tenantId) });
  } catch (err) {
    next(err);
  }
};

export const patchUserPermissionsHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.tenantId || !req.authUser?.userId) {
      res.status(HTTP_STATUS.BAD_REQUEST).json({ success: false, message: "Tenant required" });
      return;
    }
    const user = await usersService.updatePermissions({
      tenantId: req.tenantId,
      targetUserId: routeParam(req.params.userId) as string,
      permissions: req.body.permissions,
      modifiedByUserId: req.authUser.userId
    });
    ok(res, { user });
  } catch (err) {
    next(err);
  }
};

const actor = (req: Request): { tenantId: string; userId: string; role: string } => {
  if (!req.tenantId || !req.authUser) {
    throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
  }
  return { tenantId: req.tenantId, userId: req.authUser.userId, role: req.authUser.role };
};

export const createStaffHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const a = actor(req);
    const result = await usersService.createStaff({
      tenantId: a.tenantId,
      actorUserId: a.userId,
      actorRole: a.role,
      ...(req.body as { name: string; email: string; role: StaffRole })
    });
    res.setHeader("Cache-Control", "no-store");
    ok(res, result, HTTP_STATUS.CREATED);
  } catch (err) {
    next(err);
  }
};

export const updateStaffHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const a = actor(req);
    const body = req.body as { name?: string; role?: StaffRole };
    const user = await usersService.updateStaff({
      tenantId: a.tenantId,
      actorUserId: a.userId,
      actorRole: a.role,
      targetUserId: routeParam(req.params.userId) as string,
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.role !== undefined ? { role: body.role } : {})
    });
    ok(res, { user });
  } catch (err) {
    next(err);
  }
};

export const setStaffActiveHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const a = actor(req);
    const body = req.body as { active: boolean; reason?: string };
    const user = await usersService.setActive({
      tenantId: a.tenantId,
      actorUserId: a.userId,
      targetUserId: routeParam(req.params.userId) as string,
      active: body.active,
      ...(body.reason ? { reason: body.reason } : {})
    });
    ok(res, { user });
  } catch (err) {
    next(err);
  }
};

export const resetStaffPasswordHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const a = actor(req);
    const result = await usersService.resetPassword({
      tenantId: a.tenantId,
      actorUserId: a.userId,
      targetUserId: routeParam(req.params.userId) as string
    });
    res.setHeader("Cache-Control", "no-store");
    ok(res, result);
  } catch (err) {
    next(err);
  }
};

export const getRoleDefaultsHandler = (req: Request, res: Response, next: NextFunction): void => {
  try {
    ok(res, { role: routeParam(req.params.role), permissions: usersService.roleDefaults(routeParam(req.params.role) as string) });
  } catch (err) {
    next(err);
  }
};
