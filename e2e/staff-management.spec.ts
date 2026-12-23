import { test, expect, type Page } from "@playwright/test";
import { API, PASSWORD, TENANT } from "./helpers/api";

const MANAGER = "admin@demo.local";

const rawLogin = (email: string, password: string) =>
  fetch(`${API}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-tenant-id": TENANT },
    body: JSON.stringify({ email, password })
  });

const login = async (page: Page, email: string, password: string): Promise<void> => {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.goto("/login");
  await expect(page.locator("#tenantId")).toBeEnabled({ timeout: 60_000 });
  await page.selectOption("#tenantId", TENANT);
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.getByRole("button", { name: /sign in/i }).click();
};

test.describe("Staff management", () => {
  test("create staff → one-time temporary password → forced change → deactivate blocks sign-in", async ({ page }) => {
    test.setTimeout(600_000);
    const stamp = Date.now().toString(36);
    const email = `e2e.tech.${stamp}@demo.local`;
    const newPassword = `Lab-Tech-${stamp}-Secure!`;

    await login(page, MANAGER, PASSWORD);
    await expect(page).not.toHaveURL(/\/login/, { timeout: 60_000 });
    await page.goto("/settings/staff");
    await page.getByTestId("staff-name").fill(`E2E Technician ${stamp}`);
    await page.getByTestId("staff-email").fill(email);
    await page.getByTestId("staff-role").selectOption("LAB_TECH");
    await page.getByTestId("staff-create").click();

    const tempPassword = (await page.getByTestId("temporary-password").textContent({ timeout: 60_000 }))?.trim() ?? "";
    expect(tempPassword).toMatch(/^\S{16}$/);
    await page.getByTestId("credential-done").click();
    await expect(page.getByTestId("temporary-password")).toHaveCount(0);
    await expect(page.getByTestId(`staff-row-${email}`)).toBeVisible({ timeout: 60_000 });
    // Shown once: the list never contains the password.
    await expect(page.getByTestId("staff-table")).not.toContainText(tempPassword);

    // Temporary password works only for changing the password.
    const tempLogin = await rawLogin(email, tempPassword);
    expect(tempLogin.status).toBe(200);
    const tempToken = ((await tempLogin.json()) as { accessToken: string }).accessToken;
    const blocked = await fetch(`${API}/orders/catalog`, {
      headers: { "x-tenant-id": TENANT, Authorization: `Bearer ${tempToken}` }
    });
    expect(blocked.status).toBe(403);
    expect(((await blocked.json()) as { code: string }).code).toBe("PASSWORD_CHANGE_REQUIRED");

    await login(page, email, tempPassword);
    await expect(page.getByText("Choose a new password to continue")).toBeVisible({ timeout: 60_000 });
    await page.getByLabel("Temporary password").fill(tempPassword);
    await page.getByLabel("New password", { exact: true }).fill(newPassword);
    await page.getByLabel("Confirm new password").fill(newPassword);
    await page.getByTestId("change-password-submit").click();
    await expect(page.getByText("Choose a new password to continue")).toHaveCount(0, { timeout: 60_000 });

    expect((await rawLogin(email, tempPassword)).status).toBe(401);
    const realLogin = await rawLogin(email, newPassword);
    expect(realLogin.status).toBe(200);
    const techToken = ((await realLogin.json()) as { accessToken: string }).accessToken;

    // Deactivate from the manager UI.
    await login(page, MANAGER, PASSWORD);
    await expect(page).not.toHaveURL(/\/login/, { timeout: 60_000 });
    await page.goto("/settings/staff");
    page.once("dialog", (d) => void d.accept());
    await page.getByTestId(`staff-toggle-${email}`).click();
    await expect(page.getByTestId(`staff-row-${email}`)).toContainText(/inactive/i, { timeout: 60_000 });

    const afterLogin = await rawLogin(email, newPassword);
    expect(afterLogin.status).toBe(403);
    expect(((await afterLogin.json()) as { code: string }).code).toBe("ACCOUNT_DISABLED");
    const existingSession = await fetch(`${API}/auth/me`, {
      headers: { "x-tenant-id": TENANT, Authorization: `Bearer ${techToken}` }
    });
    expect(existingSession.status).toBe(401);
  });
});
