/**
 * Continues UAT-FT-20261223-mxzuy8fi on the already provisioned fresh tenant.
 * The first pass stopped because tenant-settings labels are not associated with inputs.
 */
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const API = "http://127.0.0.1:5000";
const BASE = "http://127.0.0.1:5173";
const EXECUTION_ID = "UAT-FT-20261223-mxzuy8fi";
const EVIDENCE_DIR = path.join(ROOT, "docs", "engineering", "fresh-tenant-uat", EXECUTION_ID);
const creds = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, "credentials.local.json"), "utf8"));
const evidence = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, "evidence.json"), "utf8"));

const SUBDOMAIN = creds.subdomain;
const PASSWORD = creds.password;
const ADMIN_EMAIL = creds.adminEmail;
const STAFF = creds.staff;
const stamp = "mxzuy8fi";
const BRANDING_NAME = `UAT Brand ${stamp}`;
const NABL = `UAT-NABL-${stamp.toUpperCase()}`;
const ADDRESS = `UAT Street ${stamp}, Independent City`;
const DEPT_NAME = `UAT Chemistry ${stamp}`;
const TEST_NAME = `UAT Glucose ${stamp}`;
const TEST_CODE = `UATG${stamp}`;
const PARAM_NAME = `UAT Glucose Fasting ${stamp}`;
const PATIENT = evidence.identities.patient;
const REFUND_PATIENT = evidence.identities.refundPatient;
const PATHOLOGIST_PROFILE = {
  fullName: `Dr UAT Pathologist ${stamp}`,
  medicalLicenseNumber: `UAT-LIC-${stamp.toUpperCase()}`
};

const record = (id, status, detail, extra = {}) => {
  const row = { id, status, detail, at: new Date().toISOString(), ...extra };
  evidence.checks = evidence.checks.filter((c) => c.id !== id);
  evidence.failures = evidence.failures.filter((c) => c.id !== id);
  evidence.checks.push(row);
  if (status === "FAIL") evidence.failures.push(row);
  console.log(`[${status}] ${id}: ${detail}`);
  return row;
};

const note = (text) => {
  if (!evidence.notes.includes(text)) evidence.notes.push(text);
  console.log(`[NOTE] ${text}`);
};

const saveEvidence = () => {
  evidence.updatedAt = new Date().toISOString();
  evidence.summary = {
    pass: evidence.checks.filter((c) => c.status === "PASS").length,
    fail: evidence.checks.filter((c) => c.status === "FAIL").length,
    total: evidence.checks.length
  };
  fs.writeFileSync(path.join(EVIDENCE_DIR, "evidence.json"), JSON.stringify(evidence, null, 2));
};

const loadDatabaseUrl = () => {
  const text = fs.readFileSync(path.join(ROOT, "backend", ".env"), "utf8");
  const line = text.split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL="));
  return line.slice("DATABASE_URL=".length).trim();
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
  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("application/pdf")) {
    return { ok: res.ok, status: res.status, pdf: Buffer.from(await res.arrayBuffer()), body: null };
  }
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { ok: res.ok, status: res.status, body: json, text };
};

