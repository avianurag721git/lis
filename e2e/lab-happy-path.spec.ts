import { test, expect, type Page } from "@playwright/test";
import {
  collectSample,
  ensurePathologistProfile,
  getVerifyReport,
  latestVerifyToken,
  loginApi
} from "./helpers/api";

// Each step runs as the role that owns it (segregation of duties is enforced server-side).
const DEMO = {
  tenant: "demo",
  password: "DemoPass123!",
  receptionist: "receptionist@demo.local",
  phlebotomist: "phlebo@demo.local",
  labtech: "labtech@demo.local",
  pathologist: "pathologist@demo.local"
};

const uniquePatient = () => ({
  name: `E2E Patient ${Date.now()}`,
  mobile: `98${String(Date.now()).slice(-8)}`
});

const uiLogin = async (page: Page, email: string): Promise<void> => {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.goto("/login");
  await page.selectOption("#tenantId", DEMO.tenant);
  await page.fill("#email", email);
  await page.fill("#password", DEMO.password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).not.toHaveURL(/\/login/);
};

const addCatalogTest = async (page: Page, filter: string, testName: string): Promise<void> => {
  await page.getByRole("textbox", { name: "Filter catalog" }).fill(filter);
  await page.locator("li", { hasText: testName }).getByRole("button", { name: "Add" }).first().click();
};

const selectPendingResult = async (page: Page, patientName: string, testName: RegExp): Promise<void> => {
  const pendingSelect = page.getByLabel("Pending result");
  await expect(pendingSelect.locator("option", { hasText: patientName }).filter({ hasText: testName })).toHaveCount(1, {
    timeout: 20_000
  });
  const value = await pendingSelect
    .locator("option", { hasText: patientName })
    .filter({ hasText: testName })
    .getAttribute("value");
  if (!value) throw new Error(`No pending result for ${patientName} ${testName}`);
  await pendingSelect.selectOption(value);
};

test.describe("Lab happy path", () => {
  test("book → barcode → receive → results → pathologist sign-off → PDF verify", async ({ page }) => {
    test.setTimeout(240_000);
    const patient = uniquePatient();

    await uiLogin(page, DEMO.receptionist);
    await page.goto("/orders");
    await page.getByRole("textbox", { name: "Search patients" }).fill(patient.mobile);
    await expect(page.getByText(/No matches|Registering as a new patient/i).first()).toBeVisible({ timeout: 15_000 });
    await page.getByLabel("Full name").fill(patient.name);
    await page.getByLabel("Mobile", { exact: true }).fill(patient.mobile);
    await page.getByRole("combobox", { name: "Gender" }).selectOption("MALE");
    await page.getByRole("spinbutton", { name: "Age Years" }).fill("40");

    await addCatalogTest(page, "Liver Function", "Liver Function Test (LFT)");
    await addCatalogTest(page, "Kidney Function", "Kidney Function Test (KFT)");

    await page.getByRole("button", { name: "Book order & generate barcodes" }).click();
    await expect(page.getByText(/booked/i).first()).toBeVisible({ timeout: 20_000 });

    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.locator(".tube-sticker").first()).toBeVisible();
    const barcodes = [
      ...new Set(
        (await page.locator(".tube-sticker").allTextContents())
          .map((t) => t.match(/ORD-[A-Z0-9-]+?-[A-Z0-9]+-\d{2}/i)?.[0] ?? "")
          .filter(Boolean)
      )
    ];
    expect(barcodes.length).toBeGreaterThan(0);
    await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();

    const phlebo = await loginApi(DEMO.phlebotomist);
    let orderId = "";
    for (const barcode of barcodes) {
      orderId = (await collectSample(phlebo.accessToken, barcode)).orderId;
    }

    await uiLogin(page, DEMO.labtech);
    await page.goto("/lab-receiving");
    for (const barcode of barcodes) {
      await page.getByPlaceholder(/Scan BAR/i).fill(barcode);
      await page.getByRole("button", { name: "Rapid scan" }).click();
      await expect(page.getByText(/Received in lab|Already in lab/i).first()).toBeVisible();
    }

    await page.goto("/lab-results");
    await page.getByLabel("Department").selectOption("");
    await selectPendingResult(page, patient.name, /Liver Function|LFT/i);

    await fillResultByParam(page, "Bilirubin Total", "1.0");
    await fillResultByParam(page, "Bilirubin Direct", "0.3");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(rowInput(page, "Bilirubin Indirect")).toHaveValue(/0\.7/);

    await fillResultByParam(page, "Total Protein", "7.0");
    await fillResultByParam(page, "Albumin", "4.0");
    await fillResultByParam(page, "SGOT (AST)", "25");
    await fillResultByParam(page, "SGOT/AST", "25");
    await fillResultByParam(page, "SGPT (ALT)", "30");
    await fillResultByParam(page, "SGPT/ALT", "30");
    await fillResultByParam(page, "Alkaline Phosphatase", "80");
    await page.getByRole("button", { name: "Technician approve" }).click();
    await expect(page.getByText(/sent to pathologist queue/i).first()).toBeVisible({ timeout: 45_000 });

    await page.getByLabel("Department").selectOption("");
    await selectPendingResult(page, patient.name, /Kidney Function|KFT/i);
    await fillResultByParam(page, "Serum Creatinine", "1.0");
    await fillResultByParam(page, "Urea", "25");
    await fillResultByParam(page, "Uric Acid", "5.5");
    await fillResultByParam(page, "Sodium (Na)", "140");
    await fillResultByParam(page, "Potassium (K)", "4.2");
    await fillResultByParam(page, "Chloride (Cl)", "102");
    await page.getByRole("button", { name: "Save draft" }).click();
    // CKD-EPI 2021 for MALE, age 40, Scr 1.0 rounds to 97.575
    await expect(rowInput(page, "eGFR")).toHaveValue(/97\.575|97\.58/);
    await page.getByRole("button", { name: "Technician approve" }).click();
    await expect(page.getByText(/sent to pathologist queue/i).first()).toBeVisible({ timeout: 45_000 });

    const pathologist = await loginApi(DEMO.pathologist);
    await ensurePathologistProfile(pathologist.accessToken);

    await uiLogin(page, DEMO.pathologist);
    await page.goto("/pathologist");
    await expect(page.getByText(/Queue/i).first()).toBeVisible();
    for (let i = 0; i < 2; i++) {
      await page.locator(".pathologist-queue-item button.linkish", { hasText: patient.name }).first().click();
      await page.getByRole("button", { name: /Approve & E-Sign/i }).click();
      await expect(page.getByText(/Verified/i).first()).toBeVisible({ timeout: 45_000 });
    }

    const verifyToken = await latestVerifyToken(pathologist.accessToken, orderId);
    const verify = await getVerifyReport(orderId, verifyToken);
    expect(verify.data?.valid).toBe(true);

    const unsigned = await getVerifyReport(orderId);
    expect(unsigned.data?.valid ?? false).toBe(false);
  });
});

const rowInput = (page: Page, paramName: string) => page.locator("tr", { hasText: paramName }).locator("input").first();

const fillResultByParam = async (page: Page, paramName: string, value: string) => {
  const inputs = page.locator("tr", { hasText: paramName }).locator("input:not([disabled])");
  const count = await inputs.count();
  if (count === 0) return;
  for (let i = 0; i < count; i++) {
    await inputs.nth(i).fill(value);
  }
};
