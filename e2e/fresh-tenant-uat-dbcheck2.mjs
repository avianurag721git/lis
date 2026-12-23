import fs from "node:fs";
import pg from "pg";

const env = fs.readFileSync(new URL("../backend/.env", import.meta.url), "utf8");
const url = env.split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL=")).slice("DATABASE_URL=".length).trim();
const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await client.connect();
const t = "uatftmxzuy8fi";
const test = (await client.query("select id, name, price_minor from tests where tenant_id=$1 and name=$2", [t, "UAT Glucose mxzuy8fi"])).rows[0];
const param = (await client.query("select id, name from parameters where tenant_id=$1 and name=$2", [t, "UAT Glucose Fasting mxzuy8fi"])).rows[0];
const assigned = test
  ? (await client.query("select parameter_id, sort_index from test_parameter_assignments where tenant_id=$1 and test_id=$2", [t, test.id])).rows
  : [];
const ranges = param
  ? (await client.query("select gender, normal_min, normal_max from parameter_normal_ranges where tenant_id=$1 and parameter_id=$2", [t, param.id])).rows
  : [];
const profile = (await client.query("select full_name, medical_license_number from pathologist_profiles where tenant_id=$1", [t])).rows;
console.log(JSON.stringify({ test, param, assigned, ranges, profile }, null, 2));
await client.end();
