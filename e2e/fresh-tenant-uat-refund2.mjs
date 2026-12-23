import fs from "node:fs";
import pg from "pg";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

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
  evidence.checks = evidence.checks.filter((c) => c.id !== id);
  evidence.failures = evidence.failures.filter((c) => c.id !== id);
  evidence.checks.push(row);
  if (status === "FAIL") evidence.failures.push(row);
  console.log(`[${status}] ${id}: ${detail}`);
};

const reception = (await api("/auth/login", { method: "POST", body: { email: creds.staff.receptionist.email, password: creds.password } })).body.accessToken;
const admin = (await api("/auth/login", { method: "POST", body: { email: creds.adminEmail, password: creds.password } })).body.accessToken;
const booked = await api("/orders/book", {
  method: "POST",
  token: reception,
  body: {
    patient: { name: "UAT Refund4 mxzuy8fi", mobile: "9313729070", gender: "FEMALE", ageYears: 28 },
    collectionType: "WALK_IN",
    items: [{ itemType: "TEST", testId: "f72f89ab-2a18-4ae1-8731-33103707212c", quantity: 1 }]
  }
});
const orderId = booked.body?.data?.order?.id;
const due = booked.body?.data?.order?.netAmountMinor;
const bill = await api(`/cashier/orders/${orderId}`, { token: reception });
console.log("bill keys", Object.keys(bill.body ?? {}), Object.keys(bill.body?.data ?? {}), JSON.stringify(bill.body).slice(0, 600));
const paid = await api(`/cashier/orders/${orderId}/pay`, {
  method: "POST",
  token: reception,
  headers: { "Idempotency-Key": "UAT-FT-refund4-pay" },
  body: { amountMinor: due, method: "CASH" }
});
console.log("pay", paid.status, due, JSON.stringify(paid.body)?.slice(0, 300));

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(`${BASE}/login`);
await page.waitForSelector("#tenantId:not([disabled])", { timeout: 20000 });
await page.selectOption("#tenantId", SUB);
await page.fill("#email", creds.adminEmail);
await page.fill("#password", creds.password);
await page.getByRole("button", { name: /sign in/i }).click();
await page.waitForURL((u) => !u.pathname.includes("/login"));
await page.goto(`${BASE}/billing`);
await page.getByRole("tab", { name: /View bills/i }).click();
await page.getByText("UAT Refund4 mxzuy8fi").first().click();
await page.getByLabel("Cancellation reason").fill("UAT refund4 acceptance cancel");
await page.getByRole("button", { name: "Cancel order" }).click();
await page.getByText(/cancelled|refund/i).first().waitFor({ timeout: 15000 }).catch(() => undefined);
await page.screenshot({ path: path.join(EVIDENCE_DIR, "32-refund-paid-cancel.png"), fullPage: true });

const env = fs.readFileSync(path.join(ROOT, "backend", ".env"), "utf8");
const url = env.split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL=")).slice(13).trim();
const db = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await db.connect();
const refunds = (await db.query(`SELECT amount_minor, status FROM cashier_refunds WHERE tenant_id=$1 AND order_id=$2`, [SUB, orderId])).rows;
const order = (await db.query(`SELECT status, payment_status FROM order_bookings WHERE id=$1`, [orderId])).rows[0];
record(
  "workflow.refund-db",
  refunds.length > 0 && order?.status === "CANCELLED" ? "PASS" : "FAIL",
  `payHttp=${paid.status} due=${due} order=${order?.status}/${order?.payment_status} refunds=${JSON.stringify(refunds)}`
);

await page.goto(`${BASE}/settings/tenant`);
await page.waitForTimeout(2500);
const brandingValue = await page.locator("input").nth(0).inputValue().catch(() => "");
const allInputs = await page.locator("input").evaluateAll((els) => els.map((e) => e.value));
const selects = await page.locator("select").evaluateAll((els) => els.map((e) => e.value));
await page.screenshot({ path: path.join(EVIDENCE_DIR, "31-settings-reload.png"), fullPage: true });
record(
  "persistence.reload-settings",
  allInputs.includes("UAT Brand mxzuy8fi") && selects.includes("DETAILED") ? "PASS" : "FAIL",
  `Reload inputs include brand=${allInputs.includes("UAT Brand mxzuy8fi")} DETAILED=${selects.includes("DETAILED")} nabl=${allInputs.includes("UAT-NABL-MXZUY8FI")} firstInput=${brandingValue}`
);

evidence.summary = {
  pass: evidence.checks.filter((c) => c.status === "PASS").length,
  fail: evidence.checks.filter((c) => c.status === "FAIL").length,
  total: evidence.checks.length
};
fs.writeFileSync(path.join(EVIDENCE_DIR, "evidence.json"), JSON.stringify(evidence, null, 2));
await db.end();
await browser.close();
console.log(JSON.stringify({ inputs: allInputs.slice(0, 8), selects, summary: evidence.summary }));
