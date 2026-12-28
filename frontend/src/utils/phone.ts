export const MOBILE_LENGTH = 10;

/** Strips non-digits and caps at 10 digits. */
export const sanitizeMobileInput = (raw: string): string => raw.replace(/\D/g, "").slice(0, MOBILE_LENGTH);

export const isValidMobile10 = (raw: string): boolean => /^\d{10}$/.test(raw.trim());
