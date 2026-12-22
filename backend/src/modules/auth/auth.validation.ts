import { z } from "zod";
import { REGISTER_ROLES } from "./permissions";

/** Shared password policy for any account creation (register, seed, onboarding, admin add-user). */
export const passwordCreateSchema = z
  .string()
  .min(12, "Password must be at least 12 characters")
  .max(72, "Password must be at most 72 characters (bcrypt limit)");

export const registerSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email(),
    password: passwordCreateSchema,
    role: z.enum(REGISTER_ROLES)
  })
});

/** Login accepts any length so existing accounts are never locked out by a policy change. */
export const loginSchema = z.object({
  body: z.object({
    email: z.string().trim().email(),
    password: z.string().min(1).max(72)
  })
});

/** Refresh token comes from the HttpOnly cookie. Body is ignored. */
export const refreshSchema = z.object({
  body: z.unknown().optional()
});
