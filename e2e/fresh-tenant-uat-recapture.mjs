import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EVIDENCE_DIR = path.join(ROOT, "docs", "engineering", "fresh-tenant-uat", "UAT-FT-20261223-mxzuy8fi");
const creds = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, "credentials.local.json"), "utf8"));
const evidence = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, "evidence.json"), "utf8"));
const API = "http://127.0.0.1:5000";
const BASE = "http://127.0.0.1:5173";
const SUB = creds.subdomain;
const ORDER_ID = "6e631521-decc-4917-96c5-58af98758e3c";
const PATIENT_ID = "30dc1645-7654-4b82-9d09-2942539514a4";

const record = (id, status, detail) => {
  const row = { id, status, detail, at: new Date().toISOString() };
  evidence.checks = evidence.checks.filter((c) => c.id !== id);
  evidence.failures = evidence.failures.filter((c) => c.id !== id);
  evidence.checks.push(row);
  if (status === "FAIL") evidence.failures.push(row);
  console.log(`[${status}] ${id}: ${detail}`);
};
const save = () => {
  evidence.summary = {
    pass: evidence.checks.filter((c) => c.status === "PASS").length,
    fail: evidence.checks.filter((c) => c.status === "FAIL").length,
    total: evidence.checks.length
  };
  evidence.updatedAt = new Date().toISOString();
  fs.writeFileSync(path.join(EVIDENCE_DIR, "evidence.json"), JSON.stringify(evidence, null, 2));
};
const api = async (pathname, { method = "GET", token, tenant, body } = {}) => {
  const res = await fetch(`${API}${pathname}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(tenant ? { "x-tenant-id": tenant } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  return { ok: res.ok, status: res.status, body: json };
};

const adminLogin = await api("/auth/login", {
  method: "POST",
  tenant: SUB,
  body: { email: creds.adminEmail, password: creds.password }
});
const admin = adminLogin.body.accessToken;
const catalog = await api("/orders/catalog", { token: admin, tenant: SUB });
const catalogNames = (catalog.body?.data?.tests ?? catalog.body?.tests ?? []).map((t) => t.name);
record(
  "hidden.starter-catalog-on-booking",
  catalogNames.includes("LFT Panel") ? "FAIL" : "PASS",
  `GET /orders/catalog tests=${catalogNames.join(", ")}`
);
record(
  "hidden.shared-starter-catalog-visible",
  catalogNames.includes("LFT Panel") ? "FAIL" : "PASS",
  `Fresh tenant catalog still contains shared starter tests: ${catalogNames.filter((n) => n !== "UAT Glucose mxzuy8fi").join(", ")}`
);

const swapped = await api(`/patients/${PATIENT_ID}`, { token: admin, tenant: "demo" });
const swappedTenant = swapped.body?.data?.patient?.tenantId ?? swapped.body?.data?.patient?.tenant_id ?? "";
record(
  "isolation.header-swap-blocked",
  swapped.ok && (swappedTenant === SUB || swapped.body?.data?.patient?.name === "UAT Patient mxzuy8fi") ? "PASS" : "FAIL",
  `JWT tenant with x-tenant-id=demo HTTP ${swapped.status}; returned name=${swapped.body?.data?.patient?.name ?? "none"} tenant=${swappedTenant || "unspecified"}`
);

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const shot = async (name) => {
  const file = path.join(EVIDENCE_DIR, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  evidence.artifacts[name] = file;
};

try {
  await page.goto(`${BASE}/login`);
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto(`${BASE}/login`);
  await page.waitForSelector("#tenantId:not([disabled])", { timeout: 20000 });
  await page.selectOption("#tenantId", SUB);
  const brandHeading = await page.locator("h1").first().innerText().catch(() => "");
  const leftPanel = await page.locator("body").innerText();
  await shot("33-login-independent");
  record(
    "hidden.login-default-branding",
    brandHeading.includes("UAT") ? "PASS" : "FAIL",
    `Login heading after selecting new tenant: "${brandHeading || "(none)"}"; DiagLab visible=${/DiagLab/.test(leftPanel)}`
  );

  await page.fill("#email", creds.adminEmail);
  await page.fill("#password", creds.password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 20000 });
  await page.waitForResponse((res) => res.url().includes("/tenants/config") && res.ok(), { timeout: 20000 }).catch(() => null);

  await page.goto(`${BASE}/orders`);
  await page.getByText("LFT Panel").waitFor({ timeout: 25000 });
  const bookingText = await page.locator("body").innerText();
  await shot("24-unfiltered-catalog");
  record(
    "hidden.starter-catalog-on-booking-ui",
    bookingText.includes("LFT Panel") ? "FAIL" : "PASS",
    `Booking UI after wait: LFT Panel=${bookingText.includes("LFT Panel")} custom=${bookingText.includes("UAT Glucose mxzuy8fi")} CBC=${bookingText.includes("Complete Blood Count")}`
  );

  await page.goto(`${BASE}/settings/catalog`);
  await page.getByText("UAT Chemistry mxzuy8fi").waitFor({ timeout: 25000 }).catch(() => undefined);
  await page.locator("select").first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
  const catalogText = await page.locator("body").innerText();
  await shot("34-catalog-independent");
  const hasPriceEditor = await page.locator("input[name*='price' i], input[placeholder*='price' i], label:has-text('Price')").count();
  record(
    "config.test-price-ui",
    hasPriceEditor > 0 ? "PASS" : "FAIL",
    `Catalog loaded departments=${catalogText.includes("UAT Chemistry mxzuy8fi") || catalogText.includes("Biochemistry")}; price editor controls=${hasPriceEditor}`
  );

  await page.goto(`${BASE}/settings/permissions`);
  await page.getByText("Loading staff…").waitFor({ state: "hidden", timeout: 25000 }).catch(() => undefined);
  await page.getByText(creds.staff.receptionist.email).waitFor({ timeout: 20000 }).catch(() => undefined);
  const permText = await page.locator("body").innerText();
  await shot("09-permissions-no-create-staff");
  record(
    "config.staff-ui",
    /create staff|add staff|invite user|new staff/i.test(permText) ? "PASS" : "FAIL",
    `Staff list loaded receptionist=${permText.includes(creds.staff.receptionist.email)}; create-staff control=${/create staff|add staff|invite user|new staff/i.test(permText)}`
  );

  await page.goto(`${BASE}/billing`);
  await page.getByRole("tab", { name: /View bills/i }).click();
  await page.getByPlaceholder("Patient, invoice no., order no., phone…").fill("UAT Refund4 mxzuy8fi");
  await page.getByText("UAT Refund4 mxzuy8fi").first().click();
  await page.getByText("Loading bill details…").waitFor({ state: "hidden", timeout: 20000 }).catch(() => undefined);
  await page.getByText(/INV-20261223-0003|PAID|CANCELLED|Cancelled/i).first().waitFor({ timeout: 15000 }).catch(() => undefined);
  const historyText = await page.locator("body").innerText();
  await shot("32-refund-history");
  record(
    "workflow.refund-ui",
    /Cancel order/i.test(historyText) && /UAT Refund4 mxzuy8fi/.test(historyText) ? "PASS" : "FAIL",
    `View bills after load shows cancel=${/Cancel order/i.test(historyText)} refund patient=${/UAT Refund4 mxzuy8fi/.test(historyText)} cancelled=${/CANCELLED|Cancelled/i.test(historyText)}`
  );

  const envText = fs.readFileSync(path.join(ROOT, "backend", ".env"), "utf8");
  const dbUrl = envText.split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL=")).slice(13).trim();
  const db = new pg.Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
  await db.connect();
  const token = (await db.query(`SELECT verify_token FROM order_reports WHERE tenant_id=$1 AND order_id=$2`, [SUB, ORDER_ID])).rows[0]?.verify_token;
  await db.end();
  if (token) {
    await page.goto(`${BASE}/verify/${ORDER_ID}?t=${encodeURIComponent(token)}`);
    await page.getByText(/Issued by the lab|current version|invalid|not valid/i).first().waitFor({ timeout: 20000 }).catch(() => undefined);
    const verifyText = await page.locator("body").innerText();
    await shot("29-qr-verify");
    record(
      "workflow.qr-page-branding",
      /UAT Brand mxzuy8fi|UAT Fresh Lab mxzuy8fi/.test(verifyText) ? "PASS" : "FAIL",
      /DIAGLAB/i.test(verifyText) ? "QR verify page branding says DIAGLAB" : `QR page text starts: ${verifyText.slice(0, 120)}`
    );
    record(
      "workflow.qr-page-result",
      /Issued by the lab/i.test(verifyText) ? "PASS" : "FAIL",
      verifyText.replace(/\s+/g, " ").slice(0, 220)
    );
  } else {
    record("workflow.qr-page-result", "FAIL", "No verify token available for browser QR recapture");
  }
} catch (err) {
  record("uat.recapture-unhandled", "FAIL", err instanceof Error ? err.stack ?? err.message : String(err));
  try { await shot("99-recapture-failure"); } catch { /* ignore */ }
} finally {
  save();
  await browser.close();
  console.log(JSON.stringify({ catalogNames, summary: evidence.summary }));
}
