import assert from "node:assert/strict";
import {
  hasPermission,
  maxDiscountPercentForRole,
  normalizeRole,
  resolveEffectivePermissions
} from "./permissions";

assert.equal(normalizeRole("TENANT_ADMIN"), "LAB_MANAGER");
assert.equal(normalizeRole("MANAGER"), "PATHOLOGIST");
assert.equal(normalizeRole("unknown-role"), "PATIENT");

assert.equal(hasPermission({ role: "RECEPTIONIST" }, "ORDER_CREATE"), true);
assert.equal(hasPermission({ role: "RECEPTIONIST" }, "RESULT_ENTRY"), false);
assert.equal(hasPermission({ role: "PATHOLOGIST" }, "RESULT_ENTRY"), false);
assert.equal(hasPermission({ role: "PATHOLOGIST" }, "PATHOLOGIST_VERIFY"), true);
assert.equal(hasPermission({ role: "LAB_TECH" }, "RESULT_ENTRY"), true);
assert.equal(hasPermission({ role: "LAB_MANAGER" }, "SETTINGS_MANAGE"), true);

assert.deepEqual(resolveEffectivePermissions({ role: "PHLEBOTOMIST" }), ["SAMPLE_COLLECT"]);
assert.deepEqual(
  resolveEffectivePermissions({ role: "RECEPTIONIST", customPermissions: ["BILLING_CREATE"] }),
  ["BILLING_CREATE"]
);
assert.deepEqual(resolveEffectivePermissions({ role: "RECEPTIONIST", customPermissions: [] }), []);

assert.equal(maxDiscountPercentForRole("LAB_MANAGER"), 100);
assert.equal(maxDiscountPercentForRole("PATHOLOGIST"), 25);
assert.equal(maxDiscountPercentForRole("RECEPTIONIST"), 10);

console.log("permissions tests passed");
