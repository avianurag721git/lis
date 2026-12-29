import { timingSafeEqual } from "crypto";
import { NextFunction, Request, Response } from "express";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { decryptReportBuffer, nablPdfEngine } from "./nablPdf.engine";
import { reportDistributionService } from "./reportDistribution.service";
import { reportObjectStore } from "./reportObjectStore";
import { ensureReportSecuritySchema } from "./reportSecurity.schema";
import {
  isStrongReportPasscode,
  PasscodeResolution,
  recordPasscodeFailure,
  resetPasscodeFailures,
  resolveOrderByPasscode,
  reportViewUrl
} from "../orders/orderLifecycle.util";
import { db } from "../../database/postgres";
import { hasAnyPermission, normalizeRole, Permission } from "../auth/permissions";
import { routeParam } from "../../common/http/routeParam";

const ok = <T>(res: Response, data: T, status: number = HTTP_STATUS.OK): void => {
  res.status(status).json({ success: true, data });
};

/** Staff permissions that may open any report of their tenant (including PRELIMINARY drafts). */
const STAFF_REPORT_PERMISSIONS: Permission[] = ["PATHOLOGIST_VERIFY", "RESULT_ENTRY", "PATIENT_MANAGE"];

const TENANT_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

/** Orders a PATIENT user may see: only patients explicitly linked to the user account. */
const patientOwnsOrder = async (tenantId: string, userId: string, orderId: string): Promise<boolean> => {
  await ensureReportSecuritySchema();
  const row = await db.query(
    `SELECT 1
     FROM order_bookings o
     JOIN patient_user_links l ON l.tenant_id = o.tenant_id AND l.patient_id = o.patient_id
     WHERE o.tenant_id = $1 AND o.id = $2 AND l.user_id = $3
     LIMIT 1`,
    [tenantId, orderId, userId]
  );
  return Boolean(row.rows[0]);
};

/**
 * Returns `{ finalOnly }` for the caller: staff with a report permission see any report of the tenant;
 * PATIENT users only final reports of their own linked orders; everyone else is refused.
 */
const assertReportReadAccess = async (req: Request, orderId: string): Promise<{ finalOnly: boolean }> => {
  const authUser = req.authUser;
  if (!authUser || !req.tenantId) {
    throw new AppError("Unauthorized", HTTP_STATUS.UNAUTHORIZED, "UNAUTHORIZED");
  }
  if (normalizeRole(authUser.role) === "PATIENT") {
    if (!(await patientOwnsOrder(req.tenantId, authUser.userId, orderId))) {
      throw new AppError("Report not found for order", HTTP_STATUS.NOT_FOUND, "REPORT_NOT_FOUND");
    }
    return { finalOnly: true };
  }
  if (!hasAnyPermission({ role: authUser.role, customPermissions: authUser.permissions }, STAFF_REPORT_PERMISSIONS)) {
    throw new AppError("Forbidden: Insufficient permissions", HTTP_STATUS.FORBIDDEN, "INSUFFICIENT_PERMISSIONS");
  }
  return { finalOnly: false };
};

export const downloadOrderReport = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const orderId = routeParam(req.params.orderId);
    if (!orderId) {
      throw new AppError("orderId required", HTTP_STATUS.BAD_REQUEST, "ORDER_ID_REQUIRED");
    }
    const access = await assertReportReadAccess(req, orderId);

    // Prefer short-lived pre-signed URL (S3 private or local signed token)
    if (req.query.mode === "presign" || req.query.redirect === "1") {
      const signed = await nablPdfEngine.createPresignedUrl(req.tenantId, orderId, access);
      if (req.query.redirect === "1") {
        res.redirect(signed.url);
        return;
      }
      ok(res, { download: signed });
      return;
    }

    const { encrypted, fileName } = await nablPdfEngine.getEncryptedFile(req.tenantId, orderId, access);
    const pdf = decryptReportBuffer(encrypted);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.setHeader("Content-Length", String(pdf.length));
    res.setHeader("X-Report-Encrypted-At-Rest", "aes-256-gcm");
    res.setHeader("Cache-Control", "no-store");
    res.status(HTTP_STATUS.OK).send(pdf);
  } catch (err) {
    next(err);
  }
};

