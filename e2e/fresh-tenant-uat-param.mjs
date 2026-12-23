import fs from "node:fs";
import pg from "pg";
const env = fs.readFileSync(new URL("../backend/.env", import.meta.url), "utf8");
const url = env.split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL=")).slice(13).trim();
const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await c.connect();
const rows = (await c.query(
  `SELECT p.id, p.name, p.unit, p.tenant_id
   FROM parameters p
   WHERE p.id = ANY($1::uuid[])`,
  [["16d66313-19dd-467f-8b0b-26728589a7d6", "68aa29bf-238d-4a92-99cd-f711987c3a91"]]
)).rows;
console.log(JSON.stringify(rows, null, 2));
await c.end();
