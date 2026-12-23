import { z } from "zod";
import { REGISTER_ROLES } from "./permissions";

/** Mirrored by frontend `modules/auth/passwordPolicy.ts`. Change both together. */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 72;

/** Shared password policy for any account creation (register, seed, onboarding, admin add-user). */
export const passwordCreateSchema = z
  .string({ error: "Password is required" })
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Password must be at most ${PASSWORD_MAX_LENGTH} characters (bcrypt limit)`);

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

export const changePasswordSchema = z.object({
  body: z.object({
    currentPassword: z.string().min(1).max(72),
    newPassword: passwordCreateSchema
  })
});

/** Refresh token comes from the HttpOnly cookie. Body is ignored. */
export const refreshSchema = z.object({
  body: z.unknown().optional()
});
