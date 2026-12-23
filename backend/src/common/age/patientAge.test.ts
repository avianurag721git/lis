import assert from "node:assert/strict";
import {
  ageDaysFromUnit,
  completedYears,
  formatAgeRecord,
  normalizedAgeDaysFromDob,
  resolvePatientAge,
  yearsFromAgeDays
} from "./patientAge";

const d = (iso: string): Date => {
  const [y, m, day] = iso.split("-").map(Number);
  return new Date(y!, m! - 1, day!);
};

// UAT defect: an entered age of 41 years was printed as 40 (14975 d / 365.25 = 40.9993).
for (let years = 0; years <= 120; years += 1) {
  const r = resolvePatientAge({ ageValue: years, ageUnit: "YEARS" });
  assert.equal(r.ageYears, years, `entered ${years} y keeps ageYears`);
  assert.equal(yearsFromAgeDays(ageDaysFromUnit(years, "YEARS")), years, `round trip ${years} y`);
  if (years >= 2) assert.equal(r.ageDisplay, years === 1 ? "1 year" : `${years} years`);
}
assert.equal(resolvePatientAge({ ageValue: 41, ageUnit: "YEARS" }).ageCompact, "41Y");
assert.equal(resolvePatientAge({ ageYears: 41 }).ageDisplay, "41 years");

const asOf = d("2026-12-23");

// Birthday today / tomorrow / yesterday.
assert.equal(resolvePatientAge({ dateOfBirth: "1985-12-23" }, asOf).ageYears, 41);
assert.equal(resolvePatientAge({ dateOfBirth: "1985-12-24" }, asOf).ageYears, 40);
assert.equal(resolvePatientAge({ dateOfBirth: "1985-12-22" }, asOf).ageYears, 41);
assert.equal(resolvePatientAge({ dateOfBirth: "1985-12-23" }, asOf).ageDisplay, "41 years");

// 29 Feb birthdays: not yet a year old on 28 Feb of a common year; complete on 1 Mar (matches Postgres age()).
assert.equal(completedYears(d("2024-02-29"), d("2025-02-28")), 0);
assert.equal(completedYears(d("2024-02-29"), d("2025-03-01")), 1);
assert.equal(completedYears(d("2024-02-29"), d("2028-02-29")), 4);

// Normalized days agree with range bounds round(Y * 365.25) on the exact birthday.
for (const [dob, years] of [
  ["2008-12-23", 18],
  ["1985-12-23", 41],
  ["1966-12-23", 60]
] as const) {
  assert.equal(normalizedAgeDaysFromDob(d(dob), asOf), Math.round(years * 365.25), `${dob} on birthday`);
  const dayBefore = new Date(asOf.getFullYear(), asOf.getMonth(), asOf.getDate() - 1);
  assert.ok(normalizedAgeDaysFromDob(d(dob), dayBefore) < Math.round(years * 365.25), `${dob} day before birthday`);
  assert.equal(yearsFromAgeDays(normalizedAgeDaysFromDob(d(dob), dayBefore)), years - 1);
}

// Neonates and infants.
assert.equal(resolvePatientAge({ dateOfBirth: "2026-12-23" }, asOf).ageDisplay, "0 days");
assert.equal(resolvePatientAge({ dateOfBirth: "2026-12-13" }, asOf).ageDisplay, "10 days");
assert.equal(resolvePatientAge({ dateOfBirth: "2026-06-23" }, asOf).ageDisplay, "6 months");
assert.equal(resolvePatientAge({ dateOfBirth: "2025-01-24" }, asOf).ageDisplay, "22 months");
assert.equal(resolvePatientAge({ dateOfBirth: "2024-12-23" }, asOf).ageDisplay, "2 years");
assert.equal(resolvePatientAge({ ageValue: 6, ageUnit: "MONTHS" }).ageYears, 0);
assert.equal(resolvePatientAge({ ageValue: 30, ageUnit: "MONTHS" }).ageYears, 2);

// Ages are always whole numbers.
for (const r of [
  resolvePatientAge({ dateOfBirth: "1990-07-15" }, asOf),
  resolvePatientAge({ ageValue: 400, ageUnit: "DAYS" }),
  resolvePatientAge({ ageValue: 17, ageUnit: "MONTHS" })
]) {
  assert.ok(Number.isInteger(r.ageYears), "ageYears integer");
  assert.ok(Number.isInteger(r.ageDays), "ageDays integer");
}

// Invalid input.
assert.throws(() => resolvePatientAge({ dateOfBirth: "2027-01-01" }, asOf), /future/);
assert.throws(() => resolvePatientAge({ dateOfBirth: "2026-02-30" }, asOf), /invalid/i);
assert.throws(() => resolvePatientAge({ ageValue: 41.5, ageUnit: "YEARS" }), /out of range/);
assert.throws(() => resolvePatientAge({ ageValue: 121, ageUnit: "YEARS" }), /out of range/);

assert.equal(formatAgeRecord({ ageDays: Math.round(41 * 365.25) }, { compact: true }), "41Y");

console.log("patientAge.test: ok");
