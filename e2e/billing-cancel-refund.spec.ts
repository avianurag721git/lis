import { test, expect, type Page } from "@playwright/test";
import { API, loginApi, PASSWORD, TENANT } from "./helpers/api";

const MANAGER = "admin@demo.local";
const RECEPTION = "receptionist@demo.local";

const call = async (path: string, token: string, init: RequestInit = {}) => {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "x-tenant-id": TENANT,
      Authorization: `Bearer ${token}`,
      ...(init.headers ?? {})
    }
  });
  const body = (await res.json().catch(() => null)) as any;
  return { status: res.status, headers: res.headers, body };
};

const uiLogin = async (page: Page, email: string): Promise<void> => {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.goto("/login");
  await page.selectOption("#tenantId", TENANT);
  await page.fill("#email", email);
  await page.fill("#password", PASSWORD);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).not.toHaveURL(/\/login/);
};

test.describe("Billing cancellation and refunds", () => {
  test("booking retry is idempotent; paid bill cancelled from View bills; refund paid out once", async ({ page }) => {
    test.setTimeout(480_000);
    const reception = await loginApi(RECEPTION);
    const manager = await loginApi(MANAGER);

    const catalog = await call("/orders/catalog", reception.accessToken);
    const testItem = (catalog.body.data.tests as Array<{ id: string; priceMinor: number }>).find((t) => t.priceMinor > 0);
    expect(testItem, "demo catalog needs a priced test").toBeTruthy();

    const stamp = Date.now();
    const patientName = `E2E Refund ${stamp}`;
    const payload = {
      collectionType: "WALK_IN",
      patient: { name: patientName, mobile: `97${String(stamp).slice(-8)}`, gender: "FEMALE", ageYears: 35 },
      items: [{ itemType: "TEST", testId: testItem!.id, quantity: 1 }]
    };
    const key = `e2e-book-${stamp}`;
    const first = await call("/orders/book", reception.accessToken, {
      method: "POST",
      body: JSON.stringify(payload),
      headers: { "Idempotency-Key": key }
    });
    expect(first.status).toBe(201);
    const retry = await call("/orders/book", reception.accessToken, {
      method: "POST",
      body: JSON.stringify(payload),
      headers: { "Idempotency-Key": key }
    });
    expect(retry.status).toBe(200);
    expect(retry.headers.get("idempotent-replayed")).toBe("true");
    const orderId: string = first.body.data.order.id;
    const orderNumber: string = first.body.data.order.orderNumber;
    expect(retry.body.data.order.id).toBe(orderId);

    await uiLogin(page, MANAGER);
    await page.goto(`/billing?orderId=${orderId}`);
    await expect(page.locator(".billing-desk-main-title", { hasText: patientName })).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: /Collect & create invoice/i }).click();
    await expect(page.locator(".billing-settle-success")).toBeVisible({ timeout: 120_000 });
    await page.getByRole("button", { name: "Open in View bills" }).click();

    await expect(page.locator(".billing-desk-main-title", { hasText: patientName })).toBeVisible({ timeout: 60_000 });
    await page.getByTestId("bill-cancel-open").click();
    await expect(page.getByTestId("bill-cancel-confirm")).toBeDisabled();
    await page.getByTestId("bill-cancel-reason").fill("Patient left before sample collection");
    await page.getByTestId("bill-cancel-confirm").click();
    await expect(page.getByText(/Bill cancelled\. A refund of/)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("This bill has been cancelled.")).toBeVisible();

    await page.getByTestId("refund-complete-open").click();
    await page.getByTestId("refund-method").selectOption("UPI");
    await expect(page.getByTestId("refund-complete-submit")).toBeDisabled();
    await page.getByTestId("refund-method").selectOption("CASH");
    await page.getByTestId("refund-reference").fill(`Counter receipt ${stamp}`);
    await page.getByTestId("refund-complete-submit").click();
    await expect(page.locator(".billing-status-pill--refund-completed")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/Paid out via Cash from counter/)).toBeVisible();

    const refunds = await call(`/cashier/refunds?orderId=${orderId}`, manager.accessToken);
    expect(refunds.body.data.refunds).toHaveLength(1);
    const refund = refunds.body.data.refunds[0];
    expect(refund.status).toBe("COMPLETED");
    expect(refund.method).toBe("CASH");
    expect(refund.completedByUserId).toBe(manager.userId);
    expect(refund.amountMinor).toBeGreaterThan(0);

    const again = await call(`/cashier/refunds/${refund.id}/complete`, manager.accessToken, {
      method: "POST",
      body: JSON.stringify({ method: "CASH" })
    });
    expect(again.status).toBe(200);
    expect(again.body.data.alreadyCompleted).toBe(true);

    const rejectAfter = await call(`/cashier/refunds/${refund.id}/reject`, manager.accessToken, {
      method: "POST",
      body: JSON.stringify({ reason: "Should not be possible" })
    });
    expect(rejectAfter.status).toBe(409);

    const cancelAgain = await call(`/orders/${orderId}/cancel`, manager.accessToken, {
      method: "POST",
      body: JSON.stringify({ reason: "Duplicate cancel attempt" })
    });
    expect(cancelAgain.status).toBe(409);
    const stillOne = await call(`/cashier/refunds?orderId=${orderId}`, manager.accessToken);
    expect(stillOne.body.data.refunds).toHaveLength(1);

    const receptionCancel = await call(`/orders/${orderId}/cancel`, reception.accessToken, {
      method: "POST",
      body: JSON.stringify({ reason: "Receptionist attempt" })
    });
    expect(receptionCancel.status).toBe(403);

    const invoices = await call(`/cashier/invoices?q=${encodeURIComponent(orderNumber)}`, manager.accessToken);
    const inv = invoices.body.data.invoices.find((i: { orderId: string }) => i.orderId === orderId);
    expect(inv.status).toBe("CANCELLED");
    expect(inv.orderStatus).toBe("CANCELLED");
    expect(inv.pendingRefunds).toBe(0);
    expect(inv.refundedAmountMinor).toBe(refund.amountMinor);
  });
});
