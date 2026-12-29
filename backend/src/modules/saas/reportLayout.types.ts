/**
 * Tenant-scoped lab report layout (header / patient box / test results table / footer).
 * Stored inside saas_tenants.branding JSON — no schema migration required.
 */

export type ReportFieldAlign = "left" | "center" | "right";
export type HeaderLayoutMode = "modern" | "split" | "classic";

export type ReportHeaderFieldId =
  | "logo"
  | "secondaryLogo"
  | "nablBadge"
  | "nabhBadge"
  | "barcode"
  | "reportTitle"
  | "labName"
  | "tagline"
  | "accreditationLine"
  | "medicalDirector"
  | "address"
  | "phone"
  | "email"
  | "website";

export type ReportPatientFieldId =
  | "patientName"
  | "dob"
  | "ageGender"
  | "patientId"
  | "labId"
  | "status"
  | "referredBy"
  | "collectedAt"
  | "receivedAt"
  | "reportedAt"
  | "sampleQuality"
  | "phone";

export type ReportPatientColumn = "left" | "middle" | "right";

export type ReportFooterFieldId =
  | "endOfReport"
  | "qrCode"
  | "qrCaption"
  | "pathologistName"
  | "pathologistDesignation"
  | "signature"
  | "comments"
  | "processedAt"
  | "pageNumber"
  | "hlLegend"
  | "disclaimer";

export type ReportSectionFieldId = "patientSummary";

export type ReportFooterGroup = "banner" | "left" | "right" | "chrome";

export type ReportLayoutField<T extends string> = {
  id: T;
  enabled: boolean;
  order: number;
  align?: ReportFieldAlign;
  /** Patient box column or footer region or header zone */
  group?: ReportPatientColumn | ReportFooterGroup | "left" | "center" | "right" | string;
};

// Dynamic user-added custom header text property
export type CustomHeaderField = {
  id: string; // Unique identifier e.g. "custom_reg_no"
  label: string; // User-defined label (e.g. "MEC. REC. NO", "Affiliated To", "GSTIN")
  value: string; // Field value (e.g. "315516", "Max Healthcare Network")
  enabled: boolean; // Toggle visibility
  order: number; // Sort order
  align?: ReportFieldAlign;
  group: "left" | "center" | "right"; // Placement zone in header
};

export type ReportTableConfig = {
  showMethodColumn: boolean; // Render 5th column: Analytical Method (e.g., GOD-POD, ISE, Jaffe)
  showDepartmentHeaders: boolean; // Group results under department headers (e.g. BIOCHEMISTRY)
  highlightAbnormal: boolean; // Bold and flag H / L values
  showTestInterpretation: boolean; // Print the catalog interpretation after each test block
};

export type ReportLayoutConfig = {
  header: {
    layoutMode: HeaderLayoutMode;
    fields: ReportLayoutField<ReportHeaderFieldId>[];
    customFields: CustomHeaderField[];
    titleAlign: ReportFieldAlign;
    contactAlign: ReportFieldAlign;
    reportTitle: string; // Default: "LABORATORY REPORT"
  };
  patient: {
    fields: ReportLayoutField<ReportPatientFieldId>[];
    columns: 2 | 3;
  };
  table: ReportTableConfig;
  footer: {
    fields: ReportLayoutField<ReportFooterFieldId>[];
  };
  /** Optional body sections after results / signatures (same page flow). */
  sections: {
    fields: ReportLayoutField<ReportSectionFieldId>[];
  };
};

const HEADER_DEFAULTS: ReportLayoutField<ReportHeaderFieldId>[] = [
  { id: "logo", enabled: true, order: 0, group: "left" },
  { id: "secondaryLogo", enabled: false, order: 1, group: "right" },
  { id: "nablBadge", enabled: true, order: 2, group: "left" },
  { id: "nabhBadge", enabled: false, order: 3, group: "left" },
  { id: "barcode", enabled: true, order: 0, group: "right" },
  { id: "reportTitle", enabled: true, order: 0, align: "center", group: "center" },
  { id: "labName", enabled: true, order: 1, align: "center", group: "center" },
  { id: "tagline", enabled: true, order: 2, align: "center", group: "center" },
  { id: "accreditationLine", enabled: true, order: 3, align: "center", group: "center" },
  { id: "medicalDirector", enabled: false, order: 4, align: "left", group: "left" },
  { id: "address", enabled: true, order: 5, align: "center", group: "center" },
  { id: "phone", enabled: true, order: 6, align: "center", group: "center" },
  { id: "email", enabled: true, order: 7, align: "center", group: "center" },
  { id: "website", enabled: true, order: 8, align: "center", group: "center" }
];

