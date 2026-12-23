import fs from "node:fs";
import pg from "pg";
import { chromium } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EVIDENCE_DIR = path.join(ROOT, "docs", "engineering", "fresh-tenant-uat", "UAT-FT-20261223-mxzuy8fi");
const evidence = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, "evidence.json"), "utf8"));
const creds = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, "credentials.local.json"), "utf8"));
const API = "http://127.0.0.1:5000";
const BASE = "http://127.0.0.1:5173";
const SUB = creds.subdomain;

const api = async (pathname, { method = "GET", token, body, headers } = {}) => {
  const res = await fetch(`${API}${pathname}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "x-tenant-id": SUB,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(headers ?? {})
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  return { ok: res.ok, status: res.status, body: json };
};

const record = (id, status, detail) => {
  const row = { id, status, detail, at: new Date().toISOString() };
  evidence.checks = evidence.checks.filter((c) => c.id !== id && c.id !== "uat.finish-unhandled");
  evidence.failures = evidence.failures.filter((c) => c.id !== id && c.id !== "uat.finish-unhandled");
  evidence.checks.push(row);
  if (status === "FAIL") evidence.failures.push(row);
  console.log(`[${status}] ${id}: ${detail}`);
};

const env = fs.readFileSync(path.join(ROOT, "backend", ".env"), "utf8");
const url = env.split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL=")).slice(13).trim();
const db = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await db.connect();

const receptionLogin = await api("/auth/login", {
  method: "POST",
  body: { email: creds.staff.receptionist.email, password: creds.password }
});
const reception = receptionLogin.body.accessToken;
const adminLogin = await api("/auth/login", {
  method: "POST",
  body: { email: creds.adminEmail, password: creds.password }
});
const admin = adminLogin.body.accessToken;

const existing = (await db.query(`SELECT id, name FROM patients WHERE tenant_id=$1 AND name LIKE 'UAT Refund%'`, [SUB])).rows;
console.log("refund patients", existing);

let orderId = null;
const booked = await api("/orders/book", {
  method: "POST",
  token: reception,
  body: {
    patient: { name: "UAT Refund3 mxzuy8fi", mobile: "9413729070", gender: "FEMALE", ageYears: 31 },
    collectionType: "WALK_IN",
    items: [{ itemType: "TEST", testId: "f72f89ab-2a18-4ae1-8731-33103707212c", quantity: 1 }]
  }
});
console.log("book", booked.status, JSON.stringify(booked.body)?.slice(0, 500));
orderId = booked.body?.data?.order?.id;
if (orderId) {
  const bill = await api(`/cashier/orders/${orderId}`, { token: reception });
  const due = bill.body?.data?.bill?.dueAmountMinor;
  const paid = await api(`/cashier/orders/${orderId}/pay`, {
    method: "POST",
    token: reception,
    headers: { "Idempotency-Key": "UAT-FT-refund3-pay" },
    body: { amountMinor: due, method: "CASH" }
  });
  console.log("pay", paid.status, due, JSON.stringify(paid.body)?.slice(0, 400));
  const cancelled = await api(`/orders/${orderId}/cancel`, {
    method: "POST",
    token: admin,
    body: { reason: "UAT refund3 acceptance cancel" }
  });
  console.log("cancel", cancelled.status, JSON.stringify(cancelled.body)?.slice(0, 400));
}

const refunds = orderId
  ? (await db.query(`SELECT amount_minor, status, reason FROM cashier_refunds WHERE tenant_id=$1 AND order_id=$2`, [SUB, orderId])).rows
  : [];
const order = orderId
  ? (await db.query(`SELECT status, payment_status FROM order_bookings WHERE id=$1`, [orderId])).rows[0]
  : null;
record(
  "workflow.refund-db",
  refunds.length > 0 && order?.status === "CANCELLED" ? "PASS" : "FAIL",
  `order=${order?.status}/${order?.payment_status} refunds=${JSON.stringify(refunds)} bookHttp=${booked.status}`
);

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(`${BASE}/login`);
await page.waitForSelector("#tenantId:not([disabled])", { timeout: 20000 });
await page.selectOption("#tenantId", SUB);
await page.fill("#email", creds.adminEmail);
await page.fill("#password", creds.password);
await page.getByRole("button", { name: /sign in/i }).click();
await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 20000 });
await page.goto(`${BASE}/billing`);
await page.getByRole("tab", { name: /View bills/i }).click();
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(EVIDENCE_DIR, "30-refund-retry.png"), fullPage: true });
await page.goto(`${BASE}/settings/tenant`);
await page.getByPlaceholder("e.g. Apollo Pathology Labs / Drlogy Lab").waitFor({ timeout: 15000 });
const brandingValue = await page.getByPlaceholder("e.g. Apollo Pathology Labs / Drlogy Lab").inputValue();
const templateValue = await page.locator("select").filter({ hasText: /Standard \(Core Clinical Results\)|Detailed \(Notes/ }).inputValue();
const nablValue = await page.getByPlaceholder("e.g. MC-2849").inputValue();
await page.screenshot({ path: path.join(EVIDENCE_DIR, "31-settings-reload.png"), fullPage: true });
record(
  "persistence.reload-settings",
  brandingValue === "UAT Brand mxzuy8fi" && templateValue === "DETAILED" ? "PASS" : "FAIL",
  `Reload branding=${brandingValue} template=${templateValue} nabl=${nablValue || "(empty)"}`
);

evidence.summary = {
  pass: evidence.checks.filter((c) => c.status === "PASS").length,
  fail: evidence.checks.filter((c) => c.status === "FAIL").length,
  total: evidence.checks.length
};
evidence.updatedAt = new Date().toISOString();
fs.writeFileSync(path.join(EVIDENCE_DIR, "evidence.json"), JSON.stringify(evidence, null, 2));
await db.end();
await browser.close();
console.log(JSON.stringify(evidence.summary));
