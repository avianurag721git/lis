import { randomUUID } from "crypto";
import { db } from "../../database/postgres";
import { env } from "../../config/env";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { auditService } from "../audit/audit.service";
import { Sample, TemperatureLogEntry } from "../orders/orders.types";
import { ensureSamplesSchema } from "./samplesSchema";

const ensurePg = (): void => {
  if (!env.databaseUrl) {
    throw new AppError("Database not configured", HTTP_STATUS.INTERNAL_SERVER_ERROR, "DB_NOT_CONFIGURED");
  }
};

const mapSample = (r: any): Sample => ({
  id: r.id,
  orderId: r.order_id,
  patientId: r.patient_id,
  barcode: r.barcode,
  sampleType: r.sample_type,
  tubeColor: r.tube_color,
  status: r.status,
  collectedAt: r.collected_at ? new Date(r.collected_at).toISOString() : null,
  collectedByUserId: r.collected_by_user_id,
  temperatureLog: Array.isArray(r.temperature_log) ? (r.temperature_log as TemperatureLogEntry[]) : [],
  receivedAt: r.received_at ? new Date(r.received_at).toISOString() : null,
  receivedByUserId: r.received_by_user_id,
  rejectionReason: r.rejection_reason,
  createdAt: new Date(r.created_at).toISOString(),
  updatedAt: new Date(r.updated_at).toISOString()
});

export type SampleRecollectionLink = {
  recollectedFromSampleId: string | null;
  replacedBySampleId: string | null;
};

const tubeCode = (tubeColor: string): string =>
  tubeColor.replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 4) || "TUBE";

export const sampleRecollectionService = {
  /** Recollection links for the given samples (missing ids map to nulls). */
  async linksFor(tenantId: string, sampleIds: string[]): Promise<Map<string, SampleRecollectionLink>> {
    const links = new Map<string, SampleRecollectionLink>();
    if (!env.databaseUrl || sampleIds.length === 0) return links;
    await ensureSamplesSchema();
    const result = await db.query(
      `SELECT id, recollected_from_sample_id, replaced_by_sample_id
       FROM samples WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, sampleIds]
    );
    for (const r of result.rows) {
      links.set(r.id, {
        recollectedFromSampleId: r.recollected_from_sample_id ?? null,
        replacedBySampleId: r.replaced_by_sample_id ?? null
      });
    }
    return links;
  },

  /**
   * REJECTED sample → new PENDING_COLLECTION tube for the same order and tests.
   * The rejected sample is linked via replaced_by_sample_id; the new one via recollected_from_sample_id.
   */
  async recollect(
    tenantId: string,
    userId: string,
    sampleId: string,
    input: { reason?: string | null }
  ): Promise<{ sample: Sample; previousSample: Sample; linkedTestCount: number }> {
    ensurePg();
    await ensureSamplesSchema();

    const outcome = await db
      .transaction(async (client) => {
        const old = (
          await client.query(`SELECT * FROM samples WHERE tenant_id = $1 AND id = $2 FOR UPDATE`, [tenantId, sampleId])
        ).rows[0];
        if (!old) {
          throw new AppError("Sample not found", HTTP_STATUS.NOT_FOUND, "SAMPLE_NOT_FOUND");
        }
        if (old.status !== "REJECTED") {
          throw new AppError(
            `Only REJECTED samples can be recollected (current: ${old.status})`,
            HTTP_STATUS.CONFLICT,
            "INVALID_SAMPLE_STATUS"
          );
        }
        if (old.replaced_by_sample_id) {
          throw new AppError("Sample has already been recollected", HTTP_STATUS.CONFLICT, "SAMPLE_ALREADY_RECOLLECTED");
        }

        const order = (
          await client.query(`SELECT id, order_number, status FROM order_bookings WHERE tenant_id = $1 AND id = $2`, [
            tenantId,
            old.order_id
          ])
        ).rows[0];
        if (!order) {
          throw new AppError("Order not found", HTTP_STATUS.NOT_FOUND, "ORDER_NOT_FOUND");
        }
        if (order.status === "CANCELLED") {
          throw new AppError("Cannot recollect a sample for a cancelled order", HTTP_STATUS.CONFLICT, "ORDER_CANCELLED");
        }

        const existing = await client.query(`SELECT barcode FROM samples WHERE tenant_id = $1 AND order_id = $2`, [
          tenantId,
          old.order_id
        ]);
        const taken = new Set(existing.rows.map((r) => String(r.barcode)));
        let seq = existing.rows.length + 1;
        let barcode = `${order.order_number}-${tubeCode(old.tube_color)}-${String(seq).padStart(2, "0")}`;
        while (taken.has(barcode)) {
          seq += 1;
          barcode = `${order.order_number}-${tubeCode(old.tube_color)}-${String(seq).padStart(2, "0")}`;
        }

        const newId = randomUUID();
        const inserted = await client.query(
          `INSERT INTO samples
           (id, tenant_id, order_id, patient_id, barcode, sample_type, tube_color, status, recollected_from_sample_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDING_COLLECTION',$8)
           RETURNING *`,
          [newId, tenantId, old.order_id, old.patient_id, barcode, old.sample_type, old.tube_color, old.id]
        );

        let linkedTestCount = 0;
        const hasSampleTests = (await client.query(`SELECT to_regclass('sample_tests') IS NOT NULL AS ok`)).rows[0]?.ok;
        if (hasSampleTests) {
          const copied = await client.query(
            `INSERT INTO sample_tests (id, tenant_id, sample_id, test_id, order_item_id)
             SELECT gen_random_uuid(), st.tenant_id, $3, st.test_id, st.order_item_id
             FROM sample_tests st
             WHERE st.tenant_id = $1 AND st.sample_id = $2
             ON CONFLICT (tenant_id, sample_id, test_id) DO NOTHING`,
            [tenantId, old.id, newId]
          );
          linkedTestCount = copied.rowCount ?? 0;
        }

        const previous = await client.query(
          `UPDATE samples SET replaced_by_sample_id = $3, updated_at = NOW()
           WHERE tenant_id = $1 AND id = $2
           RETURNING *`,
          [tenantId, old.id, newId]
        );

        return {
          sample: mapSample(inserted.rows[0]),
          previousSample: mapSample(previous.rows[0]),
          linkedTestCount
        };
      })
      .catch((err: unknown) => {
        if ((err as { code?: string }).code === "23505") {
          throw new AppError("Sample recollection conflict, please retry", HTTP_STATUS.CONFLICT, "RECOLLECT_CONFLICT");
        }
        throw err;
      });

    auditService.log({
      userId,
      tenantId,
      action: "CREATE",
      entity: "sample_recollection",
      entityId: outcome.sample.id,
      metadata: {
        previousSampleId: outcome.previousSample.id,
        previousBarcode: outcome.previousSample.barcode,
        newBarcode: outcome.sample.barcode,
        orderId: outcome.sample.orderId,
        rejectionReason: outcome.previousSample.rejectionReason,
        reason: input.reason ?? null,
        linkedTestCount: outcome.linkedTestCount
      }
    });

    return outcome;
  }
};
