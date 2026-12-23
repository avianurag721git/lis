/**
 * Patient identity helpers. A shared household mobile number is not enough to
 * treat two people as the same patient.
 */

export const normalizePatientName = (value: string | null | undefined): string =>
  (value ?? "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("en");

export const namesMatch = (left: string | null | undefined, right: string | null | undefined): boolean => {
  const a = normalizePatientName(left);
  const b = normalizePatientName(right);
  return Boolean(a) && a === b;
};

export type PhoneMatchDecision = "reuse" | "conflict" | "none";

/**
 * Decide what to do when a phone number already belongs to an existing patient.
 * - Search without a name reuses the existing record.
 * - Same normalized name reuses the existing record.
 * - A different name is a conflict: never silently attach the new demographics
 *   to the existing patient.
 */
export const decidePhoneMatch = (input: {
  existingName: string;
  requestedName?: string | null;
}): PhoneMatchDecision => {
  const requested = input.requestedName?.trim() ?? "";
  if (!requested) return "reuse";
  return namesMatch(input.existingName, requested) ? "reuse" : "conflict";
};
