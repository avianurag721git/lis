import assert from "node:assert/strict";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, passwordPolicyError } from "../modules/auth/passwordPolicy";
import { parseRupeesToMinor } from "./money";
import { ageFromDateOfBirth, formatPatientAge, yearsFromAgeDays } from "./patientAge";

// Password policy: one rule for signup, staff and password change (12–72, bcrypt limit).
assert.equal(PASSWORD_MIN_LENGTH, 12);
assert.equal(PASSWORD_MAX_LENGTH, 72);
assert.match(passwordPolicyError("") ?? "", /required/);
assert.match(passwordPolicyError("a".repeat(11)) ?? "", /at least 12.*currently 11/);
assert.equal(passwordPolicyError("a".repeat(12)), null);
assert.equal(passwordPolicyError("a".repeat(72)), null);
assert.match(passwordPolicyError("a".repeat(73)) ?? "", /at most 72/);

// Catalog prices are entered in rupees and stored in paise.
assert.equal(parseRupeesToMinor("350"), 35000);
assert.equal(parseRupeesToMinor("350.5"), 35050);
assert.equal(parseRupeesToMinor(" 350.05 "), 35005);
assert.equal(parseRupeesToMinor("0"), 0);
assert.equal(parseRupeesToMinor("350.555"), null);
assert.equal(parseRupeesToMinor("-5"), null);
assert.equal(parseRupeesToMinor("1e3"), null);
assert.equal(parseRupeesToMinor("₹350"), null);
assert.equal(parseRupeesToMinor(""), null);

// Age display never drops a year (UAT: 41 shown as 40).
for (let years = 2; years <= 120; years += 1) {
  assert.equal(yearsFromAgeDays(Math.round(years * 365.25)), years);
  assert.equal(formatPatientAge({ ageValue: years, ageUnit: "YEARS" }), `${years} years`);
}
assert.equal(formatPatientAge({ ageYears: 41 }, true), "41Y");
const asOf = new Date(2026, 11, 23);
assert.deepEqual(ageFromDateOfBirth("1985-12-23", asOf), { value: 41, unit: "YEARS" });
assert.deepEqual(ageFromDateOfBirth("1985-12-24", asOf), { value: 40, unit: "YEARS" });
assert.deepEqual(ageFromDateOfBirth("2026-06-23", asOf), { value: 6, unit: "MONTHS" });
assert.deepEqual(ageFromDateOfBirth("2026-12-20", asOf), { value: 3, unit: "DAYS" });
assert.equal(ageFromDateOfBirth("2027-01-01", asOf), null);

console.log("onboarding.test: ok");
