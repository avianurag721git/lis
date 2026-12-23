/** Structural GSTIN check: state code, PAN, entity code, "Z", check character. The checksum is not verified. */
const GSTIN_PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export const isValidGstin = (value: string): boolean => GSTIN_PATTERN.test(value.trim().toUpperCase());
