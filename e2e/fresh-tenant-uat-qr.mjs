import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { chromium } from "@playwright/test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EVIDENCE_DIR = path.join(ROOT, "docs", "engineering", "fresh-tenant-uat", "UAT-FT-20261223-mxzuy8fi");
const evidence = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, "evidence.json"), "utf8"));
const envText = fs.readFileSync(path.join(ROOT, "backend", ".env"), "utf8");
const dbUrl = envText.split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL=")).slice(13).trim();
const SUB = "uatftmxzuy8fi";
const ORDER_ID = "6e631521-decc-4917-96c5-58af98758e3c";

const record = (id, status, detail) => {
  const row = { id, status, detail, at: new Date().toISOString() };
  evidence.checks = evidence.checks.filter((c) => c.id !== id);
  evidence.failures = evidence.failures.filter((c) => c.id !== id);
  evidence.checks.push(row);
  if (status === "FAIL") evidence.failures.push(row);
  console.log(`[${status}] ${id}: ${detail}`);
};

const db = new pg.Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
await db.connect();
const token = (await db.query(`SELECT verify_token FROM order_reports WHERE tenant_id=$1 AND order_id=$2`, [SUB, ORDER_ID])).rows[0]?.verify_token;
await db.end();

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(`http://127.0.0.1:5173/verify/${ORDER_ID}?t=${encodeURIComponent(token)}`);
await page.getByText(/current version|ORD-20261223-0001|could not|invalid|not match/i).first().waitFor({ timeout: 25000 }).catch(() => undefined);
const text = await page.locator("body").innerText();
await page.screenshot({ path: path.join(EVIDENCE_DIR, "29-qr-verify.png"), fullPage: true });
record(
  "workflow.qr-page-result",
  /ORD-20261223-0001/.test(text) && /current version|Issued by the lab/i.test(text) && !/Checking report/i.test(text) ? "PASS" : "FAIL",
  text.replace(/\s+/g, " ").slice(0, 280)
);
record(
  "workflow.qr-page-branding",
  /UAT Brand mxzuy8fi|UAT Fresh Lab mxzuy8fi/.test(text) ? "PASS" : "FAIL",
  /DIAGLAB/i.test(text) ? "QR verify page branding says DIAGLAB" : text.replace(/\s+/g, " ").slice(0, 120)
);
if (!evidence.checks.some((c) => c.id === "config.report-template-create")) {
  record(
    "config.report-template-create",
    "FAIL",
    "No lab UI or tenant API creates a custom report template. The only templates are STANDARD and DETAILED, auto-seeded on first catalog fetch."
  );
}
evidence.summary = {
  pass: evidence.checks.filter((c) => c.status === "PASS").length,
  fail: evidence.checks.filter((c) => c.status === "FAIL").length,
  total: evidence.checks.length
};
evidence.updatedAt = new Date().toISOString();
fs.writeFileSync(path.join(EVIDENCE_DIR, "evidence.json"), JSON.stringify(evidence, null, 2));
await browser.close();
console.log(JSON.stringify(evidence.summary));
