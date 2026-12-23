import assert from "node:assert/strict";
import { decidePhoneMatch, namesMatch, normalizePatientName } from "./patientIdentity";

assert.equal(normalizePatientName("  Anita   Sharma "), "anita sharma");
assert.equal(namesMatch("Anita Sharma", "anita  sharma"), true);
assert.equal(namesMatch("Anita Sharma", "Ravi Sharma"), false);
assert.equal(namesMatch("", "Anita"), false);

assert.equal(decidePhoneMatch({ existingName: "Anita Sharma" }), "reuse");
assert.equal(decidePhoneMatch({ existingName: "Anita Sharma", requestedName: "  " }), "reuse");
assert.equal(decidePhoneMatch({ existingName: "Anita Sharma", requestedName: "anita sharma" }), "reuse");
assert.equal(decidePhoneMatch({ existingName: "Anita Sharma", requestedName: "Ravi Sharma" }), "conflict");

console.log("patientIdentity tests passed");
