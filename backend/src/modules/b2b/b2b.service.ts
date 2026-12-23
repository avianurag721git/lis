import { createHmac, randomUUID, timingSafeEqual } from "crypto";
import Stripe from "stripe";
import { db, DbClient } from "../../database/postgres";
import { env } from "../../config/env";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { logger } from "../../common/logger/logger";
import { ensureBillingSchema } from "../billing/billingSchema";

const HTTP_BAD_GATEWAY = 502;
const HTTP_SERVICE_UNAVAILABLE = 503;

const readPercentEnv = (name: string, fallback: number): number => {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 && n <= 100 ? n : fallback;
};

/** Gateway + pricing configuration (read at call time so secrets can be rotated without code changes). */
const b2bConfig = () => ({
  razorpayKeyId: process.env.RAZORPAY_KEY_ID?.trim() ?? "",
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET?.trim() ?? "",
  razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET?.trim() ?? "",
  stripeWalletWebhookSecret: process.env.B2B_STRIPE_WEBHOOK_SECRET?.trim() || env.stripeWebhookSecret,
  /** Wholesale price as % of retail when neither a franchisee rate nor tests.b2b_price_minor is set. */
  defaultWholesalePercent: readPercentEnv("B2B_DEFAULT_WHOLESALE_PERCENT", 70),
  /** Rate-card floor as % of retail; prices below it are rejected as below cost. */
  minPricePercentOfRetail: readPercentEnv("B2B_MIN_PRICE_PERCENT_OF_RETAIL", 30)
});

const wholesaleFallback = (retailMinor: number): number =>
  Math.round((retailMinor * b2bConfig().defaultWholesalePercent) / 100);

const razorpayRequest = async <T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> => {
  const { razorpayKeyId, razorpayKeySecret } = b2bConfig();
  if (!razorpayKeyId || !razorpayKeySecret) {
    throw new AppError("Razorpay is not configured", HTTP_SERVICE_UNAVAILABLE, "RAZORPAY_NOT_CONFIGURED");
  }
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Basic ${Buffer.from(`${razorpayKeyId}:${razorpayKeySecret}`).toString("base64")}`,
      "Content-Type": "application/json"
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15_000)
  });
  if (!res.ok) {
    logger.error({ status: res.status, path }, "Razorpay API request failed");
    throw new AppError("Payment gateway request failed", HTTP_BAD_GATEWAY, "GATEWAY_ERROR");
  }
  return (await res.json()) as T;
};

/** Constant-time check of Razorpay's X-Razorpay-Signature (hex HMAC-SHA256 of the raw body). */
export const verifyRazorpaySignature = (rawBody: Buffer, signature: string, secret: string): boolean => {
  if (!secret || !signature) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(rawBody).digest("hex"), "utf8");
  const given = Buffer.from(signature.trim(), "utf8");
  return expected.length === given.length && timingSafeEqual(expected, given);
};

type RechargeRow = {
  id: string;
  tenant_id: string;
  franchisee_id: string;
  gateway: "STRIPE" | "RAZORPAY" | "DEV";
  provider_order_id: string;
  amount_minor: string | number;
  currency: string;
  status: "CREATED" | "PAID" | "FAILED";
};

export type B2BFranchisee = {
  id: string;
  code: string;
  name: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  walletBalanceMinor: number;
  creditLimitMinor: number;
  isActive: boolean;
};

export type B2BWalletTx = {
  id: string;
  type: string;
  amountMinor: number;
  balanceAfterMinor: number;
  orderId: string | null;
  gateway: string | null;
  gatewayRef: string | null;
  note: string | null;
  createdAt: string;
};

export type B2BPriceRow = {
  testId?: string;
  packageId?: string;
  name: string;
  retailPriceMinor: number;
  wholesalePriceMinor: number;
};

const ensurePg = (): void => {
  if (!env.databaseUrl) {
    throw new AppError("Database not configured", HTTP_STATUS.INTERNAL_SERVER_ERROR, "DB_NOT_CONFIGURED");
  }
};

const mapFranchisee = (r: any): B2BFranchisee => ({
  id: r.id,
  code: r.code,
  name: r.name,
  contactName: r.contact_name,
  phone: r.phone,
  email: r.email,
  address: r.address,
  walletBalanceMinor: Number(r.wallet_balance_minor),
  creditLimitMinor: Number(r.credit_limit_minor),
  isActive: Boolean(r.is_active)
});

let stripeClient: Stripe | null = null;
const getStripe = (): Stripe => {
  if (!env.stripeSecretKey) {
    throw new AppError("Stripe is not configured for wallet recharge", HTTP_STATUS.INTERNAL_SERVER_ERROR, "STRIPE_MISSING");
  }
  stripeClient ??= new Stripe(env.stripeSecretKey, { apiVersion: "2026-10-28.endive" });
  return stripeClient;
};

const MIN_RECHARGE_MINOR = 10_000;
const MAX_RECHARGE_MINOR = 100_000_000;

const insertRecharge = async (
  tenantId: string,
  franchiseeId: string,
  gateway: "STRIPE" | "RAZORPAY",
  providerOrderId: string,
  amountMinor: number,
  userId: string
): Promise<void> => {
  await db.query(
    `INSERT INTO b2b_wallet_recharges
     (id, tenant_id, franchisee_id, gateway, provider_order_id, amount_minor, status, created_by_user_id)
     VALUES ($1,$2,$3,$4,$5,$6,'CREATED',$7)`,
    [randomUUID(), tenantId, franchiseeId, gateway, providerOrderId, amountMinor, userId]
  );
};

/** Credit the wallet inside the caller's transaction; a repeated gateway reference is a no-op. */
const creditWallet = async (
  client: DbClient,
  tenantId: string,
  franchiseeId: string,
  amountMinor: number,
  gateway: string,
  gatewayRef: string,
  userId: string,
  note: string
): Promise<B2BFranchisee> => {
  const locked = await client.query(
    `SELECT wallet_balance_minor FROM b2b_franchisees WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
    [tenantId, franchiseeId]
  );
  if (!locked.rows[0]) throw new AppError("Franchisee not found", HTTP_STATUS.NOT_FOUND, "FRANCHISEE_NOT_FOUND");

  const dup = await client.query(
    `SELECT id FROM b2b_wallet_transactions WHERE tenant_id = $1 AND gateway_ref = $2 LIMIT 1`,
    [tenantId, gatewayRef]
  );
  if (!dup.rows[0]) {
    const next = Number(locked.rows[0].wallet_balance_minor) + amountMinor;
    await client.query(
      `UPDATE b2b_franchisees SET wallet_balance_minor = $3, updated_at = NOW() WHERE tenant_id = $1 AND id = $2`,
      [tenantId, franchiseeId, next]
    );
    await client.query(
      `INSERT INTO b2b_wallet_transactions
       (id, tenant_id, franchisee_id, type, amount_minor, balance_after_minor, gateway, gateway_ref, note, created_by_user_id)
       VALUES ($1,$2,$3,'CREDIT',$4,$5,$6,$7,$8,$9)`,
      [randomUUID(), tenantId, franchiseeId, amountMinor, next, gateway, gatewayRef, note, userId]
    );
  }
  return mapFranchisee(
    (await client.query(`SELECT * FROM b2b_franchisees WHERE tenant_id = $1 AND id = $2`, [tenantId, franchiseeId])).rows[0]
  );
};

