import { NextFunction, Request, Response } from "express";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { tenantService } from "../tenant/tenant.service";
import { reportTemplatesService } from "./reportTemplates.service";
import { PatientGender, ReportTemplateType } from "./reportTemplates.types";

export const getActiveReportTemplateForPatient = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const tenantId = req.tenantId;
    if (!tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }

    const tenantConfig = await tenantService.resolveTenantConfiguration(tenantId);
    const templateType: ReportTemplateType = tenantConfig.reportTemplate;

    const patientGender = req.query.patientGender as PatientGender | undefined;
    const patientAgeYearsRaw = req.query.patientAgeYears as unknown;
    if (!patientGender) {
      throw new AppError("patientGender is required", HTTP_STATUS.BAD_REQUEST, "GENDER_REQUIRED");
    }
    if (patientAgeYearsRaw == null || patientAgeYearsRaw === "") {
      throw new AppError("patientAgeYears is required", HTTP_STATUS.BAD_REQUEST, "AGE_REQUIRED");
    }
    const patientAgeYears = Number(patientAgeYearsRaw);
    if (!Number.isFinite(patientAgeYears) || patientAgeYears < 0 || patientAgeYears > 120) {
      throw new AppError("patientAgeYears must be between 0 and 120", HTTP_STATUS.BAD_REQUEST, "INVALID_AGE");
    }

    const result = await reportTemplatesService.getActiveTemplateForPatient({
      tenantId,
      templateType,
      patientGender,
      patientAgeYears
    });

    res.status(HTTP_STATUS.OK).json({
      template: result.template,
      itemsWithReference: result.itemsWithReference
    });
  } catch (error) {
    next(error);
  }
};

export const evaluateReportParameters = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const tenantId = req.tenantId;
    if (!tenantId) {
      throw new AppError("Tenant context missing", HTTP_STATUS.BAD_REQUEST, "TENANT_REQUIRED");
    }

    const tenantConfig = await tenantService.resolveTenantConfiguration(tenantId);
    const templateType: ReportTemplateType =
      (req.body.templateType as ReportTemplateType | undefined) ?? tenantConfig.reportTemplate;

    const result = await reportTemplatesService.evaluateParametersForPatient({
      tenantId,
      templateType,
      patientGender: req.body.patientGender,
      patientAgeYears: req.body.patientAgeYears,
      parameterValues: req.body.parameterValues
    });

    res.status(HTTP_STATUS.OK).json({ evaluations: result });
  } catch (error) {
    next(error);
  }
};
