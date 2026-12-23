import { db } from "../../database/postgres";
import { env } from "../../config/env";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { logger } from "../../common/logger/logger";
import { auditService } from "../audit/audit.service";
import { labResultService } from "../lab-results/labResult.service";
import { BatchVerifyInput, PendingLabResultRow, PathologistProfile } from "../lab-results/labResult.types";
import { nablPdfEngine } from "../pdf-engine/nablPdf.engine";
import { reportDistributionService } from "../pdf-engine/reportDistribution.service";
import { emitLabResultPathologistVerified, emitOrderPipelineUpdate } from "../../realtime/sampleEvents";
import { finalizeOrderVerification, getOrderPipelineStatus, markReportDispatched } from "../orders/orderLifecycle.util";

type GeneratedReport = { orderId: string; reportUrl: string; verifyUrl: string; preliminary: boolean };

const ensurePg = (): void => {
  if (!env.databaseUrl) {
    throw new AppError("Database not configured", HTTP_STATUS.INTERNAL_SERVER_ERROR, "DB_NOT_CONFIGURED");
  }
};

/**
 * The signer identity printed on reports comes only from the verifier's stored pathologist profile;
 * request-supplied names, licence numbers or signature URLs are never used for signing.
 */
const requireStoredProfile = async (tenantId: string, userId: string): Promise<PathologistProfile> => {
  const stored = await db.query(
    `SELECT 1 FROM pathologist_profiles
     WHERE tenant_id = $1 AND user_id = $2 AND btrim(full_name) <> '' AND btrim(medical_license_number) <> ''
     LIMIT 1`,
    [tenantId, userId]
  );
  if (!stored.rows[0]) {
    throw new AppError(
      "Complete your pathologist profile (name and medical licence) before verifying results",
      HTTP_STATUS.CONFLICT,
      "PATHOLOGIST_PROFILE_REQUIRED"
    );
  }
  return labResultService.getPathologistProfile(tenantId, userId);
};

/** A result must be verified by someone other than the technician who approved it. */
const assertNotSelfVerification = async (tenantId: string, userId: string, labResultIds: string[]): Promise<void> => {
  const own = await db.query(
    `SELECT id FROM lab_results
     WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND approved_by_user_id = $3`,
    [tenantId, labResultIds, userId]
  );
  if (own.rows.length) {
    throw new AppError(
      "You cannot verify results you approved as technician (four-eyes rule)",
      HTTP_STATUS.FORBIDDEN,
      "SELF_VERIFICATION_FORBIDDEN"
    );
  }
};

/**
 * After a verification: when every test on the order is verified, finalize the order, build the
 * final PDF and send it to the patient. Otherwise only a PRELIMINARY (watermarked) staff copy is
 * generated and nothing is sent to the patient.
 */
const publishOrderReport = async (
  tenantId: string,
  userId: string,
  orderId: string,
  opts: { clinicalImpression?: string; channels: Array<"WHATSAPP" | "SMS" | "EMAIL" | "WEBHOOK"> }
): Promise<GeneratedReport> => {
  const finalized = await finalizeOrderVerification(tenantId, orderId);

  const report = await nablPdfEngine.generateForOrder({
    tenantId,
    userId,
    orderId,
    ...(opts.clinicalImpression ? { clinicalImpression: opts.clinicalImpression } : {})
  });

  auditService.log({
    userId,
    tenantId,
    action: "REPORT_GENERATED",
    entity: "order_report",
    entityId: orderId,
    metadata: { reportUrl: report.reportUrl, preliminary: report.preliminary }
  });

  if (!finalized || report.preliminary) {
    return {
      orderId: report.orderId,
      reportUrl: report.reportUrl,
      verifyUrl: report.verifyUrl,
      preliminary: true
    };
  }

  try {
    const dist = await reportDistributionService.distribute({ tenantId, userId, orderId, channels: opts.channels });
    await markReportDispatched(tenantId, orderId);
    const pipeline = await getOrderPipelineStatus(tenantId, orderId);
    emitOrderPipelineUpdate(tenantId, orderId, pipeline);
    auditService.log({
      userId,
      tenantId,
      action: "REPORT_DISTRIBUTED",
      entity: "order_report",
      entityId: orderId,
      metadata: { distributions: dist.distributions }
    });
  } catch (err) {
    logger.warn({ err, orderId }, "Final report distribution failed");
  }

  return { orderId: report.orderId, reportUrl: report.reportUrl, verifyUrl: report.verifyUrl, preliminary: false };
};