export const b2bService = {
  async listFranchisees(tenantId: string, onlyFranchiseeId?: string): Promise<B2BFranchisee[]> {
    ensurePg();
    const result = onlyFranchiseeId
      ? await db.query(`SELECT * FROM b2b_franchisees WHERE tenant_id = $1 AND id = $2`, [tenantId, onlyFranchiseeId])
      : await db.query(`SELECT * FROM b2b_franchisees WHERE tenant_id = $1 ORDER BY name ASC`, [tenantId]);
    return result.rows.map(mapFranchisee);
  },

  async getFranchisee(tenantId: string, id: string): Promise<B2BFranchisee> {
    ensurePg();
    const row = (
      await db.query(`SELECT * FROM b2b_franchisees WHERE tenant_id = $1 AND id = $2 LIMIT 1`, [tenantId, id])
    ).rows[0];
    if (!row) throw new AppError("Franchisee not found", HTTP_STATUS.NOT_FOUND, "FRANCHISEE_NOT_FOUND");
    return mapFranchisee(row);
  },

  async getLinkedFranchiseeId(tenantId: string, userId: string): Promise<string | null> {
    ensurePg();
    await ensureBillingSchema();
    const row = (
      await db.query(
        `SELECT fu.franchisee_id
         FROM b2b_franchisee_users fu
         JOIN b2b_franchisees f ON f.id = fu.franchisee_id AND f.tenant_id = fu.tenant_id
         WHERE fu.tenant_id = $1 AND fu.user_id = $2
         LIMIT 1`,
        [tenantId, userId]
      )
    ).rows[0];
    return row ? String(row.franchisee_id) : null;
  },

  async linkUser(tenantId: string, franchiseeId: string, userId: string, actorUserId: string): Promise<void> {
    ensurePg();
    await ensureBillingSchema();
    await this.getFranchisee(tenantId, franchiseeId);
    await db.query(
      `INSERT INTO b2b_franchisee_users (tenant_id, user_id, franchisee_id, created_by_user_id)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (tenant_id, user_id) DO UPDATE SET franchisee_id = EXCLUDED.franchisee_id,
         created_by_user_id = EXCLUDED.created_by_user_id, created_at = NOW()`,
      [tenantId, userId, franchiseeId, actorUserId]
    );
  },

  async unlinkUser(tenantId: string, franchiseeId: string, userId: string): Promise<void> {
    ensurePg();
    await ensureBillingSchema();
    await db.query(`DELETE FROM b2b_franchisee_users WHERE tenant_id = $1 AND franchisee_id = $2 AND user_id = $3`, [
      tenantId,
      franchiseeId,
      userId
    ]);
  },

  async upsertFranchisee(
    tenantId: string,
    input: {
      id?: string;
      code: string;
      name: string;
      contactName?: string | null;
      phone?: string | null;
      email?: string | null;
      address?: string | null;
      creditLimitMinor?: number;
      isActive?: boolean;
    }
  ): Promise<B2BFranchisee> {
    ensurePg();
    const id = input.id ?? randomUUID();
    await db.query(
      `INSERT INTO b2b_franchisees
       (id, tenant_id, code, name, contact_name, phone, email, address, credit_limit_minor, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,COALESCE($10, TRUE))
       ON CONFLICT (tenant_id, code) DO UPDATE SET
         name = EXCLUDED.name,
         contact_name = EXCLUDED.contact_name,
         phone = EXCLUDED.phone,
         email = EXCLUDED.email,
         address = EXCLUDED.address,
         credit_limit_minor = EXCLUDED.credit_limit_minor,
         is_active = EXCLUDED.is_active,
         updated_at = NOW()`,
      [
        id,
        tenantId,
        input.code.trim().toUpperCase(),
        input.name.trim(),
        input.contactName ?? null,
        input.phone ?? null,
        input.email ?? null,
        input.address ?? null,
        input.creditLimitMinor ?? 0,
        input.isActive ?? true
      ]
    );
    const row = (
      await db.query(`SELECT * FROM b2b_franchisees WHERE tenant_id = $1 AND code = $2`, [
        tenantId,
        input.code.trim().toUpperCase()
      ])
    ).rows[0];
    return mapFranchisee(row);
  },

  async getRateCard(tenantId: string, franchiseeId: string): Promise<{ tests: B2BPriceRow[]; packages: B2BPriceRow[] }> {
    ensurePg();
    await this.getFranchisee(tenantId, franchiseeId);
    const pct = b2bConfig().defaultWholesalePercent;
    const tests = await db.query(
      `SELECT t.id, t.name, t.price_minor AS retail,
              COALESCE(bp.price_minor, NULLIF(t.b2b_price_minor, 0), ROUND(t.price_minor * $3::numeric / 100)) AS wholesale
       FROM tests t
       LEFT JOIN b2b_prices bp ON bp.test_id = t.id AND bp.franchisee_id = $2 AND bp.tenant_id = t.tenant_id
       WHERE t.tenant_id = $1 AND t.is_active
       ORDER BY t.name`,
      [tenantId, franchiseeId, pct]
    );
    const packages = await db.query(
      `SELECT p.id, p.name, p.price_minor AS retail,
              COALESCE(bp.price_minor, ROUND(p.price_minor * $3::numeric / 100)) AS wholesale
       FROM test_packages p
       LEFT JOIN b2b_package_prices bp ON bp.package_id = p.id AND bp.franchisee_id = $2 AND bp.tenant_id = p.tenant_id
       WHERE p.tenant_id = $1
       ORDER BY p.name`,
      [tenantId, franchiseeId, pct]
    );
    return {
      tests: tests.rows.map((r: any) => ({
        testId: r.id,
        name: r.name,
        retailPriceMinor: Number(r.retail),
        wholesalePriceMinor: Number(r.wholesale)
      })),
      packages: packages.rows.map((r: any) => ({
        packageId: r.id,
        name: r.name,
        retailPriceMinor: Number(r.retail),
        wholesalePriceMinor: Number(r.wholesale)
      }))
    };
  },

  async setPrices(
    tenantId: string,
    franchiseeId: string,
    input: {
      tests?: Array<{ testId: string; priceMinor: number }>;
      packages?: Array<{ packageId: string; priceMinor: number }>;
    }
  ): Promise<{ tests: B2BPriceRow[]; packages: B2BPriceRow[] }> {
    ensurePg();
    await this.getFranchisee(tenantId, franchiseeId);
    const floorPct = b2bConfig().minPricePercentOfRetail;
    const assertPrice = (label: string, priceMinor: number, retailMinor: number): void => {
      if (!Number.isInteger(priceMinor) || priceMinor <= 0) {
        throw new AppError(`Wholesale price for ${label} must be greater than zero`, HTTP_STATUS.BAD_REQUEST, "INVALID_B2B_PRICE");
      }
      const floorMinor = Math.ceil((retailMinor * floorPct) / 100);
      if (priceMinor < floorMinor) {
        throw new AppError(
          `Wholesale price for ${label} is below the ${floorPct}% cost floor (min ₹${(floorMinor / 100).toFixed(2)})`,
          HTTP_STATUS.BAD_REQUEST,
          "B2B_PRICE_BELOW_FLOOR"
        );
      }
    };

    await db.transaction(async (client) => {
      for (const t of input.tests ?? []) {
        const test = (
          await client.query(`SELECT name, price_minor FROM tests WHERE tenant_id = $1 AND id = $2`, [tenantId, t.testId])
        ).rows[0];
        if (!test) throw new AppError("Test not found", HTTP_STATUS.NOT_FOUND, "TEST_NOT_FOUND");
        assertPrice(String(test.name), t.priceMinor, Number(test.price_minor));
        await client.query(
          `INSERT INTO b2b_prices (id, tenant_id, franchisee_id, test_id, price_minor)
           VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (tenant_id, franchisee_id, test_id) DO UPDATE SET price_minor = EXCLUDED.price_minor, updated_at = NOW()`,
          [randomUUID(), tenantId, franchiseeId, t.testId, t.priceMinor]
        );
      }
      for (const p of input.packages ?? []) {
        const pkg = (
          await client.query(`SELECT name, price_minor FROM test_packages WHERE tenant_id = $1 AND id = $2`, [
            tenantId,
            p.packageId
          ])
        ).rows[0];
        if (!pkg) throw new AppError("Package not found", HTTP_STATUS.NOT_FOUND, "PACKAGE_NOT_FOUND");
        assertPrice(String(pkg.name), p.priceMinor, Number(pkg.price_minor));
        await client.query(
          `INSERT INTO b2b_package_prices (id, tenant_id, franchisee_id, package_id, price_minor)
           VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (tenant_id, franchisee_id, package_id) DO UPDATE SET price_minor = EXCLUDED.price_minor, updated_at = NOW()`,
          [randomUUID(), tenantId, franchiseeId, p.packageId, p.priceMinor]
        );
      }
    });
    return this.getRateCard(tenantId, franchiseeId);
  },

  async listWalletTx(
    tenantId: string,
    franchiseeId: string,
    opts?: { from?: string; to?: string; limit?: number }
  ): Promise<B2BWalletTx[]> {
    ensurePg();
    const limit = Math.min(Math.max(opts?.limit ?? 500, 1), 5000);
    const params: unknown[] = [tenantId, franchiseeId];
    let where = `tenant_id = $1 AND franchisee_id = $2`;
    if (opts?.from) {
      params.push(opts.from);
      where += ` AND created_at >= $${params.length}::timestamptz`;
    }
    if (opts?.to) {
      params.push(opts.to);
      where += ` AND created_at <= $${params.length}::timestamptz`;
    }
    params.push(limit);
    const result = await db.query(
      `SELECT * FROM b2b_wallet_transactions
       WHERE ${where}
       ORDER BY created_at DESC
       LIMIT $${params.length}`,
      params
    );
    return result.rows.map((r: any) => ({
      id: r.id,
      type: r.type,
      amountMinor: Number(r.amount_minor),
      balanceAfterMinor: Number(r.balance_after_minor),
      orderId: r.order_id,
      gateway: r.gateway,
      gatewayRef: r.gateway_ref,
      note: r.note,
      createdAt: new Date(r.created_at).toISOString()
    }));
  },

  async getLedger(
    tenantId: string,
    franchiseeId: string,
    opts?: { from?: string; to?: string }
  ): Promise<{ franchisee: B2BFranchisee; transactions: B2BWalletTx[]; openingBalanceMinor: number; closingBalanceMinor: number }> {
    ensurePg();
    const franchisee = await this.getFranchisee(tenantId, franchiseeId);
    const transactions = await this.listWalletTx(tenantId, franchiseeId, { ...opts, limit: 5000 });
    const chronological = [...transactions].reverse();
    const closingBalanceMinor =
      chronological.length > 0
        ? chronological[chronological.length - 1]!.balanceAfterMinor
        : franchisee.walletBalanceMinor;
    const openingBalanceMinor =
      chronological.length > 0
        ? chronological[0]!.balanceAfterMinor - chronological[0]!.amountMinor
        : franchisee.walletBalanceMinor;
    return { franchisee, transactions, openingBalanceMinor, closingBalanceMinor };
  },

  async exportLedgerCsv(
    tenantId: string,
    franchiseeId: string,
    opts?: { from?: string; to?: string }
  ): Promise<string> {
    const ledger = await this.getLedger(tenantId, franchiseeId, opts);
    const lines = [
      "date,type,amount_inr,balance_after_inr,order_id,gateway,gateway_ref,note",
      ...ledger.transactions.map((t) =>
        [
          t.createdAt,
          t.type,
          (t.amountMinor / 100).toFixed(2),
          (t.balanceAfterMinor / 100).toFixed(2),
          t.orderId ?? "",
          t.gateway ?? "",
          t.gatewayRef ?? "",
          JSON.stringify(t.note ?? "")
        ].join(",")
      )
    ];
    return lines.join("\n");
  },

  async exportLedgerPdf(
    tenantId: string,
    franchiseeId: string,
    opts?: { from?: string; to?: string }
  ): Promise<Buffer> {
    const PDFDocument = (await import("pdfkit")).default;
    const ledger = await this.getLedger(tenantId, franchiseeId, opts);
    const chunks: Buffer[] = [];
    const doc = new PDFDocument({ size: "A4", margin: 40 });
    doc.on("data", (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((resolve) => {
      doc.on("end", () => resolve(Buffer.concat(chunks)));
    });

    doc.font("Helvetica-Bold").fontSize(14).text("B2B Franchisee Wallet Ledger");
    doc.font("Helvetica").fontSize(10);
    doc.text(`${ledger.franchisee.code} — ${ledger.franchisee.name}`);
    doc.text(`Period: ${opts?.from ?? "start"} → ${opts?.to ?? "now"}`);
    doc.text(`Opening: ₹${(ledger.openingBalanceMinor / 100).toFixed(2)}  ·  Closing: ₹${(ledger.closingBalanceMinor / 100).toFixed(2)}`);
    doc.moveDown();
    for (const t of ledger.transactions.slice(0, 80)) {
      doc.text(
        `${t.createdAt.slice(0, 19)}  ${t.type.padEnd(10)}  ₹${(t.amountMinor / 100).toFixed(2).padStart(10)}  bal ₹${(t.balanceAfterMinor / 100).toFixed(2)}`
      );
    }
    if (ledger.transactions.length > 80) {
      doc.text(`… ${ledger.transactions.length - 80} more rows (use CSV export for full statement)`);
    }
    doc.end();
    return done;
  },

  async createOrder(
    tenantId: string,
    userId: string,
    input: {
      franchiseeId: string;
      patientId?: string;
      patient?: {
        name?: string;
        phone?: string;
        mobile?: string;
        gender?: "MALE" | "FEMALE" | "OTHER" | null;
        ageYears?: number | null;
      };
      items: Array<{ itemType: "TEST" | "PACKAGE"; testId?: string; packageId?: string; quantity?: number }>;
      referredDoctor?: string | null;
    }
  ) {
    ensurePg();
    const { ordersService } = await import("../orders/orders.service.js");
    return ordersService.book(tenantId, userId, {
      collectionType: "B2B_FRANCHISEE",
      franchiseeId: input.franchiseeId,
      items: input.items,
      ...(input.patientId !== undefined ? { patientId: input.patientId } : {}),
      ...(input.patient !== undefined ? { patient: input.patient } : {}),
      ...(input.referredDoctor !== undefined ? { referredDoctor: input.referredDoctor } : {})
    });
  },

  /**
   * Wallet recharge webhook. Razorpay calls must carry a valid X-Razorpay-Signature and Stripe calls a
   * valid Stripe-Signature, both computed over the raw body. Tenant, franchisee and amount always come
   * from the server-side recharge row keyed by the provider order id, never from the payload.
   */
  async processWalletWebhook(
    rawBody: Buffer,
    headers: { stripeSignature?: string | undefined; razorpaySignature?: string | undefined }
  ): Promise<{ credited: boolean }> {
    ensurePg();
    await ensureBillingSchema();

    if (headers.razorpaySignature) {
      const secret = b2bConfig().razorpayWebhookSecret;
      if (!secret) {
        throw new AppError("Razorpay webhook secret not configured", HTTP_SERVICE_UNAVAILABLE, "WEBHOOK_CONFIG_MISSING");
      }
      if (!verifyRazorpaySignature(rawBody, headers.razorpaySignature, secret)) {
        throw new AppError("Invalid webhook signature", HTTP_STATUS.UNAUTHORIZED, "INVALID_SIGNATURE");
      }
      let payload: {
        event?: string;
        payload?: {
          payment?: { entity?: { id?: string; order_id?: string; amount?: number; currency?: string; status?: string } };
          order?: { entity?: { id?: string } };
        };
      };
      try {
        payload = JSON.parse(rawBody.toString("utf8"));
      } catch {
        throw new AppError("Invalid webhook payload", HTTP_STATUS.BAD_REQUEST, "INVALID_PAYLOAD");
      }
      if (payload.event !== "payment.captured" && payload.event !== "order.paid") {
        return { credited: false };
      }
      const payment = payload.payload?.payment?.entity;
      const providerOrderId = payment?.order_id ?? payload.payload?.order?.entity?.id;
      if (!payment || !providerOrderId || payment.status !== "captured") {
        return { credited: false };
      }
      if ((payment.currency ?? "INR").toUpperCase() !== "INR") {
        return { credited: false };
      }
      return this.settleRecharge(
        "RAZORPAY",
        providerOrderId,
        { amountMinor: Number(payment.amount ?? 0), providerPaymentId: payment.id ?? null },
        "WEBHOOK:RAZORPAY"
      );
    }

    if (headers.stripeSignature) {
      const secret = b2bConfig().stripeWalletWebhookSecret;
      if (!secret || !env.stripeSecretKey) {
        throw new AppError("Wallet webhook config missing", HTTP_SERVICE_UNAVAILABLE, "WEBHOOK_CONFIG_MISSING");
      }
      let event: Stripe.Event;
      try {
        event = getStripe().webhooks.constructEvent(rawBody, headers.stripeSignature, secret);
      } catch {
        throw new AppError("Invalid webhook signature", HTTP_STATUS.UNAUTHORIZED, "INVALID_SIGNATURE");
      }
      if (event.type !== "payment_intent.succeeded") {
        return { credited: false };
      }
      const intent = event.data.object as Stripe.PaymentIntent;
      if (intent.metadata?.purpose !== "B2B_WALLET_RECHARGE" || intent.currency !== "inr") {
        return { credited: false };
      }
      return this.settleRecharge(
        "STRIPE",
        intent.id,
        {
          amountMinor: intent.amount_received,
          providerPaymentId: typeof intent.latest_charge === "string" ? intent.latest_charge : null
        },
        "WEBHOOK:STRIPE"
      );
    }

    throw new AppError("Missing webhook signature", HTTP_STATUS.UNAUTHORIZED, "SIGNATURE_REQUIRED");
  },

  /**
   * Credit a gateway-verified recharge exactly once. The CREATED -> PAID transition on the locked
   * recharge row is the idempotency guard shared by webhooks and manual verification.
   */
  async settleRecharge(
    gateway: "STRIPE" | "RAZORPAY",
    providerOrderId: string,
    verified: { amountMinor: number; providerPaymentId: string | null },
    actorUserId: string
  ): Promise<{ credited: boolean }> {
    return db.transaction(async (client) => {
      const row = (
        await client.query(
          `SELECT * FROM b2b_wallet_recharges WHERE gateway = $1 AND provider_order_id = $2 FOR UPDATE`,
          [gateway, providerOrderId]
        )
      ).rows[0] as RechargeRow | undefined;
      if (!row) {
        logger.warn({ gateway, providerOrderId }, "B2B recharge settlement for unknown provider order ignored");
        return { credited: false };
      }
      if (row.status === "PAID") {
        return { credited: false };
      }
      const expectedMinor = Number(row.amount_minor);
      if (verified.amountMinor !== expectedMinor) {
        logger.error(
          { gateway, providerOrderId, expectedMinor, receivedMinor: verified.amountMinor },
          "B2B recharge amount mismatch — not credited"
        );
        return { credited: false };
      }
      await creditWallet(
        client,
        row.tenant_id,
        row.franchisee_id,
        expectedMinor,
        gateway,
        providerOrderId,
        actorUserId,
        `Online wallet recharge via ${gateway}`
      );
      await client.query(
        `UPDATE b2b_wallet_recharges SET status = 'PAID', paid_at = NOW(), provider_payment_id = $2 WHERE id = $1`,
        [row.id, verified.providerPaymentId]
      );
      return { credited: true };
    });
  },

  async debitWallet(
    client: DbClient,
    tenantId: string,
    franchiseeId: string,
    amountMinor: number,
    orderId: string,
    userId: string
  ): Promise<number> {
    const locked = await client.query(
      `SELECT wallet_balance_minor, credit_limit_minor, is_active
       FROM b2b_franchisees WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
      [tenantId, franchiseeId]
    );
    const row = locked.rows[0];
    if (!row) throw new AppError("Franchisee not found", HTTP_STATUS.NOT_FOUND, "FRANCHISEE_NOT_FOUND");
    if (!row.is_active) throw new AppError("Franchisee is inactive", HTTP_STATUS.CONFLICT, "FRANCHISEE_INACTIVE");
    const balance = Number(row.wallet_balance_minor);
    const credit = Number(row.credit_limit_minor);
    if (balance + credit < amountMinor) {
      throw new AppError(
        `Insufficient wallet balance. Need ₹${(amountMinor / 100).toFixed(2)}, available ₹${((balance + credit) / 100).toFixed(2)}`,
        HTTP_STATUS.PAYMENT_REQUIRED,
        "INSUFFICIENT_WALLET_BALANCE"
      );
    }
    const next = balance - amountMinor;
    await client.query(
      `UPDATE b2b_franchisees SET wallet_balance_minor = $3, updated_at = NOW() WHERE tenant_id = $1 AND id = $2`,
      [tenantId, franchiseeId, next]
    );
    await client.query(
      `INSERT INTO b2b_wallet_transactions
       (id, tenant_id, franchisee_id, type, amount_minor, balance_after_minor, order_id, note, created_by_user_id)
       VALUES ($1,$2,$3,'DEBIT',$4,$5,$6,$7,$8)`,
      [randomUUID(), tenantId, franchiseeId, -amountMinor, next, orderId, "Order booking debit", userId]
    );
    return next;
  },

  /** Credit back whatever is still debited for an order (net of earlier refunds). Returns the amount refunded. */
  async reverseOrderDebits(
    client: DbClient,
    tenantId: string,
    franchiseeId: string,
    orderId: string,
    userId: string,
    reason: string
  ): Promise<number> {
    const locked = await client.query(
      `SELECT wallet_balance_minor FROM b2b_franchisees WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
      [tenantId, franchiseeId]
    );
    if (!locked.rows[0]) throw new AppError("Franchisee not found", HTTP_STATUS.NOT_FOUND, "FRANCHISEE_NOT_FOUND");
    const sums = (
      await client.query(
        `SELECT COALESCE(SUM(CASE WHEN type = 'DEBIT' THEN -amount_minor ELSE 0 END), 0) AS debited,
                COALESCE(SUM(CASE WHEN type = 'REFUND' THEN amount_minor ELSE 0 END), 0) AS refunded
         FROM b2b_wallet_transactions
         WHERE tenant_id = $1 AND franchisee_id = $2 AND order_id = $3`,
        [tenantId, franchiseeId, orderId]
      )
    ).rows[0];
    const owed = Number(sums?.debited ?? 0) - Number(sums?.refunded ?? 0);
    if (owed <= 0) return 0;
    const next = Number(locked.rows[0].wallet_balance_minor) + owed;
    await client.query(
      `UPDATE b2b_franchisees SET wallet_balance_minor = $3, updated_at = NOW() WHERE tenant_id = $1 AND id = $2`,
      [tenantId, franchiseeId, next]
    );
    await client.query(
      `INSERT INTO b2b_wallet_transactions
       (id, tenant_id, franchisee_id, type, amount_minor, balance_after_minor, order_id, note, created_by_user_id)
       VALUES ($1,$2,$3,'REFUND',$4,$5,$6,$7,$8)`,
      [randomUUID(), tenantId, franchiseeId, owed, next, orderId, `Order cancelled: ${reason}`.slice(0, 500), userId]
    );
    return owed;
  },

  async resolveWholesalePrice(
    client: DbClient,
    tenantId: string,
    franchiseeId: string,
    itemType: "TEST" | "PACKAGE",
    catalogId: string,
    retailMinor: number
  ): Promise<number> {
    if (itemType === "TEST") {
      const row = (
        await client.query(
          `SELECT bp.price_minor AS franchisee_price, t.b2b_price_minor AS catalog_b2b_price
           FROM tests t
           LEFT JOIN b2b_prices bp
             ON bp.tenant_id = t.tenant_id AND bp.franchisee_id = $2 AND bp.test_id = t.id
           WHERE t.tenant_id = $1 AND t.id = $3`,
          [tenantId, franchiseeId, catalogId]
        )
      ).rows[0];
      if (row?.franchisee_price != null) return Number(row.franchisee_price);
      if (row?.catalog_b2b_price != null && Number(row.catalog_b2b_price) > 0) return Number(row.catalog_b2b_price);
      return wholesaleFallback(retailMinor);
    }
    const row = (
      await client.query(
        `SELECT price_minor FROM b2b_package_prices WHERE tenant_id = $1 AND franchisee_id = $2 AND package_id = $3`,
        [tenantId, franchiseeId, catalogId]
      )
    ).rows[0];
    return row ? Number(row.price_minor) : wholesaleFallback(retailMinor);
  },

  async createWalletRecharge(
    tenantId: string,
    userId: string,
    franchiseeId: string,
    amountMinor: number,
    gateway: "STRIPE" | "RAZORPAY" = "STRIPE"
  ): Promise<{
    gateway: string;
    amountMinor: number;
    clientSecret?: string;
    paymentIntentId?: string;
    providerOrderId?: string;
    keyId?: string;
    mock?: boolean;
  }> {
    ensurePg();
    await ensureBillingSchema();
    if (!Number.isInteger(amountMinor) || amountMinor < MIN_RECHARGE_MINOR) {
      throw new AppError("Minimum recharge is ₹100", HTTP_STATUS.BAD_REQUEST, "MIN_RECHARGE");
    }
    if (amountMinor > MAX_RECHARGE_MINOR) {
      throw new AppError("Recharge exceeds the per-transaction limit", HTTP_STATUS.BAD_REQUEST, "MAX_RECHARGE");
    }
    const franchisee = await this.getFranchisee(tenantId, franchiseeId);
    if (!franchisee.isActive) {
      throw new AppError("Franchisee is inactive", HTTP_STATUS.CONFLICT, "FRANCHISEE_INACTIVE");
    }

    const cfg = b2bConfig();
    const gatewayConfigured =
      gateway === "RAZORPAY" ? Boolean(cfg.razorpayKeyId && cfg.razorpayKeySecret) : Boolean(env.stripeSecretKey);

    if (!gatewayConfigured) {
      if (env.nodeEnv === "production") {
        throw new AppError(`${gateway} is not configured`, HTTP_SERVICE_UNAVAILABLE, "PAYMENT_GATEWAY_NOT_CONFIGURED");
      }
      // Local development only: no gateway keys, so credit immediately with a clearly labelled DEV reference.
      const ref = `dev_${randomUUID()}`;
      await db.transaction(async (client) => {
        await client.query(
          `INSERT INTO b2b_wallet_recharges
           (id, tenant_id, franchisee_id, gateway, provider_order_id, amount_minor, status, created_by_user_id, paid_at)
           VALUES ($1,$2,$3,'DEV',$4,$5,'PAID',$6,NOW())`,
          [randomUUID(), tenantId, franchiseeId, ref, amountMinor, userId]
        );
        await creditWallet(client, tenantId, franchiseeId, amountMinor, "DEV", ref, userId, "DEV mock recharge (non-production)");
      });
      return { gateway, amountMinor, paymentIntentId: ref, providerOrderId: ref, mock: true };
    }

    if (gateway === "RAZORPAY") {
      const order = await razorpayRequest<{ id: string; amount: number; currency: string }>("POST", "/orders", {
        amount: amountMinor,
        currency: "INR",
        receipt: `b2b_${randomUUID().replace(/-/g, "")}`,
        notes: { purpose: "B2B_WALLET_RECHARGE" }
      });
      if (!order?.id || Number(order.amount) !== amountMinor) {
        throw new AppError("Payment gateway returned an invalid order", HTTP_BAD_GATEWAY, "GATEWAY_ERROR");
      }
      await insertRecharge(tenantId, franchiseeId, "RAZORPAY", order.id, amountMinor, userId);
      return {
        gateway: "RAZORPAY",
        amountMinor,
        providerOrderId: order.id,
        paymentIntentId: order.id,
        keyId: cfg.razorpayKeyId
      };
    }

    const intent = await getStripe().paymentIntents.create({
      amount: amountMinor,
      currency: "inr",
      metadata: { tenantId, franchiseeId, purpose: "B2B_WALLET_RECHARGE", userId },
      automatic_payment_methods: { enabled: true }
    });
    await insertRecharge(tenantId, franchiseeId, "STRIPE", intent.id, amountMinor, userId);
    return {
      gateway: "STRIPE",
      amountMinor,
      paymentIntentId: intent.id,
      providerOrderId: intent.id,
      ...(intent.client_secret ? { clientSecret: intent.client_secret } : {})
    };
  },

  /**
   * Manual "I have paid" check: looks the recharge up by provider order id, asks the gateway for its
   * real status and settles the stored amount. Client-supplied amounts are never trusted.
   */
  async verifyWalletRecharge(
    tenantId: string,
    userId: string,
    franchiseeId: string,
    providerOrderId: string
  ): Promise<B2BFranchisee> {
    ensurePg();
    await ensureBillingSchema();
    const row = (
      await db.query(
        `SELECT * FROM b2b_wallet_recharges WHERE tenant_id = $1 AND franchisee_id = $2 AND provider_order_id = $3 LIMIT 1`,
        [tenantId, franchiseeId, providerOrderId]
      )
    ).rows[0] as RechargeRow | undefined;
    if (!row) {
      throw new AppError("Recharge not found", HTTP_STATUS.NOT_FOUND, "RECHARGE_NOT_FOUND");
    }
    if (row.status !== "PAID") {
      if (row.gateway === "RAZORPAY") {
        const order = await razorpayRequest<{ id: string; status: string; amount_paid: number }>(
          "GET",
          `/orders/${encodeURIComponent(providerOrderId)}`
        );
        if (order.status !== "paid") {
          throw new AppError("Payment not completed yet", HTTP_STATUS.CONFLICT, "PAYMENT_NOT_COMPLETED");
        }
        const payments = await razorpayRequest<{ items?: Array<{ id: string; status: string }> }>(
          "GET",
          `/orders/${encodeURIComponent(providerOrderId)}/payments`
        );
        const captured = payments.items?.find((p) => p.status === "captured");
        await this.settleRecharge(
          "RAZORPAY",
          providerOrderId,
          { amountMinor: Number(order.amount_paid), providerPaymentId: captured?.id ?? null },
          userId
        );
      } else if (row.gateway === "STRIPE") {
        const intent = await getStripe().paymentIntents.retrieve(providerOrderId);
        if (intent.status !== "succeeded") {
          throw new AppError("Payment not completed yet", HTTP_STATUS.CONFLICT, "PAYMENT_NOT_COMPLETED");
        }
        await this.settleRecharge(
          "STRIPE",
          providerOrderId,
          {
            amountMinor: intent.amount_received,
            providerPaymentId: typeof intent.latest_charge === "string" ? intent.latest_charge : null
          },
          userId
        );
      }
      const after = (
        await db.query(`SELECT status FROM b2b_wallet_recharges WHERE id = $1`, [row.id])
      ).rows[0] as { status: string } | undefined;
      if (after?.status !== "PAID") {
        throw new AppError("Recharge could not be verified with the gateway", HTTP_STATUS.CONFLICT, "RECHARGE_NOT_SETTLED");
      }
    }
    return this.getFranchisee(tenantId, franchiseeId);
  },

  async parseBulkCsv(
    tenantId: string,
    userId: string,
    franchiseeId: string,
    csvText: string
  ): Promise<{ created: number; errors: string[]; orderIds: string[] }> {
    ensurePg();
    const { ordersService } = await import("../orders/orders.service.js");
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      throw new AppError("CSV must include header + at least one row", HTTP_STATUS.BAD_REQUEST, "CSV_EMPTY");
    }
    const header = lines[0]!.toLowerCase().split(",").map((h) => h.trim());
    const idx = (name: string): number => header.indexOf(name);
    const iPatient = idx("patient_name");
    const iPhone = idx("phone");
    const iTestCode = idx("test_code");
    const iPackageCode = idx("package_code");
    if (iPatient < 0 || (iTestCode < 0 && iPackageCode < 0)) {
      throw new AppError(
        "CSV header must include patient_name and test_code and/or package_code",
        HTTP_STATUS.BAD_REQUEST,
        "CSV_HEADER"
      );
    }

    const errors: string[] = [];
    const orderIds: string[] = [];
    let created = 0;

    for (let n = 1; n < lines.length; n += 1) {
      const cols = lines[n]!.split(",").map((c) => c.trim());
      try {
        const patientName = cols[iPatient] ?? "";
        const phone = iPhone >= 0 ? cols[iPhone] : undefined;
        const testCode = iTestCode >= 0 ? cols[iTestCode] : "";
        const packageCode = iPackageCode >= 0 ? cols[iPackageCode] : "";
        if (!patientName) throw new Error("patient_name missing");

        const items: Array<{ itemType: "TEST" | "PACKAGE"; testId?: string; packageId?: string }> = [];
        if (testCode) {
          const t = (
            await db.query(`SELECT id FROM tests WHERE tenant_id = $1 AND LOWER(code) = LOWER($2) LIMIT 1`, [
              tenantId,
              testCode
            ])
          ).rows[0];
          if (!t) throw new Error(`Unknown test_code ${testCode}`);
          items.push({ itemType: "TEST", testId: t.id });
        }
        if (packageCode) {
          const p = (
            await db.query(
              `SELECT id FROM test_packages WHERE tenant_id = $1 AND LOWER(code) = LOWER($2) LIMIT 1`,
              [tenantId, packageCode]
            )
          ).rows[0];
          if (!p) throw new Error(`Unknown package_code ${packageCode}`);
          items.push({ itemType: "PACKAGE", packageId: p.id });
        }
        if (items.length === 0) throw new Error("No test/package on row");

        const patientPayload: {
          name: string;
          phone?: string;
          mobile?: string;
        } = { name: patientName };
        if (phone) {
          patientPayload.phone = phone;
          patientPayload.mobile = phone;
        }
        const result = await ordersService.book(tenantId, userId, {
          collectionType: "B2B_FRANCHISEE",
          franchiseeId,
          patient: patientPayload,
          items
        });
        orderIds.push(result.order.id);
        created += 1;
      } catch (err) {
        errors.push(`Row ${n + 1}: ${err instanceof Error ? err.message : "failed"}`);
      }
    }

    return { created, errors, orderIds };
  }
};
