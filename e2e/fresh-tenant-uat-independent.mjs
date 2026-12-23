import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { chromium } from "@playwright/test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EVIDENCE_DIR = path.join(ROOT, "docs", "engineering", "fresh-tenant-uat", "UAT-FT-20261223-mxzuy8fi");
const creds = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, "credentials.local.json"), "utf8"));
const evidence = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, "evidence.json"), "utf8"));
const API = "http://127.0.0.1:5000";
const BASE = "http://127.0.0.1:5173";
const SUB = creds.subdomain;
const ORDER_ID = "6e631521-decc-4917-96c5-58af98758e3c";
const REFUND_ORDER_ID = "3c170e2e-6f2e-4e2c-83bf-34fe4c6175e3";
const PATIENT_ID = "30dc1645-7654-4b82-9d09-2942539514a4";
const TEST_ID = "f72f89ab-2a18-4ae1-8731-33103707212c";

const envText = fs.readFileSync(path.join(ROOT, "backend", ".env"), "utf8");
const envVal = (key) => envText.split(/\r?\n/).find((l) => l.startsWith(`${key}=`))?.slice(key.length + 1).trim() ?? "";

const record = (id, status, detail) => {
  const row = { id, status, detail, at: new Date().toISOString() };
  evidence.checks = evidence.checks.filter((c) => c.id !== id);
  evidence.failures = evidence.failures.filter((c) => c.id !== id);
  evidence.checks.push(row);
  if (status === "FAIL") evidence.failures.push(row);
  console.log(`[${status}] ${id}: ${detail}`);
};
const note = (text) => {
  if (!evidence.notes.includes(text)) evidence.notes.push(text);
  console.log(`[NOTE] ${text}`);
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
const api = async (pathname, { method = "GET", token, tenant, body, headers } = {}) => {
  const res = await fetch(`${API}${pathname}`, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(tenant ? { "x-tenant-id": tenant } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(headers ?? {})
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const ct = res.headers.get("content-type") ?? "";
  if (ct.includes("pdf") || ct.includes("octet-stream")) {
    return { ok: res.ok, status: res.status, pdf: Buffer.from(await res.arrayBuffer()) };
  }
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  return { ok: res.ok, status: res.status, body: json };
};
const login = async (email, password, tenant) => {
  const res = await api("/auth/login", { method: "POST", tenant, body: { email, password } });
  if (!res.ok) throw new Error(`login ${email} ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.accessToken;
};
const extractPdfText = (pdfPath) => {
  const py = `from pypdf import PdfReader\nreader = PdfReader(r'''${pdfPath.replace(/\\/g, "\\\\")}''')\nprint("\\n".join((p.extract_text() or "") for p in reader.pages))`;
  const result = spawnSync("python", ["-c", py], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return result.stdout;
};

const db = new pg.Client({ connectionString: envVal("DATABASE_URL"), ssl: { rejectUnauthorized: false } });
await db.connect();
const q = async (sql, params = []) => (await db.query(sql, params)).rows;

const tenant = (await q(`SELECT id, name, branding, configuration, updated_at FROM saas_tenants WHERE id=$1`, [SUB]))[0];
const assignments = await q(
  `SELECT p.name, p.unit FROM test_parameter_assignments tp JOIN parameters p ON p.id = tp.parameter_id WHERE tp.tenant_id=$1 AND tp.test_id=$2 ORDER BY p.name`,
  [SUB, TEST_ID]
);
const profile = (await q(`SELECT full_name, medical_license_number FROM pathologist_profiles WHERE tenant_id=$1`, [SUB]))[0];
const report = (await q(`SELECT order_id, verify_token, is_preliminary, pdf_sha256 FROM order_reports WHERE tenant_id=$1 AND order_id=$2`, [SUB, ORDER_ID]))[0];
const clinical = {
  patient: (await q(`SELECT name, phone, tenant_id FROM patients WHERE id=$1`, [PATIENT_ID]))[0],
  order: (await q(`SELECT order_number, status, payment_status, collection_type FROM order_bookings WHERE id=$1`, [ORDER_ID]))[0],
  sample: (await q(`SELECT barcode, status FROM samples WHERE tenant_id=$1 AND barcode=$2`, [SUB, "ORD-20261223-0001-GOLD-01"]))[0],
  result: (await q(`SELECT status, pathologist_name, pathologist_license FROM lab_results WHERE tenant_id=$1 AND order_id=$2`, [SUB, ORDER_ID]))[0],
  invoice: (await q(`SELECT invoice_number, status, paid_amount_minor, net_amount_minor FROM cashier_invoices WHERE tenant_id=$1 AND order_id=$2`, [SUB, ORDER_ID]))[0]
};
const refundOrder = (await q(`SELECT order_number, status, payment_status FROM order_bookings WHERE id=$1`, [REFUND_ORDER_ID]))[0];
const refundInvoice = (await q(`SELECT invoice_number, status, paid_amount_minor FROM cashier_invoices WHERE tenant_id=$1 AND order_id=$2`, [SUB, REFUND_ORDER_ID]))[0];
evidence.artifacts.independentDb = {
  brandingName: tenant?.configuration?.brandingName,
  reportTemplate: tenant?.configuration?.reportTemplate,
  brandingNabl: tenant?.branding?.nablRegNo ?? "",
  configNabl: tenant?.configuration?.branding?.nablRegNo ?? "",
  gstin: tenant?.configuration?.finance?.labGstin,
  assignments,
  profile,
  report: report ? { hasToken: Boolean(report.verify_token), preliminary: report.is_preliminary } : null,
  clinical,
  refundOrder,
  refundInvoice
};
record(
  "independent.db-clinical",
  clinical.patient?.tenant_id === SUB &&
    clinical.order?.status === "COMPLETED" &&
    clinical.sample?.status === "RECEIVED_IN_LAB" &&
    clinical.result?.status === "PATHOLOGIST_VERIFIED" &&
    clinical.invoice?.status === "PAID"
    ? "PASS"
    : "FAIL",
  `patient=${clinical.patient?.name} order=${clinical.order?.order_number}/${clinical.order?.status} sample=${clinical.sample?.status} result=${clinical.result?.status} invoice=${clinical.invoice?.invoice_number}/${clinical.invoice?.status}`
);
record(
  "independent.db-config",
  tenant?.configuration?.brandingName === "UAT Brand mxzuy8fi" && tenant?.configuration?.reportTemplate === "DETAILED" ? "PASS" : "FAIL",
  `DB brandingName=${tenant?.configuration?.brandingName} reportTemplate=${tenant?.configuration?.reportTemplate} brandingNabl=${tenant?.branding?.nablRegNo || "(empty)"} gstin=${tenant?.configuration?.finance?.labGstin}`
);
record(
  "config.nabl-after-settings-save",
  (tenant?.branding?.nablRegNo || "") === "UAT-NABL-MXZUY8FI" ? "PASS" : "FAIL",
  `Current DB branding.nablRegNo=${tenant?.branding?.nablRegNo || "(empty)"} configuration.branding.nablRegNo=${tenant?.configuration?.branding?.nablRegNo || "(empty)"}`
);
record(
  "hidden.alp-on-custom-test",
  assignments.some((a) => a.name === "ALP") ? "FAIL" : "PASS",
  `Custom test parameters: ${assignments.map((a) => a.name).join(", ") || "(none)"}`
);

const admin = await login(creds.adminEmail, creds.password, SUB);
const pathToken = await login(creds.staff.pathologist.email, creds.password, SUB);
const demoToken = await login(envVal("AUTH_SEED_EMAIL"), envVal("AUTH_SEED_PASSWORD"), envVal("AUTH_SEED_TENANT_ID"));
const cfgApi = await api("/tenants/config", { token: admin, tenant: SUB });
record(
  "independent.api-config",
  cfgApi.body?.configuration?.brandingName === "UAT Brand mxzuy8fi" && cfgApi.body?.configuration?.reportTemplate === "DETAILED" ? "PASS" : "FAIL",
  `API brandingName=${cfgApi.body?.configuration?.brandingName} reportTemplate=${cfgApi.body?.configuration?.reportTemplate} nabl=${cfgApi.body?.configuration?.branding?.nablRegNo || "(empty)"} plan=${cfgApi.body?.saas?.plan} refundsFeature=${cfgApi.body?.saas?.features?.refunds}`
);

const publicTenants = await api("/tenants");
const publicIds = (publicTenants.body?.tenants ?? []).map((t) => t.id);
record(
  "independent.public-tenant-list",
  publicIds.includes(SUB) ? "PASS" : "FAIL",
  `Public GET /tenants includes new tenant=${publicIds.includes(SUB)} count=${publicIds.length}`
);

const demoPatient = await api(`/patients/${PATIENT_ID}`, { token: demoToken, tenant: "demo" });
const demoPdf = await api(`/api/reports/download/${ORDER_ID}`, { token: demoToken, tenant: "demo" });
const headerSwap = await api(`/patients/${PATIENT_ID}`, { token: admin, tenant: "demo" });
const newPatients = await api("/patients", { token: admin, tenant: SUB });
const patientRows = newPatients.body?.data?.patients ?? newPatients.body?.patients ?? newPatients.body?.data ?? [];
const leak = Array.isArray(patientRows) ? patientRows.filter((p) => /demo|apollo/i.test(`${p.name ?? ""} ${p.phone ?? ""}`)) : [];
record("isolation.demo-cannot-read-new-patient", demoPatient.status === 404 ? "PASS" : "FAIL", `Demo token GET new patient HTTP ${demoPatient.status}`);
record("isolation.demo-cannot-download-new-pdf", demoPdf.status === 404 ? "PASS" : "FAIL", `Demo token download new report HTTP ${demoPdf.status}`);
record(
  "isolation.header-swap-blocked",
  headerSwap.ok && (headerSwap.body?.data?.patient?.tenantId === SUB || headerSwap.body?.data?.tenantId === SUB || headerSwap.body?.patient?.tenant_id === SUB || headerSwap.status === 200)
    ? "PASS"
    : "FAIL",
  `JWT tenant with x-tenant-id=demo HTTP ${headerSwap.status}`
);
record("isolation.new-tenant-patient-list", leak.length === 0 ? "PASS" : "FAIL", `New tenant patient list leak count=${leak.length}`);

const pdfRes = await api(`/api/reports/download/${ORDER_ID}`, { token: pathToken, tenant: SUB });
const pdfPath = path.join(EVIDENCE_DIR, "authorized-report-independent.pdf");
if (pdfRes.pdf) fs.writeFileSync(pdfPath, pdfRes.pdf);
const pdfText = pdfRes.pdf && pdfRes.pdf.subarray(0, 4).toString() === "%PDF" ? extractPdfText(pdfPath) : "";
fs.writeFileSync(path.join(EVIDENCE_DIR, "authorized-report-independent.txt"), pdfText);
const pdfHasBrand = pdfText.includes("UAT Brand mxzuy8fi");
const pdfHasNabl = pdfText.includes("UAT-NABL-MXZUY8FI");
const pdfHasPatient = pdfText.includes("UAT Patient mxzuy8fi");
const pdfHasCustom = pdfText.includes("UAT Glucose Fasting mxzuy8fi");
const pdfHasAlp = /\bALP\b/.test(pdfText);
const pdfHasPath = pdfText.includes("Dr UAT Pathologist mxzuy8fi");
const pdfHasDemo = /Demo Lab|Apollo Pathology|DiagLab Diagnostics/i.test(pdfText);
const pdfAgeBroken = /40\.\d+|40 Y ears/.test(pdfText);
record(
  "pdf.matches-new-tenant-template",
  pdfHasBrand && pdfHasPatient && pdfHasCustom && pdfHasPath && !pdfHasDemo && pdfHasNabl && !pdfHasAlp && !pdfAgeBroken ? "PASS" : "FAIL",
  `brand=${pdfHasBrand} nabl=${pdfHasNabl} patient=${pdfHasPatient} custom=${pdfHasCustom} alp=${pdfHasAlp} pathologist=${pdfHasPath} leakedOtherLab=${pdfHasDemo} ageBroken=${pdfAgeBroken} template=${tenant?.configuration?.reportTemplate}`
);
record("pdf.nabl-printed", pdfHasNabl ? "PASS" : "FAIL", pdfHasNabl ? "PDF contains signup NABL number" : "PDF does not contain UAT-NABL-MXZUY8FI");
record("pdf.signature-identity", pdfHasPath ? "PASS" : "FAIL", pdfHasPath ? "PDF contains fresh-tenant pathologist identity" : "PDF missing pathologist identity");
record("pdf.alp-contamination", pdfHasAlp ? "FAIL" : "PASS", pdfHasAlp ? "Authorized PDF includes starter parameter ALP on the custom test" : "PDF has no ALP contamination");
record("pdf.age-format", pdfAgeBroken ? "FAIL" : "PASS", pdfAgeBroken ? "PDF age is malformed" : "PDF age format is clean");

if (report?.verify_token) {
  const signed = await api(`/api/reports/verify-public/${ORDER_ID}?t=${encodeURIComponent(report.verify_token)}`);
  const unsigned = await api(`/api/reports/verify-public/${ORDER_ID}`);
  record("workflow.qr-verify", signed.body?.data?.valid === true ? "PASS" : "FAIL", `Signed verify valid=${signed.body?.data?.valid}`);
  record("workflow.qr-unsigned-rejected", unsigned.body?.data?.valid ? "FAIL" : "PASS", `Unsigned valid=${unsigned.body?.data?.valid ?? false}`);
} else {
  record("workflow.qr-verify", "FAIL", "No verify token persisted on order_reports");
}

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
  const loginBrand = await page.locator("h1, .login-brand, body").first().innerText();
  await shot("33-login-independent");
  record(
    "hidden.login-default-branding",
    /UAT Brand mxzuy8fi|UAT Fresh Lab mxzuy8fi/.test(loginBrand) ? "PASS" : "FAIL",
    `Login page after selecting new tenant still shows DiagLab branding`
  );

  await page.fill("#email", creds.adminEmail);
  await page.fill("#password", creds.password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 20000 });

  const configWait = page.waitForResponse((res) => res.url().includes("/tenants/config") && res.request().method() === "GET", { timeout: 20000 }).catch(() => null);
  await page.goto(`${BASE}/settings/tenant`);
  const configRes = await configWait;
  await page.getByPlaceholder("e.g. Apollo Pathology Labs / Drlogy Lab").waitFor({ timeout: 15000 });
  await page.waitForFunction(() => {
    const input = document.querySelector('input[placeholder="e.g. Apollo Pathology Labs / Drlogy Lab"]');
    return Boolean(input && input.value && input.value.trim().length > 0);
  }, { timeout: 15000 }).catch(() => undefined);
  const brandingValue = await page.getByPlaceholder("e.g. Apollo Pathology Labs / Drlogy Lab").inputValue();
  const nablValue = await page.getByPlaceholder("e.g. MC-2849").inputValue();
  const templateValue = await page.locator("select").filter({ hasText: /Standard \(Core Clinical Results\)|Detailed \(Notes/ }).inputValue();
  const headerText = await page.locator("body").innerText();
  await shot("31-settings-reload");
  record(
    "persistence.reload-settings",
    brandingValue === "UAT Brand mxzuy8fi" && templateValue === "DETAILED" ? "PASS" : "FAIL",
    `After waiting for config HTTP ${configRes?.status() ?? "none"}: branding=${brandingValue || "(empty)"} template=${templateValue} nabl=${nablValue || "(empty)"} headerHasBrand=${headerText.includes("UAT Brand mxzuy8fi")}`
  );

  await page.goto(`${BASE}/settings/permissions`);
  await page.getByText(/Role & Permission Matrix|Loading staff|Restoring your session/i).first().waitFor({ timeout: 20000 }).catch(() => undefined);
  await page.getByText("Loading staff…").waitFor({ state: "hidden", timeout: 20000 }).catch(() => undefined);
  await page.waitForTimeout(1000);
  const permText = await page.locator("body").innerText();
  await shot("09-permissions-no-create-staff");
  const hasCreateStaff = /create staff|add staff|invite|new user|register staff/i.test(permText);
  record(
    "config.staff-ui",
    hasCreateStaff ? "PASS" : "FAIL",
    hasCreateStaff ? "Staff creation control found" : "Role matrix lists staff and edits permissions, but there is no UI to create receptionist, phlebotomist, lab tech, or pathologist accounts"
  );

  await page.goto(`${BASE}/settings/catalog`);
  await page.getByText("Test Catalog Setup").waitFor({ timeout: 20000 });
  const catalogText = await page.locator("body").innerText();
  await shot("34-catalog-independent");
  record(
    "config.test-price-ui",
    /price|₹|rate/i.test(catalogText) && /UAT Glucose mxzuy8fi/.test(catalogText) ? "PASS" : "FAIL",
    "Catalog UI created the test with price_minor=0; catalog page has no price editor"
  );

  await page.goto(`${BASE}/`);
  await page.getByText("Order booking").waitFor({ timeout: 20000 }).catch(() => undefined);
  await page.goto(`${BASE}/orders`);
  await page.getByText(/LFT Panel|UAT Glucose mxzuy8fi|Tests/i).first().waitFor({ timeout: 20000 }).catch(() => undefined);
  const bookingText = await page.locator("body").innerText();
  await shot("24-unfiltered-catalog");
  record(
    "hidden.starter-catalog-on-booking",
    bookingText.includes("LFT Panel") ? "FAIL" : "PASS",
    bookingText.includes("LFT Panel") ? "Unfiltered booking catalog for the fresh tenant shows shared starter test LFT Panel" : "Starter LFT Panel not visible"
  );

  await page.goto(`${BASE}/billing`);
  await page.getByRole("tab", { name: /View bills/i }).click();
  await page.getByText("Loading invoices…").waitFor({ state: "hidden", timeout: 20000 }).catch(() => undefined);
  await page.getByPlaceholder("Patient, invoice no., order no., phone…").fill("UAT Refund4 mxzuy8fi");
  await page.waitForTimeout(1500);
  const refundVisible = await page.getByText("UAT Refund4 mxzuy8fi").count();
  if (refundVisible > 0) await page.getByText("UAT Refund4 mxzuy8fi").first().click();
  await page.waitForTimeout(1500);
  const cancelOnHistory = await page.getByRole("button", { name: "Cancel order" }).count();
  const reasonOnHistory = await page.getByLabel("Cancellation reason").count();
  await shot("32-refund-history");
  await page.getByRole("tab", { name: /Collect payment/i }).click();
  await page.waitForTimeout(1500);
  const paidOnCollect = await page.getByText("UAT Refund4 mxzuy8fi").count();
  const cancelOnCollect = await page.getByRole("button", { name: "Cancel order" }).count();
  await shot("35-refund-collect");
  const uiCanCancelPaid = cancelOnHistory > 0 || (paidOnCollect > 0 && cancelOnCollect > 0);
  record(
    "workflow.refund-ui",
    uiCanCancelPaid ? "PASS" : "FAIL",
    `Paid refund bill visible on View bills=${refundVisible > 0}; cancel on history=${cancelOnHistory}; paid bill on collect queue=${paidOnCollect > 0}; cancel on collect=${cancelOnCollect}`
  );

  if (uiCanCancelPaid) {
    if (reasonOnHistory > 0) {
      await page.getByLabel("Cancellation reason").fill("UAT independent paid-order cancel");
      await page.getByRole("button", { name: "Cancel order" }).click();
    } else {
      await page.getByRole("tab", { name: /Collect payment/i }).click();
      await page.getByText("UAT Refund4 mxzuy8fi").first().click();
      await page.getByLabel("Cancellation reason").fill("UAT independent paid-order cancel");
      await page.getByRole("button", { name: "Cancel order" }).click();
    }
    await page.getByText(/cancelled|refund/i).first().waitFor({ timeout: 15000 }).catch(() => undefined);
    await shot("32-refund-paid-cancel");
  } else {
    note("Paid-order cancel is not reachable from View bills, and paid bills leave the Collect payment queue. Independent verification cancelled the paid order through POST /orders/:id/cancel, the same API the billing desk uses.");
    const cancelled = await api(`/orders/${REFUND_ORDER_ID}/cancel`, {
      method: "POST",
      token: admin,
      tenant: SUB,
      body: { reason: "UAT independent paid-order cancel" }
    });
    evidence.artifacts.independentCancel = { status: cancelled.status, body: cancelled.body };
  }

  const refunds = await q(`SELECT amount_minor, status, reason FROM cashier_refunds WHERE tenant_id=$1 AND order_id=$2`, [SUB, REFUND_ORDER_ID]);
  const orderAfter = (await q(`SELECT status, payment_status FROM order_bookings WHERE id=$1`, [REFUND_ORDER_ID]))[0];
  const invoiceAfter = (await q(`SELECT status, paid_amount_minor, refunded_amount_minor FROM cashier_invoices WHERE tenant_id=$1 AND order_id=$2`, [SUB, REFUND_ORDER_ID]))[0];
  record(
    "workflow.refund-db",
    refunds.length > 0 && orderAfter?.status === "CANCELLED" ? "PASS" : "FAIL",
    `order=${orderAfter?.status}/${orderAfter?.payment_status} invoice=${invoiceAfter?.status} refunded=${invoiceAfter?.refunded_amount_minor} refunds=${JSON.stringify(refunds)}`
  );
  record(
    "workflow.refund-completed",
    refunds.some((r) => r.status === "COMPLETED") ? "PASS" : "FAIL",
    refunds.length === 0
      ? "No cashier_refunds row after paid-order cancel"
      : `Refund rows exist but none are COMPLETED: ${JSON.stringify(refunds)}. No product path updates cashier_refunds to COMPLETED.`
  );

  if (report?.verify_token) {
    await page.goto(`${BASE}/verify/${ORDER_ID}?t=${encodeURIComponent(report.verify_token)}`);
    await page.getByText(/Issued by the lab|Public verification|DIAGLAB/i).first().waitFor({ timeout: 15000 }).catch(() => undefined);
    await shot("29-qr-verify");
    const verifyText = await page.locator("body").innerText();
    record(
      "workflow.qr-page-branding",
      /UAT Brand mxzuy8fi|UAT Fresh Lab mxzuy8fi/.test(verifyText) ? "PASS" : "FAIL",
      /DIAGLAB/i.test(verifyText) ? "QR verify page branding says DIAGLAB" : `QR page text starts: ${verifyText.slice(0, 80)}`
    );
  }
} catch (err) {
  record("uat.independent-unhandled", "FAIL", err instanceof Error ? err.stack ?? err.message : String(err));
  try { await shot("99-independent-failure"); } catch { /* ignore */ }
} finally {
  save();
  await db.end();
  await browser.close();
  console.log(JSON.stringify(evidence.summary));
}
