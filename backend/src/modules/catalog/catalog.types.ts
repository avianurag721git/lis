export type Department = {
  id: string;
  name: string;
};

export type Test = {
  id: string;
  departmentId: string;
  name: string;
  code: string | null;
  priceMinor: number;
  sampleType: string;
  tubeColor: string;
  isActive: boolean;
  turnaroundHours: number | null;
  interpretation: string | null;
};

export type TestPackage = {
  id: string;
  name: string;
  code: string | null;
  priceMinor: number;
  testIds: string[];
};

export type TestParameter = {
  id: string;
  assignmentId: string;
  testId: string;
  name: string;
  unit: string | null;
  valueType: "NUMERIC" | "TEXT";
  inputType?: ParameterInputType;
};

export type ParameterInputType = "NUMERIC" | "DROPDOWN" | "TEXT" | "FORMULA";

export type ParameterDetail = {
  id: string;
  name: string;
  unit: string | null;
  valueType: "NUMERIC" | "TEXT";
  inputType: ParameterInputType;
  formula: string | null;
  formulaAlias: string | null;
  dropdownOptions: string[];
  criticalLow: number | null;
  criticalHigh: number | null;
  methodology: string | null;
  analyzerCode: string | null;
  referenceText: string | null;
};

export type TestParameterStudio = TestParameter & {
  inputType: ParameterInputType;
  formula: string | null;
  formulaAlias: string | null;
  dropdownOptions: string[];
  criticalLow: number | null;
  criticalHigh: number | null;
  methodology: string | null;
  analyzerCode: string | null;
  referenceText: string | null;
  ranges: ParameterNormalRangeRule[];
  /** Other tests in this lab that use the same parameter record (empty when test-owned). */
  sharedWithTests: Array<{ id: string; name: string }>;
};

export type TestStudioPayload = {
  test: Test;
  departmentName: string;
  parameters: TestParameterStudio[];
};

export type PatientGender = "MALE" | "FEMALE" | "OTHER" | "ALL";

export type ParameterNormalRangeRule = {
  id: string;
  gender: PatientGender;
  ageMin: number | null;
  ageMax: number | null;
  ageMinDays?: number | null;
  ageMaxDays?: number | null;
  normalMin: number | null;
  normalMax: number | null;
};
