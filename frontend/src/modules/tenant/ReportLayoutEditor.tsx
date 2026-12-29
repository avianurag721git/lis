import React, { useState } from "react";
import type {
  CustomHeaderField,
  HeaderLayoutMode,
  ReportFooterFieldId,
  ReportHeaderFieldId,
  ReportLayoutConfig,
  ReportLayoutField,
  ReportPatientFieldId,
  ReportSectionFieldId
} from "./reportLayout.types";
import {
  REPORT_FOOTER_FIELD_LABELS,
  REPORT_HEADER_FIELD_LABELS,
  REPORT_PATIENT_FIELD_LABELS,
  REPORT_SECTION_FIELD_LABELS,
  defaultReportLayout,
  moveFieldOrder
} from "./reportLayout.types";
import { Plus, Trash2, LayoutTemplate, Columns, AlignCenter, Table, User, FileCheck, Layers } from "lucide-react";

type Props = {
  value: ReportLayoutConfig;
  onChange: (next: ReportLayoutConfig) => void;
};

type FieldRowProps<T extends string> = {
  field: ReportLayoutField<T>;
  label: string;
  groupOptions?: Array<{ value: string; label: string }>;
  onToggle: () => void;
  onOrder: (dir: "up" | "down") => void;
  onGroup?: (group: string) => void;
  onAlign?: (align: "left" | "center" | "right") => void;
};