export const presignOrderReport = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const orderId = routeParam(req.params.orderId)!;
    const access = await assertReportReadAccess(req, orderId);
    const signed = await nablPdfEngine.createPresignedUrl(req.tenantId, orderId, access);
    ok(res, { download: signed });
  } catch (err) {
    next(err);
  }
};

/** Public short-lived token download (no session) — token itself is the authz. */
export const downloadPresignedReport = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const token = routeParam(req.params.token);
    if (!token) throw new AppError("token required", HTTP_STATUS.BAD_REQUEST, "TOKEN_REQUIRED");
    const resolved = await reportObjectStore.resolvePresignToken(token);
    const encrypted = await reportObjectStore.getEncryptedReport(resolved.storageUri);
    const pdf = decryptReportBuffer(encrypted);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${resolved.orderId}.pdf"`);
    res.setHeader("Cache-Control", "no-store");
    res.status(HTTP_STATUS.OK).send(pdf);
  } catch (err) {
    next(err);
  }
};

export const generateOrderReport = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId || !req.authUser?.userId) {
      throw new AppError("Auth/tenant context missing", HTTP_STATUS.BAD_REQUEST, "CONTEXT_REQUIRED");
    }
    const orderId = routeParam(req.params.orderId);
    if (!orderId) {
      throw new AppError("orderId required", HTTP_STATUS.BAD_REQUEST, "ORDER_ID_REQUIRED");
    }
    const report = await nablPdfEngine.generateForOrder({
      tenantId: req.tenantId,
      userId: req.authUser.userId,
      orderId
    });
    ok(res, { report });
  } catch (err) {
    next(err);
  }
};

export const distributeOrderReport = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId || !req.authUser?.userId) {
      throw new AppError("Auth/tenant context missing", HTTP_STATUS.BAD_REQUEST, "CONTEXT_REQUIRED");
    }
    const orderId = routeParam(req.params.orderId);
    if (!orderId) {
      throw new AppError("orderId required", HTTP_STATUS.BAD_REQUEST, "ORDER_ID_REQUIRED");
    }
    const result = await reportDistributionService.distribute({
      tenantId: req.tenantId,
      userId: req.authUser.userId,
      orderId,
      channels: req.body?.channels
    });
    ok(res, result);
  } catch (err) {
    next(err);
  }
};

export const verifyOrderReport = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const orderId = routeParam(req.params.orderId);
    if (!orderId) {
      throw new AppError("orderId required", HTTP_STATUS.BAD_REQUEST, "ORDER_ID_REQUIRED");
    }
    const token = typeof req.query.t === "string" ? req.query.t : undefined;
    const result = await nablPdfEngine.verifyOrder(orderId, token);
    res.setHeader("Cache-Control", "no-store");
    ok(res, result);
  } catch (err) {
    next(err);
  }
};

type SecondFactor = "MOBILE_LAST4" | "DOB" | "NONE";

const secondFactorFor = (resolved: PasscodeResolution): SecondFactor => {
  const digits = (resolved.patientPhone ?? "").replace(/\D/g, "");
  if (digits.length >= 4) return "MOBILE_LAST4";
  if (resolved.patientDob) return "DOB";
  return "NONE";
};

const safeEqual = (a: string, b: string): boolean => {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
};

