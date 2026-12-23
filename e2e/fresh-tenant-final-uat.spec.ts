import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { API } from "./helpers/api";

/**
 * Final fresh-tenant acceptance run. Every customer-facing configuration step goes through the browser UI.
 * Direct API calls are used only to READ evidence (GET) and to probe that forbidden access is refused.
 * Creates a brand-new tenant, so it only runs when UAT_FINAL=1. Resume an interrupted run with UAT_EXEC_ID.
 */
test.skip(!process.env.UAT_FINAL, "Final fresh-tenant UAT runs only with UAT_FINAL=1");
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 60_000, navigationTimeout: 120_000 });

const LONG = 120_000;
const today = new Date();
const ymd = today.toISOString().slice(0, 10).replace(/-/g, "");
const EXEC = process.env.UAT_EXEC_ID ?? `UAT-FT-FINAL-${ymd}-${Math.random().toString(36).slice(2, 8)}`;
const EVIDENCE = path.join(process.cwd(), "docs", "engineering", "fresh-tenant-uat", EXEC);
const SHOTS = path.join(EVIDENCE, "screenshots");
const STATE_FILE = path.join(os.tmpdir(), `${EXEC}.state.json`);

type Staff = { key: string; name: string; email: string; role: string; password: string; changed: boolean };
type State = {
  exec: string;
  stamp: string;
  subdomain: string;
  labName: string;
  tenantId: string;
  admin: { name: string; email: string; password: string };
  staff: Record<string, Staff>;
  patient: { name: string; mobile: string; dob: string; expectedAge: number };
  refundPatient: { name: string; mobile: string };
  orderId: string;
  refundOrderId: string;
  done: string[];
  evidence: Record<string, Record<string, unknown>>;
};

const isoLocal = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const initState = (): State => {
  const stamp = Date.now().toString(36);
  // Turns 41 tomorrow: completed years must be 40 everywhere (UAT D18 showed 41 / 40 / 40.999).
  const dob = new Date(today.getFullYear() - 41, today.getMonth(), today.getDate() + 1);
  const digits = String(Date.now()).slice(-8);
  return {
    exec: EXEC,
    stamp,
    subdomain: `uatfinal${stamp}`,
    labName: `Final UAT Pathology ${stamp.toUpperCase()}`,
    tenantId: "",
    admin: { name: "Uat Lab Manager", email: `manager.${stamp}@uat-final.test`, password: `Uat-Manager-${stamp}-Pass!` },
    staff: {
      reception: { key: "reception", name: "Uat Front Desk", email: `desk.${stamp}@uat-final.test`, role: "RECEPTIONIST", password: "", changed: false },
      phlebo: { key: "phlebo", name: "Uat Phlebotomist", email: `phlebo.${stamp}@uat-final.test`, role: "PHLEBOTOMIST", password: "", changed: false },
      tech: { key: "tech", name: "Uat Technician", email: `tech.${stamp}@uat-final.test`, role: "LAB_TECH", password: "", changed: false },
      path: { key: "path", name: "Dr Uat Pathologist", email: `path.${stamp}@uat-final.test`, role: "PATHOLOGIST", password: "", changed: false }
    },
    patient: { name: `Synthetic Patient ${stamp.toUpperCase()}`, mobile: `96${digits}`, dob: isoLocal(dob), expectedAge: 40 },
    refundPatient: { name: `Synthetic Refund ${stamp.toUpperCase()}`, mobile: `95${digits}` },
    orderId: "",
    refundOrderId: "",
    done: [],
    evidence: {}
  };
};

const load = (): State => (fs.existsSync(STATE_FILE) ? (JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) as State) : initState());

/** Evidence written to the repo never contains passwords. */
const save = (s: State): void => {
  fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));
  fs.mkdirSync(SHOTS, { recursive: true });
  const publicView = {
    executionId: s.exec,
    tenantId: s.tenantId,
    subdomain: s.subdomain,
    labName: s.labName,
    adminEmail: s.admin.email,
    staff: Object.values(s.staff).map(({ name, email, role, changed }) => ({ name, email, role, passwordChangedOnFirstLogin: changed })),
    syntheticPatient: { name: s.patient.name, dob: s.patient.dob, expectedAgeYears: s.patient.expectedAge },
    orderId: s.orderId,
    refundOrderId: s.refundOrderId,
    sectionsPassed: s.done,
    evidence: s.evidence
  };
  fs.writeFileSync(path.join(EVIDENCE, "evidence.json"), JSON.stringify(publicView, null, 2));
};

let state = load();
const record = (section: string, key: string, value: unknown): void => {
  state.evidence[section] = { ...(state.evidence[section] ?? {}), [key]: value };
  save(state);
};
const shot = async (page: Page, name: string): Promise<void> => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
};
const section = (id: string): void => {
  state = load();
  test.skip(state.done.includes(id), `${id} already passed in ${EXEC}`);
};
const pass = (id: string): void => {
  if (!state.done.includes(id)) state.done.push(id);
  save(state);
};

