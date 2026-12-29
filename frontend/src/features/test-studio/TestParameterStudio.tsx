import { FormEvent, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Beaker, Calculator, Plus, Save, Trash2, Wand2 } from "lucide-react";
import {
  catalogApi,
  Department,
  Gender,
  ParameterInputType,
  RangeRule,
  TestParameterStudio as StudioParameter,
} from "../../modules/catalog/catalog.service";

type DraftRule = Omit<RangeRule, "id">;

const emptyRule = (): DraftRule => ({
  gender: "ALL",
  ageMin: null,
  ageMax: null,
  normalMin: null,
  normalMax: null
});

const inputTypeOptions: Array<{ value: ParameterInputType; label: string }> = [
  { value: "NUMERIC", label: "Numeric" },
  { value: "DROPDOWN", label: "Dropdown" },
  { value: "TEXT", label: "Text" },
  { value: "FORMULA", label: "Formula (calculated)" }
];

/** Common methods / techniques offered as suggestions; any free text is still accepted. */
const METHODOLOGY_SUGGESTIONS = [
  "Photometry (SLS-Hb)",
  "Electrical impedance",
  "Flow cytometry",
  "Microscopy (peripheral smear)",
  "Microscopy (centrifuged urine deposit)",
  "Microhematocrit (centrifugation)",
  "Westergren",
  "Calculated",
  "GOD-POD",
  "Hexokinase",
  "HPLC",
  "Immunoturbidimetry",
  "Jaffe kinetic",
  "Enzymatic",
  "Urease-GLDH (kinetic)",
  "Uricase-POD",
  "ISE (indirect)",
  "ISE (direct)",
  "Diazo (DPD)",
  "IFCC (without P5P)",
  "IFCC (AMP buffer)",
  "Biuret",
  "Bromocresol green (BCG)",
  "CHOD-PAP",
  "GPO-PAP",
  "Direct enzymatic",
  "CLIA",
  "ECLIA",
  "ELISA",
  "Dipstick (reflectance photometry)",
  "Agglutination (slide)",
  "Agglutination (tube)",
  "Culture & sensitivity",
  "RT-PCR"
];

