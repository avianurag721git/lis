import { randomUUID } from "crypto";
import { db, type DbClient } from "../../database/postgres";
import { env } from "../../config/env";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { maxDiscountPercentForRole, UserRole } from "../auth/auth.types";
import { hasPermission, type Permission } from "../auth/permissions";
import { tenantService } from "../tenant/tenant.service";
import { resolveTenantDefaultGst, resolveTenantLabGstin } from "../tenant/tenantFinance";
import { ensureBillingSchema } from "../billing/billingSchema";
import { isUniqueViolation, nextDailyNumber } from "../billing/sequence";
import { attachTestsToOrderTubes } from "../orders/sampleTubes.util";
import {
  AdjustOrderItemsInput,
  BillingActorOptions,
  CashierInvoice,
  CashierPayment,
  CollectPaymentInput,
  InvoiceListItem,
  OrderBill,
  OrderBillLine
} from "./cashier.types";
import { taxInvoicePdf } from "./taxInvoicePdf";

const ensurePg = (): void => {
  if (!env.databaseUrl) {
    throw new AppError("Database not configured", HTTP_STATUS.INTERNAL_SERVER_ERROR, "DB_NOT_CONFIGURED");
  }
};

const mapInvoice = (r: any): CashierInvoice => ({
  id: r.id,
  orderId: r.order_id,
  invoiceNumber: r.invoice_number,
  patientId: r.patient_id,
  patientName: r.patient_name,
  patientGstin: r.patient_gstin,
  labGstin: r.lab_gstin,
  subtotalMinor: Number(r.subtotal_minor),
  discountMinor: Number(r.discount_minor),
  discountPercent: Number(r.discount_percent),
  taxableMinor: Number(r.taxable_minor),
  cgstMinor: Number(r.cgst_minor),
  sgstMinor: Number(r.sgst_minor),
  igstMinor: Number(r.igst_minor),
  taxRatePercent: Number(r.tax_rate_percent),
  netAmountMinor: Number(r.net_amount_minor),
  paidAmountMinor: Number(r.paid_amount_minor),
  refundedAmountMinor: Number(r.refunded_amount_minor ?? 0),
  dueAmountMinor: Number(r.due_amount_minor),
  status: r.status,
  discountAuthorizedBy: r.discount_authorized_by,
  discountAuthorizerRole: r.discount_authorizer_role,
  filePath: r.file_path,
  createdAt: new Date(r.created_at).toISOString()
});

const mapLine = (r: any): OrderBillLine => ({
  id: r.id,
  itemType: r.item_type,
  testId: r.test_id,
  packageId: r.package_id,
  name: r.name,
  priceMinor: Number(r.price_minor),
  quantity: Number(r.quantity)
});

const mapPayment = (r: any): CashierPayment => ({
  id: r.id,
  invoiceId: r.invoice_id,
  orderId: r.order_id,
  amountMinor: Number(r.amount_minor),
  method: r.method,
  tpaInsurer: r.tpa_insurer,
  tpaClaimId: r.tpa_claim_id,
  transactionReference: r.transaction_reference,
  status: r.status,
  createdAt: new Date(r.created_at).toISOString()
});

const assertDiscountAllowed = (
  role: UserRole,
  discountMinor: number,
  subtotalMinor: number
): { discountPercent: number } => {
  if (subtotalMinor <= 0) {
    if (discountMinor > 0) {
      throw new AppError("Cannot discount empty bill", HTTP_STATUS.BAD_REQUEST, "EMPTY_BILL");
    }
    return { discountPercent: 0 };
  }
  const discountPercent = (discountMinor / subtotalMinor) * 100;
  const maxPct = maxDiscountPercentForRole(role);
  if (discountPercent > maxPct + 0.001) {
    throw new AppError(
      `Discount ${discountPercent.toFixed(1)}% exceeds ${maxPct}% limit for role ${role}`,
      HTTP_STATUS.FORBIDDEN,
      "DISCOUNT_NOT_AUTHORIZED"
    );
  }
  return { discountPercent: Math.round(discountPercent * 100) / 100 };
};

