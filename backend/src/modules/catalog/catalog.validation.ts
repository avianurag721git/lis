import { z } from "zod";

export const departmentIdParams = z.object({
  params: z.object({
    departmentId: z.string().uuid()
  })
});

export const testIdParams = z.object({
  params: z.object({
    testId: z.string().uuid()
  })
});

export const packageIdParams = z.object({
  params: z.object({
    packageId: z.string().uuid()
  })
});

export const parameterIdParams = z.object({
  params: z.object({
    parameterId: z.string().uuid()
  })
});

export const createDepartmentSchema = z.object({
  body: z.object({
    name: z.string().min(2).max(80)
  })
});

export const createTestSchema = z.object({
  body: z.object({
    name: z.string().min(2).max(120),
    code: z.string().max(30).optional().nullable(),
    priceMinor: z.number().int().min(0).optional(),
    sampleType: z.string().min(1).max(60).optional(),
    tubeColor: z.string().min(1).max(40).optional(),
    turnaroundHours: z.number().int().min(1).max(2160).optional().nullable(),
    interpretation: z.string().max(4000).optional().nullable()
  })
});

export const updateTestSchema = z.object({
  body: z.object({
    name: z.string().min(2).max(120).optional(),
    code: z.string().max(30).optional().nullable(),
    priceMinor: z.number().int().min(0).max(100_000_000).optional(),
    sampleType: z.string().min(1).max(60).optional(),
    tubeColor: z.string().min(1).max(40).optional(),
    isActive: z.boolean().optional(),
    turnaroundHours: z.number().int().min(1).max(2160).optional().nullable(),
    interpretation: z.string().max(4000).optional().nullable(),
    priceChangeReason: z.string().trim().max(200).optional()
  })
});

export const listCatalogTestsSchema = z.object({
  query: z.object({
    q: z.string().max(80).optional(),
    departmentId: z.string().uuid().optional(),
    status: z.enum(["active", "inactive", "all"]).optional(),
    page: z.string().regex(/^\d+$/).optional(),
    pageSize: z.string().regex(/^\d+$/).optional()
  })
});

export const upsertPackageSchema = z.object({
  body: z.object({
    name: z.string().min(2).max(120),
    code: z.string().max(30).optional().nullable(),
    priceMinor: z.number().int().min(0),
    testIds: z.array(z.string().uuid()).min(1)
  })
});

const rangeRuleBody = z
  .object({
    gender: z.enum(["ALL", "MALE", "FEMALE", "OTHER"]),
    ageMin: z.number().min(0).max(120).nullable(),
    ageMax: z.number().min(0).max(120).nullable(),
    ageMinDays: z.number().int().min(0).max(44000).nullable().optional(),
    ageMaxDays: z.number().int().min(0).max(44000).nullable().optional(),
    normalMin: z.number().nullable(),
    normalMax: z.number().nullable()
  })
  .refine((r) => r.ageMin == null || r.ageMax == null || r.ageMin <= r.ageMax, {
    message: "ageMin must be <= ageMax"
  })
  .refine((r) => r.normalMin == null || r.normalMax == null || r.normalMin <= r.normalMax, {
    message: "normalMin must be <= normalMax"
  });

export const createParameterSchema = z.object({
  body: z
    .object({
      name: z.string().min(1).max(120),
      unit: z.string().max(40).optional().nullable(),
      valueType: z.enum(["NUMERIC", "TEXT"]).optional(),
      inputType: z.enum(["NUMERIC", "DROPDOWN", "TEXT", "FORMULA"]).optional(),
      formula: z.string().max(500).optional().nullable(),
      formulaAlias: z.string().max(80).optional().nullable(),
      dropdownOptions: z.array(z.string().max(80)).optional(),
      criticalLow: z.number().nullable().optional(),
      criticalHigh: z.number().nullable().optional(),
      methodology: z.string().max(200).optional().nullable(),
      analyzerCode: z.string().max(80).optional().nullable(),
      referenceText: z.string().max(2000).optional().nullable()
    })
    .refine(
      (b) => b.criticalLow == null || b.criticalHigh == null || b.criticalLow < b.criticalHigh,
      { message: "criticalLow must be < criticalHigh" }
    )
});

export const createParameterForTestSchema = z.object({
  body: z
    .object({
      name: z.string().min(1).max(120),
      unit: z.string().max(40).optional().nullable(),
      inputType: z.enum(["NUMERIC", "DROPDOWN", "TEXT", "FORMULA"]).optional(),
      formula: z.string().max(500).optional().nullable(),
      formulaAlias: z.string().max(80).optional().nullable(),
      dropdownOptions: z.array(z.string().max(80)).optional(),
      criticalLow: z.number().nullable().optional(),
      criticalHigh: z.number().nullable().optional(),
      methodology: z.string().max(200).optional().nullable(),
      analyzerCode: z.string().max(80).optional().nullable(),
      referenceText: z.string().max(2000).optional().nullable(),
      sortIndex: z.number().int().min(0).max(1000).optional(),
      reuseExisting: z.boolean().optional(),
      ranges: z.array(rangeRuleBody).optional()
    })
    .refine(
      (b) => b.criticalLow == null || b.criticalHigh == null || b.criticalLow < b.criticalHigh,
      { message: "criticalLow must be < criticalHigh" }
    )
});

export const saveParameterStudioSchema = z.object({
  body: z.object({
    parameter: z
      .object({
        name: z.string().min(1).max(120).optional(),
        unit: z.string().max(40).nullable().optional(),
        inputType: z.enum(["NUMERIC", "DROPDOWN", "TEXT", "FORMULA"]).optional(),
        formula: z.string().max(500).nullable().optional(),
        formulaAlias: z.string().max(80).nullable().optional(),
        dropdownOptions: z.array(z.string().max(80)).optional(),
        criticalLow: z.number().nullable().optional(),
        criticalHigh: z.number().nullable().optional(),
        methodology: z.string().max(200).nullable().optional(),
        analyzerCode: z.string().max(80).nullable().optional(),
        referenceText: z.string().max(2000).nullable().optional()
      })
      .refine(
        (b) => b.criticalLow == null || b.criticalHigh == null || b.criticalLow < b.criticalHigh,
        { message: "criticalLow must be < criticalHigh" }
      )
      .optional(),
    ranges: z.array(rangeRuleBody).optional(),
    testId: z.string().uuid().optional(),
    applyToAllTests: z.boolean().optional()
  })
});

export const previewFormulaSchema = z.object({
  body: z.object({
    formula: z.string().min(1).max(500),
    values: z.record(z.string(), z.union([z.number(), z.string(), z.null()]))
  })
});

export const assignParameterSchema = z.object({
  body: z.object({
    parameterId: z.string().uuid(),
    sortIndex: z.number().int().min(0).max(1000).optional()
  })
});

export const replaceRangesSchema = z.object({
  body: z.object({
    rules: z.array(rangeRuleBody).min(0)
  })
});
