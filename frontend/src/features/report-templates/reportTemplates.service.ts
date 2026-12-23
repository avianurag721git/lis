import { httpClient } from "../../services/http";
import type { ReportLayoutConfig } from "../../modules/tenant/tenant.types";

export type ReportMode = "STANDARD" | "DETAILED";
export type TemplateStatus = "DRAFT" | "ACTIVE" | "INACTIVE" | "ARCHIVED";

export type ReportTemplateSummary = {
  id: string;
  name: string;
  description: string;
  status: TemplateStatus;
  isDefault: boolean;
  departmentIds: string[];
  currentVersion: number;
  reportMode: ReportMode;
  createdAt: string;
  updatedAt: string;
};

export type ReportTemplateVersionMeta = {
  id: string;
  version: number;
  reportMode: ReportMode;
  changeNote: string;
  createdByUserId: string;
  createdByName: string | null;
  createdAt: string;
};

export type ReportTemplateDetail = ReportTemplateSummary & {
  layout: ReportLayoutConfig;
  currentVersionId: string;
  versions: ReportTemplateVersionMeta[];
  issuedReportCount: number;
};

type ApiOk<T> = { success: true; data: T };

export const reportTemplatesApi = {
  async list(includeArchived = false): Promise<ReportTemplateSummary[]> {
    const { data } = await httpClient.get<ApiOk<{ templates: ReportTemplateSummary[] }>>("/report-templates", {
      params: includeArchived ? { includeArchived: "true" } : {}
    });
    return data.data.templates;
  },

  async get(id: string): Promise<ReportTemplateDetail> {
    const { data } = await httpClient.get<ApiOk<{ template: ReportTemplateDetail }>>(`/report-templates/${id}`);
    return data.data.template;
  },

  async version(id: string, version: number): Promise<ReportTemplateVersionMeta & { layout: ReportLayoutConfig }> {
    const { data } = await httpClient.get<ApiOk<{ version: ReportTemplateVersionMeta & { layout: ReportLayoutConfig } }>>(
      `/report-templates/${id}/versions/${version}`
    );
    return data.data.version;
  },

  async create(body: {
    name: string;
    description?: string;
    reportMode?: ReportMode;
    departmentIds?: string[];
    startFrom?: "BLANK" | "LAB_LAYOUT";
  }): Promise<ReportTemplateDetail> {
    const { data } = await httpClient.post<ApiOk<{ template: ReportTemplateDetail }>>("/report-templates", body);
    return data.data.template;
  },

  async duplicate(id: string, name: string): Promise<ReportTemplateDetail> {
    const { data } = await httpClient.post<ApiOk<{ template: ReportTemplateDetail }>>(
      `/report-templates/${id}/duplicate`,
      { name }
    );
    return data.data.template;
  },

  async publish(
    id: string,
    body: { reportMode: ReportMode; layout: ReportLayoutConfig; changeNote: string; expectedVersion: number }
  ): Promise<ReportTemplateDetail> {
    const { data } = await httpClient.post<ApiOk<{ template: ReportTemplateDetail }>>(
      `/report-templates/${id}/versions`,
      body
    );
    return data.data.template;
  },

  async update(
    id: string,
    body: { name?: string; description?: string; departmentIds?: string[] }
  ): Promise<ReportTemplateDetail> {
    const { data } = await httpClient.patch<ApiOk<{ template: ReportTemplateDetail }>>(`/report-templates/${id}`, body);
    return data.data.template;
  },

  async setStatus(id: string, status: "ACTIVE" | "INACTIVE" | "ARCHIVED"): Promise<ReportTemplateDetail> {
    const { data } = await httpClient.post<ApiOk<{ template: ReportTemplateDetail }>>(
      `/report-templates/${id}/status`,
      { status }
    );
    return data.data.template;
  },

  async setDefault(id: string): Promise<ReportTemplateDetail> {
    const { data } = await httpClient.post<ApiOk<{ template: ReportTemplateDetail }>>(`/report-templates/${id}/default`);
    return data.data.template;
  }
};
