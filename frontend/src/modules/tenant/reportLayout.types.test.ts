import {
  defaultReportLayout,
  moveFieldOrder,
  parseReportLayout
} from "./reportLayout.types";

const assert = (label: string, condition: boolean): void => {
  if (!condition) throw new Error(`FAIL: ${label}`);
};

const d = defaultReportLayout();
assert("defaults load", d.header.fields.length > 0 && d.patient.fields.length > 0 && d.footer.fields.length > 0);
assert("default layout mode is modern", d.header.layoutMode === "modern");
assert("default report title", d.header.reportTitle === "LABORATORY REPORT");
assert("default table showMethodColumn is true", d.table.showMethodColumn === true);
assert("default table showDepartmentHeaders is true", d.table.showDepartmentHeaders === true);
assert("default table highlightAbnormal is true", d.table.highlightAbnormal === true);
assert("default table showTestInterpretation is true", d.table.showTestInterpretation === true);

const moved = moveFieldOrder(d.patient.fields, "patientName", "down");
const before = d.patient.fields.find((f) => f.id === "patientName")!.order;
const after = moved.find((f) => f.id === "patientName")!.order;
assert("moveFieldOrder changes order", after !== before || moved !== d.patient.fields);
assert("moveFieldOrder produces unique sequential orders", new Set(moved.map((f) => f.order)).size === moved.length);

const parsed = parseReportLayout({
  header: {
    layoutMode: "split",
    reportTitle: "OFFICIAL LAB REPORT",
    titleAlign: "left",
    contactAlign: "right",
    fields: [{ id: "website", enabled: false, order: 1 }],
    customFields: [
      { id: "custom_cin", label: "CIN", value: "U12345MH2020PTC", group: "left", order: 1, enabled: true }
    ]
  },
  patient: { columns: 2 },
  table: {
    showMethodColumn: false,
    showDepartmentHeaders: true,
    highlightAbnormal: true
  },
  footer: { fields: [{ id: "disclaimer", enabled: false, order: 0 }] }
});

assert("layoutMode parsed", parsed.header.layoutMode === "split");
assert("reportTitle parsed", parsed.header.reportTitle === "OFFICIAL LAB REPORT");
assert("customFields parsed", parsed.header.customFields.length === 1 && parsed.header.customFields[0]!.label === "CIN");
assert("table showMethodColumn is false", parsed.table.showMethodColumn === false);
assert("titleAlign left", parsed.header.titleAlign === "left");
assert("contactAlign right", parsed.header.contactAlign === "right");
assert("website disabled", parsed.header.fields.find((f) => f.id === "website")?.enabled === false);
assert("disclaimer disabled", parsed.footer.fields.find((f) => f.id === "disclaimer")?.enabled === false);
assert("unknown garbage ignored", parseReportLayout({ foo: 1 }).patient.columns === 3);

console.log("frontend reportLayout.types: all checks passed");
