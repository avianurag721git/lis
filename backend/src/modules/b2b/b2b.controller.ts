import { NextFunction, Request, Response } from "express";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { b2bService } from "./b2b.service";
import { routeParam } from "../../common/http/routeParam";
import { isFranchiseeUser, resolveFranchiseeScope } from "./b2b.access";
import { resolveUserById } from "../auth/auth.service";
import { normalizeRole } from "../auth/permissions";

const ok = <T>(res: Response, data: T, status: number = HTTP_STATUS.OK): void => {
  res.status(status).json({ success: true, data });
};

const requireContext = (req: Request): { tenantId: string; userId: string } => {
  if (!req.tenantId || !req.authUser?.userId) {
    throw new AppError("Auth/tenant required", HTTP_STATUS.BAD_REQUEST, "CONTEXT_REQUIRED");
  }
  return { tenantId: req.tenantId, userId: req.authUser.userId };
};

const dateRange = (req: Request): { from?: string; to?: string } => {
  const range: { from?: string; to?: string } = {};
  if (typeof req.query.from === "string" && req.query.from) range.from = req.query.from;
  if (typeof req.query.to === "string" && req.query.to) range.to = req.query.to;
  return range;
};

export const listFranchisees = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { tenantId } = requireContext(req);
    const franchisees = isFranchiseeUser(req.authUser?.role)
      ? await b2bService.listFranchisees(tenantId, await resolveFranchiseeScope(req, undefined))
      : await b2bService.listFranchisees(tenantId);
    ok(res, { franchisees });
  } catch (err) {
    next(err);
  }
};

export const upsertFranchisee = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { tenantId } = requireContext(req);
    const franchisee = await b2bService.upsertFranchisee(tenantId, req.body);
    ok(res, { franchisee }, HTTP_STATUS.CREATED);
  } catch (err) {
    next(err);
  }
};

export const getFranchisee = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { tenantId } = requireContext(req);
    const franchiseeId = await resolveFranchiseeScope(req, routeParam(req.params.franchiseeId));
    const franchisee = await b2bService.getFranchisee(tenantId, franchiseeId);
    ok(res, { franchisee });
  } catch (err) {
    next(err);
  }
};

export const getRateCard = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { tenantId } = requireContext(req);
    const franchiseeId = await resolveFranchiseeScope(req, routeParam(req.params.franchiseeId));
    const rateCard = await b2bService.getRateCard(tenantId, franchiseeId);
    ok(res, { rateCard });
  } catch (err) {
    next(err);
  }
};

export const setRateCard = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { tenantId } = requireContext(req);
    const rateCard = await b2bService.setPrices(tenantId, routeParam(req.params.franchiseeId)!, req.body);
    ok(res, { rateCard });
  } catch (err) {
    next(err);
  }
};

export const listWallet = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { tenantId } = requireContext(req);
    const franchiseeId = await resolveFranchiseeScope(req, routeParam(req.params.franchiseeId));
    const franchisee = await b2bService.getFranchisee(tenantId, franchiseeId);
    const transactions = await b2bService.listWalletTx(tenantId, franchiseeId, dateRange(req));
    ok(res, { franchisee, transactions });
  } catch (err) {
    next(err);
  }
};

export const createRecharge = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { tenantId, userId } = requireContext(req);
    const franchiseeId = await resolveFranchiseeScope(
      req,
      routeParam(req.params.franchiseeId) || (req.body.franchiseeId as string | undefined)
    );
    const result = await b2bService.createWalletRecharge(
      tenantId,
      userId,
      franchiseeId,
      req.body.amountMinor,
      req.body.gateway ?? "STRIPE"
    );
    ok(res, { recharge: result });
  } catch (err) {
    next(err);
  }
};

