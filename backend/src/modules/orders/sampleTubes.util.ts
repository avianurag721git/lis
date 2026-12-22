import { randomUUID } from "crypto";
import type { DbClient } from "../../database/postgres";

const tubeCode = (tubeColor: string): string =>
  tubeColor.replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 4) || "TUBE";

/**
 * Links tests added to an existing order (bill edits) to a tube. Reuses a live tube of the same
 * sample type and colour; otherwise a new PENDING_COLLECTION tube is created so the phlebotomist
 * sees it. Package items are expanded to their tests. Returns the ids of newly created samples.
 */
export const attachTestsToOrderTubes = async (
  client: DbClient,
  tenantId: string,
  orderId: string,
  items: Array<{ orderItemId: string; testId?: string | null; packageId?: string | null }>
): Promise<string[]> => {
  if (!items.length) return [];

  const order = (
    await client.query(`SELECT order_number, patient_id FROM order_bookings WHERE tenant_id = $1 AND id = $2`, [
      tenantId,
      orderId
    ])
  ).rows[0] as { order_number: string; patient_id: string } | undefined;
  if (!order) return [];

  // Orders booked before tube linkage have no rows; linking one test there would hide the others.
  const linked = await client.query(
    `SELECT 1 FROM sample_tests st JOIN samples s ON s.id = st.sample_id AND s.tenant_id = st.tenant_id
     WHERE st.tenant_id = $1 AND s.order_id = $2 LIMIT 1`,
    [tenantId, orderId]
  );
  if (!linked.rows[0]) return [];

  const needs: Array<{ testId: string; orderItemId: string; sampleType: string; tubeColor: string }> = [];
  for (const item of items) {
    const tests = item.testId
      ? await client.query(
          `SELECT id, COALESCE(sample_type, 'BLOOD') AS sample_type, COALESCE(tube_color, 'PURPLE') AS tube_color
           FROM tests WHERE tenant_id = $1 AND id = $2`,
          [tenantId, item.testId]
        )
      : await client.query(
          `SELECT t.id, COALESCE(t.sample_type, 'BLOOD') AS sample_type, COALESCE(t.tube_color, 'PURPLE') AS tube_color
           FROM test_package_items i
           JOIN tests t ON t.id = i.test_id AND t.tenant_id = i.tenant_id
           WHERE i.tenant_id = $1 AND i.package_id = $2`,
          [tenantId, item.packageId]
        );
    for (const t of tests.rows) {
      needs.push({ testId: t.id, orderItemId: item.orderItemId, sampleType: t.sample_type, tubeColor: t.tube_color });
    }
  }

  const created: string[] = [];
  const existingBarcodes = new Set(
    (await client.query(`SELECT barcode FROM samples WHERE tenant_id = $1 AND order_id = $2`, [tenantId, orderId])).rows.map(
      (r: { barcode: string }) => String(r.barcode)
    )
  );

  for (const need of needs) {
    let sampleId = (
      await client.query(
        `SELECT id FROM samples
         WHERE tenant_id = $1 AND order_id = $2 AND sample_type = $3 AND tube_color = $4
           AND status NOT IN ('REJECTED') AND replaced_by_sample_id IS NULL
         ORDER BY created_at ASC LIMIT 1`,
        [tenantId, orderId, need.sampleType, need.tubeColor]
      )
    ).rows[0]?.id as string | undefined;

    if (!sampleId) {
      sampleId = randomUUID();
      let seq = existingBarcodes.size + 1;
      let barcode = `${order.order_number}-${tubeCode(need.tubeColor)}-${String(seq).padStart(2, "0")}`;
      while (existingBarcodes.has(barcode)) {
        seq += 1;
        barcode = `${order.order_number}-${tubeCode(need.tubeColor)}-${String(seq).padStart(2, "0")}`;
      }
      existingBarcodes.add(barcode);
      await client.query(
        `INSERT INTO samples (id, tenant_id, order_id, patient_id, barcode, sample_type, tube_color, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDING_COLLECTION')`,
        [sampleId, tenantId, orderId, order.patient_id, barcode, need.sampleType, need.tubeColor]
      );
      created.push(sampleId);
    }

    await client.query(
      `INSERT INTO sample_tests (id, tenant_id, sample_id, test_id, order_item_id)
       VALUES (gen_random_uuid(), $1, $2, $3, $4)
       ON CONFLICT (tenant_id, sample_id, test_id) DO NOTHING`,
      [tenantId, sampleId, need.testId, need.orderItemId]
    );
  }
  return created;
};
