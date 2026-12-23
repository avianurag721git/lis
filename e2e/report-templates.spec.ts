import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import pg from "pg";
import { test, expect, type Page } from "@playwright/test";
import { API, loginApi, PASSWORD, TENANT } from "./helpers/api";

/**
 * Report template builder acceptance (20 steps). Configuration is done in the browser as the lab
 * manager; invariants (versions immutable, signer = verifying pathologist, old reports untouched)
 * are checked through the API and read-only database queries.
 */

const MANAGER = "admin@demo.local";
const RECEPTION = "receptionist@demo.local";

const dbUrl = (): string => {
  const env = fs.readFileSync(path.join(process.cwd(), "backend", ".env"), "utf8");
  const line = env.split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL="));
  if (!line) throw new Error("DATABASE_URL missing");
  return line.slice("DATABASE_URL=".length).trim();
};

const call = async (p: string, token: string, init: RequestInit = {}) => {
  const res = await fetch(`${API}${p}`, {
    ...init,
    headers: { "Content-Type": "application/json", "x-tenant-id": TENANT, Authorization: `Bearer ${token}`, ...(init.headers ?? {}) }
  });
  const type = res.headers.get("content-type") ?? "";
  const body = type.includes("json") ? ((await res.json()) as any) : Buffer.from(await res.arrayBuffer());
  return { status: res.status, body };
};

