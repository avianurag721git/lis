import fs from "node:fs";
import pg from "pg";
const env = fs.readFileSync(new URL("../backend/.env", import.meta.url), "utf8");
const url = env.split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL=")).slice(13).trim();
const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await c.connect();
const row = (await c.query("select branding, configuration from saas_tenants where id=$1", ["uatftmxzuy8fi"])).rows[0];
console.log(JSON.stringify({
  brandingNabl: row.branding?.nablRegNo,
  configNabl: row.configuration?.branding?.nablRegNo,
  brandingName: row.configuration?.brandingName,
  reportTemplate: row.configuration?.reportTemplate
}, null, 2));
await c.end();