const resolveTaxRatePercent = (value: unknown, fallback = 18): number => {
  if (value === null || value === undefined || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n;
};

export const canApproveHighValue = (role: UserRole, permissions?: Permission[]): boolean =>
  hasPermission({ role, ...(permissions ? { customPermissions: permissions } : {}) }, "DISCOUNT_APPROVE_HIGH");

/**
 * GST comes from tenant finance settings only. An order may additionally be tax-exempt (0%),
 * which only an approver can set; the client never supplies a rate.
 */
const resolveOrderTaxRate = async (tenantId: string, currentRate: unknown, taxExempt: boolean | undefined): Promise<number> => {
  if (taxExempt === true) return 0;
  if (taxExempt === undefined && Number(currentRate) === 0 && currentRate !== null && currentRate !== "") return 0;
  return resolveTenantDefaultGst(tenantId);
};

type DiscountMode =
  /** Caller supplied a new absolute discount; `enforceRoleCap` applies the caller's role limit. */
  | { kind: "explicit"; discountMinor: number; enforceRoleCap: boolean }
  /** Keep the previously approved discount ratio. Never re-capped to whoever triggered the recalculation. */
  | { kind: "retain"; previousDiscountMinor: number; previousSubtotalMinor: number };

type ExcessPaymentPolicy = { userId: string; canRefund: boolean } | null;

const recalcOrderTotals = async (
  client: DbClient,
  tenantId: string,
  orderId: string,
  taxRatePercent: number,
  role: UserRole,
  mode: DiscountMode,
  excessPolicy: ExcessPaymentPolicy
): Promise<void> => {
  const items = await client.query(
    `SELECT COALESCE(SUM(price_minor), 0)::bigint AS subtotal FROM order_items WHERE tenant_id = $1 AND order_id = $2`,
    [tenantId, orderId]
  );
  const subtotalMinor = Number(items.rows[0]?.subtotal ?? 0);
  let disc: number;
  if (mode.kind === "explicit") {
    if (!Number.isInteger(mode.discountMinor) || mode.discountMinor < 0) {
      throw new AppError("discountMinor must be a non-negative integer", HTTP_STATUS.BAD_REQUEST, "INVALID_DISCOUNT");
    }
    if (mode.discountMinor > subtotalMinor) {
      throw new AppError("Discount cannot exceed the bill subtotal", HTTP_STATUS.BAD_REQUEST, "DISCOUNT_EXCEEDS_SUBTOTAL");
    }
    if (mode.enforceRoleCap) {
      assertDiscountAllowed(role, mode.discountMinor, subtotalMinor);
    }
    disc = mode.discountMinor;
  } else {
    const ratio = mode.previousSubtotalMinor > 0 ? mode.previousDiscountMinor / mode.previousSubtotalMinor : 0;
    disc = Math.min(subtotalMinor, Math.round(subtotalMinor * Math.min(1, Math.max(0, ratio))));
  }
  const taxable = Math.max(0, subtotalMinor - disc);
  const taxMinor = Math.round((taxable * taxRatePercent) / 100);
  const net = taxable + taxMinor;
  await client.query(
    `UPDATE order_bookings
     SET subtotal_minor = $3, discount_minor = $4, tax_minor = $5, net_amount_minor = $6,
         tax_rate_percent = $7, updated_at = NOW()
     WHERE tenant_id = $1 AND id = $2`,
    [tenantId, orderId, subtotalMinor, disc, taxMinor, net, taxRatePercent]
  );

  const discountPercent = subtotalMinor > 0 ? Math.round((disc / subtotalMinor) * 10000) / 100 : 0;
  const half = Math.floor(taxMinor / 2);
  await client.query(
    `UPDATE cashier_invoices
     SET subtotal_minor = $3,
         discount_minor = $4,
         discount_percent = $5,
         taxable_minor = $6,
         cgst_minor = $7,
         sgst_minor = $8,
         igst_minor = 0,
         tax_rate_percent = $9,
         net_amount_minor = $10,
         due_amount_minor = GREATEST(0, $10 - (paid_amount_minor - refunded_amount_minor)),
         updated_at = NOW()
     WHERE tenant_id = $1
       AND order_id = $2
       AND status IN ('UNPAID', 'PARTIALLY_PAID', 'PENDING_APPROVAL')`,
    [tenantId, orderId, subtotalMinor, disc, discountPercent, taxable, half, taxMinor - half, taxRatePercent, net]
  );

  if (!excessPolicy) return;
  const inv = (
    await client.query(
      `SELECT id, status, paid_amount_minor, refunded_amount_minor, net_amount_minor
       FROM cashier_invoices
       WHERE tenant_id = $1 AND order_id = $2 AND status <> 'CANCELLED'
       FOR UPDATE`,
      [tenantId, orderId]
    )
  ).rows[0];
  if (!inv) return;

  let refunded = Number(inv.refunded_amount_minor ?? 0);
  const paid = Number(inv.paid_amount_minor);
  const excess = paid - refunded - Number(inv.net_amount_minor);
  if (excess > 0) {
    if (!excessPolicy.canRefund) {
      throw new AppError(
        `This change would leave ₹${(excess / 100).toFixed(2)} collected above the new bill total. A manager must make this change so the refund is recorded.`,
        HTTP_STATUS.CONFLICT,
        "REFUND_APPROVAL_REQUIRED"
      );
    }
    await client.query(
      `INSERT INTO cashier_refunds (id, tenant_id, invoice_id, order_id, amount_minor, reason, status, created_by_user_id)
       VALUES ($1,$2,$3,$4,$5,$6,'PENDING',$7)`,
      [randomUUID(), tenantId, inv.id, orderId, excess, "Bill reduced after payment", excessPolicy.userId]
    );
    refunded += excess;
    await client.query(
      `UPDATE cashier_invoices SET refunded_amount_minor = $2, due_amount_minor = 0, updated_at = NOW() WHERE id = $1`,
      [inv.id, refunded]
    );
  }

  if (inv.status !== "PENDING_APPROVAL") {
    const netPaid = paid - refunded;
    const status = netPaid <= 0 ? "UNPAID" : netPaid >= Number(inv.net_amount_minor) ? "PAID" : "PARTIALLY_PAID";
    await client.query(`UPDATE cashier_invoices SET status = $2, updated_at = NOW() WHERE id = $1`, [inv.id, status]);
    await client.query(
      `UPDATE order_bookings SET payment_status = $3, updated_at = NOW()
       WHERE tenant_id = $1 AND id = $2 AND payment_status <> 'WALLET_SETTLED'`,
      [tenantId, orderId, status]
    );
  }
};

const loadBill = async (tenantId: string, orderId: string, client: DbClient = db): Promise<OrderBill> => {
  const orderResult = await client.query(
    `SELECT o.*, p.name AS patient_name, p.phone AS patient_phone,
            rd.id AS rd_id, rd.doctor_code AS rd_code, rd.commission_percentage AS rd_commission
     FROM order_bookings o
     JOIN patients p ON p.id = o.patient_id
     LEFT JOIN referral_doctors rd ON rd.id = o.referral_doctor_id AND rd.tenant_id = o.tenant_id
     WHERE o.tenant_id = $1 AND o.id = $2 LIMIT 1`,
    [tenantId, orderId]
  );
  const o = orderResult.rows[0];
  if (!o) {
    throw new AppError("Order not found", HTTP_STATUS.NOT_FOUND, "ORDER_NOT_FOUND");
  }
  const itemsResult = await client.query(
    `SELECT * FROM order_items WHERE tenant_id = $1 AND order_id = $2 ORDER BY name ASC`,
    [tenantId, orderId]
  );
  const invResult = await client.query(
    `SELECT * FROM cashier_invoices WHERE tenant_id = $1 AND order_id = $2 LIMIT 1`,
    [tenantId, orderId]
  );
  let sampleLocked = false;
  try {
    const progressed = await client.query(
      `SELECT status FROM samples
       WHERE tenant_id = $1 AND order_id = $2 AND status <> 'PENDING_COLLECTION'
       LIMIT 1`,
      [tenantId, orderId]
    );
    sampleLocked = Boolean(progressed.rows[0]);
  } catch {
    sampleLocked = false;
  }
  const paidLocked =
    o.payment_status === "PAID" || o.payment_status === "WALLET_SETTLED";
  const canRemoveItems = !paidLocked && !sampleLocked;
  let removeItemsBlockedReason: string | null = null;
  if (paidLocked) {
    removeItemsBlockedReason = "This order is fully paid — tests cannot be removed.";
  } else if (sampleLocked) {
    removeItemsBlockedReason =
      "Sample collection has already started for this order. Payment can still be collected, but tests cannot be removed (phlebotomy/lab work is in progress). Ask a lab manager if a test must be cancelled.";
  }

  return {
    orderId: o.id,
    orderNumber: o.order_number,
    patientId: o.patient_id,
    patientName: o.patient_name,
    patientPhone: o.patient_phone,
    referredDoctor: o.referred_doctor ?? null,
    referralDoctorId: o.referral_doctor_id ?? o.rd_id ?? null,
    referralDoctorCode: o.rd_code ?? null,
    referralCommissionPercentage: Number(o.rd_commission ?? 0),
    collectionType: o.collection_type,
    franchiseeId: o.franchisee_id,
    orderStatus: String(o.status ?? ""),
    paymentStatus: o.payment_status ?? "UNPAID",
    subtotalMinor: Number(o.subtotal_minor),
    discountMinor: Number(o.discount_minor),
    taxMinor: Number(o.tax_minor),
    taxRatePercent: resolveTaxRatePercent(o.tax_rate_percent),
    netAmountMinor: Number(o.net_amount_minor),
    items: itemsResult.rows.map(mapLine),
    invoice: invResult.rows[0] ? mapInvoice(invResult.rows[0]) : null,
    canRemoveItems,
    removeItemsBlockedReason
  };
};

const expectedNetMinor = (bill: OrderBill): number => {
  const itemSum = bill.items.reduce((sum, item) => sum + item.priceMinor, 0);
  const taxable = Math.max(0, itemSum - bill.discountMinor);
  return taxable + Math.round((taxable * (bill.taxRatePercent || 0)) / 100);
};

/**
 * Repairs stored totals that drifted from the line items. Viewer-independent: the stored
 * (already approved) discount ratio is kept as-is and never re-capped to the viewer's role.
 */
const reconcileUnpaidBill = async (tenantId: string, bill: OrderBill): Promise<OrderBill> => {
  if (bill.paymentStatus === "PAID" || bill.paymentStatus === "WALLET_SETTLED") {
    return bill;
  }
  const itemSum = bill.items.reduce((sum, item) => sum + item.priceMinor, 0);
  const netMatches = expectedNetMinor({ ...bill, subtotalMinor: itemSum }) === bill.netAmountMinor;
  if (itemSum === bill.subtotalMinor && netMatches) {
    return bill;
  }
  await recalcOrderTotals(
    db,
    tenantId,
    bill.orderId,
    resolveTaxRatePercent(bill.taxRatePercent),
    "LAB_MANAGER",
    {
      kind: "retain",
      previousDiscountMinor: bill.discountMinor,
      previousSubtotalMinor: bill.subtotalMinor > 0 ? bill.subtotalMinor : itemSum
    },
    null
  );
  return loadBill(tenantId, bill.orderId);
};

const renderTaxInvoicePdf = async (
  tenantId: string,
  bill: OrderBill,
  invoice: CashierInvoice
): Promise<string> => {
  const branding = await tenantService.resolveTenantConfiguration(tenantId);
  return taxInvoicePdf.generate({
    invoice,
    orderNumber: bill.orderNumber,
    items: bill.items,
    labName: branding.brandingName?.trim() || "Laboratory",
    patientPhone: bill.patientPhone,
    branding: {
      primaryColor: branding.branding.primaryColor,
      secondaryColor: branding.branding.secondaryColor,
      labHeaderAddress: branding.branding.labHeaderAddress,
      nablRegNo: branding.branding.nablRegNo,
      logoUrl: branding.branding.logoUrl ?? branding.logoUrl
    }
  });
};

export const cashierService = {
  async listUnpaidOrders(tenantId: string): Promise<OrderBill[]> {
    ensurePg();
    await ensureBillingSchema();
    const result = await db.query(
      `SELECT o.id
       FROM order_bookings o
       WHERE o.tenant_id = $1
         AND COALESCE(o.payment_status, 'UNPAID') IN ('UNPAID', 'PARTIALLY_PAID')
         AND o.collection_type <> 'B2B_FRANCHISEE'
         AND o.status <> 'CANCELLED'
       ORDER BY o.created_at DESC
       LIMIT 50`,
      [tenantId]
    );
    const out: OrderBill[] = [];
    for (const row of result.rows) {
      const bill = await loadBill(tenantId, row.id);
      out.push(await reconcileUnpaidBill(tenantId, bill));
    }
    return out;
  },

  async getBill(tenantId: string, orderId: string): Promise<OrderBill> {
    ensurePg();
    await ensureBillingSchema();
    const bill = await loadBill(tenantId, orderId);
    return reconcileUnpaidBill(tenantId, bill);
  },

  async adjustItems(
    tenantId: string,
    userId: string,
    role: UserRole,
    input: AdjustOrderItemsInput,
    opts: BillingActorOptions = {}
  ): Promise<OrderBill> {
    ensurePg();
    await ensureBillingSchema();
    const canApprove = canApproveHighValue(role, opts.permissions);
    return db.transaction(async (client) => {
      const existing = await client.query(
        `SELECT * FROM order_bookings WHERE tenant_id = $1 AND id = $2 LIMIT 1 FOR UPDATE`,
        [tenantId, input.orderId]
      );
      if (!existing.rows[0]) {
        throw new AppError("Order not found", HTTP_STATUS.NOT_FOUND, "ORDER_NOT_FOUND");
      }
      if (existing.rows[0].status === "CANCELLED") {
        throw new AppError("Order is cancelled", HTTP_STATUS.CONFLICT, "ORDER_CANCELLED");
      }
      if (existing.rows[0].payment_status === "PAID" || existing.rows[0].payment_status === "WALLET_SETTLED") {
        throw new AppError("Cannot modify a fully paid order", HTTP_STATUS.CONFLICT, "ORDER_PAID");
      }
      const currentlyExempt = Number(existing.rows[0].tax_rate_percent) === 0;
      if (input.taxExempt === true && !currentlyExempt && !canApprove) {
        throw new AppError("Only a manager can mark a bill tax exempt", HTTP_STATUS.FORBIDDEN, "TAX_EXEMPT_NOT_AUTHORIZED");
      }

      if ((input.removeItemIds ?? []).length > 0) {
        try {
          const progressed = await client.query(
            `SELECT status FROM samples
             WHERE tenant_id = $1 AND order_id = $2
               AND status <> 'PENDING_COLLECTION'
             LIMIT 1`,
            [tenantId, input.orderId]
          );
          if (progressed.rows[0]) {
            if (!canApprove) {
              throw new AppError(
                "Cannot remove tests after sample collection has started. Payment is separate — you can still collect money, but phlebotomy/lab has already begun. Ask a lab manager to cancel a test if needed.",
                HTTP_STATUS.CONFLICT,
                "SAMPLE_IN_PROGRESS"
              );
            }
          }
        } catch (err) {
          if (err instanceof AppError) throw err;
        }
      }

      for (const id of input.removeItemIds ?? []) {
        const deleted = await client.query(
          `DELETE FROM order_items WHERE tenant_id = $1 AND order_id = $2 AND id = $3 RETURNING id`,
          [tenantId, input.orderId, id]
        );
        if (!deleted.rows[0]) {
          throw new AppError("Bill item not found", HTTP_STATUS.NOT_FOUND, "ORDER_ITEM_NOT_FOUND");
        }
      }

      const addedItems: Array<{ orderItemId: string; testId?: string | null; packageId?: string | null }> = [];
      for (const item of input.addItems ?? []) {
        const qty = item.quantity && item.quantity > 0 ? item.quantity : 1;
        if (item.itemType === "TEST") {
          if (!item.testId) throw new AppError("testId required", HTTP_STATUS.BAD_REQUEST, "TEST_ID_REQUIRED");
          const t = (
            await client.query(`SELECT id, name, price_minor, is_active FROM tests WHERE tenant_id = $1 AND id = $2`, [
              tenantId,
              item.testId
            ])
          ).rows[0];
          if (!t) throw new AppError("Test not found", HTTP_STATUS.NOT_FOUND, "TEST_NOT_FOUND");
          if (t.is_active === false) {
            throw new AppError(`Test "${t.name}" is inactive and cannot be billed.`, HTTP_STATUS.CONFLICT, "TEST_INACTIVE");
          }
          if (!(Number(t.price_minor) > 0)) {
            throw new AppError(`Test "${t.name}" has no price configured`, HTTP_STATUS.CONFLICT, "TEST_PRICE_NOT_SET");
          }
          const orderItemId = randomUUID();
          await client.query(
            `INSERT INTO order_items (id, tenant_id, order_id, item_type, test_id, package_id, name, price_minor, quantity)
             VALUES ($1,$2,$3,'TEST',$4,NULL,$5,$6,$7)`,
            [orderItemId, tenantId, input.orderId, t.id, t.name, Number(t.price_minor) * qty, qty]
          );
          addedItems.push({ orderItemId, testId: t.id });
        } else {
          if (!item.packageId) throw new AppError("packageId required", HTTP_STATUS.BAD_REQUEST, "PACKAGE_ID_REQUIRED");
          const p = (
            await client.query(`SELECT id, name, price_minor FROM test_packages WHERE tenant_id = $1 AND id = $2`, [
              tenantId,
              item.packageId
            ])
          ).rows[0];
          if (!p) throw new AppError("Package not found", HTTP_STATUS.NOT_FOUND, "PACKAGE_NOT_FOUND");
          if (!(Number(p.price_minor) > 0)) {
            throw new AppError(`Package "${p.name}" has no price configured`, HTTP_STATUS.CONFLICT, "PACKAGE_PRICE_NOT_SET");
          }
          const orderItemId = randomUUID();
          await client.query(
            `INSERT INTO order_items (id, tenant_id, order_id, item_type, test_id, package_id, name, price_minor, quantity)
             VALUES ($1,$2,$3,'PACKAGE',NULL,$4,$5,$6,$7)`,
            [orderItemId, tenantId, input.orderId, p.id, p.name, Number(p.price_minor) * qty, qty]
          );
          addedItems.push({ orderItemId, packageId: p.id });
        }
      }
      await attachTestsToOrderTubes(client, tenantId, input.orderId, addedItems);

      if (input.referredDoctor !== undefined || input.referralDoctorId !== undefined) {
        let referredName = input.referredDoctor;
        let referralId = input.referralDoctorId;

        if (input.referralDoctorId !== undefined) {
          if (input.referralDoctorId) {
            const { referralDoctorsService } = await import("../referral-doctors/referralDoctors.service.js");
            const doc = await referralDoctorsService.getById(tenantId, input.referralDoctorId);
            if (!doc) {
              throw new AppError("Referral doctor not found", HTTP_STATUS.NOT_FOUND, "REFERRAL_DOCTOR_NOT_FOUND");
            }
            referredName = doc.name;
            referralId = doc.id;
          } else {
            referralId = null;
          }
        }

        await client.query(
          `UPDATE order_bookings SET referred_doctor = $3, referral_doctor_id = $4, updated_at = NOW()
           WHERE tenant_id = $1 AND id = $2`,
          [tenantId, input.orderId, referredName ?? null, referralId ?? null]
        );
      }

      const taxRate = await resolveOrderTaxRate(tenantId, existing.rows[0].tax_rate_percent, input.taxExempt);
      const previousSubtotal = Number(existing.rows[0].subtotal_minor);
      const previousDiscount = Number(existing.rows[0].discount_minor);

      let mode: DiscountMode;
      if (input.discountMinor !== undefined) {
        const items = await client.query(
          `SELECT COALESCE(SUM(price_minor), 0)::bigint AS subtotal FROM order_items WHERE tenant_id = $1 AND order_id = $2`,
          [tenantId, input.orderId]
        );
        const newSubtotal = Number(items.rows[0]?.subtotal ?? 0);
        // Re-sending a discount that is no larger (absolute and %) than the one already on the order
        // keeps a previously approved discount intact without re-checking the caller's role limit.
        const previousPct = previousSubtotal > 0 ? previousDiscount / previousSubtotal : 0;
        const newPct = newSubtotal > 0 ? input.discountMinor / newSubtotal : 0;
        const withinApproved = input.discountMinor <= previousDiscount && newPct <= previousPct + 0.00001;
        mode = {
          kind: "explicit",
          discountMinor: input.discountMinor,
          enforceRoleCap: !opts.discountApproved && !withinApproved && !canApprove
        };
      } else {
        mode = { kind: "retain", previousDiscountMinor: previousDiscount, previousSubtotalMinor: previousSubtotal };
      }

      await recalcOrderTotals(client, tenantId, input.orderId, taxRate, role, mode, {
        userId,
        canRefund: canApprove
      });
      return loadBill(tenantId, input.orderId, client);
    });
  },

  async createTaxInvoice(
    tenantId: string,
    userId: string,
    role: UserRole,
    orderId: string,
    opts?: { patientGstin?: string | null; interstate?: boolean }
  ): Promise<{ bill: OrderBill; invoice: CashierInvoice }> {
    ensurePg();
    await ensureBillingSchema();
    const bill = await loadBill(tenantId, orderId);
    if (bill.orderStatus === "CANCELLED") {
      throw new AppError("Order is cancelled", HTTP_STATUS.CONFLICT, "ORDER_CANCELLED");
    }
    if (bill.items.length === 0) {
      throw new AppError("Order has no items", HTTP_STATUS.BAD_REQUEST, "NO_ITEMS");
    }

    const existing = (
      await db.query(`SELECT * FROM cashier_invoices WHERE tenant_id = $1 AND order_id = $2 LIMIT 1`, [
        tenantId,
        orderId
      ])
    ).rows[0];
    if (existing) {
      // Keep open invoices aligned with the latest order totals (tax/discount/item edits).
      if (["UNPAID", "PARTIALLY_PAID", "PENDING_APPROVAL"].includes(String(existing.status))) {
        const taxRate = resolveTaxRatePercent(bill.taxRatePercent);
        const taxable = Math.max(0, bill.subtotalMinor - bill.discountMinor);
        const taxTotal = Math.round((taxable * taxRate) / 100);
        const half = Math.floor(taxTotal / 2);
        const interstate = Boolean(opts?.interstate) || Number(existing.igst_minor) > 0;
        const net = taxable + taxTotal;
        const netPaid = Number(existing.paid_amount_minor) - Number(existing.refunded_amount_minor ?? 0);
        const due = Math.max(0, net - netPaid);
        const discountPercent =
          bill.subtotalMinor > 0 ? Math.round((bill.discountMinor / bill.subtotalMinor) * 10000) / 100 : 0;
        await db.query(
          `UPDATE cashier_invoices
           SET subtotal_minor = $3,
               discount_minor = $4,
               discount_percent = $5,
               taxable_minor = $6,
               cgst_minor = $7,
               sgst_minor = $8,
               igst_minor = $9,
               tax_rate_percent = $10,
               net_amount_minor = $11,
               due_amount_minor = $12,
               updated_at = NOW()
           WHERE id = $1 AND tenant_id = $2`,
          [
            existing.id,
            tenantId,
            bill.subtotalMinor,
            bill.discountMinor,
            discountPercent,
            taxable,
            interstate ? 0 : half,
            interstate ? 0 : taxTotal - half,
            interstate ? taxTotal : 0,
            taxRate,
            net,
            due
          ]
        );
        const refreshed = (
          await db.query(`SELECT * FROM cashier_invoices WHERE id = $1`, [existing.id])
        ).rows[0];
        return { bill: { ...bill, invoice: mapInvoice(refreshed) }, invoice: mapInvoice(refreshed) };
      }
      return { bill: { ...bill, invoice: mapInvoice(existing) }, invoice: mapInvoice(existing) };
    }

    const taxRate = resolveTaxRatePercent(bill.taxRatePercent);
    const taxable = Math.max(0, bill.subtotalMinor - bill.discountMinor);
    const taxTotal = Math.round((taxable * taxRate) / 100);
    const half = Math.floor(taxTotal / 2);
    const interstate = Boolean(opts?.interstate);
    const cgst = interstate ? 0 : half;
    const sgst = interstate ? 0 : taxTotal - half;
    const igst = interstate ? taxTotal : 0;
    const discountPercent =
      bill.subtotalMinor > 0 ? Math.round((bill.discountMinor / bill.subtotalMinor) * 10000) / 100 : 0;
    const id = randomUUID();
    const net = taxable + taxTotal;
    const labGstin = await resolveTenantLabGstin(tenantId);

    for (let attempt = 1; ; attempt += 1) {
      const invoiceNumber = await nextDailyNumber(tenantId, "INV");
      try {
        const inserted = await db.query(
          `INSERT INTO cashier_invoices (
             id, tenant_id, order_id, invoice_number, patient_id, patient_name, patient_gstin,
             subtotal_minor, discount_minor, discount_percent, taxable_minor,
             cgst_minor, sgst_minor, igst_minor, tax_rate_percent, net_amount_minor,
             paid_amount_minor, due_amount_minor, status, discount_authorized_by, discount_authorizer_role,
             created_by_user_id, lab_gstin
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,0,$16,'UNPAID',$17,$18,$19,$20)
           ON CONFLICT (tenant_id, order_id) DO NOTHING
           RETURNING id`,
          [
            id,
            tenantId,
            orderId,
            invoiceNumber,
            bill.patientId,
            bill.patientName,
            opts?.patientGstin ?? null,
            bill.subtotalMinor,
            bill.discountMinor,
            discountPercent,
            taxable,
            cgst,
            sgst,
            igst,
            taxRate,
            net,
            userId,
            role,
            userId,
            labGstin
          ]
        );
        if (!inserted.rows[0]) {
          // A concurrent request created this order's invoice first; return that one.
          return this.createTaxInvoice(tenantId, userId, role, orderId, opts);
        }
        break;
      } catch (err) {
        if (!isUniqueViolation(err) || attempt >= 5) throw err;
      }
    }

    await db.query(`UPDATE order_bookings SET invoice_id = $3, updated_at = NOW() WHERE tenant_id = $1 AND id = $2`, [
      tenantId,
      orderId,
      id
    ]);

    let invoice = mapInvoice(
      (await db.query(`SELECT * FROM cashier_invoices WHERE id = $1`, [id])).rows[0]
    );
    const freshBill = await loadBill(tenantId, orderId);
    const filePath = await renderTaxInvoicePdf(tenantId, freshBill, invoice);
    await db.query(`UPDATE cashier_invoices SET file_path = $2, updated_at = NOW() WHERE id = $1`, [id, filePath]);
    invoice = { ...invoice, filePath };

    return { bill: freshBill, invoice };
  },

  /**
   * Records a counter payment. Runs in one transaction with the invoice row locked, adds the amount in
   * SQL (no read-modify-write), and honours an optional Idempotency-Key so client retries never double-charge.
   */
  async collectPayment(
    tenantId: string,
    userId: string,
    role: UserRole,
    input: CollectPaymentInput,
    opts: { idempotencyKey?: string | null } = {}
  ): Promise<{ bill: OrderBill; payment: CashierPayment; invoice: CashierInvoice; replayed?: boolean }> {
    ensurePg();
    await ensureBillingSchema();
    if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
      throw new AppError("amountMinor must be a positive integer", HTTP_STATUS.BAD_REQUEST, "AMOUNT_REQUIRED");
    }
    if (input.method === "TPA" && !input.tpaInsurer?.trim()) {
      throw new AppError("TPA insurer required", HTTP_STATUS.BAD_REQUEST, "TPA_INSURER_REQUIRED");
    }
    const idempotencyKey = opts.idempotencyKey?.trim() || null;

    const replay = async (): Promise<{
      bill: OrderBill;
      payment: CashierPayment;
      invoice: CashierInvoice;
      replayed: true;
    } | null> => {
      if (!idempotencyKey) return null;
      const prior = (
        await db.query(`SELECT * FROM cashier_payments WHERE tenant_id = $1 AND idempotency_key = $2 LIMIT 1`, [
          tenantId,
          idempotencyKey
        ])
      ).rows[0];
      if (!prior) return null;
      if (prior.order_id !== input.orderId) {
        throw new AppError("Idempotency-Key was already used for another order", HTTP_STATUS.CONFLICT, "IDEMPOTENCY_KEY_REUSED");
      }
      const invoice = mapInvoice((await db.query(`SELECT * FROM cashier_invoices WHERE id = $1`, [prior.invoice_id])).rows[0]);
      return { bill: await loadBill(tenantId, input.orderId), payment: mapPayment(prior), invoice, replayed: true };
    };

    const replayed = await replay();
    if (replayed) return replayed;

    const hasInvoice = (
      await db.query(`SELECT id FROM cashier_invoices WHERE tenant_id = $1 AND order_id = $2 LIMIT 1`, [
        tenantId,
        input.orderId
      ])
    ).rows[0];
    if (!hasInvoice) {
      await this.createTaxInvoice(tenantId, userId, role, input.orderId);
    }

    let settled: { paymentId: string; invoiceId: string };
    try {
      settled = await db.transaction(async (client) => {
        const order = (
          await client.query(
            `SELECT status, payment_status, collection_type FROM order_bookings WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
            [tenantId, input.orderId]
          )
        ).rows[0];
        if (!order) throw new AppError("Order not found", HTTP_STATUS.NOT_FOUND, "ORDER_NOT_FOUND");
        if (order.status === "CANCELLED") {
          throw new AppError("Order is cancelled", HTTP_STATUS.CONFLICT, "ORDER_CANCELLED");
        }
        if (order.payment_status === "WALLET_SETTLED" || order.collection_type === "B2B_FRANCHISEE") {
          throw new AppError(
            "B2B orders are settled from the franchisee wallet and cannot take counter payments",
            HTTP_STATUS.CONFLICT,
            "WALLET_SETTLED"
          );
        }

        const inv = (
          await client.query(`SELECT * FROM cashier_invoices WHERE tenant_id = $1 AND order_id = $2 FOR UPDATE`, [
            tenantId,
            input.orderId
          ])
        ).rows[0];
        if (!inv) throw new AppError("Invoice not found", HTTP_STATUS.NOT_FOUND, "INVOICE_NOT_FOUND");

        if (idempotencyKey) {
          const dup = (
            await client.query(`SELECT id FROM cashier_payments WHERE tenant_id = $1 AND idempotency_key = $2`, [
              tenantId,
              idempotencyKey
            ])
          ).rows[0];
          if (dup) return { paymentId: String(dup.id), invoiceId: String(inv.id) };
        }

        if (inv.status === "CANCELLED") {
          throw new AppError("Invoice is cancelled", HTTP_STATUS.CONFLICT, "INVOICE_CANCELLED");
        }
        if (inv.status === "PENDING_APPROVAL" || inv.discount_status === "PENDING_APPROVAL") {
          throw new AppError(
            "Discount pending Lab Manager approval — payment blocked",
            HTTP_STATUS.CONFLICT,
            "DISCOUNT_PENDING_APPROVAL"
          );
        }

        const netPaid = Number(inv.paid_amount_minor) - Number(inv.refunded_amount_minor ?? 0);
        const due = Number(inv.net_amount_minor) - netPaid;
        if (due <= 0 || inv.status === "PAID") {
          throw new AppError("Invoice is already fully paid", HTTP_STATUS.CONFLICT, "ALREADY_PAID");
        }
        // Allow 1-paise rounding drift; never accept a real overpay.
        let amountMinor = input.amountMinor;
        if (amountMinor > due) {
          if (amountMinor <= due + 1) {
            amountMinor = due;
          } else {
            throw new AppError("Payment exceeds due amount", HTTP_STATUS.BAD_REQUEST, "OVERPAY");
          }
        }

        const paymentId = randomUUID();
        await client.query(
          `INSERT INTO cashier_payments
           (id, tenant_id, invoice_id, order_id, amount_minor, method, tpa_insurer, tpa_claim_id, transaction_reference,
            status, collected_by_user_id, idempotency_key)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'SUCCESS',$10,$11)`,
          [
            paymentId,
            tenantId,
            inv.id,
            input.orderId,
            amountMinor,
            input.method,
            input.tpaInsurer ?? null,
            input.tpaClaimId ?? null,
            input.transactionReference ?? null,
            userId,
            idempotencyKey
          ]
        );

        const updated = (
          await client.query(
            `UPDATE cashier_invoices
             SET paid_amount_minor = paid_amount_minor + $2,
                 due_amount_minor = GREATEST(0, net_amount_minor - (paid_amount_minor + $2 - refunded_amount_minor)),
                 status = CASE
                   WHEN net_amount_minor - (paid_amount_minor + $2 - refunded_amount_minor) <= 0 THEN 'PAID'
                   ELSE 'PARTIALLY_PAID'
                 END,
                 updated_at = NOW()
             WHERE id = $1
             RETURNING status`,
            [inv.id, amountMinor]
          )
        ).rows[0];
        const status = String(updated?.status ?? "PARTIALLY_PAID");
        await client.query(
          `UPDATE order_bookings SET payment_status = $3, updated_at = NOW() WHERE tenant_id = $1 AND id = $2`,
          [tenantId, input.orderId, status]
        );
        if (status === "PAID") {
          await client.query(
            `UPDATE queue_tokens SET payment_status = 'PAID' WHERE tenant_id = $1 AND order_id = $2`,
            [tenantId, input.orderId]
          );
        }
        return { paymentId, invoiceId: String(inv.id) };
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        const raced = await replay();
        if (raced) return raced;
      }
      throw err;
    }

    const payment = mapPayment(
      (await db.query(`SELECT * FROM cashier_payments WHERE id = $1`, [settled.paymentId])).rows[0]
    );
    const invoice = mapInvoice(
      (await db.query(`SELECT * FROM cashier_invoices WHERE id = $1`, [settled.invoiceId])).rows[0]
    );
    const paidBill = await loadBill(tenantId, input.orderId);
    const filePath = await renderTaxInvoicePdf(tenantId, paidBill, invoice);
    await db.query(`UPDATE cashier_invoices SET file_path = $2, updated_at = NOW() WHERE id = $1`, [
      settled.invoiceId,
      filePath
    ]);
    return { bill: paidBill, payment, invoice: { ...invoice, filePath } };
  },

  async listPayments(tenantId: string, orderId: string): Promise<CashierPayment[]> {
    ensurePg();
    const result = await db.query(
      `SELECT * FROM cashier_payments WHERE tenant_id = $1 AND order_id = $2 ORDER BY created_at DESC`,
      [tenantId, orderId]
    );
    return result.rows.map(mapPayment);
  },

  async listInvoices(
    tenantId: string,
    opts?: { q?: string; status?: string; limit?: number }
  ): Promise<InvoiceListItem[]> {
    ensurePg();
    const q = opts?.q?.trim() ?? "";
    const status = opts?.status?.trim().toUpperCase() ?? "";
    const limit = Math.min(Math.max(opts?.limit ?? 50, 1), 100);
    const params: unknown[] = [tenantId];
    const filters: string[] = ["ci.tenant_id = $1"];

    if (status) {
      params.push(status);
      filters.push(`ci.status = $${params.length}`);
    }
    if (q) {
      params.push(`%${q.toLowerCase()}%`);
      filters.push(
        `(LOWER(ci.patient_name) LIKE $${params.length}
          OR LOWER(ci.invoice_number) LIKE $${params.length}
          OR LOWER(o.order_number) LIKE $${params.length}
          OR COALESCE(LOWER(p.phone), '') LIKE $${params.length})`
      );
    }
    params.push(limit);

    const result = await db.query(
      `SELECT ci.id AS invoice_id, ci.invoice_number, ci.order_id, o.order_number,
              ci.patient_id, ci.patient_name, p.phone AS patient_phone,
              ci.status, COALESCE(o.payment_status, ci.status) AS payment_status,
              ci.subtotal_minor, ci.discount_minor, ci.tax_rate_percent,
              ci.net_amount_minor, ci.paid_amount_minor, ci.due_amount_minor, ci.created_at,
              COALESCE(ci.refunded_amount_minor, 0) AS refunded_amount_minor, o.status AS order_status,
              (SELECT COUNT(*)::int FROM cashier_refunds cr
                WHERE cr.tenant_id = ci.tenant_id AND cr.invoice_id = ci.id AND cr.status = 'PENDING') AS pending_refunds
       FROM cashier_invoices ci
       JOIN order_bookings o ON o.id = ci.order_id AND o.tenant_id = ci.tenant_id
       LEFT JOIN patients p ON p.id = ci.patient_id
       WHERE ${filters.join(" AND ")}
       ORDER BY ci.created_at DESC
       LIMIT $${params.length}`,
      params
    );

    return result.rows.map((r: Record<string, unknown>) => ({
      invoiceId: String(r.invoice_id),
      invoiceNumber: String(r.invoice_number),
      orderId: String(r.order_id),
      orderNumber: String(r.order_number),
      patientId: String(r.patient_id),
      patientName: String(r.patient_name),
      patientPhone: (r.patient_phone as string | null) ?? null,
      status: String(r.status),
      paymentStatus: String(r.payment_status),
      subtotalMinor: Number(r.subtotal_minor),
      discountMinor: Number(r.discount_minor),
      taxRatePercent: Number(r.tax_rate_percent),
      netAmountMinor: Number(r.net_amount_minor),
      paidAmountMinor: Number(r.paid_amount_minor),
      dueAmountMinor: Number(r.due_amount_minor),
      refundedAmountMinor: Number(r.refunded_amount_minor ?? 0),
      orderStatus: String(r.order_status),
      pendingRefunds: Number(r.pending_refunds ?? 0),
      createdAt: new Date(String(r.created_at)).toISOString()
    }));
  },

  async getInvoicePdfPath(tenantId: string, orderId: string): Promise<{ filePath: string; fileName: string }> {
    ensurePg();
    const bill = await loadBill(tenantId, orderId);
    if (!bill.invoice) {
      throw new AppError("Tax invoice PDF not found — generate invoice first", HTTP_STATUS.NOT_FOUND, "INVOICE_PDF_MISSING");
    }
    const filePath = await renderTaxInvoicePdf(tenantId, bill, bill.invoice);
    await db.query(`UPDATE cashier_invoices SET file_path = $2, updated_at = NOW() WHERE id = $1`, [
      bill.invoice.id,
      filePath
    ]);
    return { filePath, fileName: `${bill.invoice.invoiceNumber}.pdf` };
  }
};
