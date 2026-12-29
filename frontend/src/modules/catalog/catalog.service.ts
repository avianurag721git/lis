import { httpClient } from "../../services/http";

export type Department = { id: string; name: string };
export type Test = {
  id: string;
  departmentId: string;
  name: string;
  code: string | null;
  priceMinor?: number;
  sampleType?: string;
  tubeColor?: string;
  isActive?: boolean;
  turnaroundHours?: number | null;
  interpretation?: string | null;
};
export type CatalogTestRow = Required<Omit<Test, "turnaroundHours" | "interpretation">> & {
  turnaroundHours: number | null;
  interpretation: string | null;
  departmentName: string;
  parameterCount: number;
};
export type CatalogTestPage = { items: CatalogTestRow[]; total: number; page: number; pageSize: number };
export type PriceHistoryEntry = {
  id: string;
  oldPriceMinor: number | null;
  newPriceMinor: number;
  reason: string | null;
  changedByUserId: string;
  changedByName: string | null;
  changedAt: string;
};
export type StarterCatalogResult = {
  testsCreated: number;
  testsSkipped: number;
  testsUpdated?: number;
  parametersCreated: number;
  parametersUpdated?: number;
};
export type TestPackage = {
  id: string;
  name: string;
  code: string | null;
  priceMinor: number;
  testIds: string[];
};
export type Parameter = { id: string; name: string; unit: string | null; valueType: "NUMERIC" | "TEXT" };
export type TestParameter = {
  /** Parameter ID (global). */
  id: string;
  /** Assignment ID (test ↔ parameter). */
  assignmentId: string;
  testId: string;
  name: string;
  unit: string | null;
  valueType: "NUMERIC" | "TEXT";
};
export type Gender = "ALL" | "MALE" | "FEMALE" | "OTHER";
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

export type RangeRule = {
  id: string;
  gender: Gender;
  ageMin: number | null;
  ageMax: number | null;
  normalMin: number | null;
  normalMax: number | null;
};

export type TestParameterStudio = TestParameter &
  ParameterDetail & {
    ranges: RangeRule[];
    /** Other tests in this lab using the same parameter record (empty when the test owns it). */
    sharedWithTests?: Array<{ id: string; name: string }>;
  };

export type TestStudioPayload = {
  test: Test;
  departmentName: string;
  parameters: TestParameterStudio[];
};

