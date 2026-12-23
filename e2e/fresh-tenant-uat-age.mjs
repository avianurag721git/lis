import fs from "node:fs";
import pg from "pg";
const env = fs.readFileSync(new URL("../backend/.env", import.meta.url), "utf8");
const url = env.split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL=")).slice(13).trim();
const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await c.connect();
const patient = (await c.query(
  `SELECT name, age_years, date_of_birth, gender FROM patients WHERE tenant_id=$1 AND name=$2`,
  ["uatftmxzuy8fi", "UAT Patient mxzuy8fi"]
)).rows[0];
const refund = (await c.query(
  `SELECT amount_minor, status, reason FROM cashier_refunds WHERE tenant_id=$1`,
  ["uatftmxzuy8fi"]
)).rows;
console.log(JSON.stringify({ patient, refund }, null, 2));
await c.end();
