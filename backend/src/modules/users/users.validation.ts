import { z } from "zod";
import { PERMISSIONS } from "../auth/permissions";
import { STAFF_ROLES } from "./users.service";

const userIdParams = z.object({ userId: z.string().min(1).max(64) });

export const createStaffSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().toLowerCase().email().max(160),
    role: z.enum(STAFF_ROLES)
  })
});

export const updateStaffSchema = z.object({
  params: userIdParams,
  body: z
    .object({
      name: z.string().trim().min(2).max(100).optional(),
      role: z.enum(STAFF_ROLES).optional()
    })
    .refine((b) => b.name !== undefined || b.role !== undefined, { message: "Nothing to update" })
});

export const setStaffActiveSchema = z.object({
  params: userIdParams,
  body: z.object({
    active: z.boolean(),
    reason: z.string().trim().max(200).optional()
  })
});

export const staffUserParamsSchema = z.object({ params: userIdParams });

export const patchUserPermissionsSchema = z.object({
  params: z.object({
    userId: z.string().min(1)
  }),
  body: z.object({
    permissions: z.array(z.enum(PERMISSIONS))
  })
});

export const roleDefaultsParamsSchema = z.object({
  params: z.object({
    role: z.string().min(1)
  })
});

export const listUsersQuerySchema = z.object({
  query: z.object({
    q: z.string().optional(),
    role: z.string().optional()
  })
});
