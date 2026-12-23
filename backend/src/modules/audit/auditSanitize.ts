/** Any key that looks like a credential, secret or identifier is dropped before it is stored. */
const SENSITIVE_KEY = /pass(word|wd)?|secret|token|authorization|cookie|pin|passcode|aadhaar|ssn|signature|licen[cs]e/i;

/**
 * Patient identity never goes into audit metadata; entries reference patients by id / UHID only.
 * Staff names and emails are not matched (they identify the actor, not a patient).
 */
const PATIENT_IDENTITY_KEY = /^(patient_?(name|phone|mobile|dob|address|email)|phone|mobile|dob|date_?of_?birth|address)$/i;

export const sanitizeAuditMetadata = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(sanitizeAuditMetadata);
  }
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).reduce<Record<string, unknown>>((acc, [key, val]) => {
      if (SENSITIVE_KEY.test(key) || PATIENT_IDENTITY_KEY.test(key)) {
        return acc;
      }
      acc[key] = sanitizeAuditMetadata(val);
      return acc;
    }, {});
  }
  return value;
};