const PATIENT_DEFAULTS: ReportLayoutField<ReportPatientFieldId>[] = [
  { id: "patientName", enabled: true, order: 0, group: "left" },
  { id: "dob", enabled: true, order: 0, group: "middle" },
  { id: "ageGender", enabled: true, order: 0, group: "right" },
  { id: "patientId", enabled: true, order: 1, group: "left" },
  { id: "labId", enabled: true, order: 1, group: "middle" },
  { id: "status", enabled: true, order: 1, group: "right" },
  { id: "referredBy", enabled: true, order: 2, group: "left" },
  { id: "collectedAt", enabled: true, order: 2, group: "middle" },
  { id: "receivedAt", enabled: true, order: 2, group: "right" },
  { id: "reportedAt", enabled: true, order: 3, group: "left" },
  { id: "sampleQuality", enabled: true, order: 3, group: "middle" },
  { id: "phone", enabled: true, order: 3, group: "right" }
];

const FOOTER_DEFAULTS: ReportLayoutField<ReportFooterFieldId>[] = [
  { id: "endOfReport", enabled: true, order: 0, group: "banner", align: "center" },
  { id: "qrCode", enabled: true, order: 0, group: "left" },
  { id: "qrCaption", enabled: true, order: 1, group: "left" },
  { id: "pathologistDesignation", enabled: true, order: 0, group: "right" },
  { id: "pathologistName", enabled: true, order: 1, group: "right" },
  { id: "signature", enabled: true, order: 2, group: "right" },
  { id: "comments", enabled: true, order: 3, group: "right" },
  { id: "processedAt", enabled: true, order: 0, group: "chrome" },
  { id: "pageNumber", enabled: true, order: 1, group: "chrome" },
  { id: "hlLegend", enabled: true, order: 2, group: "chrome" },
  { id: "disclaimer", enabled: true, order: 3, group: "chrome" }
];

const SECTION_DEFAULTS: ReportLayoutField<ReportSectionFieldId>[] = [
  { id: "patientSummary", enabled: false, order: 0 }
];

export const defaultReportTableConfig = (): ReportTableConfig => ({
  showMethodColumn: true,
  showDepartmentHeaders: true,
  highlightAbnormal: true,
  showTestInterpretation: true
});

export const defaultReportLayout = (): ReportLayoutConfig => ({
  header: {
    layoutMode: "modern",
    fields: HEADER_DEFAULTS.map((f) => ({ ...f })),
    customFields: [],
    titleAlign: "center",
    contactAlign: "center",
    reportTitle: "LABORATORY REPORT"
  },
  patient: {
    fields: PATIENT_DEFAULTS.map((f) => ({ ...f })),
    columns: 3
  },
  table: defaultReportTableConfig(),
  footer: {
    fields: FOOTER_DEFAULTS.map((f) => ({ ...f }))
  },
  sections: {
    fields: SECTION_DEFAULTS.map((f) => ({ ...f }))
  }
});

const HEADER_IDS = new Set(HEADER_DEFAULTS.map((f) => f.id));
const PATIENT_IDS = new Set(PATIENT_DEFAULTS.map((f) => f.id));
const FOOTER_IDS = new Set(FOOTER_DEFAULTS.map((f) => f.id));
const SECTION_IDS = new Set(SECTION_DEFAULTS.map((f) => f.id));

const isAlign = (v: unknown): v is ReportFieldAlign => v === "left" || v === "center" || v === "right";
const isHeaderMode = (v: unknown): v is HeaderLayoutMode => v === "modern" || v === "split" || v === "classic";
const isGroupZone = (v: unknown): v is "left" | "center" | "right" => v === "left" || v === "center" || v === "right";

