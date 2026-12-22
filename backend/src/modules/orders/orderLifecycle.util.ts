import { randomBytes } from "crypto";
import { db } from "../../database/postgres";
import { env } from "../../config/env";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { ensureReportSecuritySchema } from "../pdf-engine/reportSecurity.schema";
import {
  BarcodeStickerPayload,
  OrderBooking,
  OrderPipelineStatus,
  OrderPipelineStep,
  Sample
} from "./orders.types";

export const buildBarcodeStickerPayloads = (
  order: OrderBooking,
  samples: Sample[],
  patient: { name: string; uhid?: string | null } | null
): BarcodeStickerPayload[] =>
  samples.map((s) => ({
    barcode: s.barcode,
    format: "CODE128",
    sampleType: s.sampleType,
    tubeColor: s.tubeColor,
    patientName: patient?.name ?? "Patient",
    patientUhid: patient?.uhid ?? null,
    orderNumber: order.orderNumber,
    labelSize: "2x1",
    widthInches: 2,
    heightInches: 1
  }));

/** 160-bit opaque magic-link secret (base64url, 27 chars). */
export const generateReportPasscode = (): string => randomBytes(20).toString("base64url");

/** Codes issued before the 160-bit format (6-digit numeric) are treated as invalid and re-issued. */
const MIN_PASSCODE_LENGTH = 20;
export const isStrongReportPasscode = (passcode: string | null | undefined): passcode is string =>
  typeof passcode === "string" && passcode.length >= MIN_PASSCODE_LENGTH;

export const REPORT_PASSCODE_TTL_DAYS = Math.max(1, Number(process.env.REPORT_PASSCODE_TTL_DAYS ?? "30") || 30);
export const REPORT_PASSCODE_MAX_FAILURES = 5;

export const reportViewUrl = (passcode: string, tenantId: string): string =>
  `${env.publicWebBaseUrl.replace(/\/$/, "")}/report-view/${encodeURIComponent(passcode)}?lab=${encodeURIComponent(tenantId)}`;

export const getOrderPipelineStatus = async (tenantId: string, orderId: string): Promise<OrderPipelineStatus> => {
  const orderRow = (
    await db.query(
      `SELECT o.*, p.name AS patient_name
       FROM order_bookings o
       JOIN patients p ON p.id = o.patient_id
       WHERE o.tenant_id = $1 AND o.id = $2 LIMIT 1`,
      [tenantId, orderId]
    )
  ).rows[0];
  if (!orderRow) {
    throw new AppError("Order not found", HTTP_STATUS.NOT_FOUND, "ORDER_NOT_FOUND");
  }

  const samples = (
    await db.query(`SELECT * FROM samples WHERE tenant_id = $1 AND order_id = $2`, [tenantId, orderId])
  ).rows;
  const labResults = (
    await db.query(`SELECT status, updated_at, verified_at FROM lab_results WHERE tenant_id = $1 AND order_id = $2`, [
      tenantId,
      orderId
    ])
  ).rows;

  const activeSamples = samples.filter((s: { status: string }) => s.status !== "REJECTED");
  const allCollected =
    activeSamples.length > 0 &&
    activeSamples.every((s: { status: string }) =>
      ["COLLECTED", "IN_TRANSIT", "RECEIVED_IN_LAB"].includes(s.status)
    );
  const allInLab =
    activeSamples.length > 0 && activeSamples.every((s: { status: string }) => s.status === "RECEIVED_IN_LAB");
  const anyProcessing = labResults.some((lr: { status: string }) =>
    ["PROCESSING", "DRAFT", "TECHNICIAN_APPROVED"].includes(lr.status)
  );
  const allVerified =
    labResults.length > 0 && labResults.every((lr: { status: string }) => lr.status === "PATHOLOGIST_VERIFIED");
  const dispatched = Boolean(orderRow.report_dispatched_at);

  const collectedAt = activeSamples
    .map((s: { collected_at: Date | null }) => s.collected_at)
    .filter(Boolean)
    .sort()[0];
  const receivedAt = activeSamples
    .map((s: { received_at: Date | null }) => s.received_at)
    .filter(Boolean)
    .sort()[0];
  const processingAt = labResults
    .filter((lr: { status: string }) => lr.status !== "PENDING")
    .map((lr: { updated_at: Date }) => lr.updated_at)
    .sort()[0];
  const verifiedAt = labResults
    .map((lr: { verified_at: Date | null }) => lr.verified_at)
    .filter(Boolean)
    .sort()
    .pop();

  const steps: OrderPipelineStep[] = [
    {
      id: "BOOKED",
      label: "Booked",
      complete: true,
      current: !allCollected,
      at: new Date(orderRow.created_at).toISOString()
    },
    {
      id: "COLLECTED",
      label: "Collected",
      complete: allCollected,
      current: allCollected && !allInLab,
      at: collectedAt ? new Date(collectedAt).toISOString() : null
    },
    {
      id: "IN_LAB",
      label: "In Lab",
      complete: allInLab,
      current: allInLab && !anyProcessing && !allVerified,
      at: receivedAt ? new Date(receivedAt).toISOString() : null
    },
    {
      id: "PROCESSING",
      label: "Processing",
      complete: anyProcessing || allVerified,
      current: anyProcessing && !allVerified,
      at: processingAt ? new Date(processingAt).toISOString() : null
    },
    {
      id: "VERIFIED",
      label: "Verified",
      complete: allVerified,
      current: allVerified && !dispatched,
      at: verifiedAt ? new Date(verifiedAt).toISOString() : null
    },
    {
      id: "DISPATCHED",
      label: "Dispatched",
      complete: dispatched,
      current: dispatched,
      at: orderRow.report_dispatched_at ? new Date(orderRow.report_dispatched_at).toISOString() : null
    }
  ];

  const completeCount = steps.filter((s) => s.complete).length;
  return {
    orderId,
    orderNumber: orderRow.order_number,
    patientName: orderRow.patient_name,
    steps,
    percentComplete: Math.round((completeCount / steps.length) * 100)
  };
};

