import { FormEvent, useEffect, useMemo, useState } from "react";
import { reportApi } from "../modules/report/report.service";
import type { ActiveReportTemplate, PatientGender } from "../modules/report/report.service";
import { NumberField } from "../components/NumberField";

type GroupedTemplate = Array<{
  departmentName: string;
  tests: Array<{
    testName: string;
    items: ActiveReportTemplate["items"];
  }>;
}>;

export const ReportPage = (): JSX.Element => {
  const [patientGender, setPatientGender] = useState<PatientGender>("MALE");
  const [patientAgeYears, setPatientAgeYears] = useState<number>(30);

  const [template, setTemplate] = useState<ActiveReportTemplate | null>(null);
  const [itemsWithReference, setItemsWithReference] = useState<Array<{ parameterId: string; referenceRange: string }>>([]);
  const [parameterValues, setParameterValues] = useState<Record<string, string>>({});
  const [evaluations, setEvaluations] = useState<Record<string, { abnormal: boolean; referenceRange: string | null }>>({});

  const [message, setMessage] = useState<string>("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const loadTemplate = async (): Promise<void> => {
      try {
        const data = await reportApi.getActiveTemplateForPatient({ patientGender, patientAgeYears });
        setTemplate(data.template);
        setItemsWithReference(data.itemsWithReference);
        const nextValues: Record<string, string> = {};
        for (const item of data.template.items) {
          nextValues[item.parameterId] = parameterValues[item.parameterId] ?? "";
        }
        setParameterValues(nextValues);
        setEvaluations({});
      } catch {
        setTemplate(null);
        setItemsWithReference([]);
        setEvaluations({});
      }
    };

    void loadTemplate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientGender, patientAgeYears]);

  const referenceByParameterId = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of itemsWithReference) map.set(row.parameterId, row.referenceRange);
    return map;
  }, [itemsWithReference]);

  const grouped = useMemo<GroupedTemplate>(() => {
    if (!template) return [];
    const byDept = new Map<string, Map<string, ActiveReportTemplate["items"]>>();
    for (const item of template.items) {
      const dept = item.departmentName ?? "Other";
      const test = item.testName ?? "Test";
      const deptMap = byDept.get(dept) ?? new Map<string, ActiveReportTemplate["items"]>();
      const list = deptMap.get(test) ?? [];
      list.push(item);
      deptMap.set(test, list);
      byDept.set(dept, deptMap);
    }
    return Array.from(byDept.entries()).map(([departmentName, testsMap]) => ({
      departmentName,
      tests: Array.from(testsMap.entries()).map(([testName, items]) => ({ testName, items }))
    }));
  }, [template]);

  const evaluate = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setMessage("");
    setBusy(true);
    try {
      if (!template) {
        setMessage("Template is not loaded yet.");
        return;
      }

      const parameterResults = template.items.map((item) => ({
        parameterId: item.parameterId,
        value: parameterValues[item.parameterId] ?? ""
      }));

      const allFilled = parameterResults.every((r) => r.value.trim().length > 0);
      if (!allFilled) {
        setMessage("Please fill in all parameter values.");
        return;
      }

      const evalResp = await reportApi.evaluateParameters({
        patientGender,
        patientAgeYears,
        templateType: template.templateType,
        parameterValues: parameterResults
      });
      const nextEval: typeof evaluations = {};
      for (const ev of evalResp.evaluations) {
        nextEval[ev.parameterId] = { abnormal: ev.abnormal, referenceRange: ev.referenceRange };
      }
      setEvaluations(nextEval);
      const abnormalCount = evalResp.evaluations.filter((ev) => ev.abnormal).length;
      setMessage(`Values checked: ${abnormalCount} abnormal.`);
    } catch {
      setMessage("Evaluation failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="page-shell">
      <div className="page-head">
        <h1 className="page-title">Lab reports</h1>
        <p className="page-subtitle">
          Check values against the active template&apos;s age/gender reference ranges. Signed PDF reports are issued
          automatically once a pathologist verifies an order.
        </p>
      </div>

      <div className="card">
        <h2 className="card-title">Reference range check</h2>
        <form className="form-grid" onSubmit={evaluate}>
          <label className="form-label">
            Gender
            <select value={patientGender} onChange={(e) => setPatientGender(e.target.value as PatientGender)} required>
              <option value="MALE">Male</option>
              <option value="FEMALE">Female</option>
              <option value="OTHER">Other</option>
            </select>
          </label>
          <label className="form-label">
            Age (years)
            <NumberField
              value={patientAgeYears}
              onValueChange={setPatientAgeYears}
              min={0}
              max={120}
              required
            />
          </label>
          {template ? (
            <div className="card card-highlight" style={{ gridColumn: "1 / -1" }}>
              <h3 className="card-title">Test parameters</h3>
              <p className="text-muted" style={{ marginTop: 0 }}>
                Reference ranges are calculated from gender and age.
              </p>

              <div className="form-grid" style={{ marginTop: 12 }}>
                {grouped.map((dept) => (
                  <details key={dept.departmentName} open>
                    <summary className="text-muted" style={{ fontWeight: 600, cursor: "pointer" }}>
                      {dept.departmentName}
                    </summary>
                    {dept.tests.map((test) => (
                      <details key={`${dept.departmentName}:${test.testName}`} open style={{ marginTop: 8 }}>
                        <summary className="text-muted" style={{ fontWeight: 600, cursor: "pointer" }}>
                          {test.testName}
                        </summary>
                        <div className="form-grid" style={{ marginTop: 12 }}>
                          {test.items.map((item) => {
                            const ref = referenceByParameterId.get(item.parameterId) ?? "—";
                            const ev = evaluations[item.parameterId];
                            return (
                              <label key={item.parameterId} className="form-label">
                                <span style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
                                  <span>
                                    {item.parameterName}
                                    {item.unit ? <span className="text-muted"> ({item.unit})</span> : null}
                                  </span>
                                  {ev ? (
                                    <span className={`badge ${ev.abnormal ? "badge-tx--failed" : "badge-tx--ready"}`}>
                                      {ev.abnormal ? "Abnormal" : "Normal"}
                                    </span>
                                  ) : null}
                                </span>
                                <input
                                  value={parameterValues[item.parameterId] ?? ""}
                                  onChange={(e) =>
                                    setParameterValues((prev) => ({
                                      ...prev,
                                      [item.parameterId]: e.target.value
                                    }))
                                  }
                                  type="number"
                                  step="any"
                                  inputMode="decimal"
                                  placeholder={item.unit ?? "Value"}
                                  required
                                />
                                {item.showReferenceRange ? (
                                  <span className="text-muted" style={{ fontSize: "0.85rem" }}>
                                    Normal: {ref}
                                  </span>
                                ) : null}
                              </label>
                            );
                          })}
                        </div>
                      </details>
                    ))}
                  </details>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-muted" style={{ gridColumn: "1 / -1" }}>
              Loading template…
            </p>
          )}

          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={busy || !template}>
              {busy ? "Checking…" : "Check values"}
            </button>
          </div>
        </form>
      </div>

      {message ? <p className={message.includes("failed") ? "banner banner-error" : "banner banner-success"}>{message}</p> : null}
    </section>
  );
};