const mergeFields = <T extends string>(
  defaults: ReportLayoutField<T>[],
  allowed: Set<string>,
  raw: unknown
): ReportLayoutField<T>[] => {
  const byId = new Map(defaults.map((f) => [f.id, { ...f }]));
  if (!Array.isArray(raw)) return defaults.map((f) => ({ ...f }));

  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const id = row.id;
    if (typeof id !== "string" || !allowed.has(id)) continue;
    const base = byId.get(id as T) ?? ({ id: id as T, enabled: true, order: 0 } as ReportLayoutField<T>);
    byId.set(id as T, {
      ...base,
      enabled: typeof row.enabled === "boolean" ? row.enabled : base.enabled,
      order: typeof row.order === "number" && Number.isFinite(row.order) ? Math.floor(row.order) : base.order,
      ...(isAlign(row.align) ? { align: row.align } : base.align ? { align: base.align } : {}),
      ...(typeof row.group === "string" && row.group.trim()
        ? { group: row.group.trim() }
        : base.group
          ? { group: base.group }
          : {})
    });
  }

  return Array.from(byId.values()).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
};

const sanitizeCustomFields = (raw: unknown): CustomHeaderField[] => {
  if (!Array.isArray(raw)) return [];
  const out: CustomHeaderField[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const id = typeof row.id === "string" && row.id.trim() ? row.id.trim() : `custom_${i}_${Date.now()}`;
    const label = typeof row.label === "string" ? row.label.trim() : "";
    const value = typeof row.value === "string" ? row.value.trim() : "";
    if (!label && !value) continue;
    const enabled = typeof row.enabled === "boolean" ? row.enabled : true;
    const order = typeof row.order === "number" && Number.isFinite(row.order) ? Math.floor(row.order) : i;
    const group = isGroupZone(row.group) ? row.group : "left";
    out.push({
      id,
      label,
      value,
      enabled,
      order,
      ...(isAlign(row.align) ? { align: row.align } : {}),
      group
    });
  }
  return out.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
};

/** Merge partial / legacy layout JSON with defaults. Never throws. */
export const parseReportLayout = (raw: unknown): ReportLayoutConfig => {
  const defaults = defaultReportLayout();
  if (!raw || typeof raw !== "object") return defaults;
  const r = raw as Record<string, unknown>;
  const headerRaw = r.header && typeof r.header === "object" ? (r.header as Record<string, unknown>) : {};
  const patientRaw = r.patient && typeof r.patient === "object" ? (r.patient as Record<string, unknown>) : {};
  const tableRaw = r.table && typeof r.table === "object" ? (r.table as Record<string, unknown>) : {};
  const footerRaw = r.footer && typeof r.footer === "object" ? (r.footer as Record<string, unknown>) : {};
  const sectionsRaw = r.sections && typeof r.sections === "object" ? (r.sections as Record<string, unknown>) : {};

  const columns = patientRaw.columns === 2 ? 2 : 3;

  return {
    header: {
      layoutMode: isHeaderMode(headerRaw.layoutMode) ? headerRaw.layoutMode : defaults.header.layoutMode,
      fields: mergeFields(HEADER_DEFAULTS, HEADER_IDS, headerRaw.fields),
      customFields: sanitizeCustomFields(headerRaw.customFields),
      titleAlign: isAlign(headerRaw.titleAlign) ? headerRaw.titleAlign : defaults.header.titleAlign,
      contactAlign: isAlign(headerRaw.contactAlign) ? headerRaw.contactAlign : defaults.header.contactAlign,
      reportTitle:
        typeof headerRaw.reportTitle === "string" && headerRaw.reportTitle.trim()
          ? headerRaw.reportTitle.trim()
          : defaults.header.reportTitle
    },
    patient: {
      fields: mergeFields(PATIENT_DEFAULTS, PATIENT_IDS, patientRaw.fields),
      columns
    },
    table: {
      showMethodColumn:
        typeof tableRaw.showMethodColumn === "boolean" ? tableRaw.showMethodColumn : defaults.table.showMethodColumn,
      showDepartmentHeaders:
        typeof tableRaw.showDepartmentHeaders === "boolean"
          ? tableRaw.showDepartmentHeaders
          : defaults.table.showDepartmentHeaders,
      highlightAbnormal:
        typeof tableRaw.highlightAbnormal === "boolean"
          ? tableRaw.highlightAbnormal
          : defaults.table.highlightAbnormal,
      showTestInterpretation:
        typeof tableRaw.showTestInterpretation === "boolean"
          ? tableRaw.showTestInterpretation
          : defaults.table.showTestInterpretation
    },
    footer: {
      fields: mergeFields(FOOTER_DEFAULTS, FOOTER_IDS, footerRaw.fields)
    },
    sections: {
      fields: mergeFields(SECTION_DEFAULTS, SECTION_IDS, sectionsRaw.fields)
    }
  };
};