/** Verifies a recharge with the gateway; the body's amount (if any) is ignored. */
export const confirmRecharge = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { tenantId, userId } = requireContext(req);
    const franchiseeId = await resolveFranchiseeScope(req, routeParam(req.params.franchiseeId));
    const providerOrderId = String(req.body.providerOrderId ?? req.body.gatewayRef);
    const franchisee = await b2bService.verifyWalletRecharge(tenantId, userId, franchiseeId, providerOrderId);
    ok(res, { franchisee });
  } catch (err) {
    next(err);
  }
};

export const bulkUpload = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { tenantId, userId } = requireContext(req);
    const franchiseeId = await resolveFranchiseeScope(
      req,
      routeParam(req.params.franchiseeId) || (req.body.franchiseeId as string | undefined)
    );
    const csvText = typeof req.body.csv === "string" ? req.body.csv : "";
    const result = await b2bService.parseBulkCsv(tenantId, userId, franchiseeId, csvText);
    ok(res, result);
  } catch (err) {
    next(err);
  }
};

export const createB2BOrder = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { tenantId, userId } = requireContext(req);
    const franchiseeId = await resolveFranchiseeScope(req, req.body.franchiseeId as string | undefined);
    const result = await b2bService.createOrder(tenantId, userId, { ...req.body, franchiseeId });
    ok(res, result, HTTP_STATUS.CREATED);
  } catch (err) {
    next(err);
  }
};

export const getLedger = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { tenantId } = requireContext(req);
    const franchiseeId = await resolveFranchiseeScope(req, routeParam(req.params.franchiseeId));
    const format = typeof req.query.format === "string" ? req.query.format.toLowerCase() : "json";
    const range = dateRange(req);

    if (format === "csv") {
      const csv = await b2bService.exportLedgerCsv(tenantId, franchiseeId, range);
      res.setHeader("Content-Type", "text/csv");
      res.setHeader("Content-Disposition", `attachment; filename="ledger-${franchiseeId}.csv"`);
      res.status(HTTP_STATUS.OK).send(csv);
      return;
    }
    if (format === "pdf") {
      const pdf = await b2bService.exportLedgerPdf(tenantId, franchiseeId, range);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="ledger-${franchiseeId}.pdf"`);
      res.status(HTTP_STATUS.OK).send(pdf);
      return;
    }

    const ledger = await b2bService.getLedger(tenantId, franchiseeId, range);
    ok(res, { ledger });
  } catch (err) {
    next(err);
  }
};

export const linkFranchiseeUser = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { tenantId, userId } = requireContext(req);
    const franchiseeId = routeParam(req.params.franchiseeId)!;
    const targetUserId = String(req.body.userId);
    const target = await resolveUserById(targetUserId);
    if (!target || target.tenantId !== tenantId) {
      throw new AppError("User not found", HTTP_STATUS.NOT_FOUND, "USER_NOT_FOUND");
    }
    if (normalizeRole(target.role) !== "B2B_FRANCHISEE") {
      throw new AppError("Only B2B franchisee users can be linked", HTTP_STATUS.BAD_REQUEST, "INVALID_USER_ROLE");
    }
    await b2bService.linkUser(tenantId, franchiseeId, targetUserId, userId);
    ok(res, { franchiseeId, userId: targetUserId }, HTTP_STATUS.CREATED);
  } catch (err) {
    next(err);
  }
};

export const unlinkFranchiseeUser = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { tenantId } = requireContext(req);
    await b2bService.unlinkUser(tenantId, routeParam(req.params.franchiseeId)!, routeParam(req.params.userId)!);
    ok(res, { unlinked: true });
  } catch (err) {
    next(err);
  }
};

export const walletWebhook = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      throw new AppError("Raw JSON body required", HTTP_STATUS.BAD_REQUEST, "RAW_BODY_REQUIRED");
    }
    const header = (name: string): string | undefined => {
      const v = req.headers[name];
      return typeof v === "string" && v.trim() ? v : undefined;
    };
    const result = await b2bService.processWalletWebhook(req.body, {
      stripeSignature: header("stripe-signature"),
      razorpaySignature: header("x-razorpay-signature")
    });
    ok(res, result);
  } catch (err) {
    next(err);
  }
};
