import { NextFunction, Request, Response } from "express";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { ordersService } from "./orders.service";
import { emitOrderBooked } from "../../realtime/sampleEvents";
import { getOrderPipelineStatus } from "./orderLifecycle.util";
import { routeParam } from "../../common/http/routeParam";
import { isFranchiseeUser, resolveFranchiseeScope } from "../b2b/b2b.access";
import type { BookOrderInput } from "./orders.types";
import { auditService } from "../audit/audit.service";
import { idempotencyKeyOf } from "../cashier/cashier.controller";

const ok = <T>(res: Response, data: T, status: number = HTTP_STATUS.OK): void => {
  res.status(status).json({ success: true, data });
};

export const bookOrder = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId || !req.authUser?.userId) {
      throw new AppError("Auth/tenant context missing", HTTP_STATUS.BAD_REQUEST, "CONTEXT_REQUIRED");
    }
    let input = req.body as BookOrderInput;
    if (isFranchiseeUser(req.authUser.role)) {
      if (input.collectionType !== "B2B_FRANCHISEE") {
        throw new AppError("Franchisee accounts can only book B2B orders", HTTP_STATUS.FORBIDDEN, "FRANCHISEE_SCOPE_VIOLATION");
      }
      input = { ...input, franchiseeId: await resolveFranchiseeScope(req, input.franchiseeId) };
    }
    const { replayed, ...data } = await ordersService.book(
      req.tenantId,
      req.authUser.userId,
      input,
      { role: req.authUser.role, permissions: req.authUser.permissions },
      idempotencyKeyOf(req)
    );
    if (replayed) {
      res.setHeader("Idempotent-Replayed", "true");
      ok(res, data, HTTP_STATUS.OK);
      return;
    }
    emitOrderBooked(req.tenantId, data.order.id);
    auditService.log({
      userId: req.authUser.userId,
      tenantId: req.tenantId,
      action: "CREATE",
      entity: "order_booking",
      entityId: data.order.id,
      metadata: { orderNumber: data.order.orderNumber, itemCount: data.items.length }
    });
    ok(res, data, HTTP_STATUS.CREATED);
  } catch (err) {
    next(err);
  }
};

export const cancelOrder = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId || !req.authUser?.userId) {
      throw new AppError("Auth/tenant context missing", HTTP_STATUS.BAD_REQUEST, "CONTEXT_REQUIRED");
    }
    const orderId = routeParam(req.params.orderId)!;
    const reason = String((req.body as { reason: string }).reason).trim();
    const result = await ordersService.cancel(req.tenantId, req.authUser.userId, orderId, reason);
    auditService.log({
      userId: req.authUser.userId,
      tenantId: req.tenantId,
      action: "BILL_CANCELLED",
      entity: "order_booking",
      entityId: orderId,
      metadata: {
        status: "CANCELLED",
        reason,
        cashierRefundMinor: result.cashierRefundMinor,
        walletRefundMinor: result.walletRefundMinor
      }
    });
    ok(res, result);
  } catch (err) {
    next(err);
  }
};

export const listOrderCatalog = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const data = await ordersService.listCatalog(req.tenantId);
    ok(res, data);
  } catch (err) {
    next(err);
  }
};

export const listHomeCollectionOrders = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const data = await ordersService.listHomeCollection(req.tenantId, {
      userId: req.authUser?.userId ?? "",
      role: req.authUser?.role ?? ""
    });
    ok(res, { orders: data });
  } catch (err) {
    next(err);
  }
};

export const listHomeCollectionCollectors = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const collectors = await ordersService.listCollectors(req.tenantId);
    ok(res, { collectors });
  } catch (err) {
    next(err);
  }
};

export const assignCollector = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId || !req.authUser?.userId) {
      throw new AppError("Auth/tenant context missing", HTTP_STATUS.BAD_REQUEST, "CONTEXT_REQUIRED");
    }
    const orderId = routeParam(req.params.orderId);
    if (!orderId) {
      throw new AppError("orderId required", HTTP_STATUS.BAD_REQUEST, "ORDER_ID_REQUIRED");
    }
    const order = await ordersService.assignCollector(req.tenantId, orderId, req.body);
    auditService.log({
      userId: req.authUser.userId,
      tenantId: req.tenantId,
      action: "UPDATE",
      entity: "order_booking",
      entityId: orderId,
      metadata: {
        assignedPhlebotomistId: order.assignedPhlebotomistId,
        preferredCollectionTime: order.preferredCollectionTime
      }
    });
    ok(res, { order });
  } catch (err) {
    next(err);
  }
};

export const cancelHomeVisit = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId || !req.authUser?.userId) {
      throw new AppError("Auth/tenant context missing", HTTP_STATUS.BAD_REQUEST, "CONTEXT_REQUIRED");
    }
    const orderId = routeParam(req.params.orderId)!;
    const listed = await ordersService.listHomeCollection(req.tenantId);
    if (!listed.some((row) => row.order.id === orderId)) {
      throw new AppError("Home-collection visit not found", HTTP_STATUS.NOT_FOUND, "ORDER_NOT_FOUND");
    }
    const reason = String((req.body as { reason: string }).reason).trim();
    const result = await ordersService.cancel(req.tenantId, req.authUser.userId, orderId, reason);
    auditService.log({
      userId: req.authUser.userId,
      tenantId: req.tenantId,
      action: "BILL_CANCELLED",
      entity: "order_booking",
      entityId: orderId,
      metadata: { status: "CANCELLED", reason, homeVisit: true }
    });
    ok(res, result);
  } catch (err) {
    next(err);
  }
};

export const getOrderPipeline = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const orderId = routeParam(req.params.orderId);
    if (!orderId) {
      throw new AppError("orderId required", HTTP_STATUS.BAD_REQUEST, "ORDER_ID_REQUIRED");
    }
    const pipeline = await getOrderPipelineStatus(req.tenantId, orderId);
    ok(res, { pipeline });
  } catch (err) {
    next(err);
  }
};
