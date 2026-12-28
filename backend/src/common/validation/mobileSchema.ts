import { z } from "zod";

export const MOBILE_10_REGEX = /^\d{10}$/;
export const MOBILE_10_MESSAGE = "Mobile number must be exactly 10 digits";

/** Required 10-digit mobile number (digits only). */
export const mobile10Schema = z.string().trim().regex(MOBILE_10_REGEX, MOBILE_10_MESSAGE);

/** Optional 10-digit mobile number; empty string is treated as unset. */
export const optionalMobile10Schema = z
  .union([z.literal(""), mobile10Schema])
  .optional()
  .nullable()
  .transform((v) => (v === "" ? undefined : v));
