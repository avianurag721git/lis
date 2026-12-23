import { Router } from "express";
import { authenticate } from "../../common/middleware/auth.middleware";
import { attachUserPermissions, requirePermission } from "../../common/middleware/permission.middleware";
import { requireTenant } from "../../common/middleware/tenant.middleware";
import { validate } from "../../common/middleware/validate.middleware";
import {
  assignParameterToTest,
  createDepartment,
  createPackage,
  createParameter,
  createParameterForTest,
  createTest,
  deletePackage,
  getParameterDetail,
  getTestStudio,
  installStarterCatalogHandler,
  listAllParameters,
  listCatalogTests,
  listTestPriceHistory,
  listDepartments,
  listPackages,
  listParametersForTest,
  listRangesForParameter,
  listTestsForDepartment,
  previewFormula,
  replaceRangesForParameter,
  saveParameterStudio,
  unassignParameterFromTest,
  updatePackage,
  updateTest
} from "./catalog.controller";
import {
  assignParameterSchema,
  createDepartmentSchema,
  createParameterForTestSchema,
  createParameterSchema,
  createTestSchema,
  departmentIdParams,
  listCatalogTestsSchema,
  packageIdParams,
  parameterIdParams,
  previewFormulaSchema,
  replaceRangesSchema,
  saveParameterStudioSchema,
  testIdParams,
  updateTestSchema,
  upsertPackageSchema
} from "./catalog.validation";

const catalogRouter = Router();
const authed = [authenticate, attachUserPermissions, requireTenant] as const;
const settings = requirePermission("SETTINGS_MANAGE");

// M7: Allow authenticated tenant users to list departments (used by ResultEntryGrid filter)
catalogRouter.get("/departments", ...authed, listDepartments);
catalogRouter.post("/departments", ...authed, settings, validate(createDepartmentSchema), createDepartment);
catalogRouter.get("/departments/:departmentId/tests", ...authed, settings, validate(departmentIdParams), listTestsForDepartment);
catalogRouter.post(
  "/departments/:departmentId/tests",
  ...authed,
  settings,
  validate(departmentIdParams),
  validate(createTestSchema),
  createTest
);
// H4: Update test pricing/sample metadata & manage test packages
catalogRouter.patch(
  "/tests/:testId",
  ...authed,
  settings,
  validate(testIdParams),
  validate(updateTestSchema),
  updateTest
);
catalogRouter.get("/tests", ...authed, settings, validate(listCatalogTestsSchema), listCatalogTests);
catalogRouter.get("/tests/:testId/price-history", ...authed, settings, validate(testIdParams), listTestPriceHistory);
catalogRouter.post("/starter-catalog", ...authed, settings, installStarterCatalogHandler);
catalogRouter.get("/packages", ...authed, settings, listPackages);
catalogRouter.post("/packages", ...authed, settings, validate(upsertPackageSchema), createPackage);
catalogRouter.put(
  "/packages/:packageId",
  ...authed,
  settings,
  validate(packageIdParams),
  validate(upsertPackageSchema),
  updatePackage
);
catalogRouter.delete("/packages/:packageId", ...authed, settings, validate(packageIdParams), deletePackage);

catalogRouter.get("/parameters", ...authed, settings, listAllParameters);
catalogRouter.post("/parameters", ...authed, settings, validate(createParameterSchema), createParameter);

catalogRouter.get("/tests/:testId/studio", ...authed, settings, validate(testIdParams), getTestStudio);
catalogRouter.post(
  "/tests/:testId/parameters/studio",
  ...authed,
  settings,
  validate(testIdParams),
  validate(createParameterForTestSchema),
  createParameterForTest
);

catalogRouter.get("/parameters/:parameterId/detail", ...authed, settings, validate(parameterIdParams), getParameterDetail);
catalogRouter.put(
  "/parameters/:parameterId/studio",
  ...authed,
  settings,
  validate(parameterIdParams),
  validate(saveParameterStudioSchema),
  saveParameterStudio
);
catalogRouter.post(
  "/parameters/preview-formula",
  ...authed,
  settings,
  validate(previewFormulaSchema),
  previewFormula
);

catalogRouter.get("/tests/:testId/parameters", ...authed, settings, validate(testIdParams), listParametersForTest);
catalogRouter.post(
  "/tests/:testId/parameters",
  ...authed,
  settings,
  validate(testIdParams),
  validate(assignParameterSchema),
  assignParameterToTest
);
catalogRouter.delete(
  "/tests/:testId/parameters/:parameterId",
  ...authed,
  settings,
  validate(testIdParams),
  validate(parameterIdParams),
  unassignParameterFromTest
);
catalogRouter.get("/parameters/:parameterId/ranges", ...authed, settings, validate(parameterIdParams), listRangesForParameter);
catalogRouter.put(
  "/parameters/:parameterId/ranges",
  ...authed,
  settings,
  validate(parameterIdParams),
  validate(replaceRangesSchema),
  replaceRangesForParameter
);

export { catalogRouter };

