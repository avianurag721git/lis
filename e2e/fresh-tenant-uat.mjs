/**
 * Independent fresh-tenant UAT runner.
 * Does not reuse demo tenant records, templates, or prior test data.
 */
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const API = process.env.E2E_API_URL ?? "http://127.0.0.1:5000";
const BASE = process.env.E2E_BASE_URL ?? "http://127.0.0.1:5173";

const stamp = Date.now().toString(36);
const EXECUTION_ID = `UAT-FT-20261223-${stamp}`;
const SUBDOMAIN = `uatft${stamp}`.slice(0, 40);
const SHORT_PW_SUBDOMAIN = `uatshort${stamp}`.slice(0, 40);
const LAB_NAME = `UAT Fresh Lab ${stamp}`;
const BRANDING_NAME = `UAT Brand ${stamp}`;
const NABL = `UAT-NABL-${stamp.toUpperCase()}`;
const ADDRESS = `UAT Street ${stamp}, Independent City`;
const PASSWORD = `UatFresh${stamp}Pass!`;
const ADMIN_EMAIL = `admin.${stamp}@uat-fresh.local`;
const STAFF = {
  receptionist: { name: `UAT Reception ${stamp}`, email: `reception.${stamp}@uat-fresh.local`, role: "RECEPTIONIST" },
  phlebotomist: { name: `UAT Phlebo ${stamp}`, email: `phlebo.${stamp}@uat-fresh.local`, role: "PHLEBOTOMIST" },
  labtech: { name: `UAT Tech ${stamp}`, email: `tech.${stamp}@uat-fresh.local`, role: "LAB_TECH" },
  pathologist: { name: `UAT Path ${stamp}`, email: `path.${stamp}@uat-fresh.local`, role: "PATHOLOGIST" }
};
const DEPT_NAME = `UAT Chemistry ${stamp}`;
const TEST_NAME = `UAT Glucose ${stamp}`;
const TEST_CODE = `UATG${stamp}`.slice(0, 30);
const PARAM_NAME = `UAT Glucose Fasting ${stamp}`;
const PATIENT = {
  name: `UAT Patient ${stamp}`,
  mobile: `97${String(Date.now()).slice(-8)}`
};
const REFUND_PATIENT = {
  name: `UAT Refund ${stamp}`,
  mobile: `96${String(Date.now()).slice(-8)}`
};
const PATHOLOGIST_PROFILE = {
  fullName: `Dr UAT Pathologist ${stamp}`,
  medicalLicenseNumber: `UAT-LIC-${stamp.toUpperCase()}`
};

const EVIDENCE_DIR = path.join(ROOT, "docs", "engineering", "fresh-tenant-uat", EXECUTION_ID);
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

const evidence = {
  executionId: EXECUTION_ID,
  startedAt: new Date().toISOString(),
  tenant: { subdomain: SUBDOMAIN, labName: LAB_NAME, brandingName: BRANDING_NAME, nabl: NABL },
  identities: {
    adminEmail: ADMIN_EMAIL,
    staff: Object.fromEntries(Object.entries(STAFF).map(([k, v]) => [k, v.email])),
    patient: PATIENT,
    refundPatient: REFUND_PATIENT
  },
  checks: [],
  failures: [],
  notes: [],
  artifacts: {}
};

const record = (id, status, detail, extra = {}) => {
  const row = { id, status, detail, at: new Date().toISOString(), ...extra };
  evidence.checks.push(row);
  if (status === "FAIL") evidence.failures.push(row);
  const mark = status === "PASS" ? "PASS" : status === "FAIL" ? "FAIL" : status;
  console.log(`[${mark}] ${id}: ${detail}`);
  return row;
};

const note = (text) => {
  evidence.notes.push(text);
  console.log(`[NOTE] ${text}`);
};

const saveEvidence = () => {
  evidence.updatedAt = new Date().toISOString();
  fs.writeFileSync(path.join(EVIDENCE_DIR, "evidence.json"), JSON.stringify(evidence, null, 2));
};

const loadDatabaseUrl = () => {
  const envPath = path.join(ROOT, "backend", ".env");
  const text = fs.readFileSync(envPath, "utf8");
  const line = text.split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL="));
  if (!line) throw new Error("DATABASE_URL missing");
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
    const buf = Buffer.from(await res.arrayBuffer());
    return { ok: res.ok, status: res.status, pdf: buf, body: null };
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
  const res = await api("/auth/login", {
    method: "POST",
    tenant,
    body: { email, password }
  });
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
  if (result.status !== 0) {
    throw new Error(`pypdf failed: ${result.stderr || result.stdout}`);
  }
  return result.stdout;
};

const dbQuery = async (client, sql, params = []) => {
  const result = await client.query(sql, params);
  return result.rows;
};