export const catalogApi = {
  async listDepartments(): Promise<Department[]> {
    const { data } = await httpClient.get<{ departments: Department[] }>("/catalog/departments");
    return data.departments;
  },
  async createDepartment(name: string): Promise<Department> {
    const { data } = await httpClient.post<{ department: Department }>("/catalog/departments", { name });
    return data.department;
  },
  async listTests(departmentId: string): Promise<Test[]> {
    const { data } = await httpClient.get<{ tests: Test[] }>(`/catalog/departments/${departmentId}/tests`);
    return data.tests;
  },
  async createTest(
    departmentId: string,
    input: {
      name: string;
      code?: string | null;
      priceMinor?: number;
      sampleType?: string;
      tubeColor?: string;
      turnaroundHours?: number | null;
    }
  ): Promise<Test> {
    const { data } = await httpClient.post<{ test: Test }>(`/catalog/departments/${departmentId}/tests`, input);
    return data.test;
  },
  async updateTest(
    testId: string,
    input: Partial<{
      name: string;
      code: string | null;
      priceMinor: number;
      sampleType: string;
      tubeColor: string;
      isActive: boolean;
      turnaroundHours: number | null;
      interpretation: string | null;
      priceChangeReason: string;
    }>
  ): Promise<Test> {
    const { data } = await httpClient.patch<{ test: Test }>(`/catalog/tests/${testId}`, input);
    return data.test;
  },
  async searchTests(query: {
    q?: string;
    departmentId?: string;
    status?: "active" | "inactive" | "all";
    page?: number;
    pageSize?: number;
  }): Promise<CatalogTestPage> {
    const params: Record<string, string> = {};
    if (query.q) params.q = query.q;
    if (query.departmentId) params.departmentId = query.departmentId;
    if (query.status) params.status = query.status;
    params.page = String(query.page ?? 1);
    params.pageSize = String(query.pageSize ?? 25);
    const { data } = await httpClient.get<CatalogTestPage>("/catalog/tests", { params });
    return data;
  },
  async priceHistory(testId: string): Promise<PriceHistoryEntry[]> {
    const { data } = await httpClient.get<{ history: PriceHistoryEntry[] }>(`/catalog/tests/${testId}/price-history`);
    return data.history;
  },
  async installStarterCatalog(): Promise<StarterCatalogResult> {
    const { data } = await httpClient.post<{ result: StarterCatalogResult }>(
      "/catalog/starter-catalog",
      {},
      { timeout: 120_000 }
    );
    return data.result;
  },
  async listPackages(): Promise<TestPackage[]> {
    const { data } = await httpClient.get<{ packages: TestPackage[] }>("/catalog/packages");
    return data.packages;
  },
  async createPackage(input: { name: string; code?: string | null; priceMinor: number; testIds: string[] }): Promise<TestPackage> {
    const { data } = await httpClient.post<{ package: TestPackage }>("/catalog/packages", input);
    return data.package;
  },
  async updatePackage(
    packageId: string,
    input: { name: string; code?: string | null; priceMinor: number; testIds: string[] }
  ): Promise<TestPackage> {
    const { data } = await httpClient.put<{ package: TestPackage }>(`/catalog/packages/${packageId}`, input);
    return data.package;
  },
  async deletePackage(packageId: string): Promise<void> {
    await httpClient.delete(`/catalog/packages/${packageId}`);
  },
  async listParameters(testId: string): Promise<TestParameter[]> {
    const { data } = await httpClient.get<{ parameters: TestParameter[] }>(`/catalog/tests/${testId}/parameters`);
    return data.parameters;
  },
  async listAllParameters(): Promise<Parameter[]> {
    const { data } = await httpClient.get<{ parameters: Parameter[] }>("/catalog/parameters");
    return data.parameters;
  },
  async createParameter(input: { name: string; unit?: string | null; valueType?: "NUMERIC" | "TEXT" }): Promise<Parameter> {
    const { data } = await httpClient.post<{ parameter: Parameter }>("/catalog/parameters", input);
    return data.parameter;
  },
  async assignParameter(testId: string, input: { parameterId: string; sortIndex?: number }): Promise<void> {
    await httpClient.post(`/catalog/tests/${testId}/parameters`, input);
  },
  async unassignParameter(testId: string, parameterId: string): Promise<void> {
    await httpClient.delete(`/catalog/tests/${testId}/parameters/${parameterId}`);
  },
  async listRanges(parameterId: string): Promise<RangeRule[]> {
    const { data } = await httpClient.get<{ ranges: RangeRule[] }>(`/catalog/parameters/${parameterId}/ranges`);
    return data.ranges;
  },
  async replaceRanges(parameterId: string, rules: Array<Omit<RangeRule, "id">>): Promise<void> {
    await httpClient.put(`/catalog/parameters/${parameterId}/ranges`, { rules });
  },

  async getTestStudio(testId: string): Promise<TestStudioPayload> {
    const { data } = await httpClient.get<{ studio: TestStudioPayload }>(`/catalog/tests/${testId}/studio`);
    return data.studio;
  },

  async createParameterForTest(
    testId: string,
    input: {
      name: string;
      unit?: string | null;
      inputType?: ParameterInputType;
      formula?: string | null;
      formulaAlias?: string | null;
      dropdownOptions?: string[];
      criticalLow?: number | null;
      criticalHigh?: number | null;
      methodology?: string | null;
      analyzerCode?: string | null;
      referenceText?: string | null;
      sortIndex?: number;
      ranges?: Array<Omit<RangeRule, "id">>;
    }
  ): Promise<ParameterDetail> {
    const { data } = await httpClient.post<{ parameter: ParameterDetail }>(
      `/catalog/tests/${testId}/parameters/studio`,
      input
    );
    return data.parameter;
  },

  async saveParameterStudio(
    parameterId: string,
    input: {
      parameter?: Partial<{
        name: string;
        unit: string | null;
        inputType: ParameterInputType;
        formula: string | null;
        formulaAlias: string | null;
        dropdownOptions: string[];
        criticalLow: number | null;
        criticalHigh: number | null;
        methodology: string | null;
        analyzerCode: string | null;
        referenceText: string | null;
      }>;
      ranges?: Array<Omit<RangeRule, "id">>;
      /** Test being edited; a shared parameter is copied for it unless `applyToAllTests`. */
      testId?: string;
      applyToAllTests?: boolean;
    }
  ): Promise<ParameterDetail> {
    const { data } = await httpClient.put<{ parameter: ParameterDetail }>(
      `/catalog/parameters/${parameterId}/studio`,
      input
    );
    return data.parameter;
  },

  async previewFormula(formula: string, values: Record<string, number>): Promise<number | null> {
    const { data } = await httpClient.post<{ result: number | null }>("/catalog/parameters/preview-formula", {
      formula,
      values
    });
    return data.result;
  }
};