const FieldRow = <T extends string>({
  field,
  label,
  groupOptions,
  onToggle,
  onOrder,
  onGroup,
  onAlign
}: FieldRowProps<T>): JSX.Element => (
  <div className="flex flex-wrap items-center justify-between gap-2 py-2 px-3 rounded-lg border border-border bg-surface hover:bg-canvas-subtle/60 dark:border-slate-700/50 dark:bg-slate-800/40 dark:hover:bg-slate-800/70 transition text-xs">
    <label className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-[140px] select-none">
      <input
        type="checkbox"
        checked={field.enabled}
        onChange={onToggle}
        className="rounded border-border text-sky-600 focus:ring-sky-500/20 bg-surface dark:border-slate-600 dark:text-sky-500 dark:bg-slate-900 w-4 h-4"
      />
      <span className={`truncate ${field.enabled ? "text-foreground font-medium" : "text-foreground-muted line-through"}`}>
        {label}
      </span>
    </label>

    <div className="flex flex-wrap items-center gap-2 shrink-0">
      {groupOptions && (
        <select
          aria-label={`${label} group`}
          value={field.group ?? groupOptions[0]?.value ?? ""}
          onChange={(e) => onGroup?.(e.target.value)}
          disabled={!field.enabled}
          className="bg-surface border border-border text-foreground dark:bg-slate-900 dark:border-slate-700 dark:text-slate-300 rounded px-2 py-1 text-[11px] disabled:opacity-40"
        >
          {groupOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}

      {onAlign && (
        <select
          aria-label={`${label} alignment`}
          value={field.align ?? "center"}
          onChange={(e) => onAlign(e.target.value as "left" | "center" | "right")}
          disabled={!field.enabled}
          className="bg-surface border border-border text-foreground dark:bg-slate-900 dark:border-slate-700 dark:text-slate-300 rounded px-2 py-1 text-[11px] disabled:opacity-40"
        >
          <option value="left">Left</option>
          <option value="center">Center</option>
          <option value="right">Right</option>
        </select>
      )}

      <div className="flex items-center gap-1">
        <button
          type="button"
          className="px-1.5 py-0.5 rounded border border-border bg-canvas-subtle hover:bg-slate-200 text-foreground dark:border-transparent dark:bg-slate-700/60 dark:hover:bg-slate-700 dark:text-slate-300 disabled:opacity-30"
          onClick={() => onOrder("up")}
          aria-label={`Move ${label} up`}
        >
          ↑
        </button>
        <button
          type="button"
          className="px-1.5 py-0.5 rounded border border-border bg-canvas-subtle hover:bg-slate-200 text-foreground dark:border-transparent dark:bg-slate-700/60 dark:hover:bg-slate-700 dark:text-slate-300 disabled:opacity-30"
          onClick={() => onOrder("down")}
          aria-label={`Move ${label} down`}
        >
          ↓
        </button>
      </div>
    </div>
  </div>
);

export const ReportLayoutEditor = ({ value, onChange }: Props): JSX.Element => {
  const layout = value ?? defaultReportLayout();
  const [activeTab, setActiveTab] = useState<"header" | "custom" | "table" | "patient" | "footer">("header");

  const [newCustomLabel, setNewCustomLabel] = useState("");
  const [newCustomVal, setNewCustomVal] = useState("");
  const [newCustomZone, setNewCustomZone] = useState<"left" | "center" | "right">("left");

  const patchHeader = (patch: Partial<ReportLayoutConfig["header"]>): void => {
    onChange({
      ...layout,
      header: {
        ...layout.header,
        ...patch
      }
    });
  };

  const patchTable = (patch: Partial<ReportLayoutConfig["table"]>): void => {
    onChange({
      ...layout,
      table: {
        ...layout.table,
        ...patch
      }
    });
  };

  const patchHeaderField = (
    id: ReportHeaderFieldId,
    patch: Partial<Pick<ReportLayoutField<ReportHeaderFieldId>, "enabled" | "align" | "group" | "order">>
  ): void => {
    onChange({
      ...layout,
      header: {
        ...layout.header,
        fields: layout.header.fields.map((f) => (f.id === id ? { ...f, ...patch } : f))
      }
    });
  };

  const patchPatientField = (
    id: ReportPatientFieldId,
    patch: Partial<Pick<ReportLayoutField<ReportPatientFieldId>, "enabled" | "align" | "group" | "order">>
  ): void => {
    onChange({
      ...layout,
      patient: {
        ...layout.patient,
        fields: layout.patient.fields.map((f) => (f.id === id ? { ...f, ...patch } : f))
      }
    });
  };

  const patchFooterField = (
    id: ReportFooterFieldId,
    patch: Partial<Pick<ReportLayoutField<ReportFooterFieldId>, "enabled" | "align" | "group" | "order">>
  ): void => {
    onChange({
      ...layout,
      footer: {
        ...layout.footer,
        fields: layout.footer.fields.map((f) => (f.id === id ? { ...f, ...patch } : f))
      }
    });
  };

  const patchSectionField = (
    id: ReportSectionFieldId,
    patch: Partial<Pick<ReportLayoutField<ReportSectionFieldId>, "enabled" | "order">>
  ): void => {
    onChange({
      ...layout,
      sections: {
        ...layout.sections,
        fields: (layout.sections?.fields ?? []).map((f) => (f.id === id ? { ...f, ...patch } : f))
      }
    });
  };

  const addCustomField = (): void => {
    if (!newCustomLabel.trim() && !newCustomVal.trim()) return;
    const newField: CustomHeaderField = {
      id: `custom_${Date.now()}`,
      label: newCustomLabel.trim(),
      value: newCustomVal.trim(),
      group: newCustomZone,
      enabled: true,
      order: layout.header.customFields.length
    };
    patchHeader({
      customFields: [...layout.header.customFields, newField]
    });
    setNewCustomLabel("");
    setNewCustomVal("");
  };

  const removeCustomField = (id: string): void => {
    patchHeader({
      customFields: layout.header.customFields.filter((f) => f.id !== id)
    });
  };

  const toggleCustomField = (id: string): void => {
    patchHeader({
      customFields: layout.header.customFields.map((f) => (f.id === id ? { ...f, enabled: !f.enabled } : f))
    });
  };

  const presets: Array<{ id: HeaderLayoutMode; label: string; desc: string; icon: any }> = [
    {
      id: "modern",
      label: "Modern Branded",
      desc: "Full-width branded letterhead with primary logo, hospital tagline, and right contact bar (Ref: Drlogy).",
      icon: LayoutTemplate
    },
    {
      id: "split",
      label: "Two-Column Split",
      desc: "Symmetrical corporate split: facility details on left, patient highlights & bold report title on right (Ref: Workplace General).",
      icon: Columns
    },
    {
      id: "classic",
      label: "Classic Centered",
      desc: "Symmetrical central title flanked by primary & secondary hospital logos with horizontal dividing rule.",
      icon: AlignCenter
    }
  ];

  return (
    <div className="min-w-0 space-y-6">
      {/* 1. Header Layout Preset Selector */}
      <div className="space-y-3">
        <label className="text-xs font-bold uppercase tracking-wider text-foreground-muted block">
          Header Layout Mode &amp; Presets
        </label>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {presets.map((p) => {
            const isSelected = (layout.header.layoutMode || "modern") === p.id;
            const Icon = p.icon;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => patchHeader({ layoutMode: p.id })}
                className={`p-3.5 rounded-xl border text-left transition relative flex flex-col justify-between ${
                  isSelected
                    ? "bg-sky-50 border-sky-500 shadow-sm ring-1 ring-sky-500 dark:bg-sky-950/40 dark:shadow-lg dark:shadow-sky-500/10"
                    : "bg-surface border-border hover:bg-canvas-subtle/60 hover:border-slate-400 dark:bg-slate-800/40 dark:border-slate-700/60 dark:hover:bg-slate-800 dark:hover:border-slate-600"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-bold text-sm text-foreground flex items-center gap-2">
                      <Icon className={`w-4 h-4 shrink-0 ${isSelected ? "text-sky-600 dark:text-sky-400" : "text-foreground-muted"}`} />
                      {p.label}
                    </span>
                    {isSelected && (
                      <span className="w-2 h-2 shrink-0 rounded-full bg-sky-500 dark:bg-sky-400 ring-4 ring-sky-400/20" />
                    )}
                  </div>
                  <p className="text-[11px] text-foreground-muted leading-relaxed">{p.desc}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Report Title & Subtitle Options */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl border border-border bg-canvas-subtle/50 dark:border-slate-700/60 dark:bg-slate-800/30">
        <div className="min-w-0">
          <label className="text-xs font-medium text-foreground block mb-1">
            Report Document Title
          </label>
          <input
            type="text"
            value={layout.header.reportTitle || ""}
            placeholder="e.g. LABORATORY REPORT / DIAGNOSTIC REPORT"
            onChange={(e) => patchHeader({ reportTitle: e.target.value })}
            className="w-full bg-surface border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:border-sky-500 focus:outline-none dark:bg-slate-900 dark:border-slate-700 dark:text-slate-100"
          />
          <span className="text-[10px] text-foreground-muted mt-0.5 block">
            Renders prominently in the header (split mode) or center (classic mode).
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 min-w-0">
          <div className="min-w-0">
            <label className="text-xs font-medium text-foreground block mb-1 truncate">
              Title Alignment
            </label>
            <select
              value={layout.header.titleAlign}
              onChange={(e) => patchHeader({ titleAlign: e.target.value as "left" | "center" | "right" })}
              className="w-full bg-surface border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground dark:bg-slate-900 dark:border-slate-700 dark:text-slate-200"
            >
              <option value="left">Left</option>
              <option value="center">Center</option>
              <option value="right">Right</option>
            </select>
          </div>
          <div className="min-w-0">
            <label className="text-xs font-medium text-foreground block mb-1 truncate">
              Contact Line Align
            </label>
            <select
              value={layout.header.contactAlign}
              onChange={(e) => patchHeader({ contactAlign: e.target.value as "left" | "center" | "right" })}
              className="w-full bg-surface border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground dark:bg-slate-900 dark:border-slate-700 dark:text-slate-200"
            >
              <option value="left">Left</option>
              <option value="center">Center</option>
              <option value="right">Right</option>
            </select>
          </div>
        </div>
      </div>

      {/* Editor Sub-Tabs Navigation */}
      <div className="flex flex-wrap border-b border-border dark:border-slate-700 gap-1 pb-1 text-xs font-medium">
        <button
          type="button"
          onClick={() => setActiveTab("header")}
          className={`flex items-center gap-1.5 px-3 py-2 rounded-t-lg transition whitespace-nowrap ${
            activeTab === "header"
              ? "bg-sky-50 text-sky-700 border-b-2 border-sky-600 dark:bg-slate-800 dark:text-sky-400 dark:border-sky-400"
              : "text-foreground-muted hover:text-foreground hover:bg-canvas-subtle/60 dark:text-slate-400 dark:hover:text-slate-200"
          }`}
        >
          <LayoutTemplate className="w-3.5 h-3.5" /> Core Header Fields
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("custom")}
          className={`flex items-center gap-1.5 px-3 py-2 rounded-t-lg transition whitespace-nowrap ${
            activeTab === "custom"
              ? "bg-sky-50 text-sky-700 border-b-2 border-sky-600 dark:bg-slate-800 dark:text-sky-400 dark:border-sky-400"
              : "text-foreground-muted hover:text-foreground hover:bg-canvas-subtle/60 dark:text-slate-400 dark:hover:text-slate-200"
          }`}
        >
          <Plus className="w-3.5 h-3.5" /> Dynamic Custom Fields ({layout.header.customFields.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("table")}
          className={`flex items-center gap-1.5 px-3 py-2 rounded-t-lg transition whitespace-nowrap ${
            activeTab === "table"
              ? "bg-sky-50 text-sky-700 border-b-2 border-sky-600 dark:bg-slate-800 dark:text-sky-400 dark:border-sky-400"
              : "text-foreground-muted hover:text-foreground hover:bg-canvas-subtle/60 dark:text-slate-400 dark:hover:text-slate-200"
          }`}
        >
          <Table className="w-3.5 h-3.5" /> Results Table &amp; Body
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("patient")}
          className={`flex items-center gap-1.5 px-3 py-2 rounded-t-lg transition whitespace-nowrap ${
            activeTab === "patient"
              ? "bg-sky-50 text-sky-700 border-b-2 border-sky-600 dark:bg-slate-800 dark:text-sky-400 dark:border-sky-400"
              : "text-foreground-muted hover:text-foreground hover:bg-canvas-subtle/60 dark:text-slate-400 dark:hover:text-slate-200"
          }`}
        >
          <User className="w-3.5 h-3.5" /> Demographics Box
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("footer")}
          className={`flex items-center gap-1.5 px-3 py-2 rounded-t-lg transition whitespace-nowrap ${
            activeTab === "footer"
              ? "bg-sky-50 text-sky-700 border-b-2 border-sky-600 dark:bg-slate-800 dark:text-sky-400 dark:border-sky-400"
              : "text-foreground-muted hover:text-foreground hover:bg-canvas-subtle/60 dark:text-slate-400 dark:hover:text-slate-200"
          }`}
        >
          <FileCheck className="w-3.5 h-3.5" /> Signatures &amp; Footer
        </button>
      </div>

      {/* TAB 1: Core Header Fields */}
      {activeTab === "header" && (
        <div className="space-y-3">
          <p className="text-xs text-foreground-muted">
            Toggle visibility, reorder (↑/↓), and set alignment for standard facility header properties.
          </p>
          <div className="space-y-1.5">
            {layout.header.fields
              .slice()
              .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
              .map((field) => {
                const rowProps: FieldRowProps<ReportHeaderFieldId> = {
                  field,
                  label: REPORT_HEADER_FIELD_LABELS[field.id],
                  groupOptions: [
                    { value: "left", label: "Left Zone" },
                    { value: "center", label: "Center Zone" },
                    { value: "right", label: "Right Zone" }
                  ],
                  onToggle: () => patchHeaderField(field.id, { enabled: !field.enabled }),
                  onGroup: (group) => patchHeaderField(field.id, { group }),
                  onOrder: (dir) =>
                    onChange({
                      ...layout,
                      header: { ...layout.header, fields: moveFieldOrder(layout.header.fields, field.id, dir) }
                    })
                };
                if (field.group === "center") {
                  rowProps.onAlign = (align) => patchHeaderField(field.id, { align });
                }
                return <FieldRow key={field.id} {...rowProps} />;
              })}
          </div>
        </div>
      )}

      {/* TAB 2: Dynamic Custom Fields Builder */}
      {activeTab === "custom" && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl border border-sky-500/30 bg-sky-50/70 dark:bg-sky-950/20 space-y-3">
            <h4 className="text-xs font-bold text-sky-700 dark:text-sky-300 flex items-center gap-2">
              <Plus className="w-4 h-4" /> Add Dynamic Header Text Property
            </h4>
            <p className="text-[11px] text-foreground-muted">
              Add arbitrary key-value labels to appear on your pathology report header (e.g. &quot;MEC. REC. NO&quot;,
              &quot;Govt Reg No&quot;, &quot;Affiliated To&quot;, &quot;CIN&quot;, &quot;Emergency Helpline&quot;).
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="min-w-0">
                <label className="text-[11px] text-foreground-muted block mb-1">Field Label</label>
                <input
                  type="text"
                  placeholder="e.g. MEC. REC. NO"
                  value={newCustomLabel}
                  onChange={(e) => setNewCustomLabel(e.target.value)}
                  className="w-full min-w-0 bg-surface border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground dark:bg-slate-900 dark:border-slate-700 dark:text-slate-100"
                />
              </div>

              <div className="min-w-0">
                <label className="text-[11px] text-foreground-muted block mb-1">Field Value</label>
                <input
                  type="text"
                  placeholder="e.g. 315516"
                  value={newCustomVal}
                  onChange={(e) => setNewCustomVal(e.target.value)}
                  className="w-full min-w-0 bg-surface border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground dark:bg-slate-900 dark:border-slate-700 dark:text-slate-100"
                />
              </div>

              <div className="sm:col-span-2 min-w-0">
                <label className="text-[11px] text-foreground-muted block mb-1">Placement Zone</label>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={newCustomZone}
                    onChange={(e) => setNewCustomZone(e.target.value as "left" | "center" | "right")}
                    className="flex-1 min-w-[140px] bg-surface border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground dark:bg-slate-900 dark:border-slate-700 dark:text-slate-200"
                  >
                    <option value="left">Left Header</option>
                    <option value="center">Center Header</option>
                    <option value="right">Right Header</option>
                  </select>
                  <button
                    type="button"
                    onClick={addCustomField}
                    disabled={!newCustomLabel.trim() && !newCustomVal.trim()}
                    className="shrink-0 px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs disabled:opacity-40 transition dark:bg-sky-500 dark:hover:bg-sky-400 dark:text-slate-950"
                  >
                    Add
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* List of custom fields */}
          <div className="space-y-2">
            {layout.header.customFields.length === 0 ? (
              <div className="text-center py-6 text-foreground-muted text-xs border border-dashed border-border dark:border-slate-800 rounded-xl">
                No custom header properties added yet. Add key-values above to customize your letterhead.
              </div>
            ) : (
              layout.header.customFields.map((cf) => (
                <div
                  key={cf.id}
                  className="flex items-center justify-between gap-3 p-2.5 rounded-lg border border-border bg-surface text-xs dark:border-slate-700/60 dark:bg-slate-800/40"
                >
                  <div className="flex items-center gap-2.5 flex-1 min-w-0">
                    <input
                      type="checkbox"
                      checked={cf.enabled}
                      onChange={() => toggleCustomField(cf.id)}
                      className="rounded border-border text-sky-600 bg-surface dark:border-slate-600 dark:text-sky-500 dark:bg-slate-900 w-4 h-4"
                    />
                    <div className="truncate">
                      <span className="font-bold text-foreground">{cf.label}:</span>{" "}
                      <span className="text-foreground-muted">{cf.value}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-canvas-subtle text-foreground dark:bg-slate-700/60 dark:text-slate-300 uppercase">
                      {cf.group}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeCustomField(cf.id)}
                      className="p-1 rounded text-foreground-muted hover:text-rose-600 hover:bg-rose-500/10 dark:text-slate-400 dark:hover:text-rose-400 transition"
                      title="Remove field"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Results Table & Body Options */}
      {activeTab === "table" && (
        <div className="space-y-4">
          <p className="text-xs text-foreground-muted">
            Configure the 5-column clinical results grid, analytical methodology column, and department category banners.
          </p>

          <div className="space-y-3">
            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-border bg-surface hover:bg-canvas-subtle/60 dark:border-slate-700/60 dark:bg-slate-800/40 dark:hover:bg-slate-800/70 cursor-pointer transition">
              <input
                type="checkbox"
                checked={layout.table.showMethodColumn}
                onChange={(e) => patchTable({ showMethodColumn: e.target.checked })}
                className="mt-0.5 rounded border-border text-sky-600 bg-surface dark:border-slate-600 dark:text-sky-500 dark:bg-slate-900 w-4 h-4"
              />
              <div className="space-y-0.5">
                <span className="font-bold text-xs text-foreground block">
                  Show Analytical Method under parameter name
                </span>
                <span className="text-[11px] text-foreground-muted block">
                  Prints the analytical method (e.g. GOD-POD, ISE Direct, Flow Cytometry) in smaller text right below each parameter name, as on standard sample reports.
                </span>
              </div>
            </label>

            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-border bg-surface hover:bg-canvas-subtle/60 dark:border-slate-700/60 dark:bg-slate-800/40 dark:hover:bg-slate-800/70 cursor-pointer transition">
              <input
                type="checkbox"
                checked={layout.table.showDepartmentHeaders}
                onChange={(e) => patchTable({ showDepartmentHeaders: e.target.checked })}
                className="mt-0.5 rounded border-border text-sky-600 bg-surface dark:border-slate-600 dark:text-sky-500 dark:bg-slate-900 w-4 h-4"
              />
              <div className="space-y-0.5">
                <span className="font-bold text-xs text-foreground block">
                  Show Department Category Header Banners (showDepartmentHeaders)
                </span>
                <span className="text-[11px] text-foreground-muted block">
                  Groups and banners test results prominently under department headings (e.g. BIOCHEMISTRY, HAEMATOLOGY, CLINICAL PATHOLOGY).
                </span>
              </div>
            </label>

            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-border bg-surface hover:bg-canvas-subtle/60 dark:border-slate-700/60 dark:bg-slate-800/40 dark:hover:bg-slate-800/70 cursor-pointer transition">
              <input
                type="checkbox"
                checked={layout.table.showTestInterpretation !== false}
                onChange={(e) => patchTable({ showTestInterpretation: e.target.checked })}
                className="mt-0.5 rounded border-border text-sky-600 bg-surface dark:border-slate-600 dark:text-sky-500 dark:bg-slate-900 w-4 h-4"
              />
              <div className="space-y-0.5">
                <span className="font-bold text-xs text-foreground block">
                  Print test interpretation after each panel
                </span>
                <span className="text-[11px] text-foreground-muted block">
                  Uses the interpretation saved on the test in Catalog / Test Studio, matching CBC, LFT, KFT and serology reports.
                </span>
              </div>
            </label>

            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-border bg-surface hover:bg-canvas-subtle/60 dark:border-slate-700/60 dark:bg-slate-800/40 dark:hover:bg-slate-800/70 cursor-pointer transition">
              <input
                type="checkbox"
                checked={layout.table.highlightAbnormal}
                onChange={(e) => patchTable({ highlightAbnormal: e.target.checked })}
                className="mt-0.5 rounded border-border text-sky-600 bg-surface dark:border-slate-600 dark:text-sky-500 dark:bg-slate-900 w-4 h-4"
              />
              <div className="space-y-0.5">
                <span className="font-bold text-xs text-foreground block">
                  Highlight Abnormal Results (H / L Flags)
                </span>
                <span className="text-[11px] text-foreground-muted block">
                  Bolds abnormal parameters and highlights High / Low indicator badges in red (#b91c1c).
                </span>
              </div>
            </label>
          </div>
        </div>
      )}

      {/* TAB 4: Patient Demographics Box */}
      {activeTab === "patient" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between p-3 rounded-xl border border-border bg-surface dark:border-slate-700/60 dark:bg-slate-800/40">
            <div>
              <span className="font-bold text-xs text-foreground block">Demographic Grid Layout</span>
              <span className="text-[11px] text-foreground-muted">Choose 2 or 3 responsive columns for patient info.</span>
            </div>
            <select
              value={layout.patient.columns}
              onChange={(e) =>
                onChange({
                  ...layout,
                  patient: { ...layout.patient, columns: Number(e.target.value) === 2 ? 2 : 3 }
                })
              }
              className="bg-surface border border-border rounded-lg px-3 py-1.5 text-xs text-foreground dark:bg-slate-900 dark:border-slate-700 dark:text-slate-200"
            >
              <option value={3}>3 Columns (Standard)</option>
              <option value={2}>2 Columns (Wide Split)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            {layout.patient.fields
              .slice()
              .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
              .map((field) => (
                <FieldRow
                  key={field.id}
                  field={field}
                  label={REPORT_PATIENT_FIELD_LABELS[field.id]}
                  groupOptions={[
                    { value: "left", label: "Left col" },
                    { value: "middle", label: "Middle col" },
                    { value: "right", label: "Right col" }
                  ]}
                  onToggle={() => patchPatientField(field.id, { enabled: !field.enabled })}
                  onGroup={(group) => patchPatientField(field.id, { group })}
                  onOrder={(dir) =>
                    onChange({
                      ...layout,
                      patient: { ...layout.patient, fields: moveFieldOrder(layout.patient.fields, field.id, dir) }
                    })
                  }
                />
              ))}
          </div>
        </div>
      )}

      {/* TAB 5: Signatures & Footer */}
      {activeTab === "footer" && (
        <div className="space-y-3">
          <p className="text-xs text-foreground-muted">
            Configure multi-signatory blocks, digital signature placement, QR verification code, and bottom disclaimer chrome.
          </p>
          <div className="space-y-1.5">
            {layout.footer.fields
              .slice()
              .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
              .map((field) => (
                <FieldRow
                  key={field.id}
                  field={field}
                  label={REPORT_FOOTER_FIELD_LABELS[field.id]}
                  groupOptions={[
                    { value: "banner", label: "Banner" },
                    { value: "left", label: "Left block" },
                    { value: "right", label: "Right block" },
                    { value: "chrome", label: "Page chrome" }
                  ]}
                  onToggle={() => patchFooterField(field.id, { enabled: !field.enabled })}
                  onGroup={(group) => patchFooterField(field.id, { group })}
                  onOrder={(dir) =>
                    onChange({
                      ...layout,
                      footer: { ...layout.footer, fields: moveFieldOrder(layout.footer.fields, field.id, dir) }
                    })
                  }
                />
              ))}
          </div>

          <div className="pt-3 border-t border-border dark:border-slate-700/60">
            <h5 className="text-xs font-bold text-foreground mb-2">Optional AI Section</h5>
            {(layout.sections?.fields ?? [])
              .slice()
              .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
              .map((field) => (
                <FieldRow
                  key={field.id}
                  field={field}
                  label={REPORT_SECTION_FIELD_LABELS[field.id]}
                  onToggle={() => patchSectionField(field.id, { enabled: !field.enabled })}
                  onOrder={(dir) =>
                    onChange({
                      ...layout,
                      sections: {
                        ...layout.sections,
                        fields: moveFieldOrder(layout.sections?.fields ?? [], field.id, dir)
                      }
                    })
                  }
                />
              ))}
          </div>
        </div>
      )}

      <div className="flex justify-end pt-2">
        <button
          type="button"
          className="text-xs text-foreground-muted hover:text-foreground underline"
          onClick={() => onChange(defaultReportLayout())}
        >
          Reset report layout to system defaults
        </button>
      </div>
    </div>
  );
};
