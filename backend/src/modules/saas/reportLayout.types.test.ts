import {
  defaultReportLayout,
  isFieldEnabled,
  moveFieldOrder,
  parseReportLayout,
  sortedEnabled
} from "./reportLayout.types";

const assert = (label: string, condition: boolean): void => {
  if (!condition) throw new Error(`FAIL: ${label}`);
};

const defaults = defaultReportLayout();
assert("default has 3 patient columns", defaults.patient.columns === 3);
assert("default layout mode is modern", defaults.header.layoutMode === "modern");
assert("default report title", defaults.header.reportTitle === "LABORATORY REPORT");
assert("default table showMethodColumn is true", defaults.table.showMethodColumn === true);
assert("default table showDepartmentHeaders is true", defaults.table.showDepartmentHeaders === true);
assert("default table highlightAbnormal is true", defaults.table.highlightAbnormal === true);
assert("default table showTestInterpretation is true", defaults.table.showTestInterpretation === true);
assert("default patient name enabled", isFieldEnabled(defaults.patient.fields, "patientName"));
assert("default nabh badge off", !isFieldEnabled(defaults.header.fields, "nabhBadge"));
assert("default qr on", isFieldEnabled(defaults.footer.fields, "qrCode"));
assert("default patient summary off", !isFieldEnabled(defaults.sections.fields, "patientSummary"));

const legacy = parseReportLayout(null);
assert("null layout uses defaults", legacy.header.fields.length === defaults.header.fields.length);
assert("legacy keeps lab name", isFieldEnabled(legacy.header.fields, "labName"));
assert("legacy has table config defaults", legacy.table.showMethodColumn === true);
assert("legacy has customFields empty array", Array.isArray(legacy.header.customFields));

const customConfig = parseReportLayout({
  header: {
    layoutMode: "split",
    reportTitle: "OFFICIAL DIAGNOSTIC REPORT",
    customFields: [
      { id: "reg_1", label: "MEC. REC. NO", value: "315516", group: "left", order: 2, enabled: true },
      { id: "reg_2", label: "Govt Reg No", value: "GRN-9988", group: "right", order: 1, enabled: true },
      { id: "bad_one", label: "", value: "", group: "center" }
    ]
  },
  patient: {
    columns: 2,
    fields: [
      { id: "patientName", enabled: false, order: 0, group: "left" },
      { id: "phone", enabled: true, order: 0, group: "right" },
      { id: "unknownField", enabled: true, order: 99 }
    ]
  },
  table: {
    showMethodColumn: false,
    showDepartmentHeaders: true,
    highlightAbnormal: true
  },
  footer: {
    fields: [{ id: "qrCode", enabled: false, order: 0, group: "left" }]
  }
});

assert("layoutMode split recognized", customConfig.header.layoutMode === "split");
assert("reportTitle parsed", customConfig.header.reportTitle === "OFFICIAL DIAGNOSTIC REPORT");
assert("customFields filter empty item", customConfig.header.customFields.length === 2);
assert("customFields sorted by order", customConfig.header.customFields[0]!.label === "Govt Reg No");
assert("table showMethodColumn is false", customConfig.table.showMethodColumn === false);
assert("partial columns=2", customConfig.patient.columns === 2);
assert("partial disables name", !isFieldEnabled(customConfig.patient.fields, "patientName"));
assert("partial ignores unknown ids", !customConfig.patient.fields.some((f) => (f.id as string) === "unknownField"));
assert("partial disables qr", !isFieldEnabled(customConfig.footer.fields, "qrCode"));
assert("partial keeps signature default", isFieldEnabled(customConfig.footer.fields, "signature"));
assert(
  "partial keeps patient summary default off",
  !isFieldEnabled(customConfig.sections.fields, "patientSummary")
);

const leftOnly = sortedEnabled(customConfig.patient.fields, "left");
assert("sortedEnabled filters group", leftOnly.every((f) => f.group === "left"));
assert("disabled name not in sortedEnabled", !leftOnly.some((f) => f.id === "patientName"));

const tenantA = parseReportLayout({
  header: { fields: [{ id: "logo", enabled: false, order: 0, group: "left" }] }
});
const tenantB = parseReportLayout({
  header: { fields: [{ id: "logo", enabled: true, order: 0, group: "left" }] }
});
assert("tenant isolation of layout toggle", isFieldEnabled(tenantA.header.fields, "logo") !== isFieldEnabled(tenantB.header.fields, "logo"));

const movedFields = moveFieldOrder(defaults.header.fields, "labName", "up");
const labIdx = movedFields.findIndex((f) => f.id === "labName");
const prevIdx = movedFields.findIndex((f) => f.id === "reportTitle");
assert("moveFieldOrder up swapped positions", labIdx < prevIdx);
assert("moveFieldOrder produces unique sequential orders", new Set(movedFields.map((f) => f.order)).size === movedFields.length);

console.log("reportLayout.types: all checks passed");
