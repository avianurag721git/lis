import fs from "node:fs";
import pg from "pg";

const env = fs.readFileSync(new URL("../backend/.env", import.meta.url), "utf8");
const url = env.split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL=")).slice("DATABASE_URL=".length).trim();
const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await client.connect();
const t = "uatftmxzuy8fi";
const tenant = (await client.query("select name, branding, configuration from saas_tenants where id=$1", [t])).rows[0];
const out = {
  name: tenant.name,
  brandingName: tenant.configuration?.brandingName,
  reportTemplate: tenant.configuration?.reportTemplate,
  nabl: tenant.branding?.nablRegNo,
  gstin: tenant.configuration?.finance?.labGstin,
  phone: tenant.branding?.phone,
  email: tenant.branding?.email,
  website: tenant.branding?.website,
  tests: (await client.query("select name, price_minor from tests where tenant_id=$1 order by name", [t])).rows,
  depts: (await client.query("select name from departments where tenant_id=$1 order by name", [t])).rows,
  params: (await client.query("select name from parameters where tenant_id=$1 and name like $2", [t, "UAT%"])).rows,
  orders: (await client.query("select id, order_number, status, collection_type, payment_status from order_bookings where tenant_id=$1 order by order_number", [t])).rows,
  invoices: (await client.query("select order_id, invoice_number, status, paid_amount_minor, net_amount_minor, due_amount_minor from cashier_invoices where tenant_id=$1", [t])).rows,
  samples: (await client.query("select barcode, status from samples where tenant_id=$1", [t])).rows,
  results: (await client.query("select id, status, test_id from lab_results where tenant_id=$1", [t])).rows,
  refunds: (await client.query("select amount_minor, status, reason from cashier_refunds where tenant_id=$1", [t])).rows,
  users: (await client.query("select email, role from auth_users where tenant_id=$1 order by role", [t])).rows,
  templates: (await client.query("select id, template_type, name from report_templates where tenant_id=$1", [t])).rows
};
console.log(JSON.stringify(out, null, 2));
await client.end();
