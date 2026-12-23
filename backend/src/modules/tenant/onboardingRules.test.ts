import assert from "node:assert/strict";
import { isValidGstin } from "./gstin";
import { generateTemporaryPassword, TEMP_PASSWORD_LENGTH } from "../users/temporaryPassword";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, passwordCreateSchema } from "../auth/auth.validation";
import { defaultBranding, defaultFinance } from "../saas/saas.types";
import { sanitizeAuditMetadata } from "../audit/auditSanitize";

// Fresh tenants carry no borrowed identity (UAT: default GSTIN and NABL line leaked into new labs).
assert.equal(defaultFinance().labGstin, "");
assert.equal(defaultBranding().accreditationLine, "");
assert.equal(defaultBranding().nablRegNo ?? "", "");

// GSTIN structure.
assert.ok(isValidGstin("27AAPFU0939F1ZV"));
assert.ok(isValidGstin(" 27aapfu0939f1zv "));
assert.ok(!isValidGstin(""));
assert.ok(!isValidGstin("27AAPFU0939F1Z"));
assert.ok(!isValidGstin("27AAPFU0939F0ZV"), "entity code 0 is not valid");
assert.ok(!isValidGstin("XXAAPFU0939F1ZV"));

// Password policy boundaries shared by signup, staff and change-password.
assert.equal(PASSWORD_MIN_LENGTH, 12);
assert.equal(PASSWORD_MAX_LENGTH, 72);
assert.ok(!passwordCreateSchema.safeParse("a".repeat(11)).success);
assert.ok(passwordCreateSchema.safeParse("a".repeat(12)).success);
assert.ok(passwordCreateSchema.safeParse("a".repeat(72)).success);
assert.ok(!passwordCreateSchema.safeParse("a".repeat(73)).success);

// Temporary staff passwords satisfy the policy, avoid look-alike characters and do not repeat.
const seen = new Set<string>();
for (let i = 0; i < 500; i += 1) {
  const pw = generateTemporaryPassword();
  assert.equal(pw.length, TEMP_PASSWORD_LENGTH);
  assert.ok(passwordCreateSchema.safeParse(pw).success);
  assert.ok(!/[0O1lI]/.test(pw), "no ambiguous characters");
  seen.add(pw);
}
assert.equal(seen.size, 500);

// Audit metadata never stores credentials or patient identity, at any depth.
assert.deepEqual(
  sanitizeAuditMetadata({
    uhid: "UH-1",
    orderId: "o-1",
    patientName: "Test Patient",
    phone: "9800000000",
    dateOfBirth: "1990-01-01",
    nested: [{ mobile: "9800000000", patient_dob: "1990-01-01", amountMinor: 100 }],
    credentialIssued: "temporary",
    newPassword: "x",
    staffEmail: "tech@lab.test",
    name: "Standard report"
  }),
  {
    uhid: "UH-1",
    orderId: "o-1",
    nested: [{ amountMinor: 100 }],
    credentialIssued: "temporary",
    staffEmail: "tech@lab.test",
    name: "Standard report"
  }
);

console.log("onboardingRules.test: ok");
