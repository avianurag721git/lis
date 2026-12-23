const login = await fetch("http://127.0.0.1:5000/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json", "x-tenant-id": "uatftmxzuy8fi" },
  body: JSON.stringify({ email: "tech.mxzuy8fi@uat-fresh.local", password: "UatFreshmxzuy8fiPass!" })
});
const session = await login.json();
const pending = await fetch("http://127.0.0.1:5000/lab-results/pending", {
  headers: { Authorization: `Bearer ${session.accessToken}`, "x-tenant-id": "uatftmxzuy8fi" }
});
const body = await pending.json();
const results = body?.data?.results ?? [];
console.log(JSON.stringify({
  status: pending.status,
  count: results.length,
  rows: results.map((r) => ({
    labResultId: r.labResultId,
    patientName: r.patientName,
    testName: r.testName,
    status: r.status,
    entries: (r.entries ?? []).map((e) => ({ parameterName: e.parameterName, value: e.value }))
  }))
}, null, 2));