/** Magic links carry the tenant as `?lab=`; a subdomain / x-tenant-id resolved tenant also works. */
const passcodeTenant = (req: Request): string => {
  const fromQuery = typeof req.query.lab === "string" ? req.query.lab.trim() : "";
  const tenantId = req.tenantId ?? fromQuery;
  if (!tenantId || !TENANT_ID_RE.test(tenantId)) {
    throw new AppError("Lab identifier missing from report link", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
  }
  return tenantId;
};

const resolvePasscodeOr404 = async (req: Request): Promise<PasscodeResolution> => {
  const passcode = routeParam(req.params.passcode)?.trim();
  if (!passcode || !isStrongReportPasscode(passcode)) {
    throw new AppError("Invalid or expired report link", HTTP_STATUS.NOT_FOUND, "REPORT_NOT_FOUND");
  }
  const resolved = await resolveOrderByPasscode(passcodeTenant(req), passcode);
  if (!resolved) {
    throw new AppError("Invalid or expired report link", HTTP_STATUS.NOT_FOUND, "REPORT_NOT_FOUND");
  }
  if (resolved.locked) {
    throw new AppError(
      "This report link is locked after too many failed attempts. Please contact the lab.",
      HTTP_STATUS.FORBIDDEN,
      "PASSCODE_LOCKED"
    );
  }
  return resolved;
};

/** Checks the mobile-last-4 / DOB factor; failures count toward the per-passcode lockout. */
const assertSecondFactor = async (req: Request, resolved: PasscodeResolution): Promise<void> => {
  const factor = secondFactorFor(resolved);
  if (factor === "NONE") {
    throw new AppError(
      "Online access is not available for this report. Please contact the lab.",
      HTTP_STATUS.FORBIDDEN,
      "SECOND_FACTOR_UNAVAILABLE"
    );
  }

  const body = (req.body ?? {}) as { mobileLast4?: unknown; dob?: unknown };
  let matched = false;
  if (factor === "MOBILE_LAST4") {
    const expected = (resolved.patientPhone ?? "").replace(/\D/g, "").slice(-4);
    const given = typeof body.mobileLast4 === "string" ? body.mobileLast4.trim() : "";
    matched = /^\d{4}$/.test(given) && safeEqual(given, expected);
  } else {
    const given = typeof body.dob === "string" ? body.dob.trim() : "";
    matched = /^\d{4}-\d{2}-\d{2}$/.test(given) && safeEqual(given, resolved.patientDob ?? "");
  }

  if (!matched) {
    const { locked } = await recordPasscodeFailure(resolved.tenantId, resolved.orderId);
    throw new AppError(
      locked
        ? "This report link is locked after too many failed attempts. Please contact the lab."
        : "Verification details do not match our records",
      locked ? HTTP_STATUS.FORBIDDEN : HTTP_STATUS.UNAUTHORIZED,
      locked ? "PASSCODE_LOCKED" : "SECOND_FACTOR_MISMATCH"
    );
  }
  await resetPasscodeFailures(resolved.tenantId, resolved.orderId);
};

/** Public magic-link landing: tells the client which second factor to collect. No PHI is returned. */
export const viewReportByPasscode = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const resolved = await resolvePasscodeOr404(req);
    res.setHeader("Cache-Control", "no-store");
    ok(res, { orderNumber: resolved.orderNumber, factor: secondFactorFor(resolved) });
  } catch (err) {
    next(err);
  }
};

/**
 * Second step: patient proves possession of the mobile (last 4 digits) or DOB on record and receives
 * a short-lived download URL for the final report. Failures count toward a per-passcode lockout.
 */
export const unlockReportByPasscode = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const resolved = await resolvePasscodeOr404(req);
    await assertSecondFactor(req, resolved);
    const signed = await nablPdfEngine.createPresignedUrl(resolved.tenantId, resolved.orderId, { finalOnly: true });
    res.setHeader("Cache-Control", "no-store");
    ok(res, {
      orderNumber: resolved.orderNumber,
      patientName: resolved.patientName,
      pdfUrl: signed.url,
      expiresAt: signed.expiresAt
    });
  } catch (err) {
    next(err);
  }
};

/**
 * A logged-in PATIENT claims their patient record by proving the report passcode they were sent
 * plus the mobile/DOB factor. Only then is the account linked; it is never matched by name/phone.
 */
export const claimMyPatientRecord = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId || !req.authUser) {
      throw new AppError("Unauthorized", HTTP_STATUS.UNAUTHORIZED, "UNAUTHORIZED");
    }
    if (normalizeRole(req.authUser.role) !== "PATIENT") {
      throw new AppError("Patient accounts only", HTTP_STATUS.FORBIDDEN, "FORBIDDEN");
    }
    const resolved = await resolvePasscodeOr404(req);
    if (resolved.tenantId !== req.tenantId) {
      throw new AppError("Invalid or expired report link", HTTP_STATUS.NOT_FOUND, "REPORT_NOT_FOUND");
    }
    await assertSecondFactor(req, resolved);

    await ensureReportSecuritySchema();
    const linked = await db.query(
      `INSERT INTO patient_user_links (tenant_id, user_id, patient_id)
       SELECT o.tenant_id, $3, o.patient_id FROM order_bookings o WHERE o.tenant_id = $1 AND o.id = $2
       ON CONFLICT DO NOTHING
       RETURNING patient_id`,
      [req.tenantId, resolved.orderId, req.authUser.userId]
    );
    ok(res, { linked: true, newlyLinked: Boolean(linked.rows[0]), orderNumber: resolved.orderNumber });
  } catch (err) {
    next(err);
  }
};

