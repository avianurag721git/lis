import { NextFunction, Request, Response } from "express";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { catalogRepository } from "./catalog.repository";
import { evaluateFormula } from "../lab-results/formula.engine";
import { routeParam } from "../../common/http/routeParam";
import { auditService } from "../audit/audit.service";
import { installStarterCatalog } from "./starterCatalog";

const actorId = (req: Request): string => {
  if (!req.authUser) {
    throw new AppError("Authentication required", HTTP_STATUS.UNAUTHORIZED, "UNAUTHENTICATED");
  }
  return req.authUser.userId;
};

export const listDepartments = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const departments = await catalogRepository.listDepartments(req.tenantId);
    res.status(HTTP_STATUS.OK).json({ departments });
  } catch (err) {
    next(err);
  }
};

export const createDepartment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const department = await catalogRepository.createDepartment(req.tenantId, req.body.name);
    res.status(HTTP_STATUS.CREATED).json({ department });
  } catch (err) {
    next(err);
  }
};

export const listTestsForDepartment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const departmentId = routeParam(req.params.departmentId);
    if (!departmentId) {
      throw new AppError("departmentId is required", HTTP_STATUS.BAD_REQUEST, "DEPARTMENT_ID_REQUIRED");
    }
    const tests = await catalogRepository.listTestsForDepartment(req.tenantId, departmentId);
    res.status(HTTP_STATUS.OK).json({ tests });
  } catch (err) {
    next(err);
  }
};

export const createTest = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const departmentId = routeParam(req.params.departmentId);
    if (!departmentId) {
      throw new AppError("departmentId is required", HTTP_STATUS.BAD_REQUEST, "DEPARTMENT_ID_REQUIRED");
    }
    const test = await catalogRepository.createTest(
      req.tenantId,
      {
        departmentId,
        name: req.body.name,
        code: req.body.code ?? null,
        ...(req.body.priceMinor !== undefined ? { priceMinor: req.body.priceMinor } : {}),
        ...(req.body.sampleType !== undefined ? { sampleType: req.body.sampleType } : {}),
        ...(req.body.tubeColor !== undefined ? { tubeColor: req.body.tubeColor } : {}),
        ...(req.body.turnaroundHours !== undefined ? { turnaroundHours: req.body.turnaroundHours } : {}),
        ...(req.body.interpretation !== undefined ? { interpretation: req.body.interpretation } : {})
      },
      actorId(req)
    );
    res.status(HTTP_STATUS.CREATED).json({ test });
  } catch (err) {
    next(err);
  }
};

export const updateTest = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const testId = routeParam(req.params.testId);
    if (!testId) {
      throw new AppError("testId is required", HTTP_STATUS.BAD_REQUEST, "TEST_ID_REQUIRED");
    }
    const test = await catalogRepository.updateTest(req.tenantId, testId, req.body, actorId(req));
    res.status(HTTP_STATUS.OK).json({ test });
  } catch (err) {
    next(err);
  }
};

export const listCatalogTests = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const q = req.query as Record<string, string | undefined>;
    const status = q.status === "inactive" || q.status === "all" ? q.status : q.status === "active" ? "active" : "all";
    const page = Math.max(1, Number.parseInt(q.page ?? "1", 10) || 1);
    const pageSize = Math.min(100, Math.max(5, Number.parseInt(q.pageSize ?? "25", 10) || 25));
    const result = await catalogRepository.listAllTests(req.tenantId, {
      ...(q.q ? { q: q.q.slice(0, 80) } : {}),
      ...(q.departmentId ? { departmentId: q.departmentId } : {}),
      status,
      page,
      pageSize
    });
    res.setHeader("Cache-Control", "no-store");
    res.status(HTTP_STATUS.OK).json({ ...result, page, pageSize });
  } catch (err) {
    next(err);
  }
};

export const listTestPriceHistory = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const testId = routeParam(req.params.testId);
    if (!testId) {
      throw new AppError("testId is required", HTTP_STATUS.BAD_REQUEST, "TEST_ID_REQUIRED");
    }
    const history = await catalogRepository.listPriceHistory(req.tenantId, "TEST", testId);
    res.status(HTTP_STATUS.OK).json({ history });
  } catch (err) {
    next(err);
  }
};

export const installStarterCatalogHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const result = await installStarterCatalog(req.tenantId);
    auditService.log({
      userId: actorId(req),
      tenantId: req.tenantId,
      action: "CREATE",
      entity: "StarterCatalog",
      entityId: req.tenantId,
      metadata: result
    });
    res.status(HTTP_STATUS.OK).json({ result });
  } catch (err) {
    next(err);
  }
};

export const listPackages = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const packages = await catalogRepository.listPackages(req.tenantId);
    res.status(HTTP_STATUS.OK).json({ packages });
  } catch (err) {
    next(err);
  }
};

export const createPackage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const pkg = await catalogRepository.createPackage(req.tenantId, req.body);
    res.status(HTTP_STATUS.CREATED).json({ package: pkg });
  } catch (err) {
    next(err);
  }
};

export const updatePackage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const packageId = routeParam(req.params.packageId);
    if (!packageId) {
      throw new AppError("packageId is required", HTTP_STATUS.BAD_REQUEST, "PACKAGE_ID_REQUIRED");
    }
    const pkg = await catalogRepository.updatePackage(req.tenantId, packageId, req.body, actorId(req));
    res.status(HTTP_STATUS.OK).json({ package: pkg });
  } catch (err) {
    next(err);
  }
};