export const isFieldEnabled = <T extends string>(
  fields: ReportLayoutField<T>[],
  id: T
): boolean => fields.find((f) => f.id === id)?.enabled !== false;

export const sortedEnabled = <T extends string>(
  fields: ReportLayoutField<T>[],
  group?: string
): ReportLayoutField<T>[] =>
  fields
    .filter((f) => f.enabled)
    .filter((f) => (group == null ? true : (f.group ?? "") === group))
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));

export const moveFieldOrder = <T extends string>(
  fields: ReportLayoutField<T>[],
  id: T,
  direction: "up" | "down"
): ReportLayoutField<T>[] => {
  const sorted = [...fields].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  const idx = sorted.findIndex((f) => f.id === id);
  if (idx < 0) return fields;
  const swapWith = direction === "up" ? idx - 1 : idx + 1;
  if (swapWith < 0 || swapWith >= sorted.length) return fields;
  const [removed] = sorted.splice(idx, 1);
  if (!removed) return fields;
  sorted.splice(swapWith, 0, removed);
  return sorted.map((f, i) => ({ ...f, order: i }));
};

export const REPORT_HEADER_FIELD_LABELS: Record<ReportHeaderFieldId, string> = {
  logo: "Primary lab logo",
  secondaryLogo: "Secondary / Partner hospital logo",
  nablBadge: "NABL accreditation badge",
  nabhBadge: "NABH accreditation badge",
  barcode: "Order barcode",
  reportTitle: "Report title (e.g. LABORATORY REPORT)",
  labName: "Hospital / Lab name",
  tagline: "Subtitle / Tagline (e.g. Accurate | Caring | Instant)",
  accreditationLine: "Accreditation / Affiliation line",
  medicalDirector: "Medical Director designation",
  address: "Facility address",
  phone: "Helpline phone numbers",
  email: "Official email",
  website: "Web portal / URL"
};

export const REPORT_PATIENT_FIELD_LABELS: Record<ReportPatientFieldId, string> = {
  patientName: "Patient name",
  dob: "Date of birth",
  ageGender: "Age / gender",
  patientId: "Patient ID / UHID",
  labId: "Lab ID / Order #",
  status: "Report status",
  referredBy: "Referring doctor",
  collectedAt: "Sample collected at",
  receivedAt: "Sample received at",
  reportedAt: "Reported at",
  sampleQuality: "Sample quality",
  phone: "Contact phone"
};

export const REPORT_FOOTER_FIELD_LABELS: Record<ReportFooterFieldId, string> = {
  endOfReport: "End of report banner",
  qrCode: "QR verification code",
  qrCaption: "QR caption & verification URL",
  pathologistName: "Pathologist name",
  pathologistDesignation: "Pathologist designation",
  signature: "Digital signature",
  comments: "Clinical comments / Diagnostic causes",
  processedAt: "Processed-at facility label",
  pageNumber: "Page number indicator",
  hlLegend: "H/L abnormal flag legend",
  disclaimer: "Legal & diagnostic disclaimer"
};

export const REPORT_SECTION_FIELD_LABELS: Record<ReportSectionFieldId, string> = {
  patientSummary: "Smart Patient Summary (continues on same page)"
};
