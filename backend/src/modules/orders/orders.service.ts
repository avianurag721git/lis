import { randomUUID } from "crypto";
import { db, DbClient } from "../../database/postgres";
import { env } from "../../config/env";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { patientsRepository } from "../patients/patients.repository";
import { maxDiscountPercentForRole } from "../auth/permissions";
import { nextDailyNumber } from "../billing/sequence";
import { ensureBillingSchema } from "../billing/billingSchema";
import { auditService } from "../audit/audit.service";
import {
  BookOrderInput,
  BookingActor,
  OrderBooking,
  OrderItem,
  Sample,
  TemperatureLogEntry,
  type BarcodeStickerPayload
} from "./orders.types";
import { buildBarcodeStickerPayloads, getOrderPipelineStatus } from "./orderLifecycle.util";
import { resolveTenantDefaultGst } from "../tenant/tenantFinance";

const ensurePg = (): void => {
  if (!env.databaseUrl) {
    throw new AppError("Database not configured", HTTP_STATUS.INTERNAL_SERVER_ERROR, "DB_NOT_CONFIGURED");
  }
};

const mapOrder = (r: any): OrderBooking => ({
  id: r.id,
  orderNumber: r.order_number,
  patientId: r.patient_id,
  collectionType: r.collection_type,
  collectionAddress: (r.collection_address as string | null) ?? null,
  preferredCollectionTime: r.preferred_collection_time ? new Date(r.preferred_collection_time).toISOString() : null,
  assignedPhlebotomistId: (r.assigned_phlebotomist_id as string | null) ?? null,
  assignedPhlebotomistName: (r.assigned_phlebotomist_name as string | null) ?? null,
  franchiseeId: r.franchisee_id,
  referredDoctor: r.referred_doctor ?? null,
  paymentStatus: r.payment_status ?? "UNPAID",
  subtotalMinor: Number(r.subtotal_minor),
  taxMinor: Number(r.tax_minor),
  discountMinor: Number(r.discount_minor),
  netAmountMinor: Number(r.net_amount_minor),
  status: r.status,
  createdByUserId: r.created_by_user_id,
  createdAt: new Date(r.created_at).toISOString()
});

const mapItem = (r: any): OrderItem => ({
  id: r.id,
  itemType: r.item_type,
  testId: r.test_id,
  packageId: r.package_id,
  name: r.name,
  priceMinor: Number(r.price_minor),
  quantity: Number(r.quantity)
});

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

const nextOrderNumber = (client: DbClient, tenantId: string): Promise<string> =>
  nextDailyNumber(tenantId, "ORD", client);

/**
 * Booking-time discount: capped by the caller's role. Larger discounts must go through the
 * billing desk approval flow (PENDING_APPROVAL), never straight onto the order.
 */
const resolveBookingDiscount = (
  input: BookOrderInput,
  subtotalMinor: number,
  actor: BookingActor | undefined
): number => {
  const requested = input.discountMinor ?? 0;
  if (!Number.isInteger(requested) || requested < 0) {
    throw new AppError("discountMinor must be a non-negative integer", HTTP_STATUS.BAD_REQUEST, "INVALID_DISCOUNT");
  }
  if (requested === 0) return 0;
  if (input.collectionType === "B2B_FRANCHISEE") {
    throw new AppError("Discounts are not allowed on B2B wholesale orders", HTTP_STATUS.BAD_REQUEST, "B2B_DISCOUNT_NOT_ALLOWED");
  }
  if (!actor) {
    throw new AppError("Discount requires an authenticated approver", HTTP_STATUS.FORBIDDEN, "DISCOUNT_NOT_AUTHORIZED");
  }
  if (requested > subtotalMinor) {
    throw new AppError("Discount cannot exceed the order subtotal", HTTP_STATUS.BAD_REQUEST, "DISCOUNT_EXCEEDS_SUBTOTAL");
  }
  const maxPct = maxDiscountPercentForRole(actor.role);
  const pct = subtotalMinor > 0 ? (requested / subtotalMinor) * 100 : 0;
  if (pct > maxPct + 0.001) {
    throw new AppError(
      `Discount ${pct.toFixed(1)}% exceeds your ${maxPct}% limit. Book without discount and request approval at the billing desk.`,
      HTTP_STATUS.FORBIDDEN,
      "DISCOUNT_APPROVAL_REQUIRED"
    );
  }
  return requested;
};

const makeBarcode = (orderNumber: string, tubeColor: string, seq: number): string => {
  // Code128-compatible alphanumeric payload for thermal stickers
  const tube = tubeColor.replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 4) || "TUBE";
  return `${orderNumber}-${tube}-${String(seq).padStart(2, "0")}`;
};

type TubeNeed = { sampleType: string; tubeColor: string; testIds: string[] };