export const finalizeOrderVerification = async (
  tenantId: string,
  orderId: string
): Promise<{ passcode: string; reportViewUrl: string } | null> => {
  const pending = (
    await db.query(
      `SELECT COUNT(*)::int AS c FROM lab_results
       WHERE tenant_id = $1 AND order_id = $2 AND status NOT IN ('PATHOLOGIST_VERIFIED', 'REJECTED')`,
      [tenantId, orderId]
    )
  ).rows[0]?.c as number;
  if (pending > 0) return null;

  await ensureReportSecuritySchema();
  const existing = (
    await db.query(
      `SELECT report_passcode,
              (report_passcode_expires_at IS NOT NULL AND report_passcode_expires_at > NOW()) AS passcode_live,
              report_passcode_locked_at
       FROM order_bookings WHERE tenant_id = $1 AND id = $2`,
      [tenantId, orderId]
    )
  ).rows[0];
  let passcode = existing?.report_passcode as string | null;
  const reusable = isStrongReportPasscode(passcode) && existing?.passcode_live === true && !existing?.report_passcode_locked_at;
  if (!reusable) {
    passcode = generateReportPasscode();
    await db.query(
      `UPDATE order_bookings
       SET report_passcode = $3,
           report_passcode_expires_at = NOW() + make_interval(days => $4::int),
           report_passcode_failed_attempts = 0,
           report_passcode_locked_at = NULL,
           status = 'COMPLETED',
           updated_at = NOW()
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, orderId, passcode, REPORT_PASSCODE_TTL_DAYS]
    );
  } else {
    await db.query(
      `UPDATE order_bookings SET status = 'COMPLETED', updated_at = NOW() WHERE tenant_id = $1 AND id = $2`,
      [tenantId, orderId]
    );
  }
  const issued = passcode as string;
  return { passcode: issued, reportViewUrl: reportViewUrl(issued, tenantId) };
};

export const markReportDispatched = async (tenantId: string, orderId: string): Promise<void> => {
  await db.query(
    `UPDATE order_bookings SET report_dispatched_at = COALESCE(report_dispatched_at, NOW()), updated_at = NOW()
     WHERE tenant_id = $1 AND id = $2`,
    [tenantId, orderId]
  );
};

export type PasscodeResolution = {
  tenantId: string;
  orderId: string;
  orderNumber: string;
  patientName: string;
  patientPhone: string | null;
  patientDob: string | null;
  locked: boolean;
};

/**
 * Resolves a magic-link passcode inside one tenant only. Expired, legacy (short) and
 * non-completed codes resolve to null.
 */
export const resolveOrderByPasscode = async (
  tenantId: string,
  passcode: string
): Promise<PasscodeResolution | null> => {
  const code = passcode.trim();
  if (!tenantId || !isStrongReportPasscode(code)) return null;
  await ensureReportSecuritySchema();
  const row = (
    await db.query(
      `SELECT o.tenant_id, o.id, o.order_number, o.report_passcode_locked_at,
              p.name AS patient_name, p.phone AS patient_phone,
              to_char(p.date_of_birth, 'YYYY-MM-DD') AS patient_dob
       FROM order_bookings o
       JOIN patients p ON p.id = o.patient_id AND p.tenant_id = o.tenant_id
       WHERE o.tenant_id = $1
         AND o.report_passcode = $2
         AND o.status = 'COMPLETED'
         AND o.report_passcode_expires_at IS NOT NULL
         AND o.report_passcode_expires_at > NOW()
       LIMIT 1`,
      [tenantId, code]
    )
  ).rows[0];
  if (!row) return null;
  return {
    tenantId: row.tenant_id,
    orderId: row.id,
    orderNumber: row.order_number,
    patientName: row.patient_name,
    patientPhone: (row.patient_phone as string | null) ?? null,
    patientDob: (row.patient_dob as string | null) ?? null,
    locked: Boolean(row.report_passcode_locked_at)
  };
};

/** Counts a failed second-factor attempt; locks the passcode after REPORT_PASSCODE_MAX_FAILURES. */
export const recordPasscodeFailure = async (tenantId: string, orderId: string): Promise<{ locked: boolean }> => {
  const row = (
    await db.query(
      `UPDATE order_bookings
       SET report_passcode_failed_attempts = report_passcode_failed_attempts + 1,
           report_passcode_locked_at = CASE
             WHEN report_passcode_failed_attempts + 1 >= $3 THEN COALESCE(report_passcode_locked_at, NOW())
             ELSE report_passcode_locked_at
           END
       WHERE tenant_id = $1 AND id = $2
       RETURNING report_passcode_locked_at`,
      [tenantId, orderId, REPORT_PASSCODE_MAX_FAILURES]
    )
  ).rows[0];
  return { locked: Boolean(row?.report_passcode_locked_at) };
};

export const resetPasscodeFailures = async (tenantId: string, orderId: string): Promise<void> => {
  await db.query(
    `UPDATE order_bookings SET report_passcode_failed_attempts = 0 WHERE tenant_id = $1 AND id = $2`,
    [tenantId, orderId]
  );
};
