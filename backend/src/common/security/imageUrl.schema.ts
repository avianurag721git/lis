import { z } from "zod";
import { assertSafeUrlShape } from "./safeFetch";

const DATA_IMAGE_RE = /^data:image\/(png|jpe?g);base64,[A-Za-z0-9+/=]+$/;

const isSafeImageUrl = (value: string): boolean => {
  if (DATA_IMAGE_RE.test(value)) return true;
  try {
    assertSafeUrlShape(value);
    return true;
  } catch {
    return false;
  }
};

/**
 * Logo / signature images the server later fetches into PDFs: a public https URL or an inline
 * PNG/JPEG data URL. Anything else (http, internal hosts, file paths) is refused on save.
 */
export const safeImageUrlSchema = z
  .string()
  .trim()
  .max(3_000_000)
  .refine(isSafeImageUrl, "Image must be a public https URL or an inline PNG/JPEG");