export const deletePackage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const packageId = routeParam(req.params.packageId);
    if (!packageId) {
      throw new AppError("packageId is required", HTTP_STATUS.BAD_REQUEST, "PACKAGE_ID_REQUIRED");
    }
    await catalogRepository.deletePackage(req.tenantId, packageId);
    res.status(HTTP_STATUS.OK).json({ ok: true });
  } catch (err) {
    next(err);
  }
};

export const listParametersForTest = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const testId = routeParam(req.params.testId);
    if (!testId) {
      throw new AppError("testId is required", HTTP_STATUS.BAD_REQUEST, "TEST_ID_REQUIRED");
    }
    const parameters = await catalogRepository.listParametersForTest(req.tenantId, testId);
    res.status(HTTP_STATUS.OK).json({ parameters });
  } catch (err) {
    next(err);
  }
};

export const listAllParameters = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const parameters = await catalogRepository.listAllParameters(req.tenantId);
    res.status(HTTP_STATUS.OK).json({ parameters });
  } catch (err) {
    next(err);
  }
};

export const createParameter = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const parameter = await catalogRepository.createParameter(req.tenantId, req.body);
    res.status(HTTP_STATUS.CREATED).json({ parameter });
  } catch (err) {
    next(err);
  }
};

export const assignParameterToTest = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const testId = routeParam(req.params.testId);
    if (!testId) {
      throw new AppError("testId is required", HTTP_STATUS.BAD_REQUEST, "TEST_ID_REQUIRED");
    }
    await catalogRepository.assignParameterToTest(req.tenantId, {
      testId,
      parameterId: req.body.parameterId,
      sortIndex: req.body.sortIndex
    });
    res.status(HTTP_STATUS.OK).json({ ok: true });
  } catch (err) {
    next(err);
  }
};

export const unassignParameterFromTest = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const testId = routeParam(req.params.testId);
    const parameterId = routeParam(req.params.parameterId);
    if (!testId) {
      throw new AppError("testId is required", HTTP_STATUS.BAD_REQUEST, "TEST_ID_REQUIRED");
    }
    if (!parameterId) {
      throw new AppError("parameterId is required", HTTP_STATUS.BAD_REQUEST, "PARAMETER_ID_REQUIRED");
    }
    await catalogRepository.unassignParameterFromTest(req.tenantId, { testId, parameterId });
    res.status(HTTP_STATUS.OK).json({ ok: true });
  } catch (err) {
    next(err);
  }
};

export const listRangesForParameter = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const parameterId = routeParam(req.params.parameterId);
    if (!parameterId) {
      throw new AppError("parameterId is required", HTTP_STATUS.BAD_REQUEST, "PARAMETER_ID_REQUIRED");
    }
    const ranges = await catalogRepository.listRangesForParameter(req.tenantId, parameterId);
    res.status(HTTP_STATUS.OK).json({ ranges });
  } catch (err) {
    next(err);
  }
};

export const replaceRangesForParameter = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const parameterId = routeParam(req.params.parameterId);
    if (!parameterId) {
      throw new AppError("parameterId is required", HTTP_STATUS.BAD_REQUEST, "PARAMETER_ID_REQUIRED");
    }
    await catalogRepository.replaceRangesForParameter(req.tenantId, parameterId, req.body.rules);
    res.status(HTTP_STATUS.OK).json({ ok: true });
  } catch (err) {
    next(err);
  }
};

export const getTestStudio = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const testId = routeParam(req.params.testId) as string;
    const studio = await catalogRepository.getTestStudio(req.tenantId, testId);
    if (!studio) {
      throw new AppError("Test not found", HTTP_STATUS.NOT_FOUND, "TEST_NOT_FOUND");
    }
    res.status(HTTP_STATUS.OK).json({ studio });
  } catch (err) {
    next(err);
  }
};

export const createParameterForTest = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const testId = routeParam(req.params.testId) as string;
    const parameter = await catalogRepository.createParameterForTest(req.tenantId, testId, req.body);
    res.status(HTTP_STATUS.CREATED).json({ parameter });
  } catch (err) {
    next(err);
  }
};

export const saveParameterStudio = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const parameterId = routeParam(req.params.parameterId) as string;
    const parameter = await catalogRepository.saveParameterStudio(req.tenantId, parameterId, req.body);
    res.status(HTTP_STATUS.OK).json({ parameter });
  } catch (err) {
    next(err);
  }
};

export const getParameterDetail = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }
    const parameterId = routeParam(req.params.parameterId) as string;
    const parameter = await catalogRepository.getParameterById(req.tenantId, parameterId);
    if (!parameter) {
      throw new AppError("Parameter not found", HTTP_STATUS.NOT_FOUND, "PARAMETER_NOT_FOUND");
    }
    const ranges = await catalogRepository.listRangesForParameter(req.tenantId, parameterId);
    res.status(HTTP_STATUS.OK).json({ parameter, ranges });
  } catch (err) {
    next(err);
  }
};

export const previewFormula = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const result = evaluateFormula(req.body.formula, req.body.values);
    res.status(HTTP_STATUS.OK).json({ result });
  } catch (err) {
    next(err);
  }
};