export const pathologistService = {
  async reviewQueue(tenantId: string): Promise<PendingLabResultRow[]> {
    return labResultService.listPathologistQueue(tenantId);
  },

  async verifySingle(
    tenantId: string,
    userId: string,
    input: {
      labResultId: string;
      clinicalImpression?: string | null;
    }
  ): Promise<{ verified: PendingLabResultRow; profile: PathologistProfile; report?: GeneratedReport }> {
    ensurePg();
    await requireStoredProfile(tenantId, userId);
    await assertNotSelfVerification(tenantId, userId, [input.labResultId]);

    const batchInput: BatchVerifyInput = { labResultIds: [input.labResultId] };
    const { verified, profile } = await labResultService.batchVerify(tenantId, userId, batchInput);
    const row = verified[0];
    if (!row) {
      throw new AppError("Verification failed", HTTP_STATUS.INTERNAL_SERVER_ERROR, "VERIFY_FAILED");
    }

    auditService.log({
      userId,
      tenantId,
      action: "PATHOLOGIST_VERIFIED",
      entity: "lab_result",
      entityId: row.labResultId,
      metadata: {
        orderId: row.orderId,
        orderNumber: row.orderNumber,
        testName: row.testName,
        pathologistName: profile.fullName,
        license: profile.medicalLicenseNumber
      }
    });

    emitLabResultPathologistVerified(tenantId, verified);

    const clinicalImpression = input.clinicalImpression?.trim();
    const report = await publishOrderReport(tenantId, userId, row.orderId, {
      ...(clinicalImpression ? { clinicalImpression } : {}),
      channels: ["WHATSAPP", "SMS", "EMAIL", "WEBHOOK"]
    });

    return { verified: row, profile, report };
  },

  async verifyBatch(
    tenantId: string,
    userId: string,
    input: {
      orderIds?: string[];
      labResultIds?: string[];
    }
  ): Promise<{
    verified: PendingLabResultRow[];
    profile: PathologistProfile;
    reports: GeneratedReport[];
  }> {
    ensurePg();
    await requireStoredProfile(tenantId, userId);
    let labResultIds = input.labResultIds ?? [];

    if (input.orderIds?.length) {
      const result = await db.query(
        `SELECT id FROM lab_results
         WHERE tenant_id = $1 AND order_id = ANY($2::uuid[]) AND status = 'TECHNICIAN_APPROVED'`,
        [tenantId, input.orderIds]
      );
      labResultIds = [...new Set([...labResultIds, ...result.rows.map((r: { id: string }) => r.id)])];
    }

    if (!labResultIds.length) {
      throw new AppError("No TECHNICIAN_APPROVED results for given ids", HTTP_STATUS.BAD_REQUEST, "IDS_REQUIRED");
    }
    await assertNotSelfVerification(tenantId, userId, labResultIds);

    const { verified, profile } = await labResultService.batchVerify(tenantId, userId, { labResultIds });
    emitLabResultPathologistVerified(tenantId, verified);

    for (const row of verified) {
      auditService.log({
        userId,
        tenantId,
        action: "PATHOLOGIST_VERIFIED",
        entity: "lab_result",
        entityId: row.labResultId,
        metadata: { orderId: row.orderId, orderNumber: row.orderNumber, batch: true }
      });
    }

    const orderIds = [...new Set(verified.map((v) => v.orderId))];
    const reports: GeneratedReport[] = [];
    for (const orderId of orderIds) {
      try {
        reports.push(await publishOrderReport(tenantId, userId, orderId, { channels: ["WHATSAPP", "WEBHOOK"] }));
      } catch (err) {
        logger.warn({ err, orderId }, "Report generation after batch verify failed");
      }
    }

    return { verified, profile, reports };
  },

  /**
   * Pathologist rejects a TECHNICIAN_APPROVED result for rerun. The rejection is kept on the result
   * (note + technician_note history + audit). Sample status is never moved forward here:
   * - default: rerun on the already-received sample (result → PROCESSING) if one is RECEIVED_IN_LAB,
   *   otherwise the result waits (PENDING) for a new collection + receive;
   * - `recollect: true`: matching samples are REJECTED with the note and the result waits (PENDING)
   *   for a fresh sample to be collected and received through the normal workflow.
   */
  async rejectRerun(
    tenantId: string,
    userId: string,
    input: { labResultId: string; note: string; recollect?: boolean }
  ): Promise<PendingLabResultRow> {
    ensurePg();
    const note = input.note?.trim();
    if (!note) {
      throw new AppError("Pathologist note required", HTTP_STATUS.BAD_REQUEST, "NOTE_REQUIRED");
    }

    const outcome = await db.transaction(async (client) => {
      const existing = await client.query(
        `SELECT lr.id, lr.order_id, lr.status, t.sample_type
         FROM lab_results lr
         JOIN tests t ON t.id = lr.test_id AND t.tenant_id = lr.tenant_id
         WHERE lr.tenant_id = $1 AND lr.id = $2
         FOR UPDATE OF lr`,
        [tenantId, input.labResultId]
      );
      const row = existing.rows[0] as { id: string; order_id: string; status: string; sample_type: string | null } | undefined;
      if (!row) throw new AppError("Lab result not found", HTTP_STATUS.NOT_FOUND, "LAB_RESULT_NOT_FOUND");
      if (row.status !== "TECHNICIAN_APPROVED") {
        throw new AppError("Only TECHNICIAN_APPROVED results can be rejected for rerun", HTTP_STATUS.CONFLICT, "INVALID_STATUS");
      }

      let rejectedSampleIds: string[] = [];
      if (input.recollect) {
        const rejected = await client.query(
          `UPDATE samples
           SET status = 'REJECTED',
               rejection_reason = $4,
               updated_at = NOW()
           WHERE tenant_id = $1 AND order_id = $2
             AND status IN ('COLLECTED', 'IN_TRANSIT', 'RECEIVED_IN_LAB')
             AND ($3::text IS NULL OR sample_type = $3)
           RETURNING id`,
          [tenantId, row.order_id, row.sample_type ?? null, `Pathologist requested recollection: ${note}`]
        );
        rejectedSampleIds = rejected.rows.map((r: { id: string }) => r.id);
      }

      const usable = await client.query(
        `SELECT 1 FROM samples
         WHERE tenant_id = $1 AND order_id = $2 AND status = 'RECEIVED_IN_LAB'
           AND ($3::text IS NULL OR sample_type = $3)
         LIMIT 1`,
        [tenantId, row.order_id, row.sample_type ?? null]
      );
      const nextStatus = usable.rows[0] ? "PROCESSING" : "PENDING";

      await client.query(
        `UPDATE lab_results
         SET status = $5,
             qc_blocked = FALSE,
             pathologist_rejection_note = $3,
             pathologist_user_id = $4,
             rerun_instructions = $3,
             technician_note = TRIM(BOTH E'\n' FROM CONCAT(COALESCE(technician_note, ''),
               E'\n[REJECTED FOR RERUN ', to_char(NOW(), 'YYYY-MM-DD HH24:MI'), '] ', $3::text)),
             updated_at = NOW()
         WHERE tenant_id = $1 AND id = $2`,
        [tenantId, input.labResultId, note, userId, nextStatus]
      );

      return { orderId: row.order_id, nextStatus, rejectedSampleIds };
    });

    auditService.log({
      userId,
      tenantId,
      action: "PATHOLOGIST_REJECTED",
      entity: "lab_result",
      entityId: input.labResultId,
      metadata: {
        note,
        orderId: outcome.orderId,
        previousStatus: "TECHNICIAN_APPROVED",
        nextStatus: outcome.nextStatus,
        recollect: Boolean(input.recollect),
        rejectedSampleIds: outcome.rejectedSampleIds
      }
    });

    const refreshed = await labResultService.getById(tenantId, input.labResultId);
    if (!refreshed) throw new AppError("Failed to reload result", HTTP_STATUS.INTERNAL_SERVER_ERROR, "RELOAD_FAILED");
    return refreshed;
  },

  getProfile(tenantId: string, userId: string): Promise<PathologistProfile> {
    return labResultService.getPathologistProfile(tenantId, userId);
  },

  upsertProfile(
    tenantId: string,
    userId: string,
    input: { fullName: string; medicalLicenseNumber: string; digitalSignatureUrl?: string | null }
  ): Promise<PathologistProfile> {
    return labResultService.upsertPathologistProfile(tenantId, userId, input);
  }
};