const login = async (tenant, email, password = PASSWORD) => {
  const res = await api("/auth/login", { method: "POST", tenant, body: { email, password } });
  if (!res.ok || !res.body?.accessToken) {
    throw new Error(`Login failed for ${email} @ ${tenant}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return { token: res.body.accessToken, user: res.body.user };
};

const uiLogin = async (page, tenant, email, password = PASSWORD) => {
  await page.context().clearCookies();
  await page.goto(`${BASE}/login`);
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.goto(`${BASE}/login`);
  await page.waitForSelector("#tenantId");
  await page.selectOption("#tenantId", tenant);
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL((url) => !url.pathname.includes("/login"), { timeout: 20_000 });
};

const shot = async (page, name) => {
  const file = path.join(EVIDENCE_DIR, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  evidence.artifacts[name] = file;
};

const extractPdfText = (pdfPath) => {
  const py = `
from pypdf import PdfReader
reader = PdfReader(r'''${pdfPath.replace(/\\/g, "\\\\")}''')
print("\\n".join((page.extract_text() or "") for page in reader.pages))
`;
  const result = spawnSync("python", ["-c", py], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`pypdf failed: ${result.stderr || result.stdout}`);
  return result.stdout;
};

const step = async (id, fn) => {
  try {
    await fn();
  } catch (err) {
    record(id, "FAIL", err instanceof Error ? err.message : String(err));
  }
};

const run = async () => {
  evidence.continuedAt = new Date().toISOString();
  evidence.checks = evidence.checks.filter((c) => c.id !== "uat.unhandled");
  evidence.failures = evidence.failures.filter((c) => c.id !== "uat.unhandled");
  note("Continuation started after the first pass stopped on unlabeled tenant-settings fields.");

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const db = new pg.Client({ connectionString: loadDatabaseUrl(), ssl: { rejectUnauthorized: false } });
  await db.connect();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;

  let customTest = null;
  let customParam = null;
  let orderId = "";
  let barcode = "";
  let patientId = "";

  try {
    const admin = await login(SUBDOMAIN, ADMIN_EMAIL);
    const cfgNow = await api("/tenants/config", { token: admin.token, tenant: SUBDOMAIN });
    const finance = cfgNow.body?.configuration?.finance ?? {};
    evidence.artifacts.defaultFinance = finance;
    record(
      "hidden.default-gstin",
      finance.labGstin === "27AABCT1332L000" ? "FAIL" : "PASS",
      `New tenant finance.labGstin=${finance.labGstin || "(empty)"} gst=${finance.defaultGstPercent}`
    );

    await uiLogin(page, SUBDOMAIN, ADMIN_EMAIL);
    const loginBrand = await page.locator(".login-brand__title").textContent().catch(() => "");
    // already logged in; check public login branding separately
    await page.goto(`${BASE}/login`);
    await page.selectOption("#tenantId", SUBDOMAIN);
    await page.waitForTimeout(800);
    const brandTitle = (await page.locator(".login-brand__title").textContent())?.trim() ?? "";
    await shot(page, "05b-login-branding-after-select");
    record(
      "hidden.login-default-branding",
      brandTitle === "DiagLab" || brandTitle === "" ? "FAIL" : "PASS",
      `Login page brand title after selecting the new tenant: "${brandTitle}"`
    );

    await uiLogin(page, SUBDOMAIN, ADMIN_EMAIL);
    await page.goto(`${BASE}/settings/tenant`);
    await page.getByPlaceholder("e.g. Apollo Pathology Labs / Drlogy Lab").waitFor({ timeout: 20_000 });
    const unlabeled = await page.locator("label").evaluateAll((labels) =>
      labels.filter((l) => !l.htmlFor && !l.querySelector("input,select,textarea")).length
    );
    record(
      "config.settings-labels-unassociated",
      unlabeled > 0 ? "FAIL" : "PASS",
      `${unlabeled} tenant-settings labels are not associated with their inputs`
    );

    await page.getByPlaceholder("e.g. Apollo Pathology Labs / Drlogy Lab").fill(BRANDING_NAME);
    await page.getByPlaceholder("e.g. MC-2849").fill(NABL);
    await page.getByPlaceholder("100 Main Street, Suite 400, Mumbai / New York").fill(ADDRESS);
    await page.locator("select").filter({ hasText: "Standard (Core Clinical Results)" }).selectOption("DETAILED");
    await shot(page, "06-tenant-settings-before-save");
    await page.getByRole("button", { name: "Save Configuration" }).click();
    await page.getByText(/saved successfully/i).waitFor({ timeout: 15_000 });
    await shot(page, "07-tenant-settings-after-save");

    const configAfter = await api("/tenants/config", { token: admin.token, tenant: SUBDOMAIN });
    const cfg = configAfter.body?.configuration ?? {};
    evidence.artifacts.tenantConfig = {
      brandingName: cfg.brandingName,
      reportTemplate: cfg.reportTemplate,
      nablRegNo: cfg.branding?.nablRegNo,
      labHeaderAddress: cfg.branding?.labHeaderAddress
    };
    const dbConfig = await q(`SELECT branding, configuration FROM saas_tenants WHERE id = $1`, [SUBDOMAIN]);
    const persistedConfig = dbConfig[0]?.configuration ?? {};
    const persistedBranding = dbConfig[0]?.branding ?? persistedConfig.branding ?? {};
    record(
      "config.branding-template",
      cfg.brandingName === BRANDING_NAME && cfg.reportTemplate === "DETAILED" && cfg.branding?.nablRegNo === NABL
        ? "PASS"
        : "FAIL",
      `API config brandingName=${cfg.brandingName} reportTemplate=${cfg.reportTemplate} nabl=${cfg.branding?.nablRegNo}`
    );
    record(
      "config.db-persistence",
      persistedConfig.brandingName === BRANDING_NAME && persistedConfig.reportTemplate === "DETAILED"
        ? "PASS"
        : "FAIL",
      `DB configuration brandingName=${persistedConfig.brandingName} reportTemplate=${persistedConfig.reportTemplate} nabl=${persistedBranding.nablRegNo}`
    );

    await step("config.catalog-ui-create", async () => {
      await page.goto(`${BASE}/settings/catalog`);
      await page.getByPlaceholder("e.g. Hematology").fill(DEPT_NAME);
      await page.getByRole("button", { name: "Create Department" }).click();
      await page.getByText("Department created.").waitFor({ timeout: 15_000 });
      await page.getByPlaceholder("e.g. CBC").fill(TEST_NAME);
      await page.getByPlaceholder("TST_CBC").fill(TEST_CODE);
      await page.getByRole("button", { name: "Create Test Panel" }).click();
      await page.getByText(/Test created|created/i).first().waitFor({ timeout: 10_000 }).catch(() => undefined);
      await page.waitForTimeout(1000);
      await page.getByPlaceholder("e.g. Hemoglobin").fill(PARAM_NAME);
      await page.getByPlaceholder("g/dL").fill("mg/dL");
      await page.getByRole("button", { name: "Create Parameter" }).click();
      await page.waitForTimeout(1000);
      await page.getByLabel("1. Department").selectOption({ label: DEPT_NAME });
      await page.waitForTimeout(800);
      await page.getByLabel("2. Test Panel").selectOption({ label: new RegExp(TEST_NAME) });
      await page.getByLabel("Select Analyte").selectOption({ label: new RegExp(PARAM_NAME) });
      await page.getByRole("button", { name: "Assign Parameter to Test" }).click();
      await page.getByText("Assigned.").waitFor({ timeout: 10_000 });
      await page.getByLabel("3. Parameter for Step 5").selectOption({ label: new RegExp(PARAM_NAME) });
      await page.waitForTimeout(500);
      const rangeInputs = page.locator("table").filter({ hasText: "Normal min" }).locator("tbody input[type=number]");
      if ((await rangeInputs.count()) >= 4) {
        await rangeInputs.nth(2).fill("70");
        await rangeInputs.nth(3).fill("110");
        await page.getByRole("button", { name: "Save ranges" }).click();
        await page.waitForTimeout(1000);
      }
      await shot(page, "08-catalog-created");

      const customDept = await q(`SELECT id, name FROM departments WHERE tenant_id = $1 AND name = $2`, [
        SUBDOMAIN,
        DEPT_NAME
      ]);
      const tests = await q(`SELECT id, name, code, price_minor FROM tests WHERE tenant_id = $1 AND name = $2`, [
        SUBDOMAIN,
        TEST_NAME
      ]);
      const params = await q(`SELECT id, name, unit FROM parameters WHERE tenant_id = $1 AND name = $2`, [
        SUBDOMAIN,
        PARAM_NAME
      ]);
      customTest = tests[0] ?? null;
      customParam = params[0] ?? null;
      evidence.artifacts.customCatalog = { department: customDept[0], test: customTest, parameter: customParam };
      record(
        "config.catalog-ui-create",
        customDept.length === 1 && tests.length === 1 && params.length === 1 ? "PASS" : "FAIL",
        `UI catalog persisted dept=${customDept.length} test=${tests.length} param=${params.length}`
      );
    });

    if (!customTest) {
      const tests = await q(`SELECT id, name, code, price_minor FROM tests WHERE tenant_id = $1 AND name = $2`, [
        SUBDOMAIN,
        TEST_NAME
      ]);
      customTest = tests[0] ?? null;
    }
    if (!customParam) {
      const params = await q(`SELECT id, name, unit FROM parameters WHERE tenant_id = $1 AND name = $2`, [
        SUBDOMAIN,
        PARAM_NAME
      ]);
      customParam = params[0] ?? null;
    }

    const priceFields = await page.getByPlaceholder(/price/i).count();
    if (!customTest || Number(customTest.price_minor) === 0) {
      record(
        "config.test-price-ui",
        "FAIL",
        `Catalog UI created the test with price_minor=${customTest?.price_minor ?? "missing"}; catalog page price placeholders=${priceFields}`
      );
      if (customTest) {
        const priced = await api(`/catalog/tests/${customTest.id}`, {
          method: "PATCH",
          token: admin.token,
          tenant: SUBDOMAIN,
          body: { priceMinor: 45000, sampleType: "BLOOD", tubeColor: "GOLD" }
        });
        const pricedRow = await q(`SELECT price_minor FROM tests WHERE id = $1 AND tenant_id = $2`, [
          customTest.id,
          SUBDOMAIN
        ]);
        customTest.price_minor = pricedRow[0]?.price_minor;
        record(
          "config.test-price-api",
          priced.ok && Number(pricedRow[0]?.price_minor) === 45000 ? "PASS" : "FAIL",
          `PATCH /catalog/tests set price_minor=${pricedRow[0]?.price_minor}; UI has no price editor`
        );
        note("Test price was completed through the catalog API after the UI left the new test at 0.");
      }
    } else {
      record("config.test-price-ui", "PASS", `Test price persisted as ${customTest.price_minor}`);
    }

    if (customParam) {
      let ranges = await q(
        `SELECT gender, normal_min, normal_max FROM parameter_normal_ranges WHERE tenant_id = $1 AND parameter_id = $2`,
        [SUBDOMAIN, customParam.id]
      );
      if (ranges.length === 0) {
        const saved = await api(`/catalog/parameters/${customParam.id}/ranges`, {
          method: "PUT",
          token: admin.token,
          tenant: SUBDOMAIN,
          body: { rules: [{ gender: "ALL", ageMin: 0, ageMax: 120, normalMin: 70, normalMax: 110 }] }
        });
        ranges = await q(
          `SELECT gender, normal_min, normal_max FROM parameter_normal_ranges WHERE tenant_id = $1 AND parameter_id = $2`,
          [SUBDOMAIN, customParam.id]
        );
        record(
          "config.ranges",
          saved.ok && ranges.length > 0 ? "PASS" : "FAIL",
          saved.ok
            ? `Reference ranges persisted through catalog API after UI save left ${ranges.length} rules`
            : `Range save failed: ${saved.status}`
        );
        if (saved.ok) note("Reference ranges were confirmed/saved through the catalog API.");
      } else {
        record("config.ranges", "PASS", `Reference ranges persisted (${ranges.length} rules)`);
      }
      evidence.artifacts.ranges = ranges;
    }

    await page.goto(`${BASE}/settings/permissions`);
    await shot(page, "09-permissions-no-create-staff");
    const createStaffUi =
      (await page.getByRole("button", { name: /add staff|create user|invite|register staff/i }).count()) +
      (await page.getByLabel(/work email|staff email/i).count());
    record(
      "config.staff-ui",
      createStaffUi > 0 ? "PASS" : "FAIL",
      createStaffUi > 0
        ? "Staff creation controls are present"
        : "Role matrix lists staff and edits permissions, but there is no UI to create receptionist, phlebotomist, lab tech, or pathologist accounts"
    );

    for (const staff of Object.values(STAFF)) {
      const existing = await q(`SELECT id, role FROM auth_users WHERE tenant_id = $1 AND email = $2`, [
        SUBDOMAIN,
        staff.email
      ]);
      if (existing.length === 0) {
        const created = await api("/auth/register", {
          method: "POST",
          token: admin.token,
          tenant: SUBDOMAIN,
          body: { name: staff.name, email: staff.email, password: PASSWORD, role: staff.role }
        });
        const row = await q(`SELECT id, role FROM auth_users WHERE tenant_id = $1 AND email = $2`, [
          SUBDOMAIN,
          staff.email
        ]);
        record(
          `config.staff-api.${staff.role}`,
          created.ok && row.length === 1 ? "PASS" : "FAIL",
          created.ok
            ? `${staff.role} ${staff.email} persisted in auth_users`
            : `Register ${staff.role} failed: ${created.status} ${JSON.stringify(created.body)}`
        );
      } else {
        record(`config.staff-api.${staff.role}`, "PASS", `${staff.role} already persisted`);
      }
    }
    note("Staff accounts were created through POST /auth/register because the lab UI has no staff-creation screen.");

    await step("config.signature-profile", async () => {
      await uiLogin(page, SUBDOMAIN, STAFF.pathologist.email);
      await page.goto(`${BASE}/pathologist`);
      await page.getByLabel("Full name").fill(PATHOLOGIST_PROFILE.fullName);
      await page.getByLabel("Medical license (MCI / DMC)").fill(PATHOLOGIST_PROFILE.medicalLicenseNumber);
      await page.getByRole("button", { name: "Save profile" }).click();
      await page.getByText(/E-signature profile saved/i).waitFor({ timeout: 15_000 });
      await shot(page, "10-pathologist-signature");
      const profileRows = await q(
        `SELECT full_name, medical_license_number FROM pathologist_profiles WHERE tenant_id = $1`,
        [SUBDOMAIN]
      );
      record(
        "config.signature-profile",
        profileRows.some((r) => r.full_name === PATHOLOGIST_PROFILE.fullName) ? "PASS" : "FAIL",
        profileRows.length
          ? `pathologist_profiles persisted ${profileRows[0].full_name} / ${profileRows[0].medical_license_number}`
          : "No pathologist profile row after UI save"
      );
    });

    await step("hidden.cached-branch-satellite", async () => {
      await uiLogin(page, SUBDOMAIN, STAFF.receptionist.email);
      await page.evaluate(() => localStorage.setItem("diaglab_active_branch", "satellite"));
      await page.goto(`${BASE}/orders`);
      await page.getByLabel("Collection type").waitFor({ timeout: 15_000 });
      const collectionAfterSatellite = await page.getByLabel("Collection type").inputValue();
      await shot(page, "11-branch-satellite-cached");
      record(
        "hidden.cached-branch-satellite",
        collectionAfterSatellite === "HOME_COLLECTION" ? "FAIL" : "PASS",
        collectionAfterSatellite === "HOME_COLLECTION"
          ? "Leftover localStorage diaglab_active_branch=satellite switched the new lab booking form to HOME_COLLECTION"
          : `Booking collection type after satellite cache was ${collectionAfterSatellite}`
      );
    });

    await step("workflow.patient-order-db", async () => {
      await uiLogin(page, SUBDOMAIN, STAFF.receptionist.email);
      await page.goto(`${BASE}/orders`);
      await page.getByRole("textbox", { name: "Search patients" }).fill(PATIENT.mobile);
      await page.getByText(/No matches|Registering as a new patient/i).first().waitFor({ timeout: 15_000 });
      await page.getByLabel("Full name").fill(PATIENT.name);
      await page.getByLabel("Mobile", { exact: true }).fill(PATIENT.mobile);
      await page.getByRole("combobox", { name: "Gender" }).selectOption("MALE");
      await page.getByRole("spinbutton", { name: "Age Years" }).fill("41");
      await page.getByRole("textbox", { name: "Filter catalog" }).fill("Liver Function");
      const starterVisible = await page.locator("li", { hasText: "Liver Function Test (LFT)" }).count();
      record(
        "hidden.shared-starter-catalog-visible",
        starterVisible > 0 ? "FAIL" : "PASS",
        starterVisible > 0
          ? "Booking catalog for the new tenant shows the shared starter test Liver Function Test (LFT)"
          : "Starter LFT was not present in the new tenant booking catalog"
      );
      await page.getByRole("textbox", { name: "Filter catalog" }).fill(TEST_NAME);
      await page.locator("li", { hasText: TEST_NAME }).getByRole("button", { name: "Add" }).first().click();
      await shot(page, "12-order-cart");
      await page.getByRole("button", { name: "Book order & generate barcodes" }).click();
      await page.getByText(/booked/i).first().waitFor({ timeout: 20_000 });
      await page.getByRole("dialog").waitFor({ timeout: 10_000 });
      const barcodes = [
        ...new Set(
          (await page.locator(".tube-sticker").allTextContents())
            .map((t) => t.match(/[A-Z0-9._-]+-\d{2}/i)?.[0] ?? "")
            .filter(Boolean)
        )
      ];
      barcode = barcodes[0] ?? "";
      await shot(page, "13-barcodes");
      await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();

      const patientRows = await q(`SELECT id, name, phone, tenant_id FROM patients WHERE tenant_id = $1 AND name = $2`, [
        SUBDOMAIN,
        PATIENT.name
      ]);
      patientId = patientRows[0]?.id ?? "";
      const orderRows = await q(
        `SELECT id, order_number, status, collection_type, patient_id FROM order_bookings WHERE tenant_id = $1 AND patient_id = $2`,
        [SUBDOMAIN, patientId]
      );
      orderId = orderRows[0]?.id ?? "";
      if (!barcode) {
        const samples = await q(`SELECT barcode FROM samples WHERE tenant_id = $1 AND order_id = $2`, [SUBDOMAIN, orderId]);
        barcode = samples[0]?.barcode ?? "";
      }
      evidence.artifacts.clinicalOrder = { patient: patientRows[0], order: orderRows[0], barcodes, barcode };
      record(
        "workflow.patient-order-db",
        patientRows.length === 1 && orderRows.length === 1 ? "PASS" : "FAIL",
        patientRows.length === 1 && orderRows.length === 1
          ? `Patient ${patientRows[0].id} and order ${orderRows[0].order_number} persisted; collection_type=${orderRows[0].collection_type}`
          : `Patient rows=${patientRows.length} order rows=${orderRows.length}`
      );
      if (orderRows[0]) {
        record(
          "workflow.walk-in-collection",
          orderRows[0].collection_type === "WALK_IN" ? "PASS" : "FAIL",
          `Order collection_type=${orderRows[0].collection_type}`
        );
      }
    });

    await step("workflow.billing-db", async () => {
      await uiLogin(page, SUBDOMAIN, STAFF.receptionist.email);
      await page.goto(`${BASE}/billing`);
      await page.getByText(PATIENT.name).first().waitFor({ timeout: 20_000 });
      await page.getByText(PATIENT.name).first().click();
      await shot(page, "14-billing-queue");
      await page.getByRole("button", { name: /Collect & create invoice/i }).click();
      await page.waitForTimeout(2000);
      await shot(page, "15-billing-paid");
      const invoiceRows = await q(
        `SELECT id, invoice_number, status, paid_amount_minor, net_amount_minor, due_amount_minor
         FROM cashier_invoices WHERE tenant_id = $1 AND order_id = $2`,
        [SUBDOMAIN, orderId]
      );
      evidence.artifacts.invoice = invoiceRows[0] ?? null;
      record(
        "workflow.billing-db",
        invoiceRows.length === 1 && Number(invoiceRows[0].paid_amount_minor) > 0 ? "PASS" : "FAIL",
        invoiceRows.length === 1
          ? `Invoice ${invoiceRows[0].invoice_number} status=${invoiceRows[0].status} paid=${invoiceRows[0].paid_amount_minor} net=${invoiceRows[0].net_amount_minor}`
          : "No cashier invoice persisted after billing UI collection"
      );
    });

    await step("workflow.sample-db", async () => {
      await uiLogin(page, SUBDOMAIN, STAFF.phlebotomist.email);
      await page.goto(`${BASE}/phlebotomy`);
      await page.getByPlaceholder("Scan tube barcode…").fill(barcode);
      await page.getByRole("button", { name: "Scan & collect" }).click();
      await page.getByText(/COLLECTED|collect/i).first().waitFor({ timeout: 15_000 });
      await shot(page, "16-sample-collected");

      await uiLogin(page, SUBDOMAIN, STAFF.labtech.email);
      await page.goto(`${BASE}/lab-receiving`);
      await page.getByPlaceholder(/Scan BAR/i).fill(barcode);
      await page.getByRole("button", { name: "Rapid scan" }).click();
      await page.getByText(/Received in lab|Already in lab|RECEIVED/i).first().waitFor({ timeout: 15_000 });
      await shot(page, "17-sample-received");
      const sampleRows = await q(`SELECT barcode, status FROM samples WHERE tenant_id = $1 AND order_id = $2`, [
        SUBDOMAIN,
        orderId
      ]);
      evidence.artifacts.samples = sampleRows;
      record(
        "workflow.sample-db",
        sampleRows.some((s) => s.status === "RECEIVED_IN_LAB") ? "PASS" : "FAIL",
        `Sample statuses: ${sampleRows.map((s) => `${s.barcode}=${s.status}`).join(", ") || "none"}`
      );
    });

    await step("workflow.results-ui", async () => {
      await uiLogin(page, SUBDOMAIN, STAFF.labtech.email);
      await page.goto(`${BASE}/lab-results`);
      await page.getByLabel("Department").selectOption("");
      const pendingSelect = page.getByLabel("Pending result");
      await pendingSelect.locator("option", { hasText: PATIENT.name }).first().waitFor({ timeout: 20_000 });
      const pendingValue = await pendingSelect.locator("option", { hasText: PATIENT.name }).first().getAttribute("value");
      await pendingSelect.selectOption(pendingValue);
      await page.locator("tr", { hasText: PARAM_NAME }).locator("input:not([disabled])").first().fill("92");
      await page.getByRole("button", { name: "Save draft" }).click();
      await page.waitForTimeout(1000);
      await page.getByRole("button", { name: "Technician approve" }).click();
      await page.getByText(/sent to pathologist queue/i).first().waitFor({ timeout: 30_000 });
      await shot(page, "18-results-approved");
      record("workflow.results-ui", "PASS", "Technician saved and approved the custom analyte in the browser");
    });

    await step("workflow.pathologist-db", async () => {
      await uiLogin(page, SUBDOMAIN, STAFF.pathologist.email);
      await page.goto(`${BASE}/pathologist`);
      await page.locator(".pathologist-queue-item button.linkish", { hasText: PATIENT.name }).first().click();
      await page.getByRole("button", { name: /Approve & E-Sign/i }).click();
      await page.getByText(/Verified/i).first().waitFor({ timeout: 45_000 });
      await shot(page, "19-pathologist-verified");
      const resultRows = await q(
        `SELECT id, status, pathologist_name, pathologist_license FROM lab_results WHERE tenant_id = $1 AND order_id = $2`,
        [SUBDOMAIN, orderId]
      );
      evidence.artifacts.labResults = resultRows;
      record(
        "workflow.pathologist-db",
        resultRows.some((r) => r.status === "PATHOLOGIST_VERIFIED" || r.status === "PATHOLOGIST_APPROVED")
          ? "PASS"
          : "FAIL",
        `lab_results: ${resultRows.map((r) => `${r.status}/${r.pathologist_name ?? "-"}`).join(", ") || "none"}`
      );
    });

    const pathUser = await login(SUBDOMAIN, STAFF.pathologist.email);
    await step("pdf.matches-new-tenant-template", async () => {
      const generated = await api(`/api/reports/generate/${orderId}`, {
        method: "POST",
        token: pathUser.token,
        tenant: SUBDOMAIN
      });
      const verifyUrl = generated.body?.data?.report?.verifyUrl ?? generated.body?.report?.verifyUrl ?? "";
      const verifyToken = verifyUrl ? new URL(verifyUrl, "http://localhost").searchParams.get("t") : "";
      evidence.artifacts.verifyUrl = verifyUrl;
      record(
        "workflow.report-generate",
        generated.ok && verifyToken ? "PASS" : "FAIL",
        generated.ok
          ? `Report generated; verify token present=${Boolean(verifyToken)}`
          : `Generate failed ${generated.status} ${JSON.stringify(generated.body)}`
      );

      const pdfRes = await api(`/api/reports/download/${orderId}`, { token: pathUser.token, tenant: SUBDOMAIN });
      const pdfPath = path.join(EVIDENCE_DIR, "authorized-report.pdf");
      if (pdfRes.pdf) fs.writeFileSync(pdfPath, pdfRes.pdf);
      evidence.artifacts.pdf = pdfPath;
      let pdfText = "";
      if (pdfRes.pdf && pdfRes.pdf.subarray(0, 4).toString() === "%PDF") {
        pdfText = extractPdfText(pdfPath);
        fs.writeFileSync(path.join(EVIDENCE_DIR, "authorized-report.txt"), pdfText);
      }
      evidence.artifacts.pdfTextPreview = pdfText.slice(0, 2500);
      const pdfHasBrand = pdfText.includes(BRANDING_NAME);
      const pdfHasNabl = pdfText.includes(NABL);
      const pdfHasPatient = pdfText.includes(PATIENT.name);
      const pdfHasTest = pdfText.includes(TEST_NAME) || pdfText.includes(PARAM_NAME);
      const pdfHasDemo = /Demo Lab|Apollo Pathology|DiagLab Diagnostics/i.test(pdfText);
      const pdfHasPathologist =
        pdfText.includes(PATHOLOGIST_PROFILE.fullName) || pdfText.includes(PATHOLOGIST_PROFILE.medicalLicenseNumber);
      const pdfHasGstin = pdfText.includes("27AABCT1332L000");
      record(
        "pdf.matches-new-tenant-template",
        pdfHasBrand && pdfHasNabl && pdfHasPatient && pdfHasTest && !pdfHasDemo ? "PASS" : "FAIL",
        `PDF brand=${pdfHasBrand} nabl=${pdfHasNabl} patient=${pdfHasPatient} test=${pdfHasTest} pathologist=${pdfHasPathologist} leakedOtherLab=${pdfHasDemo} defaultGstin=${pdfHasGstin}`
      );
      record(
        "pdf.signature-identity",
        pdfHasPathologist ? "PASS" : "FAIL",
        pdfHasPathologist
          ? "PDF contains the new tenant pathologist identity"
          : "Generated PDF text did not contain the new tenant pathologist name or licence"
      );
      if (pdfHasGstin) {
        record("pdf.default-gstin", "FAIL", "Authorized PDF contains the hardcoded default GSTIN 27AABCT1332L000");
      }

      if (verifyToken) {
        await page.goto(`${BASE}/verify/${orderId}?t=${encodeURIComponent(verifyToken)}`);
        await page.waitForTimeout(1500);
        await shot(page, "20-qr-verify");
        const verifyApi = await api(`/api/reports/verify-public/${orderId}?t=${encodeURIComponent(verifyToken)}`);
        const unsigned = await api(`/api/reports/verify-public/${orderId}`);
        record(
          "workflow.qr-verify",
          verifyApi.body?.data?.valid === true ? "PASS" : "FAIL",
          `Signed verify valid=${verifyApi.body?.data?.valid}; unsigned valid=${unsigned.body?.data?.valid ?? false}`
        );
        record(
          "workflow.qr-unsigned-rejected",
          unsigned.body?.data?.valid ? "FAIL" : "PASS",
          `Unsigned public verify valid=${unsigned.body?.data?.valid ?? false}`
        );
      } else {
        record("workflow.qr-verify", "FAIL", "No verify token available for QR check");
      }
    });

    await step("workflow.refund-db", async () => {
      const reception = await login(SUBDOMAIN, STAFF.receptionist.email);
      const refundBook = await api("/orders/book", {
        method: "POST",
        token: reception.token,
        tenant: SUBDOMAIN,
        body: {
          patient: { name: REFUND_PATIENT.name, mobile: REFUND_PATIENT.mobile, gender: "FEMALE", ageYears: 33 },
          collectionType: "WALK_IN",
          items: [{ itemType: "TEST", testId: customTest.id, quantity: 1 }]
        }
      });
      const refundOrderId = refundBook.body?.data?.order?.id ?? refundBook.body?.order?.id;
      record(
        "workflow.refund-order-book",
        refundBook.ok && refundOrderId ? "PASS" : "FAIL",
        refundBook.ok ? `Refund candidate order ${refundOrderId}` : `Refund order book failed ${refundBook.status}`
      );
      if (!refundOrderId) return;
      const bill = await api(`/cashier/orders/${refundOrderId}`, { token: reception.token, tenant: SUBDOMAIN });
      const due = bill.body?.data?.bill?.dueAmountMinor ?? bill.body?.bill?.dueAmountMinor;
      await api(`/cashier/orders/${refundOrderId}/invoice`, {
        method: "POST",
        token: reception.token,
        tenant: SUBDOMAIN,
        body: {}
      });
      const paid = await api(`/cashier/orders/${refundOrderId}/pay`, {
        method: "POST",
        token: reception.token,
        tenant: SUBDOMAIN,
        headers: { "Idempotency-Key": `${EXECUTION_ID}-refund-pay` },
        body: { amountMinor: due, method: "CASH" }
      });
      await uiLogin(page, SUBDOMAIN, ADMIN_EMAIL);
      await page.goto(`${BASE}/billing`);
      await page.getByRole("tab", { name: /View bills/i }).click();
      await page.getByText(REFUND_PATIENT.name).first().click();
      const reason = page.getByLabel("Cancellation reason");
      if ((await reason.count()) > 0) {
        await reason.fill(`UAT refund ${EXECUTION_ID}`);
        await page.getByRole("button", { name: "Cancel order" }).click();
        await page.getByText(/cancelled|refund/i).first().waitFor({ timeout: 15_000 }).catch(() => undefined);
      } else {
        const cancelled = await api(`/orders/${refundOrderId}/cancel`, {
          method: "POST",
          token: admin.token,
          tenant: SUBDOMAIN,
          body: { reason: `UAT refund ${EXECUTION_ID}` }
        });
        note(`Billing UI cancel controls were not reachable; cancel API status=${cancelled.status}`);
      }
      await shot(page, "21-refund");
      const refundRows = await q(
        `SELECT amount_minor, status, reason FROM cashier_refunds WHERE tenant_id = $1 AND order_id = $2`,
        [SUBDOMAIN, refundOrderId]
      );
      const refundOrder = await q(`SELECT status FROM order_bookings WHERE tenant_id = $1 AND id = $2`, [
        SUBDOMAIN,
        refundOrderId
      ]);
      evidence.artifacts.refund = { payStatus: paid.status, due, refunds: refundRows, order: refundOrder[0] };
      record(
        "workflow.refund-db",
        refundRows.length > 0 && refundOrder[0]?.status === "CANCELLED" ? "PASS" : "FAIL",
        `order=${refundOrder[0]?.status} refunds=${JSON.stringify(refundRows)} payHttp=${paid.status}`
      );
    });

    await step("persistence.reload-settings", async () => {
      await uiLogin(page, SUBDOMAIN, ADMIN_EMAIL);
      await page.goto(`${BASE}/settings/tenant`);
      const brandingValue = await page.getByPlaceholder("e.g. Apollo Pathology Labs / Drlogy Lab").inputValue();
      const templateValue = await page
        .locator("select")
        .filter({ hasText: "Detailed (Notes, Signatures" })
        .inputValue();
      record(
        "persistence.reload-settings",
        brandingValue === BRANDING_NAME && templateValue === "DETAILED" ? "PASS" : "FAIL",
        `After reload branding=${brandingValue} template=${templateValue}`
      );
    });

    const reception = await login(SUBDOMAIN, STAFF.receptionist.email);
    const patientReload = await api(`/patients?q=${encodeURIComponent(PATIENT.mobile)}`, {
      token: reception.token,
      tenant: SUBDOMAIN
    });
    const reloadedPatients = patientReload.body?.data?.patients ?? patientReload.body?.patients ?? [];
    record(
      "persistence.reload-patient",
      reloadedPatients.some((p) => p.name === PATIENT.name) ? "PASS" : "FAIL",
      `Patient search after workflow returned ${reloadedPatients.length} rows`
    );

    const demoLogin = await api("/auth/login", {
      method: "POST",
      tenant: "demo",
      body: { email: "receptionist@demo.local", password: "DemoPass123!" }
    });
    if (!demoLogin.ok) {
      record("isolation.demo-login", "FAIL", `Could not authenticate demo receptionist for isolation probe: ${demoLogin.status}`);
    } else {
      record("isolation.demo-login", "PASS", "Demo receptionist authenticated only as the isolation counterpart");
      const demoToken = demoLogin.body.accessToken;
      const demoSeesNewPatient = await api(`/patients/${patientId}`, { token: demoToken, tenant: "demo" });
      const newSeesPatients = await api("/patients", { token: reception.token, tenant: SUBDOMAIN });
      const newPatientList = newSeesPatients.body?.data?.patients ?? newSeesPatients.body?.patients ?? [];
      const leakedDemo = newPatientList.filter((p) => /demo/i.test(p.name ?? ""));
      const headerSwap = await api(`/patients/${patientId}`, { token: reception.token, tenant: "demo" });
      const demoOrderCatalog = await api("/orders/catalog", { token: demoToken, tenant: "demo" });
      const demoTests = demoOrderCatalog.body?.data?.tests ?? [];
      const newCatalog = await api("/orders/catalog", { token: reception.token, tenant: SUBDOMAIN });
      const newTests = newCatalog.body?.data?.tests ?? [];
      record(
        "isolation.demo-cannot-read-new-patient",
        demoSeesNewPatient.status === 404 || demoSeesNewPatient.status === 403 ? "PASS" : "FAIL",
        `Demo token GET new patient returned HTTP ${demoSeesNewPatient.status}`
      );
      record(
        "isolation.new-tenant-patient-list",
        leakedDemo.length === 0 && newPatientList.some((p) => p.name === PATIENT.name) ? "PASS" : "FAIL",
        `New tenant patient list size=${newPatientList.length} demo-like leaks=${leakedDemo.length}`
      );
      record(
        "isolation.header-swap-blocked",
        [401, 403, 404].includes(headerSwap.status) ? "PASS" : "FAIL",
        `New-tenant token with x-tenant-id=demo GET own patient returned HTTP ${headerSwap.status}`
      );
      record(
        "isolation.catalog-not-shared",
        newTests.some((t) => t.name === TEST_NAME) && !demoTests.some((t) => t.name === TEST_NAME) ? "PASS" : "FAIL",
        `Custom test on new tenant=${newTests.some((t) => t.name === TEST_NAME)}; same name on demo=${demoTests.some((t) => t.name === TEST_NAME)}`
      );
      const demoPdf = await api(`/api/reports/download/${orderId}`, { token: demoToken, tenant: "demo" });
      record(
        "isolation.demo-cannot-download-new-pdf",
        [401, 403, 404].includes(demoPdf.status) ? "PASS" : "FAIL",
        `Demo token download of new-tenant report returned HTTP ${demoPdf.status}`
      );
    }

    const crossTenantDb = await q(
      `SELECT
         (SELECT COUNT(*) FROM tests WHERE tenant_id = $1 AND name = $2) AS custom_tests,
         (SELECT COUNT(*) FROM report_templates WHERE tenant_id = $1) AS templates,
         (SELECT COUNT(*) FROM report_templates rt JOIN report_templates demo ON demo.id = rt.id AND demo.tenant_id = 'demo' WHERE rt.tenant_id = $1) AS shared_template_ids`,
      [SUBDOMAIN, TEST_NAME]
    );
    evidence.artifacts.isolationDb = crossTenantDb[0];
    record(
      "isolation.db-no-shared-template-ids",
      Number(crossTenantDb[0]?.shared_template_ids ?? 0) === 0 ? "PASS" : "FAIL",
      `Shared template ids with demo=${crossTenantDb[0]?.shared_template_ids}; new tenant templates=${crossTenantDb[0]?.templates}`
    );

    const demoPollution = await q(
      `SELECT
         (SELECT COUNT(*) FROM patients WHERE tenant_id = 'demo' AND name = $1) AS demo_patients,
         (SELECT COUNT(*) FROM order_bookings WHERE tenant_id = 'demo' AND id = $2) AS demo_orders`,
      [PATIENT.name, orderId]
    );
    record(
      "hidden.default-tenant-write",
      Number(demoPollution[0].demo_patients) === 0 && Number(demoPollution[0].demo_orders) === 0 ? "PASS" : "FAIL",
      `UAT patient/order rows under demo: patients=${demoPollution[0].demo_patients} orders=${demoPollution[0].demo_orders}`
    );
  } catch (err) {
    record("uat.continue-unhandled", "FAIL", err instanceof Error ? err.stack ?? err.message : String(err));
    try {
      await shot(page, "99-continue-failure");
    } catch {
      /* ignore */
    }
  } finally {
    evidence.finishedAt = new Date().toISOString();
    saveEvidence();
    await db.end().catch(() => undefined);
    await browser.close().catch(() => undefined);
    console.log(`Evidence updated in ${EVIDENCE_DIR}`);
    console.log(JSON.stringify(evidence.summary));
  }
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
