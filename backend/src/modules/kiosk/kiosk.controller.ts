import { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { mobile10Schema } from "../../common/validation/mobileSchema";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { validate } from "../../common/middleware/validate.middleware";
import { kioskService, smartReportService } from "./kiosk.service";
import { kioskDeviceOf, kioskDeviceService } from "./kiosk.device";
import { routeParam } from "../../common/http/routeParam";

export const kioskCatalog = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const device = kioskDeviceOf(res);
    const catalog = await kioskService.getCatalog(device.tenantId);
    res.status(HTTP_STATUS.OK).json({ success: true, data: catalog });
  } catch (err) {
    next(err);
  }
};

export const kioskBookSchema = validate(
  z.object({
    body: z.object({
      mobile: mobile10Schema,
      patientName: z.string().trim().max(120).optional(),
      testIds: z.array(z.string().uuid()).min(1).max(30),
      paymentReference: z.string().trim().min(4).max(80).optional()
    })
  })
);

export const kioskBook = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const result = await kioskService.bookAndToken(kioskDeviceOf(res), req.body);
    res.status(HTTP_STATUS.CREATED).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
};

export const kioskConfirmPaymentSchema = validate(
  z.object({
    body: z.object({
      tokenId: z.string().uuid(),
      transactionReference: z.string().trim().min(4).max(80)
    })
  })
);

/** Records the patient's UPI reference for desk verification; the invoice is NOT marked paid here. */
export const kioskConfirmPayment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const token = await kioskService.submitPaymentClaim(
      kioskDeviceOf(res),
      req.body.tokenId,
      req.body.transactionReference
    );
    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: {
        token,
        paymentVerification: token.paymentStatus === "PAID" ? "VERIFIED" : "PENDING_DESK_VERIFICATION"
      }
    });
  } catch (err) {
    next(err);
  }
};

export const magicReportSchema = validate(
  z.object({
    params: z.object({ token: z.string().min(6).max(64).regex(/^[A-Za-z0-9_-]+$/) })
  })
);

export const getMagicReport = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const report = await smartReportService.resolveMagicLink(routeParam(req.params.token) as string);
    res.status(HTTP_STATUS.OK).json({ success: true, data: report });
  } catch (err) {
    next(err);
  }
};

export const createMagicLink = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const orderId = routeParam(req.params.orderId) as string;
    const link = await smartReportService.createMagicLink(req.tenantId, orderId);
    res.status(HTTP_STATUS.CREATED).json({ success: true, data: link });
  } catch (err) {
    next(err);
  }
};

export const registerKioskDevice = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId || !req.authUser?.userId) {
      throw new AppError("Auth/tenant required", HTTP_STATUS.BAD_REQUEST, "CONTEXT_REQUIRED");
    }
    const result = await kioskDeviceService.register(req.tenantId, String(req.body.name), req.authUser.userId);
    res.status(HTTP_STATUS.CREATED).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
};

export const listKioskDevices = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) throw new AppError("Tenant required", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    const devices = await kioskDeviceService.list(req.tenantId);
    res.status(HTTP_STATUS.OK).json({ success: true, data: { devices } });
  } catch (err) {
    next(err);
  }
};

export const revokeKioskDevice = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) throw new AppError("Tenant required", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    await kioskDeviceService.revoke(req.tenantId, routeParam(req.params.deviceId) as string);
    res.status(HTTP_STATUS.OK).json({ success: true, data: { revoked: true } });
  } catch (err) {
    next(err);
  }
};