// ── Read-only API helpers (evidence + refusal probes only) ─────────────────────────────
const apiLogin = async (tenant: string, email: string, password: string): Promise<string> => {
  const res = await fetch(`${API}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-tenant-id": tenant },
    body: JSON.stringify({ email, password })
  });
  expect(res.status, `login ${email}`).toBe(200);
  return ((await res.json()) as { accessToken: string }).accessToken;
};
const apiGet = async (p: string, token: string, tenant: string) => {
  const res = await fetch(`${API}${p}`, { headers: { "x-tenant-id": tenant, Authorization: `Bearer ${token}` } });
  const type = res.headers.get("content-type") ?? "";
  const body = type.includes("application/pdf") ? Buffer.from(await res.arrayBuffer()) : await res.json().catch(() => null);
  return { status: res.status, body: body as any };
};
const pdfText = (pdf: Buffer): string => {
  const file = path.join(os.tmpdir(), `${EXEC}-${Date.now()}.pdf`);
  fs.writeFileSync(file, pdf);
  try {
    const py = `from pypdf import PdfReader\nr = PdfReader(r'''${file}''')\nprint("\\n".join((p.extract_text() or "") for p in r.pages))`;
    const out = spawnSync("python", ["-c", py], { encoding: "utf8" });
    if (out.status !== 0) throw new Error(out.stderr);
    return out.stdout;
  } finally {
    fs.rmSync(file, { force: true });
  }
};

// ── UI helpers ─────────────────────────────────────────────────────────────────────────
const signIn = async (page: Page, email: string, password: string): Promise<void> => {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.goto("/login");
  await expect(page.locator("#tenantId")).toBeEnabled({ timeout: LONG });
  await page.selectOption("#tenantId", state.tenantId);
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: LONG });
};

/** Staff sign in with the one-time password and must choose their own before doing anything. */
const staffSignIn = async (page: Page, key: string): Promise<void> => {
  const s = state.staff[key];
  if (s.changed) {
    await signIn(page, s.email, s.password);
    return;
  }
  await signIn(page, s.email, s.password);
  await expect(page.getByText("Choose a new password to continue")).toBeVisible({ timeout: LONG });
  const next = `Uat-${key}-${state.stamp}-Own!`;
  await page.getByLabel("Temporary password").fill(s.password);
  await page.getByLabel("New password", { exact: true }).fill(next);
  await page.getByLabel("Confirm new password").fill(next);
  await page.getByTestId("change-password-submit").click();
  await expect(page.getByText("Choose a new password to continue")).toHaveCount(0, { timeout: LONG });
  state.staff[key] = { ...s, password: next, changed: true };
  save(state);
};

const catalogRow = (page: Page, code: string) => page.getByTestId(`catalog-row-${code}`);

const setPrice = async (page: Page, code: string, name: string, rupees: string, reason?: string): Promise<void> => {
  await page.getByTestId("catalog-search").fill(code);
  await catalogRow(page, code).getByRole("button", { name: `Edit price and turnaround for ${name}` }).click();
  await page.getByTestId("edit-test-price").fill(rupees);
  if (reason) await page.getByTestId("edit-test-reason").fill(reason);
  await page.getByTestId("edit-test-save").click();
  await expect(page.getByTestId("edit-test-save")).toHaveCount(0, { timeout: LONG });
  await expect(catalogRow(page, code).getByTestId("catalog-row-price")).toContainText(rupees, { timeout: LONG });
};

const addTestToOrder = async (page: Page, filter: string, testName: string): Promise<void> => {
  await page.getByRole("textbox", { name: "Filter catalog" }).fill(filter);
  await page.locator("li", { hasText: testName }).getByRole("button", { name: "Add" }).first().click();
};

const fillResult = async (page: Page, paramName: string, value: string): Promise<void> => {
  const inputs = page.locator("tr", { hasText: paramName }).locator("input:not([disabled])");
  await expect(inputs.first()).toBeVisible({ timeout: LONG });
  const n = await inputs.count();
  for (let i = 0; i < n; i++) await inputs.nth(i).fill(value);
};

const selectPending = async (page: Page, testName: RegExp): Promise<void> => {
  const pending = page.getByLabel("Pending result");
  const option = pending.locator("option", { hasText: state.patient.name }).filter({ hasText: testName });
  await expect(option).toHaveCount(1, { timeout: LONG });
  const value = await option.getAttribute("value");
  await pending.selectOption(value!);
};

const STARTER_PRICES: Array<[code: string, name: string, rupees: string]> = [
  ["CBC", "Complete Blood Count (CBC)", "350"],
  ["GLU_F", "Glucose (Fasting)", "150"],
  ["LFT", "LFT Panel", "650"],
  ["KFT", "KFT Panel", "600"],
  ["LIPID", "Lipid Profile", "700"],
  ["EL", "Electrolytes", "400"]
];
const CUSTOM = { department: "Serology UAT", name: "C-Reactive Protein Quantitative", code: "CRPQ", price: "450", param: "CRP Level", unit: "mg/L" };

test.describe(`Fresh-tenant final UAT ${EXEC}`, () => {
  test.beforeAll(() => {
    state = load();
    save(state);
    console.log(`Execution ${EXEC}; evidence → ${EVIDENCE}`);
  });

  test("A. Self-service signup enforces the password policy and lands on /setup", async ({ page }) => {
    test.setTimeout(600_000);
    section("A");
    await page.goto("/signup");
    await page.getByLabel("Lab name").fill(state.labName);
    await page.getByLabel("Lab address (shown on reports)").fill("12 Synthetic Street, Pune 411001");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByLabel("Subdomain").fill(state.subdomain);
    await expect(page.getByText("Available")).toBeVisible({ timeout: LONG });
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("button", { name: /^Starter/ }).click();
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByLabel("Your name").fill(state.admin.name);
    await page.getByLabel("Work email").fill(state.admin.email);

    // 11 characters: refused in the UI before reaching the API.
    await page.locator("#signup-admin-password").fill("Short-pass1");
    await page.locator("#signup-admin-password-confirm").fill("Short-pass1");
    await expect(page.locator("#signup-password-rule")).toHaveClass(/status-error/);
    await expect(page.getByRole("button", { name: "Launch my LIS" })).toBeDisabled();
    // Mismatched confirmation is refused.
    await page.locator("#signup-admin-password").fill(state.admin.password);
    await page.locator("#signup-admin-password-confirm").fill(`${state.admin.password}x`);
    await expect(page.getByText("Passwords do not match.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Launch my LIS" })).toBeDisabled();
    await page.locator("#signup-admin-password-confirm").fill(state.admin.password);
    await shot(page, "A1-signup-admin-step");
    await page.getByRole("button", { name: "Launch my LIS" }).click();

    await expect(page).toHaveURL(/\/setup/, { timeout: 300_000 });
    await expect(page.getByTestId("setup-progress-percent")).toBeVisible({ timeout: LONG });
    state.tenantId = (await page.evaluate(() => localStorage.getItem("dlms_tenant_id"))) ?? "";
    expect(state.tenantId).not.toBe("");
    save(state);
    await expect(page.getByTestId("setup-step-catalog")).toHaveAttribute("data-done", "false");
    await expect(page.getByTestId("setup-step-pricing")).toHaveAttribute("data-done", "false");
    record("A", "initialProgress", await page.getByTestId("setup-progress-percent").textContent());
    await shot(page, "A2-setup-after-signup");

    // Reading the catalog never seeds it.
    const token = await apiLogin(state.tenantId, state.admin.email, state.admin.password);
    const c1 = await apiGet("/orders/catalog", token, state.tenantId);
    const c2 = await apiGet("/orders/catalog", token, state.tenantId);
    expect(c1.status).toBe(200);
    expect(c1.body.data.tests).toHaveLength(0);
    expect(c2.body.data.tests).toHaveLength(0);
    record("A", "catalogTestsAfterTwoReads", c2.body.data.tests.length);
    pass("A");
  });

  test("B. New tenant carries no borrowed identity; login page is tenant-branded", async ({ page }) => {
    test.setTimeout(600_000);
    section("B");
    await signIn(page, state.admin.email, state.admin.password);
    await page.goto("/settings/tenant");
    await expect(page.getByRole("button", { name: "Save All Changes" })).toBeEnabled({ timeout: LONG });
    await expect(page.locator("#tenant-setting-1")).toHaveValue(state.labName);
    await expect(page.locator("#tenant-setting-18")).toHaveValue("");
    await expect(page.locator("#tenant-setting-6")).toHaveValue("");
    await expect(page.locator("#tenant-setting-15")).toHaveValue("");
    record("B", "defaultGstin", "");
    record("B", "defaultNablRegNo", "");
    record("B", "defaultAccreditationLine", "");

    await page.locator("#tenant-setting-8").fill("+91 20 4000 0000");
    await page.locator("#tenant-setting-9").fill(`reports@${state.subdomain}.uat-final.test`);
    await page.locator("#tenant-setting-21").fill("Maharashtra (27)");
    await page.getByRole("button", { name: "Save All Changes" }).click();
    await expect(page.getByText(/saved successfully/i).first()).toBeVisible({ timeout: LONG });
    await page.reload();
    await expect(page.locator("#tenant-setting-21")).toHaveValue("Maharashtra (27)", { timeout: LONG });
    await expect(page.locator("#tenant-setting-18")).toHaveValue("");
    await shot(page, "B1-tenant-settings");

    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.context().clearCookies();
    await page.goto("/login");
    await expect(page.locator("#tenantId")).toBeEnabled({ timeout: LONG });
    await page.selectOption("#tenantId", state.tenantId);
    await expect(page.getByText(state.labName).first()).toBeVisible({ timeout: LONG });
    await shot(page, "B2-login-branded");
    record("B", "loginShowsLabName", true);
    pass("B");
  });

  test("C. Catalog and pricing are configured in the UI with history", async ({ page }) => {
    test.setTimeout(1_500_000);
    section("C");
    await signIn(page, state.admin.email, state.admin.password);
    await page.goto("/settings/catalog");
    await expect(page.getByText("Your catalog is empty.")).toBeVisible({ timeout: LONG });
    await shot(page, "C1-catalog-empty");

    await page.getByTestId("install-starter-catalog").click();
    await expect(page.getByText(/Starter catalog: 7 test\(s\) added/)).toBeVisible({ timeout: 300_000 });
    await expect(catalogRow(page, "CBC").getByTestId("catalog-row-price")).toHaveText("Not set", { timeout: LONG });

    // Installing again is a no-op.
    await page.getByTestId("install-starter-catalog").click();
    await expect(page.getByText(/Starter catalog: 0 test\(s\) added, 7 already present/)).toBeVisible({ timeout: 300_000 });

    // A lab-specific department, test, parameter and assignment.
    await page.getByLabel("Department Name").fill(CUSTOM.department);
    await page.getByRole("button", { name: "Create Department" }).click();
    await expect(page.locator("#catalog-new-test-department option", { hasText: CUSTOM.department })).toHaveCount(1, { timeout: LONG });
    await page.getByLabel("Target Department").selectOption({ label: CUSTOM.department });
    await page.getByLabel("Test Name").fill(CUSTOM.name);
    await page.getByLabel("Code", { exact: true }).fill(CUSTOM.code);
    await page.getByTestId("new-test-price").fill(CUSTOM.price);
    await page.getByRole("button", { name: "Create Test Panel" }).click();
    await page.getByTestId("catalog-search").fill(CUSTOM.code);
    await expect(catalogRow(page, CUSTOM.code).getByTestId("catalog-row-price")).toContainText(CUSTOM.price, { timeout: LONG });

    // Duplicate test is refused with a clear message.
    await page.getByLabel("Target Department").selectOption({ label: CUSTOM.department });
    await page.getByLabel("Test Name").fill(CUSTOM.name);
    await page.getByLabel("Code", { exact: true }).fill(CUSTOM.code);
    await page.getByRole("button", { name: "Create Test Panel" }).click();
    await expect(page.getByText(/already (exists|used by)/i).first()).toBeVisible({ timeout: LONG });
    record("C", "duplicateTestRefused", true);
    await page.getByLabel("Test Name").fill("");
    await page.getByLabel("Code", { exact: true }).fill("");

    await page.getByLabel("Parameter Name").fill(CUSTOM.param);
    await page.getByLabel("Unit", { exact: true }).fill(CUSTOM.unit);
    await page.getByRole("button", { name: "Create Parameter" }).click();
    await expect(page.locator("#catalog-assign-parameter option", { hasText: CUSTOM.param })).toHaveCount(1, { timeout: LONG });
    // The just-created parameter is preselected; on a fresh page nothing is (UAT D10 attached the first global analyte).
    await expect(page.locator("#catalog-assign-parameter option:checked")).toHaveText(`${CUSTOM.param} (${CUSTOM.unit})`);
    await page.reload();
    await expect(page.locator("label", { hasText: "1. Department" }).locator("select option", { hasText: CUSTOM.department })).toHaveCount(1, {
      timeout: LONG
    });
    await page.locator("label", { hasText: "1. Department" }).locator("select").selectOption({ label: CUSTOM.department });
    await page.locator("label", { hasText: "2. Test Panel" }).locator("select").selectOption({ label: `${CUSTOM.name} (${CUSTOM.code})` });
    // The analyte select starts empty: nothing is assigned by accident (UAT D10).
    await expect(page.locator("#catalog-assign-parameter")).toHaveValue("");
    await expect(page.getByRole("button", { name: "Assign Parameter to Test" })).toBeDisabled();
    await page.locator("#catalog-assign-parameter").selectOption({ label: `${CUSTOM.param} (${CUSTOM.unit})` });
    await page.getByRole("button", { name: "Assign Parameter to Test" }).click();
    await expect(page.getByText(`${CUSTOM.param} assigned.`)).toBeVisible({ timeout: LONG });
    await expect(page.getByText("Assigned Parameters (1)")).toBeVisible();
    await shot(page, "C2-custom-test-assigned");

    // Prices for starter tests the lab offers; thyroid is not offered → deactivated.
    for (const [code, name, rupees] of STARTER_PRICES) await setPrice(page, code, name, rupees);
    await page.getByTestId("catalog-search").fill("THY");
    page.once("dialog", (d) => void d.accept());
    await catalogRow(page, "THY").getByRole("button", { name: "Deactivate Thyroid Profile" }).click();
    await expect(catalogRow(page, "THY")).toContainText("Inactive", { timeout: LONG });

    // Changing an existing price needs a reason and is kept in history.
    await page.getByTestId("catalog-search").fill("GLU_F");
    await catalogRow(page, "GLU_F").getByRole("button", { name: "Edit price and turnaround for Glucose (Fasting)" }).click();
    await page.getByTestId("edit-test-price").fill("180");
    await page.getByTestId("edit-test-save").click();
    await expect(page.getByText("Give a reason for changing an existing price")).toBeVisible();
    await page.getByTestId("edit-test-reason").fill("Annual revision");
    await page.getByTestId("edit-test-save").click();
    await expect(catalogRow(page, "GLU_F").getByTestId("catalog-row-price")).toContainText("180", { timeout: LONG });
    await catalogRow(page, "GLU_F").getByRole("button", { name: "Price history for Glucose (Fasting)" }).click();
    const historyRows = page.getByTestId("price-history-table").locator("tbody tr");
    await expect(historyRows.filter({ hasText: "Annual revision" })).toHaveCount(1, { timeout: LONG });
    record("C", "glucosePriceHistoryRows", await historyRows.count());
    await shot(page, "C3-price-history");
    await page.getByRole("button", { name: "Close price history" }).click();

    const token = await apiLogin(state.tenantId, state.admin.email, state.admin.password);
    const catalog = await apiGet("/orders/catalog", token, state.tenantId);
    const codes = (catalog.body.data.tests as Array<{ code: string; priceMinor: number }>).map((t) => `${t.code}:${t.priceMinor}`).sort();
    record("C", "bookableTests", codes);
    expect(codes.some((c) => c.startsWith("THY:"))).toBe(false);
    expect(codes).toContain("GLU_F:18000");
    expect(codes).toContain("CRPQ:45000");
    pass("C");
  });

  test("D. Staff are created in the UI with one-time passwords", async ({ page }) => {
    test.setTimeout(1_200_000);
    section("D");
    await signIn(page, state.admin.email, state.admin.password);
    await page.goto("/settings/staff");
    for (const s of Object.values(state.staff)) {
      if (s.password) continue;
      await page.getByTestId("staff-name").fill(s.name);
      await page.getByTestId("staff-email").fill(s.email);
      await page.getByTestId("staff-role").selectOption(s.role);
      await page.getByTestId("staff-create").click();
      const temp = (await page.getByTestId("temporary-password").textContent({ timeout: LONG }))?.trim() ?? "";
      expect(temp).toMatch(/^\S{16}$/);
      state.staff[s.key] = { ...s, password: temp };
      save(state);
      await page.getByTestId("credential-done").click();
      await expect(page.getByTestId(`staff-row-${s.email}`)).toBeVisible({ timeout: LONG });
      await expect(page.getByTestId("staff-table")).not.toContainText(temp);
    }
    await shot(page, "D1-staff-list");
    record("D", "staffCreated", Object.values(state.staff).map((s) => s.role));

    // A temporary password unlocks nothing but the password change.
    const tempToken = await apiLogin(state.tenantId, state.staff.reception.email, state.staff.reception.password);
    const blocked = await apiGet("/orders/catalog", tempToken, state.tenantId);
    expect(blocked.status).toBe(403);
    record("D", "temporaryPasswordBlockedCode", blocked.body?.code);
    pass("D");
  });

  test("E. Report template is designed, activated and made default in the UI", async ({ page }) => {
    test.setTimeout(900_000);
    section("E");
    await signIn(page, state.admin.email, state.admin.password);
    await page.goto("/settings/report-templates");
    await expect(page.getByRole("heading", { name: "Report templates" })).toBeVisible({ timeout: LONG });
    await page.getByTestId("template-new-name").fill("Standard report");
    await page.getByTestId("template-new-start").selectOption("BLANK");
    await page.getByTestId("template-create").click();
    await expect(page.getByTestId("template-editor")).toBeVisible({ timeout: LONG });
    await expect(page.getByTestId("template-status")).toHaveText("Draft");
    await page.getByTestId("template-activate").click();
    await expect(page.getByTestId("template-status")).toHaveText("Active", { timeout: LONG });
    await page.getByTestId("template-make-default").click();
    await expect(page.getByTestId("template-default-badge")).toBeVisible({ timeout: LONG });
    await shot(page, "E1-template-default");
    record("E", "template", { name: "Standard report", status: "ACTIVE", default: true });
    pass("E");
  });

  test("F. Setup checklist reaches go-live from real configuration", async ({ page }) => {
    test.setTimeout(900_000);
    section("F");
    await signIn(page, state.admin.email, state.admin.password);
    await page.goto("/setup");
    await expect(page.getByTestId("setup-progress-percent")).toBeVisible({ timeout: LONG });
    for (const id of ["branding", "billing", "notifications"]) {
      const step = page.getByTestId(`setup-step-${id}`);
      if ((await step.getAttribute("data-done")) === "true") continue;
      await step.getByRole("button", { name: "Mark as reviewed" }).click();
      await expect(step).toHaveAttribute("data-done", "true", { timeout: LONG });
    }
    for (const id of ["organization", "location", "departments", "catalog", "pricing", "reportTemplates", "staff", "roles"]) {
      await expect(page.getByTestId(`setup-step-${id}`)).toHaveAttribute("data-done", "true", { timeout: LONG });
    }
    await page.getByRole("button", { name: "Mark laboratory ready" }).click();
    await expect(page.getByText(/was marked ready on/)).toBeVisible({ timeout: LONG });
    await expect(page.getByTestId("setup-progress-percent")).toHaveText("100%");
    record("F", "progress", "100%");
    await shot(page, "F1-setup-complete");
    pass("F");
  });

  test("G. Patient to signed report, by role, with integer age and the lab's identity", async ({ page }) => {
    test.setTimeout(2_400_000);
    section("G");
    const p = state.patient;

    if (!state.orderId) {
      await staffSignIn(page, "reception");
      await page.goto("/orders");
      await page.getByRole("textbox", { name: "Search patients" }).fill(p.mobile);
      await expect(page.getByText(/No matches|Registering as a new patient/i).first()).toBeVisible({ timeout: LONG });
      await page.getByLabel("Full name").fill(p.name);
      await page.getByLabel("Mobile", { exact: true }).fill(p.mobile);
      await page.getByRole("combobox", { name: "Gender" }).selectOption("MALE");
      await page.getByLabel("Date of birth").fill(p.dob);
      await expect(page.locator("#patient-age-value")).toHaveValue(String(p.expectedAge));
      // A deactivated test cannot be booked.
      await page.getByRole("textbox", { name: "Filter catalog" }).fill("Thyroid");
      await expect(page.locator("li", { hasText: "Thyroid Profile" })).toHaveCount(0);
      await addTestToOrder(page, "Glucose", "Glucose (Fasting)");
      await addTestToOrder(page, "Reactive", CUSTOM.name);
      await shot(page, "G1-booking");
      await page.getByRole("button", { name: "Book order & generate barcodes" }).click();
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: LONG });
      const barcodes = [
        ...new Set(
          (await page.locator(".tube-sticker").allTextContents())
            .map((t) => t.match(/ORD-[A-Z0-9-]+?-[A-Z0-9]+-\d{2}/i)?.[0] ?? "")
            .filter(Boolean)
        )
      ];
      expect(barcodes.length).toBeGreaterThan(0);
      record("G", "barcodes", barcodes);
      await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
      await page.getByRole("button", { name: /Collect Payment at Cashier/ }).click();
      await expect(page).toHaveURL(/orderId=/, { timeout: LONG });
      state.orderId = new URL(page.url()).searchParams.get("orderId") ?? "";
      save(state);
      await expect(page.locator(".billing-desk-main-title", { hasText: p.name })).toBeVisible({ timeout: LONG });
      // 180 (revised glucose) + 450 (custom CRP): the bill uses the current catalog prices.
      await expect(page.getByText(/630/).first()).toBeVisible({ timeout: LONG });
      await page.getByRole("button", { name: /Collect & create invoice/i }).click();
      await expect(page.locator(".billing-settle-success")).toBeVisible({ timeout: 300_000 });
      await shot(page, "G2-payment-collected");
    }

    const barcodes = state.evidence.G?.barcodes as string[];
    if (!state.evidence.G?.collected) {
      await staffSignIn(page, "phlebo");
      await page.goto("/phlebotomy");
      for (const b of barcodes) {
        await page.getByPlaceholder("Scan tube barcode…").fill(b);
        await page.getByRole("button", { name: "Scan & collect" }).click();
        await expect(page.getByText(`${b} →`)).toBeVisible({ timeout: LONG });
        await expect(page.getByText("Barcode scan failed")).toHaveCount(0);
      }
      record("G", "collected", true);
    }

    if (!state.evidence.G?.techApproved) {
      await staffSignIn(page, "tech");
      await page.goto("/lab-receiving");
      for (const b of barcodes) {
        await page.getByPlaceholder(/Scan BAR/i).fill(b);
        await page.getByRole("button", { name: "Rapid scan" }).click();
        await expect(page.getByText(/Received in lab|Already in lab/i).first()).toBeVisible({ timeout: LONG });
      }
      await page.goto("/lab-results");
      await page.getByLabel("Department").selectOption("");
      await selectPending(page, /Glucose/);
      await expect(page.getByText(new RegExp(`\\b${p.expectedAge}\\s?(Y\\b|years)`)).first()).toBeVisible({ timeout: LONG });
      await expect(page.getByText(/40\.9\d/)).toHaveCount(0);
      await fillResult(page, "Glucose (Fasting)", "92");
      await shot(page, "G3-result-entry");
      await page.getByRole("button", { name: "Technician approve" }).click();
      await expect(page.getByText(/sent to pathologist queue/i).first()).toBeVisible({ timeout: LONG });
      await page.getByLabel("Department").selectOption("");
      await selectPending(page, /Reactive/);
      await fillResult(page, CUSTOM.param, "3.2");
      await page.getByRole("button", { name: "Technician approve" }).click();
      await expect(page.getByText(/sent to pathologist queue/i).first()).toBeVisible({ timeout: LONG });
      record("G", "techApproved", true);
    }

    if (!state.evidence.G?.verified) {
      await staffSignIn(page, "path");
      await page.goto("/pathologist");
      await page.getByLabel("Full name").fill(state.staff.path.name);
      await page.getByLabel("Medical license (MCI / DMC)").fill(`UAT-REG-${state.stamp.toUpperCase()}`);
      await page.getByRole("button", { name: "Save profile" }).click();
      await expect(page.getByText("E-signature profile saved.")).toBeVisible({ timeout: LONG });
      for (let i = 0; i < 2; i++) {
        await page.locator(".pathologist-queue-item button.linkish", { hasText: p.name }).first().click();
        await page.getByRole("button", { name: /Approve & E-Sign/i }).click();
        await expect(page.getByText(/Verified/i).first()).toBeVisible({ timeout: LONG });
        await page.waitForTimeout(2_000);
      }
      await expect(page.getByText(/All tests verified/)).toBeVisible({ timeout: LONG });
      await shot(page, "G4-pathologist-verified");
      record("G", "verified", true);
    }

    // Evidence: the issued PDF (read-only download as the lab manager).
    const token = await apiLogin(state.tenantId, state.admin.email, state.admin.password);
    const pdf = await apiGet(`/api/reports/download/${state.orderId}`, token, state.tenantId);
    expect(pdf.status).toBe(200);
    expect(Buffer.isBuffer(pdf.body)).toBe(true);
    fs.writeFileSync(path.join(EVIDENCE, "final-report.pdf"), pdf.body as Buffer);
    const text = pdfText(pdf.body as Buffer);
    fs.writeFileSync(path.join(EVIDENCE, "final-report.txt"), text);
    const checks = {
      labName: text.includes(state.labName),
      signerIsPathologist: text.includes(state.staff.path.name),
      signerIsNotManager: !text.includes(state.admin.name),
      integerAge: new RegExp(`\\b${p.expectedAge}\\s*Y`).test(text) && !/40\.9\d/.test(text) && !/\b41\s*Y/.test(text),
      noNablClaim: !/NABL/i.test(text),
      noBorrowedGstin: !text.includes("27AABCT1332L000"),
      noDiagLab: !/diaglab/i.test(text),
      glucoseValue: text.includes("92"),
      customValue: text.includes("3.2")
    };
    record("G", "pdfChecks", checks);
    for (const [k, v] of Object.entries(checks)) expect(v, k).toBe(true);

    // Public QR verification page shows this lab's identity.
    const verifyUrl = text.match(/\/verify\/[0-9a-f-]{36}\?t=[A-Za-z0-9._~-]+/)?.[0];
    record("G", "verifyUrlInPdf", Boolean(verifyUrl));
    await page.goto(verifyUrl ?? `/verify/${state.orderId}`);
    await expect(page.locator("body")).not.toContainText(/diaglab/i, { timeout: LONG });
    if (verifyUrl) await expect(page.getByText(state.labName).first()).toBeVisible({ timeout: LONG });
    await shot(page, "G5-public-verify");
    pass("G");
  });

  test("H. Paid bill cancelled and refunded in the UI; tenant isolation and audit hold", async ({ page }) => {
    test.setTimeout(1_800_000);
    section("H");
    const rp = state.refundPatient;

    if (!state.refundOrderId) {
      await staffSignIn(page, "reception");
      await page.goto("/orders");
      await page.getByRole("textbox", { name: "Search patients" }).fill(rp.mobile);
      await expect(page.getByText(/No matches|Registering as a new patient/i).first()).toBeVisible({ timeout: LONG });
      await page.getByLabel("Full name").fill(rp.name);
      await page.getByLabel("Mobile", { exact: true }).fill(rp.mobile);
      await page.getByRole("combobox", { name: "Gender" }).selectOption("FEMALE");
      await page.locator("#patient-age-value").fill("29");
      await addTestToOrder(page, "Complete Blood", "Complete Blood Count (CBC)");
      await page.getByRole("button", { name: "Book order & generate barcodes" }).click();
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: LONG });
      await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
      await page.getByRole("button", { name: /Collect Payment at Cashier/ }).click();
      await expect(page).toHaveURL(/orderId=/, { timeout: LONG });
      state.refundOrderId = new URL(page.url()).searchParams.get("orderId") ?? "";
      save(state);
    }

    await signIn(page, state.admin.email, state.admin.password);
    if (!state.evidence.H?.cancelled) {
      await page.goto(`/billing?orderId=${state.refundOrderId}`);
      await expect(page.locator(".billing-desk-main-title", { hasText: rp.name })).toBeVisible({ timeout: LONG });
      await page.getByRole("button", { name: /Collect & create invoice/i }).click();
      await expect(page.locator(".billing-settle-success")).toBeVisible({ timeout: 300_000 });

      // A receptionist cannot cancel a paid bill.
      const deskToken = await apiLogin(state.tenantId, state.staff.reception.email, state.staff.reception.password);
      const res = await fetch(`${API}/orders/${state.refundOrderId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-tenant-id": state.tenantId, Authorization: `Bearer ${deskToken}` },
        body: JSON.stringify({ reason: "Receptionist attempt" })
      });
      expect(res.status).toBe(403);
      record("H", "receptionistCancelStatus", res.status);

      await page.getByRole("button", { name: "Open in View bills" }).click();
      await expect(page.locator(".billing-desk-main-title", { hasText: rp.name })).toBeVisible({ timeout: LONG });
      await page.getByTestId("bill-cancel-open").click();
      await expect(page.getByTestId("bill-cancel-confirm")).toBeDisabled();
      await page.getByTestId("bill-cancel-reason").fill("Patient left before sample collection");
      await page.getByTestId("bill-cancel-confirm").click();
      await expect(page.getByText(/Bill cancelled\. A refund of/)).toBeVisible({ timeout: LONG });
      await shot(page, "H1-bill-cancelled");
      record("H", "cancelled", true);
    }
    if (!state.evidence.H?.refunded) {
      await page.getByTestId("refund-complete-open").click();
      await page.getByTestId("refund-method").selectOption("CASH");
      await page.getByTestId("refund-reference").fill(`Counter receipt ${state.stamp}`);
      await page.getByTestId("refund-complete-submit").click();
      await expect(page.locator(".billing-status-pill--refund-completed")).toBeVisible({ timeout: LONG });
      await shot(page, "H2-refund-paid-out");
      record("H", "refunded", true);
    }

    const token = await apiLogin(state.tenantId, state.admin.email, state.admin.password);
    const refunds = await apiGet(`/cashier/refunds?orderId=${state.refundOrderId}`, token, state.tenantId);
    expect(refunds.body.data.refunds).toHaveLength(1);
    const refund = refunds.body.data.refunds[0];
    expect(refund.status).toBe("COMPLETED");
    expect(refund.method).toBe("CASH");
    expect(refund.amountMinor).toBeGreaterThanOrEqual(35_000);
    expect(refund.completedByUserId).toBeTruthy();
    record("H", "refund", { status: refund.status, method: refund.method, amountMinor: refund.amountMinor, completedAt: refund.completedAt });

    // Tenant isolation: neither tenant's credentials open the other's data.
    const demoToken = await apiLogin("demo", "admin@demo.local", "DemoPass123!");
    const crossIn = await apiGet("/orders/catalog", demoToken, state.tenantId);
    const crossOut = await apiGet("/orders/catalog", token, "demo");
    expect([401, 403]).toContain(crossIn.status);
    expect([401, 403]).toContain(crossOut.status);
    const own = await apiGet("/orders/catalog", token, state.tenantId);
    const ownNames = (own.body.data.tests as Array<{ name: string }>).map((t) => t.name);
    expect(ownNames).not.toContain("Liver Function Test (LFT)");
    record("H", "isolation", { demoTokenOnNewTenant: crossIn.status, newTokenOnDemo: crossOut.status, ownBookableTests: ownNames.length });

    // Audit trail: tenant-scoped, covers the money events, never stores patient identity.
    const audit = await apiGet(`/audit-logs?page=1&limit=100`, token, state.tenantId);
    expect(audit.status).toBe(200);
    const auditJson = JSON.stringify(audit.body);
    const actions = ["BILL_CANCELLED", "REFUND_COMPLETED"].filter((a) => auditJson.includes(a));
    expect(actions).toEqual(["BILL_CANCELLED", "REFUND_COMPLETED"]);
    const leaks = [state.patient.name, state.patient.mobile, state.patient.dob, rp.name, rp.mobile].filter((v) => auditJson.includes(v));
    expect(leaks).toEqual([]);
    expect(auditJson).not.toContain("demo.local");
    record("H", "audit", { actionsFound: actions, patientIdentityLeaks: leaks.length });
    await page.goto("/audit-logs");
    await expect(page.getByText("REFUND_COMPLETED").first()).toBeVisible({ timeout: LONG });
    await shot(page, "H3-audit-log");
    pass("H");
  });
});
