import { NextFunction, Request, Response } from "express";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { routeParam } from "../../common/http/routeParam";
import { reportLayoutTemplatesService } from "./reportTemplates.service";

const ok = (res: Response, data: unknown, status: number = HTTP_STATUS.OK): void => {
  res.status(status).json({ success: true, data });
};

const ctx = (req: Request): { tenantId: string; userId: string } => {
  if (!req.tenantId || !req.authUser?.userId) {
    throw new AppError("Auth/tenant required", HTTP_STATUS.BAD_REQUEST, "CONTEXT_REQUIRED");
  }
  return { tenantId: req.tenantId, userId: req.authUser.userId };
};

const handler =
  (fn: (req: Request, res: Response) => Promise<void>) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await fn(req, res);
    } catch (err) {
      next(err);
    }
  };

const templateId = (req: Request): string => routeParam(req.params.templateId)!;

export const listTemplatesHandler = handler(async (req, res) => {
  const { tenantId } = ctx(req);
  const templates = await reportLayoutTemplatesService.list(tenantId, {
    includeArchived: (req.query as { includeArchived?: string }).includeArchived === "true"
  });
  ok(res, { templates });
});

export const labLayoutHandler = handler(async (req, res) => {
  const { tenantId } = ctx(req);
  ok(res, await reportLayoutTemplatesService.currentLabLayout(tenantId));
});

export const getTemplateHandler = handler(async (req, res) => {
  const { tenantId } = ctx(req);
  ok(res, { template: await reportLayoutTemplatesService.get(tenantId, templateId(req)) });
});

export const getTemplateVersionHandler = handler(async (req, res) => {
  const { tenantId } = ctx(req);
  const version = Number(routeParam(req.params.version));
  ok(res, { version: await reportLayoutTemplatesService.getVersion(tenantId, templateId(req), version) });
});

export const createTemplateHandler = handler(async (req, res) => {
  const { tenantId, userId } = ctx(req);
  ok(res, { template: await reportLayoutTemplatesService.create(tenantId, userId, req.body) }, HTTP_STATUS.CREATED);
});

export const duplicateTemplateHandler = handler(async (req, res) => {
  const { tenantId, userId } = ctx(req);
  const template = await reportLayoutTemplatesService.duplicate(tenantId, userId, templateId(req), String(req.body.name));
  ok(res, { template }, HTTP_STATUS.CREATED);
});

export const publishVersionHandler = handler(async (req, res) => {
  const { tenantId, userId } = ctx(req);
  ok(res, { template: await reportLayoutTemplatesService.publishVersion(tenantId, userId, templateId(req), req.body) });
});

export const updateTemplateHandler = handler(async (req, res) => {
  const { tenantId, userId } = ctx(req);
  ok(res, { template: await reportLayoutTemplatesService.updateDetails(tenantId, userId, templateId(req), req.body) });
});

export const setTemplateStatusHandler = handler(async (req, res) => {
  const { tenantId, userId } = ctx(req);
  const status = (req.body as { status: "ACTIVE" | "INACTIVE" | "ARCHIVED" }).status;
  ok(res, { template: await reportLayoutTemplatesService.setStatus(tenantId, userId, templateId(req), status) });
});

export const setDefaultTemplateHandler = handler(async (req, res) => {
  const { tenantId, userId } = ctx(req);
  ok(res, { template: await reportLayoutTemplatesService.setDefault(tenantId, userId, templateId(req)) });
});