const resolveTubeNeeds = async (client: DbClient, tenantId: string, input: BookOrderInput): Promise<{
  lines: Array<{ itemType: "TEST" | "PACKAGE"; testId: string | null; packageId: string | null; name: string; priceMinor: number; quantity: number }>;
  tubes: TubeNeed[];
}> => {
  const lines: Array<{
    itemType: "TEST" | "PACKAGE";
    testId: string | null;
    packageId: string | null;
    name: string;
    priceMinor: number;
    quantity: number;
  }> = [];
  const tubeMap = new Map<string, TubeNeed>();

  const addTestTube = (test: { id: string; sample_type: string; tube_color: string }): void => {
    const key = `${test.sample_type}::${test.tube_color}`;
    const existing = tubeMap.get(key);
    if (existing) {
      if (!existing.testIds.includes(test.id)) existing.testIds.push(test.id);
    } else {
      tubeMap.set(key, { sampleType: test.sample_type, tubeColor: test.tube_color, testIds: [test.id] });
    }
  };

  for (const item of input.items) {
    const qty = item.quantity && item.quantity > 0 ? item.quantity : 1;
    if (item.itemType === "TEST") {
      if (!item.testId) {
        throw new AppError("testId required for TEST items", HTTP_STATUS.BAD_REQUEST, "TEST_ID_REQUIRED");
      }
      const result = await client.query(
        `SELECT id, name, price_minor, is_active, COALESCE(sample_type, 'BLOOD') AS sample_type, COALESCE(tube_color, 'PURPLE') AS tube_color
         FROM tests WHERE tenant_id = $1 AND id = $2 LIMIT 1`,
        [tenantId, item.testId]
      );
      const test = result.rows[0];
      if (!test) {
        throw new AppError(`Test not found: ${item.testId}`, HTTP_STATUS.NOT_FOUND, "TEST_NOT_FOUND");
      }
      if (test.is_active === false) {
        throw new AppError(`Test "${test.name}" is inactive and cannot be booked.`, HTTP_STATUS.CONFLICT, "TEST_INACTIVE");
      }
      if (!(Number(test.price_minor) > 0)) {
        throw new AppError(
          `Test "${test.name}" has no price configured. Set it in the test catalog first.`,
          HTTP_STATUS.CONFLICT,
          "TEST_PRICE_NOT_SET"
        );
      }
      lines.push({
        itemType: "TEST",
        testId: test.id,
        packageId: null,
        name: test.name,
        priceMinor: Number(test.price_minor) * qty,
        quantity: qty
      });
      addTestTube(test);
    } else {
      if (!item.packageId) {
        throw new AppError("packageId required for PACKAGE items", HTTP_STATUS.BAD_REQUEST, "PACKAGE_ID_REQUIRED");
      }
      const pkgResult = await client.query(
        `SELECT id, name, price_minor FROM test_packages WHERE tenant_id = $1 AND id = $2 LIMIT 1`,
        [tenantId, item.packageId]
      );
      const pkg = pkgResult.rows[0];
      if (!pkg) {
        throw new AppError(`Package not found: ${item.packageId}`, HTTP_STATUS.NOT_FOUND, "PACKAGE_NOT_FOUND");
      }
      if (!(Number(pkg.price_minor) > 0)) {
        throw new AppError(
          `Package "${pkg.name}" has no price configured. Set it in the test catalog first.`,
          HTTP_STATUS.CONFLICT,
          "PACKAGE_PRICE_NOT_SET"
        );
      }
      lines.push({
        itemType: "PACKAGE",
        testId: null,
        packageId: pkg.id,
        name: pkg.name,
        priceMinor: Number(pkg.price_minor) * qty,
        quantity: qty
      });
      const testsResult = await client.query(
        `SELECT t.id, COALESCE(t.sample_type, 'BLOOD') AS sample_type, COALESCE(t.tube_color, 'PURPLE') AS tube_color
         FROM test_package_items i
         JOIN tests t ON t.id = i.test_id AND t.tenant_id = i.tenant_id
         WHERE i.tenant_id = $1 AND i.package_id = $2`,
        [tenantId, item.packageId]
      );
      for (const t of testsResult.rows) addTestTube(t);
    }
  }

  return { lines, tubes: Array.from(tubeMap.values()) };
};

type BookedOrder = {
  order: OrderBooking;
  items: OrderItem[];
  samples: Sample[];
  patient: Awaited<ReturnType<typeof patientsRepository.getById>>;
  barcodeStickerPayloads: BarcodeStickerPayload[];
};

const loadOrderByIdempotencyKey = async (
  client: DbClient,
  tenantId: string,
  idempotencyKey: string
): Promise<BookedOrder | null> => {
  const orderRow = (
    await client.query(`SELECT * FROM order_bookings WHERE tenant_id = $1 AND idempotency_key = $2 LIMIT 1`, [
      tenantId,
      idempotencyKey
    ])
  ).rows[0];
  if (!orderRow) return null;
  const order = mapOrder(orderRow);
  const items = (
    await client.query(`SELECT * FROM order_items WHERE tenant_id = $1 AND order_id = $2 ORDER BY created_at ASC`, [
      tenantId,
      order.id
    ])
  ).rows.map(mapItem);
  const samples = (
    await client.query(`SELECT * FROM samples WHERE tenant_id = $1 AND order_id = $2 ORDER BY created_at ASC`, [
      tenantId,
      order.id
    ])
  ).rows.map(mapSample);
  const patient = await patientsRepository.getById(tenantId, order.patientId);
  return { order, items, samples, patient, barcodeStickerPayloads: buildBarcodeStickerPayloads(order, samples, patient) };
};

