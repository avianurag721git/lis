import { z } from "zod";

const name = z.string().trim().min(2, "Name must be at least 2 characters").max(80);
const description = z.string().trim().max(300);
const reportMode = z.enum(["STANDARD", "DETAILED"]);
const departmentIds = z.array(z.string().uuid()).max(50);
/** Shape is enforced by `parseReportLayout`; this only bounds the payload. */
const layout = z.record(z.string(), z.unknown());
const templateIdParams = z.object({ templateId: z.string().uuid() });

export const listTemplatesSchema = z.object({
  query: z.object({ includeArchived: z.enum(["true", "false"]).optional() })
});

export const templateIdSchema = z.object({ params: templateIdParams });

export const templateVersionSchema = z.object({
  params: templateIdParams.extend({ version: z.coerce.number().int().min(1) })
});

export const createTemplateSchema = z.object({
  body: z.object({
    name,
    description: description.optional(),
    reportMode: reportMode.optional(),
    layout: layout.optional(),
    departmentIds: departmentIds.optional(),
    startFrom: z.enum(["BLANK", "LAB_LAYOUT"]).optional()
  })
});

export const duplicateTemplateSchema = z.object({ params: templateIdParams, body: z.object({ name }) });

export const publishVersionSchema = z.object({
  params: templateIdParams,
  body: z.object({
    reportMode,
    layout,
    changeNote: z.string().trim().min(3, "Describe what changed (at least 3 characters)").max(300),
    expectedVersion: z.number().int().min(1).optional()
  })
});

export const updateTemplateSchema = z.object({
  params: templateIdParams,
  body: z
    .object({ name: name.optional(), description: description.optional(), departmentIds: departmentIds.optional() })
    .refine((b) => Object.keys(b).length > 0, "Nothing to update")
});

export const setTemplateStatusSchema = z.object({
  params: templateIdParams,
  body: z.object({ status: z.enum(["ACTIVE", "INACTIVE", "ARCHIVED"]) })
});
