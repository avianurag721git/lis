import { NextFunction, Request, Response } from "express";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { pathologistService } from "./pathologist.service";
import { uploadImageToFreeHost } from "../../common/storage/imageUpload";

const ok = <T>(res: Response, data: T, status: number = HTTP_STATUS.OK): void => {
  res.status(status).json({ success: true, data });
};

export const getReviewQueue = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) throw new AppError("Tenant required", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    const results = await pathologistService.reviewQueue(req.tenantId);
    ok(res, { results });
  } catch (err) {
    next(err);
  }
};

export const verifySingle = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId || !req.authUser?.userId) {
      throw new AppError("Auth/tenant required", HTTP_STATUS.BAD_REQUEST, "CONTEXT_REQUIRED");
    }
    const body = req.body as { labResultId: string; clinicalImpression?: string | null };
    const data = await pathologistService.verifySingle(req.tenantId, req.authUser.userId, {
      labResultId: body.labResultId,
      clinicalImpression: body.clinicalImpression ?? null
    });
    ok(res, data);
  } catch (err) {
    next(err);
  }
};

export const verifyBatch = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId || !req.authUser?.userId) {
      throw new AppError("Auth/tenant required", HTTP_STATUS.BAD_REQUEST, "CONTEXT_REQUIRED");
    }
    const body = req.body as { orderIds?: string[]; labResultIds?: string[] };
    const data = await pathologistService.verifyBatch(req.tenantId, req.authUser.userId, {
      ...(body.orderIds ? { orderIds: body.orderIds } : {}),
      ...(body.labResultIds ? { labResultIds: body.labResultIds } : {})
    });
    ok(res, data);
  } catch (err) {
    next(err);
  }
};

export const rejectRerun = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId || !req.authUser?.userId) {
      throw new AppError("Auth/tenant required", HTTP_STATUS.BAD_REQUEST, "CONTEXT_REQUIRED");
    }
    const body = req.body as { labResultId: string; note: string; recollect?: boolean };
    const result = await pathologistService.rejectRerun(req.tenantId, req.authUser.userId, {
      labResultId: body.labResultId,
      note: body.note,
      recollect: body.recollect === true
    });
    ok(res, { result });
  } catch (err) {
    next(err);
  }
};

export const getProfile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId || !req.authUser?.userId) {
      throw new AppError("Auth/tenant required", HTTP_STATUS.BAD_REQUEST, "CONTEXT_REQUIRED");
    }
    const profile = await pathologistService.getProfile(req.tenantId, req.authUser.userId);
    ok(res, { profile });
  } catch (err) {
    next(err);
  }
};

export const putProfile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId || !req.authUser?.userId) {
      throw new AppError("Auth/tenant required", HTTP_STATUS.BAD_REQUEST, "CONTEXT_REQUIRED");
    }
    const body = req.body as { fullName: string; medicalLicenseNumber: string; digitalSignatureUrl?: string | null };
    const profile = await pathologistService.upsertProfile(req.tenantId, req.authUser.userId, {
      fullName: body.fullName,
      medicalLicenseNumber: body.medicalLicenseNumber,
      digitalSignatureUrl: body.digitalSignatureUrl ?? null
    });
    ok(res, { profile });
  } catch (err) {
    next(err);
  }
};

export const uploadSignatureImage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { dataUrl, filename } = req.body as { dataUrl: string; filename?: string };
    const result = await uploadImageToFreeHost(dataUrl, filename);
    ok(res, result);
  } catch (err) {
    next(err);
  }
};
