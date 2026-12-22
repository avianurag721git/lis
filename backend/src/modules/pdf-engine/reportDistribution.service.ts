import { randomUUID } from "crypto";
import { db } from "../../database/postgres";
import { env } from "../../config/env";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { logger } from "../../common/logger/logger";
import { whatsappService } from "../notification/whatsapp.service";
import { isOrderFullyVerified, nablPdfEngine } from "./nablPdf.engine";
import { isStrongReportPasscode, reportViewUrl } from "../orders/orderLifecycle.util";

export type DistributionChannel = "WHATSAPP" | "SMS" | "EMAIL" | "WEBHOOK";
export type DistributionStatus = "QUEUED" | "SENT" | "FAILED" | "SKIPPED";

export type DistributionResult = {
  channel: string;
  status: DistributionStatus;
  destination: string;
  mock?: boolean;
  reason?: string;
};

const maskDestination = (value: string): string => {
  if (!value) return "n/a";
  if (value.includes("@")) {
    const [local = "", domain = ""] = value.split("@");
    return `${local.slice(0, 2)}***@${domain}`;
  }
  const digits = value.replace(/\D/g, "");
  return digits.length > 4 ? `***${digits.slice(-4)}` : "***";
};

export const reportDistributionService = {
  /**
   * Sends the final report link to the patient's contact details on record. Destinations are never
   * taken from the caller, and nothing is sent until every test on the order is pathologist-verified
   * and the order has a live magic-link passcode (set by finalizeOrderVerification).
   */
  async distribute(input: {
    tenantId: string;
    userId: string;
    orderId: string;
    channels?: DistributionChannel[];
  }): Promise<{ distributions: DistributionResult[] }> {
    if (!(await isOrderFullyVerified(input.tenantId, input.orderId))) {
      throw new AppError(
        "Order is not fully verified; interim reports are never sent to patients",
        HTTP_STATUS.CONFLICT,
        "ORDER_NOT_FULLY_VERIFIED"
      );
    }

    let report = await nablPdfEngine.getEncryptedFile(input.tenantId, input.orderId).catch(() => null);
    if (!report || report.preliminary) {
      await nablPdfEngine.generateForOrder({
        tenantId: input.tenantId,
        userId: input.userId,
        orderId: input.orderId
      });
      report = await nablPdfEngine.getEncryptedFile(input.tenantId, input.orderId, { finalOnly: true });
    }

    const orderRow = (
      await db.query(
        `SELECT o.report_passcode, o.status, p.name AS patient_name, p.phone AS patient_phone
         FROM order_bookings o
         JOIN patients p ON p.id = o.patient_id AND p.tenant_id = o.tenant_id
         WHERE o.tenant_id = $1 AND o.id = $2`,
        [input.tenantId, input.orderId]
      )
    ).rows[0] as
      | { report_passcode: string | null; status: string; patient_name: string; patient_phone: string | null }
      | undefined;
    if (!orderRow) {
      throw new AppError("Order not found", HTTP_STATUS.NOT_FOUND, "ORDER_NOT_FOUND");
    }
    const passcode = orderRow.report_passcode;
    if (orderRow.status !== "COMPLETED" || !isStrongReportPasscode(passcode)) {
      throw new AppError(
        "Order has not been finalized; finalize verification before distributing",
        HTTP_STATUS.CONFLICT,
        "ORDER_NOT_FINALIZED"
      );
    }

    // Patient-facing link only: the magic link requires a second factor before the PDF is released.
    const magicLink = reportViewUrl(passcode, input.tenantId);
    const channels = input.channels?.length ? input.channels : (["WHATSAPP", "WEBHOOK"] as DistributionChannel[]);
    const phone = orderRow.patient_phone?.trim() || null;
    const patientName = orderRow.patient_name;
    const results: DistributionResult[] = [];

    for (const channel of channels) {
      const id = randomUUID();
      let destination = "";
      let status: DistributionStatus = "QUEUED";
      let lastError: string | null = null;
      let mock = false;
      let reason: string | undefined;

      try {
        if (channel === "WHATSAPP") {
          destination = phone ?? "";
          if (!destination) throw new Error("No phone on record for WhatsApp");
          const send = await whatsappService.sendReportReadyMessage({
            to: destination.startsWith("whatsapp:") ? destination : `whatsapp:${destination}`,
            patientName,
            reportUrl: magicLink
          });
          status = send.status;
          mock = send.mock;
          if (send.status === "SKIPPED") reason = send.reason;
        } else if (channel === "SMS") {
          destination = phone ?? "";
          if (!destination) {
            status = "FAILED";
            lastError = "No phone on record for SMS";
          } else {
            status = "SKIPPED";
            mock = true;
            reason = "SMS gateway not configured";
            logger.info({ orderId: input.orderId }, "SMS distribution skipped (no SMS gateway)");
          }
        } else if (channel === "EMAIL") {
          // Patients have no email on record in the current schema.
          status = "SKIPPED";
          mock = true;
          reason = "No patient email on record / email gateway not configured";
        } else if (channel === "WEBHOOK") {
          destination = env.reportWebhookUrl || "inline-log";
          if (env.reportWebhookUrl) {
            const res = await fetch(env.reportWebhookUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                event: "REPORT_READY",
                orderId: input.orderId,
                tenantId: input.tenantId
              })
            });
            status = res.ok ? "SENT" : "FAILED";
            if (!res.ok) lastError = `Webhook HTTP ${res.status}`;
          } else {
            logger.info({ orderId: input.orderId }, "REPORT_READY webhook skipped (no URL configured)");
            status = "SKIPPED";
            mock = true;
            reason = "REPORT_DISTRIBUTION_WEBHOOK_URL not configured";
          }
        }
      } catch (err) {
        status = "FAILED";
        lastError = err instanceof Error ? err.message : "distribute failed";
      }

      await db.query(
        `INSERT INTO report_distributions (id, tenant_id, order_id, channel, destination, status, payload, last_error)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
        [
          id,
          input.tenantId,
          input.orderId,
          channel,
          destination || "n/a",
          status,
          JSON.stringify({ mock, reason: reason ?? null }),
          lastError ?? reason ?? null
        ]
      );
      results.push({
        channel,
        status,
        destination: channel === "WEBHOOK" ? "webhook" : maskDestination(destination),
        ...(mock ? { mock: true } : {}),
        ...(reason ? { reason } : {})
      });
    }

    return { distributions: results };
  }
};