const run = async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const db = new pg.Client({ connectionString: loadDatabaseUrl(), ssl: { rejectUnauthorized: false } });
  await db.connect();

  try {
    const health = await api("/health/ready");
    record(
      "preflight.health",
      health.ok && health.body?.checks?.database === "ok" ? "PASS" : "FAIL",
      `API ready=${health.ok} db=${health.body?.checks?.database} redis=${health.body?.checks?.redis}`
    );

    const tenantsBefore = await api("/tenants");
    const existingIds = (tenantsBefore.body?.tenants ?? []).map((t) => t.id);
    evidence.artifacts.tenantsBefore = existingIds;
    if (existingIds.includes(SUBDOMAIN) || existingIds.includes("demo") === false) {
      // demo presence is informational only
    }
    record(
      "preflight.unique-subdomain",
      existingIds.includes(SUBDOMAIN) ? "FAIL" : "PASS",
      existingIds.includes(SUBDOMAIN)
        ? `Subdomain ${SUBDOMAIN} already exists`
        : `Subdomain ${SUBDOMAIN} is unused; ${existingIds.length} existing login tenants left untouched`
    );

    // --- Negative onboarding: UI allows 8-char password, API requires 12 ---
    await page.goto(`${BASE}/signup`);
    await page.getByLabel("Lab name").fill(`Short PW Lab ${stamp}`);
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByLabel("Subdomain").fill(SHORT_PW_SUBDOMAIN);
    await page.getByText("Available").waitFor({ timeout: 15_000 });
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByLabel("Your name").fill("Short Password Admin");
    await page.getByLabel("Work email").fill(`short.${stamp}@uat-fresh.local`);
    await page.locator("#signup-admin-password").fill("ShortPw12");
    const uiMinLength = await page.locator("#signup-admin-password").getAttribute("minlength");
    await page.getByRole("button", { name: "Launch my LIS" }).click();
    await page.waitForTimeout(2500);
    const shortPwError = await page.locator(".status-error").textContent().catch(() => "");
    const shortPwLive = await page.getByText(/is live/i).count();
    const shortTenantRows = await dbQuery(db, `SELECT id FROM saas_tenants WHERE subdomain = $1`, [SHORT_PW_SUBDOMAIN]);
    await shot(page, "01-short-password-signup");
    if (uiMinLength === "8") {
      record(
        "onboarding.password-ui-policy",
        "FAIL",
        `Signup password field minLength is ${uiMinLength}; API create policy is 12 characters`
      );
    } else {
      record("onboarding.password-ui-policy", "PASS", `Signup password minLength is ${uiMinLength}`);
    }
    if (shortPwLive > 0 || shortTenantRows.length > 0) {
      record(
        "onboarding.short-password-rejected",
        "FAIL",
        `8–11 character password was accepted or tenant was created (${shortTenantRows.length} rows)`
      );
    } else {
      record(
        "onboarding.short-password-rejected",
        shortPwError ? "PASS" : "FAIL",
        shortPwError
          ? `Short password rejected: ${shortPwError.trim()}`
          : "Short password did not create a tenant, but the UI showed no error"
      );
    }

    // --- Real signup ---
    await page.goto(`${BASE}/signup`);
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.goto(`${BASE}/signup`);
    await page.getByLabel("Lab name").fill(LAB_NAME);
    await page.getByLabel("Lab address (shown on reports)").fill(ADDRESS);
    await page.getByLabel("NABL registration no.").fill(NABL);
    await shot(page, "02-signup-step1");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByLabel("Subdomain").fill(SUBDOMAIN);
    await page.getByText("Available").waitFor({ timeout: 15_000 });
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByLabel("Your name").fill(`UAT Admin ${stamp}`);
    await page.getByLabel("Work email").fill(ADMIN_EMAIL);
    await page.locator("#signup-admin-password").fill(PASSWORD);
    await shot(page, "03-signup-step4");
    await page.getByRole("button", { name: "Launch my LIS" }).click();
    await page.getByText(`${LAB_NAME} is live!`).waitFor({ timeout: 30_000 });
    await shot(page, "04-signup-success");
    const successUrl = page.url();
    await page.waitForTimeout(5000);
    const afterWaitUrl = page.url();
    const redirectClaim = await page.getByText(/Redirecting to your pre-configured LIS/i).count();
    if (redirectClaim > 0 && afterWaitUrl.includes("/signup")) {
      record(
        "onboarding.success-redirect",
        "FAIL",
        `Success screen says it is redirecting, but the browser stayed on ${afterWaitUrl}`
      );
    } else if (!afterWaitUrl.includes("/signup")) {
      record("onboarding.success-redirect", "PASS", `Signup navigated to ${afterWaitUrl}`);
    } else {
      record("onboarding.success-redirect", "FAIL", `Signup stayed on ${successUrl} with no login handoff`);
    }

    const tenantRows = await dbQuery(
      db,
      `SELECT id, subdomain, name, plan, subscription_status, branding, configuration
       FROM saas_tenants WHERE subdomain = $1`,
      [SUBDOMAIN]
    );
    const adminRows = await dbQuery(
      db,
      `SELECT id, tenant_id, email, role, name FROM auth_users WHERE tenant_id = $1 AND email = $2`,
      [SUBDOMAIN, ADMIN_EMAIL]
    );
    evidence.artifacts.tenantRow = tenantRows[0]
      ? {
          id: tenantRows[0].id,
          subdomain: tenantRows[0].subdomain,
          name: tenantRows[0].name,
          plan: tenantRows[0].plan,
          subscription_status: tenantRows[0].subscription_status
        }
      : null;
    record(
      "onboarding.db-tenant",
      tenantRows.length === 1 && tenantRows[0].id === SUBDOMAIN ? "PASS" : "FAIL",
      tenantRows.length === 1
        ? `saas_tenants row persisted id=${tenantRows[0].id} plan=${tenantRows[0].plan} status=${tenantRows[0].subscription_status}`
        : `Expected 1 saas_tenants row, found ${tenantRows.length}`
    );
    record(
      "onboarding.db-admin",
      adminRows.length === 1 && adminRows[0].role === "LAB_MANAGER" ? "PASS" : "FAIL",
      adminRows.length === 1
        ? `LAB_MANAGER ${adminRows[0].email} persisted for tenant ${adminRows[0].tenant_id}`
        : `Admin user missing or unexpected: ${JSON.stringify(adminRows)}`
    );

    const loginTenants = await api("/tenants");
    const listed = (loginTenants.body?.tenants ?? []).some((t) => t.id === SUBDOMAIN);
    record(
      "onboarding.login-list",
      listed ? "PASS" : "FAIL",
      listed ? `New tenant ${SUBDOMAIN} appears on public login list` : `New tenant missing from /tenants`
    );

    // Catalog / templates immediately after provision, before any catalog fetch
    const deptsBefore = await dbQuery(db, `SELECT id, name FROM departments WHERE tenant_id = $1`, [SUBDOMAIN]);
    const testsBefore = await dbQuery(db, `SELECT id, name FROM tests WHERE tenant_id = $1`, [SUBDOMAIN]);
    const templatesBefore = await dbQuery(
      db,
      `SELECT id, template_type, name FROM report_templates WHERE tenant_id = $1`,
      [SUBDOMAIN]
    );
    evidence.artifacts.catalogBeforeAnyFetch = {
      departments: deptsBefore,
      tests: testsBefore,
      templates: templatesBefore
    };
    record(
      "provision.catalog-empty-before-fetch",
      deptsBefore.length === 0 && testsBefore.length === 0 ? "PASS" : "FAIL",
      `Immediately after signup: departments=${deptsBefore.length} tests=${testsBefore.length}`
    );
    record(
      "provision.templates-empty-before-fetch",
      templatesBefore.length === 0 ? "PASS" : "FAIL",
      `Immediately after signup: report_templates=${templatesBefore.length}`
    );

    await uiLogin(page, SUBDOMAIN, ADMIN_EMAIL);
    await shot(page, "05-admin-login");
    record("onboarding.admin-login", "PASS", `Lab manager signed in to ${SUBDOMAIN} through the login UI`);

    const admin = await login(SUBDOMAIN, ADMIN_EMAIL);
    const deptsApiBefore = await api("/catalog/departments", { token: admin.token, tenant: SUBDOMAIN });
    const deptCountApi = (deptsApiBefore.body?.departments ?? []).length;
    record(
      "provision.catalog-api-before-order-catalog",
      deptCountApi === 0 ? "PASS" : "FAIL",
      `GET /catalog/departments before booking catalog returned ${deptCountApi} departments`
    );

    // Hidden dependency: first GET /orders/catalog seeds shared starter catalog + templates
    const orderCatalog = await api("/orders/catalog", { token: admin.token, tenant: SUBDOMAIN });
    const seededTests = orderCatalog.body?.data?.tests ?? orderCatalog.body?.tests ?? [];
    const deptsAfterSeed = await dbQuery(db, `SELECT id, name FROM departments WHERE tenant_id = $1 ORDER BY name`, [
      SUBDOMAIN
    ]);
    const templatesAfterSeed = await dbQuery(
      db,
      `SELECT id, template_type, name FROM report_templates WHERE tenant_id = $1 ORDER BY template_type`,
      [SUBDOMAIN]
    );
    evidence.artifacts.afterFirstOrderCatalog = {
      httpStatus: orderCatalog.status,
      testNames: seededTests.map((t) => t.name),
      departments: deptsAfterSeed,
      templates: templatesAfterSeed
    };
    if (deptsAfterSeed.length > 0 || templatesAfterSeed.length > 0) {
      record(
        "hidden.auto-seed-on-first-catalog-fetch",
        "FAIL",
        `First GET /orders/catalog seeded ${deptsAfterSeed.length} departments and ${templatesAfterSeed.length} report templates from the shared starter definition: ${deptsAfterSeed
          .map((d) => d.name)
          .join(", ")}`
      );
    } else {
      record(
        "hidden.auto-seed-on-first-catalog-fetch",
        "PASS",
        "First order-catalog fetch did not inject a starter catalog or templates"
      );
    }

    // Configure branding + DETAILED template through UI
    await page.goto(`${BASE}/settings/tenant`);
    await page.getByLabel("Facility / Hospital Name *").fill(BRANDING_NAME);
    await page.getByLabel("NABL Registration Number").fill(NABL);
    await page.getByLabel("Physical Facility Address").fill(ADDRESS);
    await page.getByLabel("PDF Engine Mode").selectOption("DETAILED");
    await shot(page, "06-tenant-settings-before-save");
    await page.getByRole("button", { name: "Save Configuration" }).click();
    await page.getByText(/saved|updated|configuration/i).first().waitFor({ timeout: 15_000 }).catch(() => undefined);
    await page.waitForTimeout(1500);
    await shot(page, "07-tenant-settings-after-save");

    const configAfter = await api("/tenants/config", { token: admin.token, tenant: SUBDOMAIN });
    const cfg = configAfter.body?.configuration ?? configAfter.body?.config ?? configAfter.body;
    evidence.artifacts.tenantConfig = {
      brandingName: cfg?.brandingName,
      reportTemplate: cfg?.reportTemplate,
      nablRegNo: cfg?.branding?.nablRegNo,
      labHeaderAddress: cfg?.branding?.labHeaderAddress
    };
    const dbConfig = await dbQuery(db, `SELECT branding, configuration FROM saas_tenants WHERE id = $1`, [SUBDOMAIN]);
    const persistedConfig = dbConfig[0]?.configuration ?? {};
    const persistedBranding = dbConfig[0]?.branding ?? persistedConfig.branding ?? {};
    record(
      "config.branding-template",
      cfg?.brandingName === BRANDING_NAME &&
        cfg?.reportTemplate === "DETAILED" &&
        (cfg?.branding?.nablRegNo === NABL || persistedBranding.nablRegNo === NABL)
        ? "PASS"
        : "FAIL",
      `API config brandingName=${cfg?.brandingName} reportTemplate=${cfg?.reportTemplate} nabl=${cfg?.branding?.nablRegNo}`
    );
    record(
      "config.db-persistence",
      persistedConfig.brandingName === BRANDING_NAME && persistedConfig.reportTemplate === "DETAILED"
        ? "PASS"
        : "FAIL",
      `DB configuration brandingName=${persistedConfig.brandingName} reportTemplate=${persistedConfig.reportTemplate} nabl=${persistedBranding.nablRegNo}`
    );

    // Create unique catalog through UI
    await page.goto(`${BASE}/settings/catalog`);
    await page.getByLabel("Department Name").fill(DEPT_NAME);
    await page.getByRole("button", { name: "Create Department" }).click();
    await page.getByText(DEPT_NAME).first().waitFor({ timeout: 15_000 });
    await page.getByLabel("Target Department").selectOption({ label: DEPT_NAME });
    await page.getByLabel("Test Name").fill(TEST_NAME);
    await page.getByLabel("Code").fill(TEST_CODE);
    await page.getByRole("button", { name: "Create Test Panel" }).click();
    await page.waitForTimeout(1500);
    await page.getByLabel("Parameter Name").fill(PARAM_NAME);
    await page.getByLabel("Unit").fill("mg/dL");
    await page.getByRole("button", { name: "Create Parameter" }).click();
    await page.waitForTimeout(1500);
    await page.getByLabel("1. Department").selectOption({ label: DEPT_NAME });
    await page.waitForTimeout(800);
    await page.getByLabel("2. Test Panel").selectOption({ label: new RegExp(TEST_NAME) });
    await page.getByLabel("Select Analyte").selectOption({ label: new RegExp(PARAM_NAME) });
    await page.getByRole("button", { name: "Assign Parameter to Test" }).click();
    await page.getByText("Assigned.").waitFor({ timeout: 10_000 }).catch(() => undefined);
    await page.waitForTimeout(800);
    await page.getByLabel("3. Parameter for Step 5").selectOption({ label: new RegExp(PARAM_NAME) }).catch(() => undefined);
    const normalMin = page.locator("table").filter({ hasText: "Normal min" }).locator("input[type=number]").nth(2);
    const normalMax = page.locator("table").filter({ hasText: "Normal min" }).locator("input[type=number]").nth(3);
    if ((await normalMin.count()) > 0) {
      await normalMin.fill("70");
      await normalMax.fill("110");
      await page.getByRole("button", { name: "Save ranges" }).click();
      await page.waitForTimeout(1000);
    }
    await shot(page, "08-catalog-created");

    const customDept = await dbQuery(db, `SELECT id, name FROM departments WHERE tenant_id = $1 AND name = $2`, [
      SUBDOMAIN,
      DEPT_NAME
    ]);
    const customTest = await dbQuery(
      db,
      `SELECT id, name, code, price_minor FROM tests WHERE tenant_id = $1 AND name = $2`,
      [SUBDOMAIN, TEST_NAME]
    );
    const customParam = await dbQuery(db, `SELECT id, name, unit FROM parameters WHERE tenant_id = $1 AND name = $2`, [
      SUBDOMAIN,
      PARAM_NAME
    ]);
    evidence.artifacts.customCatalog = { department: customDept[0], test: customTest[0], parameter: customParam[0] };
    record(
      "config.catalog-ui-create",
      customDept.length === 1 && customTest.length === 1 && customParam.length === 1 ? "PASS" : "FAIL",
      `UI catalog persisted dept=${customDept.length} test=${customTest.length} param=${customParam.length}`
    );

    const priceUi = await page.getByLabel(/price/i).count();
    if (!customTest[0] || Number(customTest[0].price_minor) === 0) {
      record(
        "config.test-price-ui",
        "FAIL",
        `Catalog UI created the test with price_minor=${customTest[0]?.price_minor ?? "missing"} and the catalog page has ${priceUi} price fields`
      );
    } else {
      record("config.test-price-ui", "PASS", `Test price persisted as ${customTest[0].price_minor}`);
    }

    // Price can be set through product API even if UI cannot. Record that separately.
    if (customTest[0] && Number(customTest[0].price_minor) === 0) {
      const priced = await api(`/catalog/tests/${customTest[0].id}`, {
        method: "PATCH",
        token: admin.token,
        tenant: SUBDOMAIN,
        body: { priceMinor: 45000, sampleType: "BLOOD", tubeColor: "GOLD" }
      });
      const pricedRow = await dbQuery(db, `SELECT price_minor FROM tests WHERE id = $1 AND tenant_id = $2`, [
        customTest[0].id,
        SUBDOMAIN
      ]);
      record(
        "config.test-price-api",
        priced.ok && Number(pricedRow[0]?.price_minor) === 45000 ? "PASS" : "FAIL",
        `PATCH /catalog/tests set price_minor=${pricedRow[0]?.price_minor}; this required API use because the UI has no price editor`
      );
      note("Test price was completed through the catalog API after the UI left the new test at 0.");
    }

    if (customParam[0]) {
      const ranges = await dbQuery(
        db,
        `SELECT gender, normal_min, normal_max FROM parameter_normal_ranges WHERE tenant_id = $1 AND parameter_id = $2`,
        [SUBDOMAIN, customParam[0].id]
      );
      evidence.artifacts.ranges = ranges;
      if (ranges.length === 0) {
        const saved = await api(`/catalog/parameters/${customParam[0].id}/ranges`, {
          method: "PUT",
          token: admin.token,
          tenant: SUBDOMAIN,
          body: { rules: [{ gender: "ALL", ageMin: 0, ageMax: 120, normalMin: 70, normalMax: 110 }] }
        });
        record(
          "config.ranges",
          saved.ok ? "PASS" : "FAIL",
          saved.ok
            ? "Reference ranges saved through catalog API after UI range save did not persist or could not be confirmed"
            : `Range save failed: ${saved.status} ${JSON.stringify(saved.body)}`
        );
      } else {
        record("config.ranges", "PASS", `Reference ranges persisted (${ranges.length} rules)`);
      }
    }

    // Staff creation UI gap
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
      const created = await api("/auth/register", {
        method: "POST",
        token: admin.token,
        tenant: SUBDOMAIN,
        body: { name: staff.name, email: staff.email, password: PASSWORD, role: staff.role }
      });
      const row = await dbQuery(db, `SELECT id, role, tenant_id FROM auth_users WHERE tenant_id = $1 AND email = $2`, [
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
    }
    note("Staff accounts were created through POST /auth/register because the lab UI has no staff-creation screen.");

    const pathUser = await login(SUBDOMAIN, STAFF.pathologist.email);
    await uiLogin(page, SUBDOMAIN, STAFF.pathologist.email);
    await page.goto(`${BASE}/pathologist`);
    await page.getByLabel("Full name").fill(PATHOLOGIST_PROFILE.fullName);
    await page.getByLabel("Medical license (MCI / DMC)").fill(PATHOLOGIST_PROFILE.medicalLicenseNumber);
    await page.getByRole("button", { name: "Save profile" }).click();
    await page.getByText(/E-signature profile saved/i).waitFor({ timeout: 15_000 });
    await shot(page, "10-pathologist-signature");
    const profileRows = await dbQuery(
      db,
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

    // Hidden branch dependency
    await uiLogin(page, SUBDOMAIN, STAFF.receptionist.email);
    await page.evaluate(() => localStorage.setItem("diaglab_active_branch", "satellite"));
    await page.goto(`${BASE}/orders`);
    await page.waitForTimeout(1000);
    const collectionAfterSatellite = await page.getByLabel("Collection type").inputValue().catch(() => "");
    await shot(page, "11-branch-satellite-cached");
    record(
      "hidden.cached-branch-satellite",
      collectionAfterSatellite === "HOME_COLLECTION" ? "FAIL" : "PASS",
      collectionAfterSatellite === "HOME_COLLECTION"
        ? "Leftover localStorage diaglab_active_branch=satellite switched the new lab booking form to HOME_COLLECTION"
        : `Booking collection type after satellite cache was ${collectionAfterSatellite || "not HOME_COLLECTION"}`
    );
    await page.evaluate(() => {
      localStorage.removeItem("diaglab_active_branch");
    });

    // Book clinical order in browser
    await page.goto(`${BASE}/orders`);
    await page.evaluate(() => {
      localStorage.removeItem("diaglab_active_branch");
    });
    await page.reload();
    await page.getByRole("textbox", { name: "Search patients" }).fill(PATIENT.mobile);
    await page.getByText(/No matches|Registering as a new patient/i).first().waitFor({ timeout: 15_000 });
    await page.getByLabel("Full name").fill(PATIENT.name);
    await page.getByLabel("Mobile", { exact: true }).fill(PATIENT.mobile);
    await page.getByRole("combobox", { name: "Gender" }).selectOption("MALE");
    await page.getByRole("spinbutton", { name: "Age Years" }).fill("41");
    await page.getByRole("textbox", { name: "Filter catalog" }).fill("Liver Function");
    const starterVisible = await page.locator("li", { hasText: "Liver Function Test (LFT)" }).count();
    if (starterVisible > 0) {
      record(
        "hidden.shared-starter-catalog-visible",
        "FAIL",
        "Booking catalog for the new tenant shows the shared starter test Liver Function Test (LFT)"
      );
    } else {
      record("hidden.shared-starter-catalog-visible", "PASS", "Starter LFT was not present in the new tenant booking catalog");
    }
    await page.getByRole("textbox", { name: "Filter catalog" }).fill(TEST_NAME);
    const customAdd = page.locator("li", { hasText: TEST_NAME }).getByRole("button", { name: "Add" });
    await customAdd.first().click();
    await shot(page, "12-order-cart");
    await page.getByRole("button", { name: "Book order & generate barcodes" }).click();
    await page.getByText(/booked/i).first().waitFor({ timeout: 20_000 });
    await page.getByRole("dialog").waitFor({ timeout: 10_000 });
    const barcodes = [
      ...new Set(
        (await page.locator(".tube-sticker").allTextContents())
          .map((t) => t.match(/[A-Z0-9-]+-\d{2}/i)?.[0] ?? "")
          .filter(Boolean)
      )
    ];
    await shot(page, "13-barcodes");
    await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();

    const patientRows = await dbQuery(db, `SELECT id, name, phone, tenant_id FROM patients WHERE tenant_id = $1 AND name = $2`, [
      SUBDOMAIN,
      PATIENT.name
    ]);
    const orderRows = await dbQuery(
      db,
      `SELECT id, order_number, status, collection_type, patient_id FROM order_bookings WHERE tenant_id = $1 AND patient_id = $2`,
      [SUBDOMAIN, patientRows[0]?.id]
    );
    evidence.artifacts.clinicalOrder = { patient: patientRows[0], order: orderRows[0], barcodes };
    record(
      "workflow.patient-order-db",
      patientRows.length === 1 && orderRows.length === 1 ? "PASS" : "FAIL",
      patientRows.length === 1 && orderRows.length === 1
        ? `Patient ${patientRows[0].id} and order ${orderRows[0].order_number} persisted; collection_type=${orderRows[0].collection_type}`
        : `Patient rows=${patientRows.length} order rows=${orderRows.length}`
    );
    if (orderRows[0] && orderRows[0].collection_type !== "WALK_IN") {
      record(
        "workflow.walk-in-collection",
        "FAIL",
        `Expected WALK_IN after clearing branch cache, got ${orderRows[0].collection_type}`
      );
    } else if (orderRows[0]) {
      record("workflow.walk-in-collection", "PASS", "Order persisted as WALK_IN");
    }

    const orderId = orderRows[0]?.id;
    const barcode = barcodes[0];

    // Billing UI
    await page.goto(`${BASE}/billing`);
    await page.getByText(PATIENT.name).first().waitFor({ timeout: 20_000 });
    await page.getByText(PATIENT.name).first().click();
    await shot(page, "14-billing-queue");
    const collectBtn = page.getByRole("button", { name: /Collect & create invoice/i });
    await collectBtn.click();
    await page.getByText(/paid|invoice|collected|receipt/i).first().waitFor({ timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(1500);
    await shot(page, "15-billing-paid");
    const invoiceRows = await dbQuery(
      db,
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

    // Sample collection + receiving in browser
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
    const sampleRows = await dbQuery(db, `SELECT barcode, status FROM samples WHERE tenant_id = $1 AND order_id = $2`, [
      SUBDOMAIN,
      orderId
    ]);
    evidence.artifacts.samples = sampleRows;
    record(
      "workflow.sample-db",
      sampleRows.some((s) => s.status === "RECEIVED_IN_LAB") ? "PASS" : "FAIL",
      `Sample statuses: ${sampleRows.map((s) => `${s.barcode}=${s.status}`).join(", ") || "none"}`
    );

    // Results UI
    await page.goto(`${BASE}/lab-results`);
    await page.getByLabel("Department").selectOption("");
    const pendingSelect = page.getByLabel("Pending result");
    await pendingSelect.locator("option", { hasText: PATIENT.name }).first().waitFor({ timeout: 20_000 });
    const pendingValue = await pendingSelect.locator("option", { hasText: PATIENT.name }).first().getAttribute("value");
    await pendingSelect.selectOption(pendingValue);
    const resultInput = page.locator("tr", { hasText: PARAM_NAME }).locator("input:not([disabled])").first();
    await resultInput.fill("92");
    await page.getByRole("button", { name: "Save draft" }).click();
    await page.waitForTimeout(1000);
    await page.getByRole("button", { name: "Technician approve" }).click();
    await page.getByText(/sent to pathologist queue/i).first().waitFor({ timeout: 30_000 });
    await shot(page, "18-results-approved");

    // Pathologist approval UI
    await uiLogin(page, SUBDOMAIN, STAFF.pathologist.email);
    await page.goto(`${BASE}/pathologist`);
    await page.locator(".pathologist-queue-item button.linkish", { hasText: PATIENT.name }).first().click();
    await page.getByRole("button", { name: /Approve & E-Sign/i }).click();
    await page.getByText(/Verified/i).first().waitFor({ timeout: 45_000 });
    await shot(page, "19-pathologist-verified");
    const resultRows = await dbQuery(
      db,
      `SELECT id, status, pathologist_name, pathologist_license FROM lab_results WHERE tenant_id = $1 AND order_id = $2`,
      [SUBDOMAIN, orderId]
    );
    evidence.artifacts.labResults = resultRows;
    record(
      "workflow.pathologist-db",
      resultRows.some((r) => r.status === "PATHOLOGIST_VERIFIED" || r.status === "PATHOLOGIST_APPROVED") ? "PASS" : "FAIL",
      `lab_results: ${resultRows.map((r) => `${r.status}/${r.pathologist_name ?? "-"}`).join(", ") || "none"}`
    );

    // PDF + QR
    const generated = await api(`/api/reports/generate/${orderId}`, {
      method: "POST",
      token: pathUser.token,
      tenant: SUBDOMAIN
    });
    const verifyUrl = generated.body?.data?.report?.verifyUrl ?? generated.body?.report?.verifyUrl ?? "";
    const verifyToken = verifyUrl ? new URL(verifyUrl, "http://localhost").searchParams.get("t") : "";
    record(
      "workflow.report-generate",
      generated.ok && verifyToken ? "PASS" : "FAIL",
      generated.ok ? `Report generated; verify token present=${Boolean(verifyToken)}` : `Generate failed ${generated.status} ${JSON.stringify(generated.body)}`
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
    evidence.artifacts.pdfTextPreview = pdfText.slice(0, 2000);
    const pdfHasBrand = pdfText.includes(BRANDING_NAME);
    const pdfHasNabl = pdfText.includes(NABL);
    const pdfHasPatient = pdfText.includes(PATIENT.name);
    const pdfHasTest = pdfText.includes(TEST_NAME) || pdfText.includes(PARAM_NAME);
    const pdfHasDemo = /Demo Lab|Apollo Pathology|DiagLab Diagnostics/i.test(pdfText);
    const pdfHasPathologist = pdfText.includes(PATHOLOGIST_PROFILE.fullName) || pdfText.includes(PATHOLOGIST_PROFILE.medicalLicenseNumber);
    record(
      "pdf.matches-new-tenant-template",
      pdfHasBrand && pdfHasNabl && pdfHasPatient && pdfHasTest && !pdfHasDemo ? "PASS" : "FAIL",
      `PDF brand=${pdfHasBrand} nabl=${pdfHasNabl} patient=${pdfHasPatient} test=${pdfHasTest} pathologist=${pdfHasPathologist} leakedOtherLab=${pdfHasDemo}`
    );
    if (!pdfHasPathologist) {
      record(
        "pdf.signature-identity",
        "FAIL",
        "Generated PDF text did not contain the new tenant pathologist name or licence"
      );
    } else {
      record("pdf.signature-identity", "PASS", "PDF contains the new tenant pathologist identity");
    }

    if (verifyToken) {
      await page.goto(`${BASE}/verify/${orderId}?t=${encodeURIComponent(verifyToken)}`);
      await page.getByText(/valid|authentic|verified|current/i).first().waitFor({ timeout: 15_000 }).catch(() => undefined);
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

    // Refund path on a second unique order
    const reception = await login(SUBDOMAIN, STAFF.receptionist.email);
    const refundBook = await api("/orders/book", {
      method: "POST",
      token: reception.token,
      tenant: SUBDOMAIN,
      body: {
        patient: { name: REFUND_PATIENT.name, mobile: REFUND_PATIENT.mobile, gender: "FEMALE", ageYears: 33 },
        collectionType: "WALK_IN",
        items: [{ itemType: "TEST", testId: customTest[0].id, quantity: 1 }]
      }
    });
    const refundOrderId = refundBook.body?.data?.order?.id ?? refundBook.body?.order?.id;
    record(
      "workflow.refund-order-book",
      refundBook.ok && refundOrderId ? "PASS" : "FAIL",
      refundBook.ok ? `Refund candidate order ${refundOrderId}` : `Refund order book failed ${refundBook.status}`
    );
    if (refundOrderId) {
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
      await page.getByText(REFUND_PATIENT.name).first().click().catch(() => undefined);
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
      const refundRows = await dbQuery(
        db,
        `SELECT amount_minor, status, reason FROM cashier_refunds WHERE tenant_id = $1 AND order_id = $2`,
        [SUBDOMAIN, refundOrderId]
      );
      const refundOrder = await dbQuery(db, `SELECT status FROM order_bookings WHERE tenant_id = $1 AND id = $2`, [
        SUBDOMAIN,
        refundOrderId
      ]);
      evidence.artifacts.refund = { payStatus: paid.status, refunds: refundRows, order: refundOrder[0] };
      record(
        "workflow.refund-db",
        refundRows.length > 0 && refundOrder[0]?.status === "CANCELLED" ? "PASS" : "FAIL",
        `order=${refundOrder[0]?.status} refunds=${JSON.stringify(refundRows)} payHttp=${paid.status}`
      );
    }

    // Persistence after reload
    await uiLogin(page, SUBDOMAIN, ADMIN_EMAIL);
    await page.goto(`${BASE}/settings/tenant`);
    const brandingValue = await page.getByLabel("Facility / Hospital Name *").inputValue();
    const templateValue = await page.getByLabel("PDF Engine Mode").inputValue();
    record(
      "persistence.reload-settings",
      brandingValue === BRANDING_NAME && templateValue === "DETAILED" ? "PASS" : "FAIL",
      `After reload branding=${brandingValue} template=${templateValue}`
    );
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

    // Isolation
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
      const demoSeesNewPatient = await api(`/patients/${patientRows[0].id}`, { token: demoToken, tenant: "demo" });
      const newSeesDemoPatients = await api("/patients", { token: reception.token, tenant: SUBDOMAIN });
      const newPatientList = newSeesDemoPatients.body?.data?.patients ?? newSeesDemoPatients.body?.patients ?? [];
      const leakedDemo = newPatientList.filter((p) => /demo/i.test(p.name) || /demo/i.test(p.phone ?? ""));
      const headerSwap = await api(`/patients/${patientRows[0].id}`, {
        token: reception.token,
        tenant: "demo"
      });
      const demoOrderCatalog = await api("/orders/catalog", { token: demoToken, tenant: "demo" });
      const demoTests = demoOrderCatalog.body?.data?.tests ?? demoOrderCatalog.body?.tests ?? [];
      const newCatalog = await api("/orders/catalog", { token: reception.token, tenant: SUBDOMAIN });
      const newTests = newCatalog.body?.data?.tests ?? newCatalog.body?.tests ?? [];
      const customOnDemo = demoTests.some((t) => t.name === TEST_NAME);
      const customOnNew = newTests.some((t) => t.name === TEST_NAME);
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
        headerSwap.status === 401 || headerSwap.status === 403 || headerSwap.status === 404 ? "PASS" : "FAIL",
        `New-tenant token with x-tenant-id=demo GET own patient returned HTTP ${headerSwap.status}`
      );
      record(
        "isolation.catalog-not-shared",
        customOnNew && !customOnDemo ? "PASS" : "FAIL",
        `Custom test on new tenant=${customOnNew}; same name on demo=${customOnDemo}`
      );

      const demoPdf = await api(`/api/reports/download/${orderId}`, { token: demoToken, tenant: "demo" });
      record(
        "isolation.demo-cannot-download-new-pdf",
        demoPdf.status === 404 || demoPdf.status === 403 || demoPdf.status === 401 ? "PASS" : "FAIL",
        `Demo token download of new-tenant report returned HTTP ${demoPdf.status}`
      );
    }

    const crossTenantDb = await dbQuery(
      db,
      `SELECT
         (SELECT COUNT(*) FROM patients WHERE tenant_id = $1 AND id IN (SELECT id FROM patients WHERE tenant_id = 'demo')) AS overlapping_patient_ids,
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

    // Confirm no default tenant fallback created records under demo
    const demoPollution = await dbQuery(
      db,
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
    record("uat.unhandled", "FAIL", err instanceof Error ? err.stack ?? err.message : String(err));
    try {
      await shot(page, "99-unhandled-failure");
    } catch {
      /* ignore */
    }
  } finally {
    evidence.finishedAt = new Date().toISOString();
    evidence.summary = {
      pass: evidence.checks.filter((c) => c.status === "PASS").length,
      fail: evidence.checks.filter((c) => c.status === "FAIL").length,
      total: evidence.checks.length
    };
    saveEvidence();
    fs.writeFileSync(
      path.join(EVIDENCE_DIR, "credentials.local.json"),
      JSON.stringify(
        {
          executionId: EXECUTION_ID,
          subdomain: SUBDOMAIN,
          adminEmail: ADMIN_EMAIL,
          password: PASSWORD,
          staff: STAFF
        },
        null,
        2
      )
    );
    await db.end().catch(() => undefined);
    await browser.close().catch(() => undefined);
    console.log(`Evidence written to ${EVIDENCE_DIR}`);
    console.log(JSON.stringify(evidence.summary));
  }
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
