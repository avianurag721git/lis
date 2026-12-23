import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const API = "http://127.0.0.1:5000";
const BASE = "http://127.0.0.1:5173";
const EVIDENCE_DIR = path.join(ROOT, "docs", "engineering", "fresh-tenant-uat", "UAT-FT-20261223-mxzuy8fi");
const creds = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, "credentials.local.json"), "utf8"));
const evidence = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, "evidence.json"), "utf8"));
const SUBDOMAIN = creds.subdomain;
const PASSWORD = creds.password;
const STAFF = creds.staff;
const ORDER_ID = "6e631521-decc-4917-96c5-58af98758e3c";
const TEST_ID = "f72f89ab-2a18-4ae1-8731-33103707212c";
const PATIENT = "UAT Patient mxzuy8fi";
const PARAM_NAME = "UAT Glucose Fasting mxzuy8fi";
const TEST_NAME = "UAT Glucose mxzuy8fi";
const BRANDING_NAME = "UAT Brand mxzuy8fi";
const NABL = "UAT-NABL-MXZUY8FI";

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
const login = async (email) => {
  const res = await api("/auth/login", { method: "POST", tenant: SUBDOMAIN, body: { email, password: PASSWORD } });
  if (!res.ok) throw new Error(`login ${email} ${res.status}`);
  return res.body.accessToken;
};
const uiLogin = async (page, email) => {
  await page.context().clearCookies();
  await page.goto(`${BASE}/login`);
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto(`${BASE}/login`);
  await page.waitForSelector("#tenantId:not([disabled])", { timeout: 20000 });
  await page.selectOption("#tenantId", SUBDOMAIN);
  await page.fill("#email", email);
  await page.fill("#password", PASSWORD);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL((url) => !url.pathname.includes("/login"), { timeout: 20000 });
};
const shot = async (page, name) => {
  const file = path.join(EVIDENCE_DIR, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  evidence.artifacts[name] = file;
};
const extractPdfText = (pdfPath) => {
  const py = `from pypdf import PdfReader\nreader = PdfReader(r'''${pdfPath.replace(/\\/g, "\\\\")}''')\nprint("\\n".join((p.extract_text() or "") for p in reader.pages))`;
  const result = spawnSync("python", ["-c", py], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return result.stdout;
};

const run = async () => {
  const env = fs.readFileSync(path.join(ROOT, "backend", ".env"), "utf8");
  const url = env.split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL=")).slice(13).trim();
  const db = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await db.connect();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  try {
    const sample = (await q(`SELECT status FROM samples WHERE tenant_id=$1 AND barcode=$2`, [SUBDOMAIN, "ORD-20261223-0001-GOLD-01"]))[0];
    record(
      "workflow.sample-db",
      sample?.status === "RECEIVED_IN_LAB" ? "PASS" : "FAIL",
      `Re-read after receiving desk settled: ORD-20261223-0001-GOLD-01=${sample?.status}`
    );
    note("The receiving check ran before the rapid-scan mutation finished; the later database re-read is the persistence result.");

    const cfgRow = (await q(`SELECT configuration, branding FROM saas_tenants WHERE id=$1`, [SUBDOMAIN]))[0];
    record(
      "config.nabl-after-settings-save",
      cfgRow.branding?.nablRegNo === NABL ? "PASS" : "FAIL",
      `After settings save, branding.nablRegNo=${cfgRow.branding?.nablRegNo || "(empty)"}`
    );

    await uiLogin(page, STAFF.labtech.email);
    await page.goto(`${BASE}/lab-results`);
    await page.getByText("Loading...").waitFor({ state: "hidden", timeout: 30000 }).catch(() => undefined);
    await page.getByLabel("Department").selectOption("");
    const pendingSelect = page.getByLabel("Pending result");
    await pendingSelect.locator("option", { hasText: PATIENT }).first().waitFor({ state: "attached", timeout: 30000 });
    const pendingValue = await pendingSelect.locator("option", { hasText: PATIENT }).first().getAttribute("value");
    await pendingSelect.selectOption(pendingValue);
    const rows = page.locator("table tbody tr");
    const rowCount = await rows.count();
    for (let i = 0; i < rowCount; i++) {
      const inputs = rows.nth(i).locator("input:not([disabled])");
      if ((await inputs.count()) > 0) await inputs.first().fill("92");
    }
    await page.getByRole("button", { name: "Save draft" }).click();
    await page.waitForTimeout(800);
    await page.getByRole("button", { name: "Technician approve" }).click();
    await page.getByText(/sent to pathologist queue/i).first().waitFor({ timeout: 30000 });
    await shot(page, "27-results-approved");
    record("workflow.results-ui", "PASS", "Technician entered 92 and approved the custom analyte");

    await uiLogin(page, STAFF.pathologist.email);
    await page.goto(`${BASE}/pathologist`);
    await page.locator(".pathologist-queue-item button.linkish", { hasText: PATIENT }).first().click();
    await page.getByRole("button", { name: /Approve & E-Sign/i }).click();
    await page.getByText(/Verified/i).first().waitFor({ timeout: 45000 });
    await shot(page, "28-pathologist-verified");
    const results = await q(`SELECT status, pathologist_name, pathologist_license FROM lab_results WHERE tenant_id=$1 AND order_id=$2`, [SUBDOMAIN, ORDER_ID]);
    record(
      "workflow.pathologist-db",
      results.some((r) => String(r.status).includes("PATHOLOGIST")) ? "PASS" : "FAIL",
      `lab_results: ${results.map((r) => `${r.status}/${r.pathologist_name ?? "-"}`).join(", ")}`
    );

    const pathToken = await login(STAFF.pathologist.email);
    const generated = await api(`/api/reports/generate/${ORDER_ID}`, { method: "POST", token: pathToken, tenant: SUBDOMAIN });
    const verifyUrl = generated.body?.data?.report?.verifyUrl ?? "";
    const verifyToken = verifyUrl ? new URL(verifyUrl, "http://localhost").searchParams.get("t") : "";
    record("workflow.report-generate", generated.ok && verifyToken ? "PASS" : "FAIL", generated.ok ? "Report generated with verify token" : `Generate failed ${generated.status} ${JSON.stringify(generated.body)}`);

    const pdfRes = await api(`/api/reports/download/${ORDER_ID}`, { token: pathToken, tenant: SUBDOMAIN });
    const pdfPath = path.join(EVIDENCE_DIR, "authorized-report.pdf");
    if (pdfRes.pdf) fs.writeFileSync(pdfPath, pdfRes.pdf);
    const pdfText = pdfRes.pdf && pdfRes.pdf.subarray(0, 4).toString() === "%PDF" ? extractPdfText(pdfPath) : "";
    fs.writeFileSync(path.join(EVIDENCE_DIR, "authorized-report.txt"), pdfText);
    evidence.artifacts.pdfTextPreview = pdfText.slice(0, 3500);
    const cfg = (await q(`SELECT configuration, branding FROM saas_tenants WHERE id=$1`, [SUBDOMAIN]))[0];
    const pdfHasBrand = pdfText.includes(cfg.configuration.brandingName);
    const pdfHasNabl = pdfText.includes(NABL);
    const pdfHasPatient = pdfText.includes(PATIENT);
    const pdfHasTest = pdfText.includes(TEST_NAME) || pdfText.includes(PARAM_NAME) || pdfText.includes("92");
    const pdfHasDemo = /Demo Lab|Apollo Pathology|DiagLab Diagnostics/i.test(pdfText);
    const pdfHasPath = pdfText.includes("Dr UAT Pathologist mxzuy8fi") || pdfText.includes("UAT-LIC-MXZUY8FI");
    const pdfHasGstin = pdfText.includes("27AABCT1332L000");
    record(
      "pdf.matches-new-tenant-template",
      pdfHasBrand && pdfHasPatient && pdfHasTest && !pdfHasDemo ? "PASS" : "FAIL",
      `template=${cfg.configuration.reportTemplate} brand=${pdfHasBrand} nabl=${pdfHasNabl} patient=${pdfHasPatient} testOrValue=${pdfHasTest} pathologist=${pdfHasPath} leakedOtherLab=${pdfHasDemo} defaultGstin=${pdfHasGstin}`
    );
    record("pdf.signature-identity", pdfHasPath ? "PASS" : "FAIL", pdfHasPath ? "PDF contains fresh-tenant pathologist identity" : "PDF missing pathologist identity");
    record("pdf.nabl-printed", pdfHasNabl ? "PASS" : "FAIL", pdfHasNabl ? "PDF contains the signup NABL number" : "PDF does not contain UAT-NABL-MXZUY8FI");
    if (pdfHasGstin) record("pdf.default-gstin", "FAIL", "PDF contains hardcoded default GSTIN 27AABCT1332L000");

    if (verifyToken) {
      await page.goto(`${BASE}/verify/${ORDER_ID}?t=${encodeURIComponent(verifyToken)}`);
      await page.waitForTimeout(1500);
      await shot(page, "29-qr-verify");
      const verifyApi = await api(`/api/reports/verify-public/${ORDER_ID}?t=${encodeURIComponent(verifyToken)}`);
      const unsigned = await api(`/api/reports/verify-public/${ORDER_ID}`);
      record("workflow.qr-verify", verifyApi.body?.data?.valid === true ? "PASS" : "FAIL", `Signed verify valid=${verifyApi.body?.data?.valid}`);
      record("workflow.qr-unsigned-rejected", unsigned.body?.data?.valid ? "FAIL" : "PASS", `Unsigned valid=${unsigned.body?.data?.valid ?? false}`);
    } else {
      record("workflow.qr-verify", "FAIL", "No verify token");
    }

    const reception = await login(STAFF.receptionist.email);
    const booked = await api("/orders/book", {
      method: "POST",
      token: reception,
      tenant: SUBDOMAIN,
      body: {
        patient: { name: "UAT Refund2 mxzuy8fi", mobile: "9513729070", gender: "FEMALE", ageYears: 29 },
        collectionType: "WALK_IN",
        items: [{ itemType: "TEST", testId: TEST_ID, quantity: 1 }]
      }
    });
    const refundOrderId = booked.body?.data?.order?.id;
    const bill = await api(`/cashier/orders/${refundOrderId}`, { token: reception, tenant: SUBDOMAIN });
    const due = bill.body?.data?.bill?.dueAmountMinor;
    const paid = await api(`/cashier/orders/${refundOrderId}/pay`, {
      method: "POST",
      token: reception,
      tenant: SUBDOMAIN,
      headers: { "Idempotency-Key": "UAT-FT-20261223-mxzuy8fi-refund2-pay" },
      body: { amountMinor: due, method: "CASH" }
    });
    evidence.artifacts.refundPayRetry = { due, status: paid.status, message: paid.body?.message ?? paid.body };
    const admin = await login(creds.adminEmail);
    await uiLogin(page, creds.adminEmail);
    await page.goto(`${BASE}/billing`);
    await page.getByRole("tab", { name: /View bills/i }).click();
    await page.getByText("UAT Refund2 mxzuy8fi").first().click();
    await page.getByLabel("Cancellation reason").fill("UAT refund retry UAT-FT-20261223-mxzuy8fi");
    await page.getByRole("button", { name: "Cancel order" }).click();
    await page.waitForTimeout(2000);
    await shot(page, "30-refund-retry");
    const refunds = await q(`SELECT amount_minor, status FROM cashier_refunds WHERE tenant_id=$1 AND order_id=$2`, [SUBDOMAIN, refundOrderId]);
    const refundOrder = (await q(`SELECT status, payment_status FROM order_bookings WHERE id=$1`, [refundOrderId]))[0];
    record(
      "workflow.refund-db",
      refunds.length > 0 && refundOrder?.status === "CANCELLED" ? "PASS" : "FAIL",
      `payHttp=${paid.status} due=${due} order=${refundOrder?.status}/${refundOrder?.payment_status} refunds=${JSON.stringify(refunds)}`
    );

    await uiLogin(page, creds.adminEmail);
    await page.goto(`${BASE}/settings/tenant`);
    await page.getByPlaceholder("e.g. Apollo Pathology Labs / Drlogy Lab").waitFor({ timeout: 15000 });
    const brandingValue = await page.getByPlaceholder("e.g. Apollo Pathology Labs / Drlogy Lab").inputValue();
    const templateValue = await page.locator("select").filter({ hasText: /Standard \(Core Clinical Results\)|Detailed \(Notes/ }).inputValue();
    const nablValue = await page.getByPlaceholder("e.g. MC-2849").inputValue();
    await shot(page, "31-settings-reload");
    record(
      "persistence.reload-settings",
      brandingValue === BRANDING_NAME && templateValue === "DETAILED" ? "PASS" : "FAIL",
      `Reload branding=${brandingValue} template=${templateValue} nabl=${nablValue || "(empty)"}`
    );
  } catch (err) {
    record("uat.finish-unhandled", "FAIL", err instanceof Error ? err.stack ?? err.message : String(err));
    try { await shot(page, "99-finish-failure"); } catch { /* ignore */ }
  } finally {
    evidence.finishedAt = new Date().toISOString();
    save();
    await db.end().catch(() => undefined);
    await browser.close().catch(() => undefined);
    console.log(JSON.stringify(evidence.summary));
  }
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