export const ordersService = {
  async book(
    tenantId: string,
    userId: string,
    input: BookOrderInput,
    actor?: BookingActor,
    idempotencyKey?: string | null
  ): Promise<BookedOrder & { replayed: boolean }> {
    ensurePg();
    if (!input.items?.length) {
      throw new AppError("At least one order item is required", HTTP_STATUS.BAD_REQUEST, "ITEMS_REQUIRED");
    }
    const collectionAddress = input.collectionAddress?.trim() || null;
    if (input.collectionType === "HOME_COLLECTION" && !collectionAddress) {
      throw new AppError("Home collection needs the visit address", HTTP_STATUS.BAD_REQUEST, "COLLECTION_ADDRESS_REQUIRED");
    }
    const preferredRaw = input.preferredCollectionTime?.trim() || "";
    const preferredDate = preferredRaw ? new Date(preferredRaw) : null;
    const preferredCollectionTime =
      preferredDate && !Number.isNaN(preferredDate.getTime()) ? preferredDate.toISOString() : null;
    if (idempotencyKey) {
      const replay = await loadOrderByIdempotencyKey(db, tenantId, idempotencyKey);
      if (replay) return { ...replay, replayed: true };
    }

    let patientId = input.patientId;
    if (!patientId) {
      const upserted = await patientsRepository.createOrFind(tenantId, input.patient ?? {});
      patientId = upserted.patient.id;
    } else {
      const existing = await patientsRepository.getById(tenantId, patientId);
      if (!existing) {
        throw new AppError("Patient not found", HTTP_STATUS.NOT_FOUND, "PATIENT_NOT_FOUND");
      }
    }

    const booked = await db.transaction(async (client): Promise<BookedOrder & { replayed: boolean }> => {
      if (idempotencyKey) {
        // Serialises concurrent retries of the same key; the loser sees the winner's order.
        await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`order-book:${tenantId}:${idempotencyKey}`]);
        const replay = await loadOrderByIdempotencyKey(client, tenantId, idempotencyKey);
        if (replay) return { ...replay, replayed: true };
      }
      const { lines: rawLines, tubes } = await resolveTubeNeeds(client, tenantId, input);
      let lines = rawLines;

      if (input.collectionType === "B2B_FRANCHISEE") {
        if (!input.franchiseeId) {
          throw new AppError("franchiseeId required for B2B booking", HTTP_STATUS.BAD_REQUEST, "FRANCHISEE_REQUIRED");
        }
        const { b2bService } = await import("../b2b/b2b.service.js");
        const priced: typeof rawLines = [];
        for (const line of rawLines) {
          const catalogId = line.itemType === "TEST" ? line.testId : line.packageId;
          if (!catalogId) continue;
          const unitRetail = Math.round(line.priceMinor / line.quantity);
          const wholesaleUnit = await b2bService.resolveWholesalePrice(
            client,
            tenantId,
            input.franchiseeId,
            line.itemType,
            catalogId,
            unitRetail
          );
          priced.push({
            ...line,
            priceMinor: wholesaleUnit * line.quantity
          });
        }
        lines = priced;
      }

      const subtotalMinor = lines.reduce((sum, l) => sum + l.priceMinor, 0);
      const discountMinor = resolveBookingDiscount(input, subtotalMinor, actor);
      const taxRate = await resolveTenantDefaultGst(tenantId);
      const taxable = Math.max(0, subtotalMinor - discountMinor);
      const taxMinor = Math.round((taxable * taxRate) / 100);
      const netAmountMinor = taxable + taxMinor;

      const orderId = randomUUID();
      const orderNumber = await nextOrderNumber(client, tenantId);
      const paymentStatus = input.collectionType === "B2B_FRANCHISEE" ? "WALLET_SETTLED" : "UNPAID";

      let referredDoctorName = input.referredDoctor ?? null;
      const referralDoctorId = input.referralDoctorId ?? null;
      if (referralDoctorId) {
        const { referralDoctorsService } = await import("../referral-doctors/referralDoctors.service.js");
        const doc = await referralDoctorsService.getById(tenantId, referralDoctorId);
        if (doc) referredDoctorName = doc.name;
      }

      if (input.collectionType === "B2B_FRANCHISEE" && input.franchiseeId) {
        const { b2bService } = await import("../b2b/b2b.service.js");
        await b2bService.debitWallet(client, tenantId, input.franchiseeId, netAmountMinor, orderId, userId);
      }

      await client.query(
        `INSERT INTO order_bookings
         (id, tenant_id, order_number, patient_id, collection_type, franchisee_id,
          subtotal_minor, tax_minor, discount_minor, net_amount_minor, status, created_by_user_id,
          referred_doctor, referral_doctor_id, payment_status, tax_rate_percent, idempotency_key,
          collection_address, preferred_collection_time)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'BOOKED',$11,$12,$13,$14,$15,$16,$17,$18)`,
        [
          orderId,
          tenantId,
          orderNumber,
          patientId,
          input.collectionType,
          input.franchiseeId ?? null,
          subtotalMinor,
          taxMinor,
          discountMinor,
          netAmountMinor,
          userId,
          referredDoctorName,
          referralDoctorId,
          paymentStatus,
          taxRate,
          idempotencyKey ?? null,
          input.collectionType === "HOME_COLLECTION" ? collectionAddress : null,
          input.collectionType === "HOME_COLLECTION" ? preferredCollectionTime : null
        ]
      );

      const items: OrderItem[] = [];
      for (const line of lines) {
        const itemId = randomUUID();
        await client.query(
          `INSERT INTO order_items
           (id, tenant_id, order_id, item_type, test_id, package_id, name, price_minor, quantity)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [itemId, tenantId, orderId, line.itemType, line.testId, line.packageId, line.name, line.priceMinor, line.quantity]
        );
        items.push({
          id: itemId,
          itemType: line.itemType,
          testId: line.testId,
          packageId: line.packageId,
          name: line.name,
          priceMinor: line.priceMinor,
          quantity: line.quantity
        });
      }

      // If no tube metadata resolved (empty package), create one default blood/purple sample
      const tubeList = tubes.length > 0 ? tubes : [{ sampleType: "BLOOD", tubeColor: "PURPLE", testIds: [] }];
      const samples: Sample[] = [];
      let seq = 1;
      for (const tube of tubeList) {
        const sampleId = randomUUID();
        const barcode = makeBarcode(orderNumber, tube.tubeColor, seq++);
        const inserted = await client.query(
          `INSERT INTO samples
           (id, tenant_id, order_id, patient_id, barcode, sample_type, tube_color, status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDING_COLLECTION')
           RETURNING *`,
          [sampleId, tenantId, orderId, patientId, barcode, tube.sampleType, tube.tubeColor]
        );
        samples.push(mapSample(inserted.rows[0]));
        if (tube.testIds.length > 0) {
          // Tube → test linkage (package tests included) so results only open for tests whose own tube arrived.
          await client.query(
            `INSERT INTO sample_tests (id, tenant_id, sample_id, test_id, order_item_id)
             SELECT gen_random_uuid(), $1, $2, x.test_id,
                    (SELECT oi.id
                     FROM order_items oi
                     LEFT JOIN test_package_items tpi
                       ON tpi.package_id = oi.package_id AND tpi.tenant_id = oi.tenant_id AND tpi.test_id = x.test_id
                     WHERE oi.tenant_id = $1 AND oi.order_id = $3
                       AND (oi.test_id = x.test_id OR tpi.test_id IS NOT NULL)
                     ORDER BY (oi.test_id = x.test_id) DESC NULLS LAST
                     LIMIT 1)
             FROM unnest($4::uuid[]) AS x(test_id)
             ON CONFLICT (tenant_id, sample_id, test_id) DO NOTHING`,
            [tenantId, sampleId, orderId, tube.testIds]
          );
        }
      }

      const orderRow = await client.query(`SELECT * FROM order_bookings WHERE tenant_id = $1 AND id = $2`, [
        tenantId,
        orderId
      ]);
      const patient = await patientsRepository.getById(tenantId, patientId!);
      const order = mapOrder(orderRow.rows[0]);
      return {
        order,
        items,
        samples,
        patient,
        barcodeStickerPayloads: buildBarcodeStickerPayloads(order, samples, patient),
        replayed: false
      };
    });

    if (booked.replayed) return booked;
    if (input.referralDoctorId) {
      const { referralDoctorsService } = await import("../referral-doctors/referralDoctors.service.js");
      await referralDoctorsService.recordUsage(tenantId, input.referralDoctorId);
    }
    return booked;
  },

  async listCatalog(tenantId: string): Promise<{
    tests: Array<{ id: string; departmentId: string; name: string; code: string | null; priceMinor: number; sampleType: string; tubeColor: string }>;
    packages: Array<{ id: string; name: string; code: string | null; priceMinor: number }>;
  }> {
    ensurePg();
    // Read-only: booking lists what the lab configured. Retired tests are not offered for new orders.
    const tests = await db.query(
      `SELECT id, department_id, name, code, price_minor,
              COALESCE(sample_type, 'BLOOD') AS sample_type, COALESCE(tube_color, 'PURPLE') AS tube_color
       FROM tests WHERE tenant_id = $1 AND is_active ORDER BY name ASC`,
      [tenantId]
    );
    const packages = await db.query(
      `SELECT id, name, code, price_minor FROM test_packages WHERE tenant_id = $1 ORDER BY name ASC`,
      [tenantId]
    );
    return {
      tests: tests.rows.map((r: any) => ({
        id: r.id,
        departmentId: r.department_id,
        name: r.name,
        code: r.code,
        priceMinor: Number(r.price_minor),
        sampleType: r.sample_type,
        tubeColor: r.tube_color
      })),
      packages: packages.rows.map((r: any) => ({
        id: r.id,
        name: r.name,
        code: r.code,
        priceMinor: Number(r.price_minor)
      }))
    };
  },

  async listHomeCollection(
    tenantId: string,
    viewer?: { userId: string; role: string }
  ): Promise<
    Array<{
      order: OrderBooking;
      patientName: string;
      patientPhone: string | null;
      collectionAddress: string | null;
      samples: Sample[];
    }>
  > {
    ensurePg();
    const role = viewer?.role?.toUpperCase() ?? "";
    const mineOnly = role === "PHLEBOTOMIST";
    const orders = await db.query(
      `SELECT o.*, p.name AS patient_name, p.phone AS patient_phone, o.collection_address,
              u.name AS assigned_phlebotomist_name
       FROM order_bookings o
       JOIN patients p ON p.id = o.patient_id AND p.tenant_id = o.tenant_id
       LEFT JOIN auth_users u ON u.id = o.assigned_phlebotomist_id AND u.tenant_id = o.tenant_id
       WHERE o.tenant_id = $1 AND o.collection_type = 'HOME_COLLECTION' AND o.status IN ('BOOKED', 'IN_PROGRESS')
         AND EXISTS (
           SELECT 1 FROM samples s
            WHERE s.tenant_id = o.tenant_id AND s.order_id = o.id AND s.status = 'PENDING_COLLECTION'
         )
         AND (
           $2::boolean = FALSE
           OR o.assigned_phlebotomist_id IS NULL
           OR o.assigned_phlebotomist_id = $3
         )
       ORDER BY o.preferred_collection_time ASC NULLS LAST, o.created_at DESC
       LIMIT 100`,
      [tenantId, mineOnly, viewer?.userId ?? null]
    );
    const out = [];
    for (const row of orders.rows) {
      const samples = await db.query(`SELECT * FROM samples WHERE tenant_id = $1 AND order_id = $2 ORDER BY created_at ASC`, [
        tenantId,
        row.id
      ]);
      out.push({
        order: mapOrder(row),
        patientName: row.patient_name as string,
        patientPhone: row.patient_phone as string | null,
        collectionAddress: (row.collection_address as string | null) ?? null,
        samples: samples.rows.map(mapSample)
      });
    }
    return out;
  },

  async listCollectors(tenantId: string): Promise<Array<{ id: string; name: string; email: string }>> {
    ensurePg();
    const result = await db.query(
      `SELECT id, name, email
         FROM auth_users
        WHERE tenant_id = $1
          AND upper(role) = 'PHLEBOTOMIST'
          AND COALESCE(is_active, TRUE) = TRUE
        ORDER BY name ASC`,
      [tenantId]
    );
    return result.rows.map((row) => ({
      id: row.id as string,
      name: row.name as string,
      email: row.email as string
    }));
  },

  async assignCollector(
    tenantId: string,
    orderId: string,
    input: {
      phlebotomistUserId: string | null;
      preferredCollectionTime?: string | null;
      collectionAddress?: string | null;
    }
  ): Promise<OrderBooking> {
    ensurePg();
    const order = (
      await db.query(
        `SELECT id, collection_type, status FROM order_bookings WHERE tenant_id = $1 AND id = $2`,
        [tenantId, orderId]
      )
    ).rows[0] as { id: string; collection_type: string; status: string } | undefined;
    if (!order) throw new AppError("Order not found", HTTP_STATUS.NOT_FOUND, "ORDER_NOT_FOUND");
    if (order.collection_type !== "HOME_COLLECTION") {
      throw new AppError("Only home-collection visits can be assigned", HTTP_STATUS.BAD_REQUEST, "NOT_HOME_COLLECTION");
    }
    if (order.status === "CANCELLED" || order.status === "COMPLETED") {
      throw new AppError("This visit can no longer be assigned", HTTP_STATUS.CONFLICT, "ORDER_CLOSED");
    }

    if (input.phlebotomistUserId) {
      const collector = await db.query(
        `SELECT id FROM auth_users
          WHERE tenant_id = $1 AND id = $2 AND upper(role) = 'PHLEBOTOMIST' AND COALESCE(is_active, TRUE) = TRUE`,
        [tenantId, input.phlebotomistUserId]
      );
      if (!collector.rows[0]) {
        throw new AppError("Collector not found", HTTP_STATUS.NOT_FOUND, "COLLECTOR_NOT_FOUND");
      }
    }

    const preferredRaw = input.preferredCollectionTime?.trim() || "";
    const preferredDate = preferredRaw ? new Date(preferredRaw) : null;
    const preferredIso =
      preferredDate && !Number.isNaN(preferredDate.getTime()) ? preferredDate.toISOString() : null;
    const address = input.collectionAddress?.trim() || null;

    const updated = await db.query(
      `UPDATE order_bookings
          SET assigned_phlebotomist_id = $3,
              assigned_at = CASE WHEN $3::text IS NULL THEN NULL ELSE NOW() END,
              preferred_collection_time = COALESCE($4::timestamptz, preferred_collection_time),
              collection_address = COALESCE($5, collection_address),
              updated_at = NOW()
        WHERE tenant_id = $1 AND id = $2
        RETURNING *`,
      [tenantId, orderId, input.phlebotomistUserId, preferredIso, address]
    );
    const name = input.phlebotomistUserId
      ? (
          await db.query(`SELECT name FROM auth_users WHERE tenant_id = $1 AND id = $2`, [
            tenantId,
            input.phlebotomistUserId
          ])
        ).rows[0]?.name
      : null;
    return mapOrder({ ...updated.rows[0], assigned_phlebotomist_name: name ?? null });
  },

  async getPipeline(tenantId: string, orderId: string) {
    ensurePg();
    return getOrderPipelineStatus(tenantId, orderId);
  },

  async listSamplesForOrder(tenantId: string, orderId: string): Promise<Sample[]> {
    ensurePg();
    const result = await db.query(
      `SELECT * FROM samples WHERE tenant_id = $1 AND order_id = $2 ORDER BY created_at ASC`,
      [tenantId, orderId]
    );
    return result.rows.map(mapSample);
  },

  /**
   * Cancel an order and unwind its money: B2B wallet debits are credited back, and any
   * cash collected on the cashier invoice is recorded as a refund owed to the patient.
   */
  async cancel(
    tenantId: string,
    userId: string,
    orderId: string,
    reason: string
  ): Promise<{ orderId: string; status: "CANCELLED"; walletRefundMinor: number; cashierRefundMinor: number }> {
    ensurePg();
    await ensureBillingSchema();
    return db.transaction(async (client) => {
      const order = (
        await client.query(`SELECT * FROM order_bookings WHERE tenant_id = $1 AND id = $2 FOR UPDATE`, [tenantId, orderId])
      ).rows[0];
      if (!order) {
        throw new AppError("Order not found", HTTP_STATUS.NOT_FOUND, "ORDER_NOT_FOUND");
      }
      if (order.status === "CANCELLED") {
        throw new AppError("Order is already cancelled", HTTP_STATUS.CONFLICT, "ORDER_ALREADY_CANCELLED");
      }
      if (order.status === "COMPLETED") {
        throw new AppError("Completed orders cannot be cancelled", HTTP_STATUS.CONFLICT, "ORDER_COMPLETED");
      }

      let walletRefundMinor = 0;
      if (order.collection_type === "B2B_FRANCHISEE" && order.franchisee_id) {
        const { b2bService } = await import("../b2b/b2b.service.js");
        walletRefundMinor = await b2bService.reverseOrderDebits(
          client,
          tenantId,
          String(order.franchisee_id),
          orderId,
          userId,
          reason
        );
      }

      let cashierRefundMinor = 0;
      const inv = (
        await client.query(`SELECT * FROM cashier_invoices WHERE tenant_id = $1 AND order_id = $2 FOR UPDATE`, [
          tenantId,
          orderId
        ])
      ).rows[0];
      if (inv) {
        const netPaid = Number(inv.paid_amount_minor) - Number(inv.refunded_amount_minor ?? 0);
        if (netPaid > 0) {
          cashierRefundMinor = netPaid;
          await client.query(
            `INSERT INTO cashier_refunds (id, tenant_id, invoice_id, order_id, amount_minor, reason, status, created_by_user_id)
             VALUES ($1,$2,$3,$4,$5,$6,'PENDING',$7)`,
            [randomUUID(), tenantId, inv.id, orderId, netPaid, `Order cancelled: ${reason}`, userId]
          );
        }
        await client.query(
          `UPDATE cashier_invoices
           SET status = 'CANCELLED',
               refunded_amount_minor = refunded_amount_minor + $3,
               due_amount_minor = 0,
               updated_at = NOW()
           WHERE tenant_id = $1 AND id = $2`,
          [tenantId, inv.id, Math.max(0, netPaid)]
        );
      }

      await client.query(
        `UPDATE order_bookings
         SET status = 'CANCELLED', cancelled_at = NOW(), cancelled_by_user_id = $3, cancel_reason = $4, updated_at = NOW()
         WHERE tenant_id = $1 AND id = $2`,
        [tenantId, orderId, userId, reason]
      );
      await client.query(`UPDATE queue_tokens SET status = 'CANCELLED' WHERE tenant_id = $1 AND order_id = $2`, [
        tenantId,
        orderId
      ]);

      return { orderId, status: "CANCELLED" as const, walletRefundMinor, cashierRefundMinor };
    });
  }
};

export const samplesService = {
  async list(tenantId: string, status?: string): Promise<Sample[]> {
    ensurePg();
    const result = status
      ? await db.query(`SELECT * FROM samples WHERE tenant_id = $1 AND status = $2 ORDER BY updated_at DESC LIMIT 200`, [
          tenantId,
          status
        ])
      : await db.query(`SELECT * FROM samples WHERE tenant_id = $1 ORDER BY updated_at DESC LIMIT 200`, [tenantId]);
    return result.rows.map(mapSample);
  },

  async getByBarcode(tenantId: string, barcode: string): Promise<Sample | null> {
    ensurePg();
    const result = await db.query(`SELECT * FROM samples WHERE tenant_id = $1 AND barcode = $2 LIMIT 1`, [
      tenantId,
      barcode.trim()
    ]);
    return result.rows[0] ? mapSample(result.rows[0]) : null;
  },

  async collect(
    tenantId: string,
    userId: string,
    input: { sampleId?: string; barcode?: string; phoneTail?: string }
  ): Promise<Sample> {
    ensurePg();
    const sample = input.sampleId
      ? (
          await db.query(`SELECT * FROM samples WHERE tenant_id = $1 AND id = $2 LIMIT 1`, [tenantId, input.sampleId])
        ).rows[0]
      : (
          await db.query(`SELECT * FROM samples WHERE tenant_id = $1 AND barcode = $2 LIMIT 1`, [
            tenantId,
            input.barcode?.trim()
          ])
        ).rows[0];

    if (!sample) {
      throw new AppError("Sample not found", HTTP_STATUS.NOT_FOUND, "SAMPLE_NOT_FOUND");
    }
    if (sample.status !== "PENDING_COLLECTION" && sample.status !== "COLLECTED") {
      throw new AppError(`Cannot collect sample in status ${sample.status}`, HTTP_STATUS.CONFLICT, "INVALID_SAMPLE_STATUS");
    }

    const visit = await db.query(
      `SELECT o.collection_type, o.assigned_phlebotomist_id, p.phone
         FROM order_bookings o
         JOIN patients p ON p.id = o.patient_id AND p.tenant_id = o.tenant_id
        WHERE o.tenant_id = $1 AND o.id = $2`,
      [tenantId, sample.order_id]
    );
    const visitRow = visit.rows[0] as
      | { collection_type: string; assigned_phlebotomist_id: string | null; phone: string | null }
      | undefined;
    if (visitRow?.collection_type === "HOME_COLLECTION") {
      if (visitRow.assigned_phlebotomist_id && visitRow.assigned_phlebotomist_id !== userId) {
        throw new AppError("This visit is assigned to another collector", HTTP_STATUS.FORBIDDEN, "VISIT_ASSIGNED_ELSEWHERE");
      }
      const tail = (input.phoneTail ?? "").replace(/\D/g, "");
      const phoneDigits = (visitRow.phone ?? "").replace(/\D/g, "");
      if (tail.length !== 4 || !phoneDigits.endsWith(tail)) {
        throw new AppError(
          "Confirm the patient's identity with the last 4 digits of the registered mobile",
          HTTP_STATUS.BAD_REQUEST,
          "PHONE_TAIL_REQUIRED"
        );
      }
    }

    const updated = await db.query(
      `UPDATE samples
       SET status = 'COLLECTED', collected_at = NOW(), collected_by_user_id = $3, updated_at = NOW()
       WHERE tenant_id = $1 AND id = $2
       RETURNING *`,
      [tenantId, sample.id, userId]
    );
    await db.query(`UPDATE order_bookings SET status = 'IN_PROGRESS', updated_at = NOW() WHERE id = $1 AND tenant_id = $2`, [
      sample.order_id,
      tenantId
    ]);
    const collected = mapSample(updated.rows[0]);
    auditService.log({
      userId,
      tenantId,
      action: "UPDATE",
      entity: "sample",
      entityId: collected.id,
      metadata: { barcode: collected.barcode, status: collected.status, orderId: collected.orderId }
    });
    return collected;
  },

  async transit(
    tenantId: string,
    userId: string,
    input: { sampleId?: string; barcode?: string; temperatureCelsius: number }
  ): Promise<Sample> {
    ensurePg();
    if (!Number.isFinite(input.temperatureCelsius)) {
      throw new AppError("temperatureCelsius is required", HTTP_STATUS.BAD_REQUEST, "TEMP_REQUIRED");
    }
    const sample = input.sampleId
      ? (await db.query(`SELECT * FROM samples WHERE tenant_id = $1 AND id = $2 LIMIT 1`, [tenantId, input.sampleId])).rows[0]
      : (
          await db.query(`SELECT * FROM samples WHERE tenant_id = $1 AND barcode = $2 LIMIT 1`, [
            tenantId,
            input.barcode?.trim()
          ])
        ).rows[0];

    if (!sample) {
      throw new AppError("Sample not found", HTTP_STATUS.NOT_FOUND, "SAMPLE_NOT_FOUND");
    }
    if (sample.status !== "COLLECTED" && sample.status !== "IN_TRANSIT") {
      throw new AppError(`Cannot mark transit from status ${sample.status}`, HTTP_STATUS.CONFLICT, "INVALID_SAMPLE_STATUS");
    }

    const entry: TemperatureLogEntry = {
      at: new Date().toISOString(),
      celsius: input.temperatureCelsius,
      recordedByUserId: userId
    };
    const updated = await db.query(
      `UPDATE samples
       SET status = 'IN_TRANSIT',
           temperature_log = COALESCE(temperature_log, '[]'::jsonb) || $3::jsonb,
           updated_at = NOW()
       WHERE tenant_id = $1 AND id = $2
       RETURNING *`,
      [tenantId, sample.id, JSON.stringify([entry])]
    );
    return mapSample(updated.rows[0]);
  },

  async receive(
    tenantId: string,
    userId: string,
    input: { barcode: string; accept?: boolean; rejectionReason?: string | null }
  ): Promise<Sample> {
    ensurePg();
    const barcode = input.barcode?.trim();
    if (!barcode) {
      throw new AppError("barcode is required", HTTP_STATUS.BAD_REQUEST, "BARCODE_REQUIRED");
    }
    const sample = (await db.query(`SELECT * FROM samples WHERE tenant_id = $1 AND barcode = $2 LIMIT 1`, [tenantId, barcode]))
      .rows[0];
    if (!sample) {
      throw new AppError("Sample not found for barcode", HTTP_STATUS.NOT_FOUND, "SAMPLE_NOT_FOUND");
    }
    if (sample.status === "RECEIVED_IN_LAB" || sample.status === "REJECTED") {
      throw new AppError(`Sample already ${sample.status}`, HTTP_STATUS.CONFLICT, "ALREADY_PROCESSED");
    }
    if (sample.status === "PENDING_COLLECTION") {
      throw new AppError("Sample not yet collected", HTTP_STATUS.CONFLICT, "NOT_COLLECTED");
    }

    const accept = input.accept !== false;
    if (!accept && !input.rejectionReason?.trim()) {
      throw new AppError("rejectionReason required when rejecting", HTTP_STATUS.BAD_REQUEST, "REJECTION_REASON_REQUIRED");
    }

    const updated = accept
      ? await db.query(
          `UPDATE samples
           SET status = 'RECEIVED_IN_LAB', received_at = NOW(), received_by_user_id = $3, rejection_reason = NULL, updated_at = NOW()
           WHERE tenant_id = $1 AND id = $2
           RETURNING *`,
          [tenantId, sample.id, userId]
        )
      : await db.query(
          `UPDATE samples
           SET status = 'REJECTED', received_at = NOW(), received_by_user_id = $3, rejection_reason = $4, updated_at = NOW()
           WHERE tenant_id = $1 AND id = $2
           RETURNING *`,
          [tenantId, sample.id, userId, input.rejectionReason!.trim()]
        );

    const mapped = mapSample(updated.rows[0]);
    if (accept) {
      const { labResultService } = await import("../lab-results/labResult.service.js");
      await labResultService.activateProcessingForOrder(tenantId, sample.order_id, userId);
    }
    auditService.log({
      userId,
      tenantId,
      action: "UPDATE",
      entity: "sample",
      entityId: mapped.id,
      metadata: {
        barcode: mapped.barcode,
        status: mapped.status,
        orderId: mapped.orderId,
        rejectionReason: mapped.rejectionReason
      }
    });
    return mapped;
  },

  /**
   * Unified barcode workflow: PENDING_COLLECTION → COLLECTED → RECEIVED_IN_LAB + PROCESSING.
   * Deducts reagent lots and broadcasts technician queue updates.
   */
  async rapidScan(
    tenantId: string,
    userId: string,
    input: { barcode: string; phoneTail?: string }
  ): Promise<{
    sample: Sample;
    action: "COLLECTED" | "RECEIVED_AND_PROCESSING" | "ALREADY_IN_LAB";
    pipeline: Awaited<ReturnType<typeof getOrderPipelineStatus>>;
    labResultsActivated: number;
  }> {
    ensurePg();
    const barcode = input.barcode?.trim();
    if (!barcode) {
      throw new AppError("barcode is required", HTTP_STATUS.BAD_REQUEST, "BARCODE_REQUIRED");
    }

    const existing = await this.getByBarcode(tenantId, barcode);
    if (!existing) {
      throw new AppError("Sample not found for barcode", HTTP_STATUS.NOT_FOUND, "SAMPLE_NOT_FOUND");
    }
    if (existing.status === "REJECTED") {
      throw new AppError("Sample was rejected and cannot be processed", HTTP_STATUS.CONFLICT, "SAMPLE_REJECTED");
    }

    let sample = existing;
    let action: "COLLECTED" | "RECEIVED_AND_PROCESSING" | "ALREADY_IN_LAB";

    if (existing.status === "PENDING_COLLECTION") {
      sample = await this.collect(tenantId, userId, {
        barcode,
        ...(input.phoneTail ? { phoneTail: input.phoneTail } : {})
      });
      action = "COLLECTED";
    } else if (existing.status === "COLLECTED" || existing.status === "IN_TRANSIT") {
      sample = await this.receive(tenantId, userId, { barcode, accept: true });
      action = "RECEIVED_AND_PROCESSING";
    } else if (existing.status === "RECEIVED_IN_LAB") {
      sample = existing;
      action = "ALREADY_IN_LAB";
    } else {
      throw new AppError(`Cannot rapid-scan sample in status ${existing.status}`, HTTP_STATUS.CONFLICT, "INVALID_SAMPLE_STATUS");
    }

    const { labResultService } = await import("../lab-results/labResult.service.js");
    const labResultsActivated =
      action === "RECEIVED_AND_PROCESSING" || action === "ALREADY_IN_LAB"
        ? await labResultService.activateProcessingForOrder(tenantId, sample.orderId, userId)
        : 0;

    const pipeline = await getOrderPipelineStatus(tenantId, sample.orderId);
    return { sample, action, pipeline, labResultsActivated };
  }
};