const aliasFromName = (name: string): string =>
  name
    .replace(/[()]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_");

export const TestParameterStudio = (): JSX.Element => {
  const qc = useQueryClient();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [departmentId, setDepartmentId] = useState("");
  const [testId, setTestId] = useState("");
  const [selectedParamId, setSelectedParamId] = useState<string>("");
  const [msg, setMsg] = useState("");

  const [draft, setDraft] = useState({
    name: "",
    unit: "",
    inputType: "NUMERIC" as ParameterInputType,
    formula: "",
    formulaAlias: "",
    dropdownOptions: "",
    criticalLow: "",
    criticalHigh: "",
    methodology: "",
    analyzerCode: "",
    referenceText: ""
  });
  const [interpretation, setInterpretation] = useState("");
  const [rules, setRules] = useState<DraftRule[]>([emptyRule()]);
  const [applyToAllTests, setApplyToAllTests] = useState(false);
  const [formulaPreviewValues, setFormulaPreviewValues] = useState("");
  const [formulaPreviewResult, setFormulaPreviewResult] = useState<string>("");

  const [searchParams] = useSearchParams();
  const linkedDepartmentId = searchParams.get("departmentId") ?? "";
  const linkedTestId = searchParams.get("testId") ?? "";

  useEffect(() => {
    void catalogApi.listDepartments().then((deps) => {
      setDepartments(deps);
      const linked = deps.find((d) => d.id === linkedDepartmentId);
      setDepartmentId(linked?.id ?? deps[0]?.id ?? "");
    });
  }, [linkedDepartmentId]);

  const { data: tests = [] } = useQuery({
    queryKey: ["studio-tests", departmentId],
    queryFn: () => catalogApi.listTests(departmentId),
    enabled: Boolean(departmentId)
  });

  useEffect(() => {
    const linked = tests.find((t) => t.id === linkedTestId);
    setTestId(linked?.id ?? tests[0]?.id ?? "");
  }, [tests, linkedTestId]);

  const { data: studio, isLoading } = useQuery({
    queryKey: ["test-studio", testId],
    queryFn: () => catalogApi.getTestStudio(testId),
    enabled: Boolean(testId)
  });

  const selectedParam: StudioParameter | undefined = useMemo(
    () => studio?.parameters.find((p) => p.id === selectedParamId),
    [studio, selectedParamId]
  );

  useEffect(() => {
    setInterpretation(studio?.test.interpretation ?? "");
  }, [studio?.test.id, studio?.test.interpretation]);

  const sharedWithTests = selectedParam?.sharedWithTests ?? [];

  useEffect(() => {
    if (!selectedParam) return;
    setApplyToAllTests(false);
    const mins = selectedParam.ranges.map((r) => r.normalMin).filter((v): v is number => v != null);
    const maxes = selectedParam.ranges.map((r) => r.normalMax).filter((v): v is number => v != null);
    const fallbackLow = mins.length > 0 ? Math.min(...mins) : null;
    const fallbackHigh = maxes.length > 0 ? Math.max(...maxes) : null;
    const critLow = selectedParam.criticalLow ?? fallbackLow;
    const critHigh = selectedParam.criticalHigh ?? fallbackHigh;
    setDraft({
      name: selectedParam.name,
      unit: selectedParam.unit ?? "",
      inputType: selectedParam.inputType ?? "NUMERIC",
      formula: selectedParam.formula ?? "",
      formulaAlias: selectedParam.formulaAlias ?? aliasFromName(selectedParam.name),
      dropdownOptions: (selectedParam.dropdownOptions ?? []).join(", "),
      criticalLow: critLow != null ? String(critLow) : "",
      criticalHigh: critHigh != null ? String(critHigh) : "",
      methodology: selectedParam.methodology ?? "",
      analyzerCode: selectedParam.analyzerCode ?? "",
      referenceText: selectedParam.referenceText ?? ""
    });
    setRules(
      selectedParam.ranges.length
        ? selectedParam.ranges.map(({ gender, ageMin, ageMax, normalMin, normalMax }) => ({
            gender,
            ageMin,
            ageMax,
            normalMin,
            normalMax
          }))
        : [emptyRule()]
    );
  }, [selectedParam]);

  const derivedLow = useMemo(() => {
    const mins = rules.map((r) => r.normalMin).filter((v): v is number => v != null && Number.isFinite(v));
    return mins.length > 0 ? Math.min(...mins) : null;
  }, [rules]);

  const derivedHigh = useMemo(() => {
    const maxes = rules.map((r) => r.normalMax).filter((v): v is number => v != null && Number.isFinite(v));
    return maxes.length > 0 ? Math.max(...maxes) : null;
  }, [rules]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!selectedParamId) throw new Error("Select a parameter");
      return catalogApi.saveParameterStudio(selectedParamId, {
        parameter: {
          name: draft.name.trim(),
          unit: draft.unit.trim() || null,
          inputType: draft.inputType,
          formula: draft.inputType === "FORMULA" ? draft.formula.trim() || null : null,
          // H2: Always keep formulaAlias for every parameter so dependent formulas do not break
          formulaAlias: draft.formulaAlias.trim() || aliasFromName(draft.name),
          dropdownOptions:
            draft.inputType === "DROPDOWN"
              ? draft.dropdownOptions
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean)
              : [],
          criticalLow: draft.criticalLow.trim() ? Number(draft.criticalLow) : derivedLow,
          criticalHigh: draft.criticalHigh.trim() ? Number(draft.criticalHigh) : derivedHigh,
          methodology: draft.methodology.trim() || null,
          analyzerCode: draft.analyzerCode.trim() || null,
          referenceText: draft.referenceText.trim() || null
        },
        ranges: rules,
        testId,
        applyToAllTests: sharedWithTests.length > 0 && applyToAllTests
      });
    },
    onSuccess: async (param) => {
      if (param.id !== selectedParamId) {
        setMsg("Saved for this test only — it now has its own copy of this parameter.");
        setSelectedParamId(param.id);
      } else {
        setMsg(applyToAllTests && sharedWithTests.length ? "Saved for all tests using this parameter." : "Parameter saved.");
      }
      await qc.invalidateQueries({ queryKey: ["test-studio"] });
    },
    onError: () => setMsg("Save failed.")
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!testId || !draft.name.trim()) throw new Error("Name required");
      return catalogApi.createParameterForTest(testId, {
        name: draft.name.trim(),
        unit: draft.unit.trim() || null,
        inputType: draft.inputType,
        formula: draft.inputType === "FORMULA" ? draft.formula.trim() || null : null,
        formulaAlias: draft.formulaAlias.trim() || aliasFromName(draft.name),
        dropdownOptions:
          draft.inputType === "DROPDOWN"
            ? draft.dropdownOptions
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean)
            : [],
        criticalLow: draft.criticalLow.trim() ? Number(draft.criticalLow) : derivedLow,
        criticalHigh: draft.criticalHigh.trim() ? Number(draft.criticalHigh) : derivedHigh,
        methodology: draft.methodology.trim() || null,
        analyzerCode: draft.analyzerCode.trim() || null,
        referenceText: draft.referenceText.trim() || null,
        ranges: rules
      });
    },
    onSuccess: async (param) => {
      setMsg(`Created "${param.name}".`);
      setSelectedParamId(param.id);
      await qc.invalidateQueries({ queryKey: ["test-studio", testId] });
    },
    onError: () => setMsg("Create failed.")
  });

  const previewFormula = async (): Promise<void> => {
    try {
      const values: Record<string, number> = {};
      for (const pair of formulaPreviewValues.split(",")) {
        const [k, v] = pair.split("=").map((s) => s.trim());
        if (k && v) values[k] = Number(v);
      }
      const result = await catalogApi.previewFormula(draft.formula, values);
      setFormulaPreviewResult(result == null ? "Cannot evaluate (missing inputs?)" : String(result));
    } catch {
      setFormulaPreviewResult("Preview failed");
    }
  };

  const beginNew = (): void => {
    setSelectedParamId("");
    setDraft({
      name: "",
      unit: "",
      inputType: "NUMERIC",
      formula: "",
      formulaAlias: "",
      dropdownOptions: "",
      criticalLow: "",
      criticalHigh: "",
      methodology: "",
      analyzerCode: "",
      referenceText: ""
    });
    setRules([emptyRule()]);
    setMsg("");
  };

  const onSubmit = (e: FormEvent): void => {
    e.preventDefault();
    if (selectedParamId) saveMutation.mutate();
    else createMutation.mutate();
  };

  return (
    <section className="page-shell space-y-5">
      <div className="page-head">
        <h1 className="page-title flex items-center gap-2">
          <Wand2 className="h-6 w-6 text-primary" aria-hidden />
          Test &amp; Parameter Studio
        </h1>
        <p className="page-subtitle">
          No-code builder — add parameters, formulas, dropdowns, and gender/age reference ranges to any test.
        </p>
      </div>

      {msg ? <p className="text-sm text-muted-foreground">{msg}</p> : null}

      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <aside className="card p-4 space-y-3">
          <label className="block text-xs font-medium text-muted-foreground">Department</label>
          <select
            className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
            value={departmentId}
            onChange={(e) => setDepartmentId(e.target.value)}
          >
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>

          <label className="block text-xs font-medium text-muted-foreground">Test</label>
          <select
            className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
            value={testId}
            onChange={(e) => setTestId(e.target.value)}
          >
            {tests.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>

          <div className="flex items-center justify-between pt-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Parameters</p>
            <button type="button" className="text-xs text-primary inline-flex items-center gap-1" onClick={beginNew}>
              <Plus className="h-3.5 w-3.5" aria-hidden /> New
            </button>
          </div>

          {isLoading ? <p className="text-xs text-muted-foreground">Loading…</p> : null}
          <ul className="space-y-1 max-h-72 overflow-y-auto">
            {(studio?.parameters ?? []).map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => setSelectedParamId(p.id)}
                  className={`w-full text-left rounded-md px-2 py-1.5 text-sm ${
                    selectedParamId === p.id ? "bg-primary/10 text-primary font-medium" : "hover:bg-muted/60"
                  }`}
                >
                  {p.name}
                  <span className="block text-[10px] text-muted-foreground">
                    {p.inputType ?? "NUMERIC"}
                    {p.methodology ? ` · ${p.methodology}` : ""}
                    {p.sharedWithTests?.length ? ` · shared with ${p.sharedWithTests.length} test(s)` : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <form className="card p-5 space-y-5" onSubmit={onSubmit}>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Beaker className="h-4 w-4" aria-hidden />
            {studio ? (
              <span>
                {studio.departmentName} · <strong className="text-foreground">{studio.test.name}</strong>
              </span>
            ) : null}
          </div>

          {studio ? (
            <label className="block space-y-1">
              <span className="text-xs font-medium">Report interpretation</span>
              <textarea
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                rows={3}
                maxLength={4000}
                value={interpretation}
                onChange={(e) => setInterpretation(e.target.value)}
                placeholder="Printed after this test on the report"
              />
              <button
                type="button"
                className="text-xs text-primary"
                onClick={() => {
                  void catalogApi
                    .updateTest(studio.test.id, { interpretation: interpretation.trim() || null })
                    .then(async () => {
                      setMsg("Interpretation saved.");
                      await qc.invalidateQueries({ queryKey: ["test-studio", testId] });
                    })
                    .catch(() => setMsg("Could not save interpretation."));
                }}
              >
                Save interpretation
              </button>
            </label>
          ) : null}

          {selectedParamId && sharedWithTests.length > 0 ? (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-2">
              <p>
                This parameter is also used by{" "}
                <strong>{sharedWithTests.map((t) => t.name).join(", ")}</strong>. By default your changes apply to
                this test only (it gets its own copy).
              </p>
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={applyToAllTests}
                  onChange={(e) => setApplyToAllTests(e.target.checked)}
                />
                Apply changes to all {sharedWithTests.length + 1} tests
              </label>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium">Parameter name</span>
              <input
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                value={draft.name}
                onChange={(e) => {
                  const name = e.target.value;
                  setDraft((d) => ({
                    ...d,
                    name,
                    formulaAlias: d.formulaAlias || aliasFromName(name)
                  }));
                }}
                required
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Unit</span>
              <input
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                value={draft.unit}
                onChange={(e) => setDraft((d) => ({ ...d, unit: e.target.value }))}
                placeholder="mg/dL, %, U/L…"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Input type</span>
              <select
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                value={draft.inputType}
                onChange={(e) => setDraft((d) => ({ ...d, inputType: e.target.value as ParameterInputType }))}
              >
                {inputTypeOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Analyzer code (HL7/ASTM)</span>
              <input
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                value={draft.analyzerCode}
                onChange={(e) => setDraft((d) => ({ ...d, analyzerCode: e.target.value }))}
              />
            </label>
          </div>

          {draft.inputType === "DROPDOWN" ? (
            <label className="block space-y-1">
              <span className="text-xs font-medium">Dropdown options (comma-separated)</span>
              <input
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                value={draft.dropdownOptions}
                onChange={(e) => setDraft((d) => ({ ...d, dropdownOptions: e.target.value }))}
                placeholder="Negative, Trace, 1+, 2+, 3+"
              />
            </label>
          ) : null}

          {draft.inputType === "FORMULA" ? (
            <div className="space-y-3 rounded-lg border border-border/60 p-4 bg-muted/20">
              <p className="text-xs font-semibold flex items-center gap-1">
                <Calculator className="h-4 w-4" aria-hidden /> Formula expression editor
              </p>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Expression</span>
                <textarea
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm font-mono min-h-[80px]"
                  value={draft.formula}
                  onChange={(e) => setDraft((d) => ({ ...d, formula: e.target.value }))}
                  placeholder="LDL = Total_Cholesterol - HDL - (Triglycerides / 5)"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Alias (for substitution)</span>
                <input
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm font-mono"
                  value={draft.formulaAlias}
                  onChange={(e) => setDraft((d) => ({ ...d, formulaAlias: e.target.value }))}
                />
              </label>
              <div className="flex flex-wrap gap-2 items-end">
                <label className="flex-1 min-w-[200px] space-y-1">
                  <span className="text-xs font-medium">Preview values (Alias=12, Other=5)</span>
                  <input
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm font-mono"
                    value={formulaPreviewValues}
                    onChange={(e) => setFormulaPreviewValues(e.target.value)}
                  />
                </label>
                <button type="button" className="px-3 py-2 text-sm" onClick={() => void previewFormula()}>
                  Test formula
                </button>
                {formulaPreviewResult ? (
                  <span className="text-sm font-medium text-primary">= {formulaPreviewResult}</span>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium">Critical low</span>
              <input
                type="number"
                step="any"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                placeholder={derivedLow != null ? `${derivedLow} (auto from normal min)` : "Auto from normal min"}
                value={draft.criticalLow}
                onChange={(e) => setDraft((d) => ({ ...d, criticalLow: e.target.value }))}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Critical high</span>
              <input
                type="number"
                step="any"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                placeholder={derivedHigh != null ? `${derivedHigh} (auto from normal max)` : "Auto from normal max"}
                value={draft.criticalHigh}
                onChange={(e) => setDraft((d) => ({ ...d, criticalHigh: e.target.value }))}
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium">Method / technique</span>
            <input
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              value={draft.methodology}
              onChange={(e) => setDraft((d) => ({ ...d, methodology: e.target.value }))}
              list="methodology-suggestions"
              maxLength={200}
              placeholder="e.g. Electrical impedance, Microhematocrit (centrifugation), Westergren, CLIA"
            />
            <datalist id="methodology-suggestions">
              {METHODOLOGY_SUGGESTIONS.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            <span className="block text-[11px] text-muted-foreground">
              How this lab obtains the result. Printed in the report&apos;s method column and kept with each verified
              result, so later changes do not alter issued reports.
            </span>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium">Printed reference text</span>
            <textarea
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              rows={3}
              maxLength={2000}
              value={draft.referenceText}
              onChange={(e) => setDraft((d) => ({ ...d, referenceText: e.target.value }))}
              placeholder="Optional multi-line interval, e.g. lipid risk bands or pregnancy ranges. Leave blank to print the numeric min-max."
            />
          </label>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Gender / age reference ranges
              </p>
              <button
                type="button"
                className="text-xs text-primary"
                onClick={() => setRules((r) => [...r, emptyRule()])}
              >
                + Add rule
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="data-table text-sm">
                <thead>
                  <tr>
                    <th>Gender</th>
                    <th>Age min</th>
                    <th>Age max</th>
                    <th>Normal min</th>
                    <th>Normal max</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rules.map((rule, idx) => (
                    <tr key={idx}>
                      <td>
                        <select
                          value={rule.gender}
                          onChange={(e) =>
                            setRules((rows) =>
                              rows.map((r, i) =>
                                i === idx ? { ...r, gender: e.target.value as Gender } : r
                              )
                            )
                          }
                        >
                          {(["ALL", "MALE", "FEMALE", "OTHER"] as Gender[]).map((g) => (
                            <option key={g} value={g}>
                              {g}
                            </option>
                          ))}
                        </select>
                      </td>
                      {(["ageMin", "ageMax", "normalMin", "normalMax"] as const).map((field) => (
                        <td key={field}>
                          <input
                            type="number"
                            className="w-20"
                            value={rule[field] ?? ""}
                            onChange={(e) =>
                              setRules((rows) =>
                                rows.map((r, i) =>
                                  i === idx
                                    ? {
                                        ...r,
                                        [field]: e.target.value === "" ? null : Number(e.target.value)
                                      }
                                    : r
                                )
                              )
                            }
                          />
                        </td>
                      ))}
                      <td>
                        <button
                          type="button"
                          aria-label="Remove rule"
                          onClick={() => setRules((rows) => rows.filter((_, i) => i !== idx))}
                        >
                          <Trash2 className="h-4 w-4 text-muted-foreground" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium"
              disabled={saveMutation.isPending || createMutation.isPending}
            >
              <Save className="h-4 w-4" aria-hidden />
              {selectedParamId ? "Save parameter" : "Create & assign to test"}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
};