const pdfText = (pdf: Buffer): string => {
  const file = path.join(os.tmpdir(), `tpl-${Date.now()}.pdf`);
  fs.writeFileSync(file, pdf);
  try {
    const py = `from pypdf import PdfReader\nr = PdfReader(r'''${file}''')\nprint("\\n".join((p.extract_text() or "") for p in r.pages))`;
    const out = spawnSync("python", ["-c", py], { encoding: "utf8" });
    if (out.status !== 0) throw new Error(out.stderr || out.stdout);
    return out.stdout;
  } finally {
    fs.rmSync(file, { force: true });
  }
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

test.describe("Report template builder", () => {
  test("create → version → activate → default → duplicate → applicability → issue → immutability", async ({ page }) => {
    test.setTimeout(900_000);
    const db = new pg.Client({ connectionString: dbUrl(), ssl: { rejectUnauthorized: false } });
    await db.connect();
    try {
      const manager = await loginApi(MANAGER);
      const reception = await loginApi(RECEPTION);
      const stamp = Date.now().toString(36);
      const mainName = `E2E Standard ${stamp}`;
      const copyName = `E2E Dept ${stamp}`;

      // Fixture: an order whose results are fully pathologist-verified.
      const order = (
        await db.query(
          `SELECT lr.order_id, array_agg(DISTINCT lr.department_id::text) AS departments,
                  max(lr.pathologist_user_id) AS signer_id, max(lr.pathologist_name) AS signer_name
           FROM lab_results lr
           WHERE lr.tenant_id = $1
           GROUP BY lr.order_id
           HAVING bool_and(lr.status IN ('PATHOLOGIST_VERIFIED', 'REJECTED'))
              AND count(*) FILTER (WHERE lr.status = 'PATHOLOGIST_VERIFIED') > 0
              AND max(lr.pathologist_name) IS NOT NULL
           ORDER BY max(lr.updated_at) DESC LIMIT 1`,
          [TENANT]
        )
      ).rows[0] as { order_id: string; departments: string[]; signer_id: string; signer_name: string } | undefined;
      expect(order, "demo tenant needs one fully verified order (run lab-happy-path first)").toBeTruthy();
      expect(order!.signer_id).not.toBe(manager.userId);
      const otherDept = (
        await db.query(`SELECT id::text, name FROM departments WHERE tenant_id = $1 AND NOT (id::text = ANY($2)) ORDER BY name LIMIT 1`, [
          TENANT,
          order!.departments
        ])
      ).rows[0] as { id: string; name: string };
      expect(otherDept).toBeTruthy();

      // 1. Manager opens the template page.
      await uiLogin(page, MANAGER);
      await page.goto("/settings/report-templates");
      await expect(page.getByRole("heading", { name: "Report templates" })).toBeVisible({ timeout: 60_000 });

      // 2. Create a draft from the lab's current layout.
      await page.getByTestId("template-new-name").fill(mainName);
      await page.getByTestId("template-new-start").selectOption("LAB_LAYOUT");
      await page.getByTestId("template-create").click();
      await expect(page.getByTestId("template-editor")).toBeVisible({ timeout: 60_000 });

      // 3. It starts as a draft, version 1, with nothing issued.
      await expect(page.getByTestId("template-status")).toHaveText("Draft");
      await expect(page.getByTestId("template-issued-count")).toContainText("No reports");
      await expect(page.getByTestId("template-versions").locator("li")).toHaveCount(1);

      // 4. Duplicate name is rejected with a clear message.
      await page.getByTestId("template-new-name").fill(mainName);
      await page.getByTestId("template-create").click();
      await expect(page.getByText("A template with this name already exists")).toBeVisible({ timeout: 60_000 });
      await page.getByTestId("template-new-name").fill("");

      // 5. Edit the layout: publishing needs a change note; saving creates version 2.
      const current = (await call(`/report-templates`, manager.accessToken)).body.data.templates.find(
        (t: { name: string }) => t.name === mainName
      );
      const templateId: string = current.id;
      const startMode: string = current.reportMode;
      await page.getByTestId("template-mode").selectOption(startMode === "DETAILED" ? "STANDARD" : "DETAILED");
      await expect(page.getByTestId("template-publish")).toBeDisabled();
      await page.getByTestId("template-change-note").fill("Switch report style");
      await page.getByTestId("template-publish").click();
      await expect(page.getByTestId("template-notice")).toContainText("Saved as version 2", { timeout: 60_000 });

      // 6. Version history lists both versions; v1 can be previewed read-only.
      await expect(page.getByTestId("template-versions").locator("li")).toHaveCount(2);
      await page.getByTestId("template-versions").getByRole("button", { name: "Preview" }).click();
      await expect(page.getByText("Previewing version 1 (read-only)")).toBeVisible({ timeout: 60_000 });
      await page.getByRole("button", { name: "Back to editor" }).click();

      // 7. Activate.
      await page.getByTestId("template-activate").click();
      await expect(page.getByTestId("template-status")).toHaveText("Active", { timeout: 60_000 });

      // 8. Make default.
      await page.getByTestId("template-make-default").click();
      await expect(page.getByTestId("template-default-badge")).toBeVisible({ timeout: 60_000 });

      // 9. The default cannot be archived or deactivated (UI hides it; API refuses).
      await expect(page.getByTestId("template-archive")).toHaveCount(0);
      const archiveDefault = await call(`/report-templates/${templateId}/status`, manager.accessToken, {
        method: "POST",
        body: JSON.stringify({ status: "ARCHIVED" })
      });
      expect(archiveDefault.status).toBe(409);

      // 10. Duplicate.
      await page.getByTestId("template-duplicate").click();
      await page.getByTestId("template-duplicate-name").fill(copyName);
      await page.getByTestId("template-duplicate-confirm").click();
      await expect(page.getByTestId("template-notice")).toContainText(`Copied to “${copyName}”`, { timeout: 60_000 });
      await expect(page.getByTestId("template-status")).toHaveText("Draft");

      // 11. Applicability: restrict the copy to a department the fixture order does not use, then activate.
      await page.getByTestId("template-departments").getByLabel(otherDept.name).check();
      await page.getByTestId("template-save-details").click();
      await expect(page.getByTestId("template-notice")).toContainText("Template details saved", { timeout: 60_000 });
      await page.getByTestId("template-activate").click();
      await expect(page.getByTestId("template-status")).toHaveText("Active", { timeout: 60_000 });

      // 12. Permissions: a receptionist cannot read or change templates.
      expect((await call(`/report-templates`, reception.accessToken)).status).toBe(403);

      // 13. Issue a report as the lab manager → uses the default template's current version (v2).
      const detailV2 = (await call(`/report-templates/${templateId}`, manager.accessToken)).body.data.template;
      expect(detailV2.currentVersion).toBe(2);
      const gen1 = await call(`/api/reports/generate/${order!.order_id}`, manager.accessToken, { method: "POST" });
      expect(gen1.status, JSON.stringify(gen1.body).slice(0, 300)).toBeLessThan(300);
      const issued1 = (
        await db.query(
          `SELECT id, template_version_id::text, file_path, pdf_sha256 FROM report_verifications
           WHERE tenant_id = $1 AND order_id = $2 ORDER BY version DESC LIMIT 1`,
          [TENANT, order!.order_id]
        )
      ).rows[0];
      expect(issued1.template_version_id).toBe(detailV2.currentVersionId);

      // 14. Signer is the verifying pathologist, not the manager who generated the PDF.
      const pdf1 = await call(`/api/reports/download/${order!.order_id}`, manager.accessToken);
      expect(Buffer.isBuffer(pdf1.body)).toBe(true);
      const text1 = pdfText(pdf1.body as Buffer);
      expect(text1).toContain(order!.signer_name);
      expect(text1).not.toContain("Demo Admin");

      // 15. Publish version 3 in the UI.
      await page.getByTestId(`template-item-${mainName}`).click();
      await expect(page.getByTestId("template-default-badge")).toBeVisible({ timeout: 60_000 });
      await page.getByTestId("template-mode").selectOption(startMode === "DETAILED" ? "DETAILED" : "STANDARD");
      await page.getByTestId("template-change-note").fill("Back to original style");
      await page.getByTestId("template-publish").click();
      await expect(page.getByTestId("template-notice")).toContainText("Saved as version 3", { timeout: 60_000 });

      // 16. Stale editors cannot overwrite a newer version.
      const stale = await call(`/report-templates/${templateId}/versions`, manager.accessToken, {
        method: "POST",
        body: JSON.stringify({ reportMode: "STANDARD", layout: detailV2.layout, changeNote: "stale save", expectedVersion: 2 })
      });
      expect(stale.status).toBe(409);

      // 17. Re-issue → new report version uses v3; the earlier issued record and file are untouched.
      const gen2 = await call(`/api/reports/generate/${order!.order_id}`, manager.accessToken, { method: "POST" });
      expect(gen2.status).toBeLessThan(300);
      const detailV3 = (await call(`/report-templates/${templateId}`, manager.accessToken)).body.data.template;
      const rows = (
        await db.query(
          `SELECT id, template_version_id::text, file_path, pdf_sha256 FROM report_verifications
           WHERE tenant_id = $1 AND order_id = $2 ORDER BY version DESC LIMIT 2`,
          [TENANT, order!.order_id]
        )
      ).rows;
      expect(rows[0].template_version_id).toBe(detailV3.currentVersionId);
      expect(rows[1].id).toBe(issued1.id);
      expect(rows[1].template_version_id).toBe(detailV2.currentVersionId);
      expect(rows[1].pdf_sha256).toBe(issued1.pdf_sha256);
      expect(rows[0].file_path).not.toBe(rows[1].file_path);
      if (String(rows[1].file_path).startsWith("file://")) {
        expect(fs.existsSync(String(rows[1].file_path).replace(/^file:\/\//, ""))).toBe(true);
      }

      // 18. Published versions are immutable at the database level.
      await db.query("BEGIN");
      const immutable = await db
        .query(`UPDATE report_layout_template_versions SET change_note = 'tamper' WHERE id = $1`, [detailV2.currentVersionId])
        .then(() => "updated")
        .catch((e: Error) => e.message);
      await db.query("ROLLBACK");
      expect(immutable).toContain("immutable");

      // 19. Issued-report count is shown to the administrator.
      await page.reload();
      await page.getByTestId(`template-item-${mainName}`).click();
      await expect(page.getByTestId("template-issued-count")).toContainText("report version(s) issued", { timeout: 60_000 });

      // 20. Archive the department copy; archived templates are read-only and drop out of the list.
      await page.getByTestId(`template-item-${copyName}`).click();
      await page.getByTestId("template-deactivate").click();
      await page.getByTestId("confirm-ok").click();
      await expect(page.getByTestId("template-status")).toHaveText("Inactive", { timeout: 60_000 });
      await page.getByTestId("template-archive").click();
      await page.getByTestId("confirm-ok").click();
      await expect(page.getByTestId(`template-item-${copyName}`)).toHaveCount(0, { timeout: 60_000 });
      const copyId = (await call(`/report-templates?includeArchived=true`, manager.accessToken)).body.data.templates.find(
        (t: { name: string }) => t.name === copyName
      ).id;
      const editArchived = await call(`/report-templates/${copyId}`, manager.accessToken, {
        method: "PATCH",
        body: JSON.stringify({ description: "nope" })
      });
      expect(editArchived.status).toBe(409);

      // Keep the demo tenant tidy: retire earlier E2E templates that are no longer default.
      const leftovers = (await call(`/report-templates`, manager.accessToken)).body.data.templates.filter(
        (t: { name: string; isDefault: boolean; status: string }) => t.name.startsWith("E2E ") && !t.isDefault && t.status !== "ARCHIVED"
      );
      for (const t of leftovers) {
        if (t.status === "ACTIVE") {
          await call(`/report-templates/${t.id}/status`, manager.accessToken, { method: "POST", body: JSON.stringify({ status: "INACTIVE" }) });
        }
        await call(`/report-templates/${t.id}/status`, manager.accessToken, { method: "POST", body: JSON.stringify({ status: "ARCHIVED" }) });
      }
    } finally {
      await db.end();
    }
  });
});