/** Staff link / unlink a patient record to a PATIENT portal account of the same lab. */
export const setPatientPortalLink = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId || !req.authUser) {
      throw new AppError("Unauthorized", HTTP_STATUS.UNAUTHORIZED, "UNAUTHORIZED");
    }
    const patientId = routeParam(req.params.patientId);
    const { userId, linked } = req.body as { userId: string; linked: boolean };
    await ensureReportSecuritySchema();

    const patient = await db.query(`SELECT 1 FROM patients WHERE tenant_id = $1 AND id = $2 LIMIT 1`, [
      req.tenantId,
      patientId
    ]);
    if (!patient.rows[0]) {
      throw new AppError("Patient not found", HTTP_STATUS.NOT_FOUND, "PATIENT_NOT_FOUND");
    }
    if (linked) {
      const user = await db.query(
        `SELECT 1 FROM auth_users WHERE tenant_id = $1 AND id = $2 AND upper(role) = 'PATIENT' LIMIT 1`,
        [req.tenantId, userId]
      );
      if (!user.rows[0]) {
        throw new AppError("Patient portal user not found in this lab", HTTP_STATUS.NOT_FOUND, "USER_NOT_FOUND");
      }
      await db.query(
        `INSERT INTO patient_user_links (tenant_id, user_id, patient_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
        [req.tenantId, userId, patientId]
      );
    } else {
      await db.query(`DELETE FROM patient_user_links WHERE tenant_id = $1 AND user_id = $2 AND patient_id = $3`, [
        req.tenantId,
        userId,
        patientId
      ]);
    }
    ok(res, { patientId, userId, linked });
  } catch (err) {
    next(err);
  }
};

/**
 * Patient portal: reports for the logged-in PATIENT user, strictly via explicit patient_user_links.
 * No link → no reports (never matched by name/email/phone).
 */
export const listMyReports = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId || !req.authUser) {
      throw new AppError("Unauthorized", HTTP_STATUS.UNAUTHORIZED, "UNAUTHORIZED");
    }
    const role = normalizeRole(req.authUser.role);
    if (role !== "PATIENT" && role !== "LAB_MANAGER" && role !== "SUPER_ADMIN") {
      throw new AppError("Patient portal only", HTTP_STATUS.FORBIDDEN, "FORBIDDEN");
    }

    await ensureReportSecuritySchema();
    const result = await db.query(
      `SELECT o.id AS order_id,
              o.order_number,
              o.status,
              o.collection_type,
              CASE WHEN o.status = 'COMPLETED'
                        AND o.report_passcode_expires_at > NOW()
                        AND o.report_passcode_locked_at IS NULL
                   THEN o.report_passcode END AS report_passcode,
              o.created_at AS ordered_at,
              p.name AS patient_name,
              p.patient_code,
              r.created_at AS report_at,
              COALESCE(r.is_preliminary, TRUE) AS report_preliminary,
              r.id IS NOT NULL AS has_report
       FROM patient_user_links l
       JOIN patients p ON p.id = l.patient_id AND p.tenant_id = l.tenant_id
       JOIN order_bookings o ON o.patient_id = p.id AND o.tenant_id = p.tenant_id
       LEFT JOIN order_reports r ON r.order_id = o.id AND r.tenant_id = o.tenant_id
       WHERE l.tenant_id = $1 AND l.user_id = $2
       ORDER BY o.created_at DESC
       LIMIT 50`,
      [req.tenantId, req.authUser.userId]
    );

    const reports = result.rows.map((row) => {
      const finalReady = Boolean(row.has_report) && !row.report_preliminary && row.status === "COMPLETED";
      const passcode = finalReady && isStrongReportPasscode(row.report_passcode) ? (row.report_passcode as string) : null;
      return {
        orderId: row.order_id as string,
        orderNumber: row.order_number as string,
        patientName: row.patient_name as string,
        patientCode: row.patient_code as string,
        status: row.status as string,
        collectionType: row.collection_type as string,
        orderedAt: row.ordered_at,
        reportAt: finalReady ? row.report_at : null,
        hasPdf: finalReady,
        viewUrl: passcode ? reportViewUrl(passcode, req.tenantId as string) : null,
        passcode
      };
    });

    ok(res, { reports });
  } catch (err) {
    next(err);
  }
};
